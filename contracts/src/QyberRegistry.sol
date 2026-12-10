// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {QyberLms} from "./QyberLms.sol";

interface IArbSys {
    function arbBlockNumber() external view returns (uint256);
}

/// @title QyberRegistry
/// @notice Registry of LMS trees (RFC 8554, LMS_SHA256_M32_H10 + LMOTS_SHA256_N32_W4: 1,024 one-time keys per tree).
///         Every signature is verified inside the EVM and its one-time index q is recorded on chain. A second use of a
///         recorded index is refused. When the second use carries a valid signature over a DIFFERENT message, the refusal
///         is kept as a public ReuseAttempt event: only the key holder can make such a signature, so it shows that the
///         holder's signing state went backwards.
/// @dev    No owner, no admin, no fee, no upgrade. Nothing here moves funds.
///
///         What a signature covers. The tree signs
///             M = abi.encode(CONSUME_TAG, chainid, address(this), consumer, treeId, payloadHash)
///         so a signature only counts for the one consumer (msg.sender) named inside it: nobody can take a vault's
///         signature from the mempool and burn its index through another caller.
///
///         Registration needs proof of possession: the registrant signs
///             R = abi.encode(REGISTER_TAG, chainid, address(this), registrant, I, root)
///         with any leaf of the new tree (the CLI and the site use q = 0), and that leaf is recorded as used. Nobody can
///         register a tree they do not hold, so trees cannot be squatted.
contract QyberRegistry {
    uint32 public constant LMS_TYPE = 6; // LMS_SHA256_M32_H10
    uint32 public constant OTS_TYPE = 3; // LMOTS_SHA256_N32_W4
    uint256 public constant LEAVES = 1024;
    bytes32 public constant CONSUME_TAG = keccak256("useQyber.consume.v1");
    bytes32 public constant REGISTER_TAG = keccak256("useQyber.register.v1");

    /// @notice Outcome of a verification. Never a revert for these cases, so a refusal can be read with eth_call and a
    ///         reuse attempt can be kept as an event.
    enum Status {
        Ok, //               valid signature, index was free (verifyAndConsume records it)
        Malformed, //        wrong length, type codes, or q outside 0..1023
        BadSignature, //     well formed but does not lead to the registered root
        Replay, //           exactly the message already recorded at this index (re-sent bytes; no alarm)
        ReuseAttempt //      valid signature for a DIFFERENT message at an index already used
    }

    struct Tree {
        address owner;
        uint16 used;
        uint64 registeredBlock; // Robinhood Chain (L2) block number
        uint32 reuseAttempts;
        bytes16 I;
        bytes32 root;
    }

    struct Use {
        bytes32 messageHash; // keccak256 of the signed message M
        uint64 l2Block; //      Robinhood Chain block number of the recording transaction
        uint64 timestamp;
    }

    uint256 public treeCount;
    uint256 public totalConsumed;
    uint256 public totalReuseAttempts;

    mapping(uint256 => Tree) private _trees;
    mapping(uint256 => uint256[4]) private _bitmap;
    mapping(uint256 => mapping(uint256 => Use)) private _uses;
    /// @notice keccak256(I, root) -> treeId, so one public key is registered once.
    mapping(bytes32 => uint256) public treeOfKey;

    event TreeRegistered(uint256 indexed treeId, address indexed owner, bytes16 I, bytes32 root, uint32 q);
    event Consumed(
        uint256 indexed treeId, uint32 q, address indexed consumer, bytes32 indexed payloadHash, bytes32 messageHash
    );
    event ReuseAttempt(
        uint256 indexed treeId,
        uint32 q,
        address indexed consumer,
        bytes32 indexed payloadHash,
        bytes32 messageHash,
        bytes32 firstMessageHash,
        uint64 firstL2Block
    );

    error UnknownTree(uint256 treeId);
    error KeyAlreadyRegistered(uint256 treeId);
    error RegistrationRefused(Status status);

    // ------------------------------------------------------------------ registration

    /// @notice Registers an H10/W4 tree. `sig` must be a valid LMS signature over registerMessage(msg.sender, I, root).
    function registerTree(bytes16 I, bytes32 root, bytes calldata sig) external returns (uint256 treeId) {
        bytes32 keyId = keccak256(abi.encodePacked(I, root));
        if (treeOfKey[keyId] != 0) revert KeyAlreadyRegistered(treeOfKey[keyId]);
        (bool wellFormed, uint32 q, bytes32 cand) =
            QyberLms.candidateRoot(I, LMS_TYPE, OTS_TYPE, registerMessage(msg.sender, I, root), sig);
        if (!wellFormed) revert RegistrationRefused(Status.Malformed);
        if (cand != root) revert RegistrationRefused(Status.BadSignature);

        treeId = ++treeCount;
        treeOfKey[keyId] = treeId;
        uint64 blk = _l2Block();
        _trees[treeId] = Tree({owner: msg.sender, used: 1, registeredBlock: blk, reuseAttempts: 0, I: I, root: root});
        _bitmap[treeId][q >> 8] |= uint256(1) << (q & 255);
        _uses[treeId][q] = Use({
            messageHash: keccak256(registerMessage(msg.sender, I, root)), l2Block: blk, timestamp: uint64(block.timestamp)
        });
        totalConsumed += 1;
        emit TreeRegistered(treeId, msg.sender, I, root, q);
    }

    // ------------------------------------------------------------------ consumption

    /// @notice Verifies `sig` over consumeMessage(treeId, msg.sender, payloadHash) and records its index.
    /// @return status Ok when recorded; otherwise why it was refused. Only Ok changes the bitmap.
    /// @return q      the leaf index the signature claims (0 when malformed and unreadable).
    /// @dev    ReuseAttempt is emitted (and counted) without reverting, so the event survives. Callers that act on a
    ///         signature MUST check that status == Ok.
    function verifyAndConsume(uint256 treeId, bytes32 payloadHash, bytes calldata sig)
        external
        returns (Status status, uint32 q)
    {
        bytes memory m = consumeMessage(treeId, msg.sender, payloadHash);
        bytes32 mh;
        (status, q, mh) = _check(treeId, m, sig);
        if (status == Status.Ok) {
            Tree storage t = _trees[treeId];
            t.used += 1;
            _bitmap[treeId][q >> 8] |= uint256(1) << (q & 255);
            _uses[treeId][q] = Use({messageHash: mh, l2Block: _l2Block(), timestamp: uint64(block.timestamp)});
            totalConsumed += 1;
            emit Consumed(treeId, q, msg.sender, payloadHash, mh);
        } else if (status == Status.ReuseAttempt) {
            _trees[treeId].reuseAttempts += 1;
            totalReuseAttempts += 1;
            Use memory first = _uses[treeId][q];
            emit ReuseAttempt(treeId, q, msg.sender, payloadHash, mh, first.messageHash, first.l2Block);
        }
    }

    /// @notice What verifyAndConsume would answer for `consumer`, without recording anything. Never reverts for a
    ///         known tree, so a refusal (Replay / ReuseAttempt) can be shown with a plain eth_call.
    function check(uint256 treeId, address consumer, bytes32 payloadHash, bytes calldata sig)
        external
        view
        returns (Status status, uint32 q, uint64 usedAtL2Block, bytes32 messageHash)
    {
        (status, q, messageHash) = _check(treeId, consumeMessage(treeId, consumer, payloadHash), sig);
        if (q < LEAVES) usedAtL2Block = _uses[treeId][q].l2Block;
    }

    /// @notice Plain LMS verification of any message against a registered tree, with no consumer binding. Useful to
    ///         check that the contract and an outside implementation agree. Records nothing.
    function verifyRaw(uint256 treeId, bytes calldata message, bytes calldata sig)
        external
        view
        returns (bool valid, uint32 q)
    {
        Tree storage t = _known(treeId);
        bytes32 cand;
        bool wellFormed;
        (wellFormed, q, cand) = QyberLms.candidateRoot(t.I, LMS_TYPE, OTS_TYPE, message, sig);
        valid = wellFormed && cand == t.root;
    }

    /// @notice Stateless LMS verification against any encoded public key (u32 LMS type || u32 LM-OTS type || I || root),
    ///         for every SHA-256 parameter set of RFC 8554. Lets anyone have the contract check a signature from outside
    ///         useQyber, such as the RFC's own test vectors. Records nothing.
    function verifyPublicKey(bytes calldata publicKey, bytes calldata message, bytes calldata sig)
        external
        view
        returns (bool valid, uint32 q)
    {
        if (publicKey.length != 56) return (false, 0);
        uint32 lmsType = uint32(bytes4(publicKey[0:4]));
        uint32 otsType = uint32(bytes4(publicKey[4:8]));
        bytes32 cand;
        bool wellFormed;
        (wellFormed, q, cand) =
            QyberLms.candidateRoot(bytes16(publicKey[8:24]), lmsType, otsType, message, sig);
        valid = wellFormed && cand == bytes32(publicKey[24:56]);
    }

    function _check(uint256 treeId, bytes memory m, bytes calldata sig)
        private
        view
        returns (Status, uint32, bytes32)
    {
        Tree storage t = _known(treeId);
        bytes32 mh = keccak256(m);
        (bool wellFormed, uint32 q, bytes32 cand) = QyberLms.candidateRoot(t.I, LMS_TYPE, OTS_TYPE, m, sig);
        if (!wellFormed) return (Status.Malformed, q, mh);
        if (cand != t.root) return (Status.BadSignature, q, mh);
        if (_isUsed(treeId, q)) {
            return (_uses[treeId][q].messageHash == mh ? Status.Replay : Status.ReuseAttempt, q, mh);
        }
        return (Status.Ok, q, mh);
    }

    // ------------------------------------------------------------------ messages

    function consumeMessage(uint256 treeId, address consumer, bytes32 payloadHash) public view returns (bytes memory) {
        return abi.encode(CONSUME_TAG, block.chainid, address(this), consumer, treeId, payloadHash);
    }

    function registerMessage(address registrant, bytes16 I, bytes32 root) public view returns (bytes memory) {
        return abi.encode(REGISTER_TAG, block.chainid, address(this), registrant, I, root);
    }

    // ------------------------------------------------------------------ reads

    function tree(uint256 treeId) external view returns (Tree memory) {
        return _known(treeId);
    }

    function ownerOf(uint256 treeId) external view returns (address) {
        return _trees[treeId].owner;
    }

    function usedCount(uint256 treeId) external view returns (uint256) {
        return _trees[treeId].used;
    }

    /// @notice The 1,024-bit map of used indices (bit q of word q / 256).
    function bitmap(uint256 treeId) external view returns (uint256[4] memory) {
        return _bitmap[treeId];
    }

    function isUsed(uint256 treeId, uint256 q) external view returns (bool) {
        return q < LEAVES && _isUsed(treeId, q);
    }

    function useOf(uint256 treeId, uint256 q) external view returns (Use memory) {
        return _uses[treeId][q];
    }

    /// @notice Lowest free index at or above `from` (LEAVES when the tree is full). The CLI and the site start here.
    function nextFree(uint256 treeId, uint256 from) external view returns (uint256) {
        for (uint256 q = from; q < LEAVES; ++q) if (!_isUsed(treeId, q)) return q;
        return LEAVES;
    }

    /// @notice The Robinhood Chain (L2) block number as this contract records it (see _l2Block).
    function l2BlockNumber() external view returns (uint64) {
        return _l2Block();
    }

    function _isUsed(uint256 treeId, uint256 q) private view returns (bool) {
        return (_bitmap[treeId][q >> 8] >> (q & 255)) & 1 == 1;
    }

    function _known(uint256 treeId) private view returns (Tree storage t) {
        t = _trees[treeId];
        if (t.owner == address(0)) revert UnknownTree(treeId);
    }

    /// @dev Robinhood Chain is an Arbitrum chain: inside the EVM, block.number is the L1 block. ArbSys (0x64) gives the
    ///      L2 block that explorers and receipts show. Chains without ArbSys (local test chains) fall back to block.number.
    function _l2Block() private view returns (uint64) {
        (bool ok, bytes memory ret) = address(0x64).staticcall{gas: 20_000}(abi.encodeCall(IArbSys.arbBlockNumber, ()));
        if (ok && ret.length == 32) return uint64(abi.decode(ret, (uint256)));
        return uint64(block.number);
    }
}
