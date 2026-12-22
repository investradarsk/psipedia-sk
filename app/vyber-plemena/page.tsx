import type { Metadata } from "next";
import Link from "next/link";
import { BreedFinder } from "@/components/breed-finder";
import { UniversalPageHero } from "@/components/public-visual-system/universal-page-hero";
import { Breadcrumbs } from "@/components/page-system";
import { listPublishedBreedFinderItems } from "@/lib/breed-store";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Ktoré plemeno psa sa ku mne hodí? Poradca plemien",
  description: "Odpovedz na deväť otázok o bývaní, dennom režime, skúsenostiach a rodine a objav plemená z atlasu Psipedia podľa známych údajov.",
  path: "/vyber-plemena",
});

export const dynamic = "force-dynamic";

export default async function BreedFinderPage() {
  const breeds = await listPublishedBreedFinderItems();
  return (
    <main id="obsah">
      <UniversalPageHero
        variant="task"
        showSearch={false}
        eyebrow="Poradca plemien"
        title="Ktoré plemeno sa ku mne hodí?"
        intro="Deväť otázok o tvojom bežnom živote, ktoré ti pomôžu zúžiť výber z atlasu plemien."
        breadcrumbs={<Breadcrumbs><Link href="/">Domov</Link><span>/</span><Link href="/plemena">Plemená</Link><span>/</span><span>Výber plemena</span></Breadcrumbs>}
      />
      <section className="page-body shell">
        <BreedFinder breeds={breeds} />
      </section>
      <noscript><p className="shell">Dotazník vyžaduje JavaScript. Bez neho môžeš použiť <Link href="/plemena">atlas plemien</Link>.</p></noscript>
    </main>
  );
}
