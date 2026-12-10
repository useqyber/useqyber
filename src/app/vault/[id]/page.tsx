import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { pageMeta } from "@/lib/seo";
import { PageHead } from "@/components/site/PageHead";
import { VaultView } from "@/components/qyber/VaultView";

type P = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { id } = await params;
  return pageMeta({ path: `/vault/${id}`, title: `Vault ${id} | useQyber`, description: `Balance, events and the 30-day exit countdown of QyberGuardedVault vault ${id}.` });
}

export default async function VaultIdPage({ params }: P) {
  const { id } = await params;
  if (!/^[1-9]\d{0,8}$/.test(id)) notFound();
  return (
    <>
      <PageHead kicker={`Vault ${id}`} title="Guarded by two keys." grey="Your wallet and your LMS tree." />
      <section className="band frame py-12">
        <VaultView id={Number(id)} />
      </section>
    </>
  );
}
