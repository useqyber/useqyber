"use client";

import { useState } from "react";
import { isAddress, keccak256, toBytes, type Hex } from "viem";
import vectors from "@/lib/lms/rfc8554-vectors.json";
import { decodePublicKey, hexToBytes, verifyDetailed } from "@/lib/lms/lms";
import { consumeMessage, STATUS_TEXT } from "@/lib/qyber/messages";
import { chainCheck, chainTree, chainVerifyPublicKey } from "@/lib/qyber/browser";
import { CHAIN } from "@/config/brand";
import { CONTRACTS, deployed } from "@/config/contracts";
import { explain } from "@/lib/client";
import { PixelArrow } from "@/components/site/Icons";

type Line = { ok: boolean | null; text: string };
const hx = (s: string) => (s.trim().startsWith("0x") ? s.trim() : `0x${s.trim()}`) as Hex;

/* Two checks: a signature for a registered tree + consumer (what verifyAndConsume would answer), or any LMS key + message. */
export function VerifyForm() {
  const [mode, setMode] = useState<"tree" | "raw">("tree");
  const [tree, setTree] = useState("");
  const [consumer, setConsumer] = useState("");
  const [payload, setPayload] = useState("");
  const [pub, setPub] = useState("");
  const [msg, setMsg] = useState("");
  const [sig, setSig] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    const out: Line[] = [];
    const add = (l: Line) => {
      out.push(l);
      setLines([...out]);
    };
    setLines([]);
    try {
      const s = hexToBytes(sig);
      if (mode === "raw") {
        const r = verifyDetailed(decodePublicKey(hexToBytes(pub)), hexToBytes(msg), s);
        add({ ok: r.ok, text: `This browser (RFC 8554): ${r.ok ? `valid, index ${r.q}` : `invalid: ${r.reason}`}.` });
        if (deployed()) {
          const c = await chainVerifyPublicKey(hx(pub), hx(msg || "0x"), hx(sig));
          add({ ok: c.valid, text: `QyberRegistry.verifyPublicKey (eth_call): ${c.valid ? `valid, index ${c.q}` : "invalid"}.` });
        } else add({ ok: null, text: "On-chain check: contracts not deployed yet." });
        return;
      }
      if (!deployed()) {
        add({ ok: null, text: "Checking against a registered tree needs QyberRegistry: not deployed yet. Use “Any LMS key” meanwhile." });
        return;
      }
      const id = Number(tree);
      const t = await chainTree(id);
      if (!t) {
        add({ ok: false, text: `Tree ${id} is not registered.` });
        return;
      }
      const ph = (/^0x[0-9a-fA-F]{64}$/.test(payload.trim()) ? payload.trim() : keccak256(toBytes(payload))) as Hex;
      const m = consumeMessage(CHAIN.id, CONTRACTS.registry as Hex, consumer as Hex, BigInt(id), ph);
      const r = verifyDetailed({ lmsType: 6, otsType: 3, I: hexToBytes(t.I), root: hexToBytes(t.root) }, hexToBytes(m), s);
      add({ ok: r.ok, text: `This browser (RFC 8554): ${r.ok ? `valid, index ${r.q}` : `invalid: ${r.reason}`}.` });
      const c = await chainCheck(id, consumer, ph, hx(sig));
      const good = c.status === "Ok";
      add({ ok: good ? true : c.status === "Replay" || c.status === "ReuseAttempt" ? null : false, text: `QyberRegistry.check (eth_call): ${c.status}, ${STATUS_TEXT[c.status]}${c.usedAtL2Block ? ` (index ${c.q} used at L2 block ${c.usedAtL2Block.toLocaleString("en-US")})` : ""}.` });
    } catch (e) {
      add({ ok: false, text: explain(e) });
    } finally {
      setBusy(false);
    }
  }

  const canRun = sig.trim().length > 0 && (mode === "raw" ? pub.trim().length > 0 : Number(tree) > 0 && isAddress(consumer));
  return (
    <div className="card pad" data-testid="verify-form">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={`btn sm ${mode === "tree" ? "" : "ghost"}`} onClick={() => setMode("tree")}>
          Registered tree
        </button>
        <button type="button" className={`btn sm ${mode === "raw" ? "" : "ghost"}`} onClick={() => setMode("raw")} data-testid="verify-mode-raw">
          Any LMS key
        </button>
      </div>
      <div className="mt-5 grid gap-2">
        {mode === "tree" ? (
          <>
            <input className="field" inputMode="numeric" placeholder="Tree id" value={tree} onChange={(e) => setTree(e.target.value.replace(/\D/g, ""))} />
            <input className="field mono" placeholder="Consumer address (the contract that calls verifyAndConsume)" value={consumer} onChange={(e) => setConsumer(e.target.value.trim())} />
            <input className="field mono" placeholder="Payload hash 0x… (or text, hashed with keccak256)" value={payload} onChange={(e) => setPayload(e.target.value)} />
          </>
        ) : (
          <>
            <textarea className="field" rows={2} placeholder="Public key, hex (u32 LMS type, u32 LM-OTS type, I, root: 56 bytes)" value={pub} onChange={(e) => setPub(e.target.value)} data-testid="verify-pub" />
            <textarea className="field" rows={2} placeholder="Message, hex" value={msg} onChange={(e) => setMsg(e.target.value)} data-testid="verify-msg" />
            <button
              type="button"
              className="more justify-self-start text-[13px]"
              onClick={() => {
                const v = vectors.cases[1].levels[0];
                setPub(v.publicKey);
                setMsg(v.message);
                setSig(v.signature);
              }}
              data-testid="verify-load-vector"
            >
              Fill in RFC 8554 test case 2 (H10/W4) <PixelArrow />
            </button>
          </>
        )}
        <textarea className="field" rows={4} placeholder="Signature, hex (2,508 bytes for H10/W4)" value={sig} onChange={(e) => setSig(e.target.value)} data-testid="verify-sig" />
      </div>
      <button type="button" className="btn sm mt-4" disabled={!canRun || busy} onClick={run} data-testid="verify-go">
        {busy ? "Checking…" : "Verify"} <PixelArrow />
      </button>
      {lines.length ? (
        <ul className="mt-5 grid gap-2" data-testid="verify-out">
          {lines.map((l, i) => (
            <li key={i} className="stamp flex gap-3 text-[14px]">
              <span className={`pill ${l.ok === null ? "warn" : l.ok ? "ok" : "bad"}`}>{l.ok === null ? "info" : l.ok ? "pass" : "fail"}</span>
              <span className="min-w-0 break">{l.text}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
