import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs, PageContainer } from "@/components/page-system";
import { UniversalPageHero } from "@/components/public-visual-system/universal-page-hero";
import { PublicActionLink, PublicFoundation } from "@/components/public-visual-system";
import { DogShowDiary } from "@/components/dog-show-diary";
import { buildPageMetadata } from "@/lib/seo";
import { SHOW_DIARY_HREF } from "@/lib/dog-show-diary";
import styles from "@/components/dog-show-diary.module.css";

export const metadata: Metadata = buildPageMetadata({
  title: "Výstavný denník a cesta za šampiónom",
  description: "Zapisuj výsledky výstav svojho psa a sleduj čakateľstvá CAJC, CAC a podmienky slovenského šampionátu. Súkromný denník bez registrácie.",
  path: SHOW_DIARY_HREF,
});

export default function DogShowDiaryPage() {
  return <PublicFoundation><main id="obsah" className={styles.page}>
    <UniversalPageHero variant="task" showSearch={false} eyebrow="Praktický nástroj · Výstavy psov"
      title="Výstavný denník a cesta za šampiónom"
      intro="Každý posudok má svoj príbeh. Eviduj výsledky jednotlivých psov, čakateľstvá a rozhodcov a maj prehľad o podmienkach slovenských šampionátov."
      breadcrumbs={<Breadcrumbs><Link href="/">Domov</Link><span>/</span><Link href="/podujatia">Podujatia</Link><span>/</span><span>Výstavný denník</span></Breadcrumbs>} />
    <PageContainer className={styles.container}>
      <div className={styles.actions}><PublicActionLink href="/podujatia/vystavy" variant="secondary">Nájsť ďalšiu výstavu</PublicActionLink><PublicActionLink href="/podujatia" variant="tertiary">Kalendár podujatí</PublicActionLink></div>
      <DogShowDiary/>
    </PageContainer>
  </main></PublicFoundation>;
}
