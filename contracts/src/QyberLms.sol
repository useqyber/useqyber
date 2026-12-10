// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @title QyberLms
/// @notice Leighton-Micali signature (LMS, RFC 8554) verification inside the EVM for the SHA-256 parameter sets
///         (n = m = 32) that NIST SP 800-208 approves. SHA-256 runs through the precompile at address 0x02.
/// @dev    The library rebuilds the candidate LM-OTS public key from the signature (RFC 8554 algorithm 4b), climbs the
///         authentication path to a candidate root (algorithm 6a) and returns it. The caller compares that root with the
///         registered one. It keeps no state: one-time index tracking lives in QyberRegistry.
library QyberLms {
    uint256 internal constant N = 32;

    /// @notice LMS type -> tree height h (RFC 8554 table 2). 0 = unknown.
    function treeHeight(uint32 lmsType) internal pure returns (uint256) {
        if (lmsType == 5) return 5;
        if (lmsType == 6) return 10;
        if (lmsType == 7) return 15;
        if (lmsType == 8) return 20;
        if (lmsType == 9) return 25;
        return 0;
    }

    /// @notice LM-OTS type -> (w, p, ls) (RFC 8554 table 1). w = 0 means unknown.
    function otsParams(uint32 otsType) internal pure returns (uint256 w, uint256 p, uint256 ls) {
        if (otsType == 1) return (1, 265, 7);
        if (otsType == 2) return (2, 133, 6);
        if (otsType == 3) return (4, 67, 4);
        if (otsType == 4) return (8, 34, 0);
        return (0, 0, 0);
    }

    /// @notice Byte length of a signature for the given types (0 for unknown types).
    function signatureLength(uint32 lmsType, uint32 otsType) internal pure returns (uint256) {
        uint256 h = treeHeight(lmsType);
        (uint256 w, uint256 p,) = otsParams(otsType);
        if (h == 0 || w == 0) return 0;
        return 4 + 4 + N + p * N + 4 + h * N;
    }

    /// @notice Leaf index q of an encoded signature, or type(uint32).max when the signature is shorter than 4 bytes.
    function leafIndex(bytes calldata sig) internal pure returns (uint32) {
        if (sig.length < 4) return type(uint32).max;
        return uint32(bytes4(sig[0:4]));
    }

    /// @notice Candidate root for `message` under identifier `I`, or wellFormed = false when the bytes cannot be an LMS
    ///         signature of the expected types (wrong length, type codes, or q outside the tree).
    function candidateRoot(bytes16 I, uint32 lmsType, uint32 otsType, bytes memory message, bytes calldata sig)
        internal
        view
        returns (bool wellFormed, uint32 q, bytes32 root)
    {
        uint256 h = treeHeight(lmsType);
        (uint256 w, uint256 p, uint256 ls) = otsParams(otsType);
        if (h == 0 || w == 0) return (false, 0, 0);
        if (sig.length != 4 + 4 + N + p * N + 4 + h * N) return (false, 0, 0);
        q = uint32(bytes4(sig[0:4]));
        if (uint32(bytes4(sig[4:8])) != otsType) return (false, q, 0);
        uint256 lmsAt = 8 + N + p * N;
        if (uint32(bytes4(sig[lmsAt:lmsAt + 4])) != lmsType) return (false, q, 0);
        if (uint256(q) >= (uint256(1) << h)) return (false, q, 0);

        bytes32 Q = sha256(abi.encodePacked(I, bytes4(q), bytes2(0x8181), bytes32(sig[8:40]), message));
        uint256 ck = _checksum(Q, w, ls);
        bytes32 kc = _otsKey(I, q, Q, ck, w, p, sig);
        root = _climb(I, q, h, kc, sig[lmsAt + 4:]);
        return (true, q, root);
    }

    /// @dev Digit i of Q || u16(ck), w bits wide (RFC 8554 coef()).
    function _coef(bytes32 Q, uint256 ck, uint256 i, uint256 w) private pure returns (uint256) {
        uint256 bi = (i * w) / 8;
        uint256 b;
        if (bi < 32) b = uint8(Q[bi]);
        else if (bi == 32) b = (ck >> 8) & 0xff;
        else b = ck & 0xff;
        uint256 shift = 8 - (w * (i % (8 / w)) + w);
        return (b >> shift) & ((uint256(1) << w) - 1);
    }

    function _checksum(bytes32 Q, uint256 w, uint256 ls) private pure returns (uint256 sum) {
        uint256 max = (uint256(1) << w) - 1;
        uint256 digits = 256 / w;
        for (uint256 i = 0; i < digits; ++i) sum += max - _coef(Q, 0, i, w);
        sum = (sum << ls) & 0xffff;
    }

    /// @dev Walks every Winternitz chain to its top and hashes the results into the candidate LM-OTS public key.
    function _otsKey(bytes16 I, uint32 q, bytes32 Q, uint256 ck, uint256 w, uint256 p, bytes calldata sig)
        private
        view
        returns (bytes32 kc)
    {
        uint256 top = (uint256(1) << w) - 1;
        bytes memory z = new bytes(22 + p * N);
        bytes memory step = new bytes(55);
        assembly ("memory-safe") {
            let zp := add(z, 32)
            mstore(zp, I)
            mstore8(add(zp, 16), shr(24, q))
            mstore8(add(zp, 17), and(shr(16, q), 0xff))
            mstore8(add(zp, 18), and(shr(8, q), 0xff))
            mstore8(add(zp, 19), and(q, 0xff))
            mstore8(add(zp, 20), 0x80)
            mstore8(add(zp, 21), 0x80)
            let sp := add(step, 32)
            mstore(sp, I)
            mstore8(add(sp, 16), shr(24, q))
            mstore8(add(sp, 17), and(shr(16, q), 0xff))
            mstore8(add(sp, 18), and(shr(8, q), 0xff))
            mstore8(add(sp, 19), and(q, 0xff))
        }
        uint256 base;
        assembly ("memory-safe") {
            base := sig.offset
        }
        for (uint256 i = 0; i < p; ++i) {
            uint256 a = _coef(Q, ck, i, w);
            uint256 yOff = base + 40 + i * N;
            assembly ("memory-safe") {
                let sp := add(step, 32)
                let tmp := calldataload(yOff)
                mstore8(add(sp, 20), shr(8, i))
                mstore8(add(sp, 21), and(i, 0xff))
                for { let j := a } lt(j, top) { j := add(j, 1) } {
                    mstore8(add(sp, 22), j)
                    mstore(add(sp, 23), tmp)
                    if iszero(staticcall(gas(), 0x02, sp, 55, 0x00, 32)) { revert(0, 0) }
                    tmp := mload(0x00)
                }
                mstore(add(add(z, 54), mul(i, 32)), tmp)
            }
        }
        kc = sha256(z);
    }

    /// @dev Leaf hash of the candidate key, then up the authentication path to the root.
    function _climb(bytes16 I, uint32 q, uint256 h, bytes32 kc, bytes calldata path) private pure returns (bytes32 tmp) {
        uint256 node = (uint256(1) << h) + q;
        tmp = sha256(abi.encodePacked(I, bytes4(uint32(node)), bytes2(0x8282), kc));
        for (uint256 i = 0; i < h; ++i) {
            bytes32 sib = bytes32(path[i * N:i * N + N]);
            uint256 parent = node >> 1;
            if (node & 1 == 1) {
                tmp = sha256(abi.encodePacked(I, bytes4(uint32(parent)), bytes2(0x8383), sib, tmp));
            } else {
                tmp = sha256(abi.encodePacked(I, bytes4(uint32(parent)), bytes2(0x8383), tmp, sib));
            }
            node = parent;
        }
    }
}
