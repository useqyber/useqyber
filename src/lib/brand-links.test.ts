import { test } from "node:test";
import assert from "node:assert/strict";
import { BRAND, SOURCE, hasGithub } from "../config/brand";

test("the X link and handle come from one X_HANDLE", () => {
  assert.equal(BRAND.hasX, true);
  assert.equal(BRAND.x, "https://x.com/useqyber");
  assert.equal(BRAND.xHandle, "@useqyber");
});

test("the source link counts only for a full owner/repo GitHub URL", () => {
  assert.equal(BRAND.github, "https://github.com/useqyber/useqyber");
  assert.equal(hasGithub, true);
  assert.equal(SOURCE.published, true);
});
