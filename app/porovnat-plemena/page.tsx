import type { Metadata } from "next";
import Link from "next/link";
import { BreedComparison } from "@/components/breed-comparison";
import { UniversalPageHero } from "@/components/public-visual-system/universal-page-hero";
import { ArrowIcon } from "@/components/icons";
import { listPublishedBreedsForComparison } from "@/lib/breed-store";
import { buildPageMetadata } from "@/lib/seo";
import styles from "./comparison.module.css";

export const metadata: Metadata = buildPageMetadata({
  title: "Porovnanie plemien psov",
  description: "Porovnajte dve plemená psov podľa veľkosti, energie, cvičiteľnosti, rodinného života a každodenných potrieb.",
  path: "/porovnat-plemena",
});

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function CompareBreedsPage({ searchParams }: Props) {
  const [breeds, params] = await Promise.all([listPublishedBreedsForComparison(), searchParams]);
  const first = typeof params.prve === "string" ? params.prve : undefined;
  const second = typeof params.druhe === "string" ? params.druhe : undefined;
  return (
    <main id="obsah" className={styles.comparisonPage}>
      <UniversalPageHero
        variant="task"
        showSearch={false}
        eyebrow="Porovnávač plemien"
        title="Porovnaj dve plemená psov"
        intro="Porovnaj veľkosť, energiu, povahu a potreby plemien na jednom mieste."
      />
      <div className="shell">
        <Link href="/plemena" className="text-link text-link--large">
          Atlas plemien <ArrowIcon />
        </Link>
      </div>
      <section className="page-body shell">
        <BreedComparison breeds={breeds} key={JSON.stringify([first, second])} first={first} second={second} />
      </section>
    </main>
  );
}
