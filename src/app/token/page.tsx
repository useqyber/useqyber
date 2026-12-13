import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import { PageHead } from "@/components/site/PageHead";
import { CaBox } from "@/components/site/CaCopy";
import { Mark } from "@/components/site/Mark";
import { BRAND, LAUNCHPAD, TOKEN, buyUrl, chartUrl } from "@/config/brand";

export const metadata: Metadata = pageMeta({ path: "/token", title: `${BRAND.symbol}, the useQyber token | useQyber`, description: `${BRAND.symbol} is the useQyber token on Robinhood Chain. Address: ${TOKEN.isLive ? BRAND.ca : "TBA"}. useQyber does not need it to verify signatures.` });

export default function TokenPage() {
  const chart = chartUrl(BRAND.ca);
  const buy = buyUrl();
  return (
    <>
      <PageHead kicker="Token" title={`${BRAND.symbol}, the ${BRAND.name} token.`} grey="Not needed to use the product.">
        <p className="mt-6 inline-flex items-center gap-3 border border-line px-3 py-2 font-mono text-[13px]" data-testid="token-mark">
          <Mark size={28} />
          <span>{BRAND.symbol}</span>
          <span className="text-dim">{BRAND.chainName}</span>
        </p>
      </PageHead>
      <section className="band frame grid grid-cols-1 gap-10 py-12 lg:grid-cols-2">
        <div>
          <p className="label">Contract address</p>
          <CaBox testid="token-ca" className="mt-3" />
          <p className="small mt-4">
            {TOKEN.isLive ? "This is the only address the team publishes. Check it here before you trade." : "The address is TBA. Until it appears on this page, any token using this name is not ours."} The team does not send direct messages first.
          </p>
          {buy || chart ? (
            <p className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
              {buy ? <a className="link" href={buy} target="_blank" rel="noreferrer" data-testid="token-buy">Open on {LAUNCHPAD.name}</a> : null}
              {chart ? <a className="link" href={chart} target="_blank" rel="noreferrer" data-testid="token-chart">Chart on DEXTools</a> : null}
            </p>
          ) : null}
        </div>
        <div className="prose">
          <h2 className="h3">What runs without it</h2>
          <p>Registering a tree, verifying and recording signatures, and the vault cost only gas in ETH. Nothing in QyberRegistry or QyberGuardedVault reads {BRAND.symbol}.</p>
          <h2 className="h3">Token features <span className="pill warn ml-2 align-middle">Concept</span></h2>
          <ul>
            <li>Concept: holders signal which stage of the roadmap is built next (HSS or hardware-module import).</li>
            <li>Concept: a public list of consumer contracts that integrate the registry, curated by holders.</li>
          </ul>
          <p>Concepts are ideas, not built features and not promises. No yield, no price claims.</p>
        </div>
      </section>
    </>
  );
}
