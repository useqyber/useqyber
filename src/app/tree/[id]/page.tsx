import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { pageMeta } from "@/lib/seo";
import { PageHead } from "@/components/site/PageHead";
import { TreeView } from "@/components/qyber/TreeView";

type P = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { id } = await params;
  return pageMeta({ path: `/tree/${id}`, title: `Tree ${id} | useQyber`, description: `The 1,024-index map of LMS tree ${id} in QyberRegistry, with every recorded use and every refused reuse.` });
}

export default async function TreePage({ params }: P) {
  const { id } = await params;
  if (!/^[1-9]\d{0,8}$/.test(id)) notFound();
  return (
    <>
      <PageHead kicker={`Tree ${id}`} title="1,024 one-time indices." grey="Each one may sign once." />
      <section className="band frame py-12">
        <TreeView id={Number(id)} />
      </section>
    </>
  );
}
