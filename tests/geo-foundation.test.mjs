import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  buildGeoQuery,
  canPreserveConfirmedEventGeo,
  classifyGeoSource,
  geoFingerprintInput,
  isGeoRecordStale,
  normalizeGeoText,
  safeGeoErrorStatus,
  sourceGeoFingerprint,
} from "../lib/geo.ts";
import { buildStructuredExactAddress, chooseGeocoderResult, summarizeGeoDiagnosticResults } from "../lib/geo-service.ts";
import { GeoapifyGeocoder } from "../lib/geoapify-geocoder.ts";
import { GeocoderProviderError } from "../lib/geo-provider.ts";
import {
  approximateGeoQueryUsesOnlyLocality,
  explicitGeoContractBlockReason,
  isSafeAutoGeoCandidate,
  previewExplicitGeoOnboarding,
  runExplicitGeoOnboarding,
  selectGeoCanaryCandidates,
  selectSafeUninitializedGeoCandidates,
  validateExplicitGeoTargetIds,
} from "../lib/geo-operations.ts";

const migration = readFileSync(new URL("../drizzle/0064_geo_foundation.sql", import.meta.url), "utf8");
const geoStore = readFileSync(new URL("../lib/geo-store.ts", import.meta.url), "utf8");
const provider = readFileSync(new URL("../lib/geoapify-geocoder.ts", import.meta.url), "utf8");
const operations = readFileSync(new URL("../lib/geo-operations.ts", import.meta.url), "utf8");
const operationsApi = readFileSync(new URL("../app/api/admin/geo/operations/route.ts", import.meta.url), "utf8");
const geoAdminApi = readFileSync(new URL("../app/api/admin/geo/[targetType]/[id]/route.ts", import.meta.url), "utf8");
const geoAdminComponent = readFileSync(new URL("../components/admin-geo-location.tsx", import.meta.url), "utf8");
const geoOperationsComponent = readFileSync(new URL("../components/admin-geo-operations.tsx", import.meta.url), "utf8");
const inventory = readFileSync(new URL("../scripts/geo-production-inventory.sql", import.meta.url), "utf8");
const publicMapRoute = readFileSync(new URL("../app/api/map/route.ts", import.meta.url), "utf8");
const publicMapQuery = readFileSync(new URL("../lib/map-query.ts", import.meta.url), "utf8");

test("migration is additive with physical FKs, exactly-one-target integrity and partial uniques", () => {
  assert.match(migration, /CREATE TABLE geo_points/);
  assert.match(migration, /directory_profile_id INTEGER REFERENCES directory_profiles\(id\) ON DELETE CASCADE/);
  assert.match(migration, /organization_location_id INTEGER REFERENCES organization_locations\(id\) ON DELETE CASCADE/);
  assert.match(migration, /managed_event_id INTEGER REFERENCES managed_events\(id\) ON DELETE CASCADE/);
  assert.match(migration, /target_type = 'DIRECTORY_PROFILE'/);
  assert.match(migration, /target_type = 'ORGANIZATION_LOCATION'/);
  assert.match(migration, /target_type = 'MANAGED_EVENT'/);
  assert.match(migration, /CREATE UNIQUE INDEX geo_points_directory_unique/);
  assert.match(migration, /CREATE UNIQUE INDEX geo_points_organization_location_unique/);
  assert.match(migration, /CREATE UNIQUE INDEX geo_points_event_unique/);
  assert.doesNotMatch(migration, /INSERT\s+INTO\s+geo_points/i);
});


test("SQLite enforces target, privacy, manual and cascade invariants at runtime", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  db.exec("CREATE TABLE directory_profiles (id INTEGER PRIMARY KEY);");
  db.exec("CREATE TABLE organization_locations (id INTEGER PRIMARY KEY);");
  db.exec("CREATE TABLE managed_events (id INTEGER PRIMARY KEY);");
  db.exec(migration);
  db.exec("INSERT INTO directory_profiles(id) VALUES (1),(2);");
  db.exec("INSERT INTO organization_locations(id) VALUES (1);");
  db.exec("INSERT INTO managed_events(id) VALUES (1);");

  const insert = db.prepare("INSERT INTO geo_points (target_type,directory_profile_id,source_fingerprint,geocode_status,created_at,updated_at) VALUES (?,?,?,?,?,?)");
  insert.run("DIRECTORY_PROFILE", 1, "fp-1", "PENDING", "2026-09-22T00:00:00Z", "2026-09-22T00:00:00Z");

  assert.throws(() => insert.run("DIRECTORY_PROFILE", 1, "fp-dup", "PENDING", "2026-09-22T00:00:00Z", "2026-09-22T00:00:00Z"));
  assert.throws(() => db.prepare("INSERT INTO geo_points (target_type,directory_profile_id,managed_event_id,source_fingerprint,geocode_status,created_at,updated_at) VALUES ('DIRECTORY_PROFILE',2,1,'bad','PENDING','x','x')").run());
  assert.throws(() => db.prepare("INSERT INTO geo_points (target_type,directory_profile_id,public_visibility,public_precision,latitude,longitude,source_fingerprint,geocode_status,created_at,updated_at) VALUES ('DIRECTORY_PROFILE',2,'HIDDEN','MUNICIPALITY',48,18,'bad','PENDING','x','x')").run());
  assert.throws(() => db.prepare("INSERT INTO geo_points (target_type,directory_profile_id,public_visibility,source_fingerprint,geocode_status,created_at,updated_at) VALUES ('DIRECTORY_PROFILE',2,'INVALID','bad','PENDING','x','x')").run());
  assert.throws(() => db.prepare("INSERT INTO geo_points (target_type,directory_profile_id,public_visibility,public_precision,latitude,longitude,manual_override,source_fingerprint,geocode_status,created_at,updated_at) VALUES ('DIRECTORY_PROFILE',2,'APPROXIMATE_PUBLIC','MUNICIPALITY',48,18,1,'bad','RESOLVED','x','x')").run());

  db.exec("DELETE FROM directory_profiles WHERE id=1");
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM geo_points WHERE directory_profile_id=1").get().count, 0);
  db.close();
});

test("database checks enforce public enum contracts and block hidden/unclassified coordinates", () => {
  for (const value of ["EXACT_PUBLIC", "APPROXIMATE_PUBLIC", "HIDDEN"]) assert.match(migration, new RegExp(value));
  for (const value of ["EXACT", "NEIGHBORHOOD", "MUNICIPALITY", "SERVICE_AREA", "APPROXIMATE"]) assert.match(migration, new RegExp(value));
  for (const value of ["PENDING", "RESOLVED", "NEEDS_REVIEW", "FAILED", "STALE", "SKIPPED"]) assert.match(migration, new RegExp(value));
  for (const value of ["GEOCODER", "LOCALITY", "MANUAL", "SOURCE_COORDINATES"]) assert.match(migration, new RegExp(value));
  assert.match(migration, /public_visibility IS NOT NULL OR \(latitude IS NULL AND longitude IS NULL\)/);
  assert.match(migration, /public_visibility <> 'HIDDEN' OR \(latitude IS NULL AND longitude IS NULL\)/);
  assert.match(migration, /geocode_status <> 'RESOLVED'/);
  assert.match(migration, /manual_override = 0/);
});

test("normalization is deterministic, whitespace-safe and preserves Slovak diacritics", () => {
  assert.equal(normalizeGeoText("  Žilina\t  - Hájik  "), "žilina - hájik");
  assert.equal(normalizeGeoText("Kosice"), "kosice");
  assert.notEqual(normalizeGeoText("Košice"), normalizeGeoText("Kosice"));
});

test("legacy directory addresses never auto-become public geo candidates", () => {
  for (const category of ["chovatelske-stanice", "chovatelske-kluby", "treneri", "vencenie", "kynologicke-kluby", "veterinari"]) {
    const result = classifyGeoSource({
      targetType: "DIRECTORY_PROFILE", targetId: 1, label: category, category,
      address: "Súkromná 12", city: "Nitra", district: "Nitra", region: "Nitriansky kraj", countryCode: "SK",
    });
    assert.equal(result.proposedVisibility, null, category);
    assert.equal(result.proposedPrecision, null, category);
    assert.equal(result.requiresReview, true, category);
    assert.equal(result.reasonCode, "PRIVACY_CLASSIFICATION_MISSING", category);
  }
});

test("organization role defaults are conservative", () => {
  const legal = classifyGeoSource({
    targetType: "ORGANIZATION_LOCATION", targetId: 1, label: "Sídlo", locationRole: "LEGAL_SEAT",
    address: "Súkromná 1", city: "Nitra", countryCode: "SK",
  });
  const service = classifyGeoSource({
    targetType: "ORGANIZATION_LOCATION", targetId: 2, label: "Pôsobnosť", locationRole: "SERVICE_AREA",
    address: "Súkromná 1", city: "Nitra", countryCode: "SK",
  });
  assert.equal(legal.proposedVisibility, null);
  assert.equal(legal.requiresReview, true);
  assert.equal(service.proposedVisibility, "APPROXIMATE_PUBLIC");
  assert.equal(service.proposedPrecision, "SERVICE_AREA");
});

test("online events are skipped and city-only events stay approximate", () => {
  assert.equal(classifyGeoSource({
    targetType: "MANAGED_EVENT", targetId: 1, label: "Online", city: "Online", region: "Online",
  }).proposedVisibility, "HIDDEN");
  const cityOnly = classifyGeoSource({
    targetType: "MANAGED_EVENT", targetId: 2, label: "Event", city: "Banská Bystrica", region: "Banskobystrický kraj",
  });
  assert.equal(cityOnly.proposedVisibility, "APPROXIMATE_PUBLIC");
  assert.equal(cityOnly.proposedPrecision, "MUNICIPALITY");
});

test("directory ignores legacy online flag and classifies only normal address/GEO inputs", () => {
  const legacyFlagWithoutAddress = {
    targetType: "DIRECTORY_PROFILE", targetId: 582, label: "Klub", category: "chovatelske-kluby",
    address: "", city: "", district: "", region: "", countryCode: "SK", online: true,
  };
  const missing = classifyGeoSource(legacyFlagWithoutAddress);
  assert.equal(missing.proposedVisibility, null);
  assert.equal(missing.proposedPrecision, null);
  assert.equal(missing.requiresReview, true);
  assert.equal(missing.reasonCode, "SOURCE_INCOMPLETE");

  const physical = classifyGeoSource({
    ...legacyFlagWithoutAddress,
    address: "Hlavná 1",
    city: "Nitra",
    district: "Nitra",
    region: "Nitriansky kraj",
    postalCode: "949 01",
    street: "Hlavná",
    houseNumber: "1",
    addressFormat: "STREET",
    serviceAddressConfirmation: "CONFIRMED_SERVICE_LOCATION",
  });
  assert.equal(physical.proposedVisibility, "EXACT_PUBLIC");
  assert.equal(physical.proposedPrecision, "EXACT");
  assert.equal(physical.requiresReview, false);
});

test("safe rollout initialization excludes review-blocked, hidden and non-geocodable candidates", () => {
  const base = {
    targetType: "MANAGED_EVENT", targetId: 1, label: "Event", category: null, locationRole: null,
    city: "Nitra", district: null, region: "Nitriansky kraj", proposedPrecision: "MUNICIPALITY",
    reasonCode: null, sourceFingerprint: "fp", alreadyInitialized: false,
  };
  assert.equal(isSafeAutoGeoCandidate({
    ...base, proposedVisibility: "APPROXIMATE_PUBLIC", requiresReview: false, normalizedQuery: "Nitra, Slovakia",
  }), true);
  assert.equal(isSafeAutoGeoCandidate({
    ...base, proposedVisibility: "EXACT_PUBLIC", proposedPrecision: "EXACT", requiresReview: true, normalizedQuery: "Hlavná 1, Nitra, Slovakia",
  }), false);
  assert.equal(isSafeAutoGeoCandidate({
    ...base, proposedVisibility: "HIDDEN", requiresReview: false, normalizedQuery: null,
  }), false);
  assert.equal(isSafeAutoGeoCandidate({
    ...base, proposedVisibility: null, requiresReview: true, normalizedQuery: null,
  }), false);
});

test("subsequent SAFE initialization skips already initialized Batch 1 rows before applying the limit", () => {
  const base = {
    targetType: "MANAGED_EVENT", label: "Event", category: null, locationRole: null,
    city: "Nitra", district: null, region: "Nitriansky kraj",
    proposedVisibility: "APPROXIMATE_PUBLIC", proposedPrecision: "MUNICIPALITY",
    requiresReview: false, reasonCode: null, normalizedQuery: "Nitra, Nitriansky kraj, Slovakia",
    sourceFingerprint: "fp",
  };
  const items = [
    ...Array.from({ length: 20 }, (_, index) => ({ ...base, targetId: 47 + index, alreadyInitialized: true })),
    ...Array.from({ length: 25 }, (_, index) => ({ ...base, targetId: 67 + index, alreadyInitialized: false })),
    { ...base, targetId: 200, alreadyInitialized: false, requiresReview: true, proposedVisibility: "EXACT_PUBLIC", proposedPrecision: "EXACT" },
  ];
  const selection = selectSafeUninitializedGeoCandidates(items, 20);
  assert.equal(selection.alreadyInitializedSkipped, 20);
  assert.equal(selection.eligible.length, 25);
  assert.deepEqual(selection.selected.map((item) => item.targetId), Array.from({ length: 20 }, (_, index) => 67 + index));
  assert.equal(selection.selected.some((item) => item.alreadyInitialized), false);
});

test("canary selector never sends review-blocked or hidden candidates and prefers target diversity", () => {
  const base = {
    label: "x", category: null, locationRole: null, city: "Nitra", district: null, region: "Nitriansky kraj",
    proposedPrecision: "MUNICIPALITY", reasonCode: null, sourceFingerprint: "fp", alreadyInitialized: false,
  };
  const items = [
    { ...base, targetType: "DIRECTORY_PROFILE", targetId: 1, proposedVisibility: null, requiresReview: true, normalizedQuery: null },
    { ...base, targetType: "MANAGED_EVENT", targetId: 2, proposedVisibility: "EXACT_PUBLIC", proposedPrecision: "EXACT", requiresReview: true, normalizedQuery: "Hlavná 1, Nitra, Slovakia" },
    { ...base, targetType: "DIRECTORY_PROFILE", targetId: 3, proposedVisibility: "HIDDEN", requiresReview: false, normalizedQuery: null },
    { ...base, targetType: "DIRECTORY_PROFILE", targetId: 4, proposedVisibility: "APPROXIMATE_PUBLIC", requiresReview: false, normalizedQuery: "Nitra, Slovakia" },
    { ...base, targetType: "MANAGED_EVENT", targetId: 5, proposedVisibility: "APPROXIMATE_PUBLIC", requiresReview: false, normalizedQuery: "Trnava, Slovakia" },
    { ...base, targetType: "DIRECTORY_PROFILE", targetId: 6, proposedVisibility: "APPROXIMATE_PUBLIC", requiresReview: false, normalizedQuery: "Žilina, Slovakia" },
  ];
  const selection = selectGeoCanaryCandidates(items, 2);
  assert.deepEqual(selection.selected.map((item) => [item.targetType, item.targetId]), [
    ["DIRECTORY_PROFILE", 4],
    ["MANAGED_EVENT", 5],
  ]);
  assert.equal(selection.eligible.length, 3);
  assert.equal(selection.selected.some((item) => item.requiresReview), false);
});

test("directory geo queries are exact-only and use structured canonical service address", () => {
  const source = {
    targetType: "DIRECTORY_PROFILE", targetId: 1, label: "Veterina", category: "veterinari",
    city: "Zlaté Moravce", district: "Zlaté Moravce", region: "Nitriansky kraj",
    postalCode: "953 01", street: "Hviezdoslavova", houseNumber: "88",
    addressFormat: "STREET", serviceAddressConfirmation: "CONFIRMED_SERVICE_LOCATION",
    countryCode: "SK",
  };
  assert.equal(buildGeoQuery(source, "APPROXIMATE_PUBLIC", "MUNICIPALITY"), null);
  assert.equal(
    buildGeoQuery(source, "EXACT_PUBLIC", "EXACT"),
    "Hviezdoslavova 88, 953 01 Zlaté Moravce, Nitriansky kraj, Slovakia",
  );
});

test("structured exact geocoder request uses canonical directory fields and never parses legacy address", () => {
  assert.deepEqual(buildStructuredExactAddress({
    targetType: "DIRECTORY_PROFILE",
    targetId: 1,
    label: "Veterina",
    category: "veterinari",
    address: "LEGACY 999",
    city: "Zlaté Moravce",
    district: "Zlaté Moravce",
    region: "Nitriansky kraj",
    postalCode: "953 01",
    street: "Hviezdoslavova",
    houseNumber: "88",
    addressFormat: "STREET",
    serviceAddressConfirmation: "CONFIRMED_SERVICE_LOCATION",
    countryCode: "SK",
  }), {
    street: "Hviezdoslavova",
    housenumber: "88",
    postcode: "953 01",
    city: "Zlaté Moravce",
    state: "Nitriansky kraj",
    country: "Slovakia",
  });

  assert.equal(buildStructuredExactAddress({
    targetType: "DIRECTORY_PROFILE",
    targetId: 2,
    label: "Legacy",
    category: "veterinari",
    address: "Hlavná 1",
    city: "Nitra",
    district: "Nitra",
    region: "Nitriansky kraj",
    countryCode: "SK",
  }), null);
});

test("directory exact source fingerprint depends on canonical service-address inputs", async () => {
  const source = {
    targetType: "DIRECTORY_PROFILE", targetId: 1, label: "Profil", category: "veterinari",
    city: "Zlaté Moravce", district: "Zlaté Moravce", region: "Nitriansky kraj",
    postalCode: "953 01", street: "Hviezdoslavova", houseNumber: "88",
    addressFormat: "STREET", serviceAddressConfirmation: "CONFIRMED_SERVICE_LOCATION", countryCode: "SK",
  };
  const input = geoFingerprintInput(source, "EXACT_PUBLIC", "EXACT");
  const a = await sourceGeoFingerprint(input);
  const whitespace = await sourceGeoFingerprint({ ...input, city: "  Zlaté Moravce   " });
  const changed = await sourceGeoFingerprint({ ...input, sourceAddress: "Hviezdoslavova 89\n953 01 Zlaté Moravce" });
  assert.equal(a, whitespace);
  assert.notEqual(a, changed);
  assert.match(input.sourceAddress, /Hviezdoslavova 88/);
  assert.equal(isGeoRecordStale(changed, a), true);
  assert.equal(isGeoRecordStale(a, a), false);
});

test("retry state stays pending only for temporary provider failures before exhaustion", () => {
  assert.equal(safeGeoErrorStatus("RATE_LIMITED", 1), "PENDING");
  assert.equal(safeGeoErrorStatus("PROVIDER_ERROR", 2), "PENDING");
  assert.equal(safeGeoErrorStatus("PROVIDER_ERROR", 3), "FAILED");
  assert.equal(safeGeoErrorStatus("AMBIGUOUS", 1), "NEEDS_REVIEW");
  assert.equal(safeGeoErrorStatus("PRIVATE_HIDDEN", 1), "SKIPPED");
});

test("conservative result chooser rejects ambiguity, wrong country and low confidence", () => {
  const base = {
    latitude: 48.1486, longitude: 17.1077, country: "Slovakia", countryCode: "SK",
    region: "Bratislavský kraj", district: "Bratislava I", city: "Bratislava",
    resultType: "building", confidence: 0.99, cityConfidence: 0.99, streetConfidence: 0.99,
    buildingConfidence: 0.99, matchType: "full_match", provider: "test", provenance: "test",
    sourceLicense: "test", providerResultId: "1",
  };
  assert.equal(chooseGeocoderResult({ results: [base], sourceCity: "Bratislava", precision: "EXACT" }).errorCode, null);
  assert.equal(chooseGeocoderResult({ results: [{ ...base, countryCode: "CZ" }], sourceCity: "Bratislava", precision: "EXACT" }).errorCode, "NO_MATCH");
  assert.equal(chooseGeocoderResult({ results: [{ ...base, confidence: 0.4 }], sourceCity: "Bratislava", precision: "EXACT" }).errorCode, "LOW_CONFIDENCE");
  assert.equal(chooseGeocoderResult({
    results: [base, { ...base, providerResultId: "2", latitude: 48.2, longitude: 17.2, confidence: 0.98 }],
    sourceCity: "Bratislava", precision: "EXACT",
  }).errorCode, "AMBIGUOUS");
});


test("admin geocoder diagnostics expose bounded decision metadata without persisting provider candidates", () => {
  const candidates = summarizeGeoDiagnosticResults([
    {
      latitude: 48.1, longitude: 17.1, country: "Slovakia", countryCode: "SK",
      region: "Bratislavský kraj", district: "Bratislava I", city: "Bratislava",
      resultType: "building", confidence: 0.93, cityConfidence: 1, streetConfidence: 1,
      buildingConfidence: 0.7, matchType: "full_match", provider: "geoapify", provenance: "OSM",
      sourceLicense: "ODbL", providerResultId: "1",
    },
    {
      latitude: 48.2, longitude: 17.2, country: "Slovakia", countryCode: "SK",
      region: "Bratislavský kraj", district: "Bratislava I", city: "Bratislava",
      resultType: "street", confidence: 0.91, cityConfidence: 1, streetConfidence: 0.9,
      buildingConfidence: null, matchType: "match_by_building", provider: "geoapify", provenance: "OSM",
      sourceLicense: "ODbL", providerResultId: "2",
    },
  ]);
  assert.equal(candidates.length, 2);
  assert.deepEqual(Object.keys(candidates[0]).sort(), [
    "buildingConfidence", "city", "cityConfidence", "confidence", "countryCode",
    "district", "matchType", "region", "resultType", "streetConfidence",
  ].sort());
});

test("Geoapify adapter handles disabled, normalized success and 429 retryability with injected fetch", async () => {
  const disabled = new GeoapifyGeocoder({ apiKey: "" });
  assert.equal(disabled.isConfigured(), false);
  await assert.rejects(
    () => disabled.geocodeApproximate({ query: "Nitra, Slovakia", precision: "MUNICIPALITY", countryCode: "SK" }),
    (error) => error instanceof GeocoderProviderError && error.code === "DISABLED" && error.retryable === false,
  );

  const success = new GeoapifyGeocoder({
    apiKey: "test-key",
    fetchImpl: async () => new Response(JSON.stringify({
      results: [{
        lat: 48.3061, lon: 18.0764, country: "Slovakia", country_code: "sk",
        state: "Nitriansky kraj", county: "Nitra", city: "Nitra", result_type: "city", place_id: "fixture",
        rank: { confidence: 0.99, confidence_city_level: 0.99, match_type: "full_match" },
        datasource: { sourcename: "OpenStreetMap", attribution: "© OpenStreetMap contributors", license: "ODbL" },
      }],
    }), { status: 200, headers: { "content-type": "application/json" } }),
  });
  const result = await success.geocodeApproximate({ query: "Nitra, Slovakia", precision: "MUNICIPALITY", countryCode: "SK" });
  assert.equal(result.length, 1);
  assert.equal(result[0].provider, "geoapify");
  assert.equal(result[0].countryCode, "SK");
  assert.match(result[0].sourceLicense, /OpenStreetMap|ODbL/);

  let structuredUrl = "";
  const structured = new GeoapifyGeocoder({
    apiKey: "test-key",
    fetchImpl: async (input) => {
      structuredUrl = String(input);
      return new Response(JSON.stringify({
        results: [{
          lat: 48.72, lon: 21.28, country: "Slovakia", country_code: "sk",
          state: "Košický kraj", city: "Košice", result_type: "building", place_id: "structured",
          rank: { confidence: 1, confidence_city_level: 1, confidence_street_level: 1, confidence_building_level: 1, match_type: "full_match" },
          datasource: { sourcename: "OpenStreetMap", attribution: "© OpenStreetMap contributors", license: "ODbL" },
        }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  await structured.geocodeExact({
    query: "Ždiarska 21, Košice, Slovakia",
    precision: "EXACT",
    countryCode: "SK",
    structuredAddress: {
      housenumber: "21",
      street: "Ždiarska",
      city: "Košice",
      state: "Košický kraj",
      country: "Slovakia",
    },
  });
  const structuredParsed = new URL(structuredUrl);
  assert.equal(structuredParsed.searchParams.get("text"), null);
  assert.equal(structuredParsed.searchParams.get("housenumber"), "21");
  assert.equal(structuredParsed.searchParams.get("street"), "Ždiarska");
  assert.equal(structuredParsed.searchParams.get("city"), "Košice");
  assert.equal(structuredParsed.searchParams.get("state"), "Košický kraj");
  assert.equal(structuredParsed.searchParams.get("country"), "Slovakia");
  assert.equal(structuredParsed.searchParams.get("filter"), "countrycode:sk");

  const limited = new GeoapifyGeocoder({
    apiKey: "test-key",
    fetchImpl: async () => new Response("rate limited", { status: 429 }),
  });
  await assert.rejects(
    () => limited.geocodeExact({ query: "Hlavná 1, Nitra, Slovakia", precision: "EXACT", countryCode: "SK" }),
    (error) => error instanceof GeocoderProviderError && error.code === "RATE_LIMITED" && error.retryable === true,
  );
});

test("Geoapify adapter is server-only, bounded and normalizes provider failures", () => {
  assert.match(provider, /cloudflare:workers/);
  assert.match(provider, /GEOAPIFY_API_KEY/);
  assert.doesNotMatch(provider, /NEXT_PUBLIC/);
  assert.match(provider, /AbortController/);
  assert.match(provider, /response\.status === 429/);
  assert.match(provider, /RATE_LIMITED/);
  assert.match(provider, /limit", "5"/);
  assert.match(provider, /countrycode:/);
  assert.doesNotMatch(provider, /localStorage|window\./);
});

test("manual override is guarded against automatic overwrite and source changes preserve it", () => {
  assert.match(geoStore, /Automatic geocoder nesmie prepísať manual override/);
  assert.match(geoStore, /if \(current\.manualOverride\)[\s\S]*last_error_code='MANUAL_REVIEW'/);
  assert.match(geoStore, /resolution_method='MANUAL'/);
  assert.match(geoStore, /manual_override=1/);
  assert.match(geoStore, /GEO_MANUAL_RESET/);
});

test("exact source changes revoke exact visibility until privacy is reviewed again", () => {
  assert.match(geoStore, /const requiresUnclassifiedReview = !desiredVisibility \|\| classification\.requiresReview/);
  assert.match(geoStore, /public_visibility=NULL, public_precision=NULL/);
  assert.match(geoStore, /geocode_status='NEEDS_REVIEW', last_error_code=\?, last_error_at=\?/);
  assert.match(geoStore, /reasonCode,\n\s*changedFields: \["public_visibility", "public_precision", "source_fingerprint", "geocode_status"\]/);
});

test("pre-migration deployment remains fail-safe when geo_points is not yet applied", () => {
  assert.match(geoStore, /SELECT 1 FROM geo_points LIMIT 1/);
  assert.match(geoAdminApi, /schemaReady/);
  assert.match(geoAdminApi, /Geo migrácia 0064 ešte nie je aplikovaná/);
  assert.match(geoAdminComponent, /!snapshot\.schemaReady/);
  assert.match(geoAdminComponent, /Canonical profil funguje ďalej bez geo operácií/);
});

test("bounded backfill scans the full canonical target window without expanding provider writes", () => {
  const start = operations.indexOf("export async function runGeoBackfillChunk");
  const block = operations.slice(start, start + 5000);
  assert.match(block, /limit:\s*500/);
  assert.match(block, /if \(candidates\.length >= limit\) break/);
  assert.match(block, /requested:\s*limit/);
  assert.match(block, /scanned:\s*preview\.items\.length/);
});

test("bounded backfill UI shows live progress and executes one provider candidate per request", () => {
  assert.match(geoOperationsComponent, /Backfill prebieha:/);
  assert.match(geoOperationsComponent, /limit: 1/);
  assert.match(geoOperationsComponent, /for \(let index = 1; index <= total; index \+= 1\)/);
  assert.match(geoOperationsComponent, /setBackfillReport/);
  assert.match(geoOperationsComponent, /posledný request nemá potvrdený výsledok/i);
});

test("operations are bounded, scoped and full production backfill remains absent", () => {
  assert.match(operations, /Math\.min\(100/);
  assert.match(operations, /Math\.min\(10/);
  assert.match(operations, /Math\.min\(20/);
  assert.match(operations, /safeOnly/);
  assert.match(operations, /alreadyInitializedSkipped/);
  assert.match(operations, /selectSafeUninitializedGeoCandidates/);
  assert.match(operationsApi, /previewSafeGeoInitialization/);
  assert.match(geoOperationsComponent, /Nasledujúci SAFE batch preview/);
  assert.match(operationsApi, /confirm !== "INITIALIZE"/);
  assert.match(operationsApi, /confirm !== "CANARY"/);
  assert.match(operationsApi, /confirm !== "BACKFILL-CHUNK"/);
  assert.match(operationsApi, /Bounded backfill vyžaduje explicitný target type/);
  assert.match(operationsApi, /Safe-only initialization vyžaduje explicitný target type/);
  assert.match(operationsApi, /fullBackfillEnabled: false/);
  assert.match(geoOperationsComponent, /Inicializovať SAFE max\. 20/);
  assert.match(geoOperationsComponent, /Backfill max\. 5/);
  assert.match(geoOperationsComponent, /Vyber target/);
  assert.doesNotMatch(operations + operationsApi + geoOperationsComponent, /geocodeAll|geocode_everything|fullBackfill\s*=\s*true/i);
});


function explicitTestDb({ directory = {}, geo = {} } = {}) {
  const reads = [];
  let writes = 0;
  const pointRow = (id, patch = {}) => ({
    id: 1000 + id,
    target_type: "DIRECTORY_PROFILE",
    directory_profile_id: id,
    organization_location_id: null,
    managed_event_id: null,
    public_visibility: null,
    public_precision: null,
    latitude: null,
    longitude: null,
    resolution_method: null,
    provider: null,
    provenance: null,
    source_license: null,
    normalized_query: null,
    query_fingerprint: null,
    source_fingerprint: "old-fingerprint",
    resolved_source_fingerprint: null,
    geocode_status: "PENDING",
    last_error_code: null,
    last_error_at: null,
    retry_after_at: null,
    attempt_count: 0,
    manual_override: 0,
    manual_updated_at: null,
    manual_updated_by: null,
    last_geocoded_at: null,
    created_at: "2026-09-25T00:00:00Z",
    updated_at: "2026-09-25T00:00:00Z",
    ...patch,
  });
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          const id = Number(args[0]);
          return {
            async first() {
              if (/FROM directory_profiles WHERE id = \?/m.test(sql)) {
                reads.push(["directory", id]);
                return directory[id] ?? null;
              }
              if (/FROM geo_points WHERE directory_profile_id = \?/m.test(sql)) {
                reads.push(["geo", id]);
                const value = geo[id];
                return value ? pointRow(id, value) : null;
              }
              return null;
            },
            async all() { return { results: [] }; },
            async run() {
              writes += 1;
              throw new Error("unexpected write in explicit read-only fixture");
            },
          };
        },
        async first() { return null; },
        async all() { return { results: [] }; },
        async run() {
          writes += 1;
          throw new Error("unexpected write in explicit read-only fixture");
        },
      };
    },
    async batch() { return []; },
  };
  return { db, reads, get writes() { return writes; } };
}

function directoryFixture(id, patch = {}) {
  return {
    id,
    name: "Fixture " + id,
    category: "kynologicke-kluby",
    address: "Súkromná 12",
    city: "Nitra",
    district: "Nitra",
    region: "Nitriansky kraj",
    online: 0,
    status: "published",
    ...patch,
  };
}

test("explicit target IDs are bounded, unique positive safe integers and preserve requested order", () => {
  assert.deepEqual(validateExplicitGeoTargetIds([3, 5, 10]), [3, 5, 10]);
  assert.throws(() => validateExplicitGeoTargetIds([]), /1 až 20/);
  assert.throws(() => validateExplicitGeoTargetIds(Array.from({ length: 21 }, (_, i) => i + 1)), /najviac 20/);
  assert.throws(() => validateExplicitGeoTargetIds([3, 3]), /unique/);
  assert.throws(() => validateExplicitGeoTargetIds([0]), /kladné safe integer/);
  assert.throws(() => validateExplicitGeoTargetIds(["3"]), /kladné safe integer/);
});

test("explicit onboarding contract never silently upgrades or downgrades exact/other target requests", () => {
  assert.equal(explicitGeoContractBlockReason("DIRECTORY_PROFILE", "APPROXIMATE_PUBLIC", "MUNICIPALITY"), null);
  assert.match(explicitGeoContractBlockReason("DIRECTORY_PROFILE", "EXACT_PUBLIC", "EXACT"), /APPROXIMATE_PUBLIC/);
  assert.match(explicitGeoContractBlockReason("MANAGED_EVENT", "APPROXIMATE_PUBLIC", "MUNICIPALITY"), /DIRECTORY_PROFILE/);
});

test("legacy explicit approximate directory query is fail-closed after ADDRESS-1", () => {
  const source = {
    targetType: "DIRECTORY_PROFILE",
    targetId: 3,
    label: "Legacy fixture",
    category: "kynologicke-kluby",
    address: "TAJNÁ ULICA 999",
    city: "Nitra",
    district: "Nitra",
    region: "Nitriansky kraj",
    countryCode: "SK",
    published: true,
  };
  const query = buildGeoQuery(source, "APPROXIMATE_PUBLIC", "MUNICIPALITY");
  assert.equal(query, null);
  assert.equal(approximateGeoQueryUsesOnlyLocality(source, query), false);
});

test("explicit preview touches only requested IDs and blocks missing/unpublished rows", async () => {
  const fixture = explicitTestDb({
    directory: {
      3: directoryFixture(3),
      10: directoryFixture(10, { status: "DRAFT" }),
      11: directoryFixture(11),
    },
  });
  const report = await previewExplicitGeoOnboarding({
    targetType: "DIRECTORY_PROFILE",
    targetIds: [3, 5, 10],
    visibility: "APPROXIMATE_PUBLIC",
    precision: "MUNICIPALITY",
    database: fixture.db,
  });
  assert.deepEqual(report.targetIds, [3, 5, 10]);
  assert.equal(report.items.length, 3);
  assert.equal(report.items[0].eligibleForInitialization, false);
  assert.equal(report.items[0].blockReason, "BLOCK_QUERY");
  assert.equal(report.items[1].blockReason, "SKIP_NOT_FOUND");
  assert.equal(report.items[2].blockReason, "SKIP_NOT_PUBLISHED");
  assert.equal(fixture.reads.some(([, id]) => id === 11), false);
  assert.equal(fixture.writes, 0);
});

test("explicit preview protects manual override and treats current resolved rows as idempotent", async () => {
  const source = {
    targetType: "DIRECTORY_PROFILE",
    targetId: 3,
    label: "Fixture 3",
    category: "kynologicke-kluby",
    address: "Súkromná 12",
    city: "Nitra",
    district: "Nitra",
    region: "Nitriansky kraj",
    countryCode: "SK",
    published: true,
  };
  const fingerprint = await sourceGeoFingerprint(geoFingerprintInput(source, "APPROXIMATE_PUBLIC", "MUNICIPALITY"));

  const manual = explicitTestDb({
    directory: { 3: directoryFixture(3) },
    geo: { 3: { manual_override: 1, source_fingerprint: fingerprint } },
  });
  const manualReport = await previewExplicitGeoOnboarding({
    targetType: "DIRECTORY_PROFILE", targetIds: [3],
    visibility: "APPROXIMATE_PUBLIC", precision: "MUNICIPALITY", database: manual.db,
  });
  assert.equal(manualReport.items[0].blockReason, "BLOCK_QUERY");
  assert.equal(manual.writes, 0);

  const resolved = explicitTestDb({
    directory: { 3: directoryFixture(3) },
    geo: { 3: {
      public_visibility: "APPROXIMATE_PUBLIC",
      public_precision: "MUNICIPALITY",
      source_fingerprint: fingerprint,
      resolved_source_fingerprint: fingerprint,
      geocode_status: "RESOLVED",
      latitude: 48.3,
      longitude: 18.1,
    } },
  });
  const resolvedReport = await previewExplicitGeoOnboarding({
    targetType: "DIRECTORY_PROFILE", targetIds: [3],
    visibility: "APPROXIMATE_PUBLIC", precision: "MUNICIPALITY", database: resolved.db,
  });
  assert.equal(resolvedReport.items[0].alreadyResolved, false);
  assert.equal(resolvedReport.items[0].eligibleForResolve, false);
  assert.equal(resolvedReport.items[0].blockReason, "BLOCK_QUERY");
  assert.equal(resolved.writes, 0);
});

test("explicit execute safely reports provider-missing and partial target blocks without writes", async () => {
  const fixture = explicitTestDb({
    directory: {
      3: directoryFixture(3),
      10: directoryFixture(10, { status: "DRAFT" }),
      11: directoryFixture(11),
    },
  });
  const report = await runExplicitGeoOnboarding({
    targetType: "DIRECTORY_PROFILE",
    targetIds: [3, 5, 10],
    visibility: "APPROXIMATE_PUBLIC",
    precision: "MUNICIPALITY",
    actorRef: "test@example.invalid",
    database: fixture.db,
    providerConfigured: false,
  });
  assert.equal(report.providerConfigured, false);
  assert.equal(report.requested, 3);
  assert.equal(report.items.length, 3);
  assert.deepEqual(report.items.map((item) => item.targetId), [3, 5, 10]);
  assert.equal(report.items[0].outcome, "BLOCK_QUERY");
  assert.equal(report.items[0].errorCode, "BLOCK_QUERY");
  assert.equal(report.items[1].outcome, "SKIP_NOT_FOUND");
  assert.equal(report.items[2].outcome, "SKIP_NOT_PUBLISHED");
  assert.equal(fixture.reads.some(([, id]) => id === 11), false);
  assert.equal(fixture.writes, 0);
});

test("explicit admin API keeps auth, same-origin and explicit confirmation guards", () => {
  assert.match(operationsApi, /getAdminApiUser/);
  assert.match(operationsApi, /sameOriginJson/);
  assert.match(operationsApi, /explicit-preview/);
  assert.match(operationsApi, /explicit-onboard/);
  assert.match(operationsApi, /EXPLICIT-ONBOARD/);
  assert.match(operationsApi, /validateExplicitGeoTargetIds/);
  assert.match(operations, /for \(const targetId of targetIds\)/);
  const explicitStart = operations.indexOf("export async function previewExplicitGeoOnboarding");
  const explicitEnd = operations.indexOf("export function selectGeoCanaryCandidates");
  const explicitBlock = operations.slice(explicitStart, explicitEnd);
  assert.doesNotMatch(explicitBlock, /listGeoCandidateSources/);
});

test("Gate A inventory is SELECT-only and never reads private lost/found storage", () => {
  const withoutComments = inventory.replace(/--.*$/gm, "");
  assert.doesNotMatch(withoutComments, /\b(?:INSERT|UPDATE|DELETE|REPLACE|ALTER|DROP|CREATE)\b/i);
  assert.match(inventory, /lost_found_dog_reports/);
  assert.doesNotMatch(inventory, /FROM\s+lost_found_dog_private_details/i);
  assert.doesNotMatch(inventory, /private_latitude|private_longitude/i);
});

test("generic geo foundation never targets lost/found and MAP-1D keeps the public privacy boundary", () => {
  assert.doesNotMatch(migration, /lost_found/i);
  assert.doesNotMatch(geoStore, /lost_found_dog_private_details|private_latitude|private_longitude/i);
  assert.doesNotMatch(publicMapRoute + publicMapQuery, /lost_found_dog_private_details|private_latitude|private_longitude/i);
  assert.equal(existsSync(new URL("../app/mapa/page.tsx", import.meta.url)), true);
  assert.equal(existsSync(new URL("../app/api/map/route.ts", import.meta.url)), true);
});

 test("confirmed event Google venue survives repeat review but never a changed or private location", async () => {
  const source = { targetType: "MANAGED_EVENT", targetId: 241, label: "Výstava", address: "Výstavná 4", city: "Nitra", region: "Nitriansky kraj", countryCode: "SK", published: true };
  const fingerprint = await sourceGeoFingerprint(geoFingerprintInput(source, "EXACT_PUBLIC", "EXACT"));
  const point = { provider: "google_places", publicVisibility: "EXACT_PUBLIC", publicPrecision: "EXACT", geocodeStatus: "RESOLVED", sourceFingerprint: fingerprint, resolvedSourceFingerprint: fingerprint, latitude: 48.3, longitude: 18.1, manualOverride: false };
  assert.equal(await canPreserveConfirmedEventGeo(source, point), true);
  assert.equal(await canPreserveConfirmedEventGeo({ ...source, label: "Nový názov", published: false }, point), true);
  for (const changed of [{ address: "Iná 5" }, { city: "Trnava" }, { online: true }, { address: "", venue: "" }, { targetType: "ORGANIZATION_LOCATION" }]) {
    assert.equal(await canPreserveConfirmedEventGeo({ ...source, ...changed }, point), false);
  }
  for (const changed of [{ publicVisibility: "HIDDEN" }, { geocodeStatus: "STALE" }, { provider: null }, { latitude: null }, { longitude: 200 }, { resolvedSourceFingerprint: null }, { manualOverride: true }]) {
    assert.equal(await canPreserveConfirmedEventGeo(source, { ...point, ...changed }), false);
  }
  assert.match(geoStore, /if \(requiresUnclassifiedReview && await canPreserveConfirmedEventGeo\(source, current\)\) return current;/);
});
