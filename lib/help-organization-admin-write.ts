import { assertSavedProfilePublicationIdentity, publicationV3Enabled, bulkPublicationGuardStatement } from "./publication-readiness-v3.ts";
import { planCombinedOrganizationAddress } from "./organization-location-admin-write.ts";
import { listOrganizationLocationsAdmin } from "./organization-location-admin-store.ts";
import { reviewOnSaveStatements } from "./admin-review-on-save.ts";
import { env } from "cloudflare:workers";
import { commitOrganizationAdminEdit, nextOrganizationEditRevision } from "./notion-organization-admin-receipts.ts";
import type { AdoptionD1Database } from "./adoption-store.ts";
import { parseOrganizationAdminInput, type OrganizationAdminInput } from "./help-organization-admin-input.ts";
import { getOrganizationPublicationAdminById } from "./help-organization-admin-store.ts";
import type { OrganizationPublicationPreflight } from "./help-organization-publication.ts";
import { ensureResourceForHelpOrganization } from "./canonical-resource.ts";
import { reconcileGeoAfterSourceMutation } from "./geo-store.ts";
import type { ShelterInlineValues } from "./help-organization-inline-edit.ts";

type RuntimeBindings = { DB?: AdoptionD1Database };
type RunResult = { meta?: { changes?: number; last_row_id?: number }; changes?: number };

export type OrganizationPublicationAction = "publish" | "unpublish" | "archive" | "restore";

function requireD1Binding(database?: AdoptionD1Database) {
  const bound = (env as unknown as RuntimeBindings).DB;
  const resolved = database ?? (bound && typeof bound.prepare === "function" ? bound : null);
  if (!resolved) throw new Error("Databáza organizácií zatiaľ nie je pripojená.");
  return resolved;
}

export class OrganizationConcurrentEditError extends Error {
  constructor() {
    super("Organizácia bola medzitým zmenená. Obnov stránku a skontroluj aktuálny stav pred ďalšou zmenou.");
    this.name = "OrganizationConcurrentEditError";
  }
}

export class OrganizationSlugConflictError extends Error {
  constructor() {
    super("Organizácia s týmto slugom už existuje.");
    this.name = "OrganizationSlugConflictError";
  }
}

export class OrganizationPublicationBlockedError extends Error {
  preflight: OrganizationPublicationPreflight;

  constructor(preflight: OrganizationPublicationPreflight) {
    super("Organizácia nespĺňa publication preflight.");
    this.name = "OrganizationPublicationBlockedError";
    this.preflight = preflight;
  }
}

export class OrganizationPublicationTransitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OrganizationPublicationTransitionError";
  }
}

function isUniqueSlugError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /unique|constraint/i.test(message) && /help_organizations.*slug|slug/i.test(message);
}

export function isOrganizationPublicationConflict(error: unknown) {
  return error instanceof OrganizationConcurrentEditError
    || error instanceof OrganizationPublicationBlockedError
    || error instanceof OrganizationPublicationTransitionError;
}

export function isOrganizationAdminWriteConflict(error: unknown) {
  return error instanceof OrganizationConcurrentEditError
    || error instanceof OrganizationSlugConflictError
    || error instanceof OrganizationPublicationTransitionError;
}

async function reconcileOrganizationLocationsGeo(
  organizationId: number,
  actorRef: string,
  database: AdoptionD1Database,
) {
  const rows = await database.prepare(
    "SELECT id FROM organization_locations WHERE organization_id = ? ORDER BY sort_order ASC, id ASC",
  ).bind(organizationId).all<{ id: number }>();
  for (const row of rows.results) {
    await reconcileGeoAfterSourceMutation({
      targetType: "ORGANIZATION_LOCATION",
      targetId: Number(row.id),
      actorRef,
      actorType: "ADMIN",
    }, database);
  }
}

export function buildOrganizationCreateStatement(
  database: AdoptionD1Database,
  input: OrganizationAdminInput,
  editorEmail: string,
  timestamp: string,
  guard?: { submissionId: string; actorRef: string },
) {
  const columns = `name, slug, legal_name, registration_number, type, status,
    short_description, description, public_email, public_phone,
    website_url, facebook_url, instagram_url,
    address, city, district, region, country_code,
    image_url, image_key, thumbnail_display_json, detail_display_json, directory_profile_id, import_key, source_url,
    source_data_json, seo_json, published_at, last_verified_at, archived_at,
    created_at, updated_at, created_by, updated_by`;
  const values = [
    input.name, input.slug, input.legalName, input.registrationNumber, input.type,
    input.shortDescription, input.description, input.publicEmail, input.publicPhone,
    input.websiteUrl, input.facebookUrl, input.instagramUrl,
    "", "", "", "", "SK",
    input.imageUrl, input.imageKey, input.thumbnailImageDisplay ? JSON.stringify(input.thumbnailImageDisplay) : null, input.detailImageDisplay ? JSON.stringify(input.detailImageDisplay) : null, null, null, input.sourceUrl,
    "{}", "{}", null, null, null,
    timestamp, timestamp, editorEmail, editorEmail,
  ];
  if (!guard) {
    return database.prepare(`INSERT INTO help_organizations (${columns})
      VALUES (?, ?, ?, ?, ?, 'DRAFT', ${Array.from({ length: values.length - 5 }, () => '?').join(', ')})`).bind(...values);
  }
  return database.prepare(`INSERT INTO help_organizations (${columns})
    SELECT ?, ?, ?, ?, ?, 'DRAFT', ${Array.from({ length: values.length - 5 }, () => '?').join(', ')}
    WHERE EXISTS(
      SELECT 1 FROM moderation_submissions
      WHERE id=? AND status='APPROVED' AND reviewed_at=? AND reviewed_by=?
    )`).bind(...values, guard.submissionId, timestamp, guard.actorRef);
}

export async function createOrganizationFromAdmin(
  payload: unknown,
  editorEmail: string,
  database?: AdoptionD1Database,
  now = new Date(),
) {
  const input = parseOrganizationAdminInput(payload);
  const db = requireD1Binding(database);
  const timestamp = now.toISOString();
  try {
    const result = await buildOrganizationCreateStatement(db, input, editorEmail, timestamp).run() as RunResult;
    const id = Number(result.meta?.last_row_id ?? 0);
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Databáza nevrátila ID novej organizácie.");
    await ensureResourceForHelpOrganization(id, db, now);
    return getOrganizationPublicationAdminById(id, db);
  } catch (error) {
    if (isUniqueSlugError(error)) throw new OrganizationSlugConflictError();
    throw error;
  }
}

export async function updateOrganizationFromAdmin(
  id: number,
  payload: unknown,
  editorEmail: string,
  expectedUpdatedAt: string,
  database?: AdoptionD1Database,
  now = new Date(),
  recordUnifiedReceipt = false,
  reviewOnSave=false,
  combinedAddress?:unknown,
) {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  if (!expectedUpdatedAt?.trim()) throw new OrganizationConcurrentEditError();
  const input: OrganizationAdminInput = parseOrganizationAdminInput(payload);
  const db = requireD1Binding(database);
  const existing = await getOrganizationPublicationAdminById(id, db);
  if (!existing) return null;
  if (existing.updatedAt !== expectedUpdatedAt) throw new OrganizationConcurrentEditError();
  if (existing.status === "ARCHIVED" || existing.archivedAt) {
    throw new OrganizationPublicationTransitionError("Archivovaná organizácia je iba na čítanie. Najprv ju obnov do konceptu.");
  }
  const timestamp = recordUnifiedReceipt ? nextOrganizationEditRevision(expectedUpdatedAt, now) : now.toISOString();
  try {
    const atomicDb=db as unknown as D1Database;
    const addressPlan=combinedAddress===undefined?null:await planCombinedOrganizationAddress(atomicDb,id,combinedAddress);
    const statement = db.prepare(`
      UPDATE help_organizations
      SET name = ?, slug = ?, legal_name = ?, registration_number = ?, type = ?,
        short_description = ?, description = ?, public_email = ?, public_phone = ?,
        website_url = ?, facebook_url = ?, instagram_url = ?,
        image_url = ?, image_key = ?, thumbnail_display_json = ?, detail_display_json = ?, source_url = ?,
        updated_at = ?, updated_by = ?
      WHERE id = ? AND updated_at = ? AND archived_at IS NULL
    `).bind(
      input.name, input.slug, input.legalName, input.registrationNumber, input.type,
      input.shortDescription, input.description, input.publicEmail, input.publicPhone,
      input.websiteUrl, input.facebookUrl, input.instagramUrl,
      input.imageUrl, input.imageKey,
      JSON.stringify(input.imageUrl === existing.imageUrl && !(payload && typeof payload === 'object' && 'thumbnailImageDisplay' in payload) ? existing.thumbnailImageDisplay ?? null : input.thumbnailImageDisplay ?? null),
      JSON.stringify(input.imageUrl === existing.imageUrl && !(payload && typeof payload === 'object' && 'detailImageDisplay' in payload) ? existing.detailImageDisplay ?? null : input.detailImageDisplay ?? null),
      input.sourceUrl,
      timestamp, editorEmail, id, expectedUpdatedAt,
    );
    const companions=[...(reviewOnSave?reviewOnSaveStatements(atomicDb,{type:"ORGANIZATION",id,revision:timestamp,actor:editorEmail}):[]),...(addressPlan?.statements??[])];
    const result = (companions.length
      ? (await atomicDb.batch([statement as unknown as D1PreparedStatement,
        atomicDb.prepare("SELECT CASE WHEN changes()=1 THEN 1 ELSE json_extract('ORGANIZATION_ADDRESS_CAS_FAILED','
    const changes = Number(result.meta?.changes ?? result.changes ?? 0);
    if (changes !== 1) throw new OrganizationConcurrentEditError();
    const item=await getOrganizationPublicationAdminById(id, db);
    if(!addressPlan||!item)return item;
    const locations=await listOrganizationLocationsAdmin(id,db);
    const location=addressPlan.locationId===null?locations[0]:locations.find(row=>row.id===addressPlan.locationId);
    let addressGeoPending=false;
    if(location){
      try{await reconcileGeoAfterSourceMutation({targetType:"ORGANIZATION_LOCATION",targetId:location.id,actorRef:editorEmail,actorType:"ADMIN",expectedGeoRevision:addressPlan.geoRevision},atomicDb);}
      catch(error){addressGeoPending=true;console.warn("ORGANIZATION_ADDRESS_GEO_PENDING",{id,locationId:location.id,code:error instanceof Error?error.message:"UNKNOWN"});}
    }else addressGeoPending=true;
    return {...item,combinedLocation:location??null,addressGeoPending};
  } catch (error) {
    if(error instanceof Error&&/ORGANIZATION_(?:ADDRESS|V2_ADMIN)_CAS_FAILED|malformed JSON/.test(error.message))throw new OrganizationConcurrentEditError();
    if (isUniqueSlugError(error)) throw new OrganizationSlugConflictError();
    throw error;
  }
}

/** Atomic narrow update for the shelter grid. No slug, type, address, media,
 * publication state or other legacy fields are rewritten or revalidated. */
export async function updateShelterInlineFieldsFromAdmin(
  id: number,
  changes: ShelterInlineValues,
  editorEmail: string,
  expectedUpdatedAt: string,
  database?: AdoptionD1Database,
  now = new Date(),
  recordUnifiedReceipt = false,
) {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  if (!expectedUpdatedAt?.trim()) throw new OrganizationConcurrentEditError();
  const db = requireD1Binding(database);
  const current = await getOrganizationPublicationAdminById(id, db);
  if (!current) return null;
  if (current.updatedAt !== expectedUpdatedAt) throw new OrganizationConcurrentEditError();
  if (current.type !== "SHELTER" || current.status === "ARCHIVED" || current.archivedAt) {
    throw new OrganizationPublicationTransitionError("Tento záznam nie je upraviteľný v tabuľke útulkov.");
  }
  const timestamp = recordUnifiedReceipt ? nextOrganizationEditRevision(expectedUpdatedAt, now) : now.toISOString();
  const statement = db.prepare(`
    UPDATE help_organizations
    SET name=?, short_description=?, public_email=?, public_phone=?, website_url=?,
      updated_at=?, updated_by=?
    WHERE id=? AND updated_at=? AND type='SHELTER'
      AND status IN ('DRAFT','PUBLISHED') AND archived_at IS NULL
  `).bind(
    changes.name, changes.shortDescription, changes.publicEmail, changes.publicPhone, changes.websiteUrl,
    timestamp, editorEmail, id, expectedUpdatedAt,
  );
  const result = (recordUnifiedReceipt ? await commitOrganizationAdminEdit(db, statement, {
    id, expectedRevision: expectedUpdatedAt, nextRevision: timestamp, editor: editorEmail,
  }) : await statement.run()) as RunResult;
  if (Number(result.meta?.changes ?? result.changes ?? 0) !== 1) {
    throw new OrganizationConcurrentEditError();
  }
  return getOrganizationPublicationAdminById(id, db);
}

/** Narrow summary update used by the organization admin list, without
 * rewriting contact fields, media, locality, type, slug or lifecycle. */
export async function updateOrganizationInlineSummaryFromAdmin(
  id: number,
  changes: { name: string; shortDescription: string },
  editorEmail: string,
  expectedUpdatedAt: string,
  database?: AdoptionD1Database,
  recordUnifiedReceipt = false,
) {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  if (!expectedUpdatedAt?.trim()) throw new OrganizationConcurrentEditError();
  const db = requireD1Binding(database);
  const current = await getOrganizationPublicationAdminById(id, db);
  if (!current) return null;
  if (current.updatedAt !== expectedUpdatedAt) throw new OrganizationConcurrentEditError();
  if (current.status === "ARCHIVED" || current.archivedAt) {
    throw new OrganizationPublicationTransitionError("Archivovanú organizáciu nemožno upravovať.");
  }
  const timestamp = recordUnifiedReceipt ? nextOrganizationEditRevision(expectedUpdatedAt, new Date()) : new Date().toISOString();
  const statement = db.prepare(`UPDATE help_organizations
    SET name=?, short_description=?, updated_at=?, updated_by=?
    WHERE id=? AND updated_at=? AND status IN ('DRAFT','PUBLISHED')
      AND archived_at IS NULL`
  ).bind(changes.name, changes.shortDescription, timestamp, editorEmail, id, expectedUpdatedAt);
  const result = (recordUnifiedReceipt ? await commitOrganizationAdminEdit(db, statement, {
    id, expectedRevision: expectedUpdatedAt, nextRevision: timestamp, editor: editorEmail,
  }) : await statement.run()) as RunResult;
  if (Number(result.meta?.changes ?? result.changes ?? 0) !== 1) {
    throw new OrganizationConcurrentEditError();
  }
  return getOrganizationPublicationAdminById(id, db);
}

export async function changeOrganizationPublicationFromAdmin(
  id: number,
  action: OrganizationPublicationAction,
  editorEmail: string,
  expectedUpdatedAt: string,
  database?: AdoptionD1Database,
  now = new Date(),
) {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  if (!expectedUpdatedAt?.trim()) throw new OrganizationConcurrentEditError();
  const db = requireD1Binding(database);
  const existing = await getOrganizationPublicationAdminById(id, db);
  if (!existing) return null;
  if (existing.updatedAt !== expectedUpdatedAt) throw new OrganizationConcurrentEditError();

  const updatedAt = now.toISOString();
  let statement:ReturnType<typeof db.prepare>;

  if (action === "publish") {
    if (existing.status !== "DRAFT") {
      throw new OrganizationPublicationTransitionError("Publikovať možno iba organizáciu v stave DRAFT.");
    }
    if (!existing.preflight.ready) throw new OrganizationPublicationBlockedError(existing.preflight);
    await assertSavedProfilePublicationIdentity(db as unknown as D1Database,"organizations",id);
    statement = db.prepare(`
      UPDATE help_organizations
      SET status = 'PUBLISHED', published_at = ?, updated_at = ?, updated_by = ?
      WHERE id = ? AND updated_at = ? AND status = 'DRAFT' AND archived_at IS NULL
    `).bind(updatedAt, updatedAt, editorEmail, id, expectedUpdatedAt);
  } else if (action === "unpublish") {
    if (existing.status !== "PUBLISHED") {
      throw new OrganizationPublicationTransitionError("Do konceptu možno presunúť iba publikovanú organizáciu.");
    }
    statement = db.prepare(`
      UPDATE help_organizations
      SET status = 'DRAFT', published_at = NULL, updated_at = ?, updated_by = ?
      WHERE id = ? AND updated_at = ? AND status = 'PUBLISHED' AND archived_at IS NULL
    `).bind(updatedAt, editorEmail, id, expectedUpdatedAt);
  } else if (action === "archive") {
    if (existing.status === "ARCHIVED" || existing.archivedAt) {
      throw new OrganizationPublicationTransitionError("Organizácia už je archivovaná.");
    }
    statement = db.prepare(`
      UPDATE help_organizations
      SET status = 'ARCHIVED', published_at = NULL, archived_at = ?, updated_at = ?, updated_by = ?
      WHERE id = ? AND updated_at = ? AND status IN ('DRAFT', 'PUBLISHED') AND archived_at IS NULL
    `).bind(updatedAt, updatedAt, editorEmail, id, expectedUpdatedAt);
  } else {
    if (existing.status !== "ARCHIVED" || !existing.archivedAt) {
      throw new OrganizationPublicationTransitionError("Obnoviť možno iba archivovanú organizáciu.");
    }
    statement = db.prepare(`
      UPDATE help_organizations
      SET status = 'DRAFT', published_at = NULL, archived_at = NULL, updated_at = ?, updated_by = ?
      WHERE id = ? AND updated_at = ? AND status = 'ARCHIVED' AND archived_at IS NOT NULL
    `).bind(updatedAt, editorEmail, id, expectedUpdatedAt);
  }

  const d1=db as unknown as D1Database;
  const result=(publicationV3Enabled()
    ?(await d1.batch([statement as unknown as D1PreparedStatement,bulkPublicationGuardStatement(d1,"organizations",[id],action==="publish",updatedAt)]))[0]
    :await statement.run()) as RunResult;
  const changes = Number(result.meta?.changes ?? result.changes ?? 0);
  if (changes !== 1) throw new OrganizationConcurrentEditError();
  await reconcileOrganizationLocationsGeo(id, editorEmail, db);
  return getOrganizationPublicationAdminById(id, db);
}
) END"),
        ...companions]))[0]
      : await statement.run()) as RunResult;
    const changes = Number(result.meta?.changes ?? result.changes ?? 0);
    if (changes !== 1) throw new OrganizationConcurrentEditError();
    const item=await getOrganizationPublicationAdminById(id, db);
    if(!addressPlan||!item)return item;
    const locations=await listOrganizationLocationsAdmin(id,db);
    const location=addressPlan.locationId===null?locations[0]:locations.find(row=>row.id===addressPlan.locationId);
    let addressGeoPending=false;
    if(location){
      try{await reconcileGeoAfterSourceMutation({targetType:"ORGANIZATION_LOCATION",targetId:location.id,actorRef:editorEmail,actorType:"ADMIN",expectedGeoRevision:addressPlan.geoRevision},atomicDb);}
      catch(error){addressGeoPending=true;console.warn("ORGANIZATION_ADDRESS_GEO_PENDING",{id,locationId:location.id,code:error instanceof Error?error.message:"UNKNOWN"});}
    }else addressGeoPending=true;
    return {...item,combinedLocation:location??null,addressGeoPending};
  } catch (error) {
    if(error instanceof Error&&/ORGANIZATION_(?:ADDRESS|V2_ADMIN)_CAS_FAILED|malformed JSON/.test(error.message))throw new OrganizationConcurrentEditError();
    if (isUniqueSlugError(error)) throw new OrganizationSlugConflictError();
    throw error;
  }
}

/** Atomic narrow update for the shelter grid. No slug, type, address, media,
 * publication state or other legacy fields are rewritten or revalidated. */
export async function updateShelterInlineFieldsFromAdmin(
  id: number,
  changes: ShelterInlineValues,
  editorEmail: string,
  expectedUpdatedAt: string,
  database?: AdoptionD1Database,
  now = new Date(),
  recordUnifiedReceipt = false,
) {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  if (!expectedUpdatedAt?.trim()) throw new OrganizationConcurrentEditError();
  const db = requireD1Binding(database);
  const current = await getOrganizationPublicationAdminById(id, db);
  if (!current) return null;
  if (current.updatedAt !== expectedUpdatedAt) throw new OrganizationConcurrentEditError();
  if (current.type !== "SHELTER" || current.status === "ARCHIVED" || current.archivedAt) {
    throw new OrganizationPublicationTransitionError("Tento záznam nie je upraviteľný v tabuľke útulkov.");
  }
  const timestamp = recordUnifiedReceipt ? nextOrganizationEditRevision(expectedUpdatedAt, now) : now.toISOString();
  const statement = db.prepare(`
    UPDATE help_organizations
    SET name=?, short_description=?, public_email=?, public_phone=?, website_url=?,
      updated_at=?, updated_by=?
    WHERE id=? AND updated_at=? AND type='SHELTER'
      AND status IN ('DRAFT','PUBLISHED') AND archived_at IS NULL
  `).bind(
    changes.name, changes.shortDescription, changes.publicEmail, changes.publicPhone, changes.websiteUrl,
    timestamp, editorEmail, id, expectedUpdatedAt,
  );
  const result = (recordUnifiedReceipt ? await commitOrganizationAdminEdit(db, statement, {
    id, expectedRevision: expectedUpdatedAt, nextRevision: timestamp, editor: editorEmail,
  }) : await statement.run()) as RunResult;
  if (Number(result.meta?.changes ?? result.changes ?? 0) !== 1) {
    throw new OrganizationConcurrentEditError();
  }
  return getOrganizationPublicationAdminById(id, db);
}

/** Narrow summary update used by the organization admin list, without
 * rewriting contact fields, media, locality, type, slug or lifecycle. */
export async function updateOrganizationInlineSummaryFromAdmin(
  id: number,
  changes: { name: string; shortDescription: string },
  editorEmail: string,
  expectedUpdatedAt: string,
  database?: AdoptionD1Database,
  recordUnifiedReceipt = false,
) {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  if (!expectedUpdatedAt?.trim()) throw new OrganizationConcurrentEditError();
  const db = requireD1Binding(database);
  const current = await getOrganizationPublicationAdminById(id, db);
  if (!current) return null;
  if (current.updatedAt !== expectedUpdatedAt) throw new OrganizationConcurrentEditError();
  if (current.status === "ARCHIVED" || current.archivedAt) {
    throw new OrganizationPublicationTransitionError("Archivovanú organizáciu nemožno upravovať.");
  }
  const timestamp = recordUnifiedReceipt ? nextOrganizationEditRevision(expectedUpdatedAt, new Date()) : new Date().toISOString();
  const statement = db.prepare(`UPDATE help_organizations
    SET name=?, short_description=?, updated_at=?, updated_by=?
    WHERE id=? AND updated_at=? AND status IN ('DRAFT','PUBLISHED')
      AND archived_at IS NULL`
  ).bind(changes.name, changes.shortDescription, timestamp, editorEmail, id, expectedUpdatedAt);
  const result = (recordUnifiedReceipt ? await commitOrganizationAdminEdit(db, statement, {
    id, expectedRevision: expectedUpdatedAt, nextRevision: timestamp, editor: editorEmail,
  }) : await statement.run()) as RunResult;
  if (Number(result.meta?.changes ?? result.changes ?? 0) !== 1) {
    throw new OrganizationConcurrentEditError();
  }
  return getOrganizationPublicationAdminById(id, db);
}

export async function changeOrganizationPublicationFromAdmin(
  id: number,
  action: OrganizationPublicationAction,
  editorEmail: string,
  expectedUpdatedAt: string,
  database?: AdoptionD1Database,
  now = new Date(),
) {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  if (!expectedUpdatedAt?.trim()) throw new OrganizationConcurrentEditError();
  const db = requireD1Binding(database);
  const existing = await getOrganizationPublicationAdminById(id, db);
  if (!existing) return null;
  if (existing.updatedAt !== expectedUpdatedAt) throw new OrganizationConcurrentEditError();

  const updatedAt = now.toISOString();
  let statement:ReturnType<typeof db.prepare>;

  if (action === "publish") {
    if (existing.status !== "DRAFT") {
      throw new OrganizationPublicationTransitionError("Publikovať možno iba organizáciu v stave DRAFT.");
    }
    if (!existing.preflight.ready) throw new OrganizationPublicationBlockedError(existing.preflight);
    await assertSavedProfilePublicationIdentity(db as unknown as D1Database,"organizations",id);
    statement = db.prepare(`
      UPDATE help_organizations
      SET status = 'PUBLISHED', published_at = ?, updated_at = ?, updated_by = ?
      WHERE id = ? AND updated_at = ? AND status = 'DRAFT' AND archived_at IS NULL
    `).bind(updatedAt, updatedAt, editorEmail, id, expectedUpdatedAt);
  } else if (action === "unpublish") {
    if (existing.status !== "PUBLISHED") {
      throw new OrganizationPublicationTransitionError("Do konceptu možno presunúť iba publikovanú organizáciu.");
    }
    statement = db.prepare(`
      UPDATE help_organizations
      SET status = 'DRAFT', published_at = NULL, updated_at = ?, updated_by = ?
      WHERE id = ? AND updated_at = ? AND status = 'PUBLISHED' AND archived_at IS NULL
    `).bind(updatedAt, editorEmail, id, expectedUpdatedAt);
  } else if (action === "archive") {
    if (existing.status === "ARCHIVED" || existing.archivedAt) {
      throw new OrganizationPublicationTransitionError("Organizácia už je archivovaná.");
    }
    statement = db.prepare(`
      UPDATE help_organizations
      SET status = 'ARCHIVED', published_at = NULL, archived_at = ?, updated_at = ?, updated_by = ?
      WHERE id = ? AND updated_at = ? AND status IN ('DRAFT', 'PUBLISHED') AND archived_at IS NULL
    `).bind(updatedAt, updatedAt, editorEmail, id, expectedUpdatedAt);
  } else {
    if (existing.status !== "ARCHIVED" || !existing.archivedAt) {
      throw new OrganizationPublicationTransitionError("Obnoviť možno iba archivovanú organizáciu.");
    }
    statement = db.prepare(`
      UPDATE help_organizations
      SET status = 'DRAFT', published_at = NULL, archived_at = NULL, updated_at = ?, updated_by = ?
      WHERE id = ? AND updated_at = ? AND status = 'ARCHIVED' AND archived_at IS NOT NULL
    `).bind(updatedAt, editorEmail, id, expectedUpdatedAt);
  }

  const d1=db as unknown as D1Database;
  const result=(publicationV3Enabled()
    ?(await d1.batch([statement as unknown as D1PreparedStatement,bulkPublicationGuardStatement(d1,"organizations",[id],action==="publish",updatedAt)]))[0]
    :await statement.run()) as RunResult;
  const changes = Number(result.meta?.changes ?? result.changes ?? 0);
  if (changes !== 1) throw new OrganizationConcurrentEditError();
  await reconcileOrganizationLocationsGeo(id, editorEmail, db);
  return getOrganizationPublicationAdminById(id, db);
}
