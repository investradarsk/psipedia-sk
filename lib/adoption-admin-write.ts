import { adminProfileAssignments, type AdminProfileWriteScope } from "./admin-profile-write-scope.ts";
import { reviewOnSaveStatements } from "./admin-review-on-save.ts";
import { nextAdminEditRevision } from "./admin-edit-revision.ts";
import { env } from "cloudflare:workers";
import type { ManagedAdoptionInput } from "./adoption.ts";
import {
  readCanonicalBreedOptions,
  type CanonicalBreedOption,
  type CanonicalBreedOptionsResult,
} from "./breed-options.ts";
import {
  createManagedAdoption,
  getAdoptionById,
  isAdoptionConflict,
  prepareAdoptionWritePayload,
  type AdoptionD1Database,
  type PreparedAdoptionWrite,
} from "./adoption-store.ts";

export type AdoptionAdminBreedOption = CanonicalBreedOption;
export type AdoptionAdminBreedOptionsResult = CanonicalBreedOptionsResult;
export type AdoptionAdminOrganizationOption = { id: number; name: string; slug: string };
type RuntimeBindings = { DB?: AdoptionD1Database };
type RunResult = { meta?: { changes?: number }; changes?: number };

const MUTABLE_COLUMNS = [
  "name", "slug", "status", "sex", "birth_date", "approximate_age_months", "size", "weight", "breed_id", "breed_name",
  "breed_mix", "color", "region", "district", "city", "organization_id", "organization_name", "organization_slug", "main_image", "thumbnail_display_json", "detail_display_json",
  "gallery_json", "short_description", "description", "temperament", "activity_level", "suitable_for_children", "suitable_for_dogs",
  "suitable_for_cats", "suitable_for_other_animals", "apartment_suitable", "beginner_suitable", "needs_experienced_owner",
  "vaccination_status", "chipped", "neutered", "health_notes", "special_needs", "adoption_requirements", "external_source_url",
  "contact_email", "contact_phone", "contact_url", "search_text", "published_at", "last_verified_at", "updated_at", "updated_by",
] as const;

function requireD1Binding(database?: AdoptionD1Database) {
  const bound = (env as unknown as RuntimeBindings).DB;
  const resolved = database ?? (bound && typeof bound.prepare === "function" ? bound : null);
  if (!resolved) throw new Error("Databáza adopcií zatiaľ nie je pripojená.");
  return resolved;
}

function writeValues(input: PreparedAdoptionWrite) {
  return [
    input.name, input.slug, input.status, input.sex, input.birthDate, input.approximateAgeMonths, input.size, input.weight,
    input.breedId, input.breedName, input.breedMix ? 1 : 0, input.color, input.region, input.district, input.city,
    input.organizationId, input.organizationName, input.organizationSlug, input.mainImage,
    input.thumbnailImageDisplay ? JSON.stringify(input.thumbnailImageDisplay) : null,
    input.detailImageDisplay ? JSON.stringify(input.detailImageDisplay) : null, JSON.stringify(input.gallery),
    input.shortDescription, input.description, input.temperament, input.activityLevel, input.suitableForChildren, input.suitableForDogs,
    input.suitableForCats, input.suitableForOtherAnimals, input.apartmentSuitable === null ? null : input.apartmentSuitable ? 1 : 0,
    input.beginnerSuitable === null ? null : input.beginnerSuitable ? 1 : 0, input.needsExperiencedOwner ? 1 : 0,
    input.vaccinationStatus, input.chipped === null ? null : input.chipped ? 1 : 0, input.neutered === null ? null : input.neutered ? 1 : 0,
    input.healthNotes, input.specialNeeds, input.adoptionRequirements, input.externalSourceUrl, input.contactEmail, input.contactPhone,
    input.contactUrl, input.searchText, input.publishedAt, input.lastVerifiedAt, input.updatedAt, input.updatedBy,
  ];
}

export class AdoptionConcurrentEditError extends Error {
  constructor() {
    super("Profil bol medzitým zmenený iným používateľom. Obnov stránku a skontroluj novšiu verziu pred ďalším uložením.");
    this.name = "AdoptionConcurrentEditError";
  }
}

export function isAdoptionConcurrentEditError(error: unknown): error is AdoptionConcurrentEditError {
  return error instanceof AdoptionConcurrentEditError || (error instanceof Error && error.name === "AdoptionConcurrentEditError");
}

export function isAdoptionAdminConflict(error: unknown) {
  return isAdoptionConcurrentEditError(error) || isAdoptionConflict(error);
}

export async function listAdoptionAdminBreedOptions(
  database?: AdoptionD1Database,
  selected?: CanonicalBreedOption | null,
  selectedId?: number | null,
): Promise<AdoptionAdminBreedOptionsResult> {
  const bound = (env as unknown as RuntimeBindings).DB;
  const db = database ?? (bound && typeof bound.prepare === "function" ? bound : null);
  return readCanonicalBreedOptions(db, { selected, selectedId,
    sqlPrimary:true,
  });
}

export async function listAdoptionAdminOrganizationOptions(database?: AdoptionD1Database) {
  const db = requireD1Binding(database);
  const result = await db.prepare("SELECT id, name, slug FROM help_organizations WHERE archived_at IS NULL ORDER BY name COLLATE NOCASE ASC, id ASC")
    .all<AdoptionAdminOrganizationOption>();
  return result.results.map((row) => ({ id: Number(row.id), name: row.name, slug: row.slug }));
}

export async function createAdoptionFromAdmin(payload: ManagedAdoptionInput, editorEmail: string, database?: AdoptionD1Database) {
  const db = requireD1Binding(database);
  const safePayload = payload.status === undefined || payload.status === null || payload.status === ""
    ? { ...payload, status: "DRAFT" }
    : payload;
  return createManagedAdoption(safePayload, editorEmail, db);
}

export async function updateAdoptionFromAdmin(
  id: number,
  payload: ManagedAdoptionInput,
  editorEmail: string,
  expectedUpdatedAt: string,
  database?: AdoptionD1Database,
  _recordUnifiedReceipt = false,
  reviewOnSave=false,
  scope?:AdminProfileWriteScope,
) {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  if (!expectedUpdatedAt?.trim()) throw new AdoptionConcurrentEditError();
  const db = requireD1Binding(database);
  const existing = await getAdoptionById(id, db);
  if (!existing) return null;
  if (existing.updatedAt !== expectedUpdatedAt) throw new AdoptionConcurrentEditError();

  const prepared = await prepareAdoptionWritePayload(db, payload, editorEmail, existing,
    new Date(nextAdminEditRevision(expectedUpdatedAt)));
  const derived:string[]=[];
  if(scope?.columns.includes("breed_id"))derived.push("breed_name");
  if(scope?.columns.includes("organization_id"))derived.push("organization_name","organization_slug");
  if(scope?.columns.includes("main_image")&&prepared.mainImage!==existing.mainImage)derived.push("thumbnail_display_json","detail_display_json");
  if(scope?.columns.some(c=>["name","breed_id","breed_name","color","region","district","city","organization_id","organization_name","short_description","temperament"].includes(c)))derived.push("search_text");
  const assignments=adminProfileAssignments(MUTABLE_COLUMNS,writeValues(prepared),scope,derived);
  const statement = db.prepare("UPDATE adoption_dogs SET "+assignments.sql+" WHERE id = ? AND updated_at = ?")
    .bind(...assignments.args,id,expectedUpdatedAt);
  const d1=db as unknown as D1Database;
  const result = (reviewOnSave
    ? (await d1.batch([statement as unknown as D1PreparedStatement,...reviewOnSaveStatements(d1,{type:"ADOPTION",id,revision:prepared.updatedAt,actor:prepared.updatedBy})]))[0]
    : await statement.run()) as RunResult;
  const changes = Number(result.meta?.changes ?? result.changes ?? 0);
  if (changes !== 1) throw new AdoptionConcurrentEditError();
  return getAdoptionById(id, db);
}
