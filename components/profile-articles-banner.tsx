import Link from "next/link";
import { ImageDisplay } from "@/components/image-display";
import { responsiveMediaSrcSet } from "@/lib/responsive-media";
import { ArrowIcon } from "@/components/icons";
import { PageContainer } from "@/components/page-system";
import type { ProfileArticleLink } from "@/lib/profile-articles";
import styles from "./profile-articles-banner.module.css";

export function ProfileArticlesPanel({
  articles,
  id = "profil-suvisiace-clanky",
  className,
}: {
  articles: readonly ProfileArticleLink[];
  id?: string;
  className?: string;
}) {
  if (!articles.length) return null;
  return (
    <section
      id={id}
      className={[styles.panel, className].filter(Boolean).join(" ")}
      aria-labelledby={`${id}-title`}
    >
      <h2 id={`${id}-title`}>Čítajte tiež</h2>
      <ul className={styles.links}>
        {articles.slice(0, 3).map((article) => (
          <li key={article.href}>
            <Link
              href={article.href}
              prefetch={false}
              className={article.image ? styles.hasImage : undefined}
            >
              {article.image ? (
                <ImageDisplay
                  src={article.image}
                  alt=""
                  context="thumbnail"
                  className={styles.media}
                  srcSet={responsiveMediaSrcSet(article.image, [160, 320])}
                  sizes="56px"
                  loading="lazy"
                  decoding="async"
                  fallbackOnError
                />
              ) : null}
              <span>{article.title}</span>
              <span className={styles.arrow} aria-hidden="true">
                <ArrowIcon size={16} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ProfileArticlesBanner({
  articles = [],
  contained = false,
}: {
  articles?: readonly ProfileArticleLink[];
  contained?: boolean;
}) {
  if (!articles.length) return null;
  const panel = <ProfileArticlesPanel articles={articles} />;
  return contained ? panel : <PageContainer>{panel}</PageContainer>;
}
