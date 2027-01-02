import { directoryCategoryMembershipSql } from "@/lib/directory-multi-category";
import type { ProfileReviewReadDatabase } from "@/lib/profile-review-read";

export type ServiceReviewCatalogRow = {
  id: number;
  name: string;
  slug: string;
  category: string;
  city: string | null;
  district: string | null;
  resource_id: string | null;
  review_count: number;
  average_rating: number | null;
};

export const SERVICE_REVIEW_PAGE_SIZE = 24;
export type ServiceReviewSort = "rating" | "count" | "name";

function normalizeServiceReviewQuery(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** SQLite lower() is ASCII-only; fold both cases of common Slovak letters. */
function serviceReviewSearchSql(field: "p.name" | "p.city" | "p.district") {
  let sql = `lower(COALESCE(${field}, ''))`;
  for (const letter of "ÁÄČĎÉÍĹĽŇÓÔŔŠŤÚÝŽ") {
    const target = normalizeServiceReviewQuery(letter);
    sql = `replace(replace(${sql}, '${letter}', '${target}'), '${letter.toLowerCase()}', '${target}')`;
  }
  return sql;
}

export async function listServiceReviewCatalog(
  db: ProfileReviewReadDatabase,
  category: string,
  query: string,
  sort: ServiceReviewSort,
  page: number,
) {
  const term = normalizeServiceReviewQuery(query.trim().slice(0, 100));
  const fields = ["p.name", "p.city", "p.district"] as const;
  const search = term
    ? " AND (" + fields.map((field) => `instr(${serviceReviewSearchSql(field)}, ?) > 0`).join(" OR ") + ")"
    : "";
  const where = `p.status='published' AND p.archived_at IS NULL AND
    ${directoryCategoryMembershipSql("p")}${search}`;
  // instr treats user-entered percent/underscore/exclamation marks literally.
  const bindings = [category, category, ...(term ? fields.map(() => term) : [])];
  const total = Number((await db.prepare(
    `SELECT COUNT(*) AS total FROM directory_profiles p WHERE ${where}`,
  ).bind(...bindings).first<{ total: number }>())?.total ?? 0);
  const pages = Math.max(1, Math.ceil(total / SERVICE_REVIEW_PAGE_SIZE));
  const currentPage = Math.min(pages, Math.max(1, Number.isSafeInteger(page) ? page : 1));
  const order = sort === "name" ? "p.name COLLATE NOCASE, p.id"
    : sort === "count" ? "review_count DESC, average_rating DESC, p.name COLLATE NOCASE, p.id"
      : "average_rating DESC, review_count DESC, p.name COLLATE NOCASE, p.id";
  const result = await db.prepare(`
    SELECT p.id,p.name,p.slug,p.category,p.city,p.district,r.id AS resource_id,
      COUNT(v.id) AS review_count,AVG(v.overall_rating) AS average_rating
    FROM directory_profiles p
    LEFT JOIN partner_resources r ON r.directory_profile_id=p.id AND r.entity_type='DIRECTORY_PROFILE'
    LEFT JOIN profile_reviews v ON v.resource_id=r.id AND v.status='VISIBLE'
    WHERE ${where}
    GROUP BY p.id,r.id
    ORDER BY ${order}
    LIMIT ? OFFSET ?
  `).bind(...bindings, SERVICE_REVIEW_PAGE_SIZE, (currentPage - 1) * SERVICE_REVIEW_PAGE_SIZE).all<ServiceReviewCatalogRow>();
  return { rows: result.results, total, pages, page: currentPage };
}
