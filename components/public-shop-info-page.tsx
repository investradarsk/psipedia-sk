import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicShopFooter } from "@/components/public-shop-footer";
import { SHOP_INFO_PRELAUNCH_NOTE, findShopInfoPage } from "@/lib/shop-public-info";
import { isPublicShopGateOpen } from "@/lib/shop-public-server";
import styles from "../app/obchod/obchod.module.css";

/**
 * Shared renderer for the gated shop information pages
 * (doprava a platba, vrátenie tovaru, časté otázky, kontakt).
 * Each route folder only picks its slug; content lives in
 * lib/shop-public-info.ts.
 */
export function shopInfoMetadata(slug: string): Metadata {
  const page = findShopInfoPage(slug);
  const title = page ? `${page.title} | Obchod Psipedia.sk` : "Obchod Psipedia.sk";
  const canonical = page ? `/obchod/${page.slug}` : "/obchod";
  return {
    title,
    description: page?.description,
    // Sale is not launched yet; keep the shop out of search indexes.
    robots: { index: false, follow: false },
    alternates: { canonical },
    openGraph: { title, description: page?.description, url: canonical, type: "website" },
  };
}

export function PublicShopInfoPage({ slug }: { slug: string }) {
  const page = findShopInfoPage(slug);
  if (!page || !isPublicShopGateOpen()) notFound();
  return (
    <main className={styles.page}>
      <p>
        <Link className={styles.backLink} href="/obchod">
          ← Späť do obchodu
        </Link>
      </p>
      <h1 className={styles.pageTitle}>{page.title}</h1>
      <p className={styles.infoNote}>{SHOP_INFO_PRELAUNCH_NOTE}</p>
      {page.sections.map((section) => (
        <section className={styles.infoCard} key={section.heading}>
          <h2>{section.heading}</h2>
          {section.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </section>
      ))}
      {slug === "kontakt" && (
        <p>
          <Link className={styles.backLink} href="/kontakt">
            Kontaktná stránka Psipedia.sk
          </Link>
        </p>
      )}
      <PublicShopFooter />
    </main>
  );
}
