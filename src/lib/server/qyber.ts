import "server-only";
import { decodeEventLog, decodeFunctionData, type Abi } from "viem";
import { CONTRACTS, deployed } from "@/config/contracts";
import { ETH_USD_FEED } from "@/config/chain";
import { FEED_ABI, REGISTRY_ABI, VAULT_ABI } from "@/lib/abi";
import { headBlock, logReader, memo, reads, rpc, rpcBatch, type RawLog } from "@/lib/server/chainread";
import { blocksMissing, scanBack } from "@/lib/logscan";

/*
 * Everything the site shows about the registry and the vault, read from Robinhood Chain on the server: contract getters
 * plus a whole-history scan of both contracts' events since their deploy block (logscan.ts rules: windows the node
 * accepts, no skipped rate limits, every unread range reported as a gap). Nothing here is invented or estimated: a value
 * that could not be read is null and says so.
 */

export type Ev = { name: string; args: Record<string, unknown>; block: number; tx: string; logIndex: number; source: "registry" | "vault" };
export type Scan = { fromBlock: number; toBlock: number; gaps: [number, number][]; missingBlocks: number; stopped: boolean };

const lc = (a: string) => a.toLowerCase();

function decode(log: RawLog): Ev | null {
  const source = lc(log.address) === lc(CONTRACTS.registry) ? "registry" : lc(log.address) === lc(CONTRACTS.vault) ? "vault" : null;
  if (!source) return null;
  try {
    const d = decodeEventLog({ abi: (source === "registry" ? REGISTRY_ABI : VAULT_ABI) as Abi, data: log.data as `0x${string}`, topics: log.topics as [`0x${string}`, ...`0x${string}`[]] });
    return { name: String(d.eventName), args: (d.args ?? {}) as Record<string, unknown>, block: Number(BigInt(log.blockNumber)), tx: log.transactionHash, logIndex: Number(BigInt(log.logIndex)), source };
  } catch {
    return null;
  }
}

/** All events of both contracts, oldest first, cached 15 s (single flight). */
export const events = memo(15_000, async () => {
  const head = await headBlock();
  const from = Math.max(0, Math.min(CONTRACTS.registryBlock || 0, CONTRACTS.vaultBlock || CONTRACTS.registryBlock || 0));
  const r = await scanBack(logReader({ address: [CONTRACTS.registry, CONTRACTS.vault], topics: [] }), from, head, { maxCalls: 40 });
  const list = r.logs.map(decode).filter((e): e is Ev => e !== null).sort((a, b) => a.block - b.block || a.logIndex - b.logIndex);
  const scan: Scan = { fromBlock: r.fromBlock, toBlock: r.toBlock, gaps: r.gaps, missingBlocks: blocksMissing(r.gaps), stopped: r.stopped };
  return { head, list, scan };
});

const val = <T>(a: { kind: string; value?: unknown }, pick: (v: unknown) => T): T | null => (a.kind === "ok" ? pick(a.value) : null);
const num = (v: unknown) => Number(v as bigint);

/** Headline numbers from the contracts' own counters. */
export const overview = memo(10_000, async () => {
  if (!deployed()) return { deployed: false as const };
  const [tc, tu, tr, vc, th] = await reads([
    { to: CONTRACTS.registry, abi: REGISTRY_ABI, fn: "treeCount" },
    { to: CONTRACTS.registry, abi: REGISTRY_ABI, fn: "totalConsumed" },
    { to: CONTRACTS.registry, abi: REGISTRY_ABI, fn: "totalReuseAttempts" },
    { to: CONTRACTS.vault, abi: VAULT_ABI, fn: "vaultCount" },
    { to: CONTRACTS.vault, abi: VAULT_ABI, fn: "totalHeld" },
  ]);
  let recent: Ev[] = [];
  let scan: Scan | null = null;
  let head: number | null = null;
  let treeList: { id: number; owner: string; block: number; tx: string }[] = [];
  let vaultList: { id: number; owner: string; treeId: number; block: number; tx: string }[] = [];
  try {
    const e = await events("all");
    recent = e.list.slice(-25).reverse();
    treeList = e.list.filter((x) => x.name === "TreeRegistered").map((x) => ({ id: Number(x.args.treeId as bigint), owner: x.args.owner as string, block: x.block, tx: x.tx }));
    vaultList = e.list.filter((x) => x.name === "VaultCreated").map((x) => ({ id: Number(x.args.vaultId as bigint), owner: x.args.owner as string, treeId: Number(x.args.treeId as bigint), block: x.block, tx: x.tx }));
    scan = e.scan;
    head = e.head;
  } catch {
    // counters still answer
  }
  return {
    deployed: true as const,
    head,
    registry: CONTRACTS.registry,
    vault: CONTRACTS.vault,
    trees: val(tc, num),
    indicesRecorded: val(tu, num),
    reuseAttempts: val(tr, num),
    vaults: val(vc, num),
    weiHeld: val(th, (v) => String(v as bigint)),
    recent,
    treeList,
    vaultList,
    scan,
  };
});

type TreeStruct = { owner: string; used: number; registeredBlock: bigint; reuseAttempts: number; I: string; root: string };

export async function treeView(id: number) {
  if (!deployed()) return { deployed: false as const };
  const [t, bm] = await reads([
    { to: CONTRACTS.registry, abi: REGISTRY_ABI, fn: "tree", args: [BigInt(id)] },
    { to: CONTRACTS.registry, abi: REGISTRY_ABI, fn: "bitmap", args: [BigInt(id)] },
  ]);
  if (t.kind === "revert") return { deployed: true as const, found: false as const };
  if (t.kind !== "ok" || bm.kind !== "ok") throw new Error("read failed");
  const tree = t.value as TreeStruct;
  const words = (bm.value as readonly bigint[]).map((w) => `0x${w.toString(16)}`);
  const e = await events("all");
  const mine = e.list.filter((x) => x.source === "registry" && Number(x.args.treeId as bigint) === id);
  const vaults = e.list.filter((x) => x.name === "VaultCreated" && Number(x.args.treeId as bigint) === id).map((x) => Number(x.args.vaultId as bigint));
  return {
    deployed: true as const,
    found: true as const,
    id,
    owner: tree.owner,
    used: Number(tree.used),
    reuseAttempts: Number(tree.reuseAttempts),
    registeredBlock: Number(tree.registeredBlock),
    I: tree.I,
    root: tree.root,
    words,
    uses: mine.filter((x) => x.name === "Consumed" || x.name === "TreeRegistered").map((x) => ({ q: Number(x.args.q), kind: x.name, consumer: (x.args.consumer as string) ?? tree.owner, block: x.block, tx: x.tx })),
    attempts: mine.filter((x) => x.name === "ReuseAttempt").map((x) => ({ q: Number(x.args.q), consumer: x.args.consumer as string, block: x.block, tx: x.tx, firstL2Block: Number(x.args.firstL2Block as bigint) })),
    vaults,
    scan: e.scan,
  };
}

type VaultStruct = { owner: string; treeId: bigint; nonce: number; exitReadyAt: bigint; balance: bigint };

export async function vaultView(id: number) {
  if (!deployed()) return { deployed: false as const };
  const [v] = await reads([{ to: CONTRACTS.vault, abi: VAULT_ABI, fn: "vault", args: [BigInt(id)] }]);
  if (v.kind === "revert") return { deployed: true as const, found: false as const };
  if (v.kind !== "ok") throw new Error("read failed");
  const s = v.value as VaultStruct;
  if (/^0x0{40}$/i.test(s.owner)) return { deployed: true as const, found: false as const };
  const e = await events("all");
  const mine = e.list.filter((x) => x.source === "vault" && x.args.vaultId !== undefined && Number(x.args.vaultId as bigint) === id);
  return {
    deployed: true as const,
    found: true as const,
    id,
    owner: s.owner,
    treeId: Number(s.treeId),
    nonce: Number(s.nonce),
    exitReadyAt: Number(s.exitReadyAt),
    balanceWei: String(s.balance),
    events: mine.map((x) => ({ name: x.name, args: Object.fromEntries(Object.entries(x.args).map(([k, a]) => [k, typeof a === "bigint" ? a.toString() : a])), block: x.block, tx: x.tx })),
    scan: e.scan,
  };
}

/**
 * The newest signature the registry recorded, with the bytes needed to check it again: the Consumed event gives tree, index,
 * consumer and payload hash; the signature itself is read back from that transaction's input (a direct verifyAndConsume,
 * or a vault release / rotation / exit cancel). Events from other consumer contracts are skipped, never guessed.
 */
export const latestSignature = memo(15_000, async () => {
  if (!deployed()) return { deployed: false as const, found: false as const };
  const e = await events("all");
  const consumed = e.list.filter((x) => x.name === "Consumed").reverse();
  for (const c of consumed.slice(0, 8)) {
    const tx = await rpc<{ to: string; input: string } | null>("eth_getTransactionByHash", [c.tx]);
    if (!tx?.to) continue;
    let sig: string | null = null;
    try {
      if (lc(tx.to) === lc(CONTRACTS.registry)) {
        const d = decodeFunctionData({ abi: REGISTRY_ABI, data: tx.input as `0x${string}` });
        if (d.functionName === "verifyAndConsume") sig = (d.args as readonly unknown[])[2] as string;
      } else if (lc(tx.to) === lc(CONTRACTS.vault)) {
        const d = decodeFunctionData({ abi: VAULT_ABI, data: tx.input as `0x${string}` });
        if (["release", "rotateTree", "cancelExit"].includes(d.functionName)) sig = (d.args as readonly unknown[]).at(-1) as string;
      }
    } catch {
      sig = null;
    }
    if (!sig) continue;
    const treeId = Number(c.args.treeId as bigint);
    const [t] = await reads([{ to: CONTRACTS.registry, abi: REGISTRY_ABI, fn: "tree", args: [BigInt(treeId)] }]);
    if (t.kind !== "ok") continue;
    const tree = t.value as TreeStruct;
    return {
      deployed: true as const,
      found: true as const,
      registry: CONTRACTS.registry,
      treeId,
      q: Number(c.args.q),
      consumer: c.args.consumer as string,
      payloadHash: c.args.payloadHash as string,
      messageHash: c.args.messageHash as string,
      block: c.block,
      tx: c.tx,
      I: tree.I,
      root: tree.root,
      signature: sig,
    };
  }
  return { deployed: true as const, found: false as const, scan: e.scan };
});

/** Head block, gas price and ETH/USD for the live strip and the fee estimates. */
export const chainFacts = memo(8_000, async () => {
  const [bn, gp] = await rpcBatch<string>([
    { method: "eth_blockNumber", params: [] },
    { method: "eth_gasPrice", params: [] },
  ]);
  const [feed] = await reads([{ to: ETH_USD_FEED, abi: FEED_ABI as unknown as Abi, fn: "latestRoundData" }]);
  const round = feed.kind === "ok" ? (feed.value as readonly bigint[]) : null;
  return {
    block: typeof bn === "string" ? Number(BigInt(bn)) : null,
    gasPriceWei: typeof gp === "string" ? BigInt(gp).toString() : null,
    ethUsd: round ? { price: Number(round[1]) / 1e8, updatedAt: Number(round[3]), feed: ETH_USD_FEED } : null,
    deployed: deployed(),
    readAt: Date.now(),
  };
});
