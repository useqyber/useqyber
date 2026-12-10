import Link from "next/link";
import { BRAND, CHAIN, SOURCE, hasGithub } from "@/config/brand";
import { Wordmark } from "@/components/site/Mark";
import { CaBox } from "@/components/site/CaCopy";

/* Four-column footer with mono column titles (recon). Only real links: X and GitHub appear once they exist. */
export function SiteFooter() {
  const cols = [
    { h: "Use", links: [["/verify", "Verify a signature"], ["/trees", "Trees"], ["/vault", "Vault"], ["/keys", "Keys"]] },
    { h: "Learn", links: [["/docs", "Docs and CLI"], ["/evidence", "Evidence"], ["/roadmap", "Roadmap"], ["/token", BRAND.symbol]] },
    {
      h: "Check",
      links: [
        ["/api/proof", "Proof (JSON)"],
        ["/api/health", "Health (JSON)"],
        ["/llms.txt", "llms.txt"],
        [CHAIN.explorer, "Explorer"],
      ],
    },
  ];
  return (
    <footer className="ftr">
      <div className="frame grid grid-cols-1 gap-10 py-14 md:grid-cols-[minmax(0,1.3fr)_repeat(3,minmax(0,1fr))]">
        <div className="min-w-0">
          <Wordmark />
          <p className="small mt-4 max-w-[340px]">{BRAND.slogan}</p>
          <CaBox testid="footer-ca" className="mt-5 max-w-[340px]" />
        </div>
        {cols.map((c) => (
          <div key={c.h}>
            <h4>{c.h}</h4>
            {c.links.map(([href, label]) =>
              href.startsWith("http") || href.startsWith("/api") || href.endsWith(".txt") ? (
                <a key={href} href={href} target={href.startsWith("http") ? "_blank" : undefined} rel="noreferrer">
                  {label}
                </a>
              ) : (
                <Link key={href} href={href}>
                  {label}
                </Link>
              ),
            )}
            {c.h === "Check" && BRAND.hasX ? (
              <a href={BRAND.x} target="_blank" rel="noreferrer">
                X {BRAND.xHandle}
              </a>
            ) : null}
            {c.h === "Check" && hasGithub ? (
              <a href={BRAND.github} target="_blank" rel="noreferrer">
                GitHub
              </a>
            ) : null}
          </div>
        ))}
      </div>
      <div className="frame flex flex-wrap justify-between gap-3 border-t border-line py-6 text-[12.5px] text-dim">
        <span>
          {BRAND.name} on {CHAIN.name} (chain {CHAIN.id}). {SOURCE.line} Not affiliated with Robinhood.
        </span>
        <span>
          Signatures: LMS, RFC 8554 / NIST SP 800-208.
          {hasGithub ? (
            <>
              {" "}Security reports:{" "}
              <a className="link" href={`${BRAND.github}/security`} target="_blank" rel="noreferrer">
                privately on GitHub (Security tab)
              </a>
            </>
          ) : null}
        </span>
      </div>
    </footer>
  );
}
