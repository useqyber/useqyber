"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { decodeEventLog, encodeFunctionData, isAddress, keccak256, parseEther, type Hex } from "viem";
import { useJson } from "@/lib/useJson";
import { CHAIN, explorerTx, shortAddress } from "@/config/brand";
import { CONTRACTS, deployed } from "@/config/contracts";
import { VAULT_ABI } from "@/lib/abi";
import { explain, waitForReceipt } from "@/lib/client";
import { hexToBytes } from "@/lib/lms/lms";
import { countUsed } from "@/lib/lms/state";
import { cancelExitPayload, consumeMessage, releasePayload, rotatePayload } from "@/lib/qyber/messages";
import { chainBitmap } from "@/lib/qyber/browser";
import { signNext } from "@/lib/keys/signer";
import { useWallet } from "@/components/wallet/WalletProvider";
import { useWalletModal } from "@/components/wallet/WalletButton";
import { KeySelect, Unlock, useStoredKeys } from "@/components/qyber/keys";
import { ethText, type VaultJson } from "@/components/qyber/types";
import { ScanNote } from "@/components/qyber/Lists";
import { PixelArrow } from "@/components/site/Icons";

/* Vault actions call the wallet; every LMS signature comes from a key stored in this browser (see /keys). */

function useTx() {
  const { sendTransaction } = useWallet();
  const [state, setState] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [hash, setHash] = useState<string | null>(null);
  const send = async (label: string, data: Hex, value?: bigint) => {
    setErr(null);
    setHash(null);
    setState(`${label}: confirm in your wallet…`);
    try {
      const h = await sendTransaction({ to: CONTRACTS.vault, data, value });
      setHash(h);
      setState(`${label}: waiting for the receipt…`);
      const r = await waitForReceipt(h);
      if (!r.ok) throw new Error(`${label} reverted.`);
      setState(`${label}: done in block ${r.blockNumber.toLocaleString("en-US")}.`);
      return r;
    } catch (e) {
      setErr(explain(e));
      setState(null);
      return null;
    }
  };
  const view = (
    <>
      {state ? <p className="small mt-3" data-testid="tx-state">{state}</p> : null}
      {hash ? <a className="link text-[13px]" href={explorerTx(hash)} target="_blank" rel="noreferrer">Transaction {hash.slice(0, 14)}…</a> : null}
      {err ? <p className="note bad mt-3" data-testid="tx-error">{err}</p> : null}
    </>
  );
  return { send, view, setErr };
}

/** Create a vault for one of your registered trees (the tree must be registered by the same wallet). */
export function CreateVault() {
  const { address } = useWallet();
  const { open } = useWalletModal();
  const { keys } = useStoredKeys();
  const [sel, setSel] = useState<string | null>(null);
  const [tree, setTree] = useState("");
  const { send, view } = useTx();
  const [made, setMade] = useState<number | null>(null);
  if (!deployed()) return <p className="note">QyberGuardedVault is not deployed yet. Once it is, you can open a vault here.</p>;
  if (!address) return <button type="button" className="btn" onClick={open}>Connect a wallet to open a vault</button>;
  const chosen = keys?.find((k) => k.id === sel);
  const treeId = chosen?.f.treeId ?? (Number(tree) || null);
  return (
    <div className="card pad" data-testid="vault-create">
      <p className="label">Open a vault</p>
      <p className="small mt-2">Pick a registered tree you own. Its LMS key will be needed, with this wallet, for every payout.</p>
      <div className="mt-4 grid gap-2">
        {keys?.length ? <KeySelect keys={keys} value={sel} onChange={setSel} filter={(k) => Boolean(k.f.treeId)} /> : null}
        <input className="field" inputMode="numeric" placeholder="or a tree id" value={tree} onChange={(e) => { setTree(e.target.value.replace(/\D/g, "")); setSel(null); }} />
      </div>
      <button
        type="button"
        className="btn sm mt-4"
        disabled={!treeId}
        data-testid="vault-create-go"
        onClick={async () => {
          const r = await send("Open vault", encodeFunctionData({ abi: VAULT_ABI, functionName: "createVault", args: [BigInt(treeId!)] }));
          for (const log of r?.logs ?? []) {
            try {
              const d = decodeEventLog({ abi: VAULT_ABI, data: log.data as Hex, topics: log.topics as [Hex, ...Hex[]] });
              if (d.eventName === "VaultCreated") setMade(Number((d.args as unknown as { vaultId: bigint }).vaultId));
            } catch {
              // not ours
            }
          }
        }}
      >
        Open vault for tree {treeId ?? "…"} <PixelArrow />
      </button>
      {view}
      {made ? <p className="note ok mt-3">Vault {made} opened. <Link className="link" href={`/vault/${made}`}>Go to vault {made}</Link></p> : null}
    </div>
  );
}

function useNow() {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function Countdown({ readyAt }: { readyAt: number }) {
  const now = useNow();
  const left = Math.max(0, readyAt - now);
  const d = Math.floor(left / 86400);
  const h = Math.floor((left % 86400) / 3600);
  const m = Math.floor((left % 3600) / 60);
  const s = left % 60;
  return (
    <div className="note" data-testid="exit-countdown">
      <p className="label" style={{ color: "var(--warn)" }}>30-day exit in progress</p>
      <p className="mono mt-2 text-[28px] leading-[34px]">{left ? `${d}d ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : "ready"}</p>
      <p className="mt-2 text-[13px] text-muted">
        Ready at {new Date(readyAt * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC (block time). After that the owner wallet can send the whole balance to the
        owner address, and nowhere else. Any valid LMS signature from the vault&rsquo;s tree cancels it before then.
      </p>
    </div>
  );
}

export function VaultView({ id }: { id: number }) {
  const { data, error } = useJson<VaultJson>(`/api/vault/${id}`, 20_000);
  const { address, onChain } = useWallet();
  const { open } = useWalletModal();
  const { keys, reload } = useStoredKeys();
  const [cryptoKey, setCryptoKey] = useState<CryptoKey | null>(null);
  const [depositAmt, setDepositAmt] = useState("");
  const [to, setTo] = useState("");
  const [amt, setAmt] = useState("");
  const [newTree, setNewTree] = useState("");
  const { send, view, setErr } = useTx();
  const [bump, setBump] = useState(0);
  const [used, setUsed] = useState<number | null>(null);
  const now = useNow();
  const v = data && data.deployed && data.found ? data : null;
  useEffect(() => {
    if (!v) return;
    chainBitmap(v.treeId).then((w) => setUsed(w ? countUsed(w) : null));
  }, [v?.treeId, bump]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data) return <p className="small">{error ?? "Reading the chain…"}</p>;
  if (!data.deployed) return <p className="note">QyberGuardedVault is not deployed yet, so vault {id} does not exist.</p>;
  if (!v) return <p className="note">Vault {id} does not exist.</p>;
  const isOwner = address?.toLowerCase() === v.owner.toLowerCase();
  const key = keys?.find((k) => k.f.treeId === v.treeId) ?? null;
  const reserved = used !== null && used >= 1023;

  /** Signs payload for this vault with the stored key of its tree, after reading the chain's index map. */
  async function lmsSign(payload: Hex) {
    if (!key || !cryptoKey) throw new Error("Unlock the key of this vault's tree first.");
    // Checked before signing, so an index is never spent on a transaction the wallet cannot send.
    if (!onChain) throw new Error(`Switch the wallet to ${CHAIN.name} first (account menu), then try again.`);
    const msg = hexToBytes(consumeMessage(CHAIN.id, CONTRACTS.registry as Hex, CONTRACTS.vault as Hex, BigInt(v!.treeId), keccak256(payload)));
    const r = await signNext(key.id, cryptoKey, msg, () => chainBitmap(v!.treeId));
    reload();
    return r.sig as Hex;
  }
  const after = () => setBump((x) => x + 1);

  return (
    <div className="grid grid-cols-1 gap-10 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <div className="min-w-0">
        <p className="label">Balance</p>
        <p className="h1 mt-2" data-testid="vault-balance">{ethText(v.balanceWei)}</p>
        <dl className="kv mt-6">
          <dt>Owner</dt>
          <dd className="mono text-[13px]">{v.owner}</dd>
          <dt>Tree</dt>
          <dd><Link className="link" href={`/tree/${v.treeId}`}>#{v.treeId}</Link>{used !== null ? ` · ${used} of 1,024 indices used` : ""}</dd>
          <dt>Nonce</dt>
          <dd>{v.nonce}</dd>
        </dl>
        {v.exitReadyAt ? <div className="mt-6"><Countdown readyAt={v.exitReadyAt} /></div> : null}
        {reserved ? <p className="note mt-6">Only one free index is left in this tree. It is kept for a rotation to a fresh tree; releases and exit cancels are refused until then.</p> : null}
        <h2 className="h3 mt-10">Events</h2>
        <table className="tbl mt-3" data-testid="vault-events">
          <thead><tr><th style={{ width: 160 }}>Event</th><th>Details</th><th style={{ width: 130 }}>Transaction</th></tr></thead>
          <tbody>
            {[...v.events].reverse().map((e, i) => (
              <tr key={`${e.tx}-${i}`}>
                <td><span className={`pill ${e.name === "Refused" ? "bad" : e.name === "Released" || e.name === "Deposited" ? "ok" : e.name.startsWith("Exit") ? "warn" : ""}`}>{e.name}</span></td>
                <td className="text-[13px] text-muted break">
                  {[
                    "amount" in e.args ? ethText(String(e.args.amount)) : "",
                    "to" in e.args ? `to ${shortAddress(String(e.args.to), 6, 4)}` : "",
                    "from" in e.args ? `from ${shortAddress(String(e.args.from), 6, 4)}` : "",
                    "q" in e.args ? `index ${e.args.q}` : "",
                    "readyAt" in e.args ? `ready ${new Date(Number(e.args.readyAt) * 1000).toISOString().slice(0, 10)}` : "",
                  ].filter(Boolean).join(" · ")}
                </td>
                <td><a className="link text-[13px]" href={explorerTx(e.tx)} target="_blank" rel="noreferrer">block {e.block.toLocaleString("en-US")}</a></td>
              </tr>
            ))}
          </tbody>
        </table>
        <ScanNote scan={v.scan} />
      </div>

      <div className="grid content-start gap-5">
        <div className="card pad">
          <p className="label">Deposit (anyone)</p>
          <div className="mt-3 flex gap-2">
            <input className="field" inputMode="decimal" placeholder="ETH" value={depositAmt} onChange={(e) => setDepositAmt(e.target.value.replace(/[^\d.]/g, ""))} data-testid="deposit-amt" />
            {address ? (
              <button type="button" className="btn sm" disabled={!(Number(depositAmt) > 0)} data-testid="deposit-go" onClick={async () => { await send("Deposit", encodeFunctionData({ abi: VAULT_ABI, functionName: "deposit", args: [BigInt(id)] }), parseEther(depositAmt)); after(); }}>
                Deposit
              </button>
            ) : <button type="button" className="btn sm" onClick={open}>Connect</button>}
          </div>
        </div>

        {isOwner ? (
          <div className="card pad" data-testid="owner-panel">
            <p className="label">Owner actions</p>
            {!key ? (
              <p className="small mt-3">The key of tree {v.treeId} is not in this browser. Import its backup on the <Link className="link" href="/keys">Keys</Link> page to release, cancel an exit or rotate. You can still start the 30-day exit with your wallet alone.</p>
            ) : !cryptoKey ? (
              <div className="mt-3"><p className="small mb-2">Unlock the key of tree {v.treeId} ({key.label}).</p><Unlock rec={key} onUnlocked={setCryptoKey} /></div>
            ) : (
              <>
                <p className="mt-4 text-[14px] font-bold">Release ETH</p>
                <div className="mt-2 grid gap-2">
                  <input className="field mono" placeholder="Recipient 0x…" value={to} onChange={(e) => setTo(e.target.value.trim())} data-testid="release-to" />
                  <input className="field" inputMode="decimal" placeholder="Amount in ETH" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^\d.]/g, ""))} data-testid="release-amt" />
                </div>
                <button
                  type="button"
                  className="btn sm mt-3"
                  disabled={!isAddress(to) || !(Number(amt) > 0) || reserved}
                  data-testid="release-go"
                  onClick={async () => {
                    try {
                      const wei = parseEther(amt);
                      const sig = await lmsSign(releasePayload(CHAIN.id, CONTRACTS.vault as Hex, BigInt(id), to as Hex, wei, v.nonce));
                      await send("Release", encodeFunctionData({ abi: VAULT_ABI, functionName: "release", args: [BigInt(id), to as Hex, wei, sig] }));
                      after();
                    } catch (e) {
                      setErr(explain(e));
                    }
                  }}
                >
                  Sign and release <PixelArrow />
                </button>
                {v.exitReadyAt ? (
                  <button type="button" className="btn sm ghost mt-5 w-full" disabled={reserved} data-testid="cancel-exit-go" onClick={async () => {
                    try {
                      const sig = await lmsSign(cancelExitPayload(CHAIN.id, CONTRACTS.vault as Hex, BigInt(id), v.nonce));
                      await send("Cancel exit", encodeFunctionData({ abi: VAULT_ABI, functionName: "cancelExit", args: [BigInt(id), sig] }));
                      after();
                    } catch (e) {
                      setErr(explain(e));
                    }
                  }}>
                    Cancel the exit with an LMS signature
                  </button>
                ) : null}
                <p className="mt-6 text-[14px] font-bold">Rotate to a fresh tree</p>
                <p className="small mt-1">Register a new tree with this wallet first. Allowed on the last free index.</p>
                <div className="mt-2 flex gap-2">
                  <input className="field" inputMode="numeric" placeholder="New tree id" value={newTree} onChange={(e) => setNewTree(e.target.value.replace(/\D/g, ""))} />
                  <button type="button" className="btn sm ghost" disabled={!(Number(newTree) > 0)} onClick={async () => {
                    try {
                      const sig = await lmsSign(rotatePayload(CHAIN.id, CONTRACTS.vault as Hex, BigInt(id), BigInt(newTree), v.nonce));
                      await send("Rotate", encodeFunctionData({ abi: VAULT_ABI, functionName: "rotateTree", args: [BigInt(id), BigInt(newTree), sig] }));
                      after();
                    } catch (e) {
                      setErr(explain(e));
                    }
                  }}>
                    Rotate
                  </button>
                </div>
              </>
            )}
            <div className="mt-6 border-t border-line pt-5">
              <p className="text-[14px] font-bold">Wallet-only exit</p>
              <p className="small mt-1">A wallet key alone can only start a 30-day public exit that your LMS key can cancel. Use it if the LMS key is lost.</p>
              {!v.exitReadyAt ? (
                <button type="button" className="btn sm ghost mt-3" data-testid="start-exit-go" onClick={async () => { await send("Start exit", encodeFunctionData({ abi: VAULT_ABI, functionName: "startExit", args: [BigInt(id)] })); after(); }}>
                  Start the 30-day exit
                </button>
              ) : (
                <button type="button" className="btn sm ghost mt-3" disabled={now < v.exitReadyAt} data-testid="finish-exit-go" onClick={async () => { await send("Finish exit", encodeFunctionData({ abi: VAULT_ABI, functionName: "finishExit", args: [BigInt(id)] })); after(); }}>
                  Finish the exit (balance to the owner address)
                </button>
              )}
            </div>
            {view}
          </div>
        ) : (
          <div className="card pad">
            <p className="small">{address ? "This wallet is not the owner of this vault. Only the owner can release, rotate or exit." : "Connect the owner wallet to release, rotate or exit."}</p>
            {view}
          </div>
        )}
      </div>
    </div>
  );
}
