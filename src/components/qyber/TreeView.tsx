"use client";

import Link from "next/link";
import { useJson } from "@/lib/useJson";
import { explorerAddress, explorerTx, shortAddress } from "@/config/brand";
import type { TreeJson } from "@/components/qyber/types";
import { IndexMap } from "@/components/qyber/IndexMap";
import { ScanNote } from "@/components/qyber/Lists";
import { useMemo } from "react";

/* One tree: owner, key, the 1,024-index map from the on-chain bitmap, every recorded use and every refused reuse. */
export function TreeView({ id }: { id: number }) {
  const { data, error } = useJson<TreeJson>(`/api/tree/${id}`, 30_000);
  const used = useMemo(() => {
    const s = new Set<number>();
    if (data && data.deployed && data.found) data.words.forEach((w, k) => {
      const b = BigInt(w);
      for (let i = 0; i < 256; i++) if ((b >> BigInt(i)) & 1n) s.add(k * 256 + i);
    });
    return s;
  }, [data]);
  if (!data) return <p className="small">{error ?? "Reading the chain…"}</p>;
  if (!data.deployed) return <p className="note">QyberRegistry is not deployed yet, so tree {id} does not exist.</p>;
  if (!data.found) return <p className="note">Tree {id} is not registered.</p>;
  const next = [...Array(1024).keys()].find((q) => !used.has(q)) ?? null;
  return (
    <div className="grid grid-cols-1 gap-10 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div>
        <IndexMap used={used} refused={data.attempts.map((a) => a.q)} next={next} big />
        <div className="mt-4 flex flex-wrap gap-4 text-[12.5px] text-muted">
          <span className="inline-flex items-center gap-2"><i className="inline-block h-3 w-3" style={{ background: "var(--acc)" }} /> used ({used.size})</span>
          <span className="inline-flex items-center gap-2"><i className="inline-block h-3 w-3" style={{ background: "var(--bad)" }} /> reuse refused ({data.attempts.length})</span>
          <span className="inline-flex items-center gap-2"><i className="inline-block h-3 w-3" style={{ background: "var(--panel-3)" }} /> free ({1024 - used.size})</span>
        </div>
      </div>
      <div className="min-w-0">
        <dl className="kv">
          <dt>Owner</dt>
          <dd className="mono text-[13px]"><a className="link" href={explorerAddress(data.owner)} target="_blank" rel="noreferrer">{data.owner}</a></dd>
          <dt>Indices used</dt>
          <dd data-testid="tree-used">{data.used} of 1,024</dd>
          <dt>Reuse attempts</dt>
          <dd>{data.reuseAttempts}</dd>
          <dt>Registered</dt>
          <dd>L2 block {data.registeredBlock.toLocaleString("en-US")}</dd>
          <dt>I</dt>
          <dd className="mono text-[12px] break">{data.I}</dd>
          <dt>Root</dt>
          <dd className="mono text-[12px] break">{data.root}</dd>
          <dt>Vaults</dt>
          <dd>{data.vaults.length ? data.vaults.map((v) => <Link key={v} className="link mr-3" href={`/vault/${v}`}>#{v}</Link>) : "none"}</dd>
        </dl>
        <h2 className="h3 mt-10">Recorded uses</h2>
        <table className="tbl mt-3">
          <thead><tr><th style={{ width: 70 }}>Index</th><th>Consumer</th><th style={{ width: 150 }}>Transaction</th></tr></thead>
          <tbody>
            {data.uses.map((u) => (
              <tr key={`${u.q}-${u.tx}`}>
                <td>{u.q}</td>
                <td className="mono text-[12.5px]">{u.kind === "TreeRegistered" ? "registration (proof of possession)" : shortAddress(u.consumer, 8, 6)}</td>
                <td><a className="link text-[13px]" href={explorerTx(u.tx)} target="_blank" rel="noreferrer">block {u.block.toLocaleString("en-US")}</a></td>
              </tr>
            ))}
          </tbody>
        </table>
        <h2 className="h3 mt-10">Refused reuse attempts</h2>
        {data.attempts.length ? (
          <table className="tbl mt-3" data-testid="tree-attempts">
            <thead><tr><th style={{ width: 70 }}>Index</th><th>First used at</th><th style={{ width: 150 }}>Attempt</th></tr></thead>
            <tbody>
              {data.attempts.map((a) => (
                <tr key={a.tx}>
                  <td>{a.q}</td>
                  <td>L2 block {a.firstL2Block.toLocaleString("en-US")}</td>
                  <td><a className="link text-[13px]" href={explorerTx(a.tx)} target="_blank" rel="noreferrer">block {a.block.toLocaleString("en-US")}</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="small mt-3">None.</p>}
        <ScanNote scan={data.scan} />
      </div>
    </div>
  );
}
