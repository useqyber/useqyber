// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {QyberBase} from "./QyberBase.sol";
import {QyberRegistry} from "../src/QyberRegistry.sol";

contract QyberRegistryTest is QyberBase {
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

    function test_register_provesPossession_andRecordsLeaf0() public {
        uint256 id = _register(alice, SEED_A, I_A);
        assertEq(id, 1);
        QyberRegistry.Tree memory t = registry.tree(id);
        assertEq(t.owner, alice);
        assertEq(t.used, 1);
        assertEq(t.I, I_A);
        assertEq(t.registeredBlock, block.number + 1_000_000, "stores the ArbSys L2 block, not block.number");
        assertTrue(registry.isUsed(id, 0));
        assertEq(registry.nextFree(id, 0), 1);
        assertEq(registry.totalConsumed(), 1);
    }

    function test_register_refusesSomeoneElsesProof() public {
        bytes32 root = _root(SEED_A, I_A);
        bytes memory sig = _sign(SEED_A, I_A, 0, registry.registerMessage(alice, I_A, root));
        vm.prank(mallory); // replays alice's registration proof from the mempool
        vm.expectRevert(abi.encodeWithSelector(QyberRegistry.RegistrationRefused.selector, QyberRegistry.Status.BadSignature));
        registry.registerTree(I_A, root, sig);
    }

    function test_register_refusesKeyWithoutSecret() public {
        bytes32 root = _root(SEED_A, I_A);
        // mallory knows the public key only and signs with another tree
        bytes memory sig = _sign(SEED_B, I_A, 0, registry.registerMessage(mallory, I_A, root));
        vm.prank(mallory);
        vm.expectRevert(abi.encodeWithSelector(QyberRegistry.RegistrationRefused.selector, QyberRegistry.Status.BadSignature));
        registry.registerTree(I_A, root, sig);
    }

    function test_register_sameKeyTwice() public {
        _register(alice, SEED_A, I_A);
        bytes32 root = _root(SEED_A, I_A);
        bytes memory sig = _sign(SEED_A, I_A, 1, registry.registerMessage(bob, I_A, root));
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(QyberRegistry.KeyAlreadyRegistered.selector, 1));
        registry.registerTree(I_A, root, sig);
    }

    function test_consume_ok_thenReplay_thenReuse() public {
        uint256 id = _register(alice, SEED_A, I_A);
        bytes32 ph = keccak256("firmware 1.0.0");
        bytes memory sig = _consumeSig(SEED_A, I_A, id, alice, ph, 41);
        bytes32 mh = keccak256(registry.consumeMessage(id, alice, ph));

        vm.expectEmit(true, true, true, true);
        emit Consumed(id, 41, alice, ph, mh);
        vm.prank(alice);
        (QyberRegistry.Status st, uint32 q) = registry.verifyAndConsume(id, ph, sig);
        assertEq(uint8(st), uint8(QyberRegistry.Status.Ok));
        assertEq(q, 41);
        assertTrue(registry.isUsed(id, 41));
        assertEq(registry.useOf(id, 41).l2Block, block.number + 1_000_000);
        assertEq(registry.useOf(id, 41).messageHash, mh);

        // Same bytes again (anyone can copy them from calldata): refused as Replay, no alarm, nothing changes.
        vm.recordLogs();
        vm.prank(alice);
        (st,) = registry.verifyAndConsume(id, ph, sig);
        assertEq(uint8(st), uint8(QyberRegistry.Status.Replay));
        assertEq(vm.getRecordedLogs().length, 0);
        assertEq(registry.tree(id).reuseAttempts, 0);

        // A valid signature at index 41 over a DIFFERENT message: only the key holder can make it.
        bytes32 ph2 = keccak256("firmware 1.0.1");
        bytes memory sig2 = _consumeSig(SEED_A, I_A, id, alice, ph2, 41);
        vm.expectEmit(true, true, true, true);
        emit ReuseAttempt(id, 41, alice, ph2, keccak256(registry.consumeMessage(id, alice, ph2)), mh, uint64(block.number + 1_000_000));
        vm.prank(alice);
        (st,) = registry.verifyAndConsume(id, ph2, sig2);
        assertEq(uint8(st), uint8(QyberRegistry.Status.ReuseAttempt));
        assertEq(registry.tree(id).reuseAttempts, 1);
        assertEq(registry.totalReuseAttempts(), 1);
        assertEq(registry.useOf(id, 41).messageHash, mh, "first use stays on record");
        assertEq(registry.usedCount(id), 2);
    }

    function test_consume_isBoundToConsumer() public {
        uint256 id = _register(alice, SEED_A, I_A);
        bytes32 ph = keccak256("vault action");
        bytes memory sig = _consumeSig(SEED_A, I_A, id, alice, ph, 7);
        vm.prank(mallory); // front-runs with alice's signature
        (QyberRegistry.Status st,) = registry.verifyAndConsume(id, ph, sig);
        assertEq(uint8(st), uint8(QyberRegistry.Status.BadSignature));
        assertFalse(registry.isUsed(id, 7), "index not burnt by an outsider");
    }

    function test_malformed_and_badSignature() public {
        uint256 id = _register(alice, SEED_A, I_A);
        bytes32 ph = keccak256("x");
        bytes memory sig = _consumeSig(SEED_A, I_A, id, alice, ph, 3);
        vm.startPrank(alice);
        // truncated
        bytes memory cut = new bytes(sig.length - 1);
        for (uint256 i = 0; i < cut.length; ++i) cut[i] = sig[i];
        (QyberRegistry.Status st,) = registry.verifyAndConsume(id, ph, cut);
        assertEq(uint8(st), uint8(QyberRegistry.Status.Malformed));
        // wrong LM-OTS typecode
        bytes memory t = bytes.concat(sig);
        t[7] = 0x04;
        (st,) = registry.verifyAndConsume(id, ph, t);
        assertEq(uint8(st), uint8(QyberRegistry.Status.Malformed));
        // q outside 0..1023
        t = bytes.concat(sig);
        t[2] = 0x04; // q = 0x0403
        (st,) = registry.verifyAndConsume(id, ph, t);
        assertEq(uint8(st), uint8(QyberRegistry.Status.Malformed));
        // q changed inside the range: signature no longer matches
        t = bytes.concat(sig);
        t[3] = 0x04;
        (st,) = registry.verifyAndConsume(id, ph, t);
        assertEq(uint8(st), uint8(QyberRegistry.Status.BadSignature));
        // one flipped byte in the middle
        t = bytes.concat(sig);
        t[1200] ^= 0x80;
        (st,) = registry.verifyAndConsume(id, ph, t);
        assertEq(uint8(st), uint8(QyberRegistry.Status.BadSignature));
        // other payload
        (st,) = registry.verifyAndConsume(id, keccak256("y"), sig);
        assertEq(uint8(st), uint8(QyberRegistry.Status.BadSignature));
        vm.stopPrank();
        assertEq(registry.usedCount(id), 1, "no refusal changed state");
    }

    function test_check_matchesConsume_withoutState() public {
        uint256 id = _register(alice, SEED_A, I_A);
        bytes32 ph = keccak256("p");
        bytes memory sig = _consumeSig(SEED_A, I_A, id, alice, ph, 9);
        (QyberRegistry.Status st, uint32 q, uint64 at,) = registry.check(id, alice, ph, sig);
        assertEq(uint8(st), uint8(QyberRegistry.Status.Ok));
        assertEq(q, 9);
        assertEq(at, 0);
        vm.prank(alice);
        registry.verifyAndConsume(id, ph, sig);
        (st,, at,) = registry.check(id, alice, ph, sig);
        assertEq(uint8(st), uint8(QyberRegistry.Status.Replay));
        assertEq(at, block.number + 1_000_000);
    }

    function test_verifyRaw_anyMessage() public {
        uint256 id = _register(alice, SEED_A, I_A);
        bytes memory m = bytes("plain message, no binding");
        bytes memory sig = _sign(SEED_A, I_A, 100, m);
        (bool ok, uint32 q) = registry.verifyRaw(id, m, sig);
        assertTrue(ok);
        assertEq(q, 100);
        (ok,) = registry.verifyRaw(id, bytes("other"), sig);
        assertFalse(ok);
    }

    function test_unknownTree_reverts() public {
        vm.expectRevert(abi.encodeWithSelector(QyberRegistry.UnknownTree.selector, 5));
        registry.verifyAndConsume(5, bytes32(0), "");
    }

    function test_bitmap_words() public {
        uint256 id = _register(alice, SEED_A, I_A);
        for (uint256 q = 255; q <= 257; ++q) {
            bytes32 ph = keccak256(abi.encode(q));
            bytes memory sig = _consumeSig(SEED_A, I_A, id, alice, ph, q);
            vm.prank(alice);
            registry.verifyAndConsume(id, ph, sig);
        }
        uint256[4] memory b = registry.bitmap(id);
        assertEq(b[0], 1 | (uint256(1) << 255));
        assertEq(b[1], 3);
        assertEq(registry.nextFree(id, 255), 258);
    }

    function testFuzz_noBitWithoutSignature(uint256 q, bytes32 junk) public {
        uint256 id = _register(alice, SEED_A, I_A);
        q = bound(q, 0, 1023);
        bytes memory sig = new bytes(2508);
        sig[2] = bytes1(uint8(q >> 8));
        sig[3] = bytes1(uint8(q));
        sig[7] = 0x03;
        sig[40 + 67 * 32 + 3] = 0x06;
        for (uint256 i = 8; i < 40; ++i) sig[i] = junk[i - 8];
        vm.prank(alice);
        (QyberRegistry.Status st,) = registry.verifyAndConsume(id, junk, sig);
        assertEq(uint8(st), uint8(QyberRegistry.Status.BadSignature));
        assertEq(registry.usedCount(id), 1);
    }

    function test_verifyPublicKey_rfc8554Vectors() public view {
        string memory json = vm.readFile("test/fixtures/rfc8554.json");
        for (uint256 c = 0; c < 2; ++c) {
            for (uint256 l = 0; l < 2; ++l) {
                string memory b = string.concat(".cases[", vm.toString(c), "].levels[", vm.toString(l), "]");
                bytes memory pub = vm.parseJsonBytes(json, string.concat(b, ".publicKey"));
                bytes memory m = vm.parseJsonBytes(json, string.concat(b, ".message"));
                bytes memory sig = vm.parseJsonBytes(json, string.concat(b, ".signature"));
                (bool ok,) = registry.verifyPublicKey(pub, m, sig);
                assertTrue(ok);
                m[0] ^= 0x01;
                (ok,) = registry.verifyPublicKey(pub, m, sig);
                assertFalse(ok);
            }
        }
        (bool bad,) = registry.verifyPublicKey(hex"00", "", "");
        assertFalse(bad);
    }
}
