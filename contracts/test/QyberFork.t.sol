// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {QyberBase} from "./QyberBase.sol";
import {QyberRegistry} from "../src/QyberRegistry.sol";
import {QyberGuardedVault} from "../src/QyberGuardedVault.sol";

/// Full flow on a fork of Robinhood Chain mainnet (chain 4663), against the chain's real ArbSys precompile.
/// Run: forge test --match-contract Fork --fork-url <official RPC or local relay> -vv
contract QyberForkTest is QyberBase {
    function setUp() public override {
        if (block.chainid != 4663) return;
        registry = new QyberRegistry();
        vault = new QyberGuardedVault(registry);
    }

    function test_fork_fullFlow_onRobinhoodChain() public {
        if (block.chainid != 4663) {
            emit log("skipped: not a Robinhood Chain fork");
            return;
        }
        // The forked EVM does not run Arbitrum's precompiles, so ArbSys answers only on the real chain
        // (scripts/check-arbsys.mjs proves it with eth_call). Here the registry falls back and must not revert.
        uint256 l2 = registry.l2BlockNumber();
        emit log_named_uint("block number recorded by the registry on this fork", l2);

        uint256 g = gasleft();
        uint256 id = _register(alice, SEED_A, I_A);
        emit log_named_uint("gas: registerTree (LMS proof of possession + storage)", g - gasleft());
        assertEq(registry.tree(id).registeredBlock, l2, "stored block is the L2 block");

        vm.prank(alice);
        uint256 vid = vault.createVault(id);
        vm.deal(bob, 1 ether);
        vm.prank(bob);
        vault.deposit{value: 0.01 ether}(vid);

        bytes32 ph = keccak256(vault.releasePayload(vid, bob, 0.004 ether, 0));
        bytes memory sig = _consumeSig(SEED_A, I_A, id, address(vault), ph, 1);
        uint256 before = bob.balance;
        vm.prank(alice);
        g = gasleft();
        assertTrue(vault.release(vid, payable(bob), 0.004 ether, sig));
        emit log_named_uint("gas: vault.release (LMS verify + consume + transfer)", g - gasleft());
        assertEq(bob.balance, before + 0.004 ether);

        bytes memory again = _consumeSig(SEED_A, I_A, id, address(vault), keccak256(vault.releasePayload(vid, bob, 0.004 ether, 1)), 1);
        vm.prank(alice);
        assertFalse(vault.release(vid, payable(bob), 0.004 ether, again));
        assertEq(registry.tree(id).reuseAttempts, 1);
        assertEq(vault.vault(vid).balance, 0.006 ether);
    }
}
