import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import { PageHead } from "@/components/site/PageHead";
import { RecentEvents } from "@/components/qyber/Lists";
import { GasTable } from "@/components/qyber/GasTable";
import { CHAIN, SOURCE, explorerAddress, explorerTx } from "@/config/brand";
import { CONTRACTS, deployed } from "@/config/contracts";
import { CHECKED, DEPLOY_RECEIPTS } from "@/config/evidence";

export const metadata: Metadata = pageMeta({ path: "/evidence", title: "Evidence | useQyber", description: "Contract addresses, real transactions and their gas, and the test results behind useQyber's LMS verifier." });

export default function EvidencePage() {
  const live = deployed();
  return (
    <>
      <PageHead kicker="Evidence" title="What you can check yourself." grey="Chain first, tests second." />
      <section className="band frame py-12">
        <h2 className="h2">Contracts</h2>
        <table className="tbl mt-6">
          <thead><tr><th className="w-[27%] md:w-[200px]">Contract</th><th>Address</th><th className="w-[23%] md:w-[180px]">Deployed in</th><th className="w-[20%] md:w-[130px]">Deploy gas</th></tr></thead>
          <tbody>
            {[
              ["QyberRegistry", CONTRACTS.registry, CONTRACTS.registryTx, CONTRACTS.registryBlock],
              ["QyberGuardedVault", CONTRACTS.vault, CONTRACTS.vaultTx, CONTRACTS.vaultBlock],
            ].map(([n, a, tx, b]) => (
              <tr key={String(n)}>
                <td>{n}</td>
                <td className="mono text-[12.5px]">{live ? <a className="link" href={explorerAddress(String(a))} target="_blank" rel="noreferrer">{String(a)}</a> : "not deployed yet"}</td>
                <td>{live && tx ? <a className="link" href={explorerTx(String(tx))} target="_blank" rel="noreferrer">block {Number(b).toLocaleString("en-US")}</a> : "—"}</td>
                <td>{live && DEPLOY_RECEIPTS[String(n)] ? DEPLOY_RECEIPTS[String(n)].gasUsed.toLocaleString("en-US") : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="small mt-4">
          Network {CHAIN.name}, chain id {CHAIN.id}. No owner, no admin, no fee, no upgrade in either contract. <code className="ic">npm run verify-deployment</code> compares the code at these addresses with this source tree.{live ? " Deploy gas is read from the two deployment receipts; the account that paid it has no rights in either contract." : ""}
        </p>
      </section>
      <section className="band frame py-12">
        <h2 className="h2">Newest events</h2>
        <div className="mt-6"><RecentEvents /></div>
        <p className="small mt-4">A ReuseAttempt on the team&rsquo;s own tree is a deliberate reuse by the team to show the refusal (CLI flag <code className="ic">--deliberate-reuse</code>), not an incident. The tree is not used for a vault that holds value.</p>
      </section>
      <section className="band frame py-12">
        <h2 className="h2">Gas from real transactions</h2>
        <div className="mt-6"><GasTable /></div>
      </section>
      <section className="band frame py-12">
        <h2 className="h2">Tests behind the code</h2>
        <p className="small mt-2">Run on {CHECKED.date} for this snapshot. {SOURCE.published ? "Commands are in the README of the public source repository." : "Commands are in the project README; the public repository will be linked when it is published."}</p>
        <div className="boxes c3 mt-6">
          <div className="p-6"><p className="label">Foundry</p><p className="h2 mt-2">{CHECKED.forge.passed}</p><p className="small">tests passed in {CHECKED.forge.files} files, plus {CHECKED.forge.fork} on a fork of {CHAIN.name}</p></div>
          <div className="p-6"><p className="label">TypeScript</p><p className="h2 mt-2">{CHECKED.npm.passed}</p><p className="small">unit tests passed (lms.ts, key files, state, CLI, relay, rate limits)</p></div>
          <div className="p-6"><p className="label">Browser end to end</p><p className="h2 mt-2">{CHECKED.e2e.passed}</p><p className="small">checks passed on a local chain with id {CHAIN.id} and an injected wallet</p></div>
        </div>
        <ul className="prose mt-6">
          <li>{CHECKED.kat}</li>
          <li>{CHECKED.cross}</li>
          <li>One changed byte in the message, I, q, C, a hash chain value, a type code or the path makes verification fail, in TypeScript and in the EVM.</li>
          <li>A second use of an index is refused on chain: the same message as Replay, a different one as a kept ReuseAttempt event.</li>
        </ul>
      </section>
    </>
  );
}
