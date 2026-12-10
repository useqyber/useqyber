import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import { PageHead } from "@/components/site/PageHead";
import { VaultList } from "@/components/qyber/Lists";
import { CreateVault } from "@/components/qyber/VaultView";
import { STOLEN_WALLET_NOTE, VAULT_OWNER_WARNING } from "@/config/vault-notes";

export const metadata: Metadata = pageMeta({
  path: "/vault",
  title: "QyberGuardedVault | useQyber",
  description: "An ETH vault on Robinhood Chain that pays out only with the owner's wallet and an LMS signature together. A wallet key alone can only start a 30-day public exit.",
});

export default function VaultPage() {
  return (
    <>
      <PageHead
        kicker="QyberGuardedVault"
        title="The first consumer contract."
        grey="Wallet and LMS signature, together."
        lead="Anyone can deposit ETH. A payout needs the owner's wallet and a fresh LMS signature over the vault, the recipient, the amount and the vault's nonce. A wallet key alone can only start a 30-day public exit that your LMS key can cancel. No admin, no fee, no pause."
      />
      <section className="band frame py-8" aria-label="Before you deposit">
        <div className="card pad" style={{ borderColor: "var(--warn)" }} data-testid="vault-owner-warning">
          <p className="label" style={{ color: "var(--warn)" }}>Before you deposit</p>
          <p className="small mt-3">{VAULT_OWNER_WARNING}</p>
          <p className="small mt-2">{STOLEN_WALLET_NOTE}</p>
        </div>
      </section>
      <section className="band frame grid grid-cols-1 gap-10 py-12 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <CreateVault />
        <VaultList />
      </section>
    </>
  );
}
