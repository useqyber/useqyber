import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import { PageHead } from "@/components/site/PageHead";
import { deployed } from "@/config/contracts";

export const metadata: Metadata = pageMeta({ path: "/roadmap", title: "Roadmap | useQyber", description: "What useQyber runs today and what is planned: HSS, hardware-module import, XMSS." });

const STAGES = [
  {
    n: "Stage 1",
    status: "built",
    title: "LMS H10/W4 verified and recorded on chain",
    items: [
      "QyberRegistry: verification in the EVM, per-tree index bitmap, Replay and ReuseAttempt refusals, proof-of-possession registration.",
      "QyberGuardedVault: wallet plus LMS for every payout, 30-day public exit, tree rotation.",
      "Browser key manager and the useqyber CLI with the same encrypted key file and the chain check before every signature.",
      deployed()
        ? "Deployed on Robinhood Chain: both contracts are live, their source is published on the explorer, and the addresses are on the Evidence page."
        : "Deployment on Robinhood Chain: not deployed yet (the site says so until it is).",
    ],
  },
  {
    n: "Stage 2",
    status: "planned",
    title: "HSS and hardware-module import",
    items: ["HSS (hierarchical LMS, RFC 8554 section 6) so one key can sign far more than 1,024 times.", "Import of public keys whose private part lives in a hardware module that supports LMS, so production keys need not touch a browser."],
  },
  {
    n: "Stage 3",
    status: "planned",
    title: "XMSS",
    items: ["XMSS (RFC 8391, also in NIST SP 800-208) as a second stateful scheme in the same registry model."],
  },
];

export default function RoadmapPage() {
  return (
    <>
      <PageHead kicker="Roadmap" title="Built is built." grey="Planned is planned." lead="No dates are promised. A stage moves to built only when its code and tests are in the repository." />
      <section className="band">
        {STAGES.map((s) => (
          <div key={s.n} className="frame grid grid-cols-1 gap-6 border-b border-line py-10 md:grid-cols-[220px_minmax(0,1fr)]" data-reveal>
            <div>
              <p className="label">{s.n}</p>
              <span className={`pill mt-3 ${s.status === "built" ? "ok" : "warn"}`}>{s.status}</span>
            </div>
            <div className="prose">
              <h2 className="h3">{s.title}</h2>
              <ul>
                {s.items.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
            </div>
          </div>
        ))}
      </section>
    </>
  );
}
