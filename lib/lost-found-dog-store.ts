import { assertProfilePublicationIdentity, bulkPublicationGuardStatement } from "./publication-readiness-v3.ts";
import { requireProfileMediaProof, profileMediaCanonicalValue, type VerifiedProfileMedia } from "./notion-profile-owned-media.ts";
import { helpAuthorityWriteGuard } from "./notion-profile-authority.ts";
import type { FieldReservation } from "./notion-unified-field-transfer.ts";
import { reviewOnSaveStatements } from "./admin-review-on-save.ts";
import { commitLostFoundV2AdminEdit, LOST_FOUND_V2_FIELDS, isLostFoundV2Field, lostFoundV2Value } from "./notion-lost-found-v2-contract.ts";
import { nextHelpV2Revision } from "./notion-help-v2-admin-receipts.ts";
import { partnerReviewOwnerSql } from "./admin-notion-review-lock.ts";
import { normalizeImageDisplayConfig, readImageDisplayConfig, type ImageDisplayConfig } from "./image-display";
import { env } from "cloudflare:workers";
import { cache } from "react";
import { assertLostFoundStatusTransition, defaultLostFoundExpiresAt, effectiveLostFoundStatus, expiredArchiveThreshold, LOST_FOUND_STATUSES, type LostFoundStatus } from "@/lib/lost-found-lifecycle.js";
import { decryptPii, encryptPii, hashPii, normalizeEmail, normalizePhone } from "@/lib/pii-crypto";
import {
  chipStates,
  dogReportTypes,
  dogSexes,
  dogSizes,
  publicLocationPrecisions,
  type AdminDogReport,
  type AdminDogReportFilters,
  type BreedOption,
  type ChipState,
  type DogReportFilters,
  type DogReportType,
  type DogSex,
  type DogSize,
  type PublicDogReport,
  type PublicLocationPrecision,
} from "@/lib/lost-found-dogs";

type RuntimeBindings = {
  DB?: D1Database;
  PII_ENCRYPTION_KEY?: string;
  PII_HASH_KEY?: string;
};

type ReportRow = {
  id: number;
  type: string;
  status: string;
  slug: string;
  dog_name: string | null;
  sex: string;
  breed_id: number | null;
  breed: string;
  breed_unknown: number;
  breed_slug: string | null;
  color: string;
  approximate_age: string;
  size: string;
  short_description: string;
  description: string;
  distinguishing_marks: string;
  collar_description: string;
  chipped: string;
  main_image: string | null;
  thumbnail_display_json?: string | null;
  detail_display_json?: string | null;
  main_image_key?: string | null;
  gallery_json: string;
  event_date: string;
  last_seen_date_time: string | null;
  region: string;
  district: string;
  city: string;
  location_description: string;
  public_latitude: number | null;
  public_longitude: number | null;
  public_location_precision: string;
  public_contact_note: string;
  public_phone?: string;
  public_email?: string;
  public_website_url?: string;
  public_facebook_url?: string;
  public_instagram_url?: string;
  source: string;
  source_url: string | null;
  updated_at: string;
  published_at: string | null;
  expires_at: string | null;
  resolved_at: string | null;
  private_contact_name_encrypted?: string | null;
  private_contact_phone_encrypted?: string | null;
  private_contact_email_encrypted?: string | null;
  duplicate_of_id?: number | null;
  duplicate_reason?: string;
  private_note_encrypted?: string | null;
  created_at?: string;
  archived_at?: string | null;
  private_created_by?: string;
  private_updated_by?: string;
};

export type ManagedDogReportInput = {
  type?: string;
  status?: string;
  slug?: string;
  dogName?: string | null;
  sex?: string;
  breedId?: number | string | null;
  breed?: string;
  breedUnknown?: boolean;
  color?: string;
  approximateAge?: string;
  size?: string;
  shortDescription?: string;
  description?: string;
  distinguishingMarks?: string;
  collarDescription?: string;
  chipped?: string;
  mainImage?: string | null;
  mainImageKey?: string | null;
  thumbnailImageDisplay?: ImageDisplayConfig | null;
  detailImageDisplay?: ImageDisplayConfig | null;
  gallery?: string[];
  eventDate?: string;
  lastSeenDateTime?: string | null;
  region?: string;
  district?: string;
  city?: string;
  locationDescription?: string;
  publicLatitude?: number | string | null;
  publicLongitude?: number | string | null;
  publicLocationPrecision?: string;
  contactName?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  publicContactNote?: string;
  publicPhone?: string;
  publicEmail?: string;
  publicWebsiteUrl?: string;
  publicFacebookUrl?: string;
  publicInstagramUrl?: string;
  source?: string;
  sourceUrl?: string | null;
  expiresAt?: string | null;
  duplicateOfId?: number | string | null;
  duplicateReason?: string;
  internalNote?: string;
};

export type MarkDogReportDuplicateInput = {
  duplicateOfId?: number | string | null;
  duplicateReason?: string;
};

function getBindings() {
  return env as unknown as RuntimeBindings;
}

function getD1Binding() {
  const database = getBindings().DB;
  return database && typeof database.prepare === "function" ? database : null;
}

function requireD1Binding(databaseInput?: D1Database) {
  const database = databaseInput ?? getD1Binding();
  if (!database) throw new Error("Databáza stratených a nájdených psov nie je pripojená.");
  return database;
}

function requirePiiKeys() {
  const bindings = getBindings();
  const encryptionKey = bindings.PII_ENCRYPTION_KEY?.trim();
  const hashKey = bindings.PII_HASH_KEY?.trim();
  if (!encryptionKey || !hashKey) throw new Error("PII_ENCRYPTION_KEY a PII_HASH_KEY musia byť nakonfigurované pre LOST/FOUND administráciu.");
  return { encryptionKey, hashKey };
}

function oneOf<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return typeof value === "string" && (options as readonly string[]).includes(value) ? value as T : fallback;
}

function safeGallery(value: string) {
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string").slice(0, 8) : [];
  } catch { return []; }
}

function rowToPublic(row: ReportRow): PublicDogReport {
  const status = oneOf(row.status, LOST_FOUND_STATUSES, "DRAFT");
  return {
    id: row.id,
    type: oneOf(row.type, dogReportTypes, "LOST"),
    status: effectiveLostFoundStatus({ status, expiresAt: row.expires_at }),
    slug: row.slug,
    dogName: row.dog_name,
    sex: oneOf(row.sex, dogSexes, "UNKNOWN"),
    breedId: row.breed_id,
    breed: row.breed,
    breedUnknown: Boolean(row.breed_unknown),
    breedSlug: row.breed_slug,
    color: row.color,
    approximateAge: row.approximate_age,
    size: oneOf(row.size, dogSizes, "UNKNOWN"),
    shortDescription: row.short_description ?? "",
    description: row.description,
    distinguishingMarks: row.distinguishing_marks,
    collarDescription: row.collar_description,
    chipped: oneOf(row.chipped, chipStates, "UNKNOWN"),
    mainImage: row.main_image,
    thumbnailImageDisplay: readImageDisplayConfig(row.thumbnail_display_json, "thumbnail"),
    detailImageDisplay: readImageDisplayConfig(row.detail_display_json, "detail"),
    gallery: safeGallery(row.gallery_json),
    eventDate: row.event_date,
    lastSeenDateTime: row.last_seen_date_time,
    region: row.region,
    district: row.district,
    city: row.city,
    locationDescription: row.location_description,
    publicLatitude: row.public_latitude,
    publicLongitude: row.public_longitude,
    publicLocationPrecision: oneOf(row.public_location_precision, publicLocationPrecisions, "MUNICIPALITY"),
    publicContactNote: row.public_contact_note,
    publicPhone: row.public_phone ?? "",
    publicEmail: row.public_email ?? "",
    publicWebsiteUrl: row.public_website_url ?? "",
    publicFacebookUrl: row.public_facebook_url ?? "",
    publicInstagramUrl: row.public_instagram_url ?? "",
    source: row.source,
    sourceUrl: row.source_url,
    updatedAt: row.updated_at,
    publishedAt: row.published_at,
    expiresAt: row.expires_at,
    resolvedAt: row.resolved_at,
  };
}

async function decryptNullable(value: string | null | undefined, encryptionKey: string) {
  return value ? decryptPii(value, encryptionKey) : null;
}

async function rowToAdmin(row: ReportRow, encryptionKey: string): Promise<AdminDogReport> {
  const [contactName, contactPhone, contactEmail, internalNote] = await Promise.all([
    decryptNullable(row.private_contact_name_encrypted, encryptionKey),
    decryptNullable(row.private_contact_phone_encrypted, encryptionKey),
    decryptNullable(row.private_contact_email_encrypted, encryptionKey),
    decryptNullable(row.private_note_encrypted, encryptionKey),
  ]);

  return {
    ...rowToPublic(row),
    mainImageKey: row.main_image_key ?? null,
    contactName,
    contactPhone,
    contactEmail,
    duplicateOfId: row.duplicate_of_id ?? null,
    duplicateReason: row.duplicate_reason ?? "",
    internalNote: internalNote ?? "",
    createdAt: row.created_at ?? row.updated_at,
    archivedAt: row.archived_at ?? null,
    createdBy: row.private_created_by ?? "",
    updatedBy: row.private_updated_by ?? "",
  };
}

const publicSelect = `
  r.id, r.type, r.status, r.slug, r.dog_name, r.sex, r.breed_id, r.breed, r.breed_unknown,
  CASE WHEN b.status = 'published' THEN b.slug ELSE NULL END AS breed_slug,
  r.color, r.approximate_age, r.size, r.short_description, r.description, r.distinguishing_marks, r.collar_description,
  r.chipped, r.main_image, r.thumbnail_display_json, r.detail_display_json, r.gallery_json, r.event_date, r.last_seen_date_time,
  r.region, r.district, r.city, r.location_description, r.public_latitude, r.public_longitude,
  r.public_location_precision, r.public_contact_note,
  r.public_phone, r.public_email, r.public_website_url, r.public_facebook_url, r.public_instagram_url,
  r.source, r.source_url,
  r.updated_at, r.published_at, r.expires_at, r.resolved_at`;

/** Allow public and Admin reads to work before the additive 0162 schema is applied. */
async function hasShortDescriptionColumn(database: D1Database): Promise<boolean> {
  try {
    const statement = database.prepare("PRAGMA table_info(lost_found_dog_reports)");
    // Older isolated test adapters predate the additive schema introspection.
    if (typeof statement.all !== "function") return false;
    const schema = await statement.all<{ name: string }>();
    return (schema.results ?? []).some(column => column.name === "short_description");
  } catch {
    // Production reads remain on the legacy projection if schema is unavailable.
    return false;
  }
}

const PUBLIC_CONTACT_COLUMNS = [
  "public_phone", "public_email", "public_website_url", "public_facebook_url", "public_instagram_url",
] as const;

/** Older production D1 databases remain readable until the manual 0165 migration. */
async function publicContactColumnNames(database: D1Database): Promise<Set<string>> {
  try {
    const result = await database.prepare("PRAGMA table_info(lost_found_dog_reports)").all<{ name: string }>();
    return new Set((result.results ?? []).map((column) => column.name));
  } catch { return new Set(); }
}
async function hasPublicContactColumns(database: D1Database): Promise<boolean> {
  const columns = await publicContactColumnNames(database);
  return PUBLIC_CONTACT_COLUMNS.every((column) => columns.has(column));
}
async function selectWithOptionalShortDescription(database: D1Database, sql: string): Promise<string> {
  // One schema probe covers both optional migrations (0162 and 0165).
  const columns = await publicContactColumnNames(database);
  let query = columns.has("short_description")
    ? sql : sql.replace("r.short_description,", "'' AS short_description,");
  for (const column of PUBLIC_CONTACT_COLUMNS) {
    if (!columns.has(column))
      query = query.replace(`r.${column},`, `'' AS ${column},`);
  }
  return query;
}

const adminSelect = `${publicSelect}, r.main_image_key, r.duplicate_of_id, r.duplicate_reason, r.created_at, r.archived_at,
  p.contact_name_encrypted AS private_contact_name_encrypted,
  p.contact_phone_encrypted AS private_contact_phone_encrypted,
  p.contact_email_encrypted AS private_contact_email_encrypted,
  p.private_note_encrypted AS private_note_encrypted,
  p.created_by AS private_created_by, p.updated_by AS private_updated_by`;

export const listPublishedBreedOptions = cache(async (): Promise<BreedOption[]> => {
  const database = getD1Binding();
  if (!database) return [];
  const result = await database.prepare("SELECT id, name, slug FROM managed_breeds WHERE status = 'published' ORDER BY name COLLATE NOCASE ASC").all<BreedOption>();
  return result.results ?? [];
});

// Explicit write-side maintenance only. Never call this from list/detail/count read paths.
export async function persistLostFoundLifecycle(database: D1Database, now = new Date()) {
  const nowIso = now.toISOString();
  await database.prepare(`UPDATE lost_found_dog_reports SET status = 'EXPIRED', updated_at = ? WHERE status = 'ACTIVE' AND expires_at IS NOT NULL AND expires_at <= ?`).bind(nowIso, nowIso).run();
  const threshold = expiredArchiveThreshold(now);
  await database.prepare(`UPDATE lost_found_dog_reports SET status = 'ARCHIVED', archived_at = COALESCE(archived_at, ?), updated_at = ? WHERE status = 'EXPIRED' AND expires_at IS NOT NULL AND expires_at <= ?`).bind(nowIso, nowIso, threshold).run();
}

function clampPage(value: number | undefined) { return Math.max(1, Math.floor(value || 1)); }
function clampPageSize(value: number | undefined, fallback: number) { return Math.min(100, Math.max(1, Math.floor(value || fallback))); }

export async function listPublicDogReports(type: DogReportType | "all", filters: DogReportFilters = {}) {
  const database = getD1Binding();
  const requestedPage = clampPage(filters.page);
  const pageSize = clampPageSize(filters.pageSize, 24);
  if (!database) return { items: [] as PublicDogReport[], total: 0, page: 1, pageSize, pages: 0 };

  const where = [
    "r.status = 'ACTIVE'",
    "r.published_at IS NOT NULL",
    "(r.expires_at IS NULL OR r.expires_at > ?)",
  ];
  const args: unknown[] = [new Date().toISOString()];
  if (type !== "all") {
    where.push("r.type = ?");
    args.push(type);
  }
  if (filters.region) {
    where.push("r.region = ?");
    args.push(filters.region);
  }
  if (filters.locality) {
    where.push("(r.district LIKE ? OR r.city LIKE ? OR r.location_description LIKE ?)");
    const q = `%${filters.locality.trim()}%`;
    args.push(q, q, q);
  }
  if (filters.date) {
    where.push("r.event_date = ?");
    args.push(filters.date);
  }
  if (filters.sex && dogSexes.includes(filters.sex)) {
    where.push("r.sex = ?");
    args.push(filters.sex);
  }
  if (filters.size && dogSizes.includes(filters.size)) {
    where.push("r.size = ?");
    args.push(filters.size);
  }
  if (filters.breedId) {
    where.push("r.breed_id = ?");
    args.push(filters.breedId);
  }
  if (filters.q?.trim()) {
    where.push("r.search_text LIKE ?");
    args.push(`%${normalizeSearch(filters.q)}%`);
  }

  const whereSql = where.join(" AND ");
  const count = await database
    .prepare(`SELECT COUNT(*) AS count FROM lost_found_dog_reports r WHERE ${whereSql}`)
    .bind(...args)
    .first<{ count: number }>();
  const total = Number(count?.count || 0);
  const pages = Math.ceil(total / pageSize);
  const page = Math.min(requestedPage, Math.max(1, pages));
  const offset = (page - 1) * pageSize;
  const result = await database
    .prepare(
      `SELECT ${await selectWithOptionalShortDescription(database, publicSelect)} FROM lost_found_dog_reports r LEFT JOIN managed_breeds b ON b.id = r.breed_id WHERE ${whereSql} ORDER BY r.event_date DESC, r.published_at DESC, r.id DESC LIMIT ? OFFSET ?`,
    )
    .bind(...args, pageSize, offset)
    .all<ReportRow>();
  return { items: (result.results ?? []).map(rowToPublic), total, page, pageSize, pages };
}

export async function getPublicDogReport(type: DogReportType, slug: string) {
  const database = getD1Binding();
  if (!database) return null;
  const row = await database.prepare(`SELECT ${await selectWithOptionalShortDescription(database, publicSelect)} FROM lost_found_dog_reports r LEFT JOIN managed_breeds b ON b.id = r.breed_id WHERE r.type = ? AND r.slug = ? AND r.published_at IS NOT NULL AND r.duplicate_of_id IS NULL AND r.status IN ('ACTIVE','RESOLVED','EXPIRED','ARCHIVED') LIMIT 1`).bind(type, slug).first<ReportRow>();
  return row ? rowToPublic(row) : null;
}

export async function listSitemapDogReports() {
  const database = getD1Binding();
  if (!database) return [] as PublicDogReport[];
  const nowIso = new Date().toISOString();
  const result = await database.prepare(`SELECT ${await selectWithOptionalShortDescription(database, publicSelect)} FROM lost_found_dog_reports r LEFT JOIN managed_breeds b ON b.id = r.breed_id WHERE r.status = 'ACTIVE' AND r.published_at IS NOT NULL AND (r.expires_at IS NULL OR r.expires_at > ?) ORDER BY r.updated_at DESC`).bind(nowIso).all<ReportRow>();
  return (result.results ?? []).map(rowToPublic);
}

export async function listAdminDogReports(filters: AdminDogReportFilters = {}) {
  const database = requireD1Binding();
  const requestedPage = clampPage(filters.page);
  const pageSize = clampPageSize(filters.pageSize, 50);
  const where: string[] = [];
  const args: unknown[] = [];
  if (filters.type && dogReportTypes.includes(filters.type)) { where.push("r.type = ?"); args.push(filters.type); }
  if (filters.status && LOST_FOUND_STATUSES.includes(filters.status)) { where.push("r.status = ?"); args.push(filters.status); }
  if (filters.region) { where.push("r.region = ?"); args.push(filters.region); }
  if (filters.locality) { where.push("(r.district LIKE ? OR r.city LIKE ? OR r.location_description LIKE ?)"); const q = `%${filters.locality.trim()}%`; args.push(q, q, q); }
  if (filters.q?.trim()) {
    const idMatch = /^#?([1-9]\d*)$/.exec(filters.q.trim());
    if (idMatch) { where.push("r.id = ?"); args.push(Number(idMatch[1])); }
    else { where.push("r.search_text LIKE ?"); args.push(`%${normalizeSearch(filters.q)}%`); }
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  // Both the count and the compatibility projection are read-only and
  // independent. The latter checks which additive public contact columns
  // actually exist; never assume a migration has run.
  const [count, projection] = await Promise.all([
    database.prepare(`SELECT COUNT(*) AS count FROM lost_found_dog_reports r ${whereSql}`)
      .bind(...args).first<{ count: number }>(),
    selectWithOptionalShortDescription(database, adminSelect),
  ]);
  const total = Number(count?.count || 0);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, pages);
  const sortExpressions: Record<string, string> = {
    priority: "CASE r.status WHEN 'PENDING' THEN 0 WHEN 'ACTIVE' THEN 1 ELSE 2 END, r.updated_at DESC, r.id DESC",
    name: "r.dog_name COLLATE NOCASE",
    city: "r.city COLLATE NOCASE",
    status: "r.status",
    date: "r.event_date",
    updated: "r.updated_at",
  };
  const sortKey = filters.sort ?? "priority";
  const directionSql = filters.direction === "asc" ? "ASC" : "DESC";
  const orderSql = sortKey !== "priority" && sortExpressions[sortKey]
    ? sortExpressions[sortKey] + " " + directionSql + ", r.id " + directionSql
    : sortExpressions.priority;
  const result = await database.prepare(`SELECT ${projection} FROM lost_found_dog_reports r LEFT JOIN managed_breeds b ON b.id = r.breed_id LEFT JOIN lost_found_dog_private_details p ON p.report_id = r.id ${whereSql} ORDER BY ${orderSql} LIMIT ? OFFSET ?`).bind(...args, pageSize, (page - 1) * pageSize).all<ReportRow>();
  const { encryptionKey } = requirePiiKeys();
  const items = await Promise.all((result.results ?? []).map((row) => rowToAdmin(row, encryptionKey)));
  return { items, total, page, pageSize, pages };
}

export async function getAdminDogReport(id: number, databaseInput?: D1Database) {
  const database = requireD1Binding(databaseInput);
  const row = await database.prepare(`SELECT ${await selectWithOptionalShortDescription(database, adminSelect)} FROM lost_found_dog_reports r LEFT JOIN managed_breeds b ON b.id = r.breed_id LEFT JOIN lost_found_dog_private_details p ON p.report_id = r.id WHERE r.id = ? LIMIT 1`).bind(id).first<ReportRow>();
  if (!row) return null;
  const { encryptionKey } = requirePiiKeys();
  return rowToAdmin(row, encryptionKey);
}

export async function getAdminDogReportCounts() {
  const database = requireD1Binding();
  const result = await database.prepare("SELECT status, COUNT(*) AS count FROM lost_found_dog_reports GROUP BY status").all<{ status: string; count: number }>();
  const counts = Object.fromEntries(LOST_FOUND_STATUSES.map((status) => [status, 0])) as Record<LostFoundStatus, number>;
  let total = 0;
  for (const row of result.results ?? []) {
    if (LOST_FOUND_STATUSES.includes(row.status as LostFoundStatus)) counts[row.status as LostFoundStatus] = Number(row.count || 0);
    total += Number(row.count || 0);
  }
  return { total, ...counts };
}

async function preparePrivatePii(clean: { contactName: string | null; contactPhone: string | null; contactEmail: string | null; internalNote: string }) {
  const { encryptionKey, hashKey } = requirePiiKeys();
  const normalizedPhone = clean.contactPhone ? normalizePhone(clean.contactPhone) : null;
  const normalizedEmail = clean.contactEmail ? normalizeEmail(clean.contactEmail) : null;
  const [contactNameEncrypted, contactPhoneEncrypted, contactPhoneHash, contactEmailEncrypted, contactEmailHash, privateNoteEncrypted] = await Promise.all([
    clean.contactName ? encryptPii(clean.contactName, encryptionKey) : Promise.resolve(null),
    clean.contactPhone ? encryptPii(clean.contactPhone, encryptionKey) : Promise.resolve(null),
    normalizedPhone ? hashPii(normalizedPhone, hashKey) : Promise.resolve(null),
    clean.contactEmail ? encryptPii(clean.contactEmail, encryptionKey) : Promise.resolve(null),
    normalizedEmail ? hashPii(normalizedEmail, hashKey) : Promise.resolve(null),
    clean.internalNote ? encryptPii(clean.internalNote, encryptionKey) : Promise.resolve(null),
  ]);
  return { contactNameEncrypted, contactPhoneEncrypted, contactPhoneHash, contactEmailEncrypted, contactEmailHash, privateNoteEncrypted };
}

function assertNoDuplicateMutation(input: ManagedDogReportInput) {
  if (input.duplicateOfId !== undefined || input.duplicateReason !== undefined) {
    throw new Error("Duplicitu označ samostatnou moderátorskou akciou.");
  }
}

export async function createAdminDogReport(input: ManagedDogReportInput, actor: string, databaseInput?: D1Database) {
  const database = requireD1Binding(databaseInput);
  if (input.status !== undefined && input.status !== "DRAFT") throw new Error("Nové hlásenie možno vytvoriť iba ako DRAFT.");
  assertNoDuplicateMutation(input);
  const clean = await cleanInput(database, { ...input, status: "DRAFT" });
  const privatePii = await preparePrivatePii(clean);
  const now = new Date().toISOString();
  const shortDescriptionReady = await hasShortDescriptionColumn(database);
  const publicContactsReady = await hasPublicContactColumns(database);
  if (!publicContactsReady && PUBLIC_CONTACT_COLUMNS.some((column) => (
    column === "public_phone" ? clean.publicPhone :
    column === "public_email" ? clean.publicEmail :
    column === "public_website_url" ? clean.publicWebsiteUrl :
    column === "public_facebook_url" ? clean.publicFacebookUrl : clean.publicInstagramUrl
  ))) throw new Error("Verejné kontakty možno uložiť až po migrácii 0165.");
  if (!shortDescriptionReady && clean.shortDescription)
    throw new Error("Krátky popis bude možné uložiť po databázovej migrácii 0162.");

  const reportInsert = database.prepare(`INSERT INTO lost_found_dog_reports (
    type,status,slug,dog_name,sex,breed_id,breed,breed_unknown,color,approximate_age,size,${shortDescriptionReady ? "short_description," : ""}description,distinguishing_marks,collar_description,chipped,
    main_image,main_image_key,thumbnail_display_json,detail_display_json,gallery_json,event_date,last_seen_date_time,region,district,city,location_description,public_latitude,public_longitude,public_location_precision,
    public_contact_note,${publicContactsReady ? "public_phone,public_email,public_website_url,public_facebook_url,public_instagram_url," : ""}source,source_url,search_text,duplicate_of_id,duplicate_reason,created_at,updated_at,published_at,expires_at,resolved_at,archived_at
  ) VALUES (${Array.from({ length: (shortDescriptionReady ? 42 : 41) + (publicContactsReady ? 5 : 0) }, () => "?").join(",")})`).bind(
    clean.type, "DRAFT", clean.slug, clean.dogName, clean.sex, clean.breedId, clean.breed, clean.breedUnknown ? 1 : 0, clean.color, clean.approximateAge, clean.size, ...(shortDescriptionReady ? [clean.shortDescription] : []), clean.description, clean.distinguishingMarks, clean.collarDescription, clean.chipped,
    clean.mainImage, clean.mainImageKey,
    clean.thumbnailImageDisplay ? JSON.stringify(clean.thumbnailImageDisplay) : null,
    clean.detailImageDisplay ? JSON.stringify(clean.detailImageDisplay) : null, JSON.stringify(clean.gallery), clean.eventDate, clean.lastSeenDateTime, clean.region, clean.district, clean.city, clean.locationDescription, clean.publicLatitude, clean.publicLongitude, clean.publicLocationPrecision,
    clean.publicContactNote,
    ...(publicContactsReady ? [clean.publicPhone, clean.publicEmail, clean.publicWebsiteUrl, clean.publicFacebookUrl, clean.publicInstagramUrl] : []),
    clean.source, clean.sourceUrl, clean.searchText, null, "", now, now, null, null, null, null
  );
  const privateInsert = database.prepare(`INSERT INTO lost_found_dog_private_details (
    report_id,contact_name_encrypted,contact_phone_encrypted,contact_phone_hash,contact_email_encrypted,contact_email_hash,private_note_encrypted,created_by,updated_by,created_at,updated_at
  ) VALUES (last_insert_rowid(),?,?,?,?,?,?,?,?,?,?)`).bind(
    privatePii.contactNameEncrypted,
    privatePii.contactPhoneEncrypted,
    privatePii.contactPhoneHash,
    privatePii.contactEmailEncrypted,
    privatePii.contactEmailHash,
    privatePii.privateNoteEncrypted,
    actor,
    actor,
    now,
    now,
  );
  // The canonical report and its existing private creator/PII row belong to one write.
  const [result] = await database.batch([reportInsert, privateInsert]);
  const reportId = Number(result.meta.last_row_id);
  return getAdminDogReport(reportId, database);
}

export async function transitionAdminDogReportStatus(
  id: number,
  nextStatus: LostFoundStatus,
  actor: string,
  expectedUpdatedAt: string,
  databaseInput?: D1Database,
  sourceEvidence?:{checkedAt:string;sourceUrl:string},
) {
  const database = requireD1Binding(databaseInput);
  const row = await database.prepare(`SELECT id,status,updated_at,published_at,expires_at,resolved_at,archived_at
    FROM lost_found_dog_reports WHERE id=? LIMIT 1`).bind(id).first<{
      id: number;
      status: LostFoundStatus;
      updated_at: string;
      published_at: string | null;
      expires_at: string | null;
      resolved_at: string | null;
      archived_at: string | null;
    }>();
  if (!row) return null;
  assertLostFoundStatusTransition(row.status, nextStatus);
  if (row.status === nextStatus) {
    return { id: Number(row.id), status: nextStatus, updatedAt: row.updated_at };
  }
  if (!expectedUpdatedAt || row.updated_at !== expectedUpdatedAt) throw new Error("lost_found_lifecycle_stale");

  const now = new Date().toISOString();
  const lifecycle = lifecycleFields(nextStatus, {
    publishedAt: row.published_at,
    expiresAt: row.expires_at,
    resolvedAt: row.resolved_at,
    archivedAt: row.archived_at,
  }, row.expires_at, now);
  const publicUpdate = database.prepare(`UPDATE lost_found_dog_reports
    SET status=?,updated_at=?,published_at=?,expires_at=?,resolved_at=?,archived_at=?
    WHERE id=? AND updated_at=?${sourceEvidence?" AND TRIM(COALESCE(source_url,''))=? AND EXISTS(SELECT 1 FROM help_source_checks WHERE entity_type='LOST_FOUND' AND entity_id=lost_found_dog_reports.id AND last_checked_at=? AND source_url=?)":""}`).bind(
      nextStatus,
      now,
      lifecycle.publishedAt,
      lifecycle.expiresAt,
      lifecycle.resolvedAt,
      lifecycle.archivedAt,
      id,
      expectedUpdatedAt,
      ...(sourceEvidence?[sourceEvidence.sourceUrl,sourceEvidence.checkedAt,sourceEvidence.sourceUrl]:[]),
    );
  const privateTouch = database.prepare(
    "UPDATE lost_found_dog_private_details SET updated_by=?,updated_at=? WHERE report_id=?"+
    (sourceEvidence?" AND EXISTS(SELECT 1 FROM lost_found_dog_reports WHERE id=? AND updated_at=? AND status=?)":""),
  ).bind(actor, now, id,...(sourceEvidence?[id,now,nextStatus]:[]));
  const [result] = await database.batch([publicUpdate,
    ...(sourceEvidence?[bulkPublicationGuardStatement(database,"lost-found",[id],false,now)]:[]),
    privateTouch]);
  const changes = Number(result.meta?.changes ?? 0);
  if (changes !== 1) throw new Error("lost_found_lifecycle_stale");
  return { id: Number(row.id), status: nextStatus, updatedAt: now };
}

/** Name-only quick edit. Keep the public search index in sync without
 * rewriting moderation, public-submission media, or encrypted private data. */
export async function updateAdminDogReportInlineName(
  id: number, dogName: string | null, expectedUpdatedAt: string,
  databaseInput?: D1Database,
  unifiedEditor?: string,
) {
  if (!Number.isSafeInteger(id) || id < 1 || !expectedUpdatedAt?.trim()) {
    throw new Error("Neplatné ID alebo verzia hlásenia.");
  }
  if (dogName !== null && (typeof dogName !== "string" || dogName.trim().length > 120)) {
    throw new Error("Meno psa môže mať najviac 120 znakov.");
  }
  const name = dogName?.trim() || null;
  const database = requireD1Binding(databaseInput);
  const before = await database.prepare(`SELECT id,type,status,dog_name,breed,color,description,
    distinguishing_marks,region,district,city,location_description,source,
    updated_at,duplicate_of_id FROM lost_found_dog_reports WHERE id=? LIMIT 1`)
    .bind(id).first<{
      id: number; type: string; status: string; dog_name: string | null;
      breed: string; color: string; description: string; distinguishing_marks: string;
      region: string; district: string; city: string; location_description: string;
      source: string; updated_at: string; duplicate_of_id: number | null;
    }>();
  if (!before) return null;
  if (before.updated_at !== expectedUpdatedAt || before.status === "ARCHIVED" ||
      before.duplicate_of_id !== null) {
    throw new Error("Hlásenie sa medzičasom zmenilo alebo ho nemožno upraviť. Obnov tabuľku.");
  }
  const searchText = normalizeSearch([
    before.type, name, before.breed, before.color, before.description,
    before.distinguishing_marks, before.region, before.district, before.city,
    before.location_description, before.source,
  ].filter(Boolean).join(" "));
  const revision=unifiedEditor?nextHelpV2Revision(expectedUpdatedAt):new Date().toISOString();
  const statement = database.prepare(`UPDATE lost_found_dog_reports
    SET dog_name=?,search_text=?,updated_at=?
    WHERE id=? AND updated_at=? AND status <> 'ARCHIVED'
      AND duplicate_of_id IS NULL RETURNING id`)
    .bind(name, searchText, revision, id, expectedUpdatedAt);
  const result=unifiedEditor
    ? (await commitLostFoundV2AdminEdit(database,statement,{id,expectedRevision:expectedUpdatedAt,nextRevision:revision,editor:unifiedEditor})).results?.[0] as {id:number}|undefined
    : await statement.first<{id:number}>();
  if (!result) throw new Error("Hlásenie sa medzitým zmenilo. Obnov tabuľku.");
  return result.id;
}

export async function updateAdminDogReport(id: number, input: ManagedDogReportInput, actor: string,
  unifiedExpectedRevision?:string,reviewOnSave=false) {
  if(reviewOnSave&&unifiedExpectedRevision===undefined)throw Error("REVIEW_ON_SAVE_REQUIRES_V2");
  const database = requireD1Binding();
  const existing = await getAdminDogReport(id);
  if (!existing) throw new Error("Hlásenie neexistuje.");
  if(unifiedExpectedRevision!==undefined && existing.updatedAt!==unifiedExpectedRevision)throw Error("LOST_FOUND_V2_REVISION_CHANGED");
  assertNoDuplicateMutation(input);
  if (input.status !== undefined && !LOST_FOUND_STATUSES.includes(input.status as LostFoundStatus)) throw new Error("Neplatný cieľový stav hlásenia.");
  const requestedStatus = (input.status ?? existing.status) as LostFoundStatus;
  assertLostFoundStatusTransition(existing.status, requestedStatus);
  // Omitted gallery means unchanged; an explicit [] removes all references.
  const clean = await cleanInput(database, {
    ...input, gallery: input.gallery === undefined ? existing.gallery : input.gallery,
    status: requestedStatus,
    eventDate: input.eventDate === undefined ? existing.eventDate : input.eventDate,
    lastSeenDateTime: input.lastSeenDateTime === undefined ? existing.lastSeenDateTime : input.lastSeenDateTime,
    expiresAt: input.expiresAt === undefined ? existing.expiresAt : input.expiresAt,
    // An unrelated Notion event must never silently clear Admin-approved public contacts.
    publicPhone: input.publicPhone ?? existing.publicPhone,
    publicEmail: input.publicEmail ?? existing.publicEmail,
    publicWebsiteUrl: input.publicWebsiteUrl ?? existing.publicWebsiteUrl,
    publicFacebookUrl: input.publicFacebookUrl ?? existing.publicFacebookUrl,
    publicInstagramUrl: input.publicInstagramUrl ?? existing.publicInstagramUrl,
  });
  const privatePii = await preparePrivatePii(clean);
  const now = unifiedExpectedRevision!==undefined?nextHelpV2Revision(unifiedExpectedRevision):new Date().toISOString();
  const shortDescriptionReady = await hasShortDescriptionColumn(database);
  if (!shortDescriptionReady && clean.shortDescription)
    throw new Error("Krátky popis bude možné uložiť po databázovej migrácii 0162.");
  const publicContactsReady = await hasPublicContactColumns(database);
  if (!publicContactsReady && [clean.publicPhone,clean.publicEmail,clean.publicWebsiteUrl,clean.publicFacebookUrl,clean.publicInstagramUrl].some(Boolean))
    throw new Error("Verejné kontakty možno uložiť až po migrácii 0165.");
  await assertProfilePublicationIdentity(database,"lost-found",existing.status,clean.status,clean,id);
  const lifecycle = lifecycleFields(clean.status, existing, clean.expiresAt, now);

  const publicUpdate = database.prepare(`UPDATE lost_found_dog_reports SET
    type=?,status=?,slug=?,dog_name=?,sex=?,breed_id=?,breed=?,breed_unknown=?,color=?,approximate_age=?,size=?,${shortDescriptionReady ? "short_description=?," : ""}description=?,distinguishing_marks=?,collar_description=?,chipped=?,
    main_image=?,main_image_key=?,thumbnail_display_json=?,detail_display_json=?,gallery_json=?,event_date=?,last_seen_date_time=?,region=?,district=?,city=?,location_description=?,public_latitude=?,public_longitude=?,public_location_precision=?,
    public_contact_note=?,${publicContactsReady ? "public_phone=?,public_email=?,public_website_url=?,public_facebook_url=?,public_instagram_url=?," : ""}source=?,source_url=?,search_text=?,duplicate_of_id=?,duplicate_reason=?,updated_at=?,published_at=?,expires_at=?,resolved_at=?,archived_at=? WHERE id=?${unifiedExpectedRevision!==undefined?" AND updated_at=?":""}`).bind(
    clean.type, clean.status, clean.slug, clean.dogName, clean.sex, clean.breedId, clean.breed, clean.breedUnknown ? 1 : 0, clean.color, clean.approximateAge, clean.size, ...(shortDescriptionReady ? [clean.shortDescription] : []), clean.description, clean.distinguishingMarks, clean.collarDescription, clean.chipped,
    clean.mainImage, clean.mainImageKey,
    JSON.stringify(input.thumbnailImageDisplay === undefined && clean.mainImage === existing.mainImage ? existing.thumbnailImageDisplay ?? null : clean.thumbnailImageDisplay ?? null),
    JSON.stringify(input.detailImageDisplay === undefined && clean.mainImage === existing.mainImage ? existing.detailImageDisplay ?? null : clean.detailImageDisplay ?? null), JSON.stringify(clean.gallery), clean.eventDate, clean.lastSeenDateTime, clean.region, clean.district, clean.city, clean.locationDescription, clean.publicLatitude, clean.publicLongitude, clean.publicLocationPrecision,
    clean.publicContactNote,
    ...(publicContactsReady ? [clean.publicPhone, clean.publicEmail, clean.publicWebsiteUrl, clean.publicFacebookUrl, clean.publicInstagramUrl] : []),
    clean.source, clean.sourceUrl, clean.searchText, existing.duplicateOfId, existing.duplicateReason,
    now, lifecycle.publishedAt, lifecycle.expiresAt, lifecycle.resolvedAt, lifecycle.archivedAt, id,
    ...(unifiedExpectedRevision!==undefined?[unifiedExpectedRevision]:[])
  );
  const privateUpsert = database.prepare(`INSERT INTO lost_found_dog_private_details (
    report_id,contact_name_encrypted,contact_phone_encrypted,contact_phone_hash,contact_email_encrypted,contact_email_hash,private_note_encrypted,created_by,updated_by,created_at,updated_at
  ) VALUES (?,?,?,?,?,?,?,?,?,?,?)
  ON CONFLICT(report_id) DO UPDATE SET
    contact_name_encrypted=excluded.contact_name_encrypted,
    contact_phone_encrypted=excluded.contact_phone_encrypted,
    contact_phone_hash=excluded.contact_phone_hash,
    contact_email_encrypted=excluded.contact_email_encrypted,
    contact_email_hash=excluded.contact_email_hash,
    private_note_encrypted=excluded.private_note_encrypted,
    updated_by=excluded.updated_by,
    updated_at=excluded.updated_at`).bind(
    id,
    privatePii.contactNameEncrypted,
    privatePii.contactPhoneEncrypted,
    privatePii.contactPhoneHash,
    privatePii.contactEmailEncrypted,
    privatePii.contactEmailHash,
    privatePii.privateNoteEncrypted,
    actor,
    actor,
    now,
    now,
  );
  if(unifiedExpectedRevision!==undefined)await commitLostFoundV2AdminEdit(database,publicUpdate,{
    id,expectedRevision:unifiedExpectedRevision,nextRevision:now,editor:actor,companionStatements:[...(reviewOnSave?reviewOnSaveStatements(database,{type:"LOST_FOUND",id,revision:now,actor}):[]),privateUpsert],
  });
  else await database.batch([publicUpdate, privateUpsert]);
  return getAdminDogReport(id);
}

export async function markAdminDogReportDuplicate(id: number, input: MarkDogReportDuplicateInput, actor: string) {
  const database = requireD1Binding();
  const existing = await getAdminDogReport(id);
  if (!existing) throw new Error("Hlásenie neexistuje.");
  const duplicateOfId = positiveInt(input.duplicateOfId);
  if (!duplicateOfId) throw new Error("Zadaj ID kanonického hlásenia pre duplicitu.");
  if (duplicateOfId === id) throw new Error("Hlásenie nemôže byť duplicitou samého seba.");
  const target = await database.prepare("SELECT id, type FROM lost_found_dog_reports WHERE id = ? LIMIT 1").bind(duplicateOfId).first<{ id: number; type: string }>();
  if (!target) throw new Error("Kanonické hlásenie pre duplicitu neexistuje.");
  if (target.type !== existing.type) throw new Error("Duplicitné hlásenia musia mať rovnaký typ LOST/FOUND.");
  assertLostFoundStatusTransition(existing.status, "ARCHIVED");

  const duplicateReason = cleanText(input.duplicateReason, 500);
  const now = new Date().toISOString();
  const lifecycle = lifecycleFields("ARCHIVED", existing, existing.expiresAt, now);
  const publicUpdate = database.prepare(`UPDATE lost_found_dog_reports SET status='ARCHIVED',duplicate_of_id=?,duplicate_reason=?,updated_at=?,published_at=?,expires_at=?,resolved_at=?,archived_at=? WHERE id=?`).bind(
    duplicateOfId, duplicateReason, now, lifecycle.publishedAt, lifecycle.expiresAt, lifecycle.resolvedAt, lifecycle.archivedAt, id
  );
  const privateTouch = database.prepare("UPDATE lost_found_dog_private_details SET updated_by = ?, updated_at = ? WHERE report_id = ?").bind(actor, now, id);
  await database.batch([publicUpdate, privateTouch]);
  return getAdminDogReport(id);
}

type LostFoundLifecycleSnapshot = Pick<AdminDogReport, "publishedAt" | "expiresAt" | "resolvedAt" | "archivedAt">;

function lifecycleFields(status: LostFoundStatus, existing: LostFoundLifecycleSnapshot | null, requestedExpiry: string | null, now: string) {
  const publicStatus = ["ACTIVE", "RESOLVED", "EXPIRED", "ARCHIVED"].includes(status);
  const publishedAt = publicStatus ? (existing?.publishedAt || now) : existing?.publishedAt || null;
  const expiresAt = status === "ACTIVE" ? (requestedExpiry || existing?.expiresAt || defaultLostFoundExpiresAt(new Date(now))) : (requestedExpiry || existing?.expiresAt || null);
  const resolvedAt = status === "RESOLVED" ? (existing?.resolvedAt || now) : null;
  const archivedAt = status === "ARCHIVED" ? (existing?.archivedAt || now) : null;
  return { publishedAt, expiresAt, resolvedAt, archivedAt };
}

function validCalendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

async function cleanInput(database: D1Database, input: ManagedDogReportInput) {
  const type = oneOf(input.type, dogReportTypes, "LOST") as DogReportType;
  const status = oneOf(input.status, LOST_FOUND_STATUSES, "DRAFT") as LostFoundStatus;
  const dogName = cleanNullable(input.dogName, 120);
  const eventDate = cleanText(input.eventDate, 10);
  const region = cleanText(input.region, 80);
  const district = cleanText(input.district, 120);
  const city = cleanText(input.city, 120);
  const shortDescription = cleanText(input.shortDescription, 500);
  const description = cleanText(input.description, 6000);
  const lastSeenDateTime = cleanIsoNullable(input.lastSeenDateTime);
  let slug = slugify(cleanText(input.slug, 100) || `${type === "LOST" ? "strateny" : "najdeny"}-${dogName || city || "pes"}-${eventDate || "hlasenie"}`);
  if (!slug) slug = `${type.toLowerCase()}-${Date.now()}`;

  // Missing event time, location and description must not prevent an owner-approved
  // publication. Invalid non-empty dates and privacy constraints still apply.
  if (eventDate && !validCalendarDate(eventDate)) throw new Error("Dátum udalosti nie je platný.");

  const breedUnknown = Boolean(input.breedUnknown);
  const breedId = breedUnknown ? null : positiveInt(input.breedId);
  let breed = breedUnknown ? "" : cleanText(input.breed, 160);
  if (breedId) {
    const linked = await database.prepare("SELECT id, name FROM managed_breeds WHERE id = ? AND status = 'published' LIMIT 1").bind(breedId).first<{ id: number; name: string }>();
    if (!linked) throw new Error("Vybrané plemeno nie je publikované v atlase.");
    breed = linked.name;
  }

  const publicLatitude = optionalNumber(input.publicLatitude);
  const publicLongitude = optionalNumber(input.publicLongitude);
  if ((publicLatitude === null) !== (publicLongitude === null)) throw new Error("Pre mapu zadaj obe približné súradnice alebo ani jednu.");
  if (publicLatitude !== null && (publicLatitude < -90 || publicLatitude > 90)) throw new Error("Neplatná zemepisná šírka.");
  if (publicLongitude !== null && (publicLongitude < -180 || publicLongitude > 180)) throw new Error("Neplatná zemepisná dĺžka.");

  const sourceUrl = cleanUrlNullable(input.sourceUrl);
  const mainImage = cleanImageNullable(input.mainImage);
  const gallery = (Array.isArray(input.gallery) ? input.gallery : []).map(cleanImageNullable).filter((item): item is string => Boolean(item)).slice(0, 8);
  const expiresAt = cleanIsoNullable(input.expiresAt);
  const contactPhone = cleanNullable(input.contactPhone, 80);
  if (contactPhone) {
    try { normalizePhone(contactPhone); } catch { throw new Error("Kontaktný telefón nemá platný formát."); }
  }
  const contactEmail = cleanNullable(input.contactEmail, 254);
  if (contactEmail && !/^\S+@\S+\.\S+$/.test(contactEmail)) throw new Error("Kontaktný e-mail nemá platný formát.");
  // Explicit public fields are editorially approved; never derive them from private PII.
  const publicPhone = cleanText(input.publicPhone, 80);
  if (publicPhone) {
    try { normalizePhone(publicPhone); } catch { throw new Error("Verejný telefón nemá platný formát."); }
  }
  const publicEmail = cleanText(input.publicEmail, 254);
  if (publicEmail && !/^\S+@\S+\.\S+$/.test(publicEmail))
    throw new Error("Verejný e-mail nemá platný formát.");
  const publicWebsiteUrl = cleanUrlNullable(input.publicWebsiteUrl) ?? "";
  const publicFacebookUrl = cleanUrlNullable(input.publicFacebookUrl) ?? "";
  const publicInstagramUrl = cleanUrlNullable(input.publicInstagramUrl) ?? "";

  const cleaned = {
    type, status, slug, dogName,
    sex: oneOf(input.sex, dogSexes, "UNKNOWN") as DogSex,
    breedId, breed, breedUnknown,
    color: cleanText(input.color, 160), approximateAge: cleanText(input.approximateAge, 120),
    size: oneOf(input.size, dogSizes, "UNKNOWN") as DogSize,
    shortDescription, description, distinguishingMarks: cleanText(input.distinguishingMarks, 1200), collarDescription: cleanText(input.collarDescription, 700),
    chipped: oneOf(input.chipped, chipStates, "UNKNOWN") as ChipState,
    mainImage, mainImageKey: cleanNullable(input.mainImageKey, 500),
    thumbnailImageDisplay: normalizeImageDisplayConfig(input.thumbnailImageDisplay, "thumbnail"),
    detailImageDisplay: normalizeImageDisplayConfig(input.detailImageDisplay, "detail"), gallery,
    eventDate, lastSeenDateTime, region, district, city, locationDescription: cleanText(input.locationDescription, 1000),
    publicLatitude, publicLongitude, publicLocationPrecision: oneOf(input.publicLocationPrecision, publicLocationPrecisions, "MUNICIPALITY") as PublicLocationPrecision,
    contactName: cleanNullable(input.contactName, 160), contactPhone, contactEmail,
    publicContactNote: cleanText(input.publicContactNote, 800),
    publicPhone,publicEmail,publicWebsiteUrl,publicFacebookUrl,publicInstagramUrl,
    source: cleanText(input.source, 160) || "EDITORIAL", sourceUrl,
    expiresAt, internalNote: cleanText(input.internalNote, 4000),
  };
  return { ...cleaned, searchText: normalizeSearch([type, dogName, breed, cleaned.color, cleaned.shortDescription, cleaned.description, cleaned.distinguishingMarks, region, district, city, cleaned.locationDescription, cleaned.source].filter(Boolean).join(" ")) };
}

function normalizeSearch(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}
function slugify(value: string) { return normalizeSearch(value).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 100); }
function cleanText(value: unknown, max: number) { return typeof value === "string" ? value.trim().slice(0, max) : ""; }
function cleanNullable(value: unknown, max: number) { const text = cleanText(value, max); return text || null; }
function positiveInt(value: unknown) { const parsed = Number(value); return Number.isInteger(parsed) && parsed > 0 ? parsed : null; }
function optionalNumber(value: unknown) { if (value === null || value === undefined || value === "") return null; const parsed = Number(value); return Number.isFinite(parsed) ? parsed : null; }
function cleanIsoNullable(value: unknown) { const text = cleanText(value, 50); if (!text) return null; const date = new Date(text); if (Number.isNaN(date.getTime())) throw new Error("Neplatný dátum alebo čas."); return date.toISOString(); }
function cleanUrlNullable(value: unknown) { const text = cleanText(value, 1000); if (!text) return null; try { const url = new URL(text); if (!["http:", "https:"].includes(url.protocol)) throw new Error(); return url.toString(); } catch { throw new Error("Odkaz zdroja musí byť platná HTTP/HTTPS adresa."); } }
function cleanImageNullable(value: unknown) { const text = cleanText(value, 1000); if (!text) return null; if (text.startsWith("/media/") || text.startsWith("/images/")) return text; try { const url = new URL(text); if (["http:", "https:"].includes(url.protocol)) return url.toString(); } catch {} throw new Error("Obrázok musí byť interná /media/ adresa alebo platná HTTP/HTTPS URL."); }

/** V2 inbound writes only a single validated public cell and its necessary
 * dependent SQL fields. Never reads or decrypts lost_found_dog_private_details,
 * invokes moderation, changes publication, or modifies public contact approval. */
export async function updateLostFoundV2NotionField(input:{
  database:D1Database;id:number;pageId:string;field:string;value:unknown;revision:string;reservation?:FieldReservation;media?:VerifiedProfileMedia;
}) {
  const {database,id,pageId,field,value,revision}=input;
  const authority=helpAuthorityWriteGuard(input.reservation,"lost-found",id,pageId,field);
  if(!isLostFoundV2Field(field)||typeof value!=="string")throw Error("LOST_FOUND_V2_PROTECTED_FIELD");
  const row=await database.prepare("SELECT type,status,slug,breed_id,breed_unknown,source,main_image_key,duplicate_of_id,updated_at,"+
    "dog_name,breed,color,short_description,description,distinguishing_marks,region,district,city,location_description "+
    "FROM lost_found_dog_reports WHERE id=? AND updated_at=?").bind(id,revision).first<{
      type:string;status:string;slug:string;breed_id:number|null;breed_unknown:number;source:string;main_image_key:string|null;
      duplicate_of_id:number|null;updated_at:string;dog_name:string|null;breed:string;color:string;short_description:string;description:string;
      distinguishing_marks:string;region:string;district:string;city:string;location_description:string;
    }>();
  if(!row||row.status==="ARCHIVED"||row.duplicate_of_id!==null)throw Error("LOST_FOUND_V2_REVISION_CHANGED");
  // The moderation pipeline exclusively owns public-submission media and
  // provenance. Never replace an unapproved/quarantined photo from Notion.
  if(field==="Hlavný obrázok"&&(row.source==="Používateľské hlásenie"||row.main_image_key?.startsWith("safe/")))
    throw Error("LOST_FOUND_V2_MODERATION_MEDIA_LOCKED");
  const [column,key]=LOST_FOUND_V2_FIELDS[field];
  const patch:ManagedDogReportInput={type:row.type,status:row.status,slug:row.slug,source:row.source};
  if(field==="Plemeno"){
    const matches=await database.prepare("SELECT id,name FROM managed_breeds WHERE status='published' AND lower(trim(name))=lower(trim(?)) ORDER BY id LIMIT 2")
      .bind(value).all<{id:number;name:string}>();
    if(matches.results.length>1||(!matches.results.length&&(input.reservation?.profileAuthority?Boolean(value.trim()):row.breed_id!==null)))throw Error("LOST_FOUND_V2_BREED_AMBIGUOUS");
    patch.breedId=matches.results[0]?.id??null;patch.breed=value;patch.breedUnknown=!value;
  }else if(field==="Hlavný obrázok"){
    patch.mainImage=input.reservation?.profileAuthority?requireProfileMediaProof("lost-found",value,input.media).url:value.startsWith("https://psipedia.sk/")?value.slice("https://psipedia.sk".length):value;
    if(patch.mainImage?.startsWith("/media/safe/"))throw Error("LOST_FOUND_V2_MODERATION_MEDIA_LOCKED");
  }else Object.assign(patch,{[key]:value});
  const clean=await cleanInput(database,patch);
  const desired=clean[key];
  const expected=field==="Hlavný obrázok"&&input.reservation?.profileAuthority?profileMediaCanonicalValue(requireProfileMediaProof("lost-found",value,input.media)):value;
  if(lostFoundV2Value(field,desired)!==expected)throw Error("LOST_FOUND_V2_NORMALIZATION_REVIEW");
  const columns:string[]=[column];const values:unknown[]=[desired];
  if(field==="Plemeno"){columns.push("breed_id","breed_unknown");values.push(clean.breedId,clean.breedUnknown?1:0);}
  if(field==="Hlavný obrázok"){columns.push("main_image_key","thumbnail_display_json","detail_display_json");values.push(input.reservation?.profileAuthority?requireProfileMediaProof("lost-found",value,input.media).key:null,null,null);}
  const searchFields=["type","dog_name","breed","color","short_description","description","distinguishing_marks","region","district","city","location_description","source"] as const;
  if((searchFields as readonly string[]).includes(column)){
    columns.push("search_text");
    values.push(normalizeSearch(searchFields.map(name=>name===column?desired:row[name]).filter(Boolean).join(" ")));
  }
  columns.push("updated_at");values.push(nextHelpV2Revision(revision));
  const relationGuard=field==="Plemeno"&&clean.breedId!==null
    ?" AND EXISTS(SELECT 1 FROM managed_breeds WHERE id=? AND status='published' AND name=?)":"";
  const result=await database.prepare("UPDATE lost_found_dog_reports SET "+columns.map(c=>c+"=?").join(",")+
    " WHERE id=? AND updated_at=? AND status<>'ARCHIVED' AND duplicate_of_id IS NULL "+
    "AND NOT EXISTS(SELECT 1 FROM admin_entity_reviews WHERE entity_type='LOST_FOUND' AND entity_id=lost_found_dog_reports.id) "+
    "AND NOT "+partnerReviewOwnerSql("LOST_FOUND","lost_found_dog_reports.id")+" "+
    "AND NOT EXISTS(SELECT 1 FROM admin_record_tombstones WHERE kind='lost-found' AND record_id=lost_found_dog_reports.id) "+
    "AND EXISTS(SELECT 1 FROM notion_agenda_sync WHERE agenda='lost-found' AND entity_id=lost_found_dog_reports.id AND notion_page_id=?)"+
    relationGuard+authority.sql).bind(...values,id,revision,pageId,...(relationGuard?[clean.breedId,clean.breed]:[]),...authority.params).run();
  if(result.meta.changes!==1)throw Error("LOST_FOUND_V2_WRITE_CONFLICT");
}
