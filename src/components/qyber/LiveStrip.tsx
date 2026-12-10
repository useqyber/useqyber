"use client";

import { useJson } from "@/lib/useJson";
import { Odometer } from "@/components/site/Odometer";

type Overview = { deployed: false } | { deployed: true; trees: number | null; indicesRecorded: number | null; reuseAttempts: number | null; vaults: number | null; weiHeld: string | null; head: number | null };

const eth = (wei: string | null) => (wei === null ? null : (Number(BigInt(wei)) / 1e18).toFixed(4));

/* Boxed live numbers under the hero, read from the contracts' own counters (/api/registry). Dashes until a real read. */
export function LiveStrip() {
  const { data, error } = useJson<Overview>("/api/registry", 30_000);
  const live = data && data.deployed ? data : null;
  const cells: [string, string | null, string][] = [
    ["Trees registered", live ? String(live.trees ?? "") || null : null, "QyberRegistry.treeCount"],
    ["Indices recorded", live ? String(live.indicesRecorded ?? "") || null : null, "totalConsumed"],
    ["Reuse attempts refused", live ? String(live.reuseAttempts ?? "") || null : null, "totalReuseAttempts"],
    ["ETH in vaults", live ? eth(live.weiHeld) : null, "QyberGuardedVault.totalHeld"],
  ];
  return (
    <div>
      <div className="boxes c4" data-stagger>
        {cells.map(([k, v, src]) => (
          <div key={k} className="stat">
            <span className="tag">from chain</span>
            <span className="label">{k}</span>
            <span className="n" data-testid={`live-${k.split(" ")[0].toLowerCase()}`}>
              <Odometer value={v} />
            </span>
            <span className="mono mt-1 block text-[11px] text-dim">{src}</span>
          </div>
        ))}
      </div>
      <p className="frame py-3 text-[12.5px] text-dim" data-testid="live-status">
        {data && !data.deployed ? "Contracts not deployed yet: these numbers appear once QyberRegistry and QyberGuardedVault are live on Robinhood Chain." : error ? `Chain read failed: ${error}` : data ? "Read from Robinhood Chain through the site's relay, refreshed every 30 s." : "Reading the chain…"}
      </p>
    </div>
  );
}
