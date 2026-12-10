// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {QyberLms} from "../src/QyberLms.sol";

contract LmsHarness {
    function root(bytes16 I, uint32 lmsType, uint32 otsType, bytes memory message, bytes calldata sig)
        external
        view
        returns (bool ok, uint32 q, bytes32 r)
    {
        return QyberLms.candidateRoot(I, lmsType, otsType, message, sig);
    }
}

/// RFC 8554 Appendix F known-answer tests. Each HSS test case is split into its two single-tree LMS signatures
/// (scripts/rfc8554-vectors.mjs). Test Case 2, level 0 is LMS_SHA256_M32_H10 + LMOTS_SHA256_N32_W4: the exact parameter
/// set useQyber registers. The other three signatures are H5 / W8.
contract QyberLmsKatTest is Test {
    LmsHarness h;
    string json;

    function setUp() public {
        h = new LmsHarness();
        json = vm.readFile("test/fixtures/rfc8554.json");
    }

    struct Vec {
        uint32 lmsType;
        uint32 otsType;
        bytes16 I;
        bytes32 K;
        bytes message;
        bytes sig;
    }

    function _vec(uint256 c, uint256 level) internal view returns (Vec memory v) {
        string memory base = string.concat(".cases[", vm.toString(c), "].levels[", vm.toString(level), "]");
        bytes memory pub = vm.parseJsonBytes(json, string.concat(base, ".publicKey"));
        v.message = vm.parseJsonBytes(json, string.concat(base, ".message"));
        v.sig = vm.parseJsonBytes(json, string.concat(base, ".signature"));
        assertEq(pub.length, 56);
        bytes32 w0;
        bytes32 w1;
        assembly {
            w0 := mload(add(pub, 32))
            w1 := mload(add(pub, 56))
        }
        v.lmsType = uint32(bytes4(w0));
        v.otsType = uint32(bytes4(w0 << 32));
        v.I = bytes16(w0 << 64);
        v.K = w1;
    }

    function _check(Vec memory v) internal view returns (bool) {
        (bool ok,, bytes32 r) = h.root(v.I, v.lmsType, v.otsType, v.message, v.sig);
        return ok && r == v.K;
    }

    function test_kat_case1_level0_H5_W8() public view {
        Vec memory v = _vec(0, 0);
        assertEq(v.lmsType, 5);
        assertEq(v.otsType, 4);
        assertTrue(_check(v));
    }

    function test_kat_case1_level1_H5_W8() public view {
        assertTrue(_check(_vec(0, 1)));
    }

    function test_kat_case2_level0_H10_W4() public {
        Vec memory v = _vec(1, 0);
        assertEq(v.lmsType, 6);
        assertEq(v.otsType, 3);
        assertEq(v.sig.length, 2508);
        uint256 g = gasleft();
        assertTrue(_check(v));
        emit log_named_uint("gas, H10/W4 KAT verify incl. harness call", g - gasleft());
    }

    function test_kat_case2_level1_H5_W8() public view {
        assertTrue(_check(_vec(1, 1)));
    }

    /// One flipped byte anywhere in the message or the signature must fail (or be rejected as malformed).
    function test_kat_tamper_everyRegion() public view {
        Vec memory v = _vec(1, 0);
        // message
        v.message[7] ^= 0x01;
        assertFalse(_check(v));
        v.message[7] ^= 0x01;
        // I
        bytes16 goodI = v.I;
        v.I = bytes16(uint128(goodI) ^ 1);
        assertFalse(_check(v));
        v.I = goodI;
        // q (last byte of the first u32), ots type, C, y[0], y[66], lms type, path[0], path[9]
        uint256[8] memory at = [uint256(3), 7, 8, 40, 40 + 66 * 32 + 31, 40 + 67 * 32 + 3, 40 + 67 * 32 + 4, 2508 - 1];
        for (uint256 k = 0; k < at.length; ++k) {
            v.sig[at[k]] ^= 0x01;
            assertFalse(_check(v));
            v.sig[at[k]] ^= 0x01;
        }
        assertTrue(_check(v));
    }

    function test_rejects_wrongLengthAndTypes() public view {
        Vec memory v = _vec(1, 0);
        (bool ok,,) = h.root(v.I, 6, 4, v.message, v.sig); // registry expects W8, signature is W4
        assertFalse(ok);
        (ok,,) = h.root(v.I, 5, 3, v.message, v.sig);
        assertFalse(ok);
        (ok,,) = h.root(v.I, 6, 3, v.message, bytes.concat(v.sig, hex"00"));
        assertFalse(ok);
        (ok,,) = h.root(v.I, 99, 3, v.message, v.sig);
        assertFalse(ok);
    }

    function testFuzz_randomBytesNeverVerify(bytes32 seed) public view {
        Vec memory v = _vec(1, 0);
        uint256 pos = uint256(seed) % v.sig.length;
        bytes1 flip = bytes1(uint8(uint256(seed >> 8) % 255) + 1);
        v.sig[pos] ^= flip;
        assertFalse(_check(v));
    }
}
