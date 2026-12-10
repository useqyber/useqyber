import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import { PageHead } from "@/components/site/PageHead";
import { TreeList } from "@/components/qyber/Lists";

export const metadata: Metadata = pageMeta({ path: "/trees", title: "Registered LMS trees | useQyber", description: "Every LMS tree registered in QyberRegistry on Robinhood Chain, read from the contract's events." });

export default function TreesPage() {
  return (
    <>
      <PageHead kicker="Trees" title="Every registered tree." grey="Read from the registry's own events." lead="Each tree is one LMS public key with 1,024 one-time indices. Open one to see its index map, its recorded uses and any refused reuse." />
      <section className="band frame py-12">
        <TreeList />
      </section>
    </>
  );
}
