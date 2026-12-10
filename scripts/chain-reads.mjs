import { decodeFunctionResult, encodeFunctionData } from "viem";
// Usage: node scripts/chain-reads.mjs [rpc]   (the public RPC by default)
const R = process.argv[2] || "https://rpc.mainnet.chain.robinhood.com";
let id = 0;
const rpc = async (m, p = []) => { const j = await (await fetch(R, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method: m, params: p }) })).json(); if (j.error) throw new Error(JSON.stringify(j.error)); return j.result; };
const FEED = "0x78f3556b67e17df817d51ef5a990cdaf09e8d3a9";
const abi = [{ type: "function", name: "latestRoundData", stateMutability: "view", inputs: [], outputs: [{ type: "uint80" }, { type: "int256" }, { type: "uint256" }, { type: "uint256" }, { type: "uint80" }] }, { type: "function", name: "description", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] }, { type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] }];
const call = async (fn) => decodeFunctionResult({ abi, functionName: fn, data: await rpc("eth_call", [{ to: FEED, data: encodeFunctionData({ abi, functionName: fn }) }, "latest"]) });
const blk = await rpc("eth_getBlockByNumber", ["latest", false]);
console.log("read at", new Date().toISOString());
console.log("eth_chainId", Number(BigInt(await rpc("eth_chainId"))));
console.log("latest block", Number(BigInt(blk.number)), "timestamp", Number(BigInt(blk.timestamp)), "baseFeePerGas wei", BigInt(blk.baseFeePerGas).toString());
console.log("eth_gasPrice wei", BigInt(await rpc("eth_gasPrice")).toString());
console.log("feed description", await call("description"), "decimals", await call("decimals"));
const r = await call("latestRoundData");
console.log("feed answer", Number(r[1]) / 1e8, "updatedAt", Number(r[3]));
console.log("code at 0x02 precompile check via eth_call sha256('abc'):", await rpc("eth_call", [{ to: "0x0000000000000000000000000000000000000002", data: "0x616263" }, "latest"]));
