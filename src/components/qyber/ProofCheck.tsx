"use client";

import { useState } from "react";
import { keccak256, type Hex } from "viem";
import vectors from "@/lib/lms/rfc8554-vectors.json";
import { decodePublicKey, hexToBytes, verifyDetailed, QYBER_LMS_TYPE, QYBER_OTS_TYPE } from "@/lib/lms/lms";
import { consumeMessage, STATUS_TEXT } from "@/lib/qyber/messages";
import { chainCheck, chainVerifyPublicKey, chainVerifyRaw, dryConsume } from "@/lib/qyber/browser";
import { CHAIN, explorerTx, shortAddress } from "@/config/brand";
import { deployed } from "@/config/contracts";
import { PixelArrow } from "@/components/site/Icons";
import { explain } from "@/lib/client";
import { proofButtonLabel } from "@/lib/qyber/proof-label";
import { announceRecorded, useRecorded } from "@/components/qyber/useRecorded";

/*
 * The one-click proof (no wallet). Loads the newest signature QyberRegistry recorded, checks it twice (in this browser with
 * lms.ts, and by the contract through eth_call), then "Replay it" asks the contract what would happen if the same
 * signature were sent again. Before anything is recorded, it checks the RFC 8554 test vectors instead and says so.
 */

type Latest = {
  deployed: boolean;
  found: boolean;
  registry?: string;
  treeId?: number;
  q?: number;
  consumer?: string;
  payloadHash?: Hex;
  messageHash?: Hex;
  block?: number;
  tx?: string;
  I?: Hex;
  root?: Hex;
  signature?: Hex;
};
type Step = { text: string; ok: boolean | null; detail?: string };

const pubHex = (I: Hex, root: Hex) => `0x${"00000006"}${"00000003"}${I.slice(2)}${root.slice(2)}` as Hex;
function timed<T>(fn: () => T): [T, number] {
  const t0 = performance.now();
  const r = fn();
  return [r, performance.now() - t0];
}
const toHex = (b: Uint8Array) => `0x${Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("")}` as Hex;

export function ProofCheck() {
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState<Step[]>([]);
  const [latest, setLatest] = useState<Latest | null>(null);
  const [replay, setReplay] = useState<{ text: string; ok: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const recorded = useRecorded();

  const push = (s: Step) => setSteps((x) => [...x, s]);

  async function run() {
    setBusy(true);
    setSteps([]);
    setReplay(null);
    setError(null);
    try {
      const res = await fetch("/api/signature/latest", { cache: "no-store" });
      const body = (await res.json().catch(() => null)) as (Latest & { error?: string }) | null;
      if (!res.ok || !body) throw new Error(body?.error ?? "The chain could not be read.");
      setLatest(body);
      announceRecorded(body.found);
      if (!body.found) {
        push({ text: body.deployed ? "No consumed signature on chain yet." : "The contracts are not deployed yet, so there is no consumed signature on chain yet.", ok: null });
        await vectorsCheck(body.deployed);
        return;
      }
      const message = consumeMessage(CHAIN.id, body.registry as Hex, body.consumer as Hex, BigInt(body.treeId!), body.payloadHash!);
      push({ text: `Loaded the Consumed event of tree ${body.treeId}, index ${body.q}, L2 block ${body.block?.toLocaleString("en-US")}.`, ok: true, detail: body.tx });
      push({ text: "Rebuilt the signed message (chain, registry, consumer, tree, payload hash); its keccak256 equals the event's messageHash.", ok: keccak256(message) === body.messageHash });
      const pub = decodePublicKey(hexToBytes(pubHex(body.I!, body.root!)));
      const [r, ms] = timed(() => verifyDetailed(pub, hexToBytes(message), hexToBytes(body.signature!)));
      push({ text: `Verified in this browser (RFC 8554, ${ms.toFixed(0)} ms): ${r.ok ? `valid, index ${r.q}` : `invalid (${r.reason})`}.`, ok: r.ok });
      const c = await chainVerifyRaw(body.treeId!, message, body.signature!);
      push({ text: `Verified by QyberRegistry.verifyRaw through eth_call: ${c.valid ? `valid, index ${c.q}` : "invalid"}.`, ok: c.valid });
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  }

  async function vectorsCheck(onChain: boolean) {
    let all = true;
    for (const [ci, c] of vectors.cases.entries()) {
      for (const [li, l] of c.levels.entries()) {
        const r = verifyDetailed(decodePublicKey(hexToBytes(l.publicKey)), hexToBytes(l.message), hexToBytes(l.signature));
        all &&= r.ok;
        push({ text: `RFC 8554 test case ${ci + 1}, level ${li}: verified in this browser, ${r.ok ? "valid" : "invalid"}.`, ok: r.ok });
      }
    }
    const tc = vectors.cases[1].levels[0];
    const bad = hexToBytes(tc.message);
    bad[0] ^= 1;
    const t = verifyDetailed(decodePublicKey(hexToBytes(tc.publicKey)), bad, hexToBytes(tc.signature));
    push({ text: `The same test case with one message byte changed: ${t.ok ? "accepted (unexpected)" : "refused"}.`, ok: !t.ok });
    if (onChain) {
      const r = await chainVerifyPublicKey(toHex(hexToBytes(tc.publicKey)), toHex(hexToBytes(tc.message)), toHex(hexToBytes(tc.signature)));
      push({ text: `QyberRegistry.verifyPublicKey through eth_call on test case 2 level 0 (H10/W4): ${r.valid ? "valid" : "invalid"}.`, ok: r.valid });
    }
    if (!all) setError("A test vector failed in this browser.");
  }

  async function doReplay() {
    if (!latest?.found) return;
    setBusy(true);
    setError(null);
    try {
      const s = await dryConsume(latest.treeId!, latest.consumer!, latest.payloadHash!, latest.signature!);
      const c = await chainCheck(latest.treeId!, latest.consumer!, latest.payloadHash!, latest.signature!);
      const refused = s.status !== "Ok";
      setReplay({
        ok: refused,
        text: refused
          ? `refused: index ${c.q} already used at block ${c.usedAtL2Block.toLocaleString("en-US")} (${STATUS_TEXT[s.status]}).`
          : "The contract answered Ok. That would mean the index is free, which contradicts the recorded event.",
      });
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card gridfield p-5 md:p-8" data-testid="proof">
      <div className="flex flex-wrap gap-3">
        <button type="button" className="btn" onClick={run} disabled={busy} data-testid="proof-run">
          {busy && !latest ? "Checking…" : proofButtonLabel(recorded)} <PixelArrow />
        </button>
        <button type="button" className="btn ghost" onClick={doReplay} disabled={busy || !latest?.found} data-testid="proof-replay" title={latest?.found ? "" : "Needs a recorded signature"}>
          Replay it <PixelArrow />
        </button>
      </div>
      <p className="small mt-4">
        No wallet needed. Parameters: LMS_SHA256_M32_H10 with LMOTS_SHA256_N32_W4 (type {QYBER_LMS_TYPE} / {QYBER_OTS_TYPE}), 2,508-byte signatures.
        {deployed() ? "" : " Contracts: not deployed yet."}
      </p>
      {steps.length ? (
        <ol className="mt-6 grid gap-2" data-testid="proof-steps">
          {steps.map((s, i) => (
            <li key={i} className="stamp flex gap-3 text-[14px] leading-[22px]">
              <span className={`pill ${s.ok === null ? "warn" : s.ok ? "ok" : "bad"}`} style={{ minWidth: 54, justifyContent: "center" }}>
                {s.ok === null ? "info" : s.ok ? "pass" : "fail"}
              </span>
              <span className="min-w-0 break">
                {s.text}{" "}
                {s.detail ? (
                  <a className="link" href={explorerTx(s.detail)} target="_blank" rel="noreferrer">
                    tx {shortAddress(s.detail, 8, 6)}
                  </a>
                ) : null}
              </span>
            </li>
          ))}
        </ol>
      ) : null}
      {replay ? (
        <p className={`note mt-5 stamp ${replay.ok ? "shake" : "bad"}`} data-testid="proof-replay-result">
          {replay.text}
        </p>
      ) : null}
      {error ? (
        <p className="note bad mt-5" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
