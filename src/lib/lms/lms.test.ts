import { test } from "node:test";
import assert from "node:assert/strict";
import vectors from "./rfc8554-vectors.json" with { type: "json" };
import {
  buildTree,
  bytesToHex,
  decodePublicKey,
  decodeSignature,
  deriveC,
  hexToBytes,
  signAt,
  treePublicKey,
  verify,
  verifyDetailed,
  encodePublicKey,
} from "./lms.ts";

const level = (c: number, l: number) => {
  const v = vectors.cases[c].levels[l];
  return { pub: decodePublicKey(hexToBytes(v.publicKey)), msg: hexToBytes(v.message), sig: hexToBytes(v.signature) };
};

test("RFC 8554 Appendix F: all four single-tree signatures verify", () => {
  for (const c of [0, 1]) for (const l of [0, 1]) {
    const { pub, msg, sig } = level(c, l);
    assert.equal(verify(pub, msg, sig), true, `case ${c + 1} level ${l}`);
  }
});

test("RFC 8554 Test Case 2 level 0 is H10/W4, the set useQyber registers", () => {
  const { pub, sig } = level(1, 0);
  assert.equal(pub.lmsType, 6);
  assert.equal(pub.otsType, 3);
  assert.equal(sig.length, 2508);
  assert.equal(decodeSignature(sig).q, 3);
});

test("one flipped byte in message, I, q, C, y, type codes or path fails", () => {
  const { pub, msg, sig } = level(1, 0);
  const m2 = msg.slice();
  m2[0] ^= 1;
  assert.equal(verify(pub, m2, sig), false);
  const I2 = pub.I.slice();
  I2[15] ^= 1;
  assert.equal(verify({ ...pub, I: I2 }, msg, sig), false);
  for (const at of [3, 7, 8, 40, 40 + 66 * 32 + 31, 40 + 67 * 32 + 3, 40 + 67 * 32 + 4, sig.length - 1]) {
    const s2 = sig.slice();
    s2[at] ^= 1;
    const r = verifyDetailed(pub, msg, s2);
    assert.equal(r.ok, false, `byte ${at}`);
  }
});

test("keys derived from the RFC's Test Case 2 SEED and I reproduce its public key and its q = 3 signature byte for byte", () => {
  const p = vectors.cases[1].privateTop!;
  const tree = buildTree(6, 3, hexToBytes(p.I), hexToBytes(p.seed));
  const expected = vectors.cases[1].levels[0];
  assert.equal(bytesToHex(encodePublicKey(treePublicKey(tree))), expected.publicKey);
  const sig = signAt(tree, 3, hexToBytes(expected.message));
  const expC = decodeSignature(hexToBytes(expected.signature)).C;
  assert.equal(bytesToHex(deriveC(tree.I, tree.seed, 3)), bytesToHex(expC), "C derivation matches the RFC's signer");
  assert.equal(bytesToHex(sig), expected.signature);
});

test("sign then verify at several leaves of a fresh tree; a signature does not move to another message", () => {
  const I = new Uint8Array(16).fill(7);
  const seed = new Uint8Array(32).fill(9);
  const tree = buildTree(5, 4, I, seed);
  const pub = treePublicKey(tree);
  for (const q of [0, 1, 17, 31]) {
    const msg = new TextEncoder().encode(`message ${q}`);
    const sig = signAt(tree, q, msg);
    assert.equal(verify(pub, msg, sig), true);
    assert.equal(verify(pub, new TextEncoder().encode(`message ${q + 1}`), sig), false);
  }
  assert.throws(() => signAt(tree, 32, new Uint8Array()));
});

import cross from "../../../contracts/test/fixtures/cross-pyhsslms.json" with { type: "json" };

test("signatures made by pyhsslms (an independent LMS implementation) verify here, and a changed message does not", () => {
  const pub = decodePublicKey(hexToBytes(cross.publicKey));
  assert.equal(pub.lmsType, 6);
  for (const s of cross.signatures) {
    const msg = hexToBytes(s.message);
    assert.equal(verify(pub, msg, hexToBytes(s.signature)), true);
    const other = new Uint8Array([...msg, 1]);
    assert.equal(verify(pub, other, hexToBytes(s.signature)), false);
  }
});

test("a failed check names the root of the public key it was given, not a registered tree", () => {
  const { pub, msg, sig } = level(1, 0);
  const m2 = msg.slice();
  m2[0] ^= 1;
  const r = verifyDetailed(pub, m2, sig);
  assert.equal(r.ok, false);
  assert.equal(r.ok ? "" : r.reason, "signature does not lead to this public key's root");
});
