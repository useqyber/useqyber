"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { decodeEventLog, encodeFunctionData, isAddress, keccak256, toBytes, type Hex } from "viem";
import { CHAIN, explorerTx } from "@/config/brand";
import { CONTRACTS, deployed } from "@/config/contracts";
import { REGISTRY_ABI } from "@/lib/abi";
import { explain, waitForReceipt } from "@/lib/client";
import { hexToBytes } from "@/lib/lms/lms";
import { highestUsed, countUsed } from "@/lib/lms/state";
import { consumeMessage, registerMessage } from "@/lib/qyber/messages";
import { chainBitmap, treeIdOfKey } from "@/lib/qyber/browser";
import { advance, createKey, importKey, publicKeyHex, setTreeId, signNext } from "@/lib/keys/signer";
import { deleteKey } from "@/lib/keys/store";
import { useWallet } from "@/components/wallet/WalletProvider";
import { useWalletModal } from "@/components/wallet/WalletButton";
import { KeySelect, Unlock, useStoredKeys, type Stored } from "@/components/qyber/keys";
import { PixelArrow } from "@/components/site/Icons";

const ZERO_WORDS = [0n, 0n, 0n, 0n] as const;

function download(name: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function KeyManager() {
  const { keys, error, reload } = useStoredKeys();
  const [picked, setSel] = useState<string | null>(null);
  const sel = picked ?? keys?.at(-1)?.id ?? null;
  const current = keys?.find((k) => k.id === sel) ?? null;

  return (
    <div className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <div className="grid content-start gap-6">
        <Create onDone={(id) => reload().then(() => setSel(id))} />
        <Import onDone={(id) => reload().then(() => setSel(id))} />
      </div>
      <div className="card pad min-w-0" data-testid="key-panel">
        <p className="label">Keys in this browser</p>
        {error ? <p className="note bad mt-3">{error}</p> : null}
        {keys === null ? <p className="small mt-3">Reading IndexedDB…</p> : keys.length === 0 ? <p className="small mt-3">No key yet. Make one on the left, or import a backup.</p> : (
          <div className="mt-3">
            <KeySelect keys={keys} value={sel} onChange={setSel} />
          </div>
        )}
        {current ? <KeyPanel key={current.id} k={current} onChange={reload} onDeleted={() => { setSel(null); reload(); }} /> : null}
      </div>
    </div>
  );
}

function Create({ onDone }: { onDone: (id: string) => void }) {
  const [label, setLabel] = useState("My tree");
  const [pass, setPass] = useState("");
  const [pass2, setPass2] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const ok = pass.length >= 10 && pass === pass2 && label.trim().length > 0;
  return (
    <form
      className="card pad"
      data-testid="keygen"
      onSubmit={async (e) => {
        e.preventDefault();
        setErr(null);
        setProgress(0);
        try {
          const rec = await createKey(label.trim().slice(0, 40), pass, setProgress);
          setPass("");
          setPass2("");
          onDone(rec.id);
        } catch (x) {
          setErr(x instanceof Error ? x.message : String(x));
        } finally {
          setProgress(null);
        }
      }}
    >
      <p className="label">Make a new tree</p>
      <p className="small mt-2">1,024 one-time indices (LMS_SHA256_M32_H10, LMOTS_SHA256_N32_W4). Built in a Web Worker in this browser; the secret seed is encrypted with your passphrase before it is stored.</p>
      <div className="mt-4 grid gap-2">
        <input className="field" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label" maxLength={40} />
        <input className="field" type="password" autoComplete="new-password" placeholder="Passphrase (10+ characters)" value={pass} onChange={(e) => setPass(e.target.value)} data-testid="keygen-pass" />
        <input className="field" type="password" autoComplete="new-password" placeholder="Repeat passphrase" value={pass2} onChange={(e) => setPass2(e.target.value)} data-testid="keygen-pass2" />
      </div>
      {progress !== null ? (
        <div className="mt-4">
          <div className="bar" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
            <i style={{ width: `${progress * 100}%` }} />
          </div>
          <p className="mono mt-2 text-[12px] text-dim">{progress < 1 ? `Building leaves: ${Math.round(progress * 1024)} / 1,024` : "Encrypting and storing…"}</p>
        </div>
      ) : null}
      {err ? <p className="note bad mt-3">{err}</p> : null}
      <button className="btn sm mt-4" disabled={!ok || progress !== null} data-testid="keygen-go">
        Make key <PixelArrow />
      </button>
      <p className="mt-3 text-[12.5px] text-dim">This is a software key, not a hardware module. NIST SP 800-208 recommends hardware modules for production keys.</p>
    </form>
  );
}

function Import({ onDone }: { onDone: (id: string) => void }) {
  const [text, setText] = useState<string | null>(null);
  const [pass, setPass] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  return (
    <form
      className="card pad"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!text) return;
        setErr(null);
        setMsg(null);
        try {
          const r = await importKey(text, pass);
          setPass("");
          setMsg(r.merged ? `Merged with the copy already here. Next index is now ${r.nextQ} (the larger of the two).` : `Imported. Next index ${r.nextQ}.`);
          onDone(r.rec.id);
        } catch (x) {
          setErr(x instanceof Error ? x.message : String(x));
        }
      }}
    >
      <p className="label">Import a backup</p>
      <p className="small mt-2">A key file from this site or the CLI. If this tree is already stored here, the next index becomes the larger of the two: an import never moves it back.</p>
      <div className="mt-4 grid gap-2">
        <input className="field" type="file" accept="application/json,.json" onChange={async (e) => setText((await e.target.files?.[0]?.text()) ?? null)} data-testid="import-file" />
        <input className="field" type="password" placeholder="Passphrase of the backup" value={pass} onChange={(e) => setPass(e.target.value)} data-testid="import-pass" />
      </div>
      {msg ? <p className="note ok mt-3">{msg}</p> : null}
      {err ? <p className="note bad mt-3">{err}</p> : null}
      <button className="btn sm ghost mt-4" disabled={!text || pass.length < 10} data-testid="import-go">
        Import
      </button>
    </form>
  );
}

function KeyPanel({ k, onChange, onDeleted }: { k: Stored; onChange: () => void; onDeleted: () => void }) {
  const [key, setKey] = useState<CryptoKey | null>(null);
  const [words, setWords] = useState<bigint[] | null>(null);
  const treeId = k.f.treeId ?? null;
  useEffect(() => {
    if (!treeId || !deployed()) return;
    let dead = false;
    chainBitmap(treeId).then((w) => !dead && setWords(w));
    return () => {
      dead = true;
    };
  }, [treeId, k.f.nextQ]);
  const top = words ? highestUsed(words) : -1;
  return (
    <div className="mt-6 grid gap-5">
      <dl className="kv">
        <dt>Label</dt>
        <dd>{k.label}</dd>
        <dt>Public key</dt>
        <dd className="mono text-[12px] break">{publicKeyHex(k.f)}</dd>
        <dt>Next index</dt>
        <dd data-testid="key-next">{k.f.nextQ} of 1,024</dd>
        <dt>On chain</dt>
        <dd>
          {treeId ? (
            <>
              <Link className="link" href={`/tree/${treeId}`}>
                tree {treeId}
              </Link>
              {words ? ` · ${countUsed(words)} used, highest ${top}` : deployed() ? " · reading…" : ""}
            </>
          ) : (
            "not registered"
          )}
        </dd>
      </dl>
      {words && top >= k.f.nextQ ? <p className="note bad">The chain shows index {top} used but this copy says {k.f.nextQ} is next. This copy is behind; signing is refused until you move it forward.</p> : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn sm ghost" onClick={() => download(`useqyber-${k.label.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${k.id.slice(0, 8)}.json`, k.file)} data-testid="key-export">
          Download encrypted backup
        </button>
        <button
          type="button"
          className="btn sm ghost"
          onClick={async () => {
            if (window.confirm("Delete this key from this browser? Without a backup it is gone, and any vault that needs it can only leave through the 30-day exit.")) {
              await deleteKey(k.id);
              onDeleted();
            }
          }}
        >
          Delete from this browser
        </button>
      </div>
      <p className="text-[12.5px] text-dim">A backup is a snapshot. Restoring it on another device works only because this site and the CLI read the chain before every signature; never sign with two copies offline.</p>
      {!key ? (
        <div>
          <p className="label mb-2">Unlock to register or sign</p>
          <Unlock rec={k} onUnlocked={setKey} />
        </div>
      ) : (
        <>
          {words && top >= k.f.nextQ ? (
            <button type="button" className="btn sm" onClick={async () => { await advance(k.id, key, top + 1); onChange(); }}>
              Move this copy forward to {top + 1}
            </button>
          ) : null}
          {!treeId ? <Register k={k} cryptoKey={key} onDone={onChange} /> : <Sign k={k} cryptoKey={key} treeId={treeId} onDone={onChange} />}
        </>
      )}
    </div>
  );
}

function Register({ k, cryptoKey, onDone }: { k: Stored; cryptoKey: CryptoKey; onDone: () => void }) {
  const { address, onChain, switchNetwork, sendTransaction } = useWallet();
  const { open } = useWalletModal();
  const [state, setState] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (!deployed()) return <p className="note">Registering needs QyberRegistry on {CHAIN.name}: not deployed yet. Your key stays here meanwhile.</p>;
  if (!address) return <button type="button" className="btn sm" onClick={open}>Connect a wallet to register</button>;
  // Checked before signing, so an index is never spent on a transaction the wallet cannot send.
  if (!onChain) return <button type="button" className="btn sm" onClick={switchNetwork}>Switch the wallet to {CHAIN.name}</button>;
  return (
    <div className="card pad" style={{ background: "var(--panel-2)" }}>
      <p className="label">Register this tree</p>
      <p className="small mt-2">The registry only accepts a key with a signature from it over your wallet address (proof of possession), so nobody can register your public key first. That signature uses one index.</p>
      <button
        type="button"
        className="btn sm mt-4"
        data-testid="register-go"
        onClick={async () => {
          setErr(null);
          try {
            const I = `0x${k.f.I}` as Hex;
            const root = `0x${k.f.root}` as Hex;
            const known = await treeIdOfKey(I, root);
            if (known) {
              await setTreeId(k.id, cryptoKey, known, CONTRACTS.registry, CHAIN.id);
              setState(`Already registered as tree ${known}; linked.`);
              return onDone();
            }
            if (known === null) throw new Error("Could not read the registry. Try again.");
            setState("Signing in the worker…");
            const msg = hexToBytes(registerMessage(CHAIN.id, CONTRACTS.registry as Hex, address as Hex, I, root));
            const { sig } = await signNext(k.id, cryptoKey, msg, async () => [...ZERO_WORDS]);
            onDone();
            setState("Confirm in your wallet…");
            const hash = await sendTransaction({ to: CONTRACTS.registry, data: encodeFunctionData({ abi: REGISTRY_ABI, functionName: "registerTree", args: [I, root, sig as Hex] }) });
            setState(`Sent ${hash.slice(0, 12)}… waiting for the receipt.`);
            const r = await waitForReceipt(hash);
            if (!r.ok) throw new Error("The registration transaction reverted.");
            for (const log of r.logs) {
              try {
                const d = decodeEventLog({ abi: REGISTRY_ABI, data: log.data as Hex, topics: log.topics as [Hex, ...Hex[]] });
                if (d.eventName === "TreeRegistered") {
                  const id = Number((d.args as unknown as { treeId: bigint }).treeId);
                  await setTreeId(k.id, cryptoKey, id, CONTRACTS.registry, CHAIN.id);
                  setState(`Registered as tree ${id}.`);
                }
              } catch {
                // another contract's log
              }
            }
            onDone();
          } catch (x) {
            setErr(explain(x));
            setState(null);
          }
        }}
      >
        Register on {CHAIN.name} <PixelArrow />
      </button>
      {state ? <p className="small mt-3" data-testid="register-state">{state}</p> : null}
      {err ? <p className="note bad mt-3">{err}</p> : null}
    </div>
  );
}

function Sign({ k, cryptoKey, treeId, onDone }: { k: Stored; cryptoKey: CryptoKey; treeId: number; onDone: () => void }) {
  const { address, sendTransaction } = useWallet();
  const [consumer, setConsumer] = useState(address ?? "");
  const [payload, setPayload] = useState("");
  const [out, setOut] = useState<{ q: number; sig: string; ph: Hex; consumer: string } | null>(null);
  const [tx, setTx] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const ph = (/^0x[0-9a-fA-F]{64}$/.test(payload.trim()) ? payload.trim() : keccak256(toBytes(payload))) as Hex;
  return (
    <div className="card pad" style={{ background: "var(--panel-2)" }}>
      <p className="label">Sign for a consumer</p>
      <p className="small mt-2">The signature covers chain {CHAIN.id}, the registry, the consumer contract (the address that will call verifyAndConsume), tree {treeId} and a payload hash. It is valid for that consumer only.</p>
      <div className="mt-4 grid gap-2">
        <input className="field mono" placeholder="Consumer address 0x…" value={consumer} onChange={(e) => setConsumer(e.target.value.trim())} data-testid="sign-consumer" />
        <input className="field mono" placeholder="Payload: a 32-byte hash 0x…, or any text (hashed with keccak256)" value={payload} onChange={(e) => setPayload(e.target.value)} data-testid="sign-payload" />
        <p className="mono text-[11.5px] text-dim break">payloadHash {ph}</p>
      </div>
      {progress !== null && progress < 1 ? (
        <div className="bar mt-3">
          <i style={{ width: `${progress * 100}%` }} />
        </div>
      ) : null}
      <button
        type="button"
        className="btn sm mt-4"
        disabled={!isAddress(consumer) || !deployed()}
        data-testid="sign-go"
        onClick={async () => {
          setErr(null);
          setOut(null);
          setTx(null);
          setProgress(0);
          try {
            const msg = hexToBytes(consumeMessage(CHAIN.id, CONTRACTS.registry as Hex, consumer as Hex, BigInt(treeId), ph));
            const r = await signNext(k.id, cryptoKey, msg, () => chainBitmap(treeId), setProgress);
            setOut({ ...r, ph, consumer });
            onDone();
          } catch (x) {
            setErr(x instanceof Error ? x.message : String(x));
          } finally {
            setProgress(null);
          }
        }}
      >
        Sign with the next index <PixelArrow />
      </button>
      {!deployed() ? <p className="small mt-2">Signing for the registry needs it deployed: not deployed yet.</p> : null}
      {out ? (
        <div className="mt-4 grid gap-2" data-testid="sign-out">
          <p className="note ok">Index {out.q} is now marked used in this browser. Signature ({(out.sig.length - 2) / 2} bytes):</p>
          <textarea className="field" rows={4} readOnly value={out.sig} />
          {address && out.consumer.toLowerCase() === address.toLowerCase() ? (
            <button
              type="button"
              className="btn sm ghost"
              onClick={async () => {
                setErr(null);
                try {
                  const hash = await sendTransaction({ to: CONTRACTS.registry, data: encodeFunctionData({ abi: REGISTRY_ABI, functionName: "verifyAndConsume", args: [BigInt(treeId), out.ph, out.sig as Hex] }) });
                  setTx(hash);
                  await waitForReceipt(hash);
                  onDone();
                } catch (x) {
                  setErr(explain(x));
                }
              }}
            >
              Record it now: verifyAndConsume from my wallet
            </button>
          ) : (
            <p className="small">Hand it to the consumer contract; it records the index when it calls verifyAndConsume.</p>
          )}
          {tx ? (
            <a className="link text-[13px]" href={explorerTx(tx)} target="_blank" rel="noreferrer">
              Transaction {tx.slice(0, 14)}…
            </a>
          ) : null}
        </div>
      ) : null}
      {err ? <p className="note bad mt-3">{err}</p> : null}
    </div>
  );
}
