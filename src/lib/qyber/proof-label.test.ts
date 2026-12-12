import { test } from "node:test";
import assert from "node:assert/strict";
import { initialRecorded, proofButtonLabel, proofHeadingTail } from "./proof-label.ts";

test("the one-click label only says 'real signature' once one is recorded on chain", () => {
  assert.equal(proofButtonLabel(true), "Check a real signature");
  assert.equal(proofButtonLabel(false), "Check the RFC 8554 test signatures");
  assert.equal(proofButtonLabel(null), "Check a signature");
  assert.equal(proofHeadingTail(true), "Then try to use it twice.");
  assert.doesNotMatch(proofHeadingTail(false), /twice/);
});

test("without deployed contracts the label starts in the test-vector state", () => {
  assert.equal(initialRecorded(false), false);
  assert.equal(proofButtonLabel(initialRecorded(false)), "Check the RFC 8554 test signatures");
  assert.equal(initialRecorded(true), null);
});
