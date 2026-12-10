// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {QyberBase} from "./QyberBase.sol";
import {QyberRegistry} from "../src/QyberRegistry.sol";
import {QyberGuardedVault} from "../src/QyberGuardedVault.sol";

/// Receives ETH and tries to re-enter the vault while it is paid.
contract Reenterer {
    QyberGuardedVault v;
    uint256 id;
    bytes sig;
    bool public tried;
    bool public reentered;

    constructor(QyberGuardedVault v_) {
        v = v_;
    }

    function arm(uint256 id_, bytes memory sig_) external {
        id = id_;
        sig = sig_;
    }

    receive() external payable {
        if (!tried) {
            tried = true;
            try v.release(id, payable(address(this)), 1, sig) {
                reentered = true;
            } catch {}
            try v.finishExit(id) {
                reentered = true;
            } catch {}
        }
    }
}

contract QyberGuardedVaultTest is QyberBase {
    uint256 treeA;
    uint256 vid;

    event Refused(uint256 indexed vaultId, uint8 action, QyberRegistry.Status status, uint32 q);

    function setUp() public override {
        super.setUp();
        treeA = _register(alice, SEED_A, I_A);
        vm.prank(alice);
        vid = vault.createVault(treeA);
        vm.deal(bob, 10 ether);
        vm.prank(bob);
        vault.deposit{value: 3 ether}(vid);
    }

    function _releaseSig(uint256 id, address to, uint256 amount, uint32 nonce, uint256 q) internal returns (bytes memory) {
        bytes32 ph = keccak256(vault.releasePayload(id, to, amount, nonce));
        return _consumeSig(SEED_A, I_A, treeA, address(vault), ph, q);
    }

    function test_create_onlyTreeOwner() public {
        vm.prank(mallory);
        vm.expectRevert(QyberGuardedVault.NotTreeOwner.selector);
        vault.createVault(treeA);
    }

    function test_deposit_anyone_andTotals() public {
        assertEq(vault.vault(vid).balance, 3 ether);
        assertEq(vault.totalHeld(), 3 ether);
        assertEq(address(vault).balance, 3 ether);
        vm.expectRevert(QyberGuardedVault.ZeroAmount.selector);
        vault.deposit(vid);
        vm.expectRevert(QyberGuardedVault.UnknownVault.selector);
        vault.deposit{value: 1}(99);
    }

    function test_release_needsBothKeys() public {
        bytes memory sig = _releaseSig(vid, bob, 1 ether, 0, 1);
        // LMS signature alone, sent by someone else: refused
        vm.prank(mallory);
        vm.expectRevert(QyberGuardedVault.NotOwner.selector);
        vault.release(vid, payable(bob), 1 ether, sig);
        // owner wallet with a signature for a different amount: refused
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QyberGuardedVault.SignatureRefused.selector, QyberRegistry.Status.BadSignature));
        vault.release(vid, payable(bob), 2 ether, sig);
        // owner wallet with a signature for another recipient: refused
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QyberGuardedVault.SignatureRefused.selector, QyberRegistry.Status.BadSignature));
        vault.release(vid, payable(mallory), 1 ether, sig);
        // both keys: pays
        uint256 before = bob.balance;
        vm.prank(alice);
        assertTrue(vault.release(vid, payable(bob), 1 ether, sig));
        assertEq(bob.balance, before + 1 ether);
        assertEq(vault.vault(vid).balance, 2 ether);
        assertEq(vault.vault(vid).nonce, 1);
        assertEq(vault.totalHeld(), 2 ether);
        assertTrue(registry.isUsed(treeA, 1));
        // the same bytes again: nonce moved, so they no longer sign the current action
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QyberGuardedVault.SignatureRefused.selector, QyberRegistry.Status.BadSignature));
        vault.release(vid, payable(bob), 1 ether, sig);
    }

    function test_release_reuseAttempt_movesNothing_keepsEvent() public {
        bytes memory first = _releaseSig(vid, bob, 1 ether, 0, 1);
        vm.prank(alice);
        vault.release(vid, payable(bob), 1 ether, first);
        // The key holder's state went back: index 1 signed again, for the next action.
        bytes memory again = _releaseSig(vid, bob, 1 ether, 1, 1);
        uint256 before = bob.balance;
        vm.expectEmit(true, false, false, true);
        emit Refused(vid, 1, QyberRegistry.Status.ReuseAttempt, 1);
        vm.prank(alice);
        assertFalse(vault.release(vid, payable(bob), 1 ether, again));
        assertEq(bob.balance, before, "no funds for a reuse attempt");
        assertEq(vault.vault(vid).balance, 2 ether);
        assertEq(vault.vault(vid).nonce, 1);
        assertEq(registry.tree(treeA).reuseAttempts, 1);
    }

    function test_release_refusesEveryOtherStatus() public {
        bytes memory sig = _releaseSig(vid, bob, 1 ether, 0, 2);
        bytes memory bad = bytes.concat(sig);
        bad[100] ^= 0x01;
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(QyberGuardedVault.SignatureRefused.selector, QyberRegistry.Status.BadSignature));
        vault.release(vid, payable(bob), 1 ether, bad);
        vm.expectRevert(abi.encodeWithSelector(QyberGuardedVault.SignatureRefused.selector, QyberRegistry.Status.Malformed));
        vault.release(vid, payable(bob), 1 ether, hex"00");
        vm.expectRevert(QyberGuardedVault.InsufficientBalance.selector);
        vault.release(vid, payable(bob), 4 ether, sig);
        vm.expectRevert(QyberGuardedVault.BadRecipient.selector);
        vault.release(vid, payable(address(0)), 1 ether, sig);
        vm.stopPrank();
        assertEq(vault.vault(vid).balance, 3 ether);
    }

    function test_lastIndexIsKeptForRotation() public {
        // Pretend 1,023 of 1,024 indices are used (storage write: Tree.used lives in bits 160..175 of the first slot).
        bytes32 slot = keccak256(abi.encode(treeA, uint256(3)));
        uint256 word = uint256(vm.load(address(registry), slot));
        word = (word & ~(uint256(0xffff) << 160)) | (uint256(1023) << 160);
        vm.store(address(registry), slot, bytes32(word));
        assertEq(registry.usedCount(treeA), 1023);

        bytes memory sig = _releaseSig(vid, bob, 1 ether, 0, 5);
        vm.prank(alice);
        vm.expectRevert(QyberGuardedVault.LastIndexReserved.selector);
        vault.release(vid, payable(bob), 1 ether, sig);

        uint256 treeB = _register(alice, SEED_B, I_B);
        bytes32 ph = keccak256(vault.rotatePayload(vid, treeB, 0));
        bytes memory rs = _consumeSig(SEED_A, I_A, treeA, address(vault), ph, 5);
        vm.prank(alice);
        assertTrue(vault.rotateTree(vid, treeB, rs));
        assertEq(vault.vault(vid).treeId, treeB);
        // now releases are signed by tree B
        bytes32 ph2 = keccak256(vault.releasePayload(vid, bob, 1 ether, 1));
        bytes memory s2 = _consumeSig(SEED_B, I_B, treeB, address(vault), ph2, 1);
        vm.prank(alice);
        assertTrue(vault.release(vid, payable(bob), 1 ether, s2));
    }

    function test_rotate_toTreeOfSomeoneElse_refused() public {
        uint256 treeB = _register(bob, SEED_B, I_B);
        vm.prank(alice);
        vm.expectRevert(QyberGuardedVault.NotTreeOwner.selector);
        vault.rotateTree(vid, treeB, "");
    }

    function test_exit_30days_cancelByLms_finishToOwnerOnly() public {
        vm.prank(mallory);
        vm.expectRevert(QyberGuardedVault.NotOwner.selector);
        vault.startExit(vid);

        uint256 t0 = block.timestamp;
        vm.prank(alice);
        vault.startExit(vid);
        uint64 ready = vault.vault(vid).exitReadyAt;
        assertEq(ready, t0 + 30 days);
        vm.prank(alice);
        vm.expectRevert(QyberGuardedVault.ExitPending.selector);
        vault.startExit(vid);

        vm.warp(t0 + 30 days - 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QyberGuardedVault.ExitNotReady.selector, ready));
        vault.finishExit(vid);

        // any sender with a valid LMS signature cancels it
        bytes32 ph = keccak256(vault.cancelExitPayload(vid, 0));
        bytes memory c = _consumeSig(SEED_A, I_A, treeA, address(vault), ph, 3);
        vm.prank(mallory);
        assertTrue(vault.cancelExit(vid, c));
        assertEq(vault.vault(vid).exitReadyAt, 0);
        vm.prank(alice);
        vm.expectRevert(QyberGuardedVault.NoExitPending.selector);
        vault.finishExit(vid);

        // second exit runs to the end: the whole balance goes to the owner address
        vm.prank(alice);
        vault.startExit(vid);
        vm.warp(t0 + 60 days - 1);
        uint256 before = alice.balance;
        vm.prank(alice);
        vault.finishExit(vid);
        assertEq(alice.balance, before + 3 ether);
        assertEq(vault.vault(vid).balance, 0);
        assertEq(vault.totalHeld(), 0);
    }

    function test_cancelExit_withBadSignature_reverts() public {
        vm.prank(alice);
        vault.startExit(vid);
        vm.expectRevert(abi.encodeWithSelector(QyberGuardedVault.SignatureRefused.selector, QyberRegistry.Status.Malformed));
        vault.cancelExit(vid, hex"01");
        assertTrue(vault.vault(vid).exitReadyAt != 0);
    }

    function test_reentrancy_blocked() public {
        Reenterer r = new Reenterer(vault);
        bytes memory sig = _releaseSig(vid, address(r), 1 ether, 0, 8);
        vm.prank(alice);
        vault.release(vid, payable(address(r)), 1 ether, sig);
        assertTrue(r.tried());
        assertFalse(r.reentered());
        assertEq(vault.totalHeld(), 2 ether);
        assertEq(address(vault).balance, 2 ether);
    }

    function testFuzz_depositsAddUp(uint96 a, uint96 b) public {
        vm.assume(a > 0 && b > 0);
        vm.deal(mallory, uint256(a) + b);
        vm.startPrank(mallory);
        vault.deposit{value: a}(vid);
        vault.deposit{value: b}(vid);
        vm.stopPrank();
        assertEq(vault.vault(vid).balance, 3 ether + uint256(a) + b);
        assertEq(address(vault).balance, vault.totalHeld());
    }

    function testFuzz_releaseMoreThanBalance_reverts(uint256 amount) public {
        amount = bound(amount, 3 ether + 1, type(uint128).max);
        vm.prank(alice);
        vm.expectRevert(QyberGuardedVault.InsufficientBalance.selector);
        vault.release(vid, payable(bob), amount, "");
    }
}
