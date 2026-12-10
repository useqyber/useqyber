// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {QyberRegistry} from "../src/QyberRegistry.sol";
import {QyberGuardedVault} from "../src/QyberGuardedVault.sol";

/// Stands in for Arbitrum's ArbSys precompile at 0x64 (Robinhood Chain is an Arbitrum chain), returning an L2 block
/// number that differs from block.number so tests can tell which one the contracts stored.
contract MockArbSys {
    function arbBlockNumber() external view returns (uint256) {
        return block.number + 1_000_000;
    }
}

/// Shared setup: registry + vault on chain id 4663 and two LMS trees whose signatures come from src/lib/lms/lms.ts
/// through scripts/lms-ffi.ts (forge ffi).
abstract contract QyberBase is Test {
    QyberRegistry registry;
    QyberGuardedVault vault;

    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address mallory = makeAddr("mallory");

    bytes32 constant SEED_A = 0x1111111111111111111111111111111111111111111111111111111111111111;
    bytes16 constant I_A = 0x22222222222222222222222222222222;
    bytes32 constant SEED_B = 0x3333333333333333333333333333333333333333333333333333333333333333;
    bytes16 constant I_B = 0x44444444444444444444444444444444;

    function setUp() public virtual {
        vm.chainId(4663);
        vm.etch(address(0x64), address(new MockArbSys()).code);
        registry = new QyberRegistry();
        vault = new QyberGuardedVault(registry);
    }

    function _ffi(string memory cmd, bytes32 seed, bytes16 I, uint256 q, bytes memory msg_) internal returns (bytes memory) {
        string[] memory a = new string[](8);
        a[0] = "node";
        a[1] = "--no-warnings";
        a[2] = "../scripts/lms-ffi.ts";
        a[3] = cmd;
        a[4] = vm.toString(abi.encodePacked(seed));
        a[5] = vm.toString(abi.encodePacked(I));
        a[6] = vm.toString(q);
        a[7] = vm.toString(msg_);
        return vm.ffi(a);
    }

    function _root(bytes32 seed, bytes16 I) internal returns (bytes32 root) {
        (, root) = abi.decode(_ffi("pub", seed, I, 0, ""), (bytes16, bytes32));
    }

    function _sign(bytes32 seed, bytes16 I, uint256 q, bytes memory m) internal returns (bytes memory) {
        return _ffi("sign", seed, I, q, m);
    }

    /// Registers tree A (or B) for `who`, proving possession with leaf 0.
    function _register(address who, bytes32 seed, bytes16 I) internal returns (uint256 id) {
        bytes32 root = _root(seed, I);
        bytes memory sig = _sign(seed, I, 0, registry.registerMessage(who, I, root));
        vm.prank(who);
        id = registry.registerTree(I, root, sig);
    }

    function _consumeSig(bytes32 seed, bytes16 I, uint256 treeId, address consumer, bytes32 ph, uint256 q)
        internal
        returns (bytes memory)
    {
        return _sign(seed, I, q, registry.consumeMessage(treeId, consumer, ph));
    }
}
