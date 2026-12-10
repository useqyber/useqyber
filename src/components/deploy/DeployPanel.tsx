"use client";

import { useState } from "react";
import { encodeAbiParameters, type Hex } from "viem";
import artifacts from "@/lib/contracts/artifacts.json";
import { CHAIN } from "@/config/brand";
import { useWallet } from "@/components/wallet/WalletProvider";
import { useWalletModal } from "@/components/wallet/WalletButton";
import { explain, waitForReceipt } from "@/lib/client";

/*
 * Owner tool (localhost only). Deploys QyberRegistry() and then QyberGuardedVault(registry) from the owner's wallet, shows
 * the sha256 of each creation code (compare with `npm run contracts:artifacts`), and prints src/config/deployment.json.
 * Gas is estimated by the chain before the wallet opens (txfees.ts, +30%), with a balance check.
 */
export function DeployPanel() {
  const wallet = useWallet();
  const { open } = useWalletModal();
  const [reg, setReg] = useState<{ address: string; tx: string; block: number } | null>(null);
  const [vault, setVault] = useState<{ address: string; tx: string; block: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const A = artifacts.contracts;

  async function deploy(which: "registry" | "vault") {
    setErr(null);
    setBusy(true);
    try {
      const data = which === "registry" ? A.QyberRegistry.creation : A.QyberGuardedVault.creation + encodeAbiParameters([{ type: "address" }], [reg!.address as Hex]).slice(2);
      const hash = await wallet.sendTransaction({ data });
      const r = await waitForReceipt(hash, 300_000);
      if (!r.ok || !r.contractAddress) throw new Error("The deployment reverted.");
      const out = { address: r.contractAddress, tx: hash, block: r.blockNumber };
      if (which === "registry") setReg(out);
      else setVault(out);
    } catch (e) {
      setErr(explain(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card pad grid max-w-[820px] gap-4" data-testid="deploy-panel">
      <table className="tbl">
        <thead>
          <tr><th>Contract</th><th style={{ width: 120 }}>Creation</th><th>sha256 of creation code</th></tr>
        </thead>
        <tbody>
          {(["QyberRegistry", "QyberGuardedVault"] as const).map((n) => (
            <tr key={n}>
              <td>{n}</td>
              <td>{((A[n].creation.length - 2) / 2).toLocaleString("en-US")} bytes</td>
              <td className="mono text-[12px] break" data-testid={`sha-${n}`}>{A[n].sha256}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small">Network: {CHAIN.name} ({CHAIN.id}). QyberGuardedVault takes the QyberRegistry address as its only constructor argument. Neither contract has an owner afterwards.</p>
      {!wallet.address ? (
        <button type="button" className="btn w-fit" onClick={open}>Connect the owner wallet</button>
      ) : !wallet.onChain ? (
        <button type="button" className="btn ghost w-fit" onClick={wallet.switchNetwork}>Switch to {CHAIN.name}</button>
      ) : (
        <div className="flex flex-wrap gap-3">
          <button type="button" className="btn" disabled={busy || Boolean(reg)} onClick={() => deploy("registry")} data-testid="deploy-registry">1. Deploy QyberRegistry</button>
          <button type="button" className="btn" disabled={busy || !reg || Boolean(vault)} onClick={() => deploy("vault")} data-testid="deploy-vault">2. Deploy QyberGuardedVault</button>
        </div>
      )}
      {err ? <p className="note bad">{err}</p> : null}
      {reg ? (
        <pre className="term whitespace-pre-wrap" data-testid="deploy-out">
          {JSON.stringify({ chainId: CHAIN.id, registry: reg.address, vault: vault?.address ?? "", registryBlock: reg.block, vaultBlock: vault?.block ?? 0, registryTx: reg.tx, vaultTx: vault?.tx ?? "" }, null, 2)}
        </pre>
      ) : null}
      <p className="small">Then put this into src/config/deployment.json, run npm run verify-deployment, and verify both sources with the kit in referensi/explorer.</p>
    </section>
  );
}
