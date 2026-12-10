import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import { PageHead } from "@/components/site/PageHead";
import { KeyManager } from "@/components/qyber/KeyManager";

export const metadata: Metadata = pageMeta({
  path: "/keys",
  title: "LMS keys in your browser | useQyber",
  description: "Make, back up, register and sign with an LMS key (RFC 8554, H10/W4) in your browser. Encrypted with your passphrase, checked against the on-chain index map before every signature.",
});

export default function KeysPage() {
  return (
    <>
      <PageHead
        kicker="Keys"
        title="Your LMS key stays in this browser."
        grey="Encrypted, and checked against the chain before every signature."
        lead={
          <>
            Keys are encrypted with AES-256-GCM under a key derived from your passphrase (PBKDF2-SHA256, 600,000 rounds) and kept in IndexedDB.
            One signature at a time per tree across tabs (Web Locks). Before each signature the page reads the tree&rsquo;s index map from the
            chain and stores the next index before the signature appears. The CLI uses the same file format.
          </>
        }
      />
      <section className="band frame py-12">
        <p className="note mb-8">
          LMS is stateful: an index must never sign twice. If you restore an old backup and sign without the chain check, you can reuse an index. Do not sign with two copies of a key while offline. These are software keys made in a
          browser, not a hardware module; NIST SP 800-208 recommends hardware modules for production keys.
        </p>
        <KeyManager />
      </section>
    </>
  );
}
