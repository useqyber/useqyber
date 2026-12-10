"use client";

import { useCallback, useEffect, useState } from "react";
import { parseKeyFile, type KeyFile } from "@/lib/lms/keyfile";
import { listKeys, type KeyRecord } from "@/lib/keys/store";
import { unlock } from "@/lib/keys/signer";
import { shortAddress } from "@/config/brand";

/* Shared pieces of the browser key manager: the list of stored trees and an unlock box. */

export type Stored = KeyRecord & { f: KeyFile };

export function useStoredKeys() {
  const [keys, setKeys] = useState<Stored[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      const all = await listKeys();
      setKeys(all.map((r) => ({ ...r, f: parseKeyFile(r.file) })).sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setKeys([]);
    }
  }, []);
  useEffect(() => {
    // Initial read of IndexedDB after mount (browser only).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    reload();
  }, [reload]);
  return { keys, error, reload };
}

/** A select of stored trees. */
export function KeySelect({ keys, value, onChange, filter }: { keys: Stored[]; value: string | null; onChange: (id: string) => void; filter?: (k: Stored) => boolean }) {
  const list = filter ? keys.filter(filter) : keys;
  if (!list.length) return <p className="small">No matching key in this browser yet. Make or import one on the Keys page.</p>;
  return (
    <select className="field" value={value ?? ""} onChange={(e) => onChange(e.target.value)} data-testid="key-select">
      <option value="" disabled>
        Choose a key
      </option>
      {list.map((k) => (
        <option key={k.id} value={k.id}>
          {k.label} · I {shortAddress(`0x${k.id}`, 6, 4)} · {k.f.treeId ? `tree ${k.f.treeId}` : "not registered"} · next index {k.f.nextQ}
        </option>
      ))}
    </select>
  );
}

/** Passphrase box; resolves the AES key once the passphrase opens the file. */
export function Unlock({ rec, onUnlocked }: { rec: KeyRecord; onUnlocked: (k: CryptoKey) => void }) {
  const [pass, setPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="flex flex-wrap gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          onUnlocked(await unlock(rec, pass));
          setPass("");
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <input className="field min-w-0 flex-1" type="password" autoComplete="current-password" placeholder="Passphrase for this key" value={pass} onChange={(e) => setPass(e.target.value)} data-testid="unlock-pass" />
      <button className="btn sm" disabled={busy || pass.length < 10} data-testid="unlock-go">
        {busy ? "Opening…" : "Unlock"}
      </button>
      {error ? <p className="w-full text-[13px] text-bad">{error}</p> : null}
    </form>
  );
}
