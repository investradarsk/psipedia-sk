import { env } from "cloudflare:workers";
import { bratislavaDateKey, eventDateTimeIso } from "./events";
import { isGeoSchemaAvailable } from "./geo-store";
import { normalizeDirectorySearchText, sqlNormalizedExpression } from "./directory-store";
import { directoryPublicFacetSql } from "./directory-public-filters";
import { canonicalDirectoryLocation } from "./directory-location-aliases.ts";
import { publicAddressValue, publicEventAddressHasCity, publicServiceAddressHasCity } from "./public-location.ts";
import { canonicalPublicServiceWhere } from "./service-catalog-public-service-filter";
import { directoryCategoryMembershipSql } from "./directory-multi-category";
import {
  MAP_CACHE_TTL_SECONDS,
  MAP_INTERNAL_ROW_LIMIT,
  MAP_MAX_CLUSTERS,
  bboxContains,
  mapClusterGridSize,
  mapResponseMode,
  type MapCategory,
  type MapCluster,
  type MapItem,
  type MapQueryInput,
  type MapResponse,
} from "./map-contract";

type MapBindings = { DB?: D1Database };
export type MapD1Database = Pick<D1Database, "prepare">;

export class MapGeoUnavailableError extends Error {
  readonly code = "MAP_GEO_UNAVAILABLE";
}

export type MapCandidate = {
  geoPointId: number;
  entityType: "service" | "organization" | "event";
  entityId: number;
  organizationLocationId: number | null;
  linkedDirectoryProfileId: number | null;
  name: string;
  slug: string;
  subcategory: string;
  latitude: number;
  longitude: number;
  precision: MapItem["precision"];
  publicVisibility: string | null;
  geocodeStatus: string;
  sourceFingerprint: string;
  resolvedSourceFingerprint: string | null;
  googlePlaceId: string | null;
  googlePlaceSourceFingerprint: string | null;
  city: string;
  district: string;
  region: string;
  address: string;
  searchText: string;
  verified: boolean;
  featured: boolean;
  locationRole: MapItem["locationRole"] | null;
  eventStartDate: string | null;
  eventStartTime: string | null;
  eventEndDate: string | null;
  eventEndTime: string | null;
  canonicalStatus: string;
  archivedAt: string | null;
  cancelled: boolean;
  online: boolean;
  provider: string | null;
};

type CandidateRow = {
  geo_point_id: number;
  entity_type: MapCandidate["entityType"];
  entity_id: number;
  organization_location_id: number | null;
  linked_directory_profile_id: number | null;
  name: string;
  slug: string;
  subcategory: string;
  latitude: number;
  longitude: number;
  precision: MapItem["precision"];
  public_visibility: string | null;
  geocode_status: string;
  source_fingerprint: string;
  resolved_source_fingerprint: string | null;
  google_place_id: string | null;
  google_place_source_fingerprint: string | null;
  city: string;
  district: string;
  region: string;
  address: string;
  search_text: string | null;
  verified: number;
  featured: number;
  location_role: MapItem["locationRole"] | null;
  event_start_date: string | null;
  event_start_time: string | null;
  event_end_date: string | null;
  event_end_time: string | null;
  canonical_status: string;
  archived_at: string | null;
  cancelled: number;
  online: number;
  provider: string | null;
};

function getMapDb(database?: MapD1Database) {
  if (database && typeof database.prepare === "function") return database;
  const bound = (env as unknown as MapBindings).DB;
  return bound && typeof bound.prepare === "function" ? bound : null;
}

function rowToCandidate(row: CandidateRow): MapCandidate {
  return {
    geoPointId: Number(row.geo_point_id),
    entityType: row.entity_type,
    entityId: Number(row.entity_id),
    organizationLocationId:
      row.organization_location_id === null ? null : Number(row.organization_location_id),
    linkedDirectoryProfileId:
      row.linked_directory_profile_id === null ? null : Number(row.linked_directory_profile_id),
    name: row.name,
    slug: row.slug,
    subcategory: row.subcategory,
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    precision: row.precision,
    publicVisibility: row.public_visibility,
    geocodeStatus: row.geocode_status,
    sourceFingerprint: row.source_fingerprint,
    resolvedSourceFingerprint: row.resolved_source_fingerprint,
    googlePlaceId: row.google_place_id,
    googlePlaceSourceFingerprint: row.google_place_source_fingerprint,
    city: row.city,
    district: row.district,
    region: row.region,
    address: row.address,
    searchText: row.search_text ?? "",
    verified: Boolean(row.verified),
    featured: Boolean(row.featured),
    locationRole: row.location_role,
    eventStartDate: row.event_start_date,
    eventStartTime: row.event_start_time,
    eventEndDate: row.event_end_date,
    eventEndTime: row.event_end_time,
    canonicalStatus: row.canonical_status,
    archivedAt: row.archived_at,
    cancelled: Boolean(row.cancelled),
    online: Boolean(row.online),
    provider: row.provider,
  };
}

function bboxSql(query: MapQueryInput) {
  const { south, north, west, east } = query.bbox;
  if (west <= east) {
    return {
      sql: "g.latitude >= ? AND g.latitude <= ? AND g.longitude >= ? AND g.longitude <= ?",
      bindings: [south, north, west, east] as unknown[],
    };
  }
  return {
    sql: "g.latitude >= ? AND g.latitude <= ? AND (g.longitude >= ? OR g.longitude <= ?)",
    bindings: [south, north, west, east] as unknown[],
  };
}

const GEO_PUBLIC_WHERE = `
  g.public_visibility IN ('EXACT_PUBLIC', 'APPROXIMATE_PUBLIC')
  AND g.geocode_status = 'RESOLVED'
  AND g.latitude IS NOT NULL
  AND g.longitude IS NOT NULL
  AND g.resolved_source_fingerprint IS NOT NULL
  AND g.source_fingerprint = g.resolved_source_fingerprint
`;

// Directory free-text services are owned by the SQL relation, not services_json.
const DIRECTORY_MAP_SERVICE_TEXT_SQL =
  "(SELECT group_concat(service_text, ' ') FROM directory_profile_service_texts WHERE profile_id=d.id)";

const D1_LIKE_PATTERN_MAX_BYTES = 50;
const D1_LIKE_WILDCARD_BYTES = 2;

function parameterizedSearch(query: MapQueryInput, expression: string) {
  if (!query.search) return { sql: "", bindings: [] as unknown[] };
  const normalized = normalizeDirectorySearchText(query.search);
  // SQL normalization intentionally handles diacritics but not every punctuation
  // character. A full-phrase LIKE can therefore create false negatives for names
  // such as "IGP – KK". Use normalized alphanumeric tokens as a conservative
  // prefilter and leave exact normalized phrase validation to candidateMatchesQuery().
  //
  // D1 caps LIKE/GLOB patterns at 50 bytes. normalizeDirectorySearchText() emits
  // ASCII-only tokens, so reserving two bytes for % wildcards is sufficient.
  const maxNeedleLength = D1_LIKE_PATTERN_MAX_BYTES - D1_LIKE_WILDCARD_BYTES;
  const tokens = [
    ...new Set(
      normalized
        .split(" ")
        .filter(Boolean)
        .map((token) => token.slice(0, maxNeedleLength)),
    ),
  ];
  if (!tokens.length) return { sql: "", bindings: [] as unknown[] };

  const normalizedExpression = sqlNormalizedExpression(expression);
  return {
    sql: tokens.map(() => ` AND ${normalizedExpression} LIKE ?`).join(""),
    bindings: tokens.map((token) => `%${token}%`) as unknown[],
  };
}

function serviceStatement(query: MapQueryInput, db: MapD1Database, builtinOverridesReady: boolean) {
  const bbox = bboxSql(query);
  const publicFacets = directoryPublicFacetSql(
    query.subcategory ?? "",
    query.facets,
    "d.id",
  );
  const canonicalPublicEnabled =
    (env as unknown as { SERVICE_CATALOG_PUBLIC_FILTERS_ENABLED?: string })
      .SERVICE_CATALOG_PUBLIC_FILTERS_ENABLED === "true";
  const canonicalService = canonicalPublicServiceWhere(
    query.subcategory ?? "",
    query.canonicalService ?? "",
    canonicalPublicEnabled,
    "d",
    builtinOverridesReady,
  );
  const canonicalCategory =
    query.canonicalService && query.subcategory
      ? { clause: "AND " + directoryCategoryMembershipSql("d"), bindings: [query.subcategory, query.subcategory] }
      : { clause: "", bindings: [] as string[] };
  const search = parameterizedSearch(
    query,
    `
    coalesce(d.name, '') || ' ' || coalesce(d.excerpt, '') || ' ' || coalesce(d.description, '') || ' ' ||
    coalesce(${DIRECTORY_MAP_SERVICE_TEXT_SQL}, '') || ' ' || coalesce(d.city, '') || ' ' || coalesce(d.district, '') || ' ' ||
    coalesce(d.region, '')
  `,
  );
  return db
    .prepare(
      `
    SELECT
      g.id AS geo_point_id, 'service' AS entity_type, d.id AS entity_id,
      NULL AS organization_location_id, NULL AS linked_directory_profile_id,
      d.name, d.slug, d.category AS subcategory,
      g.latitude, g.longitude, g.public_precision AS precision,
      g.public_visibility, g.geocode_status, g.source_fingerprint, g.resolved_source_fingerprint,
      g.google_place_id, g.google_place_source_fingerprint,
      d.city, d.district, d.region, d.address,
      (coalesce(d.name, '') || ' ' || coalesce(d.excerpt, '') || ' ' || coalesce(d.description, '') || ' ' ||
        coalesce(${DIRECTORY_MAP_SERVICE_TEXT_SQL}, '') || ' ' || coalesce(d.city, '') || ' ' || coalesce(d.district, '') || ' ' ||
        coalesce(d.region, '')) AS search_text,
      d.verified, d.featured, NULL AS location_role,
      NULL AS event_start_date, NULL AS event_start_time, NULL AS event_end_date, NULL AS event_end_time,
      d.status AS canonical_status, d.archived_at, 0 AS cancelled, d.online,
      g.provider
    FROM geo_points g
    JOIN directory_profiles d ON d.id = g.directory_profile_id
    WHERE g.target_type = 'DIRECTORY_PROFILE'
      AND ${GEO_PUBLIC_WHERE}
      AND g.public_visibility = 'EXACT_PUBLIC'
      AND g.public_precision = 'EXACT'
      AND d.status = 'published'
      AND d.archived_at IS NULL
      AND ${bbox.sql}
      ${search.sql}
      ${publicFacets.clauses.map((clause) => "AND " + clause).join("\n      ")}
      ${canonicalCategory.clause}
      ${canonicalService.clauses.map((clause) => "AND " + clause).join("\n      ")}
    ORDER BY g.id ASC
    LIMIT ?
  `,
    )
    .bind(
      ...bbox.bindings,
      ...search.bindings,
      ...publicFacets.bindings,
      ...canonicalCategory.bindings,
      ...canonicalService.bindings,
      MAP_INTERNAL_ROW_LIMIT,
    );
}

function organizationStatement(query: MapQueryInput, db: MapD1Database) {
  const bbox = bboxSql(query);
  const search = parameterizedSearch(
    query,
    `
    coalesce(o.name, '') || ' ' || coalesce(o.short_description, '') || ' ' || coalesce(o.description, '') || ' ' ||
    coalesce(l.label, '') || ' ' || coalesce(l.city, '') || ' ' || coalesce(l.district, '') || ' ' || coalesce(l.region, '')
  `,
  );
  return db
    .prepare(
      `
    SELECT
      g.id AS geo_point_id, 'organization' AS entity_type, o.id AS entity_id,
      l.id AS organization_location_id, o.directory_profile_id AS linked_directory_profile_id,
      o.name, o.slug, o.type AS subcategory,
      g.latitude, g.longitude, g.public_precision AS precision,
      g.public_visibility, g.geocode_status, g.source_fingerprint, g.resolved_source_fingerprint,
      g.google_place_id, g.google_place_source_fingerprint,
      l.city, l.district, l.region, l.address,
      (coalesce(o.name, '') || ' ' || coalesce(o.short_description, '') || ' ' || coalesce(o.description, '') || ' ' ||
        coalesce(l.label, '') || ' ' || coalesce(l.city, '') || ' ' || coalesce(l.district, '') || ' ' ||
        coalesce(l.region, '')) AS search_text,
      0 AS verified, 0 AS featured, l.role AS location_role,
      NULL AS event_start_date, NULL AS event_start_time, NULL AS event_end_date, NULL AS event_end_time,
      o.status AS canonical_status, o.archived_at, 0 AS cancelled, 0 AS online,
      g.provider
    FROM geo_points g
    JOIN organization_locations l ON l.id = g.organization_location_id
    JOIN help_organizations o ON o.id = l.organization_id
    WHERE g.target_type = 'ORGANIZATION_LOCATION'
      AND ${GEO_PUBLIC_WHERE}
      AND o.status = 'PUBLISHED'
      AND o.archived_at IS NULL
      AND l.id = (
        SELECT cl.id
        FROM organization_locations cl
        WHERE cl.organization_id = o.id
        ORDER BY
          CASE WHEN cl.role = 'SITE' THEN 0 ELSE 1 END,
          cl.is_primary DESC,
          cl.sort_order ASC,
          cl.id ASC
        LIMIT 1
      )
      AND ${bbox.sql}
      ${search.sql}
    ORDER BY g.id ASC
    LIMIT ?
  `,
    )
    .bind(...bbox.bindings, ...search.bindings, MAP_INTERNAL_ROW_LIMIT);
}

function eventStatement(query: MapQueryInput, db: MapD1Database, today: string) {
  const bbox = bboxSql(query);
  const search = parameterizedSearch(
    query,
    `
    coalesce(e.title, '') || ' ' || coalesce(e.excerpt, '') || ' ' || coalesce(e.organizer, '') || ' ' ||
    coalesce(e.venue, '') || ' ' || coalesce(e.event_type, '') || ' ' || coalesce(e.city, '') || ' ' || coalesce(e.region, '')
  `,
  );
  const timing =
    query.eventTiming === "current"
      ? "e.start_date <= ? AND COALESCE(e.end_date, e.start_date) >= ?"
      : query.eventTiming === "upcoming"
        ? "e.start_date > ?"
        : "COALESCE(e.end_date, e.start_date) >= ?";
  const timingBindings = query.eventTiming === "current" ? [today, today] : [today];

  return db
    .prepare(
      `
    SELECT
      g.id AS geo_point_id, 'event' AS entity_type, e.id AS entity_id,
      NULL AS organization_location_id, NULL AS linked_directory_profile_id,
      e.title AS name, e.slug, e.event_type AS subcategory,
      g.latitude, g.longitude, g.public_precision AS precision,
      g.public_visibility, g.geocode_status, g.source_fingerprint, g.resolved_source_fingerprint,
      g.google_place_id, g.google_place_source_fingerprint,
      e.city, '' AS district, e.region, e.address,
      (coalesce(e.title, '') || ' ' || coalesce(e.excerpt, '') || ' ' || coalesce(e.organizer, '') || ' ' ||
        coalesce(e.venue, '') || ' ' || coalesce(e.event_type, '') || ' ' || coalesce(e.city, '') || ' ' ||
        coalesce(e.region, '')) AS search_text,
      0 AS verified, 0 AS featured, NULL AS location_role,
      e.start_date AS event_start_date, e.start_time AS event_start_time,
      e.end_date AS event_end_date, e.end_time AS event_end_time,
      e.status AS canonical_status, NULL AS archived_at, e.cancelled, 0 AS online,
      g.provider
    FROM geo_points g
    JOIN managed_events e ON e.id = g.managed_event_id
    WHERE g.target_type = 'MANAGED_EVENT'
      AND ${GEO_PUBLIC_WHERE}
      AND e.status = 'published'
      AND e.cancelled = 0
      AND e.region <> 'Online'
      AND ${timing}
      AND ${bbox.sql}
      ${search.sql}
    ORDER BY e.start_date ASC, e.start_time ASC, g.id ASC
    LIMIT ?
  `,
    )
    .bind(...timingBindings, ...bbox.bindings, ...search.bindings, MAP_INTERNAL_ROW_LIMIT);
}

export type PublicMapEntityTarget =
  | { entityType: "DIRECTORY_PROFILE"; entityId: number }
  | { entityType: "ORGANIZATION"; entityId: number }
  | { entityType: "MANAGED_EVENT"; entityId: number };

export type PublicEntityMapResult = {
  items: MapItem[];
  attribution?: Array<{ label: string; url?: string }>;
};

function scopedDirectoryStatement(entityId: number, db: MapD1Database) {
  return db
    .prepare(
      `
    SELECT
      g.id AS geo_point_id, 'service' AS entity_type, d.id AS entity_id,
      NULL AS organization_location_id, NULL AS linked_directory_profile_id,
      d.name, d.slug, d.category AS subcategory,
      g.latitude, g.longitude, g.public_precision AS precision,
      g.public_visibility, g.geocode_status, g.source_fingerprint, g.resolved_source_fingerprint,
      g.google_place_id, g.google_place_source_fingerprint,
      d.city, d.district, d.region, d.address,
      (coalesce(d.name, '') || ' ' || coalesce(d.excerpt, '') || ' ' || coalesce(d.description, '') || ' ' ||
        coalesce(${DIRECTORY_MAP_SERVICE_TEXT_SQL}, '') || ' ' || coalesce(d.city, '') || ' ' || coalesce(d.district, '') || ' ' ||
        coalesce(d.region, '')) AS search_text,
      d.verified, d.featured, NULL AS location_role,
      NULL AS event_start_date, NULL AS event_start_time, NULL AS event_end_date, NULL AS event_end_time,
      d.status AS canonical_status, d.archived_at, 0 AS cancelled, d.online,
      g.provider
    FROM geo_points g
    JOIN directory_profiles d ON d.id = g.directory_profile_id
    WHERE g.target_type = 'DIRECTORY_PROFILE'
      AND d.id = ?
      AND ${GEO_PUBLIC_WHERE}
      AND g.public_visibility = 'EXACT_PUBLIC'
      AND g.public_precision = 'EXACT'
      AND d.status = 'published'
      AND d.archived_at IS NULL
    ORDER BY g.id ASC
    LIMIT 2
  `,
    )
    .bind(entityId);
}

function scopedOrganizationStatement(entityId: number, db: MapD1Database) {
  return db
    .prepare(
      `
    SELECT
      g.id AS geo_point_id, 'organization' AS entity_type, o.id AS entity_id,
      l.id AS organization_location_id, o.directory_profile_id AS linked_directory_profile_id,
      o.name, o.slug, o.type AS subcategory,
      g.latitude, g.longitude, g.public_precision AS precision,
      g.public_visibility, g.geocode_status, g.source_fingerprint, g.resolved_source_fingerprint,
      g.google_place_id, g.google_place_source_fingerprint,
      l.city, l.district, l.region, l.address,
      (coalesce(o.name, '') || ' ' || coalesce(o.short_description, '') || ' ' || coalesce(o.description, '') || ' ' ||
        coalesce(l.label, '') || ' ' || coalesce(l.city, '') || ' ' || coalesce(l.district, '') || ' ' ||
        coalesce(l.region, '')) AS search_text,
      0 AS verified, 0 AS featured, l.role AS location_role,
      NULL AS event_start_date, NULL AS event_start_time, NULL AS event_end_date, NULL AS event_end_time,
      o.status AS canonical_status, o.archived_at, 0 AS cancelled, 0 AS online,
      g.provider
    FROM geo_points g
    JOIN organization_locations l ON l.id = g.organization_location_id
    JOIN help_organizations o ON o.id = l.organization_id
    WHERE g.target_type = 'ORGANIZATION_LOCATION'
      AND o.id = ?
      AND ${GEO_PUBLIC_WHERE}
      AND o.status = 'PUBLISHED'
      AND o.archived_at IS NULL
      AND l.id = (
        SELECT cl.id
        FROM organization_locations cl
        WHERE cl.organization_id = o.id
        ORDER BY
          CASE WHEN cl.role = 'SITE' THEN 0 ELSE 1 END,
          cl.is_primary DESC,
          cl.sort_order ASC,
          cl.id ASC
        LIMIT 1
      )
    ORDER BY g.id ASC
    LIMIT 1
  `,
    )
    .bind(entityId);
}

function scopedEventStatement(entityId: number, db: MapD1Database) {
  return db
    .prepare(
      `
    SELECT
      g.id AS geo_point_id, 'event' AS entity_type, e.id AS entity_id,
      NULL AS organization_location_id, NULL AS linked_directory_profile_id,
      e.title AS name, e.slug, e.event_type AS subcategory,
      g.latitude, g.longitude, g.public_precision AS precision,
      g.public_visibility, g.geocode_status, g.source_fingerprint, g.resolved_source_fingerprint,
      g.google_place_id, g.google_place_source_fingerprint,
      e.city, '' AS district, e.region, e.address,
      (coalesce(e.title, '') || ' ' || coalesce(e.excerpt, '') || ' ' || coalesce(e.organizer, '') || ' ' ||
        coalesce(e.venue, '') || ' ' || coalesce(e.event_type, '') || ' ' || coalesce(e.city, '') || ' ' ||
        coalesce(e.region, '')) AS search_text,
      0 AS verified, 0 AS featured, NULL AS location_role,
      e.start_date AS event_start_date, e.start_time AS event_start_time,
      e.end_date AS event_end_date, e.end_time AS event_end_time,
      e.status AS canonical_status, NULL AS archived_at, e.cancelled, 0 AS online,
      g.provider
    FROM geo_points g
    JOIN managed_events e ON e.id = g.managed_event_id
    WHERE g.target_type = 'MANAGED_EVENT'
      AND e.id = ?
      AND ${GEO_PUBLIC_WHERE}
      AND e.status = 'published'
      AND e.cancelled = 0
      AND e.region <> 'Online'
    ORDER BY g.id ASC
    LIMIT 2
  `,
    )
    .bind(entityId);
}

function publicMapAttribution(candidates: MapCandidate[]) {
  return candidates.some((candidate) => candidate.provider?.toLowerCase() === "geoapify")
    ? [
        { label: "Powered by Geoapify", url: "https://www.geoapify.com/" },
        { label: "© OpenStreetMap contributors", url: "https://www.openstreetmap.org/copyright" },
      ]
    : undefined;
}

export async function getPublicMapItemsForEntity(
  target: PublicMapEntityTarget,
  database?: MapD1Database,
  now = new Date(),
): Promise<PublicEntityMapResult> {
  if (!Number.isInteger(target.entityId) || target.entityId <= 0) return { items: [] };
  const db = getMapDb(database);
  if (!db) throw new MapGeoUnavailableError("Map database is unavailable.");

  let schemaReady = false;
  try {
    schemaReady = await isGeoSchemaAvailable(db as D1Database);
  } catch {
    schemaReady = false;
  }
  if (!schemaReady) throw new MapGeoUnavailableError("Geo foundation is unavailable.");

  const statement =
    target.entityType === "DIRECTORY_PROFILE"
      ? scopedDirectoryStatement(target.entityId, db)
      : target.entityType === "ORGANIZATION"
        ? scopedOrganizationStatement(target.entityId, db)
        : scopedEventStatement(target.entityId, db);
  const result = await statement.all<CandidateRow>();
  const today = bratislavaDateKey(now);
  const eligible = result.results
    .map(rowToCandidate)
    .filter((candidate) => isPublicMapCandidate(candidate, today));
  const canonical = deduplicateOrganizationEntities(eligible);

  return {
    items: canonical.map(mapCandidateToItem),
    attribution: publicMapAttribution(canonical),
  };
}

export function isPublicMapCandidate(candidate: MapCandidate, today = bratislavaDateKey()) {
  if (
    candidate.publicVisibility !== "EXACT_PUBLIC" &&
    candidate.publicVisibility !== "APPROXIMATE_PUBLIC"
  )
    return false;
  if (candidate.geocodeStatus !== "RESOLVED") return false;
  if (
    !candidate.resolvedSourceFingerprint ||
    candidate.sourceFingerprint !== candidate.resolvedSourceFingerprint
  )
    return false;
  if (!Number.isFinite(candidate.latitude) || !Number.isFinite(candidate.longitude)) return false;
  if (
    candidate.latitude < -90 ||
    candidate.latitude > 90 ||
    candidate.longitude < -180 ||
    candidate.longitude > 180
  )
    return false;

  if (candidate.entityType === "service") {
    return (
      candidate.canonicalStatus === "published" &&
      candidate.archivedAt === null &&
      candidate.publicVisibility === "EXACT_PUBLIC" &&
      candidate.precision === "EXACT"
    );
  }
  if (candidate.entityType === "organization") {
    return candidate.canonicalStatus === "PUBLISHED" && candidate.archivedAt === null;
  }
  const lastDate = candidate.eventEndDate || candidate.eventStartDate || "";
  return (
    candidate.canonicalStatus === "published" &&
    !candidate.cancelled &&
    candidate.region !== "Online" &&
    Boolean(candidate.eventStartDate) &&
    lastDate >= today
  );
}

function sameText(left: string, right: string) {
  return normalizeDirectorySearchText(left) === normalizeDirectorySearchText(right);
}

function candidateMatchesQuery(candidate: MapCandidate, query: MapQueryInput, today: string) {
  if (!bboxContains(query.bbox, candidate.latitude, candidate.longitude)) return false;
  const category: MapCategory =
    candidate.entityType === "service"
      ? "services"
      : candidate.entityType === "organization"
        ? "organizations"
        : "events";
  if (query.category && query.category !== category) return false;
  // An exact canonical service filter was already SQL-scoped to current
  // primary OR secondary membership. The candidate still carries its primary
  // category for canonical URL generation; do not discard it here.
  if (query.subcategory && !sameText(candidate.subcategory, query.subcategory) &&
      !(candidate.entityType === "service" && query.canonicalService)) return false;
  if (query.region && !sameText(candidate.region, query.region)) return false;
  // The Directory links here with canonical filter names. For service pins,
  // keep both the existing normalized comparison and the verified aliases.
  const matchesLocation = (kind: "district" | "city", value: string) => {
    const current = candidate[kind];
    return (
      sameText(current, value) ||
      (candidate.entityType === "service" &&
        sameText(canonicalDirectoryLocation(kind, current), canonicalDirectoryLocation(kind, value)))
    );
  };
  if (query.district && !matchesLocation("district", query.district)) return false;
  if (query.city && !matchesLocation("city", query.city)) return false;

  if (query.eventType && candidate.entityType !== "event") return false;
  if (query.eventType && candidate.subcategory !== query.eventType) return false;

  if (candidate.entityType === "event") {
    const start = candidate.eventStartDate || "";
    const end = candidate.eventEndDate || start;
    if (query.eventTiming === "current" && !(start <= today && end >= today)) return false;
    if (query.eventTiming === "upcoming" && !(start > today)) return false;
    if (query.eventTiming === "active" && !(end >= today)) return false;
  }

  if (query.search) {
    const needle = normalizeDirectorySearchText(query.search);
    const haystack = normalizeDirectorySearchText(candidate.searchText);
    if (!haystack.includes(needle)) return false;
  }
  return true;
}

function sameCoordinate(left: MapCandidate, right: MapCandidate) {
  return (
    Math.abs(left.latitude - right.latitude) < 1e-8 &&
    Math.abs(left.longitude - right.longitude) < 1e-8
  );
}

export function deduplicateOrganizationEntities(candidates: MapCandidate[]) {
  const seen = new Set<number>();
  return candidates.filter((candidate) => {
    if (candidate.entityType !== "organization") return true;
    if (seen.has(candidate.entityId)) return false;
    seen.add(candidate.entityId);
    return true;
  });
}

export function deduplicateLinkedOrganizationDirectory(
  candidates: MapCandidate[],
  preferOrganizations = true,
) {
  if (!preferOrganizations) return candidates;
  const organizationLinks = candidates.filter(
    (item) => item.entityType === "organization" && item.linkedDirectoryProfileId,
  );
  if (!organizationLinks.length) return candidates;
  return candidates.filter((item) => {
    if (item.entityType !== "service") return true;
    return !organizationLinks.some(
      (organization) =>
        organization.linkedDirectoryProfileId === item.entityId &&
        sameCoordinate(organization, item),
    );
  });
}

function uniqueLocationParts(values: string[]) {
  const seen = new Set<string>();
  return values
    .map((value) => value.trim())
    .filter((value) => {
      if (!value) return false;
      const key = normalizeDirectorySearchText(value);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export function publicDisplayLocation(
  candidate: Pick<MapCandidate, "publicVisibility" | "address" | "city" | "district" | "region">
    & Partial<Pick<MapCandidate, "entityType">>,
) {
  const exact = candidate.publicVisibility === "EXACT_PUBLIC";
  const repeatEventCity = exact && candidate.entityType === "event"
    && publicEventAddressHasCity(candidate.address, candidate.city);
  const repeatServiceCity =
    exact && candidate.entityType === "service" && publicServiceAddressHasCity(candidate.address, candidate.city);
  const city = repeatEventCity || repeatServiceCity ? "" : candidate.city;
  // Suppressing the city must not expose an identical district as a second copy.
  const district =
    repeatServiceCity &&
    normalizeDirectorySearchText(candidate.district) === normalizeDirectorySearchText(candidate.city)
      ? ""
      : candidate.district;
  const values = exact
    ? [publicAddressValue(candidate.address), city, district, candidate.region]
    : [candidate.city, candidate.district, candidate.region];
  return uniqueLocationParts(values).join(" · ") || undefined;
}

export function mapCandidateToItem(candidate: MapCandidate): MapItem {
  const category: MapCategory =
    candidate.entityType === "service"
      ? "services"
      : candidate.entityType === "organization"
        ? "organizations"
        : "events";
  const id =
    candidate.entityType === "organization"
      ? `organization:${candidate.entityId}:location:${candidate.organizationLocationId ?? candidate.geoPointId}`
      : `${candidate.entityType}:${candidate.entityId}`;
  const href =
    candidate.entityType === "service"
      ? `/adresar/${candidate.subcategory}/${candidate.slug}`
      : candidate.entityType === "organization"
        ? `/organizacie/${candidate.slug}`
        : `/podujatia/${candidate.slug}`;

  const item: MapItem = {
    id,
    entityType: candidate.entityType,
    entityId: candidate.entityId,
    name: candidate.name,
    category,
    subcategory: candidate.subcategory || undefined,
    href,
    latitude: candidate.latitude,
    longitude: candidate.longitude,
    precision: candidate.precision,
    displayLocation: publicDisplayLocation(candidate),
    city: candidate.city || undefined,
    district: candidate.district || undefined,
    region: candidate.region || undefined,
  };

  if (
    candidate.googlePlaceId &&
    candidate.googlePlaceSourceFingerprint &&
    candidate.googlePlaceSourceFingerprint === candidate.sourceFingerprint
  ) {
    item.googlePlaceId = candidate.googlePlaceId;
  }

  if (candidate.entityType === "service") {
    item.verified = candidate.verified;
    item.featured = candidate.featured;
  }
  if (candidate.entityType === "event" && candidate.eventStartDate) {
    item.eventStart = eventDateTimeIso(candidate.eventStartDate, candidate.eventStartTime);
    if (candidate.eventEndDate)
      item.eventEnd = eventDateTimeIso(candidate.eventEndDate, candidate.eventEndTime);
  }
  return item;
}

export function clusterMapItems(
  items: MapItem[],
  zoom: number,
  limit = MAP_MAX_CLUSTERS,
): MapCluster[] {
  const grid = mapClusterGridSize(zoom);
  const buckets = new Map<
    string,
    {
      lat: number;
      lng: number;
      count: number;
      services: number;
      organizations: number;
      events: number;
      x: number;
      y: number;
      singletonItem?: MapItem;
      localities: Set<string>;
    }
  >();
  for (const item of items) {
    const x = Math.floor((item.longitude + 180) / grid);
    const y = Math.floor((item.latitude + 90) / grid);
    const key = `${x}:${y}`;
    const bucket = buckets.get(key) ?? {
      lat: 0,
      lng: 0,
      count: 0,
      services: 0,
      organizations: 0,
      events: 0,
      x,
      y,
      singletonItem: item,
      localities: new Set<string>(),
    };
    const locality = item.city || item.district || item.region;
    if (locality && bucket.localities.size < 3) bucket.localities.add(locality);
    bucket.lat += item.latitude;
    bucket.lng += item.longitude;
    bucket.count += 1;
    if (bucket.count > 1) bucket.singletonItem = undefined;
    if (item.category === "services") bucket.services += 1;
    else if (item.category === "organizations") bucket.organizations += 1;
    else bucket.events += 1;
    buckets.set(key, bucket);
  }
  return [...buckets.values()]
    .map((bucket) => ({
      id: `cluster:z${zoom <= 6 ? 6 : zoom <= 8 ? 8 : zoom <= 10 ? 10 : 11}:g${grid}:x${bucket.x}:y${bucket.y}`,
      label: [...bucket.localities].join(" · ") || undefined,
      latitude: bucket.lat / bucket.count,
      longitude: bucket.lng / bucket.count,
      count: bucket.count,
      categoryCounts: {
        services: bucket.services,
        organizations: bucket.organizations,
        events: bucket.events,
      },
      singletonItem: bucket.count === 1 ? bucket.singletonItem : undefined,
    }))
    .sort((left, right) => right.count - left.count || left.id.localeCompare(right.id))
    .slice(0, Math.max(1, Math.min(MAP_MAX_CLUSTERS, limit)));
}

async function loadCandidates(query: MapQueryInput, db: MapD1Database, today: string) {
  const statements: Array<Promise<D1Result<CandidateRow>>> = [];
  const eventOnly = Boolean(query.eventType);
  // Match the public Directory listing: the original static categories are
  // authoritative only until migration 0149 is present. Once it is present,
  // the same D1 builtin override controls BOTH list and map eligibility.
  const builtinOverridesReady = Boolean(
    !eventOnly &&
    (!query.category || query.category === "services") &&
    query.canonicalService &&
    (env as unknown as {SERVICE_CATALOG_PUBLIC_FILTERS_ENABLED?:string})
      .SERVICE_CATALOG_PUBLIC_FILTERS_ENABLED === "true" &&
    await db.prepare(
      "SELECT name FROM sqlite_schema WHERE type='table' AND name='service_catalog_builtin_overrides' LIMIT 1",
    ).first<{name:string}>(),
  );
  if (!eventOnly && (!query.category || query.category === "services"))
    statements.push(serviceStatement(query, db, builtinOverridesReady).all<CandidateRow>());
  if (!eventOnly && (!query.category || query.category === "organizations"))
    statements.push(organizationStatement(query, db).all<CandidateRow>());
  if (eventOnly || !query.category || query.category === "events")
    statements.push(eventStatement(query, db, today).all<CandidateRow>());
  const results = await Promise.all(statements);
  return {
    candidates: results.flatMap((result) => result.results.map(rowToCandidate)),
    sourceTruncated: results.some((result) => result.results.length >= MAP_INTERNAL_ROW_LIMIT),
  };
}

export async function queryPublicMap(
  query: MapQueryInput,
  database?: MapD1Database,
  now = new Date(),
): Promise<MapResponse> {
  const db = getMapDb(database);
  if (!db) throw new MapGeoUnavailableError("Map database is unavailable.");
  let schemaReady = false;
  try {
    schemaReady = await isGeoSchemaAvailable(db as D1Database);
  } catch {
    schemaReady = false;
  }
  if (!schemaReady) throw new MapGeoUnavailableError("Geo foundation is unavailable.");

  const today = bratislavaDateKey(now);
  const loaded = await loadCandidates(query, db, today);
  const eligible = loaded.candidates.filter((candidate) => isPublicMapCandidate(candidate, today));
  const singleAddressOrganizations = deduplicateOrganizationEntities(eligible);
  const deduped = deduplicateLinkedOrganizationDirectory(
    singleAddressOrganizations,
    query.category !== "services",
  );
  const filtered = deduped.filter((candidate) => candidateMatchesQuery(candidate, query, today));
  const matched = filtered.length;
  const items = filtered.map(mapCandidateToItem);
  const attribution = publicMapAttribution(filtered);
  const mode = mapResponseMode(query);

  if (mode === "clusters") {
    const clusters = clusterMapItems(items, query.zoom);
    return {
      mode,
      clusters,
      meta: {
        count: clusters.length,
        matched,
        truncated: loaded.sourceTruncated || clusters.length >= MAP_MAX_CLUSTERS,
        bbox: query.bbox,
        zoom: query.zoom,
        cacheTtlSeconds: MAP_CACHE_TTL_SECONDS,
        attribution,
      },
    };
  }

  const limited = items.slice(0, query.limit);
  return {
    mode,
    items: limited,
    meta: {
      count: limited.length,
      matched,
      truncated: loaded.sourceTruncated || matched > limited.length,
      bbox: query.bbox,
      zoom: query.zoom,
      cacheTtlSeconds: MAP_CACHE_TTL_SECONDS,
      attribution,
    },
  };
}
