// Checks a useQyber deployment against this source tree, read-only, with no keys:
//   1. the RPC answers chain id 4663;
//   2. the runtime code at QyberRegistry and QyberGuardedVault equals the compiled code in src/lib/contracts/artifacts.json
//      (the vault's one immutable, the registry address, is compared against the expected value, not skipped);
//   3. QyberGuardedVault.registry() is the QyberRegistry above, and the registry's fixed parameters are H10 / W4.
// Usage: node scripts/verify-deployment.mjs [--rpc URL]   (RPC default: ROBINHOOD_RPC_URL or the public RPC)
import { readFileSync } from "node:fs";
import { decodeFunctionResult, encodeFunctionData } from "viem";

const arg = (k) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : null;
};
const RPC = arg("--rpc") || process.env.ROBINHOOD_RPC_URL || "https://rpc.mainnet.chain.robinhood.com";
const art = JSON.parse(readFileSync(new URL("../src/lib/contracts/artifacts.json", import.meta.url), "utf8")).contracts;
const dep = JSON.parse(readFileSync(new URL("../src/config/deployment.json", import.meta.url), "utf8"));
const test = process.env.NEXT_PUBLIC_QYBER_TEST_CONTRACTS ? JSON.parse(process.env.NEXT_PUBLIC_QYBER_TEST_CONTRACTS) : {};
const registry = test.registry || dep.registry;
const vault = test.vault || dep.vault;

let id = 0;
const rpc = async (method, params = []) => {
  const r = await (await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) })).json();
  if (r.error) throw new Error(`${method}: ${r.error.message}`);
  return r.result;
};
let failed = 0;
const check = (ok, text) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${text}`);
  if (!ok) failed++;
};
const word = (addr) => addr.toLowerCase().replace(/^0x/, "").padStart(64, "0");

function expected(a, values) {
  let hex = a.runtime.replace(/^0x/, "").toLowerCase();
  for (const im of a.immutables) {
    const v = values[im.name];
    if (!v) throw new Error(`no expected value for immutable ${im.name}`);
    hex = hex.slice(0, im.start * 2) + v + hex.slice((im.start + im.length) * 2);
  }
  return hex;
}

if (!registry || !vault) {
  console.log("Not deployed yet: src/config/deployment.json has no addresses. Nothing to check.");
  process.exit(0);
}
const chainId = Number(BigInt(await rpc("eth_chainId")));
check(chainId === 4663, `chain id 4663 at ${RPC}`);
const codeR = (await rpc("eth_getCode", [registry, "latest"])).replace(/^0x/, "").toLowerCase();
check(codeR === expected(art.QyberRegistry, {}), `QyberRegistry ${registry} runtime code equals the build (${codeR.length / 2} bytes)`);
const codeV = (await rpc("eth_getCode", [vault, "latest"])).replace(/^0x/, "").toLowerCase();
check(codeV === expected(art.QyberGuardedVault, { registry: word(registry) }), `QyberGuardedVault ${vault} runtime code equals the build with registry=${registry}`);
const call = async (to, abi, functionName, args = []) => decodeFunctionResult({ abi, functionName, data: await rpc("eth_call", [{ to, data: encodeFunctionData({ abi, functionName, args }) }, "latest"]) });
check((await call(vault, art.QyberGuardedVault.abi, "registry")).toLowerCase() === registry.toLowerCase(), "QyberGuardedVault.registry() is the QyberRegistry above");
check(Number(await call(registry, art.QyberRegistry.abi, "LMS_TYPE")) === 6 && Number(await call(registry, art.QyberRegistry.abi, "OTS_TYPE")) === 3, "registry parameters: LMS_SHA256_M32_H10 + LMOTS_SHA256_N32_W4");
console.log(`INFO  trees registered: ${await call(registry, art.QyberRegistry.abi, "treeCount")}, indices recorded: ${await call(registry, art.QyberRegistry.abi, "totalConsumed")}, reuse attempts: ${await call(registry, art.QyberRegistry.abi, "totalReuseAttempts")}`);
console.log(`INFO  vaults: ${await call(vault, art.QyberGuardedVault.abi, "vaultCount")}, ETH held: ${await call(vault, art.QyberGuardedVault.abi, "totalHeld")} wei`);
console.log(failed ? `\n${failed} check(s) failed.` : "\nAll checks passed.");
process.exit(failed ? 1 : 0);
