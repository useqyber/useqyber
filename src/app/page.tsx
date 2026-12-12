import Link from "next/link";
import type { Metadata } from "next";
import { BRAND, CHAIN, SOURCE } from "@/config/brand";
import { deployed } from "@/config/contracts";
import { STOLEN_WALLET_NOTE, VAULT_OWNER_WARNING } from "@/config/vault-notes";
import { HOME_DESCRIPTION, HOME_TITLE, appLd, pageMeta } from "@/lib/seo";
import { JsonLd } from "@/components/site/JsonLd";
import { PixelArrow } from "@/components/site/Icons";
import { HeroField, IndexMap } from "@/components/qyber/IndexMap";
import { LiveStrip } from "@/components/qyber/LiveStrip";
import { ProofCheck } from "@/components/qyber/ProofCheck";
import { ProofLabel } from "@/components/qyber/ProofLabel";
import { StickyTabs } from "@/components/qyber/StickyTabs";
import { Terminal } from "@/components/qyber/Terminal";

export const metadata: Metadata = pageMeta({ path: "/", title: HOME_TITLE, description: HOME_DESCRIPTION });

const TABS = [
  { id: "verify", label: "01 Verify" },
  { id: "record", label: "02 Record" },
  { id: "refuse", label: "03 Refuse" },
  { id: "guard", label: "04 Guard" },
];

/* An illustrative map for the "Record" card: labelled as a picture, not as chain data. */
const PICTURE = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);

export default function Home() {
  return (
    <>
      <JsonLd data={appLd} />
      <section className="relative overflow-hidden">
        <HeroField />
        <div className="frame relative pb-16 pt-20 md:pb-24 md:pt-28">
          <p className="kicker" data-reveal>
            RFC 8554 · NIST SP 800-208 · {CHAIN.name}
          </p>
          <h1 className="h0 mt-5 max-w-[900px]" data-reveal>
            {BRAND.slogan}
          </h1>
          <p className="lead mt-6 max-w-[640px]" data-reveal>
            {BRAND.tagline} Leighton-Micali signatures rest only on the hash function (SHA-256), which is why NIST SP 800-208 and CNSA 2.0
            list them for software and firmware signing.
          </p>
          <div className="mt-9 flex flex-wrap gap-3" data-reveal>
            <a href="#proof" className="btn">
              <ProofLabel part="button" /> <PixelArrow />
            </a>
            <Link href="/docs" className="btn ghost">
              Read how it works <PixelArrow />
            </Link>
          </div>
        </div>
      </section>

      <section className="band" aria-label="Live numbers">
        <LiveStrip />
      </section>

      <section id="proof" className="band frame scroll-mt-20 py-16 md:py-20">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
          <div data-reveal>
            <p className="kicker">One click, no wallet</p>
            <h2 className="h2 mt-4">
              <ProofLabel part="button" />. <span className="grey"><ProofLabel part="heading-tail" /></span>
            </h2>
            <p className="lead mt-5">
              The button loads the newest signature the registry recorded, verifies it in this browser with our RFC 8554 code, and asks the
              contract the same question through a read-only call. &ldquo;Replay it&rdquo; asks the contract what a second submission of the same
              bytes would get.
            </p>
            <p className="small mt-4">
              Before the first signature is recorded, the check runs the RFC 8554 Appendix F test vectors instead, and says so.
            </p>
          </div>
          <ProofCheck />
        </div>
      </section>

      <section className="band py-20 text-center md:py-28">
        <h2 className="h1 frame mx-auto max-w-[980px]" data-reveal>
          One-time keys only stay one-time <span className="grey">if someone keeps count.</span>
        </h2>
        <p className="lead frame mx-auto mt-6 max-w-[720px]" data-reveal>
          An LMS key is a tree of 1,024 one-time keys. Signing twice with the same index can let an attacker forge signatures. The signer
          has to track which indices are spent; {BRAND.name} also records them on chain, so a contract that consumes a signature cannot be
          handed the same index a second time.
        </p>
      </section>

      <section className="band frame py-16 md:py-20">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-[220px_minmax(0,1fr)]">
          <div className="hidden lg:block">
            <StickyTabs items={TABS} />
          </div>
          <div className="grid gap-8">
            <article id="verify" className="card scroll-mt-24 overflow-hidden" data-reveal>
              <div className="gridfield p-6 md:p-8">
                <Terminal
                  lines={[
                    { p: true, t: "useqyber verify --tree 1 --consumer 0xYourApp --payload-hash 0x… --sig sig.hex" },
                    { c: true, t: "browser / CLI: valid, index 41 (RFC 8554, LMS_SHA256_M32_H10 + LMOTS_SHA256_N32_W4)" },
                    { c: true, t: "QyberRegistry.check: Ok, index 41 is free" },
                  ]}
                />
                <p className="mono mt-3 text-center text-[11px] text-dim">Illustration, not chain data</p>
              </div>
              <div className="p-6 md:p-8">
                <p className="label">01 Verify</p>
                <h3 className="h3 mt-3">The EVM checks the signature itself</h3>
                <p className="small mt-3">
                  QyberRegistry recomputes the tree root from the signature with the SHA-256 precompile: 67 hash chains, then 10 levels up the
                  tree. Gas on this site is shown only from real transactions, on the Evidence page.
                </p>
                <Link href="/verify" className="more mt-4">
                  Verify a signature <PixelArrow />
                </Link>
              </div>
            </article>

            <article id="record" className="card scroll-mt-24 overflow-hidden" data-reveal>
              <div className="gridfield p-6 md:p-8">
                <div className="mx-auto max-w-[420px]">
                  <IndexMap used={PICTURE} next={12} />
                </div>
                <p className="mono mt-3 text-center text-[11px] text-dim">Picture of a tree with 12 indices used (not chain data)</p>
              </div>
              <div className="p-6 md:p-8">
                <p className="label">02 Record</p>
                <h3 className="h3 mt-3">Every accepted index lands in a bitmap</h3>
                <p className="small mt-3">
                  Each tree has a 1,024-bit map on chain plus, per used index, the message hash, the L2 block and the time. Anyone can open a
                  tree and see which indices are spent and by which consumer.
                </p>
                <Link href="/trees" className="more mt-4">
                  Browse trees <PixelArrow />
                </Link>
              </div>
            </article>

            <article id="refuse" className="card scroll-mt-24 overflow-hidden" data-reveal>
              <div className="gridfield p-6 md:p-8">
                <svg viewBox="0 0 520 120" className="w-full" aria-hidden="true">
                  <rect x="4" y="30" width="130" height="60" fill="none" stroke="var(--line-2)" />
                  <text x="69" y="65" textAnchor="middle" fill="var(--muted)" fontSize="13" fontFamily="var(--font-mono)">signature q=41</text>
                  <rect x="196" y="30" width="130" height="60" fill="none" stroke="var(--acc)" />
                  <text x="261" y="65" textAnchor="middle" fill="var(--acc)" fontSize="13" fontFamily="var(--font-mono)">QyberRegistry</text>
                  <rect x="386" y="30" width="130" height="60" fill="none" stroke="var(--bad)" />
                  <text x="451" y="58" textAnchor="middle" fill="var(--bad)" fontSize="13" fontFamily="var(--font-mono)">ReuseAttempt</text>
                  <text x="451" y="76" textAnchor="middle" fill="var(--dim)" fontSize="11" fontFamily="var(--font-mono)">event kept</text>
                  <path d="M134 60H196M326 60H386" stroke="var(--muted)" className="march" />
                </svg>
              </div>
              <div className="p-6 md:p-8">
                <p className="label">03 Refuse</p>
                <h3 className="h3 mt-3">A second use is refused, and a different message is kept as evidence</h3>
                <p className="small mt-3">
                  The same bytes again are a Replay and change nothing. A valid signature on a used index over a different message can only come
                  from the key holder, so the registry refuses it without reverting and keeps a public ReuseAttempt event with the first use&rsquo;s
                  block.
                </p>
                <Link href="/evidence" className="more mt-4">
                  See the evidence <PixelArrow />
                </Link>
              </div>
            </article>

            <article id="guard" className="card scroll-mt-24 overflow-hidden" data-reveal>
              <div className="gridfield p-6 md:p-8">
                <Terminal
                  lines={[
                    { c: true, t: "release(vault 1, to, 0.05 ETH, sig)" },
                    { c: true, t: "  owner wallet ........ ok (msg.sender)" },
                    { c: true, t: "  LMS signature ....... ok, index 7 recorded" },
                    { c: true, t: "  funds ............... sent" },
                  ]}
                />
                <p className="mono mt-3 text-center text-[11px] text-dim">Illustration, not chain data</p>
              </div>
              <div className="p-6 md:p-8">
                <p className="label">04 Guard</p>
                <h3 className="h3 mt-3">QyberGuardedVault, the first consumer contract</h3>
                <p className="small mt-3">
                  ETH leaves the vault only with the owner&rsquo;s wallet and an LMS signature together. A wallet key alone can only start a 30-day
                  public exit that your LMS key can cancel. The last free index of a tree is kept back for a rotation to a fresh tree.
                </p>
                <Link href="/vault" className="more mt-4">
                  Open a vault <PixelArrow />
                </Link>
              </div>
            </article>
          </div>
        </div>
      </section>

      <section className="band" aria-labelledby="honest">
        <div className="frame py-14">
          <p className="kicker">Read this before you use it</p>
          <h2 id="honest" className="h2 mt-4 max-w-[860px]">
            What LMS asks of you <span className="grey">and what this site does not claim.</span>
          </h2>
        </div>
        <div className="boxes c3" data-stagger>
          {[
            ["Stateful", "Each index may sign once. Your key file stores the next index, and both the site and the CLI read the on-chain map before every signature and move the index forward before the signature is shown. Restoring an old backup cannot move it back."],
            ["Software keys", "Keys are made in your browser or the CLI, not in a hardware module. NIST SP 800-208 recommends hardware modules for production keys; hardware-module import is planned, not built."],
            ["Wallet plus LMS", `The vault needs your wallet and your LMS key for every payout. A wallet key alone can only start a 30-day public exit that your LMS key can cancel. Lose the LMS key and the exit is your way out. ${VAULT_OWNER_WARNING} ${STOLEN_WALLET_NOTE}`],
          ].map(([h, t]) => (
            <div key={h} className="p-6 md:p-8">
              <h3 className="h3">{h}</h3>
              <p className="small mt-3">{t}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="band frame py-16" aria-labelledby="where">
        <p className="kicker">Where each check happens</p>
        <h2 id="where" className="h2 mt-4">Four places, one algorithm.</h2>
        <div className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4" data-stagger>
          {[
            ["EVM", `QyberRegistry (Solidity) verifies and records${deployed() ? "" : " once deployed"}. No owner, no admin, no fee, no upgrade.`],
            ["Browser", "lms.ts verifies, makes keys in a Web Worker and keeps them encrypted (AES-GCM, passphrase) in IndexedDB."],
            ["CLI", "The useqyber command signs with the same key file format and refuses to sign when the chain is ahead of it."],
            ["Server", `Reads only: event scans and contract reads through the official RPC${deployed() ? "" : " once deployed"}. It never sees a key.`],
          ].map(([h, t]) => (
            <div key={h} className="card pad">
              <p className="label">{h}</p>
              <p className="small mt-3">{t}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="cta">
        <div className="frame grid grid-cols-1 items-center gap-8 py-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div>
            <h2 className="h2">Sign from the terminal.</h2>
            <p className="mt-3 text-[16px] leading-[25px]">
              The CLI (<code>npm run cli</code>) is part of {SOURCE.where}. It checks the RFC 8554 test vectors before anything else.
            </p>
            <Link href="/docs#cli" className="btn ghost mt-6" style={{ borderColor: "var(--acc-ink)", color: "var(--acc-ink)" }}>
              CLI docs <PixelArrow />
            </Link>
          </div>
          <pre className="term" style={{ color: "#cfd6c8" }}>
            <span className="p">$ </span>npm run cli -- selftest{"\n"}
            <span className="p">$ </span>npm run cli -- keygen --out my-tree.json{"\n"}
            <span className="p">$ </span>npm run cli -- status --key my-tree.json <span className="cursor" aria-hidden="true" />
          </pre>
        </div>
      </section>
    </>
  );
}
