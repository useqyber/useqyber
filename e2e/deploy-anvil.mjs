// Deploys QyberRegistry and QyberGuardedVault(registry) to a local anvil chain (chain id 4663) from anvil's first unlocked
// account and prints NEXT_PUBLIC_QYBER_TEST_CONTRACTS for an end-to-end build. Usage: node e2e/deploy-anvil.mjs [rpc]
import { readFileSync } from "node:fs";
import { encodeAbiParameters } from "viem";

const RPC = process.argv[2] || "http://127.0.0.1:4981";
const art = JSON.parse(readFileSync(new URL("../src/lib/contracts/artifacts.json", import.meta.url), "utf8")).contracts;
let id = 0;
const rpc = async (method, params = []) => {
  const r = await (await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) })).json();
  if (r.error) throw new Error(`${method}: ${r.error.message}`);
  return r.result;
};
const [from] = await rpc("eth_accounts");
async function deploy(data) {
  const hash = await rpc("eth_sendTransaction", [{ from, data, gas: "0x1c9c380" }]);
  for (let i = 0; i < 50; i++) {
    const r = await rpc("eth_getTransactionReceipt", [hash]);
    if (r) {
      if (r.status !== "0x1") throw new Error("deploy reverted");
      return { address: r.contractAddress, block: Number(BigInt(r.blockNumber)), gas: Number(BigInt(r.gasUsed)), hash };
    }
    await new Promise((s) => setTimeout(s, 200));
  }
  throw new Error("no receipt");
}
const reg = await deploy(art.QyberRegistry.creation);
const vault = await deploy(art.QyberGuardedVault.creation + encodeAbiParameters([{ type: "address" }], [reg.address]).slice(2));
console.error(`QyberRegistry ${reg.address} gas ${reg.gas}; QyberGuardedVault ${vault.address} gas ${vault.gas}`);
console.log(JSON.stringify({ registry: reg.address, vault: vault.address, registryBlock: reg.block, vaultBlock: vault.block, registryTx: reg.hash, vaultTx: vault.hash }));
