// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {QyberBase} from "./QyberBase.sol";
import {QyberRegistry} from "../src/QyberRegistry.sol";
import {QyberGuardedVault} from "../src/QyberGuardedVault.sol";

/// Drives the vault with deposits, real two-key releases (LMS signatures via ffi), exits and cancels.
contract VaultHandler is QyberBase {
    uint256 public treeId;
    uint256 public vid;
    uint256 public nextQ = 1;
    uint256 public released;
    address[] public payees;

    constructor(QyberRegistry r, QyberGuardedVault v, uint256 tree_, uint256 vid_) {
        registry = r;
        vault = v;
        treeId = tree_;
        vid = vid_;
        payees.push(makeAddr("p1"));
        payees.push(makeAddr("p2"));
    }

    function setUp() public override {}

    function deposit(uint96 amount) external {
        amount = uint96(bound(amount, 1, 50 ether));
        vm.deal(address(this), amount);
        vault.deposit{value: amount}(vid);
    }

    function release(uint256 amount, uint256 who) external {
        uint256 bal = vault.vault(vid).balance;
        if (bal == 0 || nextQ >= 1023) return;
        amount = bound(amount, 1, bal);
        address to = payees[who % payees.length];
        bytes32 ph = keccak256(vault.releasePayload(vid, to, amount, vault.vault(vid).nonce));
        bytes memory sig = _consumeSig(SEED_A, I_A, treeId, address(vault), ph, nextQ++);
        vm.prank(alice);
        if (vault.release(vid, payable(to), amount, sig)) released += amount;
    }

    function startExit() external {
        vm.prank(alice);
        try vault.startExit(vid) {} catch {}
    }

    function cancelExit() external {
        if (vault.vault(vid).exitReadyAt == 0 || nextQ >= 1023) return;
        bytes32 ph = keccak256(vault.cancelExitPayload(vid, vault.vault(vid).nonce));
        bytes memory sig = _consumeSig(SEED_A, I_A, treeId, address(vault), ph, nextQ++);
        vault.cancelExit(vid, sig);
    }

    function wait(uint32 secs) external {
        vm.warp(block.timestamp + bound(secs, 1, 40 days));
    }

    function finishExit() external {
        vm.prank(alice);
        try vault.finishExit(vid) {} catch {}
    }
}

contract QyberInvariantTest is QyberBase {
    VaultHandler handler;
    uint256 treeA;
    uint256 vid;

    function setUp() public override {
        super.setUp();
        treeA = _register(alice, SEED_A, I_A);
        vm.prank(alice);
        vid = vault.createVault(treeA);
        handler = new VaultHandler(registry, vault, treeA, vid);
        targetContract(address(handler));
    }

    /// The vault holds exactly what its ledger says, and the ledger equals the one vault's balance.
    function invariant_balanceMatchesLedger() public view {
        assertEq(address(vault).balance, vault.totalHeld());
        assertEq(vault.totalHeld(), vault.vault(vid).balance);
    }

    /// The used counter equals the number of set bits in the map, and the global counter equals the sum.
    function invariant_usedEqualsBitmap() public view {
        uint256[4] memory b = registry.bitmap(treeA);
        uint256 bits;
        for (uint256 w = 0; w < 4; ++w) {
            uint256 x = b[w];
            while (x != 0) {
                x &= x - 1;
                ++bits;
            }
        }
        assertEq(bits, registry.usedCount(treeA));
        assertEq(registry.totalConsumed(), registry.usedCount(treeA));
        assertEq(registry.totalReuseAttempts(), 0);
    }

    /// Every accepted LMS action used exactly one new index: nonce + 1 (registration) == used.
    function invariant_nonceTracksIndices() public view {
        QyberGuardedVault.Vault memory v = vault.vault(vid);
        assertEq(uint256(v.nonce) + 1, registry.usedCount(treeA));
    }
}
