import { env } from "cloudflare:workers";
import { articleHref, isArticlePortalSection } from "@/lib/portal";
import { buildProfileArticleQuery, type ProfileArticleContext } from "./profile-article-topics";

export type ProfileArticleLink = {
  href: string;
  title: string;
  image?: string;
  topic?: string;
  date?: string;
  dateTime?: string;
};

type ProfileArticleRow = {
  slug: string;
  title: string;
  portal_section: string;
  image_url: string | null;
};

export async function getPublicProfileArticleLinks(
  context: ProfileArticleContext,
): Promise<ProfileArticleLink[]> {
  const database = (env as unknown as { DB?: D1Database }).DB;
  if (!database || typeof database.prepare !== "function") return [];
  const { sql, bindings } = buildProfileArticleQuery(context, new Date().toISOString());
  try {
    const { results } = await database
      .prepare(sql)
      .bind(...bindings)
      .all<ProfileArticleRow>();
    return results.flatMap(({ slug, title, portal_section, image_url }) =>
      title.trim() && isArticlePortalSection(portal_section) && /^[a-z0-9][a-z0-9-]*$/.test(slug)
        ? [
            {
              title,
              image: image_url || undefined,
              href: articleHref({ slug, portalSection: portal_section }),
            },
          ]
        : [],
    );
  } catch (error) {
    // An editorial suggestion must never prevent access to a public profile.
    console.error("public_profile_related_articles_unavailable", error);
    return [];
  }
}
