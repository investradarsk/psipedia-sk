import { breedProfileHref } from "@/lib/breed-canonical";
import { PublicEmptyState } from "@/components/public-visual-system/public-result-states";
import Link from "next/link";
import { PublicMagazineBanner } from "@/components/public-visual-system/public-magazine-banner";
import type { ReactNode } from "react";
import type { Article } from "@/lib/content";
import { articlePortalSection } from "@/lib/portal";
import { ArticleCard } from "@/components/article-card";
import { BreedPhoto } from "@/components/breed-photo";
import { ArrowIcon } from "@/components/icons";
import sidebarStyles from "./article-popularity-sidebar.module.css";

function HomeArticleFeatureLayout({
  articles,
  testId,
  action,
}: {
  articles: Article[];
  testId: string;
  action: ReactNode;
}) {
  const [lead, ...secondary] = articles;
  if (!lead) return null;

  return (
    <div
      className="home-latest-layout home-article-feature-layout"
      data-home-article-layout={testId}
    >
      <div
        className="home-latest-lead"
        data-home-article-lead
        data-home-article-slug={lead.slug}
        data-home-article-date={lead.dateIso}
        data-home-article-section={articlePortalSection(lead)}
      >
        <ArticleCard article={lead} variant="featured" headingLevel={3} omitMissingImage={false} />
      </div>
      <div className={`home-article-list-panel ${sidebarStyles.panelSurface}`} data-home-article-panel>
        <div
          className="home-latest-list"
          data-home-article-secondary={testId}
          data-home-latest-secondary={testId === "latest" ? "true" : undefined}
        >
          {secondary.map((article) => (
            <article
              className="home-latest-item"
              key={article.slug}
              data-home-article-slug={article.slug}
              data-home-article-date={article.dateIso}
              data-home-article-section={articlePortalSection(article)}
            >
              <ArticleCard article={article} variant="compact" listItem={false} />
            </article>
          ))}
        </div>
        {action}
      </div>
    </div>
  );
}

function HomeMagazineColumns({
  children,
  sidebar,
  sidebarLabel,
}: {
  children: ReactNode;
  sidebar?: ReactNode;
  sidebarLabel: string;
}) {
  return (
    <div className={sidebar ? "home-magazine-grid" : "home-magazine-grid home-magazine-grid--wide"}>
      <div className="home-magazine-main">{children}</div>
      {sidebar ? (
        <aside className="home-magazine-side" aria-label={sidebarLabel}>
          {sidebar}
        </aside>
      ) : null}
    </div>
  );
}

/** One row component for events, breeds, veterinarians and trainers. */
export function HomeSidebarRow({
  href,
  media,
  eyebrow,
  title,
  description,
}: {
  href: string;
  media: ReactNode;
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
}) {
  return (
    <Link
      prefetch={false}
      href={href}
      className={`home-side-unified-row ${sidebarStyles.contextRow}`}
      data-home-sidebar-row
    >
      <span className={`home-side-unified-media ${sidebarStyles.thumbnail}`}>{media}</span>
      <span className={`home-side-unified-copy ${sidebarStyles.itemText}`}>
        {eyebrow ? <small className="home-side-unified-eyebrow">{eyebrow}</small> : null}
        <strong>{title}</strong>
        {description ? (
          <small className="home-side-unified-description">{description}</small>
        ) : null}
      </span>
    </Link>
  );
}

export function HomeMagazineSidebar({
  title,
  href,
  actionLabel,
  children,
}: {
  title: string;
  href: string;
  actionLabel: string;
  children: ReactNode;
}) {
  return (
    <section className={`home-magazine-sidebar-block ${sidebarStyles.popularity}`}>
      <div className={`home-magazine-sidebar-heading ${sidebarStyles.header}`}>
        <h3>{title}</h3>
      </div>
      {children}
      <Link prefetch={false} href={href} className="home-magazine-sidebar-action">
        {actionLabel} <ArrowIcon size={16} />
      </Link>
    </section>
  );
}

export function HomeMagazineBanner({
  anchorId,
  desktopColors,
  desktopCopy,
  eyebrow,
  title,
  description,
  label,
  href,
  testId,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  label: string;
  href: string;
  testId: string;
  anchorId?: string;
  desktopColors?: {
    background: "original" | "sage" | "cream" | "white";
    button: "original" | "green" | "red";
  } | null;
  desktopCopy?: { eyebrow: string; title: string; description: string; ctaLabel: string } | null;
}) {
  return (
    <PublicMagazineBanner
      size="large"
      anchorId={anchorId}
      desktopColors={desktopColors}
      desktopCopy={desktopCopy}
      eyebrow={eyebrow}
      title={title}
      description={description}
      label={label}
      href={href}
      testId={testId}
    />
  );
}

export function HomeLatestArticles({
  articles,
  sidebar,
}: {
  articles: Article[];
  sidebar?: ReactNode;
}) {
  const action = (
    <div className="home-section-cta home-section-cta--quiet" data-home-section-cta="latest">
      <Link prefetch={false} href="/clanky" className="text-link">
        Všetky články <ArrowIcon size={17} />
      </Link>
    </div>
  );

  return (
    <section
      className="section shell home-latest-section home-news-section home-magazine-section"
      data-home-latest
      aria-labelledby="home-latest-title"
    >
      <div className="home-section-heading">
        <div>
          <span className="eyebrow">Redakcia Psipedia</span>
          <h2 id="home-latest-title">Najnovšie články</h2>
          <p>Najnovšie články, odborné rady a správy zo všetkých rubrík Psipedie.</p>
        </div>
      </div>
      <HomeMagazineColumns sidebar={sidebar} sidebarLabel="Súvisiace podujatia k najnovším článkom">
        {articles.length ? (
          <HomeArticleFeatureLayout articles={articles} testId="latest" action={action} />
        ) : (
          <>
            <PublicEmptyState
              variant="context"
              className="home-editorial-empty"
              data-home-latest-empty
            >
              <strong>Nové články pripravujeme</strong>
              <p>Články zo všetkých redakčných kategórií sa tu zobrazia hneď po publikovaní.</p>
            </PublicEmptyState>
            {action}
          </>
        )}
      </HomeMagazineColumns>
    </section>
  );
}

export type HomeBreedCard = {
  slug: string;
  fciGroup: number;
  name: string;
  image?: string | null;
  intro?: string | null;
};

export function HomeBreedMagazine({ breeds }: { breeds: HomeBreedCard[] }) {
  const [lead, ...others] = breeds.filter((breed) => Boolean(breed.image?.trim())).slice(0, 5);
  if (!lead) {
    return (
      <PublicEmptyState variant="context" className="home-editorial-empty" data-home-breeds-empty>
        <strong>Objav atlas plemien</strong>
        <p>Fotografie a profily publikovaných plemien nájdeš v atlase.</p>
      </PublicEmptyState>
    );
  }
  return (
    <div className="home-latest-layout home-breed-magazine" data-home-breed-layout>
      <article className="home-breed-feature">
        <Link prefetch={false} href={breedProfileHref(lead.slug, lead.fciGroup)}>
          <span className="home-breed-feature-media">
            <BreedPhoto
              src={lead.image ?? undefined}
              alt={`${lead.name} – atlas plemien`}
              sizes="(max-width: 900px) 100vw, 65vw"
              loading="lazy"
              decoding="async"
            />
          </span>
          <span className="home-breed-feature-copy">
            <small>Atlas plemien</small>
            <strong>{lead.name}</strong>
            {lead.intro?.trim() ? <span>{lead.intro}</span> : null}
          </span>
        </Link>
      </article>
      {others.length ? (
        <div className="home-latest-list home-breed-list">
          {others.map((breed) => (
            <article className="home-breed-list-item" key={breed.slug}>
              <Link prefetch={false} href={breedProfileHref(breed.slug, breed.fciGroup)}>
                <span className="home-breed-list-media">
                  <BreedPhoto
                    src={breed.image ?? undefined}
                    alt={breed.name}
                    sizes="112px"
                    loading="lazy"
                    decoding="async"
                  />
                </span>
                <span>
                  <small>Profil plemena</small>
                  <strong>{breed.name}</strong>
                  {breed.intro?.trim() ? (
                    <span className="home-breed-list-intro">{breed.intro}</span>
                  ) : null}
                </span>
              </Link>
            </article>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function HomeEditorialSection({
  eyebrow,
  title,
  description,
  articles,
  feature,
  sidebar,
  href,
  actionLabel,
  testId,
}: {
  eyebrow: string;
  title: string;
  description: string;
  articles: Article[];
  feature?: ReactNode;
  sidebar?: ReactNode;
  href: string;
  actionLabel: string;
  testId: string;
}) {
  const hasArticlePanel = !feature && articles.length > 0;
  const action = (
    <div className="home-section-cta home-section-cta--quiet" data-home-section-cta={testId}>
      <Link prefetch={false} href={href} className="text-link">
        {actionLabel} <ArrowIcon size={17} />
      </Link>
    </div>
  );

  return (
    <section
      className="section shell home-editorial-section home-magazine-section"
      data-home-editorial={testId}
      aria-labelledby={`home-${testId}-title`}
    >
      <div className="home-section-heading home-section-heading--compact">
        <div>
          <span className="eyebrow">{eyebrow}</span>
          <h2 id={`home-${testId}-title`}>{title}</h2>
          <p>{description}</p>
        </div>
      </div>
      <HomeMagazineColumns sidebar={sidebar} sidebarLabel={`Súvisiace k sekcii ${title}`}>
        {feature ??
          (articles.length ? (
            <HomeArticleFeatureLayout articles={articles} testId={testId} action={action} />
          ) : (
            <PublicEmptyState
              variant="context"
              className="home-editorial-empty"
              data-home-editorial-empty={testId}
            >
              <strong>Ďalší obsah pripravujeme</strong>
              <p>Články k tejto téme postupne pribúdajú.</p>
            </PublicEmptyState>
          ))}
      </HomeMagazineColumns>
      {!hasArticlePanel ? action : null}
    </section>
  );
}
