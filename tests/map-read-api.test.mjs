import assert from "node:assert/strict";
import test from "node:test";
import {
  MAP_MAX_ITEMS,
  MapQueryValidationError,
  bboxContains,
  mapClusterGridSize,
  mapResponseMode,
  parseMapQuery,
} from "../lib/map-contract.ts";
import {
  MapGeoUnavailableError,
  clusterMapItems,
  deduplicateLinkedOrganizationDirectory,
  getPublicMapItemsForEntity,
  isPublicMapCandidate,
  mapCandidateToItem,
  publicDisplayLocation,
  queryPublicMap,
} from "../lib/map-query.ts";

const NOW = new Date("2026-09-22T12:00:00.000Z");

function params(overrides = {}) {
  return new URLSearchParams({
    north: "50",
    south: "47",
    east: "23",
    west: "16",
    zoom: "12",
    ...overrides,
  });
}

function row(overrides = {}) {
  const value = {
    geo_point_id: 1,
    entity_type: "service",
    entity_id: 1,
    organization_location_id: null,
    linked_directory_profile_id: null,
    name: "Veterina Nitra",
    slug: "veterina-nitra",
    subcategory: "veterinari",
    latitude: 48.306,
    longitude: 18.086,
    precision: "EXACT",
    public_visibility: "EXACT_PUBLIC",
    geocode_status: "RESOLVED",
    source_fingerprint: "same",
    resolved_source_fingerprint: "same",
    city: "Nitra",
    district: "Nitra",
    region: "Nitriansky kraj",
    address: "Verejná 1",
    search_text: "",
    verified: 1,
    featured: 0,
    location_role: null,
    event_start_date: null,
    event_start_time: null,
    event_end_date: null,
    event_end_time: null,
    canonical_status: "published",
    archived_at: null,
    cancelled: 0,
    online: 0,
    provider: null,
    ...overrides,
  };
  if (!Object.prototype.hasOwnProperty.call(overrides, "search_text")) {
    value.search_text = `${value.name} ${value.city} ${value.district} ${value.region}`;
  }
  return value;
}

function fakeDb(seed = {}, schemaReady = true) {
  return {
    prepare(sql) {
      const statement = {
        bindings: [],
        bind(...bindings) {
          this.bindings = bindings;
          return this;
        },
        async first() {
          if (sql.includes("SELECT 1 FROM geo_points")) {
            if (!schemaReady) throw new Error("no such table: geo_points");
            return { ok: 1 };
          }
          return null;
        },
        async all() {
          if (sql.includes("JOIN directory_profiles")) return { results: seed.services ?? [] };
          if (sql.includes("JOIN organization_locations")) return { results: seed.organizations ?? [] };
          if (sql.includes("JOIN managed_events")) return { results: seed.events ?? [] };
          return { results: [] };
        },
      };
      return statement;
    },
  };
}

test("bbox/zoom validation supports antimeridian and rejects malformed values", () => {
  assert.equal(parseMapQuery(params()).zoom, 12);
  const crossing = parseMapQuery(params({ west: "170", east: "-170" }));
  assert.equal(bboxContains(crossing.bbox, 48, 179), true);
  assert.equal(bboxContains(crossing.bbox, 48, -179), true);
  assert.equal(bboxContains(crossing.bbox, 48, 0), false);
  assert.throws(() => parseMapQuery(params({ north: "NaN" })), MapQueryValidationError);
  assert.throws(() => parseMapQuery(params({ north: "47" })), /latitude/);
  assert.throws(() => parseMapQuery(params({ zoom: "22" })), /zoom/);
  assert.throws(() => parseMapQuery(params({ category: "secret" })), /category/);
  assert.throws(() => parseMapQuery(params({ search: "x" })), /at least 2/);
  assert.throws(() => parseMapQuery(params({ limit: String(MAP_MAX_ITEMS + 1) })), /limit/);
  assert.throws(() => parseMapQuery(params({ mystery: "1" })), /Unknown parameter/);
});

test("zoom and large viewport select deterministic aggregate mode", () => {
  const low = parseMapQuery(params({ zoom: "7" }));
  const high = parseMapQuery(params({ north: "49", south: "48", east: "19", west: "17", zoom: "12" }));
  assert.equal(mapResponseMode(low), "clusters");
  assert.equal(mapResponseMode(high), "items");
  assert.equal(mapClusterGridSize(6), 1);
  assert.equal(mapClusterGridSize(8), 0.5);
  assert.equal(mapClusterGridSize(10), 0.2);
  assert.equal(mapClusterGridSize(12), 0.1);
});

test("public eligibility is fail-closed for hidden, stale, review, failed, unpublished and stale fingerprints", () => {
  const candidate = {
    geoPointId: 1, entityType: "service", entityId: 1, organizationLocationId: null, linkedDirectoryProfileId: null,
    name: "A", slug: "a", subcategory: "veterinari", latitude: 48, longitude: 18, precision: "EXACT",
    publicVisibility: "EXACT_PUBLIC", geocodeStatus: "RESOLVED", sourceFingerprint: "a", resolvedSourceFingerprint: "a",
    city: "Nitra", district: "Nitra", region: "Nitriansky kraj", address: "A 1", searchText: "a",
    verified: false, featured: false, locationRole: null, eventStartDate: null, eventStartTime: null,
    eventEndDate: null, eventEndTime: null, canonicalStatus: "published", archivedAt: null,
    cancelled: false, online: false, provider: null,
  };
  assert.equal(isPublicMapCandidate(candidate, "2026-09-22"), true);
  for (const patch of [
    { publicVisibility: "HIDDEN" },
    { publicVisibility: null },
    { geocodeStatus: "STALE" },
    { geocodeStatus: "NEEDS_REVIEW" },
    { geocodeStatus: "FAILED" },
    { geocodeStatus: "PENDING" },
    { resolvedSourceFingerprint: "other" },
    { canonicalStatus: "draft" },
    { archivedAt: "2026-09-22T00:00:00Z" },
  ]) assert.equal(isPublicMapCandidate({ ...candidate, ...patch }, "2026-09-22"), false);
  assert.equal(isPublicMapCandidate({ ...candidate, publicVisibility: "APPROXIMATE_PUBLIC", precision: "MUNICIPALITY" }, "2026-09-22"), false);
  assert.equal(isPublicMapCandidate({ ...candidate, online: true }, "2026-09-22"), true, "physical + online exact service remains map-eligible");
});

test("approximate public display never includes source street while exact may include approved address", () => {
  const base = { publicVisibility: "APPROXIMATE_PUBLIC", address: "Súkromná 99", city: "Nitra", district: "Nitra", region: "Nitriansky kraj" };
  assert.equal(publicDisplayLocation(base), "Nitra · Nitriansky kraj");
  assert.equal(publicDisplayLocation({ ...base, publicVisibility: "EXACT_PUBLIC" }), "Súkromná 99 · Nitra · Nitriansky kraj");
});

test("event map labels keep coordinates and omit a city already present in an exact address", () => {
  const address = "Most pri Bratislave (GPS: 48.154485, 17.259921)";
  const event = {
    entityType: "event", publicVisibility: "EXACT_PUBLIC", address, city: "Most pri Bratislave",
    district: "", region: "Bratislavský kraj",
  };
  assert.equal(publicDisplayLocation(event), address + " · Bratislavský kraj");
  assert.equal(publicDisplayLocation({ ...event, publicVisibility: "APPROXIMATE_PUBLIC" }),
    "Most pri Bratislave · Bratislavský kraj");
  assert.equal(publicDisplayLocation({ ...event, entityType: "service" }),
    address + " · Most pri Bratislave · Bratislavský kraj");
});

test("exact service map labels preserve the original address with postal code and omit duplicate city and district", () => {
  const address = "Ľ. Podjavorinskej 1809/125, 953 01 Zlaté Moravce";
  const service = {
    entityType: "service",
    publicVisibility: "EXACT_PUBLIC",
    address,
    city: "Zlaté Moravce",
    district: "Zlaté Moravce",
    region: "Nitriansky kraj",
  };
  assert.equal(publicDisplayLocation(service), address + " · Nitriansky kraj");
  assert.equal(
    publicDisplayLocation({ ...service, district: "Nitra" }),
    address + " · Nitra · Nitriansky kraj",
  );
  for (const publicVisibility of ["APPROXIMATE_PUBLIC", "PRIVATE"]) {
    assert.equal(publicDisplayLocation({ ...service, publicVisibility }), "Zlaté Moravce · Nitriansky kraj");
  }
  for (const entityType of ["event", "organization"]) {
    assert.equal(
      publicDisplayLocation({ ...service, entityType }),
      address + " · Nitriansky kraj",
    );
  }
});

test("service city matching requires a full address component and keeps punctuation on display", () => {
  const service = {
    entityType: "service",
    publicVisibility: "EXACT_PUBLIC",
    city: "Zlaté Moravce",
    district: "",
    region: "Nitriansky kraj",
  };
  for (const address of ["Hlavná 1, 95301 Zlaté Moravce.", "Hlavná 1, Zlaté Moravce."]) {
    assert.equal(publicDisplayLocation({ ...service, address }), address + " · Nitriansky kraj");
  }
  for (const address of ["Hlavná 1, 953 01 Zlaté Moravce - Prílepy", "Hlavná 1, Nitra"]) {
    assert.equal(publicDisplayLocation({ ...service, address }), address + " · Zlaté Moravce · Nitriansky kraj");
  }
});

test("linked organization-directory dedup prefers organization only with explicit relationship and same marker", () => {
  const service = {
    geoPointId: 1, entityType: "service", entityId: 15, organizationLocationId: null, linkedDirectoryProfileId: null,
    latitude: 48.1, longitude: 18.1,
  };
  const organization = {
    geoPointId: 2, entityType: "organization", entityId: 9, organizationLocationId: 20, linkedDirectoryProfileId: 15,
    latitude: 48.1, longitude: 18.1,
  };
  const unrelated = { ...service, geoPointId: 3, entityId: 16 };
  assert.deepEqual(
    deduplicateLinkedOrganizationDirectory([service, organization, unrelated]).map((item) => item.geoPointId),
    [2, 3],
  );
  assert.deepEqual(
    deduplicateLinkedOrganizationDirectory([service, { ...organization, longitude: 18.2 }]).map((item) => item.geoPointId),
    [1, 2],
  );
});

test("shared physical coordinates remain separate MapItems and clusters only aggregate presentation", () => {
  const serviceA = mapCandidateToItem({
    geoPointId: 1, entityType: "service", entityId: 1, organizationLocationId: null, linkedDirectoryProfileId: null,
    name: "A", slug: "a", subcategory: "veterinari", latitude: 48.3, longitude: 18.1, precision: "EXACT",
    publicVisibility: "EXACT_PUBLIC", geocodeStatus: "RESOLVED", sourceFingerprint: "x", resolvedSourceFingerprint: "x",
    city: "Nitra", district: "Nitra", region: "Nitriansky kraj", address: "A", searchText: "a",
    verified: false, featured: false, locationRole: null, eventStartDate: null, eventStartTime: null,
    eventEndDate: null, eventEndTime: null, canonicalStatus: "published", archivedAt: null,
    cancelled: false, online: false, provider: null,
  });
  const serviceB = { ...serviceA, id: "service:2", entityId: 2, name: "B" };
  const clusters = clusterMapItems([serviceA, serviceB], 7);
  assert.equal(clusters.length, 1);
  assert.equal(clusters[0].count, 2);
  assert.equal(clusters[0].categoryCounts.services, 2);
  assert.match(clusters[0].id, /^cluster:/);
});

test("seeded query layer combines filters, privacy, publication, event lifecycle and dedup", async () => {
  const services = [
    row({ geo_point_id: 1, entity_id: 1, name: "Veterina Nitra", slug: "vet-nitra" }),
    row({ geo_point_id: 2, entity_id: 2, name: "Hidden", slug: "hidden", public_visibility: "HIDDEN" }),
    row({ geo_point_id: 3, entity_id: 3, name: "Stale", slug: "stale", geocode_status: "STALE" }),
    row({ geo_point_id: 4, entity_id: 4, name: "Shared A", slug: "shared-a", latitude: 48.31, longitude: 18.09 }),
    row({ geo_point_id: 5, entity_id: 5, name: "Shared B", slug: "shared-b", latitude: 48.31, longitude: 18.09 }),
    row({ geo_point_id: 6, entity_id: 10, name: "Linked Directory", slug: "linked-directory", latitude: 48.32, longitude: 18.11 }),
    row({
      geo_point_id: 7, entity_id: 7, name: "Sensitive breeder", slug: "breeder", subcategory: "chovatelske-stanice",
      public_visibility: "APPROXIMATE_PUBLIC", precision: "MUNICIPALITY", address: "Neverejná 77",
    }),
  ];
  const organizations = [
    row({
      geo_point_id: 20, entity_type: "organization", entity_id: 100, organization_location_id: 501,
      linked_directory_profile_id: 10, name: "Linked Organization", slug: "linked-org", subcategory: "CIVIC_ASSOCIATION",
      latitude: 48.32, longitude: 18.11, location_role: "SITE", canonical_status: "PUBLISHED",
      verified: 0, featured: 0, online: 0,
    }),
    row({
      geo_point_id: 21, entity_type: "organization", entity_id: 101, organization_location_id: 502,
      name: "Service Area Org", slug: "area-org", subcategory: "RESCUE_ORGANIZATION",
      latitude: 48.35, longitude: 18.15, precision: "SERVICE_AREA", public_visibility: "APPROXIMATE_PUBLIC",
      location_role: "SERVICE_AREA", canonical_status: "PUBLISHED", verified: 0, featured: 0, online: 0,
    }),
  ];
  const events = [
    row({
      geo_point_id: 30, entity_type: "event", entity_id: 200, name: "Budúca výstava", slug: "future-show",
      subcategory: "Výstava", latitude: 48.4, longitude: 18.2, canonical_status: "published",
      event_start_date: "2030-10-01", event_start_time: "09:00", event_end_date: "2030-10-01",
      event_end_time: "16:00", verified: 0, featured: 0, online: 0,
    }),
    row({
      geo_point_id: 31, entity_type: "event", entity_id: 201, name: "Minulé podujatie", slug: "past",
      subcategory: "Výstava", latitude: 48.4, longitude: 18.2, canonical_status: "published",
      event_start_date: "2020-01-01", event_end_date: "2020-01-01", verified: 0, featured: 0, online: 0,
    }),
    row({
      geo_point_id: 32, entity_type: "event", entity_id: 202, name: "Zrušené podujatie", slug: "cancelled",
      subcategory: "Výstava", latitude: 48.4, longitude: 18.2, canonical_status: "published",
      event_start_date: "2030-01-01", event_end_date: "2030-01-01", cancelled: 1, verified: 0, featured: 0, online: 0,
    }),
  ];

  const result = await queryPublicMap(parseMapQuery(params()), fakeDb({ services, organizations, events }), NOW);
  assert.equal(result.mode, "items");
  const body = JSON.stringify(result);
  assert.match(body, /Veterina Nitra/);
  assert.doesNotMatch(body, /Sensitive breeder/);
  assert.doesNotMatch(body, /Neverejná 77/);
  assert.doesNotMatch(body, /Hidden/);
  assert.doesNotMatch(body, /Stale/);
  assert.doesNotMatch(body, /Linked Directory/);
  assert.match(body, /Linked Organization/);
  assert.match(body, /Shared A/);
  assert.match(body, /Shared B/);
  assert.match(body, /Budúca výstava/);
  assert.doesNotMatch(body, /Minulé podujatie/);
  assert.doesNotMatch(body, /Zrušené podujatie/);
  for (const forbidden of [
    "sourceFingerprint", "resolvedSourceFingerprint", "normalized_query", "query_fingerprint",
    "last_error_code", "manual_updated_by", "provider",
  ]) assert.equal(body.includes(forbidden), false, forbidden);

  const filtered = await queryPublicMap(
    parseMapQuery(params({ category: "services", subcategory: "veterinari", city: "Nitra", search: "Veterina" })),
    fakeDb({ services, organizations, events }),
    NOW,
  );
  assert.equal(filtered.mode, "items");
  assert.deepEqual(filtered.items.map((item) => item.name), ["Veterina Nitra"]);
});

test("map search projections coalesce nullable searchable fields before application filtering", async () => {
  const statements = [];
  const base = fakeDb();
  const db = {
    prepare(sql) {
      statements.push(sql);
      return base.prepare(sql);
    },
  };

  await queryPublicMap(
    parseMapQuery(params({ search: "AIDA" })),
    db,
    NOW,
  );

  const serviceSql = statements.find((sql) => sql.includes("JOIN directory_profiles"));
  const organizationSql = statements.find((sql) => sql.includes("JOIN organization_locations"));
  const eventSql = statements.find((sql) => sql.includes("JOIN managed_events"));

  assert.match(serviceSql ?? "", /coalesce\(d\.name, ''\)[\s\S]+coalesce\(d\.description, ''\)[\s\S]+AS search_text/);
  assert.match(organizationSql ?? "", /coalesce\(o\.name, ''\)[\s\S]+coalesce\(o\.description, ''\)[\s\S]+AS search_text/);
  assert.match(eventSql ?? "", /coalesce\(e\.title, ''\)[\s\S]+coalesce\(e\.organizer, ''\)[\s\S]+AS search_text/);
});

test("unexpected null search_text fails closed instead of crashing map search", async () => {
  const result = await queryPublicMap(
    parseMapQuery(params({ search: "AIDA" })),
    fakeDb({ services: [row({ name: "AIDA – salón pre psov", search_text: null })] }),
    NOW,
  );

  assert.equal(result.mode, "items");
  assert.equal(result.meta.matched, 0);
  assert.deepEqual(result.items, []);
});

test("map search SQL prefilter is punctuation-safe while application matching stays exact", async () => {
  const name = "Športové skúšky IGP – KK Dolná Mariková";
  const event = row({
    geo_point_id: 39,
    entity_type: "event",
    entity_id: 239,
    name,
    slug: "sportove-skusky-igp-kk-dolna-marikova",
    subcategory: "Skúšky",
    latitude: 49.15,
    longitude: 18.32,
    canonical_status: "published",
    event_start_date: "2030-09-27",
    event_start_time: "09:00",
    event_end_date: "2030-09-27",
    event_end_time: "16:00",
    verified: 0,
    featured: 0,
    online: 0,
  });
  const likeBindings = [];
  const base = fakeDb({ events: [event] });
  const guardedDb = {
    prepare(sql) {
      const statement = base.prepare(sql);
      const originalBind = statement.bind.bind(statement);
      statement.bind = (...bindings) => {
        if (sql.includes("JOIN managed_events")) {
          likeBindings.push(...bindings.filter((binding) =>
            typeof binding === "string" && binding.startsWith("%") && binding.endsWith("%")
          ));
        }
        return originalBind(...bindings);
      };
      return statement;
    },
  };

  const result = await queryPublicMap(
    parseMapQuery(params({ zoom: "7", category: "events", search: name })),
    guardedDb,
    NOW,
  );

  assert.deepEqual(likeBindings, [
    "%sportove%",
    "%skusky%",
    "%igp%",
    "%kk%",
    "%dolna%",
    "%marikova%",
  ]);
  assert.equal(result.mode, "clusters");
  assert.equal(result.meta.matched, 1);
  assert.equal(result.clusters[0].singletonItem?.name, name);

  const falsePositive = await queryPublicMap(
    parseMapQuery(params({ zoom: "7", category: "events", search: "IGP Dolná Nitra" })),
    fakeDb({ events: [event] }),
    NOW,
  );
  assert.equal(falsePositive.meta.matched, 0);
});

test("long map search stays within the D1 LIKE pattern limit and still matches the full normalized query", async () => {
  const name = "Špeciálna výstava švajčiarskych salašníckych psov";
  const event = row({
    geo_point_id: 40,
    entity_type: "event",
    entity_id: 240,
    name,
    slug: "specialna-vystava-svajciarskych-salasnickych-psov",
    subcategory: "Výstava",
    latitude: 48.05,
    longitude: 17.77,
    canonical_status: "published",
    event_start_date: "2030-10-01",
    event_start_time: "09:00",
    event_end_date: "2030-10-01",
    event_end_time: "16:00",
    verified: 0,
    featured: 0,
    online: 0,
  });
  const base = fakeDb({ events: [event] });
  const guardedDb = {
    prepare(sql) {
      const statement = base.prepare(sql);
      const originalBind = statement.bind.bind(statement);
      statement.bind = (...bindings) => {
        for (const binding of bindings) {
          if (typeof binding === "string" && binding.startsWith("%") && binding.endsWith("%")) {
            assert.ok(new TextEncoder().encode(binding).length <= 50, `D1 LIKE pattern too long: ${binding}`);
          }
        }
        return originalBind(...bindings);
      };
      return statement;
    },
  };

  const result = await queryPublicMap(
    parseMapQuery(params({ zoom: "7", category: "events", search: name })),
    guardedDb,
    NOW,
  );

  assert.equal(result.mode, "clusters");
  assert.equal(result.meta.matched, 1);
  assert.equal(result.clusters[0].count, 1);
  assert.equal(result.clusters[0].singletonItem?.name, name);
});

test("low zoom singleton buckets preserve the existing public MapItem DTO", async () => {
  const result = await queryPublicMap(
    parseMapQuery(params({ zoom: "7" })),
    fakeDb({ services: [row({ name: "Singleton Vet", slug: "singleton-vet" })] }),
    NOW,
  );
  assert.equal(result.mode, "clusters");
  assert.equal(result.clusters.length, 1);
  assert.equal(result.clusters[0].count, 1);
  assert.equal(result.clusters[0].singletonItem?.name, "Singleton Vet");
  assert.equal(result.clusters[0].singletonItem?.href, "/adresar/veterinari/singleton-vet");
  assert.equal(JSON.stringify(result.clusters[0].singletonItem).includes("sourceFingerprint"), false);
});

test("low zoom returns clusters instead of thousands of marker payloads", async () => {
  const services = Array.from({ length: 1200 }, (_, index) => row({
    geo_point_id: index + 1,
    entity_id: index + 1,
    name: `Service ${index}`,
    slug: `service-${index}`,
    latitude: 47.8 + (index % 40) * 0.04,
    longitude: 16.8 + (index % 50) * 0.08,
  }));
  const result = await queryPublicMap(parseMapQuery(params({ zoom: "7" })), fakeDb({ services }), NOW);
  assert.equal(result.mode, "clusters");
  assert.ok(result.clusters.length < services.length);
  assert.ok(result.clusters.length <= 250);
});

test("geo schema absence is an explicit 503-level service error contract", async () => {
  await assert.rejects(
    () => queryPublicMap(parseMapQuery(params()), fakeDb({}, false), NOW),
    (error) => error instanceof MapGeoUnavailableError && error.code === "MAP_GEO_UNAVAILABLE",
  );
});


test("PUBLIC-MAPS-1 scoped DIRECTORY read preserves exact-only public eligibility", async () => {
  const exact = row({ entity_id: 501, geo_point_id: 501 });
  const exactResult = await getPublicMapItemsForEntity(
    { entityType: "DIRECTORY_PROFILE", entityId: 501 },
    fakeDb({ services: [exact] }),
    NOW,
  );
  assert.equal(exactResult.items.length, 1);
  assert.equal(exactResult.items[0].id, "service:501");

  const cases = [
    ["stale fingerprint", { source_fingerprint: "new", resolved_source_fingerprint: "old" }],
    ["approximate", { public_visibility: "APPROXIMATE_PUBLIC", precision: "MUNICIPALITY" }],
    ["legacy/unconfirmed", { public_visibility: null, geocode_status: "PENDING", resolved_source_fingerprint: null }],
    ["unpublished", { canonical_status: "draft" }],
    ["archived", { archived_at: "2026-09-20T00:00:00Z" }],
  ];
  for (const [label, patch] of cases) {
    const result = await getPublicMapItemsForEntity(
      { entityType: "DIRECTORY_PROFILE", entityId: 501 },
      fakeDb({ services: [row({ entity_id: 501, ...patch })] }),
      NOW,
    );
    assert.deepEqual(result.items, [], label);
  }
});

test("PUBLIC-MAPS-1 scoped ORGANIZATION read exposes one safe role-free canonical marker", async () => {
  const site = row({
    geo_point_id: 601,
    entity_type: "organization",
    entity_id: 600,
    organization_location_id: 601,
    name: "Safe Org",
    slug: "safe-org",
    subcategory: "RESCUE_ORGANIZATION",
    canonical_status: "PUBLISHED",
    location_role: "SITE",
    verified: 0,
    featured: 0,
  });
  const legacyExtra = row({
    ...site,
    geo_point_id: 602,
    organization_location_id: 602,
    latitude: 48.15,
    longitude: 17.88,
    precision: "SERVICE_AREA",
    public_visibility: "APPROXIMATE_PUBLIC",
    location_role: "SERVICE_AREA",
    address: "Neverejná service area 8",
    city: "Šaľa",
    district: "Šaľa",
  });
  const result = await getPublicMapItemsForEntity(
    { entityType: "ORGANIZATION", entityId: 600 },
    fakeDb({ organizations: [site, legacyExtra] }),
    NOW,
  );
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].id, "organization:600:location:601");
  assert.equal("locationRole" in result.items[0], false);
  assert.doesNotMatch(result.items[0].displayLocation ?? "", /Neverejná/);

  const unsafeCases = [
    ["hidden canonical", { ...site, public_visibility: "HIDDEN", geocode_status: "SKIPPED" }],
    ["stale/review", { ...site, geocode_status: "NEEDS_REVIEW", resolved_source_fingerprint: null }],
    ["unpublished organization", { ...site, canonical_status: "DRAFT" }],
    ["archived organization", { ...site, archived_at: "2026-09-20T00:00:00Z" }],
  ];
  for (const [label, candidate] of unsafeCases) {
    const unsafe = await getPublicMapItemsForEntity(
      { entityType: "ORGANIZATION", entityId: 600 },
      fakeDb({ organizations: [candidate] }),
      NOW,
    );
    assert.deepEqual(unsafe.items, [], label);
  }
});

test("PUBLIC-MAPS-1 scoped EVENT read preserves published physical safe lifecycle", async () => {
  const event = row({
    geo_point_id: 701,
    entity_type: "event",
    entity_id: 700,
    name: "Safe event",
    slug: "safe-event",
    subcategory: "Výstava",
    canonical_status: "published",
    event_start_date: "2030-10-01",
    event_start_time: "09:00",
    event_end_date: "2030-10-01",
    event_end_time: "16:00",
    verified: 0,
    featured: 0,
  });
  const safe = await getPublicMapItemsForEntity(
    { entityType: "MANAGED_EVENT", entityId: 700 },
    fakeDb({ events: [event] }),
    NOW,
  );
  assert.equal(safe.items.length, 1);
  assert.equal(safe.items[0].id, "event:700");

  const cases = [
    ["online", { region: "Online" }],
    ["cancelled", { cancelled: 1 }],
    ["stale GEO", { source_fingerprint: "new", resolved_source_fingerprint: "old" }],
    ["unsafe/incomplete", { public_visibility: null, resolved_source_fingerprint: null }],
  ];
  for (const [label, patch] of cases) {
    const result = await getPublicMapItemsForEntity(
      { entityType: "MANAGED_EVENT", entityId: 700 },
      fakeDb({ events: [{ ...event, ...patch }] }),
      NOW,
    );
    assert.deepEqual(result.items, [], label);
  }
});

test("PUBLIC-MAPS-1 scoped read is entity-bound, provider-attributed and fails closed without GEO schema", async () => {
  const calls = [];
  const base = fakeDb({
    services: [row({ entity_id: 801, provider: "geoapify" })],
  });
  const database = {
    prepare(sql) {
      calls.push(sql);
      return base.prepare(sql);
    },
  };
  const result = await getPublicMapItemsForEntity(
    { entityType: "DIRECTORY_PROFILE", entityId: 801 },
    database,
    NOW,
  );
  assert.equal(result.items.length, 1);
  assert.match(calls.find((sql) => sql.includes("JOIN directory_profiles")) ?? "", /d\.id = \?/);
  assert.deepEqual(result.attribution?.map((item) => item.label), [
    "Powered by Geoapify",
    "© OpenStreetMap contributors",
  ]);

  await assert.rejects(
    () => getPublicMapItemsForEntity(
      { entityType: "DIRECTORY_PROFILE", entityId: 801 },
      fakeDb({}, false),
      NOW,
    ),
    (error) => error instanceof MapGeoUnavailableError,
  );
});

test("Directory map links retain service pins for both verified district spellings", async () => {
  const services = [
    row({ geo_point_id: 11, entity_id: 11, city: "Kočovce", district: "Nové Mesto n.Váhom" }),
    row({ geo_point_id: 12, entity_id: 12, city: "Rakoľuby", district: "Nové Mesto nad Váhom" }),
    row({ geo_point_id: 13, entity_id: 13, city: "Trenčín", district: "Trenčín" }),
  ];
  for (const district of ["Nové Mesto nad Váhom", "Nové Mesto n.Váhom"]) {
    const result = await queryPublicMap(
      parseMapQuery(params({ category: "services", district })),
      fakeDb({ services }),
      NOW,
    );
    assert.equal(result.mode, "items");
    assert.deepEqual(result.items.map(({ entityId }) => entityId).sort(), [11, 12]);
  }
});

test("map labels omit duplicate address parts without exposing approximate addresses", () => {
  const place = {entityType:"organization",publicVisibility:"EXACT_PUBLIC",address:"Unnamed Road, 953 01 Zlaté Moravce",city:"Zlaté Moravce",district:"Zlaté Moravce",region:"Nitriansky kraj"};
  assert.equal(publicDisplayLocation(place),"953 01 Zlaté Moravce · Nitriansky kraj");
  assert.doesNotMatch(publicDisplayLocation({...place,publicVisibility:"APPROXIMATE_PUBLIC"}),/953/);
});


test("provider road placeholders are not printed as public street names",()=>{
 const service={entityType:"service",publicVisibility:"EXACT_PUBLIC",address:"Unnamed Road, 953 01 Zlaté Moravce",city:"Žitavany",district:"Zlaté Moravce",region:"Nitriansky kraj"};
 assert.equal(publicDisplayLocation(service),"953 01 Zlaté Moravce · Žitavany · Zlaté Moravce · Nitriansky kraj");
 assert.equal(publicDisplayLocation({...service,publicVisibility:"APPROXIMATE_PUBLIC"}),"Žitavany · Zlaté Moravce · Nitriansky kraj");
 assert.equal(publicDisplayLocation({...service,address:"Unnamed Road"}),"Žitavany · Zlaté Moravce · Nitriansky kraj");
});
