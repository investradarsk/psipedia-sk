import { PublicPageAffiliateBanner } from "@/components/public-page-affiliate-banner";
import { getPublicProfileArticleLinks } from "@/lib/profile-articles";
import { ProfileArticlesBanner } from "@/components/profile-articles-banner";
import { PublicHeading } from "@/components/public-heading";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs, PageContainer } from "@/components/page-system";
import { PublicActionLink } from "@/components/public-visual-system";
import { ESHOP_RATING_FIELDS } from "@/lib/eshop-rating-domain";
import { getPublishedEshopBySlug } from "@/lib/eshop-ratings";
import { buildPageMetadata } from "@/lib/seo";
import styles from "./eshop-profile.module.css";

export const dynamic = "force-dynamic";

function format(value: number) {
  return new Intl.NumberFormat("sk-SK", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value);
}

function countLabel(count: number) {
  if (count === 1) return "1 overené hodnotenie";
  if (count >= 2 && count <= 4) return `${count} overené hodnotenia`;
  return `${count} overených hodnotení`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const shop = await getPublishedEshopBySlug(slug).catch(() => null);
  if (!shop) return {};
  return buildPageMetadata({
    title: `${shop.name} – hodnotenia e-shopu`,
    description: `Skúsenosti používateľov Psipedia.sk s e-shopom ${shop.name}. Hodnotenie doručenia, komunikácie, sortimentu, cien a celkovej skúsenosti.`,
    path: `/recenzie/eshopy/${encodeURIComponent(shop.slug)}`,
  });
}

function profileExcerpt(description: string) {
  const sentences = description.trim().split(/(?<=[.!?])\s+/u);
  const intro = sentences.slice(0, 2).join(" ");
  if (intro.length <= 250) return intro;
  const prefix = intro.slice(0, 247).trimEnd();
  return (
    prefix.slice(0, prefix.lastIndexOf(" ") > 150 ? prefix.lastIndexOf(" ") : prefix.length) + "…"
  );
}

export default async function EshopProfilePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const shop = await getPublishedEshopBySlug(slug).catch(() => null);
  if (!shop) notFound();
  const articleLinks = await getPublicProfileArticleLinks({ kind: "eshop" });
  return (
    <main id="obsah" className={styles.page}>
      <PageContainer>
        <Breadcrumbs>
          <Link href="/">Domov</Link>
          <span>/</span>
          <Link href="/recenzie?typ=eshopy">Recenzie a testy</Link>
          <span>/</span>
          <span>{shop.name}</span>
        </Breadcrumbs>
        <section className={styles.hero}>
          <div className={styles.heroIdentity}>
            <div className={styles.logo}>
              {shop.logoUrl ? (
                <img src={shop.logoUrl} alt={`Logo ${shop.name}`} />
              ) : (
                <span aria-hidden="true">🛒</span>
              )}
            </div>
            <div>
              <span className="eyebrow">E-shop · hodnotenia Psipedia</span>
              <PublicHeading role="page" as="h1">
                {shop.name}
              </PublicHeading>
              {shop.description.trim() ? <p>{profileExcerpt(shop.description)}</p> : null}
              {shop.focusTags.length ? (
                <div className={styles.focusTags}>
                  {shop.focusTags.map((tag) => (
                    <span key={tag}>{tag}</span>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
          <div className={styles.heroActions}>
            <PublicActionLink variant="primary" href={`/recenzie/eshopy/${shop.slug}/hodnotit`}>
              Ohodnotiť e-shop
            </PublicActionLink>
            {shop.websiteUrl ? (
              <PublicActionLink
                variant="secondary"
                href={shop.websiteUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Navštíviť e-shop ↗
              </PublicActionLink>
            ) : null}
          </div>
        </section>

        <PublicPageAffiliateBanner />
        {shop.averages ? (
          <section className={styles.summary} aria-label={`Hodnotenie e-shopu ${shop.name}`}>
            <div className={styles.score}>
              <strong>{format(shop.averages.overall)}</strong>
              <span>★ z 5 · {countLabel(shop.ratingCount)}</span>
            </div>
            <div className={styles.dimensions}>
              {ESHOP_RATING_FIELDS.map((field) => (
                <div className={styles.dimension} key={field.key}>
                  <span>{field.label}</span>
                  <strong>{format(shop.averages?.[field.key] ?? 0)} / 5</strong>
                </div>
              ))}
            </div>
          </section>
        ) : (
          <section className={styles.zero}>
            <strong>Zatiaľ bez hodnotení</strong>
            <p>
              Buďte prvý, kto ohodnotí doručenie, komunikáciu, sortiment, ceny a celkovú skúsenosť.
            </p>
          </section>
        )}

        {shop.description.trim() ? (
          <section className={styles.about} aria-labelledby="shop-about-heading">
            <PublicHeading role="section" as="h2" id="shop-about-heading">
              O e-shope
            </PublicHeading>
            <p>{shop.description}</p>
          </section>
        ) : null}

        <section className={styles.info}>
          <strong>Bez registrácie a bez importovaných hviezdičiek</strong>
          <p>
            Na odoslanie hodnotenia stačí jednorazovo overiť e-mail. Jeden overený e-mail môže mať
            pre každý e-shop jedno hodnotenie a môže ho neskôr upraviť. Externé hodnotenia z Google,
            Heureky ani samotného e-shopu sa do priemeru Psipedia nezapočítavajú.
          </p>
        </section>
        {shop.sourceUrl ? (
          <p className={styles.source}>
            Profilový popis vychádza z verejných údajov e-shopu.{" "}
            <a href={shop.sourceUrl} target="_blank" rel="noreferrer">
              Zdroj ↗
            </a>
          </p>
        ) : null}
        <ProfileArticlesBanner articles={articleLinks} contained />
      </PageContainer>
    </main>
  );
}
