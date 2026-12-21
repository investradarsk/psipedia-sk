import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  directoryServicesSqlExpression,
  directoryImageSqlExpression,
} from "../lib/directory-presentation-sql-read.ts";
import {
  directory0173QualificationsSqlExpression,
  directory0173SeoSqlExpression,
} from "../lib/directory-0173-editorial-sql-read.ts";
import {
  DIRECTORY_ADMIN_PAGE_SIZE,
  directoryAdminHref,
  directoryAdminMembershipFilters,
  directoryAdminMembershipFingerprint,
  directoryAdminMembershipQuery,
  parseDirectoryAdminFilters,
  queryDirectoryAdmin,
} from "../lib/directory-admin-query.ts";
import {
  mergeDirectoryPublicContactData,
  readDirectoryPublicContacts,
} from "../lib/directory-profile-metadata.ts";

const categories = [
  { slug: "veterinari", label: "Veterinári" },
  { slug: "treneri", label: "Psí tréneri a psie školy" },
  { slug: "salony-a-sluzby", label: "Salóny" },
];
const categorySlugs = new Set(categories.map((item) => item.slug));
const isCategory = (value) => categorySlugs.has(value);
const filters = (overrides = {}) => ({
  category: "", status: "all", q: "", region: "", district: "", city: "",
  verification: "all", media: "all", page: 1, sort: "updated", ...overrides,
});

function fixture() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`CREATE TABLE directory_profiles (
    id INTEGER PRIMARY KEY, slug TEXT, name TEXT, excerpt TEXT, category TEXT, status TEXT, services_json TEXT,
    city TEXT, district TEXT, region TEXT, image_url TEXT, verified INTEGER, featured INTEGER,
    updated_at TEXT, source_data_json TEXT
  );
  CREATE TABLE directory_profile_review_state(
    profile_id INTEGER PRIMARY KEY,reviewed_at TEXT
  )`);
  const insert = sqlite.prepare("INSERT INTO directory_profiles (id,slug,name,category,status,services_json,city,district,region,image_url,verified,featured,updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)");
  for (let i = 1; i <= 127; i++) {
    const zilina = i === 61;
    insert.run(
      i,
      `vet-${i}`,
      `Veterina ${String(i).padStart(3, "0")}`,
      "veterinari",
      i <= 61 ? "draft" : "published",
      JSON.stringify(zilina ? ["Fyzioterapia", "Kúpanie"] : ["Preventívna starostlivosť"]),
      zilina ? "Žilina" : "Nitra",
      zilina ? "Žilina" : "Nitra",
      zilina ? "Žilinský kraj" : "Nitriansky kraj",
      i === 1 ? "https://example.test/vet.jpg" : null,
      i === 2 ? 1 : 0,
      String(i).padStart(3, "0"),
    );
  }
  insert.run(128, "trener-bratislava", "EduDog", "treneri", "draft", JSON.stringify(["Poslušnosť"]), "Bratislava", "Bratislava I", "Bratislavský kraj", null, 1, "128");
  insert.run(129, "salon-trnava", "Psí salón", "salony-a-sluzby", "published", JSON.stringify(["Kúpanie"]), "Trnava", "Trnava", "Trnavský kraj", "https://example.test/salon.jpg", 0, "129");
  sqlite.exec(`
    CREATE TABLE directory_profile_service_texts(profile_id INTEGER, item_order INTEGER, service_text TEXT);
    INSERT INTO directory_profile_service_texts
      SELECT p.id, CAST(j.key AS INTEGER), j.value FROM directory_profiles p, json_each(p.services_json) j;
    UPDATE directory_profiles SET services_json = '["Stary historicky udaj"]';
  `);
  sqlite.prepare("INSERT INTO directory_profile_review_state(profile_id,reviewed_at) VALUES (?,?)").run(27,"2026-10-23T08:00:00Z");
  const db = {
    prepare(query) {
      return {
        bind(...args) { this.args = args; return this; },
        async first() { return sqlite.prepare(query).get(...(this.args ?? [])); },
        async all() { return { results: sqlite.prepare(query).all(...(this.args ?? [])) }; },
      };
    },
  };
  return { db, sqlite };
}

test("all profiles are counted independently of the 50-row page", async () => {
  const { db } = fixture();
  const result = await queryDirectoryAdmin(db, filters(), categories);
  assert.equal(result.resultCount, 129);
  assert.equal(result.items.length, DIRECTORY_ADMIN_PAGE_SIZE);
  assert.equal(result.pages, 3);
  assert.deepEqual({ ...result.counts }, { total: 129, published: 67, draft: 62, archived: 0 });
  assert.ok(result.options.regions.includes("Nitriansky kraj"));
  assert.ok(result.options.districts.includes("Žilina"));
  assert.ok(result.options.cities.includes("Bratislava"));
});

test("directory category listing reuses totals and reads only three D1 statements", async () => {
  const { db } = fixture();
  const statements = [];
  const tracked = {
    prepare(sql) {
      statements.push(sql);
      return db.prepare(sql);
    },
  };
  const result = await queryDirectoryAdmin(tracked, filters({ category: "veterinari", page: 3 }), categories);
  assert.equal(statements.length, 3, "category totals also serve as filtered count; combined locations and bounded page");
  assert.equal(statements.some(sql => /SELECT COUNT\(\*\) AS count FROM directory_profiles/.test(sql)), false);
  assert.match(statements.at(-1), /FROM directory_profile_review_state s/);
  assert.match(statements.at(-1), /AS reviewed_at/);
  assert.equal(statements.filter((sql) => /SELECT DISTINCT label.kind AS kind/.test(sql)).length, 1);
  assert.equal(result.page, 3);
  assert.equal(result.items.length, 27);
  assert.equal(result.items[0].id, 27, "third page begins after the 100 newest profiles");
  assert.equal(result.items[0].reviewed_at, "2026-10-23T08:00:00Z");
  assert.equal(result.items[1].reviewed_at, "");
  assert.deepEqual(result.options.regions, ["Bratislavský kraj", "Nitriansky kraj", "Trnavský kraj", "Žilinský kraj"]);
  assert.deepEqual(result.options.cities, ["Bratislava", "Nitra", "Trnava", "Žilina"]);
  assert.equal(result.counts.total, 127);
});


test("location facets match three prior DISTINCT reads with a single directory scan", async () => {
  const {db} = fixture();
  let locationSql = "";
  const tracked = {prepare(sql) {
    if (sql.includes("SELECT DISTINCT label.kind AS kind")) locationSql = sql;
    return db.prepare(sql);
  }};
  const result = await queryDirectoryAdmin(tracked, filters(), categories);
  assert.ok(locationSql, "expected the one-pass location SQL");
  const oldSql = [
    "SELECT DISTINCT 'region' AS kind, region AS value FROM directory_profiles WHERE trim(region) <> ''",
    "UNION ALL SELECT DISTINCT 'district' AS kind, district AS value FROM directory_profiles WHERE trim(district) <> ''",
    "UNION ALL SELECT DISTINCT 'city' AS kind, city AS value FROM directory_profiles WHERE trim(city) <> ''",
    "ORDER BY kind,value",
  ].join(" ");
  const old = await db.prepare(oldSql).all();
  const projected = await db.prepare(locationSql).all();
  assert.deepEqual(projected.results,old.results);
  assert.deepEqual(projected.results.filter(row => row.kind === "city").map(row => row.value),result.options.cities);
  const plan = await db.prepare("EXPLAIN QUERY PLAN " + locationSql).all();
  const sourcePasses = plan.results.filter(row => /(?:SCAN|SEARCH) d\b/i.test(row.detail));
  assert.equal(sourcePasses.length,1,JSON.stringify(plan.results));
});

test("filtered directory views retain an independent matched count", async () => {
  const { db } = fixture();
  const statements = [];
  const tracked = { prepare(sql) { statements.push(sql); return db.prepare(sql); } };
  const result = await queryDirectoryAdmin(tracked,
    filters({ category: "veterinari", status: "draft" }), categories);
  assert.equal(result.resultCount, 61);
  assert.equal(result.counts.total, 127);
  assert.equal(result.items.length, 50);
  assert.equal(statements.length, 4, "totals, filtered count, locations, bounded page");
  assert.ok(statements.some(sql => sql.includes("SELECT COUNT(*) AS count FROM directory_profiles")));
});

test("category, publication, location, verification and media filters combine", async () => {
  const { db } = fixture();
  assert.equal((await queryDirectoryAdmin(db, filters({ category: "veterinari" }), categories)).resultCount, 127);
  assert.equal((await queryDirectoryAdmin(db, filters({ category: "veterinari", status: "draft" }), categories)).resultCount, 61);
  assert.equal((await queryDirectoryAdmin(db, filters({ region: "Žilinský kraj", district: "Žilina", city: "Žilina" }), categories)).resultCount, 1);
  assert.equal((await queryDirectoryAdmin(db, filters({ category: "veterinari", verification: "verified" }), categories)).resultCount, 1);
  assert.equal((await queryDirectoryAdmin(db, filters({ category: "veterinari", media: "with-image" }), categories)).resultCount, 1);
  assert.equal((await queryDirectoryAdmin(db, filters({ category: "veterinari", status: "published", city: "Žilina" }), categories)).resultCount, 0);
});

test("accent-insensitive search covers name, city, district, region, category label and services", async () => {
  const { db } = fixture();
  for (const q of ["Veterina 061", "Žilina", "zilina", "Nitriansky", "Veterinári", "Fyzioterapia", "Kupanie"]) {
    assert.ok((await queryDirectoryAdmin(db, filters({ q }), categories)).resultCount >= 1, q);
  }
});

test("search combines with all other membership filters and empty search is neutral", async () => {
  const { db } = fixture();
  assert.equal((await queryDirectoryAdmin(db, filters({
    category: "veterinari", status: "draft", q: "Žilina", region: "Žilinský kraj",
    district: "Žilina", city: "Žilina", verification: "unverified", media: "without-image",
  }), categories)).resultCount, 1);
  assert.equal((await queryDirectoryAdmin(db, filters({ category: "veterinari", q: "   " }), categories)).resultCount, 127);
});

test("global sorting is deterministic across page boundaries and survives filters", async () => {
  const { db } = fixture();
  const first = await queryDirectoryAdmin(db, filters({ sort: "name" }), categories);
  const second = await queryDirectoryAdmin(db, filters({ sort: "name", page: 2 }), categories);
  assert.deepEqual(first.items.slice(0, 4).map((row) => row.id), [128, 129, 1, 2]);
  assert.equal(first.items.at(-1).id, 48);
  assert.equal(second.items[0].id, 49);
  assert.equal(second.resultCount, 129);
  assert.equal(new Set([...first.items, ...second.items].map((row) => row.id)).size, 100);

  const byCity = await queryDirectoryAdmin(db, filters({ sort: "city" }), categories);
  assert.equal(byCity.items[0].city, "Bratislava");
  assert.equal(byCity.items[1].city, "Nitra");

  const draft = await queryDirectoryAdmin(db, filters({ status: "draft", sort: "status", page: 2 }), categories);
  assert.equal(draft.resultCount, 62);
  assert.equal(draft.items.length, 12);
  assert.equal(draft.items[0].status, "draft");
});

test("pagination works beyond 50 rows and clamps an out-of-range page", async () => {
  const { db } = fixture();
  const second = await queryDirectoryAdmin(db, filters({ category: "veterinari", page: 2 }), categories);
  assert.equal(second.items.length, 50);
  assert.equal(second.resultCount, 127);
  assert.equal(second.page, 2);
  const last = await queryDirectoryAdmin(db, filters({ category: "veterinari", page: 999 }), categories);
  assert.equal(last.page, 3);
  assert.equal(last.items.length, 27);
});

test("URL parsing normalizes filters safely", () => {
  assert.deepEqual(
    parseDirectoryAdminFilters(new URLSearchParams("category=veterinari&status=draft&q=%20klinika%20&region=Nitriansky+kraj&district=Nitra&city=Nitra&verification=verified&media=with-image&page=2"), isCategory),
    filters({ category: "veterinari", status: "draft", q: "klinika", region: "Nitriansky kraj", district: "Nitra", city: "Nitra", verification: "verified", media: "with-image", page: 2 }),
  );
  assert.deepEqual(parseDirectoryAdminFilters(new URLSearchParams("category=bogus&status=bogus&verification=maybe&media=broken&page=-3"), isCategory), filters());
  assert.equal(parseDirectoryAdminFilters(new URLSearchParams("status=archived"), isCategory).status, "archived");
  assert.equal(parseDirectoryAdminFilters(new URLSearchParams("sort=name"), isCategory).sort, "name");
  assert.equal(parseDirectoryAdminFilters(new URLSearchParams("sort=updated_at%3Bdrop"), isCategory).sort, "updated");
  assert.deepEqual(parseDirectoryAdminFilters(new URLSearchParams("page=2oops"), isCategory), filters());
});

test("pagination URLs preserve membership filters while filter changes can reset page", () => {
  const current = filters({
    category: "veterinari", status: "draft", q: "klinika", region: "Nitriansky kraj",
    district: "Nitra", city: "Nitra", verification: "verified", media: "with-image", page: 2,
  });
  assert.equal(
    directoryAdminHref(current),
    "/admin/adresar?category=veterinari&status=draft&q=klinika&region=Nitriansky+kraj&district=Nitra&city=Nitra&verification=verified&media=with-image&page=2",
  );
  assert.equal(directoryAdminHref({ ...current, page: 1 }).includes("page="), false);
  assert.equal(directoryAdminHref({ ...current, sort: "city" }),
    "/admin/adresar?category=veterinari&status=draft&q=klinika&region=Nitriansky+kraj&district=Nitra&city=Nitra&verification=verified&media=with-image&sort=city&page=2");
  assert.deepEqual(directoryAdminMembershipFilters(current), {
    category: "veterinari", status: "draft", q: "klinika", region: "Nitriansky kraj",
    district: "Nitra", city: "Nitra", verification: "verified", media: "with-image",
  });
});

test("membership fingerprint excludes page and binds the exact combined WHERE contract", () => {
  const first = filters({
    category: "veterinari", status: "draft", q: " E2E ", region: "Nitriansky kraj",
    district: "Nitra", city: "Nitra", verification: "unverified", media: "without-image", page: 1,
  });
  const second = { ...first, page: 2, sort: "city" };
  const membership = directoryAdminMembershipFilters(first);
  assert.equal(
    directoryAdminMembershipFingerprint(membership),
    directoryAdminMembershipFingerprint(directoryAdminMembershipFilters(second)),
  );
  assert.equal(
    directoryAdminMembershipFingerprint(membership),
    "directory:v2:category=veterinari&status=draft&q=E2E&region=Nitriansky+kraj&district=Nitra&city=Nitra&verification=unverified&media=without-image",
  );
  const query = directoryAdminMembershipQuery(membership, categories);
  for (const expected of [/category = \?/, /status = \?/, /region = \?/, /district = \?/, /city = \?/, /verified = \?/, /image_url/]) {
    assert.match(query.where, expected);
  }
  assert.deepEqual(query.args.slice(0, 6), ["veterinari", "draft", "Nitriansky kraj", "Nitra", "Nitra", 0]);
});


test("public contact metadata round-trips without destroying breed, organization or specialist keys", () => {
  const original = {
    "Telefón": "+421 900 111 222",
    "E-mail": "old@example.test",
    "Webstránka": "https://old.example.test",
    "Facebook": "https://facebook.com/old",
    "Instagram": "https://instagram.com/old",
    "Plemeno": "Labradorský retriever",
    "Organizácia": "Fixture klub",
    "Pohotovosť": "Áno",
  };
  const merged = mergeDirectoryPublicContactData(original, {
    publicPhone: "+421 900 333 444",
    publicEmail: "new@example.test",
    websiteUrl: "https://new.example.test/",
    facebookUrl: "",
    instagramUrl: "https://instagram.com/new",
  });
  assert.equal(merged["Plemeno"], "Labradorský retriever");
  assert.equal(merged["Organizácia"], "Fixture klub");
  assert.equal(merged["Pohotovosť"], "Áno");
  assert.equal(merged["Telefon"], undefined);
  assert.equal(merged["Webstránka"], undefined);
  assert.equal(merged["Facebook"], undefined);
  assert.deepEqual(readDirectoryPublicContacts(merged), {
    phone: "+421 900 333 444",
    email: "new@example.test",
    website: "https://new.example.test/",
    facebook: "",
    instagram: "https://instagram.com/new",
  });
});


test("directory list indexes support global pagination orders without temp sort", () => {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("CREATE TABLE directory_profiles (id INTEGER PRIMARY KEY, category TEXT, status TEXT, updated_at TEXT, name TEXT, city TEXT)");
  const migration = readFileSync(new URL("../drizzle/0158_admin_directory_list_indexes.sql", import.meta.url), "utf8");
  sqlite.exec(migration);
  for (const [where, order, index] of [
    ["", "updated_at DESC, id DESC", "directory_profiles_admin_updated_idx"],
    ["WHERE category = 'veterinari'", "updated_at DESC, id DESC", "directory_profiles_admin_category_updated_idx"],
    ["", "name COLLATE NOCASE ASC, id ASC", "directory_profiles_admin_name_idx"],
    ["", "city COLLATE NOCASE ASC, name COLLATE NOCASE ASC, id ASC", "directory_profiles_admin_city_name_idx"],
    ["WHERE status = 'published'", "updated_at DESC, id DESC", "directory_profiles_admin_status_updated_idx"],
  ]) {
    const plan = sqlite.prepare(`EXPLAIN QUERY PLAN SELECT id FROM directory_profiles ${where} ORDER BY ${order} LIMIT 50 OFFSET 50`).all();
    assert.ok(plan.some(row => row.detail.includes(index)), JSON.stringify({ index, plan }));
    assert.ok(plan.every(row => !/USE TEMP B-TREE FOR ORDER BY/i.test(row.detail)), JSON.stringify(plan));
  }
  sqlite.close();
});

test("0164: confirming permanent removal hides the tombstoned record from ALL Admin list views", async () => {
  const {db, sqlite} = fixture();
  try {
    sqlite.exec("CREATE TABLE admin_record_tombstones (kind TEXT,record_id INTEGER, state TEXT)");
    sqlite.exec("INSERT INTO admin_record_tombstones VALUES ('directory',128,'READY_LOCAL')");
    const before = await queryDirectoryAdmin(db, filters(), categories);
    assert.equal(before.resultCount, 129, "legacy standalone query keeps its default contract");
    const hidden = await queryDirectoryAdmin(db, filters(), categories, undefined, true);
    assert.equal(hidden.resultCount, 128);
    assert.equal(hidden.counts.total, 128);
    assert.ok(hidden.items.every(row => row.id !== 128));
    assert.ok(!hidden.options.cities.includes("Bratislava"), "location facets must hide removed profiles too");
    assert.equal((await queryDirectoryAdmin(db, filters({q:"128"}), categories, undefined, true)).resultCount, 0);
    assert.equal((await queryDirectoryAdmin(db, filters({category:"treneri"}), categories, undefined, true)).resultCount, 0);
    assert.equal((await queryDirectoryAdmin(db, filters({status:"draft"}), categories, undefined, true)).resultCount, 61);
  } finally { sqlite.close(); }
});

test("global header sorting supports both directions across page boundaries", async () => {
  const { db, sqlite } = fixture();
  try {
    const first = await queryDirectoryAdmin(db, filters({ sort: "name", direction: "desc" }), categories);
    const second = await queryDirectoryAdmin(db, filters({ sort: "name", direction: "desc", page: 2 }), categories);
    assert.deepEqual(first.items.slice(0, 3).map(row => row.id), [127, 126, 125]);
    assert.equal(first.items.at(-1).id, 78);
    assert.equal(second.items[0].id, 77);
    assert.equal(new Set([...first.items, ...second.items].map(row => row.id)).size, 100);

    const oldest = await queryDirectoryAdmin(db, filters({ sort: "updated", direction: "asc" }), categories);
    assert.equal(oldest.items[0].id, 1);
    assert.equal(oldest.items.at(-1).id, 50);
    const newest = await queryDirectoryAdmin(db, filters({ sort: "updated", direction: "desc" }), categories);
    assert.equal(newest.items[0].id, 129);
  } finally { sqlite.close(); }
});

test("directory header sort links validate direction without changing membership filters", () => {
  const parsed = parseDirectoryAdminFilters(new URLSearchParams("sort=name&direction=desc&category=veterinari"), isCategory);
  assert.equal(parsed.sort, "name");
  assert.equal(parsed.direction, "desc");
  assert.equal(parseDirectoryAdminFilters(new URLSearchParams("direction=DELETE&sort=name"), isCategory).direction, undefined);
  assert.equal(directoryAdminHref(filters({ sort: "name", direction: "desc", page: 2 })),
    "/admin/adresar?sort=name&direction=desc&page=2");
  assert.equal(directoryAdminHref(filters({ sort: "updated", direction: "desc" })), "/admin/adresar");
  assert.equal(directoryAdminHref(filters({ sort: "updated", direction: "asc" })), "/admin/adresar?direction=asc");
});

test("shared grid has compact density and controlled whole-result sorting contract", () => {
  const table = readFileSync(new URL("../components/admin-record-table.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../components/admin-record-table.module.css", import.meta.url), "utf8");
  const directory = readFileSync(new URL("../components/admin-directory-dashboard.tsx", import.meta.url), "utf8");
  assert.match(table, /manualSorting: serverSorted \|\| Boolean\(serverSorting\)/);
  assert.match(table, /enableSortingRemoval: false/);
  assert.match(table, /aria-sort=\{/);
  assert.match(table, /serverSorting\.onChange/);
  assert.match(table, /data-density=\{density\}/);
  assert.match(css, /data-density="compact"/);
  assert.match(css, /height: 44px/);
  assert.match(directory, /serverSorting=\{\{/);
  assert.match(directory, /direction: desc \? "desc" : "asc"/);
});

test("Admin SQL services remain authoritative after the physical legacy column is removed", async () => {
  const { db, sqlite } = fixture();
  try {
    const sqlOnly = await queryDirectoryAdmin(db, filters({ q: "Fyzioterapia" }), categories);
    assert.equal(sqlOnly.resultCount, 1);
    assert.equal(sqlOnly.items[0].id, 61);
    assert.deepEqual(JSON.parse(sqlOnly.items[0].services_json), ["Fyzioterapia", "Kúpanie"]);
    const stale = await queryDirectoryAdmin(db, filters({ q: "Stary historicky udaj" }), categories);
    assert.equal(stale.resultCount, 0);
    sqlite.exec("ALTER TABLE directory_profiles DROP COLUMN services_json");
    const afterDrop = await queryDirectoryAdmin(db, filters({ q: "Fyzioterapia" }), categories);
    assert.deepEqual(afterDrop.items, sqlOnly.items);
    sqlite.exec("DELETE FROM directory_profile_service_texts WHERE profile_id=61");
    const empty = await queryDirectoryAdmin(db, filters({ q: "#61" }), categories);
    assert.deepEqual(JSON.parse(empty.items[0].services_json), []);
  } finally {
    sqlite.close();
  }
});

test("all six retired columns can be removed together without breaking canonical projections", async () => {
  const { db, sqlite } = fixture();
  try {
    sqlite.exec(`
      PRAGMA foreign_keys = ON;
      ALTER TABLE directory_profiles ADD COLUMN qualifications_json TEXT DEFAULT '[]';
      ALTER TABLE directory_profiles ADD COLUMN seo_json TEXT DEFAULT '{}';
      ALTER TABLE directory_profiles ADD COLUMN thumbnail_display_json TEXT;
      ALTER TABLE directory_profiles ADD COLUMN detail_display_json TEXT;
      CREATE TABLE directory_profile_qualifications (
        profile_id INTEGER REFERENCES directory_profiles(id), item_order INTEGER,
        qualification_text TEXT
      );
      CREATE TABLE directory_profile_seo (
        profile_id INTEGER PRIMARY KEY REFERENCES directory_profiles(id),
        title TEXT, description TEXT, focus_keyword TEXT, canonical_url TEXT,
        og_title TEXT, og_description TEXT, og_image_url TEXT, noindex INTEGER
      );
      CREATE TABLE directory_profile_image_display_settings (
        profile_id INTEGER REFERENCES directory_profiles(id), display_context TEXT,
        display_mode TEXT, focus_x REAL, focus_y REAL, zoom REAL
      );
      CREATE TABLE managed_articles (
        id INTEGER PRIMARY KEY, sections_json TEXT NOT NULL DEFAULT '[]',
        blocks_json TEXT NOT NULL, sources_json TEXT NOT NULL,
        thumbnail_display_json TEXT, detail_display_json TEXT
      );
      CREATE TABLE article_topic_assignments (
        article_id INTEGER REFERENCES managed_articles(id), topic_id INTEGER
      );
      INSERT INTO directory_profile_qualifications VALUES (61, 0, 'SQL qualification');
      INSERT INTO directory_profile_seo VALUES (61, 'SQL title', '', '', '', '', '', '', 0);
      INSERT INTO directory_profile_image_display_settings VALUES
        (61, 'thumbnail', 'crop', 20, 30, 1.5),
        (61, 'detail', 'natural', 50, 50, 1);
      INSERT INTO managed_articles VALUES (7, '["retired"]', '[{"type":"p","text":"Canonical"}]', '[]', '{}', '{}');
      INSERT INTO article_topic_assignments VALUES (7, 3);
    `);
    const projection = `SELECT
      ${directoryServicesSqlExpression()} AS services,
      ${directory0173QualificationsSqlExpression()} AS qualifications,
      ${directory0173SeoSqlExpression()} AS seo,
      ${directoryImageSqlExpression("thumbnail")} AS thumbnail,
      ${directoryImageSqlExpression("detail")} AS detail
      FROM directory_profiles WHERE id = 61`;
    const read = () => sqlite.prepare(projection).get();
    const before = read();
    const retired = {
      directory_profiles: [
        "services_json", "qualifications_json", "seo_json",
        "thumbnail_display_json", "detail_display_json",
      ],
      managed_articles: ["sections_json"],
    };
    for (const [table, columns] of Object.entries(retired)) {
      for (const column of columns) {
        sqlite.exec("ALTER TABLE " + table + " DROP COLUMN " + column);
      }
      const remaining = sqlite.prepare("PRAGMA table_info(" + table + ")").all();
      assert.ok(columns.every(column => !remaining.some(row => row.name === column)));
    }

    assert.deepEqual(read(), before);
    assert.deepEqual(JSON.parse(before.qualifications), ["SQL qualification"]);
    assert.equal(JSON.parse(before.seo).title, "SQL title");
    assert.equal(JSON.parse(before.thumbnail).zoom, 1.5);
    assert.equal(JSON.parse(before.detail).mode, "natural");
    const result = await queryDirectoryAdmin(db, filters({ q: "Fyzioterapia" }), categories);
    assert.equal(result.resultCount, 1);
    assert.equal(result.items[0].id, 61);

    sqlite.exec("DELETE FROM directory_profile_qualifications WHERE profile_id = 61");
    assert.deepEqual(JSON.parse(read().qualifications), []);
    sqlite.prepare("UPDATE managed_articles SET blocks_json = ? WHERE id = 7").run("[]");
    assert.deepEqual(
      { ...sqlite.prepare("SELECT blocks_json, sources_json, thumbnail_display_json, detail_display_json FROM managed_articles").get() },
      { blocks_json: "[]", sources_json: "[]", thumbnail_display_json: "{}", detail_display_json: "{}" },
    );
    assert.equal(sqlite.prepare("SELECT topic_id FROM article_topic_assignments").get().topic_id, 3);
    assert.deepEqual(sqlite.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(sqlite.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
  } finally {
    sqlite.close();
  }
});

test("directory advanced filter disclosure hides its controlled panel at any width", () => {
  const component = readFileSync(new URL("../components/admin-directory-dashboard.tsx", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../components/admin-directory-dashboard.module.css", import.meta.url), "utf8");
  assert.match(component, /aria-expanded=\{advancedFiltersOpen\}[\s\S]*?aria-controls="admin-directory-advanced-filters"/);
  assert.match(component, /id="admin-directory-advanced-filters"[^>]+hidden=\{!advancedFiltersOpen\}/);
  assert.match(component, /filters\.direction === "asc"/);
  assert.match(styles, /\.advancedFilters\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/);
});
