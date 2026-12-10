// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {LmsHarness} from "./QyberLmsKat.t.sol";

/// The Solidity verifier against two other implementations: pyhsslms (independent, BSD-3-Clause, signed in Python)
/// and src/lib/lms/lms.ts (the site and CLI signer). Fixtures come from scripts/lms-cross.py and scripts/lms-cross-sign.ts.
contract QyberLmsCrossTest is Test {
    LmsHarness h;

    function setUp() public {
        h = new LmsHarness();
    }

    function _run(string memory file) internal view {
        string memory json = vm.readFile(file);
        bytes memory pub = vm.parseJsonBytes(json, ".publicKey");
        bytes32 w0;
        bytes32 k;
        assembly {
            w0 := mload(add(pub, 32))
            k := mload(add(pub, 56))
        }
        bytes16 I = bytes16(w0 << 64);
        for (uint256 i = 0; i < 3; ++i) {
            string memory b = string.concat(".signatures[", vm.toString(i), "]");
            bytes memory m = vm.parseBytes(string.concat("0x", vm.parseJsonString(json, string.concat(b, ".message"))));
            bytes memory s = vm.parseJsonBytes(json, string.concat(b, ".signature"));
            (bool ok,, bytes32 r) = h.root(I, 6, 3, m, s);
            assertTrue(ok && r == k, "valid signature must verify");
            (ok,, r) = h.root(I, 6, 3, bytes.concat(m, hex"01"), s);
            assertTrue(r != k, "changed message must fail");
        }
    }

    function test_pyhsslms_signatures_verify_in_evm() public view {
        _run("test/fixtures/cross-pyhsslms.json");
    }

    function test_lmsts_signatures_verify_in_evm() public view {
        _run("test/fixtures/cross-lmsts.json");
    }
}
