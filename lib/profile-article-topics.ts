import type { DirectoryCategorySlug } from "./directory.ts";
import type { EventType } from "./events.ts";
import type { ArticlePortalSection } from "./portal.ts";

export type ProfileArticleContext =
  | { kind: "event"; eventType: EventType; title: string }
  | { kind: "directory"; category: DirectoryCategorySlug }
  | { kind: "lost" | "found" | "adoption" | "organization" | "help" | "breed" | "eshop" };

type ArticleTopic = readonly [section: ArticlePortalSection, subsection: string];
type ArticleRecommendations = { pinned: readonly string[]; topic: ArticleTopic };

const sports: ArticleTopic = ["aktivity", "psie-sporty"];
const training: ArticleTopic = ["aktivity", "trening"];
const outings: ArticleTopic = ["aktivity", "vylety-so-psom"];
const health: ArticleTopic = ["starostlivost", "zdravie"];
const newDog: ArticleTopic = ["steniatka", "prve-dni"];
const choosingDog: ArticleTopic = ["steniatka", "vyber-plemena"];

const serviceTopics = {
  veterinari: health,
  treneri: training,
  "kynologicke-kluby": sports,
  "chovatelske-kluby": choosingDog,
  "chovatelske-stanice": ["steniatka", "vyber-chovatela"],
  "salony-a-sluzby": ["starostlivost", "srst-a-hygiena"],
  "hotely-a-opatrovanie": ["aktivity", "dovolenka-so-psom"],
  vencenie: outings,
  fyzioterapia: health,
  "dalsie-sluzby": health,
  "psie-skoly": training,
  "utulky-a-zachrana": newDog,
} satisfies Record<DirectoryCategorySlug, ArticleTopic>;

export function profileArticleRecommendations(
  context: ProfileArticleContext,
): ArticleRecommendations {
  switch (context.kind) {
    case "event":
      if (/\b(canicross|mushing|beh so psom)\b/i.test(context.title)) {
        return {
          pinned: ["canicross-so-psom-ako-zacat", "ako-vybrat-postroj-pre-psa"],
          topic: sports,
        };
      }
      if (/\bnosework\b/i.test(context.title)) return { pinned: ["nosework"], topic: sports };
      if (context.eventType === "Výstava") return { pinned: [], topic: choosingDog };
      if (context.eventType === "Tréning" || context.eventType === "Seminár")
        return { pinned: [], topic: training };
      return { pinned: [], topic: context.eventType === "Preteky" ? sports : outings };
    case "directory":
      return { pinned: [], topic: serviceTopics[context.category] };
    case "lost":
    case "found":
      return {
        pinned:
          context.kind === "lost"
            ? ["stratil-sa-vam-pes-co-urobit-hned", "nasli-ste-tulaveho-psa-co-robit"]
            : ["nasli-ste-tulaveho-psa-co-robit", "stratil-sa-vam-pes-co-urobit-hned"],
        topic: health,
      };
    case "adoption":
    case "organization":
    case "help":
      return { pinned: ["steniatko-alebo-dospely-pes-vyber"], topic: newDog };
    case "breed":
      return { pinned: [], topic: choosingDog };
    case "eshop":
      return { pinned: ["ako-vybrat-postroj-pre-psa"], topic: ["recenzie", "postroje-a-vodidla"] };
  }
}

export const PROFILE_ARTICLE_LIMIT = 3;

/** Select only public candidates. Exact links are validated against the visible body. */
export function buildDirectProfileArticleQuery(paths: readonly string[], now: string) {
  return {
    sql: `SELECT slug, title, portal_section, image_url, blocks_json, image_credit, image_credit_url
      FROM managed_articles
      WHERE COALESCE(noindex, 0) = 0
        AND (status = 'published' OR (status = 'scheduled' AND published_at <= ?))
        AND EXISTS(SELECT 1 FROM json_each(?) AS targets
          WHERE instr(COALESCE(blocks_json, ''), targets.value) > 0)
      ORDER BY published_at DESC, id DESC`,
    bindings: [now, JSON.stringify(paths)],
  };
}

export function buildProfileArticleQuery(context: ProfileArticleContext, now: string) {
  const {
    pinned,
    topic: [section, subsection],
  } = profileArticleRecommendations(context);
  const visibility =
    "COALESCE(noindex, 0) = 0 AND (status = 'published' OR (status = 'scheduled' AND published_at <= ?))";
  return {
    sql: `WITH preferred AS (
      SELECT slug, title, portal_section, image_url, CAST(pins.key AS INTEGER) AS position
      FROM managed_articles JOIN json_each(?) AS pins ON slug = pins.value
      WHERE ${visibility}
    ), matching_topic AS (
      SELECT slug, title, portal_section, image_url, published_at, id
      FROM managed_articles
      WHERE portal_section = ? AND portal_subpage = ? AND ${visibility}
        AND slug NOT IN (SELECT slug FROM preferred)
      ORDER BY published_at DESC, id DESC
      LIMIT ${PROFILE_ARTICLE_LIMIT}
    ), candidates AS (
      SELECT slug, title, portal_section, image_url, position FROM preferred
      UNION ALL
      SELECT slug, title, portal_section, image_url, 100 + ROW_NUMBER() OVER (ORDER BY published_at DESC, id DESC)
      FROM matching_topic
    )
    SELECT slug, title, portal_section, image_url FROM candidates ORDER BY position LIMIT ${PROFILE_ARTICLE_LIMIT}`,
    bindings: [JSON.stringify(pinned), now, section, subsection, now],
  };
}
