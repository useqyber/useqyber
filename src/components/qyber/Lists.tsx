"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useJson } from "@/lib/useJson";
import { explorerAddress, explorerTx, shortAddress } from "@/config/brand";
import type { OverviewJson } from "@/components/qyber/types";
import { PixelArrow } from "@/components/site/Icons";

export function ScanNote({ scan }: { scan: { fromBlock: number; toBlock: number; missingBlocks: number } | null | undefined }) {
  if (!scan) return null;
  return (
    <p className="mono mt-4 text-[11.5px] text-dim">
      Events read from L2 block {scan.fromBlock.toLocaleString("en-US")} to {scan.toBlock.toLocaleString("en-US")}
      {scan.missingBlocks ? `; ${scan.missingBlocks.toLocaleString("en-US")} blocks could not be read yet (shown as a gap, not as zero)` : ", no gaps"}.
    </p>
  );
}

function Jump({ base, label }: { base: string; label: string }) {
  const [v, setV] = useState("");
  const router = useRouter();
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (/^[1-9]\d*$/.test(v)) router.push(`${base}/${v}`);
      }}
    >
      <input className="field max-w-[160px]" inputMode="numeric" placeholder={label} value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, ""))} />
      <button className="btn sm ghost">Open</button>
    </form>
  );
}

export function TreeList() {
  const { data, error } = useJson<OverviewJson>("/api/registry", 30_000);
  return (
    <div>
      <Jump base="/tree" label="Tree id" />
      {!data ? <p className="small mt-6">{error ?? "Reading the chain…"}</p> : !data.deployed ? <p className="note mt-6">QyberRegistry is not deployed yet, so no tree is registered.</p> : data.treeList.length === 0 ? <p className="small mt-6">No tree registered yet.</p> : (
        <table className="tbl mt-6" data-testid="tree-list">
          <thead>
            <tr><th style={{ width: 90 }}>Tree</th><th>Owner</th><th style={{ width: 160 }}>Registered</th></tr>
          </thead>
          <tbody>
            {[...data.treeList].reverse().map((t) => (
              <tr key={t.id}>
                <td><Link className="link" href={`/tree/${t.id}`}>#{t.id}</Link></td>
                <td className="mono text-[12.5px]"><a href={explorerAddress(t.owner)} target="_blank" rel="noreferrer">{shortAddress(t.owner, 8, 6)}</a></td>
                <td><a className="link" href={explorerTx(t.tx)} target="_blank" rel="noreferrer">block {t.block.toLocaleString("en-US")}</a></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {data && data.deployed ? <ScanNote scan={data.scan} /> : null}
    </div>
  );
}

export function VaultList() {
  const { data, error } = useJson<OverviewJson>("/api/registry", 30_000);
  return (
    <div>
      <Jump base="/vault" label="Vault id" />
      {!data ? <p className="small mt-6">{error ?? "Reading the chain…"}</p> : !data.deployed ? <p className="note mt-6">QyberGuardedVault is not deployed yet, so no vault exists.</p> : data.vaultList.length === 0 ? <p className="small mt-6">No vault created yet.</p> : (
        <table className="tbl mt-6" data-testid="vault-list">
          <thead>
            <tr><th style={{ width: 90 }}>Vault</th><th>Owner</th><th style={{ width: 90 }}>Tree</th><th style={{ width: 150 }}>Created</th></tr>
          </thead>
          <tbody>
            {[...data.vaultList].reverse().map((v) => (
              <tr key={v.id}>
                <td><Link className="link" href={`/vault/${v.id}`}>#{v.id}</Link></td>
                <td className="mono text-[12.5px]">{shortAddress(v.owner, 8, 6)}</td>
                <td><Link className="link" href={`/tree/${v.treeId}`}>#{v.treeId}</Link></td>
                <td><a className="link" href={explorerTx(v.tx)} target="_blank" rel="noreferrer">block {v.block.toLocaleString("en-US")}</a></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function RecentEvents() {
  const { data, error } = useJson<OverviewJson>("/api/registry", 30_000);
  if (!data) return <p className="small">{error ?? "Reading the chain…"}</p>;
  if (!data.deployed) return <p className="note">Not deployed yet. Once QyberRegistry and QyberGuardedVault are live, every event they emit is listed here from the chain.</p>;
  if (!data.recent.length) return <p className="small">No events yet.</p>;
  return (
    <>
      <table className="tbl" data-testid="recent-events">
        <thead>
          <tr><th style={{ width: 150 }}>Event</th><th>Details</th><th style={{ width: 150 }}>Transaction</th></tr>
        </thead>
        <tbody>
          {data.recent.map((e) => (
            <tr key={`${e.tx}-${e.name}-${JSON.stringify(e.args).length}`}>
              <td><span className={`pill ${e.name === "ReuseAttempt" || e.name === "Refused" ? "bad" : e.name === "Consumed" || e.name === "Released" ? "ok" : ""}`}>{e.name}</span></td>
              <td className="text-[13px] text-muted">
                {"treeId" in e.args ? <Link className="link" href={`/tree/${e.args.treeId}`}>tree {String(e.args.treeId)}</Link> : null}
                {"vaultId" in e.args ? <> <Link className="link" href={`/vault/${e.args.vaultId}`}>vault {String(e.args.vaultId)}</Link></> : null}
                {"q" in e.args ? ` · index ${e.args.q}` : ""}
              </td>
              <td><a className="link text-[13px]" href={explorerTx(e.tx)} target="_blank" rel="noreferrer">block {e.block.toLocaleString("en-US")}</a></td>
            </tr>
          ))}
        </tbody>
      </table>
      <ScanNote scan={data.scan} />
    </>
  );
}

export const More = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <Link href={href} className="more">
    {children} <PixelArrow />
  </Link>
);
