import { PublicArticleListItem } from "@/components/public-visual-system";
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
      data-analytics-related-content
      id={id}
      className={[styles.panel, className].filter(Boolean).join(" ")}
      aria-labelledby={`${id}-title`}
    >
      <h2 id={`${id}-title`}>Čítajte tiež</h2>
      <ul className={styles.links}>
        {articles.slice(0, 3).map((article) => (
          <li key={article.href}>
            <PublicArticleListItem
              href={article.href}
              title={article.title}
              topic={article.topic || "Článok"}
              date={article.date}
              dateTime={article.dateTime}
              image={article.image ? { src: article.image, alt: "" } : undefined}
              listItem={false}
              className={article.image ? styles.hasImage : styles.noImage}
            />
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
