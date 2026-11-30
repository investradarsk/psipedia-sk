import { assertProfilePublicationIdentity } from "./publication-readiness-v3.ts";
import { requireProfileMediaProof, profileMediaCanonicalValue, type VerifiedProfileMedia } from "./notion-profile-owned-media.ts";
import { helpAuthorityWriteGuard } from "./notion-profile-authority.ts";
import type { FieldReservation } from "./notion-unified-field-transfer.ts";
import { reviewOnSaveStatements } from "./admin-review-on-save.ts";
import { commitHelpCaseV2AdminEdit, HELP_CASE_V2_FIELDS, HELP_CASE_V2_SEO, isHelpCaseV2Field, isHelpCaseV2SeoField, helpCaseV2Kind, helpCaseV2Value } from "./notion-help-case-v2-contract.ts";
import { nextHelpV2Revision } from "./notion-help-v2-admin-receipts.ts";
import { partnerReviewOwnerSql } from "./admin-notion-review-lock.ts";
import { applyHelpLifecycle, activeHelpSql } from "./help-lifecycle";
import {
  HELP_ADMIN_DOMAIN_SQL,
  isHelpAdminCreateCategory,
  type HelpAdminFilters,
  queryHelpAdmin,
} from "@/lib/help-admin-query";
import { env } from "cloudflare:workers";
import { cache } from "react";
import { slugifyArticleTitle } from "@/lib/article-store";
import { slovakRegions, type SlovakRegion } from "@/lib/events";
import {
  defaultHelpActionLabel,
  allHelpCategories,
  isHelpCategory,
  type HelpCase,
  type PublicHelpCard,
  type HelpCaseStatus,
  type HelpCategorySlug,
} from "@/lib/help";
import { cleanEditableSeo, type EditableSeo } from "@/lib/content-seo";
import type { AdoptionD1Database } from "@/lib/adoption-store";
import { HOMEPAGE_REAL_IMAGE_SQL } from "@/lib/homepage-media";
import {
  normalizeImageDisplayConfig,
  readImageDisplayConfig,
  type ImageDisplayConfig,
} from "@/lib/image-display";
import {
  listPublishedOrganizations,
  listPublishedOrganizationCards,
  type PublicOrganizationIndexItem,
} from "@/lib/help-organization-store";

export type ManagedHelpCaseInput = {
  slug?: string;
  title?: string;
  category?: string;
  status?: string;
  excerpt?: string;
  description?: string;
  organization?: string;
  dogName?: string;
  breed?: string;
  ageNote?: string;
  city?: string;
  region?: string;
  locationNote?: string;
  reportedDate?: string | null;
  deadlineDate?: string | null;
  actionLabel?: string;
  actionUrl?: string | null;
  contactNote?: string;
  goalAmount?: number | string | null;
  raisedAmount?: number | string | null;
  imageUrl?: string | null;
  imageKey?: string | null;
  thumbnailImageDisplay?: ImageDisplayConfig | null;
  detailImageDisplay?: ImageDisplayConfig | null;
  verified?: boolean;
  urgent?: boolean;
  resolved?: boolean;
  seo?: EditableSeo;
};

export type ManagedHelpCaseSummary = Pick<
  HelpCase,
  | "id"
  | "slug"
  | "title"
  | "excerpt"
  | "updatedAt"
  | "category"
  | "status"
  | "organization"
  | "dogName"
  | "city"
  | "imageUrl"
  | "verified"
  | "urgent"
  | "resolved"
>;

type HelpCaseRow = {
  id: number;
  slug: string;
  title: string;
  category: string;
  status: string;
  excerpt: string;
  description: string;
  organization: string;
  dog_name: string;
  breed: string;
  age_note: string;
  city: string;
  region: string;
  location_note: string;
  reported_date: string | null;
  deadline_date: string | null;
  action_label: string;
  action_url: string | null;
  contact_note: string;
  goal_amount: number | null;
  raised_amount: number | null;
  image_url: string | null;
  image_key: string | null;
  thumbnail_display_json?: string | null;
  detail_display_json?: string | null;
  verified: number;
  urgent: number;
  resolved: number;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  created_by: string;
  updated_by: string;
  seo_json: string;
};

/** Only the fields rendered by homepage help cards and their links. */
type HomepageHelpRow = Pick<
  HelpCaseRow,
  | "id"
  | "slug"
  | "title"
  | "category"
  | "status"
  | "city"
  | "image_url"
  | "thumbnail_display_json"
  | "urgent"
  | "resolved"
>;
export type HomepageHelpCard = Pick<
  HelpCase,
  | "id"
  | "slug"
  | "title"
  | "category"
  | "status"
  | "city"
  | "imageUrl"
  | "thumbnailImageDisplay"
  | "urgent"
  | "resolved"
>;

/** Projection for help-category card listing; private contacts, long descriptions and SEO stay in detail/admin reads. */
type PublicHelpCardRow = Pick<
  HelpCaseRow,
  | "id"
  | "slug"
  | "title"
  | "category"
  | "excerpt"
  | "organization"
  | "dog_name"
  | "breed"
  | "age_note"
  | "city"
  | "region"
  | "reported_date"
  | "goal_amount"
  | "raised_amount"
  | "image_url"
  | "thumbnail_display_json"
  | "urgent"
  | "verified"
  | "resolved"
  | "updated_at"
>;

export const PUBLIC_HELP_CARD_COLUMNS =
  "id,slug,title,category,excerpt,organization,dog_name,breed,age_note,city,region,reported_date,goal_amount,raised_amount,image_url,thumbnail_display_json,urgent,verified,resolved,updated_at";

function rowToPublicHelpCard(row: PublicHelpCardRow): PublicHelpCard {
  return applyHelpLifecycle({
    id: row.id,
    slug: row.slug,
    title: row.title,
    category: isHelpCategory(row.category) ? row.category : "urgentne-pripady",
    excerpt: row.excerpt,
    organization: row.organization,
    dogName: row.dog_name,
    breed: row.breed,
    ageNote: row.age_note,
    city: row.city,
    region: (slovakRegions as readonly string[]).includes(row.region)
      ? (row.region as SlovakRegion)
      : "Online",
    reportedDate: row.reported_date,
    goalAmount: row.goal_amount,
    raisedAmount: row.raised_amount,
    imageUrl: row.image_url,
    thumbnailImageDisplay: readImageDisplayConfig(row.thumbnail_display_json, "thumbnail"),
    urgent: Boolean(row.urgent),
    verified: Boolean(row.verified),
    resolved: Boolean(row.resolved),
    updatedAt: row.updated_at,
  });
}

type HelpCaseSummaryRow = {
  id: number;
  slug: string;
  title: string;
  excerpt: string;
  updated_at: string;
  category: string;
  status: string;
  organization: string;
  dog_name: string;
  city: string;
  image_url: string | null;
  verified: number;
  urgent: number;
  resolved: number;
};

type RuntimeBindings = { DB?: D1Database };

export function getD1Binding() {
  const database = (env as unknown as RuntimeBindings).DB;
  return database && typeof database.prepare === "function" ? database : null;
}

function requireD1Binding(database?: D1Database) {
  const resolved = database ?? getD1Binding();
  if (!resolved) throw new Error("Databáza pomoci psom zatiaľ nie je pripojená.");
  return resolved;
}

async function ensureHelpStore(database: D1Database) {
  void database;
  // Schema creation and indexes are handled by deployment migrations.
}

function rowToHelpCase(row: HelpCaseRow): HelpCase {
  return applyHelpLifecycle({
    id: row.id,
    slug: row.slug,
    title: row.title,
    category: isHelpCategory(row.category) ? row.category : "urgentne-pripady",
    status: row.status === "published" ? "published" : "draft",
    excerpt: row.excerpt,
    description: row.description,
    organization: row.organization,
    dogName: row.dog_name,
    breed: row.breed,
    ageNote: row.age_note,
    city: row.city,
    region: (slovakRegions as readonly string[]).includes(row.region)
      ? (row.region as SlovakRegion)
      : "Online",
    locationNote: row.location_note,
    reportedDate: row.reported_date,
    deadlineDate: row.deadline_date,
    actionLabel: row.action_label,
    actionUrl: row.action_url,
    contactNote: row.contact_note,
    goalAmount: row.goal_amount,
    raisedAmount: row.raised_amount,
    imageUrl: row.image_url,
    imageKey: row.image_key,
    thumbnailImageDisplay: readImageDisplayConfig(row.thumbnail_display_json, "thumbnail"),
    detailImageDisplay: readImageDisplayConfig(row.detail_display_json, "detail"),
    verified: Boolean(row.verified),
    urgent: Boolean(row.urgent),
    resolved: Boolean(row.resolved),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    publishedAt: row.published_at,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    seo: parseSeo(row.seo_json),
  });
}

function canonicalOrganizationToHelpCase(organization: PublicOrganizationIndexItem): HelpCase {
  const region = (slovakRegions as readonly string[]).includes(organization.region)
    ? (organization.region as SlovakRegion)
    : "Online";
  return {
    id: organization.id,
    slug: organization.slug,
    title: organization.name,
    category: "utulky",
    status: "published",
    excerpt: organization.shortDescription,
    description: organization.description,
    organization: organization.name,
    dogName: "",
    breed: "",
    ageNote: "",
    city: organization.city || "Online",
    region,
    locationNote: "",
    reportedDate: null,
    deadlineDate: null,
    actionLabel: defaultHelpActionLabel("utulky"),
    actionUrl: organization.websiteUrl,
    contactNote: [organization.publicEmail, organization.publicPhone].filter(Boolean).join(" · "),
    goalAmount: null,
    raisedAmount: null,
    imageUrl: organization.imageUrl,
    imageKey: null,
    verified: Boolean(organization.lastVerifiedAt),
    urgent: false,
    resolved: false,
    createdAt: organization.publishedAt,
    updatedAt: organization.updatedAt,
    publishedAt: organization.publishedAt,
    createdBy: "",
    updatedBy: "",
    seo: {},
  };
}

function comparePublicHelpCases(left: HelpCase, right: HelpCase) {
  return (
    Number(left.resolved) - Number(right.resolved) ||
    Number(right.urgent) - Number(left.urgent) ||
    Number(right.verified) - Number(left.verified) ||
    right.updatedAt.localeCompare(left.updatedAt) ||
    right.id - left.id
  );
}

function parseSeo(value: string): EditableSeo {
  try {
    return cleanEditableSeo(JSON.parse(value) as EditableSeo);
  } catch {
    return {};
  }
}

function rowToHelpCaseSummary(row: HelpCaseSummaryRow): ManagedHelpCaseSummary {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt ?? "",
    updatedAt: row.updated_at ?? "",
    category: isHelpCategory(row.category) ? row.category : "urgentne-pripady",
    status: row.status === "published" ? "published" : "draft",
    organization: row.organization,
    dogName: row.dog_name,
    city: row.city,
    imageUrl: row.image_url,
    verified: Boolean(row.verified),
    urgent: Boolean(row.urgent),
    resolved: Boolean(row.resolved),
  };
}

function normalizeUrl(value: string | null | undefined) {
  const clean = value?.trim() || null;
  if (!clean) return null;
  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    throw new Error("Odkaz na pomoc nie je platný.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:")
    throw new Error("Odkaz musí začínať http:// alebo https://.");
  return clean;
}

function normalizeDate(value: string | null | undefined, label: string) {
  const clean = value?.trim() || null;
  if (!clean) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean) || Number.isNaN(new Date(`${clean}T12:00:00Z`).getTime()))
    throw new Error(`${label} nie je platný.`);
  return clean;
}

function normalizeAmount(value: number | string | null | undefined, label: string) {
  if (value === null || value === undefined || value === "") return null;
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric < 0 || numeric > 100000000 || !Number.isInteger(numeric))
    throw new Error(`${label} musí byť celé nezáporné číslo.`);
  return numeric;
}

function normalizeInput(
  payload: ManagedHelpCaseInput,
  options: { allowLegacyUrgent?: boolean } = {},
) {
  const title = payload.title?.trim() ?? "";
  const slug = slugifyArticleTitle(payload.slug?.trim() || title);
  const category = payload.category && isHelpCategory(payload.category) ? payload.category : null;
  const status: HelpCaseStatus = payload.status === "published" ? "published" : "draft";
  const excerpt = payload.excerpt?.trim() ?? "";
  const description = payload.description?.trim() ?? "";
  const organization = payload.organization?.trim() ?? "";
  const city = payload.city?.trim() ?? "";
  const region = (slovakRegions as readonly string[]).includes(payload.region ?? "")
    ? (payload.region as SlovakRegion)
    : null;
  const actionUrl = normalizeUrl(payload.actionUrl);
  const goalAmount = normalizeAmount(payload.goalAmount, "Cieľ zbierky");
  const raisedAmount = normalizeAmount(payload.raisedAmount, "Doteraz vyzbieraná suma");
  const verified = Boolean(payload.verified);

  if (!title) throw new Error("Doplň názov prípadu alebo výzvy.");
  if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))
    throw new Error("Adresa prípadu nie je platná.");
  if (!category) throw new Error("Vyber kategóriu pomoci.");
  if (category === "adopcia") throw new Error("Adopcie sa spravujú v canonical sekcii Adopcie.");
  if (category === "stratene-a-najdene")
    throw new Error("Stratené a nájdené psy sa spravujú v canonical Lost/Found sekcii.");
  if (category === "utulky")
    throw new Error("Útulky a organizácie sa spravujú v canonical sekcii Organizácie.");
  if (
    !isHelpAdminCreateCategory(category) &&
    !(options.allowLegacyUrgent && category === "urgentne-pripady")
  )
    throw new Error("Táto kategória nepatrí do generic Help CRUD.");
  if (allHelpCategories.some((item) => item.slug === slug))
    throw new Error("Túto adresu používa kategória. Uprav adresu prípadu.");
  // Missing editorial content, locality and contacts are quality warnings, not publication blockers.
  if (
    category === "zbierky" &&
    status === "published" &&
    (!verified || (goalAmount !== null && goalAmount <= 0))
  ) {
    throw new Error(
      "Zbierku možno publikovať až po overení a s kladnou cieľovou sumou, ak je zadaná.",
    );
  }
  if (goalAmount !== null && raisedAmount !== null && raisedAmount > goalAmount * 10)
    throw new Error("Skontroluj vyzbieranú sumu; výrazne presahuje cieľ.");

  const imageUrl = payload.imageUrl?.trim() || null;
  if (
    imageUrl &&
    !imageUrl.startsWith("/media/") &&
    !imageUrl.startsWith("/images/") &&
    !/^https:\/\//i.test(imageUrl)
  )
    throw new Error("Adresa obrázka nie je platná.");

  return applyHelpLifecycle({
    slug,
    title,
    category,
    status,
    excerpt,
    description,
    organization,
    dogName: payload.dogName?.trim() ?? "",
    breed: payload.breed?.trim() ?? "",
    ageNote: payload.ageNote?.trim() ?? "",
    city,
    region: region ?? "",
    locationNote: payload.locationNote?.trim() ?? "",
    reportedDate: normalizeDate(payload.reportedDate, "Dátum prípadu"),
    deadlineDate: normalizeDate(payload.deadlineDate, "Termín pomoci"),
    actionLabel: payload.actionLabel?.trim() || defaultHelpActionLabel(category),
    actionUrl,
    contactNote: payload.contactNote?.trim() ?? "",
    goalAmount,
    raisedAmount,
    imageUrl,
    imageKey: payload.imageKey?.trim() || null,
    thumbnailImageDisplay: normalizeImageDisplayConfig(payload.thumbnailImageDisplay, "thumbnail"),
    detailImageDisplay: normalizeImageDisplayConfig(payload.detailImageDisplay, "detail"),
    verified,
    urgent: Boolean(payload.urgent),
    resolved: Boolean(payload.resolved),
    seo: cleanEditableSeo(payload.seo),
  });
}

/** Category landing: only the fields actually used for search and public cards. */
export async function getPublishedHelpCaseCards(
  category: HelpCategorySlug,
  limit = 250,
): Promise<PublicHelpCard[]> {
  const database = getD1Binding();
  if (!database || category === "adopcia" || category === "stratene-a-najdene") return [];
  const safeLimit = Math.max(1, Math.min(500, Math.trunc(limit)));
  if (category === "utulky") {
    const organizations = await listPublishedOrganizationCards(
      database as unknown as AdoptionD1Database,
      safeLimit,
    );
    return organizations.map(
      (organization): PublicHelpCard => ({
        id: organization.id,
        slug: organization.slug,
        title: organization.name,
        category: "utulky",
        excerpt: organization.shortDescription,
        organization: organization.name,
        dogName: "",
        breed: "",
        ageNote: "",
        city: organization.city || "Online",
        region: (slovakRegions as readonly string[]).includes(organization.region)
          ? (organization.region as SlovakRegion)
          : "Online",
        reportedDate: null,
        goalAmount: null,
        raisedAmount: null,
        imageUrl: organization.imageUrl,
        thumbnailImageDisplay: organization.thumbnailImageDisplay,
        urgent: false,
        verified: Boolean(organization.lastVerifiedAt),
        resolved: false,
        updatedAt: organization.updatedAt,
      }),
    );
  }
  const result = await database
    .prepare(
      `SELECT ${PUBLIC_HELP_CARD_COLUMNS} FROM help_cases
    WHERE status = 'published' AND category = ?
    ORDER BY resolved ASC, urgent DESC, verified DESC, updated_at DESC, id DESC LIMIT ?`,
    )
    .bind(category, safeLimit)
    .all<PublicHelpCardRow>();
  return result.results.map(rowToPublicHelpCard);
}

export async function getPublishedHelpCases(category?: HelpCategorySlug, limit = 250) {
  const database = getD1Binding();
  if (!database) return [] as HelpCase[];
  // Dedicated adoption and lost/found listings must never fall back to old generic Help rows.
  if (category === "adopcia" || category === "stratene-a-najdene") return [] as HelpCase[];
  const safeLimit = Math.max(1, Math.min(500, Math.trunc(limit)));
  const organizationDatabase = database as unknown as AdoptionD1Database;
  if (category === "utulky") {
    return (await listPublishedOrganizations(organizationDatabase, safeLimit)).map(
      canonicalOrganizationToHelpCase,
    );
  }
  if (category) {
    const result = await database
      .prepare(
        "SELECT * FROM help_cases WHERE status = 'published' AND category = ? ORDER BY resolved ASC, urgent DESC, verified DESC, updated_at DESC, id DESC LIMIT ?",
      )
      .bind(category, safeLimit)
      .all<HelpCaseRow>();
    return result.results.map(rowToHelpCase);
  }
  const [genericRows, organizations] = await Promise.all([
    database
      .prepare(
        "SELECT * FROM help_cases WHERE status = 'published' AND category NOT IN ('adopcia', 'utulky', 'stratene-a-najdene') ORDER BY resolved ASC, urgent DESC, verified DESC, updated_at DESC, id DESC LIMIT ?",
      )
      .bind(safeLimit)
      .all<HelpCaseRow>(),
    listPublishedOrganizations(organizationDatabase, safeLimit),
  ]);
  return [
    ...genericRows.results.map(rowToHelpCase),
    ...organizations.map(canonicalOrganizationToHelpCase),
  ]
    .sort(comparePublicHelpCases)
    .slice(0, safeLimit);
}

/** Homepage-only card selection. Help listings and canonical details remain unchanged. */
export async function getHomepageHighlightedHelpCasesWithImages(
  limit = 3,
): Promise<HomepageHelpCard[]> {
  const database = getD1Binding();
  if (!database) return [];
  const safeLimit = Math.max(1, Math.min(12, Math.trunc(limit)));
  const result = await database
    .prepare(
      `
    SELECT id, slug, title, category, status, city, image_url,
           thumbnail_display_json, urgent, resolved
    FROM help_cases
    WHERE status = 'published' AND category NOT IN ('adopcia', 'utulky', 'stratene-a-najdene') AND ${activeHelpSql()}
      AND ${HOMEPAGE_REAL_IMAGE_SQL}
    ORDER BY urgent DESC, verified DESC, updated_at DESC, id DESC LIMIT ?
  `,
    )
    .bind(safeLimit)
    .all<HomepageHelpRow>();
  return result.results.map(
    (row): HomepageHelpCard => ({
      id: row.id,
      slug: row.slug,
      title: row.title,
      category: isHelpCategory(row.category) ? row.category : "urgentne-pripady",
      status: row.status === "published" ? "published" : "draft",
      city: row.city,
      imageUrl: row.image_url,
      thumbnailImageDisplay: readImageDisplayConfig(row.thumbnail_display_json, "thumbnail"),
      urgent: Boolean(row.urgent),
      resolved: Boolean(row.resolved),
    }),
  );
}

export async function getHighlightedHelpCases(limit = 2) {
  const database = getD1Binding();
  if (!database) return [] as HelpCase[];
  const safeLimit = Math.max(1, Math.min(12, Math.trunc(limit)));
  const result = await database
    .prepare(
      `SELECT * FROM help_cases WHERE status = 'published' AND category NOT IN ('adopcia', 'utulky', 'stratene-a-najdene') AND ${activeHelpSql()} ORDER BY urgent DESC, verified DESC, updated_at DESC, id DESC LIMIT ?`,
    )
    .bind(safeLimit)
    .all<HelpCaseRow>();
  return result.results.map(rowToHelpCase);
}

const getPublishedHelpCaseUncached = async (category: string, slug: string) => {
  const database = getD1Binding();
  if (!database || !isHelpCategory(category) || category === "utulky") return null;
  const row = await database
    .prepare(
      "SELECT * FROM help_cases WHERE status = 'published' AND category = ? AND slug = ? LIMIT 1",
    )
    .bind(category, slug)
    .first<HelpCaseRow>();
  return row ? rowToHelpCase(row) : null;
};
export const getPublishedHelpCase = cache(getPublishedHelpCaseUncached);

export async function listManagedHelpCaseSummaries(limit = 100) {
  const database = requireD1Binding();
  await ensureHelpStore(database);
  const safeLimit = Math.max(1, Math.min(200, Math.trunc(limit)));
  const result = await database
    .prepare(
      `
    SELECT id, slug, title, category, status, organization, dog_name, city, image_url, verified, urgent, resolved
    FROM help_cases
    WHERE ${HELP_ADMIN_DOMAIN_SQL}
    ORDER BY updated_at DESC, id DESC
    LIMIT ?
  `,
    )
    .bind(safeLimit)
    .all<HelpCaseSummaryRow>();
  return result.results.map(rowToHelpCaseSummary);
}

export async function getManagedHelpDashboard(filters: HelpAdminFilters) {
  const database = requireD1Binding();
  const result = await queryHelpAdmin<HelpCaseSummaryRow>(database, filters);
  return { ...result, items: result.items.map(rowToHelpCaseSummary) };
}

export async function getManagedHelpCaseById(id: number) {
  const database = requireD1Binding();
  await ensureHelpStore(database);
  const row = await database
    .prepare(`SELECT * FROM help_cases WHERE id = ? AND ${HELP_ADMIN_DOMAIN_SQL} LIMIT 1`)
    .bind(id)
    .first<HelpCaseRow>();
  return row ? rowToHelpCase(row) : null;
}

export async function transitionManagedHelpCaseResolved(
  id: number,
  resolved: boolean,
  editorEmail: string,
  expectedUpdatedAt: string,
  databaseInput?: D1Database,
) {
  const database = requireD1Binding(databaseInput);
  const current = await database
    .prepare(
      `SELECT id,status,resolved,updated_at
    FROM help_cases WHERE id=? AND ${HELP_ADMIN_DOMAIN_SQL} LIMIT 1`,
    )
    .bind(id)
    .first<{ id: number; status: string; resolved: number; updated_at: string }>();
  if (!current) return null;
  if (Boolean(current.resolved) === resolved) {
    return {
      id: Number(current.id),
      status: current.status,
      resolved,
      updatedAt: current.updated_at,
    };
  }
  if (!expectedUpdatedAt || current.updated_at !== expectedUpdatedAt)
    throw new Error("help_lifecycle_stale");

  const now = new Date().toISOString();
  const row = await database
    .prepare(
      `UPDATE help_cases
    SET resolved=?,updated_at=?,updated_by=?
    WHERE id=? AND updated_at=? AND ${HELP_ADMIN_DOMAIN_SQL}
    RETURNING id,status,resolved,updated_at`,
    )
    .bind(resolved ? 1 : 0, now, editorEmail, id, expectedUpdatedAt)
    .first<{ id: number; status: string; resolved: number; updated_at: string }>();
  if (!row) throw new Error("help_lifecycle_stale");
  return {
    id: Number(row.id),
    status: row.status,
    resolved: Boolean(row.resolved),
    updatedAt: row.updated_at,
  };
}

export async function createManagedHelpCase(payload: ManagedHelpCaseInput, editorEmail: string, databaseInput?: D1Database) {
  const database = requireD1Binding(databaseInput);
  await ensureHelpStore(database);
  const input = normalizeInput(payload);
  await assertProfilePublicationIdentity(database,"help-cases",null,input.status,input);
  const now = new Date().toISOString();
  const row = await database
    .prepare(
      `
    INSERT INTO help_cases (
      slug, title, category, status, excerpt, description, organization, dog_name, breed, age_note,
      city, region, location_note, reported_date, deadline_date, action_label, action_url, contact_note,
      goal_amount, raised_amount, image_url, image_key, thumbnail_display_json, detail_display_json, verified, urgent, resolved, seo_json,
      created_at, updated_at, published_at, created_by, updated_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *
  `,
    )
    .bind(
      input.slug,
      input.title,
      input.category,
      input.status,
      input.excerpt,
      input.description,
      input.organization,
      input.dogName,
      input.breed,
      input.ageNote,
      input.city,
      input.region,
      input.locationNote,
      input.reportedDate,
      input.deadlineDate,
      input.actionLabel,
      input.actionUrl,
      input.contactNote,
      input.goalAmount,
      input.raisedAmount,
      input.imageUrl,
      input.imageKey,
      input.thumbnailImageDisplay ? JSON.stringify(input.thumbnailImageDisplay) : null,
      input.detailImageDisplay ? JSON.stringify(input.detailImageDisplay) : null,
      input.verified ? 1 : 0,
      input.urgent ? 1 : 0,
      input.resolved ? 1 : 0,
      JSON.stringify(input.seo),
      now,
      now,
      input.status === "published" ? now : null,
      editorEmail,
      editorEmail,
    )
    .first<HelpCaseRow>();
  if (!row) throw new Error("Prípad sa nepodarilo vytvoriť.");
  return rowToHelpCase(row);
}

export async function updateManagedHelpCase(
  id: number,
  payload: ManagedHelpCaseInput,
  editorEmail: string,
  existingItem?: HelpCase,
  unifiedExpectedRevision?: string,
  reviewOnSave=false,
) {
  if(reviewOnSave&&unifiedExpectedRevision===undefined)throw Error("REVIEW_ON_SAVE_REQUIRES_V2");
  const database = requireD1Binding();
  await ensureHelpStore(database);
  const existing = existingItem ?? (await getManagedHelpCaseById(id));
  if (!existing) return null;
  if (unifiedExpectedRevision !== undefined && existing.updatedAt !== unifiedExpectedRevision) throw Error("HELP_CASE_V2_STALE");
  if (existing.category === "utulky")
    throw new Error("Legacy shelter záznam sa po canonical cutover už neupravuje.");
  const input = normalizeInput(payload, {
    allowLegacyUrgent: existing.category === "urgentne-pripady",
  });
  await assertProfilePublicationIdentity(database,"help-cases",existing.status,input.status,input,id);
  const now = unifiedExpectedRevision === undefined ? new Date().toISOString() : nextHelpV2Revision(unifiedExpectedRevision);
  const publishedAt =
    input.status === "published" ? (existing.publishedAt ?? now) : existing.publishedAt;
  const statement = database
    .prepare(
      `
    UPDATE help_cases SET
      slug = ?, title = ?, category = ?, status = ?, excerpt = ?, description = ?, organization = ?,
      dog_name = ?, breed = ?, age_note = ?, city = ?, region = ?, location_note = ?, reported_date = ?,
      deadline_date = ?, action_label = ?, action_url = ?, contact_note = ?, goal_amount = ?, raised_amount = ?,
      image_url = ?, image_key = ?, thumbnail_display_json = ?, detail_display_json = ?, verified = ?, urgent = ?, resolved = ?, seo_json = ?, updated_at = ?, published_at = ?, updated_by = ?
    WHERE id = ? AND ${HELP_ADMIN_DOMAIN_SQL}${unifiedExpectedRevision === undefined ? "" : " AND updated_at=?"} RETURNING *
  `,
    )
    .bind(
      input.slug,
      input.title,
      input.category,
      input.status,
      input.excerpt,
      input.description,
      input.organization,
      input.dogName,
      input.breed,
      input.ageNote,
      input.city,
      input.region,
      input.locationNote,
      input.reportedDate,
      input.deadlineDate,
      input.actionLabel,
      input.actionUrl,
      input.contactNote,
      input.goalAmount,
      input.raisedAmount,
      input.imageUrl,
      input.imageKey,
      JSON.stringify(
        payload.thumbnailImageDisplay === undefined && input.imageUrl === existing.imageUrl
          ? (existing.thumbnailImageDisplay ?? null)
          : (input.thumbnailImageDisplay ?? null),
      ),
      JSON.stringify(
        payload.detailImageDisplay === undefined && input.imageUrl === existing.imageUrl
          ? (existing.detailImageDisplay ?? null)
          : (input.detailImageDisplay ?? null),
      ),
      input.verified ? 1 : 0,
      input.urgent ? 1 : 0,
      input.resolved ? 1 : 0,
      JSON.stringify(input.seo),
      now,
      publishedAt,
      editorEmail,
      id,
      ...(unifiedExpectedRevision === undefined ? [] : [unifiedExpectedRevision]),
    );
  const row = unifiedExpectedRevision === undefined ? await statement.first<HelpCaseRow>() :
    (await commitHelpCaseV2AdminEdit(database,statement,{id,expectedRevision:unifiedExpectedRevision,nextRevision:now,editor:editorEmail,companionStatements:reviewOnSave?reviewOnSaveStatements(database,{type:"HELP_CASE",id,revision:now,actor:editorEmail}):[]})).results?.[0] as HelpCaseRow | undefined;
  if (unifiedExpectedRevision !== undefined && !row) throw Error("HELP_CASE_V2_STALE");
  return row ? rowToHelpCase(row) : null;
}

export async function deleteManagedHelpCase(id: number) {
  const database = requireD1Binding();
  await ensureHelpStore(database);
  const row = await database
    .prepare(`DELETE FROM help_cases WHERE id = ? AND ${HELP_ADMIN_DOMAIN_SQL} RETURNING *`)
    .bind(id)
    .first<HelpCaseRow>();
  return row ? rowToHelpCase(row) : null;
}

export function isHelpCaseConflict(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return (
    message.includes("UNIQUE constraint failed") ||
    message.includes("help_cases.category, help_cases.slug")
  );
}

/** Field-only Notion import; do not recreate a generic Help row or edit
 * dedicated adoption/organization/Lost-Found domains. Public editorial
 * contact text is existing canonical content, not a private contact store. */
export async function updateHelpCaseV2NotionField(input:{
  database:D1Database;id:number;pageId:string;field:string;value:unknown;revision:string;reservation?:FieldReservation;media?:VerifiedProfileMedia;
}) {
  const {database,id,pageId,field,value,revision}=input;
  const authority=helpAuthorityWriteGuard(input.reservation,"help-cases",id,pageId,field);
  if(!isHelpCaseV2Field(field)&&!isHelpCaseV2SeoField(field))throw Error("HELP_CASE_V2_PROTECTED");
  const row=await database.prepare("SELECT * FROM help_cases WHERE id=? AND updated_at=? AND "+HELP_ADMIN_DOMAIN_SQL)
    .bind(id,revision).first<HelpCaseRow>();
  if(!row||!isHelpAdminCreateCategory(row.category)&&row.category!=="urgentne-pripady")throw Error("HELP_CASE_V2_DOMAIN_OR_REVISION");
  const kind=helpCaseV2Kind(field);
  if(kind==="number"?value!==null&&(typeof value!=="number"||!Number.isFinite(value)):
    kind==="checkbox"?typeof value!=="boolean":typeof value!=="string")throw Error("HELP_CASE_V2_VALUE_TYPE");
  const assignments:string[]=[];
  const args:unknown[]=[];
  if(isHelpCaseV2Field(field)){
    const [column]=HELP_CASE_V2_FIELDS[field];
    let desired:unknown=value;
    if(field==="Názov" && (typeof value!=="string"||!value.trim()||value.length>180))throw Error("HELP_CASE_V2_TITLE_INVALID");
    if(field==="Cieľ"||field==="Vyzbierané"){
      desired=normalizeAmount(value as number|null,field);
      const goal=field==="Cieľ"?desired as number|null:row.goal_amount;
      const raised=field==="Vyzbierané"?desired as number|null:row.raised_amount;
      if(row.category==="zbierky"&&row.status==="published"&&(!row.verified||(goal!==null&&goal<=0)))
        throw Error("HELP_CASE_V2_FUNDRAISER_VERIFICATION");
      if(goal!==null&&raised!==null&&raised>goal*10)throw Error("HELP_CASE_V2_AMOUNT_RANGE");
    }
    if(field==="Dátum hlásenia"||field==="Deadline"){
      desired=normalizeDate(value as string,field);
      if(desired&&new Date(String(desired)+"T12:00:00Z").toISOString().slice(0,10)!==desired)
        throw Error("HELP_CASE_V2_DATE_INVALID");
    }
    if(field==="CTA URL")desired=normalizeUrl(value as string);
    if(field==="Kraj"&&value&&!(slovakRegions as readonly string[]).includes(value as string))throw Error("HELP_CASE_V2_REGION_INVALID");
    if(field==="Obrázok"){
      let image=(value as string).trim();
      if(image.startsWith("https://psipedia.sk/"))image=image.slice("https://psipedia.sk".length);
      if(image&&!image.startsWith("/media/")&&!image.startsWith("/images/")&&!/^https:\/\//i.test(image))
        throw Error("HELP_CASE_V2_IMAGE_INVALID");
      desired=image||null;
      if(input.reservation?.profileAuthority){const media=requireProfileMediaProof("help-cases",value,input.media);desired=media.url;assignments.push("image_key=?");args.push(media.key);}
      else assignments.push("image_key=NULL");
      assignments.push("thumbnail_display_json=NULL","detail_display_json=NULL");
    }
    if(field==="Urgentné")desired=value?1:0;
    if(field==="CTA text"&&!value)desired=defaultHelpActionLabel(row.category as HelpCategorySlug);
    const expected=field==="Obrázok"&&input.reservation?.profileAuthority?profileMediaCanonicalValue(requireProfileMediaProof("help-cases",value,input.media)):value;
    if(helpCaseV2Value(field,desired)!==expected)throw Error("HELP_CASE_V2_NORMALIZATION_REVIEW");
    // Do not infer closure or reopen a collection through a text edit. The
    // same lifecycle projection must agree before any narrow write.
    const lifecycle=applyHelpLifecycle({
      category:row.category,excerpt:field==="Perex"?String(desired):row.excerpt,
      actionLabel:field==="CTA text"?String(desired):row.action_label,
      resolved:Boolean(row.resolved),urgent:field==="Urgentné"?Boolean(desired):Boolean(row.urgent),
    });
    if(["Perex","CTA text","Urgentné"].includes(field) && (lifecycle.resolved!==Boolean(row.resolved)||
      lifecycle.urgent!==(field==="Urgentné"?Boolean(desired):Boolean(row.urgent))||
      lifecycle.actionLabel!==(field==="CTA text"?String(desired):row.action_label)))
      throw Error("HELP_CASE_V2_LIFECYCLE_REVIEW");
    assignments.push(column+"=?");args.push(desired);
  }else{
    const key=HELP_CASE_V2_SEO[field];
    let seo:Record<string,unknown>;
    try{seo=JSON.parse(row.seo_json||"{}");}catch{throw Error("HELP_CASE_V2_SEO_INVALID");}
    if(!seo||typeof seo!=="object"||Array.isArray(seo))throw Error("HELP_CASE_V2_SEO_INVALID");
    const cleaned=cleanEditableSeo({[key]:value} as EditableSeo);
    const desired=(cleaned as Record<string,unknown>)[key];
    if(helpCaseV2Value(field,desired)!==value)throw Error("HELP_CASE_V2_NORMALIZATION_REVIEW");
    // Preserve every unrelated SEO key, including noindex and focusKeyword.
    assignments.push("seo_json=?");args.push(JSON.stringify({...seo,[key]:desired}));
  }
  assignments.push("updated_at=?","updated_by=?");
  args.push(nextHelpV2Revision(revision),"notion-events-help-sync@psipedia.sk");
  const result=await database.prepare("UPDATE help_cases SET "+assignments.join(",")+
    " WHERE id=? AND updated_at=? AND "+HELP_ADMIN_DOMAIN_SQL+
    " AND NOT EXISTS(SELECT 1 FROM admin_entity_reviews WHERE entity_type='HELP_CASE' AND entity_id=help_cases.id)"+
    " AND NOT "+partnerReviewOwnerSql("HELP_CASE","help_cases.id")+
    " AND NOT EXISTS(SELECT 1 FROM admin_record_tombstones WHERE kind='help' AND record_id=help_cases.id)"+
    " AND EXISTS(SELECT 1 FROM notion_agenda_sync WHERE agenda='help-cases' AND entity_id=help_cases.id AND notion_page_id=?)"+authority.sql)
    .bind(...args,id,revision,pageId,...authority.params).run();
  if(result.meta.changes!==1)throw Error("HELP_CASE_V2_WRITE_CONFLICT");
}
