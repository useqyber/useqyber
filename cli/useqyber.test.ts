import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run, writeAtomic, type Chain } from "./useqyber.ts";
import { decodePublicKey, decodeSignature, hexToBytes, verify } from "../src/lib/lms/lms.ts";
import { consumeMessage } from "../src/lib/qyber/messages.ts";
import { parseKeyFile } from "../src/lib/lms/keyfile.ts";

const REG = "0x00000000000000000000000000000000000000aa";
const ME = "0x00000000000000000000000000000000000000bb";
const PH = "0x" + "11".repeat(32);

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "qyber-cli-"));
  const pass = join(dir, "pass.txt");
  writeFileSync(pass, "correct horse battery staple\n");
  return { dir, pass, key: join(dir, "k.json") };
}

function fakeChain(words: bigint[]): Chain {
  return {
    chainId: 4663,
    bitmap: async () => words,
    vaultState: async () => { throw new Error("no vault"); },
  };
}

async function cli(argv: string[], chain: Chain) {
  const lines: string[] = [];
  const code = await run(argv, { out: (s) => lines.push(s), passphrase: async () => "" }, () => chain);
  return { code, text: lines.join("\n") };
}

test("selftest passes the RFC 8554 vectors", async () => {
  const r = await cli(["selftest"], fakeChain([0n, 0n, 0n, 0n]));
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /5\/5 passed/);
});

test("keygen, sign (state saved first), and the chain check that refuses a stale state", async () => {
  const s = setup();
  assert.equal((await cli(["keygen", "--out", s.key, "--passphrase-file", s.pass], fakeChain([]))).code, 0);
  const f0 = parseKeyFile(readFileSync(s.key, "utf8"));
  assert.equal(f0.nextQ, 0);
  assert.ok(!readFileSync(s.key, "utf8").includes('"seed"'), "seed is not in clear");

  // chain shows index 0 used (registration), local next is 0 -> refuse
  const stale = await cli(["sign", "--key", s.key, "--passphrase-file", s.pass, "--registry", REG, "--tree", "1", "--consumer", ME, "--payload-hash", PH], fakeChain([1n, 0n, 0n, 0n])).catch((e) => ({ code: -1, text: String(e) }));
  assert.equal(stale.code, -1);
  assert.match(stale.text, /behind/);

  // move forward, then sign at 1
  await cli(["advance", "--key", s.key, "--passphrase-file", s.pass, "--to", "1"], fakeChain([]));
  const r = await cli(["sign", "--key", s.key, "--passphrase-file", s.pass, "--registry", REG, "--tree", "1", "--consumer", ME, "--payload-hash", PH], fakeChain([1n, 0n, 0n, 0n]));
  assert.equal(r.code, 0, r.text);
  const sig = hexToBytes(r.text.match(/signature\s+0x([0-9a-f]+)/)![1]);
  assert.equal(decodeSignature(sig).q, 1);
  assert.equal(parseKeyFile(readFileSync(s.key, "utf8")).nextQ, 2, "state advanced");
  const pub = decodePublicKey(hexToBytes(r.text.length ? (await cli(["info", "--key", s.key], fakeChain([]))).text.match(/public key (\w+)/)![1] : ""));
  assert.equal(verify(pub, hexToBytes(consumeMessage(4663, REG as `0x${string}`, ME as `0x${string}`, 1n, PH as `0x${string}`)), sig), true);
  // chain unreadable -> refuse to sign blind
  const blind = await run(["sign", "--key", s.key, "--passphrase-file", s.pass, "--registry", REG, "--tree", "1", "--consumer", ME, "--payload-hash", PH],
    { out: () => {}, passphrase: async () => "" },
    () => ({ chainId: 4663, bitmap: async () => { throw new Error("offline"); }, vaultState: async () => { throw new Error(""); } })).catch((e) => String(e));
  assert.match(String(blind), /refusing to sign blind/);
});

test("advance never moves backwards; wrong passphrase fails", async () => {
  const s = setup();
  await cli(["keygen", "--out", s.key, "--passphrase-file", s.pass], fakeChain([]));
  await cli(["advance", "--key", s.key, "--passphrase-file", s.pass, "--to", "9"], fakeChain([]));
  await cli(["advance", "--key", s.key, "--passphrase-file", s.pass, "--to", "3"], fakeChain([]));
  assert.equal(parseKeyFile(readFileSync(s.key, "utf8")).nextQ, 9);
  const bad = join(s.dir, "bad.txt");
  writeFileSync(bad, "not the passphrase at all");
  await assert.rejects(cli(["advance", "--key", s.key, "--passphrase-file", bad, "--to", "10"], fakeChain([])), /wrong passphrase/);
});

test("deliberate reuse needs a used index and an explicit flag", async () => {
  const s = setup();
  await cli(["keygen", "--out", s.key, "--passphrase-file", s.pass], fakeChain([]));
  const base = ["sign", "--key", s.key, "--passphrase-file", s.pass, "--registry", REG, "--tree", "1", "--consumer", ME, "--payload-hash", PH];
  await assert.rejects(cli([...base, "--deliberate-reuse", "5"], fakeChain([1n, 0n, 0n, 0n])), /not used on chain/);
  await assert.rejects(cli([...base, "--deliberate-reuse", "0"], fakeChain([1n, 0n, 0n, 0n])), /i-understand/);
  const r = await cli([...base, "--deliberate-reuse", "0", "--i-understand-this-weakens-the-index"], fakeChain([1n, 0n, 0n, 0n]));
  assert.equal(r.code, 0);
  assert.match(r.text, /DELIBERATE REUSE of index 0/);
  assert.equal(parseKeyFile(readFileSync(s.key, "utf8")).nextQ, 0, "deliberate reuse does not touch the state");
});

test("key file writes never follow a pre-placed temp file or symlink", () => {
  const s = setup();
  const target = join(s.dir, "victim.txt");
  writeFileSync(target, "untouched");
  const tmp = join(s.dir, "k.json.tmp-fixed");
  symlinkSync(target, tmp);
  assert.throws(() => writeAtomic(s.key, "{}", tmp), /EEXIST/);
  assert.equal(readFileSync(target, "utf8"), "untouched");
  assert.equal(existsSync(s.key), false);
  writeAtomic(s.key, "{\"ok\":1}");
  assert.equal(readFileSync(s.key, "utf8"), '{"ok":1}');
});
