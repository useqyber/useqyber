import { test } from "node:test";
import assert from "node:assert/strict";
import { LOOKUP_UNITS, MAX_CALL_DATA, MAX_FOREIGN_GAS, checkBatch, isPlainRead, readTargets, runRelay } from "./relay";
import { memo } from "./memo";
// The relay knows the deployed contracts and the ETH/USD feed; tests pass their own known target too.
const TOKEN_X = { address: "0x00000000000000000000000000000000000c0de1" };
const KNOWN = new Set([...readTargets(), TOKEN_X.address]);

const call = (to: string, data = "0x", extra: Record<string, unknown> = {}) => ({ method: "eth_call", params: [{ to, data, ...extra }, "latest"] });
const STRANGER = "0x000000000000000000000000000000000000dead";

test("reads of known contracts are priced", () => {
  const out = checkBatch([call(TOKEN_X.address, "0x18160ddd")], KNOWN);
  assert.ok("units" in out && out.units === 2);
});

test("log queries, unknown calls and signed transactions are refused", () => {
  assert.ok("error" in checkBatch([call(STRANGER)]));
  assert.ok("error" in checkBatch([call(STRANGER, "0xa9059cbb" + "0".repeat(128))]));
  assert.ok("error" in checkBatch([{ method: "eth_sendRawTransaction", params: ["0x02f8"] }]));
  assert.ok("error" in checkBatch([{ method: "eth_getLogs", params: [{ address: TOKEN_X.address, fromBlock: "0x1", toBlock: "0x2" }] }]));
});

test("a plain read of any address is allowed, with a low gas cap", () => {
  const tx = { to: STRANGER, data: "0x06fdde03" } as Record<string, unknown>;
  assert.ok("units" in checkBatch([{ method: "eth_call", params: [tx, "latest"] }]));
  assert.equal(Number(BigInt(tx.gas as string)), MAX_FOREIGN_GAS);
  assert.ok("error" in checkBatch([call(STRANGER, "0x06fdde03", { gas: "0xffffff" })]));
  assert.equal(isPlainRead("0x70a08231" + "0".repeat(64)), true);
  assert.equal(isPlainRead("0x70a08231" + "0".repeat(66)), false);
});

test("no state overrides, odd fields, value or input tricks", () => {
  assert.ok("error" in checkBatch([{ method: "eth_call", params: [{ to: TOKEN_X.address, data: "0x" }, "latest", {}] }], KNOWN));
  assert.ok("error" in checkBatch([call(TOKEN_X.address, "0x", { TO: STRANGER })], KNOWN));
  assert.ok("error" in checkBatch([call(TOKEN_X.address, "0x", { value: "0x1" })], KNOWN));
  assert.ok("error" in checkBatch([call(TOKEN_X.address, "0x00", { input: "0x01" })], KNOWN));
  assert.ok("error" in checkBatch([call(TOKEN_X.address, `0x${"0".repeat(MAX_CALL_DATA)}`)], KNOWN));
  assert.ok("error" in checkBatch([{ method: "eth_call", params: [{ to: STRANGER, input: "0xa9059cbb" }, "latest"] }]));
});

test("estimates: our contracts, a plain ETH transfer, or an ERC-20 transfer/approve of exact shape; value only on estimates", () => {
  assert.ok("units" in checkBatch([{ method: "eth_estimateGas", params: [{ to: TOKEN_X.address, data: "0x12345678" }] }], KNOWN));
  assert.ok("units" in checkBatch([{ method: "eth_estimateGas", params: [{ to: STRANGER, value: "0x5" }] }]));
  assert.ok("units" in checkBatch([{ method: "eth_estimateGas", params: [{ to: STRANGER, data: "0x095ea7b3" + "0".repeat(128) }] }]));
  assert.ok("error" in checkBatch([{ method: "eth_estimateGas", params: [{ to: STRANGER, data: "0xa22cb465" + "0".repeat(128) }] }]));
  assert.ok("units" in checkBatch([{ method: "eth_estimateGas", params: [{ to: STRANGER, data: "0xa9059cbb" + "0".repeat(128) }] }]));
  assert.ok("error" in checkBatch([{ method: "eth_estimateGas", params: [{ to: STRANGER, data: "0xa9059cbb" + "0".repeat(64) }] }]));
  assert.ok("error" in checkBatch([{ method: "eth_estimateGas", params: [{ to: STRANGER, data: "0xdeadbeef" }] }]));
  assert.ok("error" in checkBatch([{ method: "eth_estimateGas", params: [{ to: STRANGER, data: "0x095ea7b3" + "0".repeat(130) }] }]));
  assert.ok("error" in checkBatch([{ method: "eth_estimateGas", params: [{ to: STRANGER, value: "5" }] }]));
});

test("batch size and block reads", () => {
  assert.ok("error" in checkBatch([]));
  assert.ok("error" in checkBatch(Array.from({ length: 21 }, () => call(TOKEN_X.address, "0x18160ddd")), KNOWN));
  assert.ok("error" in checkBatch([{ method: "eth_getBlockByNumber", params: ["latest", true] }]));
  assert.ok("units" in checkBatch([{ method: "eth_getBlockByNumber", params: ["latest", false] }]));
});

test("a refused budget never reaches the RPC", async () => {
  let reached = false;
  const out = await runRelay(call(TOKEN_X.address, "0x18160ddd"), {
    charge: async () => "slow down",
    one: async () => {
      reached = true;
      return { result: "0x" };
    },
    many: async () => [],
  });
  assert.equal(out.status, 429);
  assert.equal(reached, false);
});

test("a refused target costs budget and never reaches the RPC", async () => {
  let charged = 0;
  let reached = false;
  const out = await runRelay(call(STRANGER, "0xdeadbeef"), {
    charge: async (u) => {
      charged += u;
      return null;
    },
    one: async () => {
      reached = true;
      return { result: "0x" };
    },
    many: async () => [],
  });
  assert.equal(out.status, 400);
  assert.ok(charged > 0);
  assert.equal(reached, false);
});

test("a plain read of a foreign address passes the whole relay with the low gas cap (pricing pass does not leak its gas)", async () => {
  let gas = "";
  const out = await runRelay(call(STRANGER, "0x18160ddd"), { charge: async () => null, one: async (_m, p) => ((gas = (p[0] as { gas: string }).gas), { result: "0x" }), many: async () => [] });
  assert.equal(out.status, 200);
  assert.equal(Number(BigInt(gas)), MAX_FOREIGN_GAS);
});

test("a dead upstream is a 502", async () => {
  const out = await runRelay(call(TOKEN_X.address, "0x18160ddd"), { charge: async () => null, one: async () => ({ down: true }), many: async () => [] });
  assert.equal(out.status, 502);
});

test("the Chainlink ETH/USD feed is readable through the relay, with any call data", () => {
  const t = readTargets();
  assert.ok(t.has("0x78f3556b67e17df817d51ef5a990cdaf09e8d3a9"));
  // latestRoundData(): not in the plain-read list, allowed only because the feed is a known target
  assert.ok("units" in checkBatch([call("0x78f3556b67e17df817d51ef5a990cdaf09e8d3a9", "0xfeaf968c")]));
  assert.ok("error" in checkBatch([call(STRANGER, "0xfeaf968c")]));
});

const UNKNOWN_X = "0x00000000000000000000000000000000000fa171";
const writeCall = (to: string) => ({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to, data: "0x12345678" }, "latest"] });

test("an over-budget request makes zero upstream lookups", async () => {
  let lookups = 0;
  let charged = 0;
  const out = await runRelay([writeCall(UNKNOWN_X), writeCall("0x00000000000000000000000000000000000fa172")], {
    charge: async (u) => ((charged = u), "Too many chain reads from your network."),
    one: async () => ({ result: "0x" }),
    many: async () => [],
    lookup: async (a) => ((lookups += a.length), a),
  });
  assert.equal(out.status, 429);
  assert.equal(lookups, 0);
  assert.ok(charged >= 2 * LOOKUP_UNITS, "lookups are priced into the charge");
});

test("a malformed request is refused before charging or looking up", async () => {
  let calls = 0;
  const out = await runRelay([{ method: "eth_sendRawTransaction", params: ["0x02"] }], {
    charge: async () => ((calls += 1), null),
    one: async () => ({ result: "0x" }),
    many: async () => [],
    lookup: async (a) => ((calls += 1), a),
  });
  assert.equal(out.status, 400);
  assert.equal(calls, 0);
});

test("a repeated unknown address hits the cache; a proven address is served, a stranger is refused", async () => {
  let upstream = 0;
  const isKnown = memo(60_000, async (a: string) => ((upstream += 1), a === UNKNOWN_X ? "yes" : "no"));
  const deps = {
    charge: async () => null,
    one: async () => ({ result: "0x01" }),
    many: async () => [],
    lookup: async (as: string[]) => (await Promise.all(as.map(async (a) => ((await isKnown(a)) === "yes" ? a : null)))).filter((a): a is string => a !== null),
  };
  assert.equal((await runRelay(writeCall(UNKNOWN_X), deps)).status, 200);
  assert.equal((await runRelay(writeCall(UNKNOWN_X), deps)).status, 200);
  assert.equal((await runRelay(writeCall(STRANGER), deps)).status, 400);
  assert.equal((await runRelay(writeCall(STRANGER), deps)).status, 400);
  assert.equal(upstream, 2, "one upstream lookup per address, negatives cached");
});
