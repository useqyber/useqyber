import { BRAND, CHAIN, TOKEN } from "@/config/brand";
import { CONTRACTS, deployed } from "@/config/contracts";
import { LMS_SET } from "@/config/chain";
import { allowPublic, tooMany } from "@/lib/guard";
import { getStore } from "@/lib/server/store";
import { overview } from "@/lib/server/qyber";
import { rpcBatch } from "@/lib/server/chainread";
import { ok } from "@/lib/server/respond";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/*
 * GET /api/proof: what anyone can check about this deployment in one request: the chain id the RPC answers, whether code
 * sits at both contract addresses, the contracts' own counters and the build's commit.
 */
export async function GET(request: Request) {
  if (!(await allowPublic(getStore(), request, "proof", 20, 600))) return tooMany();
  let chainId: number | null = null;
  let code: { registry: boolean; vault: boolean } | null = null;
  try {
    const r = await rpcBatch<string>([
      { method: "eth_chainId", params: [] },
      ...(deployed() ? [{ method: "eth_getCode", params: [CONTRACTS.registry, "latest"] }, { method: "eth_getCode", params: [CONTRACTS.vault, "latest"] }] : []),
    ]);
    chainId = typeof r[0] === "string" ? Number(BigInt(r[0])) : null;
    if (deployed()) code = { registry: typeof r[1] === "string" && r[1].length > 2, vault: typeof r[2] === "string" && r[2].length > 2 };
  } catch {
    // reported as null below
  }
  const o = await overview("x").catch(() => null);
  return ok(
    {
      site: BRAND.url,
      chain: { name: CHAIN.name, expectedChainId: CHAIN.id, chainIdFromRpc: chainId, explorer: CHAIN.explorer },
      contracts: deployed()
        ? {
            QyberRegistry: { address: CONTRACTS.registry, deployBlock: CONTRACTS.registryBlock, deployTx: CONTRACTS.registryTx || null, hasCode: code?.registry ?? null },
            QyberGuardedVault: { address: CONTRACTS.vault, deployBlock: CONTRACTS.vaultBlock, deployTx: CONTRACTS.vaultTx || null, hasCode: code?.vault ?? null },
          }
        : { status: "not deployed yet" },
      counters: o && o.deployed ? { trees: o.trees, indicesRecorded: o.indicesRecorded, reuseAttempts: o.reuseAttempts, vaults: o.vaults, weiHeld: o.weiHeld, eventScan: o.scan } : null,
      signatures: { scheme: `${LMS_SET.lms} with ${LMS_SET.ots} (RFC 8554, NIST SP 800-208)`, verifiedIn: "the EVM, in QyberRegistry, with the SHA-256 precompile", stateful: true },
      token: { symbol: BRAND.symbol, address: TOKEN.isLive ? BRAND.ca : null, status: TOKEN.isLive ? "live" : "TBA" },
      commit: process.env.VERCEL_GIT_COMMIT_SHA || process.env.SOURCE_COMMIT || process.env.NEXT_PUBLIC_COMMIT || null,
      readAt: Date.now(),
    },
    10,
  );
}
