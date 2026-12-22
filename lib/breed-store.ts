import type { BreedFinderItem } from "./breed-finder";
import { registerCommittedProfileSave } from "./admin-profile-save.ts";
import { BREED_CONTROLLED_FIELDS, emptyBreedControlledValues, validateBreedControlledValue, sameBreedControlledValue } from "./breed-workcopy-controlled.mjs";
import { assertProfilePublicationIdentity, assertBulkPublicationIdentities, publicationV3Enabled, bulkPublicationGuardStatement } from "./publication-readiness-v3.ts";
import { reviewOnSaveStatements } from "./admin-review-on-save.ts";
import { breedSqlV2DirectFieldStatements, breedSqlV2CasGuard, breedSqlV2ControlledStatements } from "./breed-sql-v2-writer.mjs";
import { BREED_EVENT_SCALAR_COLUMNS } from "./notion-breed-workcopy-field-sql.mjs";
import { mergeManagedBreedEdit } from "./breed-sync-preservation.ts";
import {
  breedProfileHref,
  canonicalBreedIdsSqlV2,
  canonicalBreedWinnerSqlV2,
  isBreedSelfCanonicalSeo,
  rotateBreeds,
} from "./breed-canonical";
import {
  BREEDING_STATION_LANDING_INDEX_THRESHOLD,
  breedingStationBreedLandingPath,
} from "./breeding-station-landings";
import {
  publicArticleRelationTargetSql,
  publicDirectoryRelationTargetSql,
} from "./content-relations";
import { articleHref, type ArticlePortalSection } from "./portal";
import { directoryProfileHref } from "./directory";
import { ownedBreedImage, withAvailableBreedImages } from "./breed-image";
import { retryTransientPublicRead } from "@/lib/public-read-retry";
import { env } from "cloudflare:workers";
import { bratislavaDateKey } from "@/lib/events";
import { homepageRotationOffset, homepageRotatingWindow } from "@/lib/homepage-rotation";
import { cache } from "react";
import { breeds as seedBreeds, type Breed, type BreedImage, type BreedSource } from "@/lib/content";
import { cleanEditableSeo, type EditableSeo } from "@/lib/content-seo";
import {
  cleanFciStandard,
  inspectBreedMeasurement,
  normalizeBreedSearchText,
  publicBreedSize,
  publicFciSectionName,
  breedSectionForView,
  type FciStandard,
} from "@/lib/breed-fci";
import {
  breedCompletenessIssues,
  validateBulkBreedStatus,
  type BreedCompletenessIssue,
} from "./admin-breeds";
import { isSuspiciousNumericText, isSuspiciousPlaceholderText } from "./public-integrity.ts";
import { cleanBreedCoatDescription, cleanBreedEditorialList } from "./breed-long-description.ts";
import { resolvePublicBreedFacts } from "./breed-public-facts.mjs";
import { visibleBreedDimensions, visibleBreedMeasurements } from "./breed-public-dimensions.ts";
import {breedSqlPrimaryProjection}
  from "./breed-sql-v2-primary-read.mjs";
import {
  breedSqlV2FullSnapshotStatements,
  breedSqlV2NewBreedStatements,
} from "./breed-sql-v2-writer.mjs";

export type BreedStatus = "draft" | "published";

export class BreedUpdateConflictError extends Error {
  constructor() {
    super(
      "Plemeno sa medzičasom zmenilo. Obnov editor, skontroluj novšie údaje a až potom úpravy zopakuj.",
    );
    this.name = "BreedUpdateConflictError";
  }
}
export type BreedEditorial = {
  overview?: string;
  coatCare?: string;
  familyLife?: string;
  otherDogsLife?: string;
  curiosities?: string;
  commonOwnerMistakes?: string;
  exerciseTip?: string;
  trainingTip?: string;
  healthTip?: string;
  coatTip?: string;
  heroTraits?: BreedHeroTrait[];
};
export type BreedHeroTrait = { label: string; rating: number };
export type BreedSport = { key: string; label: string; rating: number | null; note?: string };
export type ManagedBreed = Breed & {
  id: number;
  status: BreedStatus;
  imageKey: string | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  fciNumber: number | null;
  fciSectionNumber: string;
  officialFciName: string;
  validStandardDate: string | null;
  workingTrial: string;
  importKey: string | null;
  fciStandard: FciStandard;
  searchText: string;
  editorialComplete: boolean;
  editorial: BreedEditorial;
  sports: BreedSport[];
  relatedBreedIds: number[];
  relatedArticleIds: number[];
  directoryProfileIds: number[];
};
export type ManagedBreedSummary = Pick<
  ManagedBreed,
  | "id"
  | "slug"
  | "name"
  | "status"
  | "image"
  | "fciGroup"
  | "fciSection"
  | "fciSectionNumber"
  | "origin"
  | "group"
  | "accent"
  | "fciNumber"
  | "officialFciName"
  | "intro"
  | "updatedAt"
> & {
  articleRelationCount: number;
  directoryRelationCount: number;
  completenessIssues: BreedCompletenessIssue[];
};
export type ManagedBreedIndexItem = Pick<
  ManagedBreed,
  | "id"
  | "slug"
  | "name"
  | "status"
  | "image"
  | "fciGroup"
  | "fciSection"
  | "fciSectionNumber"
  | "origin"
  | "group"
  | "accent"
  | "height"
  | "weight"
  | "intro"
  | "energy"
  | "trainability"
  | "children"
  | "officialFciName"
  | "searchText"
  | "editorialComplete"
  | "seo"
  | "updatedAt"
>;
/** Public atlas card/search payload; never serialize editor/SEO/FCI document blobs to the browser. */
export type BreedAtlasCard = Pick<
  ManagedBreedIndexItem,
  | "slug"
  | "name"
  | "image"
  | "fciGroup"
  | "fciSection"
  | "fciSectionNumber"
  | "origin"
  | "group"
  | "accent"
  | "height"
  | "weight"
  | "intro"
  | "energy"
  | "trainability"
  | "children"
  | "officialFciName"
  | "searchText"
  | "editorialComplete"
> & { originCountries?: string[] };
type BreedAtlasCardRow = {
  controlled_values_json: string | null;
  slug: string;
  name: string;
  image_url: string;
  fci_group: number;
  fci_section: string;
  fci_section_number: string;
  origin: string;
  origin_countries_json: string | null;
  group_name: string;
  official_fci_name: string;
  accent: string;
  height: string;
  weight: string;
  intro: string;
  energy: number;
  trainability: number;
  children: number;
  search_text: string;
  editorial_complete: number;
  standard_dog_height: string | null;
  standard_bitch_height: string | null;
  standard_dog_weight: string | null;
  standard_bitch_weight: string | null;
};

export type BreedComparisonItem = Pick<
  ManagedBreed,
  | "slug"
  | "name"
  | "image"
  | "fciGroup"
  | "fciSection"
  | "origin"
  | "accent"
  | "size"
  | "weight"
  | "lifespan"
  | "coat"
  | "energy"
  | "trainability"
  | "children"
  | "intro"
  | "goodFor"
  | "consider"
>;
export type BreedOfTheDayItem = Pick<
  ManagedBreed,
  | "slug"
  | "name"
  | "image"
  | "fciGroup"
  | "fciSection"
  | "size"
  | "energy"
  | "trainability"
  | "intro"
>;
export type ManagedBreedInput = Partial<Breed> &
  Partial<
    Pick<
      ManagedBreed,
      | "fciNumber"
      | "fciSectionNumber"
      | "officialFciName"
      | "validStandardDate"
      | "workingTrial"
      | "importKey"
      | "fciStandard"
      | "editorialComplete"
      | "editorial"
      | "sports"
      | "relatedBreedIds"
      | "relatedArticleIds"
      | "directoryProfileIds"
    >
  > & { status?: string; imageKey?: string | null };
type Row = {
  controlled_values_json: string | null;
  id: number;
  slug: string;
  name: string;
  status: string;
  image_url: string;
  image_key: string | null;
  gallery_json: string;
  fci_number: number | null;
  fci_group: number;
  fci_section: string;
  fci_section_number: string;
  official_fci_name: string;
  valid_standard_date: string | null;
  working_trial: string;
  import_key: string | null;
  fci_standard_json: string;
  editorial_json: string;
  sports_json: string;
  related_breeds_json: string;
  search_text: string;
  editorial_complete: number;
  origin: string;
  origin_countries_json: string | null;
  group_name: string;
  size: string;
  weight: string;
  height: string;
  lifespan: string;
  coat: string;
  energy: number;
  trainability: number;
  family: number;
  children: number;
  other_dogs: number;
  apartment: number;
  grooming: number;
  shedding: number;
  prey_drive: number;
  intro: string;
  character: string;
  needs: string;
  history: string;
  exercise: string;
  training: string;
  health: string;
  health_risks_json: string;
  good_for_json: string;
  consider_json: string;
  sources_json: string;
  accent: string;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  seo_json: string;
};
type SummaryRow = {
  id: number;
  slug: string;
  name: string;
  status: string;
  image_url: string;
  fci_number: number | null;
  fci_group: number;
  fci_section: string;
  fci_section_number: string;
  origin: string;
  origin_countries_json: string | null;
  group_name: string;
  official_fci_name: string;
  accent: string;
  intro: string;
  updated_at: string;
  editorial_overview: string;
  sports_json: string;
  fci_standard_pdf: string;
  fci_nomenklatura_url: string;
  needs: string;
  exercise: string;
  training: string;
  health: string;
  article_relation_count: number;
  directory_relation_count: number;
};
type IndexRow = {
  controlled_values_json: string | null;
  id: number;
  slug: string;
  name: string;
  status: string;
  image_url: string;
  fci_number: number | null;
  fci_group: number;
  fci_section: string;
  fci_section_number: string;
  origin: string;
  origin_countries_json: string | null;
  group_name: string;
  official_fci_name: string;
  accent: string;
  fci_standard_json: string;
  height: string;
  weight: string;
  intro: string;
  energy: number;
  trainability: number;
  children: number;
  search_text: string;
  editorial_complete: number;
  seo_json: string;
  updated_at: string;
};
type ComparisonRow = {
  controlled_values_json: string | null;
  slug: string;
  name: string;
  image_url: string;
  fci_group: number;
  fci_section: string;
  fci_section_number: string;
  fci_standard_json: string;
  origin: string;
  origin_countries_json: string | null;
  accent: string;
  size: string;
  weight: string;
  lifespan: string;
  coat: string;
  energy: number;
  trainability: number;
  children: number;
  intro: string;
  good_for_json: string;
  consider_json: string;
};
type BreedOfTheDayRow = {
  slug: string;
  name: string;
  image_url: string;
  fci_group: number;
  fci_section: string;
  fci_section_number: string;
  size: string;
  energy: number;
  trainability: number;
  intro: string;
};
type RelationIdRow = { id: number };
export type BreedEditorOptions = {
  breeds: Array<{ id: number; name: string; fciNumber: number | null }>;
  articles: Array<{ id: number; title: string; status: string }>;
  directoryProfiles: Array<{
    id: number;
    name: string;
    category: string;
    city: string;
    region: string;
  }>;
};
export type BreedDetailRelations = {
  articles: Array<{
    id: number;
    slug: string;
    title: string;
    excerpt: string;
    portalSection: ArticlePortalSection;
    href: string;
    image: string | null;
    accent: string;
  }>;
  breedingStations: Array<{
    id: number;
    slug: string;
    name: string;
    href: string;
    excerpt: string;
    city: string;
    region: string;
    image: string | null;
  }>;
  breedingStationLanding: { href: string; label: string } | null;
  breedClubs: Array<{
    id: number;
    slug: string;
    name: string;
    href: string;
    excerpt: string;
    city: string;
    region: string;
    image: string | null;
  }>;
  similarBreeds: Array<{
    id: number;
    slug: string;
    name: string;
    href: string;
    image: string;
    fciGroup: number;
    fciSection: string;
  }>;
};
type RuntimeBindings = { DB?: D1Database };

function db() {
  const value = (env as unknown as RuntimeBindings).DB;
  return value && typeof value.prepare === "function" ? value : null;
}
function requireDb() {
  const value = db();
  if (!value) throw new Error("Databáza plemien nie je pripojená.");
  return value;
}
function parseArray<T>(value: string, guard: (item: unknown) => item is T): T[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter(guard) : [];
  } catch {
    return [];
  }
}
function stringArray(value: string) {
  return parseArray(value, (item): item is string => typeof item === "string");
}
/** Keep the historic editor field intact; all visible list/public origins
 * use the same controlled-first rule as the detail preview. */
function visibleBreedOrigin(row: {origin:string;origin_countries_json:string|null}):string {
  return resolvePublicBreedFacts(
    {origin:row.origin?.trim() ?? ""},
    {originCountries:stringArray(row.origin_countries_json ?? "[]")},
  ).origin;
}
function isBreedImage(value: unknown): value is BreedImage {
  return Boolean(
    value && typeof value === "object" && typeof (value as BreedImage).imageUrl === "string",
  );
}
function isBreedSource(value: unknown): value is BreedSource {
  return Boolean(
    value &&
      typeof value === "object" &&
      typeof (value as BreedSource).label === "string" &&
      typeof (value as BreedSource).url === "string",
  );
}
function isBreedSport(value: unknown): value is BreedSport {
  const item = value as BreedSport;
  return Boolean(
    item &&
      typeof item === "object" &&
      typeof item.key === "string" &&
      typeof item.label === "string" &&
      (item.rating === null || Number.isFinite(item.rating)),
  );
}
function isBreedHeroTrait(value: unknown): value is BreedHeroTrait {
  const item = value as BreedHeroTrait;
  return Boolean(
    item &&
      typeof item === "object" &&
      typeof item.label === "string" &&
      item.label.trim() &&
      Number.isFinite(item.rating) &&
      item.rating >= 1 &&
      item.rating <= 5,
  );
}
function parseObject<T extends object>(value: string): T {
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as T)
      : ({} as T);
  } catch {
    return {} as T;
  }
}

async function ensure(database: D1Database) {
  void database;
  // Schema and seed data are installed by deployment migrations.
}

function fromRow(
  row: Row,
  relations: { articles?: number[]; directory?: number[]; public?: boolean } = {},
): ManagedBreed {
  const editorial = parseObject<BreedEditorial>(row.editorial_json);
  editorial.heroTraits = Array.isArray(editorial.heroTraits)
    ? editorial.heroTraits.filter(isBreedHeroTrait).slice(0, 3)
    : [];
  const fciStandard = parseObject<FciStandard>(row.fci_standard_json);
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    status: row.status === "published" ? "published" : "draft",
    image: row.image_url,
    imageKey: row.image_key,
    gallery: parseArray(row.gallery_json, isBreedImage),
    fciNumber: row.fci_number,
    fciGroup: row.fci_group,
    fciSection: breedSectionForView(row.fci_group, row.fci_section_number, row.fci_section, relations.public),
    fciSectionNumber: row.fci_section_number,
    officialFciName: row.official_fci_name,
    validStandardDate: row.valid_standard_date,
    workingTrial: row.working_trial,
    importKey: row.import_key,
    fciStandard,
    editorial,
    sports: parseArray(row.sports_json, isBreedSport),
    relatedBreedIds: parseArray(
      row.related_breeds_json,
      (item): item is number => Number.isSafeInteger(item) && Number(item) > 0,
    ),
    relatedArticleIds: relations.articles ?? [],
    directoryProfileIds: relations.directory ?? [],
    searchText: row.search_text,
    editorialComplete: row.editorial_complete === 1,
    origin: relations.public ? visibleBreedOrigin(row) : row.origin,
    group: row.group_name,
    size: relations.public ? publicBreedSize(row.size) : row.size,
    ...(relations.public
      ? visibleBreedMeasurements(row, fciStandard)
      : { height: row.height, weight: row.weight, lifespan: row.lifespan }),
    coat: row.coat,
    energy: row.energy,
    trainability: row.trainability,
    family: row.family,
    children: row.children,
    otherDogs: row.other_dogs,
    apartment: row.apartment,
    grooming: row.grooming,
    shedding: row.shedding,
    preyDrive: row.prey_drive,
    intro: row.intro,
    character: row.character,
    needs: row.needs,
    history: row.history,
    exercise: row.exercise,
    training: row.training,
    health: row.health,
    healthRisks: stringArray(row.health_risks_json),
    goodFor: stringArray(row.good_for_json),
    consider: stringArray(row.consider_json),
    sources: parseArray(row.sources_json, isBreedSource),
    accent: "forest" as const,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    publishedAt: row.published_at,
    seo: parseSeo(row.seo_json),
  };
}

function parseSeo(value: string): EditableSeo {
  try {
    return cleanEditableSeo(JSON.parse(value) as EditableSeo);
  } catch {
    return {};
  }
}

function fromSummaryRow(row: SummaryRow): ManagedBreedSummary {
  // List rows contain only the editorial/FCI scalar fields required for
  // completeness badges; full source JSON belongs to the detail editor.
  const sports = parseArray(row.sports_json, isBreedSport);
  const articleRelationCount = Number(row.article_relation_count) || 0;
  const directoryRelationCount = Number(row.directory_relation_count) || 0;
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    status: row.status === "published" ? "published" : "draft",
    image: row.image_url,
    fciNumber: row.fci_number,
    fciGroup: row.fci_group,
    fciSection: publicFciSectionName(row.fci_group, row.fci_section_number, row.fci_section),
    fciSectionNumber: row.fci_section_number,
    origin: visibleBreedOrigin(row),
    group: row.group_name,
    officialFciName: row.official_fci_name,
    accent: "forest" as const,
    intro: row.intro,
    updatedAt: row.updated_at,
    articleRelationCount,
    directoryRelationCount,
    completenessIssues: breedCompletenessIssues({
      image: row.image_url,
      overview: row.editorial_overview ?? "",
      needs: row.needs,
      exercise: row.exercise,
      training: row.training,
      health: row.health,
      fciNumber: row.fci_number,
      hasFciReference: Boolean(row.fci_standard_pdf?.trim() || row.fci_nomenklatura_url?.trim()),
      sportsCount: sports.length,
      articleRelationCount,
      directoryRelationCount,
    }),
  };
}

function fromIndexRow(row: IndexRow): ManagedBreedIndexItem {
  const standard = parseObject<FciStandard>(row.fci_standard_json);
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    status: row.status === "published" ? "published" : "draft",
    image: row.image_url,
    fciNumber: row.fci_number,
    fciGroup: row.fci_group,
    fciSection: publicFciSectionName(row.fci_group, row.fci_section_number, row.fci_section),
    fciSectionNumber: row.fci_section_number,
    origin: visibleBreedOrigin(row),
    group: row.group_name,
    officialFciName: row.official_fci_name,
    accent: "forest" as const,
    ...visibleBreedDimensions(row, standard),
    intro: row.intro,
    energy: row.energy,
    trainability: row.trainability,
    children: row.children,
    searchText: row.search_text,
    editorialComplete: row.editorial_complete === 1,
    seo: parseSeo(row.seo_json),
    updatedAt: row.updated_at,
  };
}

const select = `SELECT id,slug,name,status,image_url,image_key,gallery_json,fci_number,fci_group,fci_section,fci_section_number,official_fci_name,
valid_standard_date,working_trial,import_key,fci_standard_json,editorial_json,sports_json,related_breeds_json,search_text,editorial_complete,origin,(SELECT f.origin_countries_json FROM breed_public_facts f WHERE f.breed_id=managed_breeds.id) AS origin_countries_json,group_name,size,weight,height,
lifespan,coat,energy,trainability,family,children,other_dogs,apartment,grooming,shedding,prey_drive,intro,character,needs,
history,exercise,training,health,health_risks_json,good_for_json,consider_json,sources_json,accent,created_at,updated_at,published_at,seo_json FROM managed_breeds`;
const sqlBreedSummarySql = `SELECT id,slug,name,status,image_url,fci_number,fci_group,fci_section,fci_section_number,origin,(SELECT f.origin_countries_json FROM breed_public_facts f WHERE f.breed_id=managed_breeds.id) AS origin_countries_json,group_name,official_fci_name,accent,intro,updated_at,sports_json,needs,exercise,training,health,
(SELECT COALESCE(e.overview,'') FROM breed_editorial_text e WHERE e.breed_id=managed_breeds.id) AS editorial_overview,
(SELECT COALESCE(f.fci_fci_standard_pdf,'') FROM breed_fci_standard f WHERE f.breed_id=managed_breeds.id) AS fci_standard_pdf,
(SELECT COALESCE(f.fci_fci_nomenklatura_url,'') FROM breed_fci_standard f WHERE f.breed_id=managed_breeds.id) AS fci_nomenklatura_url,
(SELECT COUNT(*) FROM breed_article_relations r WHERE r.breed_id=managed_breeds.id) AS article_relation_count,
(SELECT COUNT(*) FROM breed_directory_relations r WHERE r.breed_id=managed_breeds.id) AS directory_relation_count
FROM managed_breeds ORDER BY fci_group,name LIMIT ?`;
export async function listManagedBreedSummaries(limit = 500) {
  const database = requireDb();
  await ensure(database);
  const safeLimit = Math.max(1, Math.min(500, Math.trunc(limit)));
  const result = await database.prepare(sqlBreedSummarySql)
    .bind(safeLimit).all<SummaryRow>();
  return result.results.map(fromSummaryRow);
}
const canonicalBreedIdsForRuntime=canonicalBreedIdsSqlV2;
const canonicalBreedWinnerForRuntime=canonicalBreedWinnerSqlV2;
const readSelect=breedSqlPrimaryProjection(select);
const publicReadSelect=breedSqlPrimaryProjection(select.replace(
  " FROM managed_breeds",
  ",(SELECT json_object('heightMinCm',f.height_min_cm,'heightMaxCm',f.height_max_cm,'weightMinKg',f.weight_min_kg,'weightMaxKg',f.weight_max_kg,'lifespanMinYears',f.lifespan_min_years,'lifespanMaxYears',f.lifespan_max_years) FROM breed_public_facts f WHERE f.breed_id=managed_breeds.id) AS controlled_values_json FROM managed_breeds",
));
const primaryProjection=breedSqlPrimaryProjection;
// Article relations need only identifiers and FCI labels, not all the
// completeness, image, editorial JSON and relation-count fields required by
// the breed administration dashboard. Keep the same 500-row order/limit.
export type AdminArticleBreedOption = { id: number; name: string; fciNumber: number | null; slug?: string; fciGroup?: number; image?: string; status?: string };
export async function listAdminArticleBreedOptions(
  limit = 500,
): Promise<AdminArticleBreedOption[]> {
  const database = requireDb();
  const safeLimit = Math.max(1, Math.min(500, Math.trunc(limit)));
  const result = await database
    .prepare(
      "SELECT id,name,fci_number AS fciNumber,slug,fci_group AS fciGroup,image_url AS image,status FROM managed_breeds ORDER BY fci_group,name LIMIT ?",
    )
    .bind(safeLimit)
    .all<AdminArticleBreedOption>();
  return result.results;
}

export async function listPublishedBreedIndex() {
  const database = db();
  if (!database)
    return seedBreeds.map((breed, index) => ({
      id: -(index + 1),
      status: "published" as const,
      officialFciName: "",
      fciSectionNumber: "",
      searchText: normalizeBreedSearchText(
        `${breed.name} ${breed.group} ${breed.fciSection} ${breed.intro}`,
      ),
      editorialComplete: true,
      seo: breed.seo ?? {},
      updatedAt: "2026-08-17",
      ...breed,
    }));
  const result = await database
    .prepare(
      primaryProjection(`SELECT id,slug,name,status,image_url,fci_number,fci_group,fci_section,fci_section_number,fci_standard_json,origin,(SELECT f.origin_countries_json FROM breed_public_facts f WHERE f.breed_id=managed_breeds.id) AS origin_countries_json,group_name,official_fci_name,accent,height,weight,(SELECT json_object('heightMinCm',f.height_min_cm,'heightMaxCm',f.height_max_cm,'weightMinKg',f.weight_min_kg,'weightMaxKg',f.weight_max_kg,'lifespanMinYears',f.lifespan_min_years,'lifespanMaxYears',f.lifespan_max_years) FROM breed_public_facts f WHERE f.breed_id=managed_breeds.id) AS controlled_values_json,intro,energy,trainability,children,search_text,editorial_complete,seo_json,updated_at FROM managed_breeds WHERE id IN (${canonicalBreedIdsForRuntime}) ORDER BY fci_group,name`),
    )
    .all<IndexRow>();
  return withAvailableBreedImages(result.results.map(fromIndexRow), env);
}
export async function listPublishedCanonicalBreedIndex() {
  const database = db();
  if (!database) return listPublishedBreedIndex();
  const result = await database
    .prepare(
      primaryProjection(`SELECT id,slug,name,status,image_url,fci_number,fci_group,fci_section,fci_section_number,fci_standard_json,origin,(SELECT f.origin_countries_json FROM breed_public_facts f WHERE f.breed_id=managed_breeds.id) AS origin_countries_json,group_name,official_fci_name,accent,height,weight,(SELECT json_object('heightMinCm',f.height_min_cm,'heightMaxCm',f.height_max_cm,'weightMinKg',f.weight_min_kg,'weightMaxKg',f.weight_max_kg,'lifespanMinYears',f.lifespan_min_years,'lifespanMaxYears',f.lifespan_max_years) FROM breed_public_facts f WHERE f.breed_id=managed_breeds.id) AS controlled_values_json,intro,energy,trainability,children,search_text,editorial_complete,seo_json,updated_at FROM managed_breeds WHERE id IN (${canonicalBreedIdsForRuntime}) ORDER BY fci_group,name`),
    )
    .all<IndexRow>();
  // The public atlas displays hundreds of breeds. Waiting for R2 listings and
  // per-image HEAD checks can stall the entire HTML response on Workers.
  // Retain only trusted local image paths: BreedPhoto handles missing files
  // with its existing placeholder on the client.
  return result.results
    .map(fromIndexRow)
    .map((breed) => ({ ...breed, image: ownedBreedImage(breed.image) }));
}

/** Public FCI atlas: fetch only scalar card fields and four dimension fallbacks.
 * Full FCI text and SEO JSON stay in the detail/editor/index queries.
 * Preserve canonical filtering and order without R2 HEAD/LIST probes on the HTML path.
 * BreedPhoto provides a client-side placeholder when a trusted local asset is missing.
 */
export async function listPublishedCanonicalBreedAtlasCards(): Promise<BreedAtlasCard[]> {
  const database = db();
  if (!database) {
    const breeds = await listPublishedCanonicalBreedIndex();
    return breeds.map(
      ({
        slug,
        name,
        image,
        fciGroup,
        fciSection,
        fciSectionNumber,
        origin,
        group,
        accent,
        height,
        weight,
        intro,
        energy,
        trainability,
        children,
        officialFciName,
        searchText,
        editorialComplete,
      }) => ({
        slug,
        name,
        image,
        fciGroup,
        fciSection,
        fciSectionNumber,
        origin,
        group,
        accent,
        height,
        weight,
        intro,
        energy,
        trainability,
        children,
        officialFciName,
        searchText,
        editorialComplete,
      }),
    );
  }
  const result = await retryTransientPublicRead(() => database
    .prepare(
      `
    SELECT slug,name,image_url,fci_group,fci_section,fci_section_number,origin,(SELECT f.origin_countries_json FROM breed_public_facts f WHERE f.breed_id=managed_breeds.id) AS origin_countries_json,group_name,
      official_fci_name,accent,height,weight,intro,energy,trainability,children,search_text,editorial_complete,
      (SELECT json_object('heightMinCm',f.height_min_cm,'heightMaxCm',f.height_max_cm,'weightMinKg',f.weight_min_kg,'weightMaxKg',f.weight_max_kg,'lifespanMinYears',f.lifespan_min_years,'lifespanMaxYears',f.lifespan_max_years) FROM breed_public_facts f WHERE f.breed_id=managed_breeds.id) AS controlled_values_json,
      (SELECT f.fci_vyska_pes_cm FROM breed_fci_standard f WHERE f.breed_id=managed_breeds.id) AS standard_dog_height,
      (SELECT f.fci_vyska_suka_cm FROM breed_fci_standard f WHERE f.breed_id=managed_breeds.id) AS standard_bitch_height,
      (SELECT f.fci_hmotnost_pes_kg FROM breed_fci_standard f WHERE f.breed_id=managed_breeds.id) AS standard_dog_weight,
      (SELECT f.fci_hmotnost_suka_kg FROM breed_fci_standard f WHERE f.breed_id=managed_breeds.id) AS standard_bitch_weight
    FROM managed_breeds WHERE id IN (${canonicalBreedIdsForRuntime}) ORDER BY fci_group,name
  `,
    )
    .all<BreedAtlasCardRow>());
  return result.results.map(
    (row): BreedAtlasCard => ({
      slug: row.slug,
      name: row.name,
      image: ownedBreedImage(row.image_url),
      fciGroup: row.fci_group,
      fciSection: publicFciSectionName(row.fci_group, row.fci_section_number, row.fci_section),
      fciSectionNumber: row.fci_section_number,
      origin: visibleBreedOrigin(row),
      originCountries: stringArray(row.origin_countries_json ?? "[]"),
      group: row.group_name,
      officialFciName: row.official_fci_name,
      accent: "forest" as const,
      ...visibleBreedDimensions(row, {
        vyska_pes_cm: row.standard_dog_height ?? undefined,
        vyska_suka_cm: row.standard_bitch_height ?? undefined,
        hmotnost_pes_kg: row.standard_dog_weight ?? undefined,
        hmotnost_suka_kg: row.standard_bitch_weight ?? undefined,
      }),
      intro: row.intro,
      energy: row.energy,
      trainability: row.trainability,
      children: row.children,
      searchText: row.search_text,
      editorialComplete: row.editorial_complete === 1,
    }),
  );
}

export type BreedSitemapIndexItem = {
  slug: string;
  fciGroup: number;
  image: string;
  seo: EditableSeo;
  updatedAt: string;
};

type BreedSitemapIndexRow = {
  slug: string;
  fci_group: number;
  image_url: string;
  seo_json: string;
  updated_at: string;
};

/**
 * Sitemap-specific breed projection.
 *
 * Deliberately does not call withAvailableBreedImages(): sitemap generation
 * must not probe R2/static assets for every breed. Those probes can create
 * eight simultaneous outgoing connections inside one Worker invocation,
 * while Cloudflare permits only six waiting connections.
 */
export async function listPublishedCanonicalBreedSitemapIndex(): Promise<BreedSitemapIndexItem[]> {
  const database = db();
  if (!database) {
    return seedBreeds.map((breed) => ({
      slug: breed.slug,
      fciGroup: breed.fciGroup,
      image: ownedBreedImage(breed.image),
      seo: breed.seo ?? {},
      updatedAt: "2026-08-17",
    }));
  }
  const result = await database
    .prepare(
      primaryProjection(`SELECT slug,fci_group,image_url,seo_json,updated_at
     FROM managed_breeds
     WHERE id IN (${canonicalBreedIdsForRuntime})
     ORDER BY fci_group,name`),
    )
    .all<BreedSitemapIndexRow>();
  return result.results.map((row) => ({
    slug: row.slug,
    fciGroup: row.fci_group,
    image: ownedBreedImage(row.image_url),
    seo: parseSeo(row.seo_json),
    updatedAt: row.updated_at,
  }));
}
export async function listPublishedBreedsForComparison(): Promise<BreedComparisonItem[]> {
  const database = db();
  if (!database) return seedBreeds;
  const result = await database
    .prepare(
      primaryProjection(`SELECT slug,name,image_url,fci_group,fci_section,fci_section_number,fci_standard_json,origin,(SELECT f.origin_countries_json FROM breed_public_facts f WHERE f.breed_id=managed_breeds.id) AS origin_countries_json,accent,size,weight,(SELECT json_object('heightMinCm',f.height_min_cm,'heightMaxCm',f.height_max_cm,'weightMinKg',f.weight_min_kg,'weightMaxKg',f.weight_max_kg,'lifespanMinYears',f.lifespan_min_years,'lifespanMaxYears',f.lifespan_max_years) FROM breed_public_facts f WHERE f.breed_id=managed_breeds.id) AS controlled_values_json,lifespan,coat,energy,trainability,children,intro,good_for_json,consider_json FROM managed_breeds WHERE id IN (${canonicalBreedIdsForRuntime}) ORDER BY fci_group,name`),
    )
    .all<ComparisonRow>();
  return withAvailableBreedImages(
    result.results.map((row: ComparisonRow) => {
      const standard = parseObject<FciStandard>(row.fci_standard_json);
      const measurements = visibleBreedMeasurements(row, standard);
      return {
        slug: row.slug,
        name: row.name,
        image: row.image_url,
        fciGroup: row.fci_group,
        fciSection: publicFciSectionName(row.fci_group, row.fci_section_number, row.fci_section),
        origin: visibleBreedOrigin(row),
        accent: "forest" as const,
        size: publicBreedSize(row.size),
        weight: measurements.weight,
        lifespan: measurements.lifespan,
        coat: row.coat,
        energy: row.energy,
        trainability: row.trainability,
        children: row.children,
        intro: row.intro,
        goodFor: stringArray(row.good_for_json),
        consider: stringArray(row.consider_json),
      };
    }),
    env,
  );
}
/** Compact public candidate projection for the lifestyle questionnaire. The canonical
 * atlas eligibility predicate stays identical to the comparison and sitemap reads.
 * Only one currently public explicitly linked station and club per breed are serialized. */
export async function listPublishedBreedFinderItems(): Promise<BreedFinderItem[]> {
  const database = db();
  const project = (breed: BreedFinderItem): BreedFinderItem => ({
    slug: breed.slug, name: breed.name, image: ownedBreedImage(breed.image),
    fciGroup: breed.fciGroup, size: publicBreedSize(breed.size),
    energy: breed.energy, trainability: breed.trainability, children: breed.children,
    otherDogs: breed.otherDogs, apartment: breed.apartment, grooming: breed.grooming,
    preyDrive: breed.preyDrive,
  });
  if (!database) return seedBreeds.filter((breed) => isBreedSelfCanonicalSeo(breed.seo, breed.slug, breed.fciGroup)).map(project);
  const candidates = retryTransientPublicRead(() => database.prepare(
    `SELECT id,slug,name,image_url,fci_group,size,energy,trainability,children,
      other_dogs,apartment,grooming,prey_drive
      FROM managed_breeds WHERE id IN (${canonicalBreedIdsForRuntime}) ORDER BY fci_group,name,id`,
  ).all<{
    id: number; slug: string; name: string; image_url: string; fci_group: number; size: string;
    energy: number; trainability: number; children: number; other_dogs: number;
    apartment: number; grooming: number; prey_drive: number;
  }>());
  const related = database.prepare(
    `WITH matches AS (
      SELECT DISTINCT r.breed_id,d.slug,d.name,d.category,d.id
      FROM breed_directory_relations r
      JOIN directory_profiles d ON d.id=r.profile_id
      WHERE r.breed_id IN (${canonicalBreedIdsForRuntime})
        AND ${publicDirectoryRelationTargetSql("d")}
        AND d.category IN ('chovatelske-stanice','chovatelske-kluby')
        AND TRIM(d.name)<>'' AND TRIM(d.slug)<>'' AND d.slug NOT GLOB '*[^a-z0-9-]*'
    ), ordered AS (
      SELECT *, ROW_NUMBER() OVER (PARTITION BY breed_id,category ORDER BY name COLLATE NOCASE,id) AS position
      FROM matches
    ) SELECT breed_id,slug,name,category FROM ordered WHERE position=1`,
  ).all<{ breed_id: number; slug: string; name: string; category: "chovatelske-stanice" | "chovatelske-kluby" }>()
    .then((result) => result.results)
    .catch(() => {
      console.error("breed_finder_directory_relations_unavailable");
      return [];
    });
  const [rows, links] = await Promise.all([candidates, related]);
  const byBreed = new Map<number, Pick<BreedFinderItem, "station" | "club">>();
  for (const link of links) {
    const current = byBreed.get(link.breed_id) ?? {};
    const item = { name: link.name, href: directoryProfileHref({ category: link.category, slug: link.slug }) };
    if (link.category === "chovatelske-stanice") current.station = item;
    else current.club = item;
    byBreed.set(link.breed_id, current);
  }
  return rows.results.map((row) => ({
    ...project({
      slug: row.slug, name: row.name, image: row.image_url, fciGroup: row.fci_group,
      size: row.size, energy: row.energy, trainability: row.trainability,
      children: row.children, otherDogs: row.other_dogs, apartment: row.apartment,
      grooming: row.grooming, preyDrive: row.prey_drive,
    }),
    ...byBreed.get(row.id),
  }));
}

export async function getBreedOfTheDay(dayOfYear: number): Promise<BreedOfTheDayItem | null> {
  try {
    const database = db();
    if (!database) {
      const candidates = rotateBreeds(seedBreeds, dayOfYear);
      return candidates.find((breed) => breed.image.trim()) ?? candidates[0] ?? null;
    }
    // This small projection avoids loading the FCI standard for the homepage.
    const result = await database
      .prepare(
        `SELECT slug,name,image_url,fci_group,fci_section,fci_section_number,size,energy,trainability,intro FROM managed_breeds WHERE id IN (${canonicalBreedIdsForRuntime}) ORDER BY fci_group,name,id`,
      )
      .all<BreedOfTheDayRow>();
    const candidates = rotateBreeds<BreedOfTheDayRow>(result.results, dayOfYear);
    // The first image-backed candidate wins. Check only bounded batches instead of
    // inspecting every breed's image on every homepage render.
    let fallback: (BreedOfTheDayRow & { image: string }) | undefined;
    let selected: (BreedOfTheDayRow & { image: string }) | undefined;
    for (let offset = 0; offset < candidates.length; offset += 8) {
      const batch = candidates
        .slice(offset, offset + 8)
        .map((row) => ({ ...row, image: row.image_url }));
      const checked = await withAvailableBreedImages(batch, env);
      fallback ??= checked[0];
      selected = checked.find((candidate) => candidate.image);
      if (selected) break;
    }
    // Preserve the established no-image fallback contract if every asset is missing.
    const row = selected ?? fallback;
    return row
      ? {
          slug: row.slug,
          name: row.name,
          image: row.image,
          fciGroup: row.fci_group,
          fciSection: publicFciSectionName(row.fci_group, row.fci_section_number, row.fci_section),
          size: publicBreedSize(row.size),
          energy: row.energy,
          trainability: row.trainability,
          intro: row.intro,
        }
      : null;
  } catch (error) {
    console.error("breed_of_the_day_unavailable", error);
    return null;
  }
}
export async function listPublishedBreeds() {
  const database = db();
  if (!database) return seedBreeds;
  const result = await database
    .prepare(`${publicReadSelect} WHERE id IN (${canonicalBreedIdsForRuntime}) ORDER BY fci_group,name`)
    .all<Row>();
  return withAvailableBreedImages(
    result.results.map((row) => fromRow(row, { public: true })),
    env,
  );
}
export async function listFeaturedBreeds(limit = 3) {
  const safeLimit = Math.max(1, Math.min(12, Math.trunc(limit)));
  const database = db();
  if (!database) return seedBreeds.slice(0, safeLimit);
  const result = await database
    .prepare(`${publicReadSelect} WHERE id IN (${canonicalBreedIdsForRuntime}) ORDER BY fci_group,name LIMIT ?`)
    .bind(safeLimit)
    .all<Row>();
  return withAvailableBreedImages(
    result.results.map((row) => fromRow(row, { public: true })),
    env,
  );
}
/** Homepage only needs four fields; avoid decoding complete breed editors/FCI JSON.
 * A failed image request is handled by the client BreedPhoto fallback, so
 * speculative R2 HEAD checks for every featured card must not block HTML SSR.
 * Breed of the day keeps its existing bounded verified-image selection.
 */
export async function listHomepageFeaturedBreeds(
  limit = 6,
): Promise<Array<Pick<Breed, "slug" | "name" | "image" | "intro" | "fciGroup">>> {
  const safeLimit = Math.max(1, Math.min(12, Math.trunc(limit)));
  const rotationOffset = homepageRotationOffset(bratislavaDateKey(), safeLimit);
  const database = db();
  if (!database)
    return homepageRotatingWindow(seedBreeds, rotationOffset, safeLimit).map(({ slug, name, image, intro, fciGroup }) => ({
      slug,
      fciGroup,
      name,
      image: ownedBreedImage(image),
      intro,
    }));
  const result = await database
    .prepare(
      `WITH candidates AS (
        SELECT slug,name,image_url,intro,fci_group,
          ROW_NUMBER() OVER (ORDER BY slug ASC) - 1 AS rotation_index,
          COUNT(*) OVER () AS rotation_count
        FROM managed_breeds
        WHERE id IN (${canonicalBreedIdsForRuntime})
          AND (
            image_url LIKE '/images/%' OR image_url LIKE '/media/%'
            OR image_url LIKE '/migrated-media/%'
            OR image_url LIKE 'https://psipedia.sk/images/%'
            OR image_url LIKE 'https://psipedia.sk/media/%'
            OR image_url LIKE 'https://psipedia.sk/migrated-media/%'
          )
      )
      SELECT slug,name,image_url,intro,fci_group FROM candidates
      ORDER BY ((rotation_index - (? % rotation_count) + rotation_count) % rotation_count) ASC
      LIMIT ?`,
    )
    .bind(rotationOffset, safeLimit)
    .all<{ slug: string; name: string; image_url: string; intro: string; fci_group: number }>();
  return result.results.map((row) => ({
    slug: row.slug,
    fciGroup: row.fci_group,
    name: row.name,
    image: ownedBreedImage(row.image_url),
    intro: row.intro,
  }));
}
export async function getManagedBreed(id: number) {
  const database = requireDb();
  await ensure(database);
  const [breedResult, articleResult, directoryResult] = await database.batch([
    database.prepare(`${readSelect} WHERE id=?`).bind(id),
    database
      .prepare(
        "SELECT article_id AS id FROM breed_article_relations WHERE breed_id=? ORDER BY article_id",
      )
      .bind(id),
    database
      .prepare(
        "SELECT profile_id AS id FROM breed_directory_relations WHERE breed_id=? ORDER BY profile_id",
      )
      .bind(id),
  ]);
  const row = (breedResult.results?.[0] ?? null) as unknown as Row | null;
  if (!row) return null;
  return fromRow(row, {
    articles: (articleResult.results as RelationIdRow[]).map((item) => item.id),
    directory: (directoryResult.results as RelationIdRow[]).map((item) => item.id),
  });
}
const getPublishedBreedUncached = async (slug: string) => {
  const database = db();
  if (!database) return seedBreeds.find((breed) => breed.slug === slug) ?? null;
  const row = await retryTransientPublicRead(() => database
    .prepare(`${readSelect} WHERE slug=? AND ${canonicalBreedWinnerForRuntime("managed_breeds")} LIMIT 1`)
    .bind(slug)
    .first<Row>());
  if (!row) return null;
  const breed = fromRow(row, { public: true });
  breed.image = ownedBreedImage(breed.image);
  breed.gallery = (breed.gallery ?? [])
    .map((item) => ({ ...item, imageUrl: ownedBreedImage(item.imageUrl) }))
    .filter((item) => item.imageUrl);
  return breed;
};
export const getPublishedBreed = cache(getPublishedBreedUncached);

export async function getBreedEditorOptions(selected?: Pick<ManagedBreed, "relatedArticleIds" | "directoryProfileIds">): Promise<BreedEditorOptions> {
  const database = requireDb();
  const [breedsResult, articlesResult, directoryResult] = await database.batch([
    database.prepare(
      "SELECT id,name,fci_number FROM managed_breeds ORDER BY fci_group,name LIMIT 500",
    ),
    database.prepare(
      "SELECT id,title,status FROM managed_articles WHERE id IN (SELECT value FROM json_each(?)) ORDER BY title COLLATE NOCASE",
    ).bind(JSON.stringify(selected?.relatedArticleIds ?? [])),
    database.prepare(
      "SELECT id,name,category,city,region FROM directory_profiles WHERE id IN (SELECT value FROM json_each(?)) AND category IN ('chovatelske-stanice','chovatelske-kluby') ORDER BY category,name",
    ).bind(JSON.stringify(selected?.directoryProfileIds ?? [])),
  ]);
  return {
    breeds: breedsResult.results as BreedEditorOptions["breeds"],
    articles: articlesResult.results as BreedEditorOptions["articles"],
    directoryProfiles: directoryResult.results as BreedEditorOptions["directoryProfiles"],
  };
}

export async function getBreedDetailRelations(
  breed: Pick<ManagedBreed, "id" | "slug" | "name" | "relatedBreedIds">,
): Promise<BreedDetailRelations> {
  const database = db();
  if (!database)
    return {
      articles: [],
      breedingStations: [],
      breedingStationLanding: null,
      breedClubs: [],
      similarBreeds: [],
    };
  const now = new Date().toISOString();
  const articleQuery = database
    .prepare(
      `SELECT DISTINCT a.id,a.slug,a.title,a.excerpt,a.portal_section,a.image_url,a.accent
    FROM breed_article_relations r
    JOIN managed_articles a ON a.id=r.article_id
    WHERE r.breed_id=? AND ${publicArticleRelationTargetSql("a")}
    ORDER BY a.published_at DESC,a.id DESC
    LIMIT 5`,
    )
    .bind(breed.id, now);
  const stationsQuery = database
    .prepare(
      `WITH station_matches AS (
      SELECT DISTINCT d.id,d.slug,d.name,d.category,d.excerpt,d.city,d.region,d.image_url
      FROM breed_directory_relations r
      JOIN directory_profiles d ON d.id=r.profile_id
      WHERE r.breed_id=? AND ${publicDirectoryRelationTargetSql("d")} AND d.category='chovatelske-stanice'
    )
    SELECT station_matches.*, COUNT(*) OVER() AS relation_total
    FROM station_matches
    ORDER BY name COLLATE NOCASE ASC,id ASC
    LIMIT 4`,
    )
    .bind(breed.id);
  const clubsQuery = database
    .prepare(
      `SELECT DISTINCT d.id,d.slug,d.name,d.category,d.excerpt,d.city,d.region,d.image_url
    FROM breed_directory_relations r
    JOIN directory_profiles d ON d.id=r.profile_id
    WHERE r.breed_id=? AND ${publicDirectoryRelationTargetSql("d")} AND d.category='chovatelske-kluby'
    ORDER BY d.name COLLATE NOCASE ASC,d.id ASC
    LIMIT 3`,
    )
    .bind(breed.id);
  const similarQuery = breed.relatedBreedIds.length
    ? database
        .prepare(
          `SELECT b.id,b.slug,b.name,b.image_url,b.fci_group,b.fci_section,b.fci_section_number
        FROM json_each(?) chosen
        JOIN managed_breeds b ON b.id=CAST(chosen.value AS INTEGER)
        WHERE b.id IN (${canonicalBreedIdsForRuntime}) AND b.id<>?
        GROUP BY b.id
        ORDER BY MIN(CAST(chosen.key AS INTEGER)) ASC,b.id ASC
        LIMIT 4`,
        )
        .bind(JSON.stringify(breed.relatedBreedIds), breed.id)
    : database.prepare(
        "SELECT id,slug,name,image_url,fci_group,fci_section,fci_section_number FROM managed_breeds WHERE 0=1 LIMIT 4",
      );
  const [articlesResult, stationsResult, clubsResult, similarResult] = await database.batch([
    articleQuery,
    stationsQuery,
    clubsQuery,
    similarQuery,
  ]);
  const articles = (
    articlesResult.results as Array<{
      id: number;
      slug: string;
      title: string;
      excerpt: string;
      portal_section: string;
      image_url: string | null;
      accent: string;
    }>
  ).map((row) => {
    const portalSection = row.portal_section as ArticlePortalSection;
    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      excerpt: row.excerpt,
      portalSection,
      href: articleHref({ slug: row.slug, portalSection }),
      image: row.image_url,
      accent: "forest" as const,
    };
  });
  const stationTotal = Number(
    (stationsResult.results[0] as { relation_total?: number | string } | undefined)
      ?.relation_total ?? 0,
  );
  const breedingStationLanding =
    stationTotal >= BREEDING_STATION_LANDING_INDEX_THRESHOLD
      ? {
          href: breedingStationBreedLandingPath(breed.slug),
          label: `Chovateľské stanice pre plemeno ${breed.name}`,
        }
      : null;
  const directory = [...stationsResult.results, ...clubsResult.results]
    .map(
      (row) =>
        row as {
          id: number;
          slug: string;
          name: string;
          category: "chovatelske-stanice" | "chovatelske-kluby";
          excerpt: string;
          city: string;
          region: string;
          image_url: string | null;
        },
    )
    .map((row) => ({
      id: row.id,
      slug: row.slug,
      name: row.name,
      href: directoryProfileHref({ category: row.category, slug: row.slug }),
      category: row.category,
      excerpt: row.excerpt,
      city: row.city,
      region: row.region,
      image: row.image_url,
    }));
  const similarBreeds = (
    similarResult.results as Array<{
      id: number;
      slug: string;
      name: string;
      image_url: string;
      fci_group: number;
      fci_section: string;
      fci_section_number: string;
    }>
  ).map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    href: breedProfileHref(row.slug, row.fci_group),
    image: row.image_url,
    fciGroup: row.fci_group,
    fciSection: publicFciSectionName(row.fci_group, row.fci_section_number, row.fci_section),
  }));
  return {
    articles,
    breedingStations: directory.filter((item) => item.category === "chovatelske-stanice"),
    breedingStationLanding,
    breedClubs: directory.filter((item) => item.category === "chovatelske-kluby"),
    similarBreeds: similarBreeds.map((item) => ({ ...item, image: ownedBreedImage(item.image) })),
  };
}

type BreedRatingField =
  | "children"
  | "family"
  | "energy"
  | "trainability"
  | "otherDogs"
  | "apartment"
  | "grooming"
  | "shedding"
  | "preyDrive";

function clean(
  input: ManagedBreedInput,
  preserved?: ManagedBreed,
  allowUnknownDraft = false,
  editedFields?: ReadonlySet<string>,
) {
  const text = (value: unknown, max = 1000) =>
    String(value ?? "")
      .trim()
      .slice(0, max);
  const score = (field: BreedRatingField, value: unknown) => {
    if (allowUnknownDraft && (value === null || value === undefined || value === 0)) {
      if (input.status === "published") {
        // Preserve only pre-existing zeros on unrelated edits. Explicit publication
        // and any attempt to edit a missing rating still require scores.
        const preserveUnknown =
          preserved?.status === "published" &&
          preserved[field] === 0 &&
          value === 0 &&
          editedFields !== undefined &&
          !editedFields.has("status") &&
          !editedFields.has(field);
        if (!preserveUnknown) throw Error("BREED_DRAFT_REQUIRED_RATINGS");
      }
      return 0;
    }
    if(allowUnknownDraft&&(!Number.isInteger(value)||Number(value)<1||Number(value)>5))throw Error("BREED_DRAFT_RATING_INVALID");
    return Math.min(5, Math.max(1, Number(value) || 3));
  };
  const strings = cleanBreedEditorialList;
  const ids = (value: unknown) =>
    Array.isArray(value)
      ? [
          ...new Set(value.map(Number).filter((item) => Number.isSafeInteger(item) && item > 0)),
        ].slice(0, 100)
      : [];
  const slug = text(input.slug, 90)
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  const name = text(input.name, 120);
  if (!slug || !name) throw new Error("Názov a adresa plemena sú povinné.");
  const children = score(
    "children",
    input.status === "published" && editedFields?.has("children")
      ? input.children
      : input.children ?? input.family,
  );
  const family = score("family", input.family);
  const gallery = Array.isArray(input.gallery)
    ? input.gallery
        .slice(0, 30)
        .map((item) => ({
          imageUrl: text(item.imageUrl, 700),
          imageKey: item.imageKey ? text(item.imageKey, 700) : null,
          alt: text(item.alt, 240),
          caption: text(item.caption, 500),
          credit: text(item.credit, 300),
        }))
        .filter((item) => item.imageUrl)
    : [];
  const sources = Array.isArray(input.sources)
    ? input.sources
        .slice(0, 30)
        .map((item) => ({ label: text(item.label, 300), url: text(item.url, 700) }))
        .filter((item) => item.label && /^https?:\/\//i.test(item.url))
    : [];
  const officialFciName = text(input.officialFciName, 200);
  const fciStandard = cleanFciStandard(input.fciStandard);
  for (const [label, value, kind, requireUnit] of [
    ["Výška v kohútiku", input.height, "height", true],
    ["Hmotnosť", input.weight, "weight", true],
    ["Dĺžka života", input.lifespan, "lifespan", true],
    ["FCI výška – pes", fciStandard.vyska_pes_cm, "height", false],
    ["FCI výška – suka", fciStandard.vyska_suka_cm, "height", false],
    ["FCI hmotnosť – pes", fciStandard.hmotnost_pes_kg, "weight", false],
    ["FCI hmotnosť – suka", fciStandard.hmotnost_suka_kg, "weight", false],
  ] as const) {
    const issue = inspectBreedMeasurement(value, kind, { requireUnit }).find(
      (item) => item.severity === "error",
    );
    if (!issue) continue;
    // An unchanged historical value must not block an unrelated Admin edit;
    // edited invalid values still fail strict validation.
    const old =
      label === "Výška v kohútiku"
        ? preserved?.height
        : label === "Hmotnosť"
          ? preserved?.weight
          : label === "Dĺžka života"
            ? preserved?.lifespan
            : label === "FCI výška – pes"
              ? preserved?.fciStandard?.vyska_pes_cm
              : label === "FCI výška – suka"
                ? preserved?.fciStandard?.vyska_suka_cm
                : label === "FCI hmotnosť – pes"
                  ? preserved?.fciStandard?.hmotnost_pes_kg
                  : preserved?.fciStandard?.hmotnost_suka_kg;
    if (preserved && value === old) continue;
    throw new Error(`${label}: ${issue.message}`);
  }
  const rawEditorial = input.editorial ?? {};
  const editorial: BreedEditorial = {
    overview: text(rawEditorial.overview, 8000),
    coatCare: text(rawEditorial.coatCare, 8000),
    familyLife: text(rawEditorial.familyLife, 8000),
    otherDogsLife: text(rawEditorial.otherDogsLife, 8000),
    curiosities: text(rawEditorial.curiosities, 8000),
    commonOwnerMistakes: text(rawEditorial.commonOwnerMistakes, 8000),
    exerciseTip: text(rawEditorial.exerciseTip, 500),
    trainingTip: text(rawEditorial.trainingTip, 500),
    healthTip: text(rawEditorial.healthTip, 500),
    coatTip: text(rawEditorial.coatTip, 500),
    heroTraits: Array.isArray(rawEditorial.heroTraits)
      ? rawEditorial.heroTraits
          .slice(0, 3)
          .map((item) => ({
            label: text(item.label, 80),
            rating: Math.min(5, Math.max(1, Number(item.rating) || 1)),
          }))
          .filter((item) => item.label)
      : [],
  };
  // Preserve an unedited historical sports list byte-for-byte, even if
  // earlier imports contained duplicates. Edited sports remain validated.
  const unchangedLegacySports = Boolean(
    preserved && JSON.stringify(input.sports) === JSON.stringify(preserved.sports),
  );
  const rawSports = Array.isArray(input.sports) ? input.sports.slice(0, 30) : [];
  const sportKeys = new Map<string, BreedSport>();
  const sports: BreedSport[] = unchangedLegacySports ? [...(preserved?.sports ?? [])] : [];
  for (const item of unchangedLegacySports ? [] : rawSports) {
    const key = text(item.key, 80);
    const label = text(item.label, 120);
    const rating = item.rating === null ? null : Number(item.rating);
    if (!key || !label) throw new Error("Každý šport musí mať interný kľúč a názov.");
    if (rating !== null && (!Number.isFinite(rating) || rating < 1 || rating > 5))
      throw new Error(`Šport „${label}“ musí mať vhodnosť od 1 do 5.`);
    const next = { key, label, rating, note: text(item.note, 500) };
    const previous = sportKeys.get(key);
    if (previous) {
      if (previous.label === next.label && previous.rating === next.rating) {
        if (previous.note === next.note || !next.note) continue;
        if (!previous.note) {
          previous.note = next.note;
          continue;
        }
        // Keep both distinct notes when they fit; never truncate conflicting data.
        const combined = `${previous.note} / ${next.note}`;
        if (combined.length <= 500) {
          previous.note = combined;
          continue;
        }
      }
      throw new Error(
        `Šport „${label}“ obsahuje rozdielne duplicitné údaje; skontroluj hodnotenia a poznámky.`,
      );
    }
    sportKeys.set(key, next);
    sports.push(next);
  }
  const fciNumber =
    Number.isSafeInteger(input.fciNumber) && Number(input.fciNumber) > 0
      ? Number(input.fciNumber)
      : null;
  if (input.status === "published") {
    const publicSize = text(input.size, 160);
    const publicCoat = text(input.coat, 200);
    if (isSuspiciousNumericText(publicSize) || isSuspiciousPlaceholderText(publicSize))
      throw new Error("Veľkosť plemena vyzerá ako testovacia alebo poškodená hodnota.");
    if (isSuspiciousPlaceholderText(publicCoat))
      throw new Error("Srsť plemena vyzerá ako testovacia alebo poškodená hodnota.");
    const canonical = cleanEditableSeo(input.seo).canonicalUrl;
    if (canonical && ![
      `https://psipedia.sk/plemena/${slug}`,
      `https://psipedia.sk${breedProfileHref(slug, Number(input.fciGroup))}`,
    ].includes(canonical))
      throw new Error("Kanonický profil plemena musí odkazovať na vlastnú URL.");
  }
  return {
    slug,
    name,
    status: input.status === "published" ? "published" : "draft",
    image: text(input.image, 700),
    imageKey: input.imageKey ? text(input.imageKey, 700) : null,
    gallery,
    fciNumber,
    fciGroup: allowUnknownDraft&&(input.fciGroup===0||input.fciGroup==null)
      ? (input.status==="published"?(()=>{throw Error("BREED_DRAFT_REQUIRED_FCI_GROUP")})():0)
      : Math.min(10, Math.max(1, Number(input.fciGroup) || 1)),
    fciSection: text(input.fciSection, 160),
    fciSectionNumber: text(input.fciSectionNumber, 80),
    officialFciName,
    validStandardDate: input.validStandardDate ? text(input.validStandardDate, 40) : null,
    workingTrial: text(input.workingTrial, 160),
    importKey: input.importKey ? text(input.importKey, 120) : null,
    fciStandard,
    editorial,
    sports,
    relatedBreedIds: ids(input.relatedBreedIds),
    relatedArticleIds: ids(input.relatedArticleIds),
    directoryProfileIds: ids(input.directoryProfileIds),
    editorialComplete: input.editorialComplete !== false,
    origin: text(input.origin, 160),
    group: text(input.group, 160),
    size: text(input.size, 160),
    weight: text(input.weight, 1000),
    height: text(input.height, 1000),
    lifespan: text(input.lifespan, 1000),
    coat: cleanBreedCoatDescription(input.coat),
    energy: score("energy", input.energy),
    trainability: score("trainability", input.trainability),
    family,
    children,
    otherDogs: score("otherDogs", input.otherDogs),
    apartment: score("apartment", input.apartment),
    grooming: score("grooming", input.grooming),
    shedding: score("shedding", input.shedding),
    preyDrive: score("preyDrive", input.preyDrive),
    intro: text(input.intro, 1200),
    character: text(input.character, 8000),
    needs: text(input.needs, 8000),
    history: text(input.history, 8000),
    exercise: text(input.exercise, 8000),
    training: text(input.training, 8000),
    health: text(input.health, 8000),
    healthRisks: strings(input.healthRisks),
    goodFor: strings(input.goodFor),
    consider: strings(input.consider),
    sources,
    accent: "forest" as const,
    seo: cleanEditableSeo(input.seo),
    searchText: normalizeBreedSearchText(
      `${name} ${officialFciName} ${text(input.origin, 160)} ${text(input.group, 160)} ${text(input.fciSection, 160)}`,
    ),
  };
}
function values(value: ReturnType<typeof clean>) {
  return [
    value.slug,
    value.name,
    value.status,
    value.image,
    value.imageKey,
    JSON.stringify(value.gallery),
    value.fciNumber,
    value.fciGroup,
    value.fciSection,
    value.fciSectionNumber,
    value.officialFciName,
    value.validStandardDate,
    value.workingTrial,
    value.importKey,
    JSON.stringify(value.sports),
    value.searchText,
    value.editorialComplete ? 1 : 0,
    value.origin,
    value.group,
    value.size,
    value.weight,
    value.height,
    value.lifespan,
    value.coat,
    value.energy,
    value.trainability,
    value.family,
    value.children,
    value.otherDogs,
    value.apartment,
    value.grooming,
    value.shedding,
    value.preyDrive,
    value.intro,
    value.character,
    value.needs,
    value.history,
    value.exercise,
    value.training,
    value.health,
    JSON.stringify(value.healthRisks),
    JSON.stringify(value.goodFor),
    JSON.stringify(value.consider),
    JSON.stringify(value.sources),
    value.accent,
  ];
}

/** Only physical canonical scalar and canonical list columns. */
const BREED_ROW_VALUE_COLUMNS="slug,name,status,image_url,image_key,gallery_json,fci_number,fci_group,fci_section,fci_section_number,official_fci_name,valid_standard_date,working_trial,import_key,sports_json,search_text,editorial_complete,origin,group_name,size,weight,height,lifespan,coat,energy,trainability,family,children,other_dogs,apartment,grooming,shedding,prey_drive,intro,character,needs,history,exercise,training,health,health_risks_json,good_for_json,consider_json,sources_json,accent".split(",");
function breedValueEntries(value:ReturnType<typeof clean>){
  const raw=values(value);
  if(raw.length!==BREED_ROW_VALUE_COLUMNS.length)throw Error("BREED_SQL_ONLY_VALUE_ORDER_MISMATCH");
  return BREED_ROW_VALUE_COLUMNS.map((column,index)=>({column,value:raw[index]}));
}
function breedSqlOnlyUpdate(value:ReturnType<typeof clean>){
  const active=breedValueEntries(value);
  return {
    sql:"UPDATE managed_breeds SET "+active.map(({column})=>column+"=?").join(",")+
      ",updated_at=?,published_at=CASE WHEN ?='published' THEN COALESCE(published_at,?) ELSE published_at END,updated_by=? WHERE id=? AND updated_at=? RETURNING id",
    params:active.map(({value:cell})=>cell),
  };
}
function breedRelationStatements(
  database: D1Database,
  breedId: number,
  value: ReturnType<typeof clean>,
  user: string,
) {
  const now = new Date().toISOString();
  const statements = [
    database.prepare("DELETE FROM breed_article_relations WHERE breed_id=?").bind(breedId),
    database.prepare("DELETE FROM breed_directory_relations WHERE breed_id=?").bind(breedId),
  ];
  for (const articleId of value.relatedArticleIds)
    statements.push(
      database
        .prepare(
          "INSERT OR IGNORE INTO breed_article_relations (breed_id,article_id,created_at,created_by) SELECT ?,id,?,? FROM managed_articles WHERE id=?",
        )
        .bind(breedId, now, user, articleId),
    );
  for (const profileId of value.directoryProfileIds)
    statements.push(
      database
        .prepare(
          "INSERT OR IGNORE INTO breed_directory_relations (breed_id,profile_id,relation_type,source,created_at,created_by) SELECT ?,id,CASE WHEN category='chovatelske-stanice' THEN 'breeding-station' ELSE 'breed-club' END,'manual',?,? FROM directory_profiles WHERE id=? AND category IN ('chovatelske-stanice','chovatelske-kluby')",
        )
        .bind(breedId, now, user, profileId),
    );
  return statements;
}
async function syncRelations(
  database: D1Database,
  breedId: number,
  value: ReturnType<typeof clean>,
  user: string,
) {
  await database.batch(breedRelationStatements(database, breedId, value, user));
}
export async function createManagedBreed(input: ManagedBreedInput, user: string) {
  const database = requireDb();
  await ensure(database);
  const value = clean(input);
  await assertProfilePublicationIdentity(database,"breeds",null,value.status,value);
  const now = new Date().toISOString();
  const insertColumns=BREED_ROW_VALUE_COLUMNS;
  const insertValues=values(value);
  if(insertColumns.length!==insertValues.length)
    throw Error("BREED_SQL_ONLY_INSERT_COLUMNS_MISMATCH");
  const columns=[...insertColumns,"created_at","updated_at","published_at","created_by","updated_by"];
  const placeholders=Array.from({length:columns.length},()=>"?").join(",");
  const insert=database.prepare(
    `INSERT INTO managed_breeds (${columns.join(",")}) VALUES (${placeholders})`,
  ).bind(...insertValues,now,now,value.status==="published"?now:null,user,user);
  const [result] = await database.batch([
    insert, ...breedSqlV2NewBreedStatements(database, value.slug, value),
    // A genuinely new canonical breed starts with unknown numeric facts and
    // explicitly empty typed lists, not a shadow imported from another page.
    ...[
      database.prepare("INSERT INTO breed_public_facts(breed_id,origin_countries_json,coat_types_json,use_types_json) SELECT id,\'[]\',\'[]\',\'[]\' FROM managed_breeds WHERE slug=?").bind(value.slug),
    ],
  ]);
  const id=Number(result.meta.last_row_id);
  if(!Number.isSafeInteger(id)||id<1)throw Error("BREED_CREATE_ID_INVALID");
  await syncRelations(database, id, value, user);
  await registerCommittedProfileSave("breeds",id,database,user,true);
  return getManagedBreed(id);
}
function nextBreedVersion(expectedUpdatedAt: string) {
  const previous = Date.parse(expectedUpdatedAt);
  if (!Number.isFinite(previous)) throw new BreedUpdateConflictError();
  return new Date(Math.max(Date.now(), previous + 1)).toISOString();
}

/**
 * D1.batch runs these statements inside one transaction. The assertion must be
 * immediately after UPDATE: a failed compare-and-swap raises a SQLite error
 * and rolls back the entire batch, so stale requests cannot rewrite relations.
 */
export function buildManagedBreedUpdateStatements(
  database: D1Database,
  id: number,
  input: ManagedBreedInput,
  user: string,
  expectedUpdatedAt: string,
  nextUpdatedAt: string,
) {
  const value = clean(input);
  const sqlOnly=breedSqlOnlyUpdate(value);
  return [
    database.prepare(sqlOnly.sql).bind(...sqlOnly.params,nextUpdatedAt,value.status,nextUpdatedAt,user,id,expectedUpdatedAt),
    database.prepare(
      "SELECT CASE WHEN changes() = 1 THEN 1 ELSE json_extract('BREED_UPDATE_CONFLICT', '$') END AS breed_update_guard",
    ),
    ...breedRelationStatements(database, id, value, user),
    // Shadow every newly edited FCI/editorial/SEO/relation cell in the SAME
    // CAS-guarded transaction. A stale full form cannot rewrite new SQL.
    ...breedSqlV2FullSnapshotStatements(database,id,value),
    // Read the exact committed version and relations before the batch commits.
    // A later writer must not leak its version into this caller's editor.
    // Return the same canonical SQL projection read by getManagedBreed, never
    // a stale legacy JSON snapshot after the atomic SQL + JSON shadow save.
    database.prepare(`${readSelect} WHERE id=?`).bind(id),
    database
      .prepare(
        "SELECT article_id AS id FROM breed_article_relations WHERE breed_id=? ORDER BY article_id",
      )
      .bind(id),
    database
      .prepare(
        "SELECT profile_id AS id FROM breed_directory_relations WHERE breed_id=? ORDER BY profile_id",
      )
      .bind(id),
  ];
}

/** Intro-only quick edit; preserves FCI identity, relations, SEO and rich fields. */
export async function updateManagedBreedInlineIntro(
  id: number,
  input: string,
  expectedUpdatedAt: string,
) {
  if (
    !Number.isSafeInteger(id) ||
    id < 1 ||
    typeof input !== "string" ||
    !expectedUpdatedAt?.trim()
  )
    throw new Error("Neplatná verzia alebo úvod plemena.");
  const intro = input.trim();
  if (intro.length > 1000) throw new Error("Úvod plemena môže mať najviac 1000 znakov.");
  const database = requireDb();
  await ensure(database);
  const updatedAt = nextBreedVersion(expectedUpdatedAt);
  const result = await database
    .prepare(
      `UPDATE managed_breeds
    SET intro=?, updated_at=?
    WHERE id=? AND updated_at=? RETURNING id`,
    )
    .bind(intro, updatedAt, id, expectedUpdatedAt)
    .first<{ id: number }>();
  if (!result) throw new BreedUpdateConflictError();
  await registerCommittedProfileSave("breeds",result.id,database);
  return getManagedBreed(result.id);
}

export async function updateManagedBreed(
  id: number,
  input: ManagedBreedInput,
  user: string,
  expectedUpdatedAt: string,
) {
  const database = requireDb();
  await ensure(database);
  const now = nextBreedVersion(expectedUpdatedAt);
  if(publicationV3Enabled()&&input.status==="published"){
    const existing=await database.prepare("SELECT status FROM managed_breeds WHERE id=? AND updated_at=?").bind(id,expectedUpdatedAt).first<{status:string}>();
    if(!existing)throw new BreedUpdateConflictError();
    await assertProfilePublicationIdentity(database,"breeds",existing.status,input.status,input,id);
  }
  try {
    const results = await database.batch(
      buildManagedBreedUpdateStatements(
        database,
        id,
        input,
        user,
        expectedUpdatedAt,
        now,
      ),
    );
    if (results[0]?.results?.length !== 1) throw new BreedUpdateConflictError();
    const [breedResult, articleResult, directoryResult] = results.slice(-3);
    const row = (breedResult.results?.[0] ?? null) as unknown as Row | null;
    if (!row) throw new BreedUpdateConflictError();
    await registerCommittedProfileSave("breeds",id,database,user);
    return fromRow(row, {
      articles: (articleResult.results as RelationIdRow[]).map((item) => item.id),
      directory: (directoryResult.results as RelationIdRow[]).map((item) => item.id),
    });
  } catch (error) {
    // A CAS miss leaves the old row and all its links intact.
    // Genuine validation/foreign-key errors on a current row still propagate.
    const current = await database
      .prepare("SELECT updated_at FROM managed_breeds WHERE id=?")
      .bind(id)
      .first<{ updated_at: string }>();
    if (!current || current.updated_at !== expectedUpdatedAt) throw new BreedUpdateConflictError();
    throw error;
  }
  // All successful paths returned the snapshot read inside the transaction.
}
/** Staged combined editor: exact canonical revision, only dirty fields,
 * optional controlled SQL batch and review state in one transaction.
 * Untouched relationship rows, their provenance and historic prose survive. */
export async function saveManagedBreedCombined(input:{
  database:D1Database;before:ManagedBreed;patch:ManagedBreedInput;fields:readonly string[];
  actor:string;expectedRevision:string;reviewOnSave:boolean;
  controlledStatements:(revision:string)=>D1PreparedStatement[];
}){
  const {database:db,before,actor}=input,id=before.id;
  if(before.updatedAt!==input.expectedRevision)throw new BreedUpdateConflictError();
  const now=nextBreedVersion(input.expectedRevision);
  const patch={...input.patch};
  // The current editor owns the legacy family alias via the children score.
  const fields=[...input.fields];
  if(fields.includes("children")&&(before.family===0||before.family===before.children)){
    patch.family=patch.children;fields.push("family");
  }
  const merged=mergeManagedBreedEdit(before,patch);
  if(Object.hasOwn(input.patch,"status")&&input.patch.status!=="published"&&input.patch.status!=="draft")throw Error("BREED_COMBINED_STATUS_INVALID");
  const fieldSet=new Set(fields);
  const editedFields = new Set([...fieldSet, ...Object.keys(patch)]);
  const value = clean(merged, before, true, editedFields);
  const columns:Record<string,string>={...BREED_EVENT_SCALAR_COLUMNS,slug:"slug",status:"status",imageKey:"image_key",
    importKey:"import_key",gallery:"gallery_json",sports:"sports_json",healthRisks:"health_risks_json",
    goodFor:"good_for_json",consider:"consider_json",sources:"sources_json"};
  const selected=new Set<string>();
  const structured:D1PreparedStatement[]=[];
  const readValue=(field:string)=>field.split(".").reduce<unknown>((v,key)=>
    v&&typeof v==="object"?(v as Record<string,unknown>)[key]:undefined,value);
  for(const field of fieldSet){
    if(Object.hasOwn(columns,field)){selected.add(columns[field]);continue;}
    if(["relatedBreedIds","relatedArticleIds","directoryProfileIds"].includes(field))continue;
    if(!/^(?:fciStandard|editorial|seo)\./.test(field))throw Error("BREED_COMBINED_FIELD_UNKNOWN");
    const statements=breedSqlV2DirectFieldStatements(db,id,field,readValue(field)??null);
    if(statements.length!==2)throw Error("BREED_COMBINED_FIELD_UNMAPPED");
    structured.push(...statements);
  }
  if(["name","officialFciName","origin","group","fciSection"].some(field=>fieldSet.has(field)))selected.add("search_text");
  if(fieldSet.has("image")&&!fieldSet.has("imageKey")&&value.image!==before.image){selected.add("image_key");value.imageKey=null;}
  const entries=breedValueEntries(value).filter(entry=>selected.has(entry.column));
  if(entries.length!==selected.size)throw Error("BREED_COMBINED_COLUMN_UNMAPPED");
  const update=db.prepare("UPDATE managed_breeds SET "+
    [...entries.map(entry=>entry.column+"=?"),"updated_at=?","updated_by=?",
      "published_at=CASE WHEN ?='published' THEN COALESCE(published_at,?) ELSE published_at END"].join(",")+
    " WHERE id=? AND updated_at=? AND status<>'archived' "+
    "AND NOT EXISTS(SELECT 1 FROM admin_record_tombstones WHERE kind='breeds' AND record_id=managed_breeds.id) "+
    "RETURNING id")
    .bind(...entries.map(entry=>entry.value),now,actor,value.status,now,id,input.expectedRevision);
  const relations:D1PreparedStatement[]=[];
  for(const [field,table,key] of [
    ["relatedArticleIds","breed_article_relations","article_id"],
    ["directoryProfileIds","breed_directory_relations","profile_id"],
  ] as const){
    if(!fieldSet.has(field))continue;
    const old=before[field],desired=value[field];
    for(const other of old.filter(other=>!desired.includes(other)))relations.push(
      db.prepare("DELETE FROM "+table+" WHERE breed_id=? AND "+key+"=?").bind(id,other));
    for(const other of desired.filter(other=>!old.includes(other))){
      relations.push(field==="relatedArticleIds"?
        db.prepare("INSERT INTO breed_article_relations(breed_id,article_id,created_at,created_by) SELECT ?,id,?,? FROM managed_articles WHERE id=?").bind(id,now,actor,other):
        db.prepare("INSERT INTO breed_directory_relations(breed_id,profile_id,relation_type,source,created_at,created_by) SELECT ?,id,CASE WHEN category='chovatelske-stanice' THEN 'breeding-station' ELSE 'breed-club' END,'manual',?,? FROM directory_profiles WHERE id=? AND category IN ('chovatelske-stanice','chovatelske-kluby')").bind(id,now,actor,other),
        breedSqlV2CasGuard(db));
    }
  }
  if(fieldSet.has("relatedBreedIds")){
    if(value.relatedBreedIds.includes(id))throw Error("BREED_RELATED_SELF");
    relations.push(db.prepare("DELETE FROM breed_related_breeds WHERE breed_id=?").bind(id));
    for(const [position,other] of value.relatedBreedIds.entries())relations.push(
      db.prepare("INSERT INTO breed_related_breeds(breed_id,related_breed_id,position) SELECT ?,id,? FROM managed_breeds WHERE id=?").bind(id,position,other),breedSqlV2CasGuard(db));
  }
  const results=await db.batch([update,
    ...(input.reviewOnSave?reviewOnSaveStatements(db,{type:"BREED",id,revision:now,actor}):[breedSqlV2CasGuard(db)]),
    ...structured,...relations,...input.controlledStatements(now),
    db.prepare(`${readSelect} WHERE id=?`).bind(id),
    db.prepare("SELECT article_id AS id FROM breed_article_relations WHERE breed_id=? ORDER BY article_id").bind(id),
    db.prepare("SELECT profile_id AS id FROM breed_directory_relations WHERE breed_id=? ORDER BY profile_id").bind(id),
  ]);
  if(results.some(row=>!row.success)||results[0]?.results?.length!==1)throw new BreedUpdateConflictError();
  const [breedResult,articleResult,directoryResult]=results.slice(-3);
  const row=breedResult.results?.[0] as unknown as Row|undefined;
  if(!row)throw Error("BREED_COMBINED_RELOAD_FAILED");
  await registerCommittedProfileSave("breeds",id,db,actor);
  return fromRow(row,{articles:(articleResult.results as RelationIdRow[]).map(item=>item.id),
    directory:(directoryResult.results as RelationIdRow[]).map(item=>item.id)});
}

export async function deleteManagedBreed(id: number) {
  const database = requireDb();
  await ensure(database);
  await database.batch([
    database.prepare("DELETE FROM breed_article_relations WHERE breed_id=?").bind(id),
    database.prepare("DELETE FROM breed_directory_relations WHERE breed_id=?").bind(id),
    database.prepare("DELETE FROM managed_breeds WHERE id=?").bind(id),
  ]);
}

export async function bulkUpdateManagedBreedStatus(input: unknown, user: string) {
  const { breeds, status } = validateBulkBreedStatus(input);
  const database = requireDb();
  await ensure(database);
  if(publicationV3Enabled()&&status==="published"){
    await assertBulkPublicationIdentities(database,"breeds",breeds.filter(breed=>breed.status!=="published").map(breed=>breed.id));
  }
  const now = new Date(
    Math.max(Date.now(), ...breeds.map((breed) => Date.parse(breed.updatedAt) + 1)),
  ).toISOString();
  const statement = database
    .prepare(
      `
    WITH requested AS (
      SELECT
        CAST(json_extract(value, '$.id') AS INTEGER) AS id,
        json_extract(value, '$.status') AS status,
        json_extract(value, '$.updatedAt') AS updated_at
      FROM json_each(?)
    )
    UPDATE managed_breeds
    SET status = ?,
        updated_at = ?,
        updated_by = ?,
        published_at = CASE WHEN ? = 'published' THEN COALESCE(published_at, ?) ELSE published_at END
    WHERE id IN (SELECT id FROM requested)
      AND (SELECT COUNT(*)
        FROM managed_breeds b
        JOIN requested r ON b.id = r.id
          AND b.status = r.status
          AND b.updated_at = r.updated_at) = ?
      AND (? <> 'published' OR NOT EXISTS (
        SELECT 1
        FROM managed_breeds b
        JOIN requested r ON b.id = r.id
        WHERE b.fci_number IS NULL
          OR b.fci_number <= 0
          OR COALESCE(TRIM(b.import_key), '') = ''
          OR b.fci_group NOT BETWEEN 1 AND 10
          OR b.energy NOT BETWEEN 1 AND 5 OR b.trainability NOT BETWEEN 1 AND 5
          OR b.family NOT BETWEEN 1 AND 5 OR b.children NOT BETWEEN 1 AND 5
          OR b.other_dogs NOT BETWEEN 1 AND 5 OR b.apartment NOT BETWEEN 1 AND 5
          OR b.grooming NOT BETWEEN 1 AND 5 OR b.shedding NOT BETWEEN 1 AND 5 OR b.prey_drive NOT BETWEEN 1 AND 5
      ))
    RETURNING id
  `,
    )
    .bind(JSON.stringify(breeds), status, now, user, status, now, breeds.length, status);
  const result=publicationV3Enabled()?(await database.batch<{id:number}>([statement,bulkPublicationGuardStatement(database,"breeds",breeds.map(breed=>breed.id),status==="published",now)]))[0]:await statement.all<{id:number}>();
  if (result.results.length !== breeds.length) {
    throw new Error(
      status === "published"
        ? "Niektoré plemeno sa medzičasom zmenilo alebo nemá FCI číslo/importný kľúč. Žiadny publikačný stav nebol zmenený."
        : "Niektoré plemeno sa medzičasom zmenilo alebo bolo odstránené. Žiadny publikačný stav nebol zmenený.",
    );
  }
  return { changed: result.results.length, status, updatedAt: now };
}

export type BreedAdminControlledState = {values:Record<string,unknown>;revision:number;pendingKeys:string[]};
/** Called by the Admin's authenticated editor GET; only reads D1. */
export async function getBreedControlledState(args:{
  database:D1Database;breedId:number;
}):Promise<BreedAdminControlledState> {
  const row=await args.database.prepare(
    "SELECT b.fci_group AS fciGroupSelect,b.fci_section_number AS fciSectionSelect,b.size AS sizeSelect,"+
    "f.height_min_cm AS heightMinCm,f.height_max_cm AS heightMaxCm,f.weight_min_kg AS weightMinKg,f.weight_max_kg AS weightMaxKg,"+
    "f.lifespan_min_years AS lifespanMinYears,f.lifespan_max_years AS lifespanMaxYears,"+
    "f.origin_countries_json AS originCountries,f.coat_types_json AS coatTypes,f.use_types_json AS useTypes,"+
    "COALESCE(c.revision,0) AS revision FROM managed_breeds b LEFT JOIN breed_public_facts f ON f.breed_id=b.id "+
    "LEFT JOIN breed_notion_controlled_values c ON c.breed_id=b.id WHERE b.id=?"
  ).bind(args.breedId).first<Record<string,unknown>>();
  if(!row)throw Error("BREED_CONTROLLED_BREED_MISSING");
  const values:Record<string,unknown>={...emptyBreedControlledValues()};
  for(const field of BREED_CONTROLLED_FIELDS){
    let value=row[field.key];
    if(value===null||value===undefined)continue;
    if(field.type==="multi_select")value=JSON.parse(String(value));
    if(field.key==="fciGroupSelect")value=Number(value)===0?null:String(value);
    if(field.type==="select"&&!field.options?.includes(String(value)))value=null;
    values[field.key]=value;
  }
  return {values,revision:Number(row.revision),pendingKeys:[]};
}

/** Prepare the typed portion of the combined Admin save. The caller must
 * commit these statements with the exact parent CAS, never independently.
 * Shared canonical aliases are reconciled in one place, not written twice. */
export async function prepareCombinedBreedControlledEdit(input:{
  database:D1Database;breedId:number;
  expectedRevision:unknown;changes:unknown;canonicalPatch:Record<string,unknown>;
}){
  if(!input.changes||typeof input.changes!=="object"||Array.isArray(input.changes))throw Error("BREED_CONTROLLED_INPUT_INVALID");
  const changes={...input.changes} as Record<string,unknown>;
  const aliases={fciGroupSelect:"fciGroup",fciSectionSelect:"fciSectionNumber",sizeSelect:"size"} as const;
  const canonicalPatch={...input.canonicalPatch};
  for(const [key,field] of Object.entries(aliases)){
    if(Object.hasOwn(canonicalPatch,field)){
      const raw=canonicalPatch[field];
      const value=validateBreedControlledValue(key,raw===""||raw===null||(key==="fciGroupSelect"&&raw===0)?null:String(raw));
      if(Object.hasOwn(changes,key)&&!sameBreedControlledValue(validateBreedControlledValue(key,changes[key]),value))
        throw Error("BREED_CONTROLLED_ALIAS_CONFLICT");
      changes[key]=value;
    }
    if(Object.hasOwn(changes,key)){
      const value=validateBreedControlledValue(key,changes[key]);
      canonicalPatch[field]=key==="fciGroupSelect"?Number(value):value??"";
    }
  }
  const edited=Object.keys(changes);
  if(!edited.length)return {canonicalPatch,controlled:null,statements:(_revision:string):D1PreparedStatement[]=>[]};
  const current=await getBreedControlledState(input);
  const revision=current.revision;
  if(Object.keys(input.changes as Record<string,unknown>).length&&input.expectedRevision!==revision)throw Error("BREED_CONTROLLED_EDIT_CONFLICT");
  const values={...current.values};
  for(const key of edited)values[key]=validateBreedControlledValue(key,changes[key]);
  const actualChanges=Object.fromEntries(edited.filter(key=>!Object.hasOwn(aliases,key)).map(key=>[key,values[key]]));
  const db=input.database,id=input.breedId;
  const controlled:BreedAdminControlledState={values,revision:revision+1,pendingKeys:[]};
  return {canonicalPatch,controlled,statements:(revision:string):D1PreparedStatement[]=>[
    db.prepare("INSERT INTO breed_notion_controlled_values(breed_id,values_json,notion_values_json,revision,updated_at) VALUES(?,?,'{}',1,?) ON CONFLICT(breed_id) DO UPDATE SET values_json=excluded.values_json,revision=breed_notion_controlled_values.revision+1,updated_at=excluded.updated_at")
      .bind(id,JSON.stringify(values),revision),
    db.prepare("INSERT OR IGNORE INTO breed_public_facts(breed_id) VALUES(?)").bind(id),
    ...breedSqlV2ControlledStatements(db,id,actualChanges),
  ]};
}
