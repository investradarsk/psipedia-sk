import { canonicalBreedIdsSqlV2 } from "./breed-canonical.ts";

/**
 * Editorially verified exact article identities from the public 2026-12-31
 * breed archive and canonical breed sitemap. No fuzzy title/name matching.
 * Prefer explicit published canonical relations from D1. A previously reviewed
 * article without a canonical relationship may use this narrow read fallback
 * until its stored editorial relation is confirmed and added in Admin.
 * Lancashire Heeler (FCI 360, group 1) has no canonical Psipedia atlas profile
 * in the audited sitemap. Its group is verified by FCI; never invent a link.
 * https://www.fci.be/en/nomenclature/LANCASHIRE-HEELER-360.html
 */
export const AUDITED_BREED_ARTICLE_IDENTITIES = [
  ["ceskoslovensky-vlciak-povaha-vycvik-chov", "ceskoslovensky-vlciak", 1],
  ["chorvatsky-ovciak-historia-slavonia", "chorvatsky-ovciak", 1],
  ["finsky-laponsky-pes-historia-pasenie-sobov", "finsky-laponsky-pes", 5],
  ["finsky-spic-historia-povaha-lovecky-instinkt", "finsky-spic", 5],
  ["ibizsky-podenco-historia-a-zaujimavosti", "ibizsky-podenco", 5],
  ["karelsky-medvedi-pes-historia-povaha-praca", "karelsky-medvedi-pes", 5],
  ["lancashire-heeler-historia-dobytok", "lancashire-heeler", 1],
  ["mudi-madarsky-ovciak-historia-povaha-a-praca", "mudi", 1],
  ["norsky-buhund-historia-farmarsky-pes", "norsky-buhund", 5],
  ["novofundlandsky-pes-historia-vodna-zachrana", "novofundlandsky-pes", 2],
  ["portugalsky-vodny-pes-historia-rybari", "portugalsky-vodny-pes", 8],
  ["spanielsky-vodny-pes-historia-andaluzia-pastieri-rybari", "spanielsky-vodny-pes", 8],
  ["svedsky-vallhund-povaha-a-vhodnost", "svedsky-vallhund", 5],
] as const;

export function auditedArticleGroup(articleSlug: string): number | undefined {
  return AUDITED_BREED_ARTICLE_IDENTITIES.find(([slug]) => slug === articleSlug)?.[2];
}

/** CTEs shared by public group archive, group teasers and both detail relations. */
export const effectiveBreedArticleCtes = `
  canonical_breeds AS (
    SELECT id, slug, name, image_url, fci_group FROM managed_breeds
    WHERE id IN (${canonicalBreedIdsSqlV2})
  ),
  explicit_breed_links AS (
    SELECT DISTINCT r.article_id, b.id AS breed_id, b.fci_group
    FROM breed_article_relations r JOIN canonical_breeds b ON b.id = r.breed_id
  ),
  reviewed_breed_articles(article_slug, breed_slug, fci_group) AS (
    VALUES ${AUDITED_BREED_ARTICLE_IDENTITIES.map(([article, breed, group]) => `('${article}', '${breed}', ${group})`).join(", ")}
  ),
  reviewed_fallback AS (
    SELECT a.id AS article_id, m.breed_slug, m.fci_group
    FROM managed_articles a JOIN reviewed_breed_articles m ON m.article_slug = a.slug
    WHERE a.category = 'Plemená' AND a.portal_section = 'clanky'
      AND NOT EXISTS (SELECT 1 FROM explicit_breed_links x WHERE x.article_id = a.id)
  ),
  effective_breed_article_links AS (
    SELECT article_id, breed_id, fci_group FROM explicit_breed_links
    UNION
    SELECT m.article_id, b.id, m.fci_group FROM reviewed_fallback m
    JOIN canonical_breeds b ON b.slug = m.breed_slug AND b.fci_group = m.fci_group
  ),
  effective_breed_article_groups AS (
    SELECT article_id, fci_group FROM explicit_breed_links
    UNION
    SELECT article_id, fci_group FROM reviewed_fallback
  )`;
