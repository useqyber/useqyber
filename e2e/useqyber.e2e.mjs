// End-to-end test of Stage 1 in a real browser against a local anvil chain (chain id 4663) and an e2e build of the site.
// Wallets are injected over EIP-6963 (a MetaMask-like provider backed by anvil's unlocked accounts, plus a Phantom entry
// that must show as disabled). The CLI is used once, on a backup downloaded from the browser, for the deliberate reuse.
// Usage: PW_DIR=<folder with playwright-core> CHROME=<chrome binary> node e2e/useqyber.e2e.mjs [site] [anvil]
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { encodeFunctionData, keccak256, toBytes } from "viem";

const ART = JSON.parse(readFileSync(new URL("../src/lib/contracts/artifacts.json", import.meta.url), "utf8")).contracts;
const require = createRequire(`${process.env.PW_DIR}/package.json`);
const { chromium } = require("playwright-core");
const SITE = process.argv[2] || "http://localhost:4961";
const ANVIL = process.argv[3] || "http://127.0.0.1:4981";
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const C = JSON.parse(process.env.NEXT_PUBLIC_QYBER_TEST_CONTRACTS);
const PASS = "correct horse battery staple";

let rid = 0;
const rpc = async (method, params = []) => {
  const r = await (await fetch(ANVIL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rid, method, params }) })).json();
  if (r.error) throw new Error(r.error.message);
  return r.result;
};
const [OWNER, , BOB] = await rpc("eth_accounts");

let passed = 0;
let page;
const results = [];
async function step(name, fn) {
  const t = Date.now();
  try {
    await fn();
    passed++;
    results.push(`ok   ${name} (${Date.now() - t} ms)`);
    console.log(`ok   ${name}`);
  } catch (e) {
    results.push(`FAIL ${name}: ${e.message}`);
    if (process.env.SHOT) await page?.screenshot({ path: process.env.SHOT, fullPage: false }).catch(() => {});
    if (process.env.SHOT) console.log((await page?.locator("main").innerText().catch(() => "")).slice(0, 3000));
    console.log(`FAIL ${name}: ${e.stack}`);
    throw e;
  }
}

// Injected before any page script. The wallet starts on chain 1, so connecting must switch and, on 4902, add chain 4663.
const inject = ({ account, anvil }) => {
  // Like a real wallet, the selected chain survives page loads.
  let chain = localStorage.getItem("__fakeChain") || "0x1";
  window.__added = JSON.parse(localStorage.getItem("__fakeAdded") || "null");
  const listeners = {};
  const send = async (method, params) => {
    const r = await (await fetch(anvil, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json();
    if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code, data: r.error.data });
    return r.result;
  };
  const mm = {
    isMetaMask: true,
    request: async ({ method, params = [] }) => {
      window.__walletCalls = (window.__walletCalls || []).concat(method);
      if (method === "eth_requestAccounts" || method === "eth_accounts") return [account];
      if (method === "eth_chainId") return chain;
      if (method === "wallet_switchEthereumChain") {
        if (!window.__added) throw Object.assign(new Error("Unrecognized chain"), { code: 4902 });
        chain = params[0].chainId;
        localStorage.setItem("__fakeChain", chain);
        (listeners.chainChanged || []).forEach((f) => f(chain));
        return null;
      }
      if (method === "wallet_addEthereumChain") {
        window.__added = params[0];
        localStorage.setItem("__fakeAdded", JSON.stringify(params[0]));
        chain = params[0].chainId;
        localStorage.setItem("__fakeChain", chain);
        (listeners.chainChanged || []).forEach((f) => f(chain));
        return null;
      }
      if (method === "wallet_requestPermissions" || method === "wallet_revokePermissions") return [];
      if (method === "eth_sendTransaction") {
        const tx = { ...params[0] };
        delete tx.type;
        return send("eth_sendTransaction", [tx]);
      }
      return send(method, params);
    },
    on: (ev, f) => ((listeners[ev] = listeners[ev] || []).push(f), mm),
    removeListener: (ev, f) => ((listeners[ev] = (listeners[ev] || []).filter((x) => x !== f)), mm),
  };
  const phantom = { request: async () => { throw Object.assign(new Error("Phantom: unsupported network"), { code: 4901 }); }, on: () => phantom, removeListener: () => phantom };
  const icon = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxIiBoZWlnaHQ9IjEiLz4=";
  const announce = () => {
    window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: "mm-1", name: "MetaMask", icon, rdns: "io.metamask" }, provider: mm }) }));
    window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: "ph-1", name: "Phantom", icon, rdns: "app.phantom" }, provider: phantom }) }));
  };
  window.addEventListener("eip6963:requestProvider", announce);
  announce();
};

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 }, acceptDownloads: true, reducedMotion: "reduce" });
await ctx.addInitScript(inject, { account: OWNER, anvil: ANVIL });
page = await ctx.newPage();
page.on("dialog", (d) => d.accept());
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));

async function connect(p) {
  await p.getByTestId("nav-connect").first().click();
  await p.getByTestId("wallet-dialog").waitFor();
  await p.getByTestId("wallet-io.metamask").click();
  await p.getByTestId("account-chip").waitFor({ timeout: 15000 });
}
async function unlock() {
  await page.waitForTimeout(300);
  if (await page.getByTestId("unlock-pass").count()) {
    await page.getByTestId("unlock-pass").fill(PASS);
    await page.getByTestId("unlock-go").click();
    await page.getByTestId("unlock-pass").waitFor({ state: "detached", timeout: 20000 });
  }
}
const txDone = (p, re, timeout = 60000) => p.waitForFunction((s) => new RegExp(s).test([...document.querySelectorAll('[data-testid="tx-state"]')].map((e) => e.textContent).join(" ")), re.source, { timeout });
const vaultApi = async (id) => (await fetch(`${SITE}/api/vault/${id}`)).json();
const waitApi = async (fn, ok, tries = 25) => {
  for (let i = 0; i < tries; i++) {
    const v = await fn();
    if (ok(v)) return v;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("API did not reach the expected state");
};

await step("home: before any signature, the proof runs the RFC 8554 vectors in the browser and verifyPublicKey on chain", async () => {
  await page.goto(`${SITE}/`, { waitUntil: "networkidle" });
  await page.getByTestId("proof-run").click();
  await page.waitForFunction(() => /verifyPublicKey/.test(document.querySelector('[data-testid="proof-steps"]')?.textContent || ""), null, { timeout: 30000 });
  const t = await page.getByTestId("proof-steps").textContent();
  assert.match(t, /No consumed signature on chain yet/);
  assert.equal((t.match(/verified in this browser, valid/g) || []).length, 4);
  assert.match(t, /one message byte changed: refused/);
  assert.match(t, /test case 2 level 0 \(H10\/W4\): valid/);
  assert.equal(await page.locator('[data-testid="proof-steps"] .pill.bad').count(), 0);
});

await step("wallet dialog: MetaMask ready, Phantom listed but disabled, WalletConnect not configured; connect adds chain 4663", async () => {
  await page.getByTestId("nav-connect").first().click();
  await page.getByTestId("wallet-dialog").waitFor();
  assert.equal(await page.getByTestId("wallet-app.phantom").isDisabled(), true);
  assert.match(await page.getByTestId("wallet-app.phantom").textContent(), /Not supported/);
  assert.match(await page.getByTestId("wallet-walletconnect").textContent(), /Not configured on this site yet/);
  assert.match(await page.getByTestId("wallet-dialog").textContent(), /chain id 4663/);
  await page.getByTestId("wallet-io.metamask").click();
  await page.getByTestId("account-chip").waitFor({ timeout: 15000 });
  const added = await page.evaluate(() => window.__added);
  assert.equal(added.chainId, "0x1237");
  await page.getByTestId("account-chip").click();
  await page.getByTestId("account-menu").waitFor();
  assert.match(await page.getByTestId("account-balance").textContent(), /ETH/);
  assert.match(await page.getByTestId("account-network").textContent(), /Robinhood Chain/);
  await page.keyboard.press("Escape");
});

let backupAfterRegister = "";
await step("keys: make a tree in the Web Worker, stored encrypted; register it with proof of possession", async () => {
  await page.goto(`${SITE}/keys`, { waitUntil: "networkidle" });
  await page.getByTestId("keygen-pass").fill(PASS);
  await page.getByTestId("keygen-pass2").fill(PASS);
  await page.getByTestId("keygen-go").click();
  await page.getByTestId("key-next").waitFor({ timeout: 60000 });
  assert.match(await page.getByTestId("key-next").textContent(), /^0 of 1,024/);
  const stored = await page.evaluate(async () => {
    const db = await new Promise((res) => { const r = indexedDB.open("qy1.lms-keys"); r.onsuccess = () => res(r.result); });
    const all = await new Promise((res) => { const r = db.transaction("trees").objectStore("trees").getAll(); r.onsuccess = () => res(r.result); });
    return all.map((x) => x.file);
  });
  assert.equal(stored.length, 1);
  assert.doesNotMatch(stored[0], /"seed"/, "seed must not be stored in clear");
  await unlock();
  await page.getByTestId("register-go").click();
  // The register box gives way to the signing box once the tree id is linked.
  await page.waitForFunction(() => /ON CHAINtree 1|On chaintree 1/i.test(document.querySelector('[data-testid="key-panel"]')?.textContent || ""), null, { timeout: 60000 });
  assert.match(await page.getByTestId("key-next").textContent(), /^1 of 1,024/);
  const [d] = await Promise.all([page.waitForEvent("download"), page.getByTestId("key-export").click()]);
  backupAfterRegister = readFileSync(await d.path(), "utf8");
  assert.equal(JSON.parse(backupAfterRegister).nextQ, 1);
});

await step("keys: sign for my own address (chain map read first), then record it with verifyAndConsume", async () => {
  await unlock();
  await page.getByTestId("sign-consumer").fill(OWNER);
  await page.getByTestId("sign-payload").fill("first consumed message");
  await page.getByTestId("sign-go").click();
  await page.getByTestId("sign-out").waitFor({ timeout: 60000 });
  assert.match(await page.getByTestId("sign-out").textContent(), /Index 1 is now marked used/);
  assert.match(await page.getByTestId("key-next").textContent(), /^2 of 1,024/);
  await page.getByText("Record it now: verifyAndConsume from my wallet").click();
  await page.waitForFunction(() => /Transaction 0x/.test(document.querySelector('[data-testid="sign-out"]')?.textContent || ""), null, { timeout: 30000 });
  const used = Number(BigInt(await rpc("eth_call", [{ to: C.registry, data: encodeFunctionData({ abi: ART.QyberRegistry.abi, functionName: "usedCount", args: [1n] }) }, "latest"])));
  assert.equal(used, 2);
});

await step("import of an older backup never lowers the next index", async () => {
  const dir = mkdtempSync(join(tmpdir(), "qy-"));
  const f = join(dir, "old.json");
  writeFileSync(f, backupAfterRegister);
  await page.getByTestId("import-file").setInputFiles(f);
  await page.getByTestId("import-pass").fill(PASS);
  await page.getByTestId("import-go").click();
  await page.getByText(/Merged with the copy already here. Next index is now 2/).waitFor({ timeout: 30000 });
});

await step("home: check the real recorded signature in the browser and through eth_call; Replay it is refused", async () => {
  await page.goto(`${SITE}/`, { waitUntil: "networkidle" });
  await waitApi(async () => (await fetch(`${SITE}/api/signature/latest`)).json(), (j) => j.found);
  await page.getByTestId("proof-run").click();
  await page.waitForFunction(() => /verifyRaw/.test(document.querySelector('[data-testid="proof-steps"]')?.textContent || ""), null, { timeout: 30000 });
  const t = await page.getByTestId("proof-steps").textContent();
  assert.match(t, /tree 1, index 1/);
  assert.match(t, /Verified in this browser \(RFC 8554, \d+ ms\): valid, index 1/);
  assert.match(t, /verifyRaw through eth_call: valid, index 1/);
  assert.equal(await page.locator('[data-testid="proof-steps"] .pill.bad').count(), 0);
  await page.getByTestId("proof-replay").click();
  await page.getByTestId("proof-replay-result").waitFor();
  assert.match(await page.getByTestId("proof-replay-result").textContent(), /^refused: index 1 already used at block \d/);
});

let cliRef = "";
await step("CLI on the browser backup: deliberate reuse of index 1 is refused on chain and kept as a ReuseAttempt", async () => {
  const dir = mkdtempSync(join(tmpdir(), "qy-"));
  const [d] = await Promise.all([page.waitForEvent("download"), page.goto(`${SITE}/keys`, { waitUntil: "networkidle" }).then(() => page.getByTestId("key-export").click())]);
  const key = join(dir, "k.json");
  writeFileSync(key, readFileSync(await d.path(), "utf8"));
  writeFileSync(join(dir, "p.txt"), PASS);
  const ph = keccak256(toBytes("a different message on index 1"));
  const out = execFileSync("npx", ["tsx", "cli/useqyber.ts", "sign", "--key", key, "--passphrase-file", join(dir, "p.txt"), "--rpc", ANVIL, "--registry", C.registry, "--tree", "1", "--consumer", OWNER, "--payload-hash", ph, "--deliberate-reuse", "1", "--i-understand-this-weakens-the-index"], { encoding: "utf8" });
  const sig = out.match(/signature\s+(0x[0-9a-f]+)/)[1];
  const hash = await rpc("eth_sendTransaction", [{ from: OWNER, to: C.registry, data: encodeFunctionData({ abi: ART.QyberRegistry.abi, functionName: "verifyAndConsume", args: [1n, ph, sig] }), gas: "0x7a120" }]);
  const r = await rpc("eth_getTransactionReceipt", [hash]);
  assert.equal(r.status, "0x1", "a reuse attempt must not revert, or the evidence would vanish");
  cliRef = hash;
  const attempts = Number(BigInt(await rpc("eth_call", [{ to: C.registry, data: encodeFunctionData({ abi: ART.QyberRegistry.abi, functionName: "totalReuseAttempts" }) }, "latest"])));
  assert.equal(attempts, 1);
  await page.goto(`${SITE}/tree/1`, { waitUntil: "networkidle" });
  await page.getByTestId("tree-attempts").waitFor({ timeout: 30000 });
  assert.match(await page.getByTestId("tree-used").textContent(), /^2 of 1,024/);
  assert.equal(await page.locator('[data-testid="index-map"] i.r').count(), 1);
});

await step("browser refuses to sign when the chain is ahead of the local copy", async () => {
  // Push the chain ahead: the CLI signs index 2 and 3 from a copy, so the browser copy (next 2) is behind.
  const dir = mkdtempSync(join(tmpdir(), "qy-"));
  await page.goto(`${SITE}/keys`, { waitUntil: "networkidle" });
  const [d] = await Promise.all([page.waitForEvent("download"), page.getByTestId("key-export").click()]);
  const key = join(dir, "k.json");
  writeFileSync(key, readFileSync(await d.path(), "utf8"));
  writeFileSync(join(dir, "p.txt"), PASS);
  for (const n of ["cli-a", "cli-b"]) {
    const ph = keccak256(toBytes(n));
    const out = execFileSync("npx", ["tsx", "cli/useqyber.ts", "sign", "--key", key, "--passphrase-file", join(dir, "p.txt"), "--rpc", ANVIL, "--registry", C.registry, "--tree", "1", "--consumer", OWNER, "--payload-hash", ph], { encoding: "utf8" });
    const sig = out.match(/signature\s+(0x[0-9a-f]+)/)[1];
    await rpc("eth_sendTransaction", [{ from: OWNER, to: C.registry, data: encodeFunctionData({ abi: ART.QyberRegistry.abi, functionName: "verifyAndConsume", args: [1n, ph, sig] }), gas: "0x7a120" }]);
  }
  await page.reload({ waitUntil: "networkidle" });
  await page.getByText(/This copy is behind/).waitFor({ timeout: 20000 });
  await unlock();
  await page.getByTestId("sign-consumer").fill(OWNER);
  await page.getByTestId("sign-payload").fill("should be refused");
  await page.getByTestId("sign-go").click();
  await page.getByText(/Not signed: the chain shows index 3 already used/).waitFor({ timeout: 20000 });
  assert.match(await page.getByTestId("key-next").textContent(), /^2 of 1,024/, "a refused signature must not move the state");
  await page.getByText("Move this copy forward to 4").click();
  await page.waitForFunction(() => /^4 of/.test(document.querySelector('[data-testid="key-next"]')?.textContent || ""), null, { timeout: 15000 });
});

await step("vault: open for tree 1, deposit 1 ETH, release 0.25 ETH to another address with wallet + LMS", async () => {
  await page.goto(`${SITE}/vault`, { waitUntil: "networkidle" });
  await page.getByTestId("key-select").selectOption({ index: 1 });
  await page.getByTestId("vault-create-go").click();
  await page.getByText(/Vault 1 opened/).waitFor({ timeout: 60000 });
  await page.goto(`${SITE}/vault/1`, { waitUntil: "networkidle" });
  await page.getByTestId("deposit-amt").fill("1");
  await page.getByTestId("deposit-go").click();
  await txDone(page, /Deposit: done/);
  const before = BigInt(await rpc("eth_getBalance", [BOB, "latest"]));
  await unlock();
  await page.getByTestId("release-to").fill(BOB);
  await page.getByTestId("release-amt").fill("0.25");
  await page.getByTestId("release-go").click();
  await txDone(page, /Release: done/, 90000);
  const after = BigInt(await rpc("eth_getBalance", [BOB, "latest"]));
  assert.equal(after - before, 250000000000000000n);
  await waitApi(() => vaultApi(1), (v) => v.balanceWei === "750000000000000000");
});

await step("vault: a wallet-only exit shows a 30-day countdown; an LMS signature cancels it", async () => {
  await page.getByTestId("start-exit-go").click();
  await txDone(page, /Start exit: done/);
  await page.reload({ waitUntil: "networkidle" });
  await page.getByTestId("exit-countdown").waitFor({ timeout: 30000 });
  assert.match(await page.getByTestId("exit-countdown").textContent(), /(29|30)d/);
  await unlock();
  await page.getByTestId("cancel-exit-go").click();
  await txDone(page, /Cancel exit: done/, 90000);
  await waitApi(() => vaultApi(1), (v) => v.exitReadyAt === 0);
});

await step("vault: after 30 days the owner wallet finishes the exit; the whole balance goes to the owner address", async () => {
  await page.reload({ waitUntil: "networkidle" });
  await page.getByTestId("start-exit-go").click();
  await txDone(page, /Start exit: done/);
  await rpc("evm_increaseTime", [30 * 86400 + 60]);
  await rpc("evm_mine", []);
  await page.reload({ waitUntil: "networkidle" });
  await page.getByTestId("exit-countdown").waitFor({ timeout: 30000 });
  await page.waitForFunction(() => !document.querySelector('[data-testid="finish-exit-go"]')?.hasAttribute("disabled"), null, { timeout: 30000 }).catch(() => {});
  // The browser clock is not anvil's clock: finish through the page when its button is enabled, otherwise from the wallet.
  if (await page.getByTestId("finish-exit-go").isEnabled()) {
    await page.getByTestId("finish-exit-go").click();
    await txDone(page, /Finish exit: done/);
  } else {
    await rpc("eth_sendTransaction", [{ from: OWNER, to: C.vault, data: encodeFunctionData({ abi: ART.QyberGuardedVault.abi, functionName: "finishExit", args: [1n] }) }]);
  }
  await waitApi(() => vaultApi(1), (v) => v.balanceWei === "0");
});

await step("evidence: events and gas from real receipts are listed; proof API sees the counters", async () => {
  await page.goto(`${SITE}/evidence`, { waitUntil: "networkidle" });
  await page.getByTestId("gas-table").waitFor({ timeout: 30000 });
  const j = await (await fetch(`${SITE}/api/proof`)).json();
  assert.equal(j.counters.trees, 1);
  assert.equal(j.counters.reuseAttempts, 1);
  assert.ok(j.contracts.QyberRegistry.hasCode);
  assert.ok(cliRef);
});

await step("disconnect clears the chip", async () => {
  await page.getByTestId("account-chip").click();
  await page.getByTestId("account-disconnect").click();
  await page.getByTestId("nav-connect").first().waitFor();
});

await step("navbar and pages fit at 360-1440 before and after connecting", async () => {
  for (const connected of [false, true]) {
    for (const w of [360, 390, 768, 1024, 1280, 1440]) {
      const c2 = await browser.newContext({ viewport: { width: w, height: 900 }, reducedMotion: "reduce" });
      await c2.addInitScript(inject, { account: OWNER, anvil: ANVIL });
      const p = await c2.newPage();
      for (const path of ["/", "/keys", "/vault/1", "/tree/1", "/docs"]) {
        await p.goto(`${SITE}${path}`, { waitUntil: "networkidle" });
        if (connected && path === "/") await connect(p);
        const r = await p.evaluate(() => {
          const h = document.querySelector("header.hdr .hdr-in");
          const over = [...h.querySelectorAll("*")].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 0.5).length;
          return { over, sw: document.documentElement.scrollWidth - window.innerWidth, hh: h.getBoundingClientRect().height };
        });
        assert.equal(r.over, 0, `header overflows at ${w} connected=${connected} ${path}`);
        assert.equal(r.sw, 0, `page scrolls sideways at ${w} ${path}`);
        assert.ok(r.hh <= 64, `header wraps at ${w}`);
      }
      await c2.close();
    }
  }
});

await step("no page errors", async () => {
  assert.deepEqual(errors, []);
});

await browser.close();
console.log(`\n${passed}/${results.length} steps passed`);
