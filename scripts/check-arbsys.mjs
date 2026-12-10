// Shows, on the live chain, which block number QyberRegistry records: it runs the compiled registry code with an
// eth_call state override (nothing is deployed or sent) and compares l2BlockNumber() with eth_blockNumber and with the
// EVM's own NUMBER opcode (which on an Arbitrum chain such as Robinhood Chain is the L1 block).
// Usage: node scripts/check-arbsys.mjs [--rpc URL]   (needs contracts/out from `forge build`)
import { readFileSync } from "node:fs";

const i = process.argv.indexOf("--rpc");
const rpc = i > 0 ? process.argv[i + 1] : "https://rpc.mainnet.chain.robinhood.com";
const art = JSON.parse(readFileSync(new URL("../contracts/out/QyberRegistry.sol/QyberRegistry.json", import.meta.url)));
const call = async (method, params) => {
  const r = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(JSON.stringify(j.error));
  return j.result;
};
const at = "0x00000000000000000000000000000000000a11ce";
const head = BigInt(await call("eth_blockNumber", []));
// selector of l2BlockNumber()
const { keccak_256 } = await import("@noble/hashes/sha3.js");
const sel = Buffer.from(keccak_256(new TextEncoder().encode("l2BlockNumber()"))).subarray(0, 4).toString("hex");
const l2 = BigInt(await call("eth_call", [{ to: at, data: "0x" + sel }, "latest", { [at]: { code: art.deployedBytecode.object } }]));
// NUMBER opcode: runtime code 0x43 60 00 52 60 20 60 00 f3 (store NUMBER at 0, return 32 bytes)
const l1 = BigInt(await call("eth_call", [{ to: at, data: "0x" }, "latest", { [at]: { code: "0x4360005260206000f3" } }]));
console.log(new Date().toISOString());
console.log("eth_blockNumber (Robinhood Chain head)   ", head.toString());
console.log("QyberRegistry.l2BlockNumber() via ArbSys ", l2.toString(), l2 >= head - 5n && l2 <= head + 5n ? "(matches the L2 head)" : "(DOES NOT match)");
console.log("NUMBER opcode inside the EVM             ", l1.toString(), "(the L1 block, why the registry asks ArbSys)");
