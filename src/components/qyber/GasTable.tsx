"use client";

import { useEffect, useState } from "react";
import { useJson } from "@/lib/useJson";
import { rpcCall } from "@/lib/client";
import { explorerTx } from "@/config/brand";
import type { OverviewJson } from "@/components/qyber/types";

/* Gas used, read from the receipts of real transactions that emitted the registry's and the vault's newest events. */
export function GasTable() {
  const { data } = useJson<OverviewJson>("/api/registry", 60_000);
  const [rows, setRows] = useState<{ tx: string; name: string; gas: number | null; block: number }[] | null>(null);
  useEffect(() => {
    if (!data || !data.deployed) return;
    const seen = new Map<string, { name: string; block: number }>();
    for (const e of data.recent) if (!seen.has(e.tx)) seen.set(e.tx, { name: e.name, block: e.block });
    let dead = false;
    Promise.all(
      [...seen.entries()].slice(0, 12).map(async ([tx, v]) => {
        const r = await rpcCall<{ gasUsed: string } | null>("eth_getTransactionReceipt", [tx]).catch(() => null);
        return { tx, name: v.name, block: v.block, gas: r ? Number(BigInt(r.gasUsed)) : null };
      }),
    ).then((x) => !dead && setRows(x));
    return () => {
      dead = true;
    };
  }, [data]);
  if (!data) return <p className="small">Reading the chain…</p>;
  if (!data.deployed) return <p className="note">No transaction yet: the contracts are not deployed. Gas appears here only from real receipts.</p>;
  if (!rows) return <p className="small">Reading receipts…</p>;
  return (
    <table className="tbl" data-testid="gas-table">
      <thead><tr><th>Transaction (newest event)</th><th style={{ width: 140 }}>Gas used</th><th style={{ width: 150 }}>Block</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.tx}>
            <td><a className="link" href={explorerTx(r.tx)} target="_blank" rel="noreferrer">{r.name} · {r.tx.slice(0, 12)}…</a></td>
            <td>{r.gas === null ? "—" : r.gas.toLocaleString("en-US")}</td>
            <td>{r.block.toLocaleString("en-US")}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
