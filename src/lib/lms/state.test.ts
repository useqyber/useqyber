import { test } from "node:test";
import assert from "node:assert/strict";
import { chooseIndex, countUsed, highestUsed, isUsedBit, mergeNext } from "./state.ts";

test("bitmap helpers", () => {
  const w = [1n | (1n << 255n), 3n, 0n, 1n << 255n];
  assert.equal(highestUsed(w), 1023);
  assert.equal(countUsed(w), 5);
  assert.equal(isUsedBit(w, 256), true);
  assert.equal(isUsedBit(w, 258), false);
  assert.equal(highestUsed([0n, 0n, 0n, 0n]), -1);
});

test("chooseIndex refuses when the chain is at or ahead of local state, or unreadable", () => {
  assert.deepEqual(chooseIndex(0, [0n, 0n, 0n, 0n]), { ok: true, q: 0 });
  assert.equal(chooseIndex(41, [1n << 41n, 0n, 0n, 0n]).ok, false);
  assert.deepEqual(chooseIndex(42, [1n << 41n, 0n, 0n, 0n]), { ok: true, q: 42 });
  assert.equal(chooseIndex(5, null).ok, false);
  assert.equal(chooseIndex(1024, [0n, 0n, 0n, 0n]).ok, false);
});

test("mergeNext takes the largest source", () => {
  assert.equal(mergeNext(3, 9, undefined, 7), 9);
  assert.equal(mergeNext(), 0);
});
