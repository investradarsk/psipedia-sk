import { getPublishedArticleSummaries } from "@/lib/article-store";
import { articleHref } from "@/lib/portal";
import { renderArticleRssFeed } from "@/lib/rss-feed";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function GET() {
  const articles = await getPublishedArticleSummaries({ limit: 50 });
  const xml = renderArticleRssFeed({
    siteUrl: SITE_URL,
    siteName: SITE_NAME,
    siteDescription: SITE_DESCRIPTION,
    articles: articles.map((article) => ({ ...article, href: articleHref(article) })),
  });

  return new Response(xml, {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=0, s-maxage=900",
    },
  });
}
