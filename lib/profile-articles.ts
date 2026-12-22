import { env } from "cloudflare:workers";
import { articleHref, isArticlePortalSection } from "@/lib/portal";
import { buildDirectProfileArticleQuery, buildProfileArticleQuery, PROFILE_ARTICLE_LIMIT, type ProfileArticleContext } from "./profile-article-topics";
import { hasCompletePublicPhotoCredit } from "@/lib/public-editorial-guard";
import { directProfileArticleMatch, publicProfilePath } from "./profile-article-direct-links";

export type ProfileArticleLink = {
  href: string;
  title: string;
  image?: string;
  topic?: string;
  date?: string;
  dateTime?: string;
  direct?: boolean;
};

type ProfileArticleRow = {
  slug: string;
  title: string;
  portal_section: string;
  image_url: string | null;
};

type DirectProfileArticleRow = ProfileArticleRow & {
  blocks_json: string | null;
  image_credit: string | null;
  image_credit_url: string | null;
};

function toLink({ slug, title, portal_section, image_url }: ProfileArticleRow): ProfileArticleLink | undefined {
  if (!title.trim() || !isArticlePortalSection(portal_section) || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) return;
  return { title, image: image_url || undefined, href: articleHref({ slug, portalSection: portal_section }) };
}

export async function getPublicProfileArticleLinks(
  context: ProfileArticleContext & { profileHrefs?: readonly string[] },
): Promise<ProfileArticleLink[]> {
  const database = (env as unknown as { DB?: D1Database }).DB;
  if (!database || typeof database.prepare !== "function") return [];
  const now = new Date().toISOString();
  const paths = [...new Set((context.profileHrefs ?? []).map(publicProfilePath).filter((path): path is string => Boolean(path)))];
  const direct: ProfileArticleLink[] = [];
  if (paths.length) {
    try {
      const query = buildDirectProfileArticleQuery(paths, now);
      const { results } = await database.prepare(query.sql).bind(...query.bindings).all<DirectProfileArticleRow>();
      const targets = new Set(paths);
      for (const row of results) {
        const link = toLink(row);
        if (!link || !directProfileArticleMatch(row.blocks_json, targets, hasCompletePublicPhotoCredit(row.image_credit ?? undefined, row.image_credit_url ?? undefined))) continue;
        direct.push({ ...link, direct: true, topic: "Prepojený článok" });
        if (direct.length === PROFILE_ARTICLE_LIMIT) return direct;
      }
    } catch (error) {
      console.error("public_profile_direct_articles_unavailable", error);
    }
  }
  const { sql, bindings } = buildProfileArticleQuery(context, now);
  try {
    const { results } = await database
      .prepare(sql)
      .bind(...bindings)
      .all<ProfileArticleRow>();
    const topic = results.map(toLink).filter((link): link is ProfileArticleLink => Boolean(link));
    return [...direct, ...topic.filter(link => !direct.some(item => item.href === link.href))].slice(0, PROFILE_ARTICLE_LIMIT);
  } catch (error) {
    // An editorial suggestion must never prevent access to a public profile.
    console.error("public_profile_related_articles_unavailable", error);
    return direct;
  }
}
