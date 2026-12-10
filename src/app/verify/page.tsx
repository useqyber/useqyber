import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import { PageHead } from "@/components/site/PageHead";
import { VerifyForm } from "@/components/qyber/VerifyForm";
import { ProofCheck } from "@/components/qyber/ProofCheck";

export const metadata: Metadata = pageMeta({
  path: "/verify",
  title: "Verify an LMS signature | useQyber",
  description: "Check an LMS signature (RFC 8554) in your browser and against QyberRegistry on Robinhood Chain with a read-only call. No wallet needed.",
});

export default function VerifyPage() {
  return (
    <>
      <PageHead kicker="Verify" title="Check a signature twice." grey="In this browser, then in the contract." lead="Both checks run the same RFC 8554 algorithm on separate code: lms.ts here, QyberRegistry in the EVM through eth_call. Nothing is recorded and no wallet is needed." />
      <section className="band frame grid grid-cols-1 gap-8 py-12 xl:grid-cols-2">
        <VerifyForm />
        <div>
          <p className="label mb-3">Or take the newest recorded signature</p>
          <ProofCheck />
        </div>
      </section>
    </>
  );
}
