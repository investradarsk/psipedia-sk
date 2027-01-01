import type { Metadata } from "next";
import Link from "next/link";
import { UniversalPageHero } from "@/components/public-visual-system/universal-page-hero";
import { buildPageMetadata } from "@/lib/seo";
import styles from "./event-submission.module.css";

export const metadata: Metadata = buildPageMetadata({
  title: "Pridať podujatie do kalendára",
  description: "Organizuješ výstavu, preteky, tréning alebo seminár? Priprav návrh podujatia v Partner účte a odošli ho na redakčnú kontrolu.",
  path: "/podujatia/pridat-podujatie",
});

export default function AddEventPage() {
  return (
    <main id="obsah">
      <UniversalPageHero
        variant="compact"
        showSearch={false}
        eyebrow="Pre organizátorov"
        title="Pridať podujatie"
        intro="Pomôž majiteľom psov objaviť tvoju výstavu, preteky, seminár, tréning alebo stretnutie."
        breadcrumbs={
          <nav className="article-breadcrumbs" aria-label="Navigácia">
            <Link href="/">Domov</Link><span aria-hidden="true">/</span>
            <Link href="/podujatia">Podujatia</Link><span aria-hidden="true">/</span>
            <span>Pridať podujatie</span>
          </nav>
        }
      />
      <section className={`shell ${styles.content}`} aria-labelledby="event-submission-title">
        <div className={styles.intro}>
          <div>
            <span className="eyebrow">Prvý krok</span>
            <h2 id="event-submission-title">Vytvor návrh podujatia</h2>
            <p>
              Použi Partner účet. Ak ho ešte nemáš, môžeš si ho vytvoriť pri prihlásení.
              Návrh zostane neverejný, kým ho neodošleš na kontrolu a redakcia ho neschváli.
            </p>
          </div>
          <div className={styles.actions}>
            <Link className="button button--primary" href="/partner/koncepty/novy/podujatie" prefetch={false}>
              Začať návrh podujatia
            </Link>
            <Link className="text-link" href="/podujatia">Späť na kalendár</Link>
          </div>
        </div>
        <div className={styles.steps}>
          <article>
            <span aria-hidden="true">01</span>
            <h3>Priprav si informácie</h3>
            <p>Názov, druh podujatia, termín, miesto, organizátora a odkaz na oficiálne propozície alebo pozvánku.</p>
          </article>
          <article>
            <span aria-hidden="true">02</span>
            <h3>Vyplň návrh</h3>
            <p>V Partner účte môžeš koncept uložiť, neskôr doplniť alebo odoslať na kontrolu.</p>
          </article>
          <article>
            <span aria-hidden="true">03</span>
            <h3>Počkaj na kontrolu</h3>
            <p>Po schválení sa podujatie môže zobraziť v kalendári. Stav návrhu uvidíš vo svojom účte.</p>
          </article>
        </div>
        <p>Ak už podujatie v kalendári je, nevytváraj ďalší záznam. <Link href="/partner/prevziat" prefetch={false}>Požiadaj o správu existujúceho záznamu.</Link></p>
      </section>
    </main>
  );
}
