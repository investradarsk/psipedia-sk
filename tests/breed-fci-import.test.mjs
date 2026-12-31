import { readPublicSitemap } from "../scripts/read-public-sitemap.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { isolatedRenderedTest } from "./isolated-rendered-test.mjs";
const renderedTest = (name, run) => isolatedRenderedTest(import.meta.url, name, run);
import { DatabaseSync } from "node:sqlite";
import { importFciBreeds } from "../lib/breed-import.ts";
import { BREED_SQL_V2_READ_EXPRESSIONS } from "../lib/breed-sql-v2-primary-read.mjs";
const canonicalBreedRow = "managed_breeds.*, " + Object.entries(BREED_SQL_V2_READ_EXPRESSIONS).map(([key, expression]) => expression + " AS " + key).join(", ");
import {
  breedAtlasHref,
  listFciSectionOptions,
  parseBreedAtlasFilters,
  validFciSectionForGroup,
} from "../lib/breed-atlas.ts";
import {
  combinedFciMeasurement,
  fciMeasurement,
  fciSexMeasurementGroups,
  inspectBreedMeasurement,
  prepareFciBreedImport,
  publicBreedMeasurement,
  publicBreedMeasurementWithSource,
  publicFciDate,
  publicFciSectionName,
} from "../lib/breed-fci.ts";

const LONG_FCI_TEXT =
  Array.from(
    { length: 45 },
    (_, index) => `Odborná veta ${index + 1} opisuje stavbu tela plemena bez skrátenia.`,
  ).join(" ") + " Úplný koniec odborného textu.";

function createD1Adapter(sqlite) {
  function statement(sql, bindings = []) {
    function execute() {
      const prepared = sqlite.prepare(sql);
      if (/^\s*(SELECT|WITH|PRAGMA|EXPLAIN)\b/i.test(sql) || /\bRETURNING\b/i.test(sql))
        return { success: true, results: prepared.all(...bindings), meta: { changes: 0 } };
      const result = prepared.run(...bindings);
      return {
        success: true,
        results: [],
        meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid ?? 0) },
      };
    }
    return {
      bind(...values) {
        return statement(sql, values);
      },
      async all() {
        return execute();
      },
      async first() {
        return execute().results[0] ?? null;
      },
      async run() {
        return execute();
      },
      execute,
    };
  }
  return {
    prepare(sql) {
      return statement(sql);
    },
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const results = statements.map((item) => item.execute());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

function applyMigration(sqlite, relativePath) {
  const source = readFileSync(new URL(relativePath, import.meta.url), "utf8");
  for (const sql of source
    .split("--> statement-breakpoint")
    .map((item) => item.trim())
    .filter(Boolean))
    sqlite.exec(sql);
}

function database() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(
    "CREATE TABLE navigation_items (id TEXT PRIMARY KEY NOT NULL,label TEXT NOT NULL,href TEXT NOT NULL,parent_id TEXT,position INTEGER NOT NULL DEFAULT 0,visible INTEGER NOT NULL DEFAULT 1,updated_at TEXT NOT NULL,updated_by TEXT NOT NULL)",
  );
  for (const migration of [
    "../drizzle/0000_curved_tony_stark.sql",
    "../drizzle/0002_spicy_ultragirl.sql",
    "../drizzle/0003_talented_cammi.sql",
    "../drizzle/0005_nappy_kitty_pryde.sql",
  ])
    applyMigration(sqlite, migration);
  sqlite.exec(`
    ALTER TABLE managed_articles ADD blocks_json TEXT DEFAULT '[]' NOT NULL;
    ALTER TABLE managed_articles ADD portal_subpage TEXT;
    ALTER TABLE managed_articles ADD content_updated_at TEXT;
    ALTER TABLE managed_articles ADD show_updated_label INTEGER DEFAULT 0 NOT NULL;
    ALTER TABLE managed_articles ADD seo_title TEXT DEFAULT '' NOT NULL;
    ALTER TABLE managed_articles ADD meta_description TEXT DEFAULT '' NOT NULL;
    ALTER TABLE managed_articles ADD canonical_url TEXT DEFAULT '' NOT NULL;
    ALTER TABLE managed_articles ADD noindex INTEGER DEFAULT 0 NOT NULL;
    ALTER TABLE managed_articles ADD focus_keyword TEXT DEFAULT '' NOT NULL;
    ALTER TABLE managed_articles ADD og_title TEXT DEFAULT '' NOT NULL;
    ALTER TABLE managed_articles ADD og_description TEXT DEFAULT '' NOT NULL;
    ALTER TABLE managed_articles ADD og_image_url TEXT;
    ALTER TABLE managed_articles ADD og_image_key TEXT;
    ALTER TABLE directory_profiles ADD import_key TEXT;
    ALTER TABLE directory_profiles ADD source_data_json TEXT DEFAULT '{}' NOT NULL;
    ALTER TABLE directory_profiles ADD seo_json TEXT DEFAULT '{}' NOT NULL;
    ALTER TABLE directory_profiles ADD district TEXT DEFAULT '' NOT NULL;
    ALTER TABLE directory_profiles ADD search_text TEXT DEFAULT '' NOT NULL;
    ALTER TABLE directory_profiles ADD archived_at TEXT;
    ALTER TABLE help_cases ADD seo_json TEXT DEFAULT '{}' NOT NULL;
    ALTER TABLE managed_events ADD seo_json TEXT DEFAULT '{}' NOT NULL;
  `);
  for (const migration of [
    "../drizzle/0009_oval_skullbuster.sql",
    "../drizzle/0013_condemned_chamber.sql",
  ])
    applyMigration(sqlite, migration);
  sqlite.exec("ALTER TABLE managed_breeds ADD seo_json TEXT DEFAULT '{}' NOT NULL");
  applyMigration(sqlite, "../drizzle/0022_fresh_hulk.sql");
  applyMigration(sqlite, "../drizzle/0023_big_shinko_yamashiro.sql");
  // /sitemap.xml treats every canonical public dataset as required. This
  // isolated route fixture therefore needs the complete read schema instead of
  // depending on production-only tables being hidden by fail-soft catches.
  applyMigration(sqlite, "../drizzle/0030_lost_found_dogs.sql");
  applyMigration(sqlite, "../drizzle/0034_adoption_dogs_foundation.sql");
  applyMigration(sqlite, "../drizzle/0036_help_organizations_foundation.sql");
  applyMigration(sqlite, "../drizzle/0040_organization_locations_foundation.sql");
  // Homepage event cards now select image_display explicitly. Mirror the
  // production migration order: 0118 creates this field before 0122 adds
  // thumbnail/detail configuration; omitting 0118 makes the fixture invalid.
  applyMigration(sqlite, "../drizzle/0118_event_image_display.sql");
  applyMigration(sqlite, "../drizzle/0122_entity_image_display_config.sql");
  // Homepage Directory now reads per-profile image presentation from the
  // isolated SQL sidecar, not from thumbnail_display_json. Without the schema
  // its content promise rejects and the homepage breed section never renders.
  applyMigration(sqlite, "../drizzle/0173_directory_structured_sql_foundation.sql");
  applyMigration(sqlite, "../db/isolated/directory_admin_sql_completion.sql");
  // Geographic landing and sitemap reads now also use canonical 0170 category membership.
  sqlite.exec(`CREATE TABLE IF NOT EXISTS directory_profile_additional_categories (
    profile_id INTEGER NOT NULL REFERENCES directory_profiles(id) ON DELETE CASCADE,
    category TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT NOT NULL,
    PRIMARY KEY (profile_id, category)
  )`);
  applyMigration(sqlite, "../drizzle/0163_breed_notion_controlled_values.sql");
  applyMigration(sqlite, "../drizzle/0174_breeds_sql_json_foundation.sql");
  for (const column of ["fci_standard_json", "editorial_json", "seo_json", "related_breeds_json"]) sqlite.exec("ALTER TABLE managed_breeds DROP COLUMN "+column);
  return { sqlite, d1: createD1Adapter(sqlite) };
}

function fciRecord({
  number,
  name,
  official,
  group,
  slug,
  sectionNumber = "1",
  sectionName = "Testovacia sekcia",
}) {
  return {
    status_fci: "detailne overene",
    nazov_sk: name,
    nazov_fci: official,
    fci_cislo: number,
    krajina_povodu: "Testovacia krajina",
    datum_platneho_standardu: "2026-01-01",
    vyuzitie: "Pracovný a spoločenský pes",
    fci_skupina: group,
    fci_skupina_nazov: `Skupina ${group}`,
    fci_sekcia: sectionNumber,
    fci_sekcia_nazov: sectionName,
    pracovna_skuska: "Podľa štandardu",
    historicky_suhrn: `História plemena ${name}.`,
    celkovy_vzhlad: `Celkový vzhľad plemena ${name}.`,
    dolezite_proporcie: "Vyvážené proporcie podľa štandardu.",
    povaha_temperament: `Vyrovnaná povaha plemena ${name}.`,
    hlava_lebecna_cast: "Lebečná časť podľa štandardu.",
    hlava_tvarova_cast: "Tvárová časť podľa štandardu.",
    oci: "Oči podľa platného štandardu.",
    usi: "Uši podľa platného štandardu.",
    krk: "Krk podľa platného štandardu.",
    telo: "Telo podľa platného štandardu.",
    chvost: "Chvost podľa platného štandardu.",
    predne_koncatiny: "Predné končatiny podľa štandardu.",
    zadne_koncatiny: "Zadné končatiny podľa štandardu.",
    pohyb: "Pohyb podľa platného štandardu.",
    koza: "Koža podľa platného štandardu.",
    srst: "Srsť podľa platného štandardu.",
    farba: "Farba podľa platného štandardu.",
    vyska_pes_cm: "50–60 cm",
    vyska_suka_cm: "48–58 cm",
    hmotnost_pes_kg: "20–30 kg",
    hmotnost_suka_kg: "18–28 kg",
    velkost_hmotnost_poznamka: "Rozmery sa posudzujú v celkových proporciách.",
    chyby: "Odchýlky od štandardu.",
    zavazne_chyby: "Výrazné odchýlky od štandardu.",
    diskvalifikacne_chyby: "Diskvalifikačné odchýlky podľa štandardu.",
    fci_nomenklatura_url: `https://www.fci.be/breed/${number}`,
    fci_standard_pdf: `https://www.fci.be/standard/${number}.pdf`,
    zdroj_poznamka: "Oficiálne údaje FCI.",
    slug,
    import_key: `plemena:fci-${String(number).padStart(4, "0")}`,
    status: "published",
  };
}

function readyBreeds() {
  const named = [
    [
      122,
      "Labradorský retriever",
      "LABRADOR RETRIEVER",
      8,
      "labradorsky-retriever",
      "1",
      "Retrievery",
    ],
    [
      5,
      "Anglický kokeršpaniel",
      "ENGLISH COCKER SPANIEL",
      8,
      "anglicky-kokerspaniel",
      "2",
      "Sliediče",
    ],
    [161, "Bígl", "BEAGLE", 6, "bigl", "1.3", "Malé duriče"],
    [
      57,
      "Maďarský krátkosrstý stavač (vyžla)",
      "HUNGARIAN SHORT-HAIRED POINTER (VIZSLA)",
      7,
      "madarsky-kratkosrsty-stavac-vyzla",
      "1.1",
      "Kontinentálne stavače",
    ],
    [
      37,
      "Portugalský vodný pes",
      "PORTUGUESE WATER DOG",
      8,
      "portugalsky-vodny-pes",
      "3",
      "Vodné psy",
    ],
    [
      312,
      "Nova Scotia Duck Tolling Retriever",
      "NOVA SCOTIA DUCK TOLLING RETRIEVER",
      8,
      "nova-scotia-duck-tolling-retriever",
      "1",
      "Retrievers",
    ],
    [166, "Nemecký ovčiak", "GERMAN SHEPHERD DOG", 1, "nemecky-ovciak", "1", "Sheepdogs"],
    [297, "Border kólia", "BORDER COLLIE", 1, "border-kolia", "1", "Ovčiarske psy"],
    [147, "Rotvajler", "ROTTWEILER", 2, "rotvajler", "2.1", "Molosoidné plemená – mastifový typ"],
    [
      101,
      "Francúzsky buldoček",
      "FRENCH BULLDOG",
      9,
      "francuzsky-buldocek",
      "11",
      "Malé molosoidné psy",
    ],
    [
      279,
      "Čiernohorský horský durič",
      "MONTENEGRIN MOUNTAIN HOUND",
      6,
      "ciernohorsky-horsky-duric",
      "1.2",
      "Stredne veľké duriče",
    ],
    [171, "Ardenský bouvier", "BOUVIER DES ARDENNES", 1, "ardensky-bouvier", "2", "Pastierske psy"],
    [
      998,
      "Plemeno bez názvu sekcie",
      "SECTION NAMELESS BREED",
      2,
      "plemeno-bez-nazvu-sekcie",
      "2.1",
      "",
    ],
  ];
  const used = new Set(named.map((item) => item[0]));
  const rows = named.map(([number, name, official, group, slug, sectionNumber, sectionName]) =>
    fciRecord({ number, name, official, group, slug, sectionNumber, sectionName }),
  );
  const toller = rows.find((breed) => breed.fci_cislo === 312);
  Object.assign(toller, {
    fci_skupina_nazov: "Retrievers, Flushing Dogs, Water Dogs",
    datum_platneho_standardu: "1987-06-24",
    vyuzitie: "Retriever na lákanie a prinášanie vodného vtáctva",
    vyska_pes_cm: "48–51",
    vyska_suka_cm: "45–48",
    hmotnost_pes_kg: "20–23",
    hmotnost_suka_kg: "17–20",
    telo: LONG_FCI_TEXT,
    poznamka_chov: "Psy musia mať dva zjavne normálne semenníky úplne zostúpené v miešku.",
    zdroj_poznamka: "Iba FCI nomenklatúra a oficiálny FCI štandard; interná poznámka.",
  });
  let candidate = 1000;
  let syntheticIndex = 11;
  while (rows.length < 344) {
    while (used.has(candidate)) candidate += 1;
    const index = syntheticIndex;
    const group = ((index - 1) % 10) + 1;
    const groupEightSection = group === 8 ? String(((index - 1) % 3) + 1) : "1";
    const groupEightName =
      groupEightSection === "1"
        ? "Retrievery"
        : groupEightSection === "2"
          ? "Sliediče"
          : "Vodné psy";
    rows.push(
      fciRecord({
        number: candidate,
        name: `Testovacie plemeno ${index}`,
        official: `TEST BREED ${index}`,
        group,
        slug: `testovacie-plemeno-${index}`,
        sectionNumber: groupEightSection,
        sectionName: group === 8 ? groupEightName : "Testovacia sekcia",
      }),
    );
    used.add(candidate);
    candidate += 1;
    syntheticIndex += 1;
  }
  const noSource = rows.find((breed) => breed.fci_cislo === 279);
  delete noSource.fci_nomenklatura_url;
  delete noSource.fci_standard_pdf;
  delete noSource.zdroj_poznamka;
  for (const key of ["hlava_lebecna_cast", "hlava_tvarova_cast", "oci", "usi"])
    delete noSource[key];
  return rows;
}

function seedEditorialLabrador(sqlite) {
  const now = "2026-08-20T10:00:00.000Z";
  sqlite
    .prepare(
      `INSERT INTO managed_breeds (
    slug,name,status,image_url,image_key,gallery_json,fci_group,fci_section,origin,group_name,size,weight,height,lifespan,coat,
    energy,trainability,family,children,other_dogs,apartment,grooming,shedding,prey_drive,intro,character,needs,history,exercise,
    training,health,health_risks_json,good_for_json,consider_json,sources_json,accent,seo_title,created_at,updated_at,published_at,created_by,updated_by
  ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      "labradorsky-retriever",
      "Labradorský retriever",
      "published",
      "/images/hero-labrador.webp",
      null,
      "[]",
      8,
      "Retrievery",
      "Veľká Británia",
      "Retrievery",
      "stredne veľký až veľký",
      "25–36 kg",
      "54–57 cm",
      "10–13 rokov",
      "krátka",
      5,
      5,
      5,
      5,
      5,
      3,
      2,
      5,
      4,
      "Pôvodný redakčný úvod.",
      "Pôvodná redakčná povaha.",
      "Pôvodné potreby.",
      "Pôvodná história.",
      "Pôvodný pohyb.",
      "Pôvodný výcvik.",
      "Pôvodné zdravie.",
      '["DBK"]',
      '["aktívne rodiny"]',
      '["sklon k priberaniu"]',
      "[]",
      "forest",
      "Ručné SEO",
      now,
      now,
      now,
      "editor@psipedia.sk",
      "editor@psipedia.sk",
    );
}

function duplicateBreedAsLegacy(sqlite, sourceFciNumber, legacySlug) {
  const row = sqlite
    .prepare("SELECT * FROM managed_breeds WHERE fci_number=?")
    .get(sourceFciNumber);
  assert.ok(row, `Missing canonical FCI ${sourceFciNumber}`);
  delete row.id;
  row.slug = legacySlug;
  row.fci_number = null;
  row.import_key = null;
  const columns = Object.keys(row);
  sqlite
    .prepare(
      `INSERT INTO managed_breeds (${columns.join(",")}) VALUES (${columns.map(() => "?").join(",")})`,
    )
    .run(...columns.map((column) => row[column]));
}

function breedInputFromRow(row, overrides = {}) {
  return {
    name: row.name,
    slug: row.slug,
    status: row.status,
    image: row.image_url,
    imageKey: row.image_key,
    gallery: JSON.parse(row.gallery_json),
    fciNumber: row.fci_number,
    fciGroup: row.fci_group,
    fciSection: row.fci_section,
    fciSectionNumber: row.fci_section_number,
    officialFciName: row.official_fci_name,
    validStandardDate: row.valid_standard_date,
    workingTrial: row.working_trial,
    importKey: row.import_key,
    fciStandard: JSON.parse(row.fci_standard_json),
    editorialComplete: Boolean(row.editorial_complete),
    origin: row.origin,
    group: row.group_name,
    size: row.size,
    weight: row.weight,
    height: row.height,
    lifespan: row.lifespan,
    coat: row.coat,
    energy: row.energy,
    trainability: row.trainability,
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
    healthRisks: JSON.parse(row.health_risks_json),
    goodFor: JSON.parse(row.good_for_json),
    consider: JSON.parse(row.consider_json),
    sources: JSON.parse(row.sources_json),
    accent: row.accent,
    seo: JSON.parse(row.seo_json),
    ...overrides,
  };
}

async function api(worker, d1, path, body, method = "POST") {
  const headers = {
    "content-type": "application/json",
    "oai-authenticated-user-email": "admin@psipedia.sk",
    origin: "http://localhost",
    "sec-fetch-site": "same-origin",
  };
  return worker.fetch(
    new Request(`http://localhost${path}`, { method, headers, body: JSON.stringify(body) }),
    {
      DB: d1,
      ADMIN_EMAILS: "admin@psipedia.sk",
      ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
    },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

async function get(worker, d1, path) {
  try {
    return await worker.fetch(
      new Request(`http://localhost${path}`),
      {
        DB: d1,
        ADMIN_EMAILS: "admin@psipedia.sk",
        ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
      },
      { waitUntil() {}, passThroughOnException() {} },
    );
  } catch (error) {
    throw new Error(`${path}: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    });
  }
}

test("FCI section helpers preserve exact subsection values and dependent state", () => {
  const breeds = [
    { fciGroup: 8, fciSectionNumber: "1", fciSection: "Retrievery" },
    { fciGroup: 8, fciSectionNumber: "2", fciSection: "Sliediče" },
    { fciGroup: 8, fciSectionNumber: "3", fciSection: "Vodné psy" },
    { fciGroup: 2, fciSectionNumber: "2.1", fciSection: "Molosoidné plemená – mastifový typ" },
    { fciGroup: 2, fciSectionNumber: "2.1", fciSection: "" },
  ];
  assert.deepEqual(
    listFciSectionOptions(breeds, "8").map((section) => section.number),
    ["1", "2", "3"],
  );
  assert.deepEqual(listFciSectionOptions(breeds, "2"), [
    { number: "2.1", name: "Molosoidné plemená – mastifový typ", count: 2 },
  ]);
  assert.equal(validFciSectionForGroup(breeds, "2", "2.1"), "2.1");
  assert.equal(validFciSectionForGroup(breeds, "2", "3"), "");
  assert.equal(validFciSectionForGroup(breeds, "8", "2.1"), "");
  assert.equal(
    breedAtlasHref({ query: "labrador", fciGroup: "8", fciSection: "1", origin: "Veľká Británia" }),
    "/plemena?q=labrador&fciGroup=8&fciSection=1&origin=Ve%C4%BEk%C3%A1+Brit%C3%A1nia",
  );
  assert.deepEqual(parseBreedAtlasFilters({ energy: "active", q: "labrador" }), {
    query: "labrador",
    fciGroup: "",
    fciSection: "",
    origin: "",
  });
  assert.deepEqual(parseBreedAtlasFilters({ energy: "calm" }), {
    query: "",
    fciGroup: "",
    fciSection: "",
    origin: "",
  });
  assert.equal(publicFciSectionName(8, "1", "Retrievers"), "Retrievery");
  assert.equal(publicFciSectionName(2, "9.9", "Bezpečný pôvodný názov"), "Sekcia sa overuje");
  assert.equal(fciMeasurement("48–51", "cm"), "48–51 cm");
  assert.equal(fciMeasurement("20–23 kg", "kg"), "20–23 kg");
  assert.equal(combinedFciMeasurement(["48–51", "45–48"], "cm"), "45–51 cm");
  assert.equal(combinedFciMeasurement(["20–23", "17–20"], "kg"), "17–23 kg");
  assert.equal(publicFciDate("1987-06-24"), "24. 6. 1987");
  assert.deepEqual(inspectBreedMeasurement("52–62 cm", "height"), []);
  assert.ok(inspectBreedMeasurement("454", "height").some((issue) => issue.severity === "error"));
  assert.ok(
    inspectBreedMeasurement("4544545", "weight").some((issue) => issue.code === "glued-number"),
  );
  assert.equal(publicBreedMeasurement("454", "height", "52–62 cm"), "52–62 cm");
  assert.equal(publicBreedMeasurement("22–35", "weight"), "22–35 kg");
});

renderedTest("344-record FCI import remains idempotent and production routes preserve editorial and FCI data", async () => {
  const { sqlite, d1 } = database();
  seedEditorialLabrador(sqlite);
  const breeds = readyBreeds();
  const runtimeEnv = (globalThis.__CLOUDFLARE_WORKERS_ENV__ ??= {});
  Object.assign(runtimeEnv, { DB: d1, ADMIN_EMAILS: "admin@psipedia.sk" });
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("fci-import", String(Date.now()));
  const { default: worker } = await import(workerUrl.href);

  const previewResponse = await api(worker, d1, "/api/admin/import", { breeds, preview: true });
  assert.equal(previewResponse.status, 200);
  const preview = (await previewResponse.json()).preview;
  assert.deepEqual(
    {
      total: preview.total,
      created: preview.created,
      updated: preview.updated,
      errors: preview.errors.length,
    },
    { total: 344, created: 343, updated: 1, errors: 0 },
  );
  const importResponse = await api(worker, d1, "/api/admin/import", { breeds });
  assert.equal(importResponse.status, 409, "production route remains preview-only");
  const result = await importFciBreeds(d1, { breeds }, "admin@psipedia.sk");
  assert.equal(result.success, true, JSON.stringify(result.errors));
  assert.deepEqual(
    {
      created: result.created,
      updated: result.updated,
      skipped: result.skipped,
      published: result.published,
    },
    { created: 343, updated: 1, skipped: 0, published: 344 },
  );
  assert.equal(sqlite.prepare("SELECT COUNT(*) count FROM managed_breeds").get().count, 344);
  assert.equal(
    sqlite.prepare("SELECT COUNT(DISTINCT fci_number) count FROM managed_breeds").get().count,
    344,
  );
  assert.equal(
    sqlite.prepare("SELECT COUNT(DISTINCT import_key) count FROM managed_breeds").get().count,
    344,
  );
  assert.equal(
    sqlite.prepare("SELECT COUNT(DISTINCT slug) count FROM managed_breeds").get().count,
    344,
  );
  assert.equal(
    sqlite.prepare("SELECT COUNT(*) count FROM managed_breeds WHERE status='published'").get()
      .count,
    344,
  );
  for (let group = 1; group <= 10; group += 1)
    assert.ok(
      sqlite.prepare("SELECT COUNT(*) count FROM managed_breeds WHERE fci_group=?").get(group)
        .count > 0,
      `FCI group ${group}`,
    );

  sqlite
    .prepare("UPDATE managed_breeds SET height='454',weight='4544545' WHERE fci_number=171")
    .run();
  applyMigration(sqlite, "../drizzle/0024_breed_data_audit_repairs.sql");
  assert.deepEqual(
    {
      ...sqlite
        .prepare("SELECT height,weight,fci_section FROM managed_breeds WHERE fci_number=171")
        .get(),
    },
    {
      height: "52–62 cm",
      weight: "22–35 kg",
      fci_section: "Pastierske psy okrem švajčiarskych salašníckych psov",
    },
  );

  const homepage = await get(worker, d1, "/");
  assert.equal(homepage.status, 200);
  const homepageHtml = await homepage.text();
  assert.match(homepageHtml, /Objav plemená/);
  assert.match(homepageHtml, /home-side-unified-row/);
  sqlite.exec("SAVEPOINT no_breeds; UPDATE managed_breeds SET status='draft'");
  const emptyHomepage = await get(worker, d1, "/");
  assert.equal(emptyHomepage.status, 200);
  const emptyHomepageHtml = await emptyHomepage.text();
  assert.doesNotMatch(emptyHomepageHtml, /href="\/plemena\/[^"/?]+"/);
  sqlite.exec("ROLLBACK TO no_breeds; RELEASE no_breeds");

  const labrador = sqlite.prepare(`SELECT ${canonicalBreedRow} FROM managed_breeds WHERE fci_number=122`).get();
  assert.equal(labrador.slug, "labradorsky-retriever");
  assert.equal(labrador.image_url, "/images/hero-labrador.webp");
  assert.equal(labrador.intro, "Pôvodný redakčný úvod.");
  assert.equal(labrador.character, "Pôvodná redakčná povaha.");
  assert.equal(labrador.seo_title, "Ručné SEO");
  assert.equal(
    JSON.parse(labrador.fci_standard_json).historicky_suhrn,
    "História plemena Labradorský retriever.",
  );

  const changed = breeds.map((breed) =>
    breed.fci_cislo === 122
      ? { ...breed, slug: "slug-sa-nesmie-zmenit", nazov_sk: "Labradorský retriever FCI" }
      : breed,
  );
  const repeat = await importFciBreeds(d1, { breeds: changed }, "admin@psipedia.sk");
  assert.equal(repeat.success, true, JSON.stringify(repeat.errors));
  assert.equal(repeat.created, 0);
  assert.equal(repeat.updated, 344);
  assert.equal(
    sqlite.prepare("SELECT slug FROM managed_breeds WHERE fci_number=122").get().slug,
    "labradorsky-retriever",
  );

  const enriched = {
    ...breeds.find((breed) => breed.fci_cislo === 122),
    redakcny_profil: {
      prehlad_plemena: "Praktický prehľad importovaný cez admin.",
      odporucanie_pohyb: "Denne 90 minút aktivity.",
      hlavne_vlastnosti: [
        { nazov: "Pracovitosť", hodnotenie: 5 },
        { nazov: "Oddanosť", hodnotenie: 5 },
      ],
      sporty: [
        {
          kluc: "canicross",
          nazov: "Canicross",
          hodnotenie: 4,
          poznamka: "Vhodný pri dobrej kondícii.",
        },
      ],
    },
  };
  const enrichedResult = await importFciBreeds(d1, { breeds: [enriched] }, "admin@psipedia.sk");
  assert.equal(enrichedResult.success, true, JSON.stringify(enrichedResult.errors));
  let importedEditorial = JSON.parse(
    sqlite.prepare(`SELECT ${BREED_SQL_V2_READ_EXPRESSIONS.editorial_json} AS editorial_json FROM managed_breeds WHERE fci_number=122`).get()
      .editorial_json,
  );
  assert.equal(importedEditorial.overview, "Praktický prehľad importovaný cez admin.");
  assert.equal(importedEditorial.exerciseTip, "Denne 90 minút aktivity.");
  assert.equal(
    JSON.parse(
      sqlite.prepare("SELECT sports_json FROM managed_breeds WHERE fci_number=122").get()
        .sports_json,
    )[0].key,
    "canicross",
  );

  const now = "2026-08-30T12:00:00.000Z";
  const labradorId = sqlite.prepare("SELECT id FROM managed_breeds WHERE fci_number=122").get().id;
  const rottweilerId = sqlite
    .prepare("SELECT id FROM managed_breeds WHERE fci_number=147")
    .get().id;
  const articleId = Number(
    sqlite
      .prepare(
        `INSERT INTO managed_articles (slug,title,excerpt,category,portal_section,status,accent,author,intro,takeaway,sections_json,sources_json,reading_minutes,created_at,updated_at,published_at,created_by,updated_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        "suvisiaci-clanok",
        "Súvisiaci článok o labradorovi",
        "Praktický článok pre majiteľov.",
        "Život so psom",
        "clanky",
        "published",
        "forest",
        "Redakcia Psipedia",
        "Úvod",
        "Zhrnutie",
        "[]",
        "[]",
        5,
        now,
        now,
        now,
        "editor@psipedia.sk",
        "editor@psipedia.sk",
      ).lastInsertRowid,
  );
  const stationId = Number(
    sqlite
      .prepare(
        `INSERT INTO directory_profiles (slug,name,category,status,excerpt,description,services_json,qualifications_json,city,region,created_at,updated_at,published_at,created_by,updated_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        "labrador-domov",
        "Labrador domov",
        "chovatelske-stanice",
        "published",
        "Chovateľská stanica labradorov.",
        "Profil stanice",
        "[]",
        "[]",
        "Bratislava",
        "Bratislavský kraj",
        now,
        now,
        now,
        "editor@psipedia.sk",
        "editor@psipedia.sk",
      ).lastInsertRowid,
  );
  const clubId = Number(
    sqlite
      .prepare(
        `INSERT INTO directory_profiles (slug,name,category,status,excerpt,description,services_json,qualifications_json,city,region,created_at,updated_at,published_at,created_by,updated_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        "retriever-klub",
        "Retriever klub",
        "chovatelske-kluby",
        "published",
        "Klub pre retrievery.",
        "Profil klubu",
        "[]",
        "[]",
        "Bratislava",
        "Bratislavský kraj",
        now,
        now,
        now,
        "editor@psipedia.sk",
        "editor@psipedia.sk",
      ).lastInsertRowid,
  );
  const editedLabrador = breedInputFromRow(
    sqlite.prepare(`SELECT ${canonicalBreedRow} FROM managed_breeds WHERE id=?`).get(labradorId),
    {
      editorial: {
        coatCare: "Redakčná starostlivosť o srsť.",
        familyLife: "Rodinný život plemena.",
        otherDogsLife: "Vzťah k iným psom.",
        curiosities: "Zaujímavosť o plemene.",
        commonOwnerMistakes: "Častá chyba majiteľov.",
      },
      sports: [
        { key: "agility", label: "Agility", rating: 4, note: "Vhodné pri správnom vedení." },
      ],
      relatedBreedIds: [rottweilerId],
      relatedArticleIds: [articleId],
      directoryProfileIds: [stationId, clubId],
    },
  );
  const currentBreedVersion = sqlite
    .prepare("SELECT updated_at FROM managed_breeds WHERE id=?")
    .get(labradorId).updated_at;
  const editResponse = await api(
    worker,
    d1,
    `/api/admin/breeds/${labradorId}`,
    { ...editedLabrador, expectedUpdatedAt: currentBreedVersion },
    "PUT",
  );
  assert.equal(editResponse.status, 200);

  // Canonical SQL, not the historical receipt, supplies public numeric facts.
  sqlite.prepare("INSERT INTO breed_public_facts (breed_id,height_min_cm,height_max_cm,weight_min_kg,weight_max_kg,lifespan_min_years,lifespan_max_years) VALUES (?,?,?,?,?,?,?) ON CONFLICT(breed_id) DO UPDATE SET height_min_cm=excluded.height_min_cm,height_max_cm=excluded.height_max_cm,weight_min_kg=excluded.weight_min_kg,weight_max_kg=excluded.weight_max_kg,lifespan_min_years=excluded.lifespan_min_years,lifespan_max_years=excluded.lifespan_max_years")
    .run(labradorId,49,63,21,34,11,14);
  // Toller also needs a canonical range on its public profile. The FCI
  // measurement assertions below still exercise the separate standard table.
  const tollerId = sqlite.prepare("SELECT id FROM managed_breeds WHERE fci_number=312").get().id;
  sqlite.prepare(`
    INSERT INTO breed_public_facts (breed_id,height_min_cm,height_max_cm,weight_min_kg,weight_max_kg)
    VALUES (?,?,?,?,?)
    ON CONFLICT(breed_id) DO UPDATE SET
      height_min_cm=excluded.height_min_cm,height_max_cm=excluded.height_max_cm,
      weight_min_kg=excluded.weight_min_kg,weight_max_kg=excluded.weight_max_kg
  `).run(tollerId, 45, 51, 17, 23);
  const staleDimensions = JSON.stringify({ heightMinCm: 48, heightMaxCm: 64, weightMinKg: 20, weightMaxKg: 35, lifespanMinYears: 10, lifespanMaxYears: 15 });
  sqlite.prepare("INSERT INTO breed_notion_controlled_values (breed_id, values_json, notion_values_json) VALUES (?, ?, ?)")
    .run(labradorId, staleDimensions, staleDimensions);
  const detail = await get(worker, d1, "/plemena/retrievery-sliedice-vodne/labradorsky-retriever");
  assert.equal(detail.status, 200);
  const detailHtml = await detail.text();
  assert.match(detailHtml, /Plemeno v skratke/);
  assert.match(detailHtml, /49–63 cm/);
  assert.match(detailHtml, /21–34 kg/);
  assert.match(detailHtml, /11–14 rokov/);
  const comparison = await get(worker, d1, "/porovnat-plemena?prve=labradorsky-retriever&druhe=nova-scotia-duck-tolling-retriever");
  assert.equal(comparison.status, 200);
  const comparisonHtml = await comparison.text();
  assert.match(comparisonHtml, /Porovnaj dve plemená psov/);
  assert.match(comparisonHtml, /11–14 rokov/);
  assert.match(detailHtml, /O plemene/);
  assert.match(detailHtml, /Hodí sa pre/);
  assert.match(detailHtml, /Treba zvážiť/);
  assert.match(detailHtml, /Redakčná starostlivosť o srsť/);
  assert.match(detailHtml, /Častá chyba majiteľov/);
  assert.match(detailHtml, /Agility/);
  assert.match(detailHtml, /Oficiálne zaradenie FCI/);
  assert.match(detailHtml, /href="\/plemena\/retrievery-sliedice-vodne\/labradorsky-retriever\/fci-standard"/);
  assert.doesNotMatch(detailHtml, /História plemena Labradorský retriever\./);
  assert.match(detailHtml, /href="\/plemena\/retrievery-sliedice-vodne"/);
  assert.match(detailHtml, /href="\/plemena\?fciGroup=8&amp;fciSection=1"/);
  assert.match(detailHtml, /Súvisiaci článok o labradorovi/);
  assert.match(detailHtml, /Labrador domov/);
  assert.match(detailHtml, /Retriever klub/);
  assert.match(detailHtml, /Podobné plemená/);
  assert.match(detailHtml, /Rotvajler/);
  assert.match(detailHtml, /href="\/adresar\/treneri"/);
  assert.doesNotMatch(detailHtml, /\/adresar\/treneri\?breed=/);

  const fciDetail = await get(worker, d1, "/plemena/retrievery-sliedice-vodne/labradorsky-retriever/fci-standard");
  assert.equal(fciDetail.status, 200);
  const fciDetailHtml = await fciDetail.text();
  // Notion 60 moved historical FCI subfields into the standalone História content field.
  assert.doesNotMatch(fciDetailHtml, /História plemena Labradorský retriever\./);
  assert.match(fciDetailHtml, /Lebečná časť podľa štandardu/);
  assert.match(fciDetailHtml, /Tvárová časť podľa štandardu/);
  assert.match(fciDetailHtml, /50–60 cm/);
  assert.match(fciDetailHtml, /48–58 cm/);
  assert.match(fciDetailHtml, /20–30 kg/);
  assert.match(fciDetailHtml, /18–28 kg/);
  assert.doesNotMatch(fciDetailHtml, /FCI nomenklatúra/);
  assert.match(fciDetailHtml, /Oficiálny FCI štandard \(PDF\)/);
  assert.match(fciDetailHtml, /data-fci-group="celkovy-vzhlad-a-povaha"/);
  assert.match(fciDetailHtml, /href="#celkovy-vzhlad-a-povaha"/);
  assert.match(fciDetailHtml, /data-fci-subsection/);
  assert.doesNotMatch(
    fciDetailHtml,
    /data-fci-trigger=|data-testid="fci-expand-all"|data-testid="fci-collapse-all"/,
  );
  // A separate Zdroj a referencia section is shown only if the compact source note exists.
  assert.ok((fciDetailHtml.match(/data-fci-group=/g) ?? []).length >= 6);
  assert.ok((fciDetailHtml.match(/data-fci-group=/g) ?? []).length <= 8);

  const tollerMain = await get(worker, d1, "/plemena/retrievery-sliedice-vodne/nova-scotia-duck-tolling-retriever");
  assert.equal(tollerMain.status, 200);
  const tollerMainHtml = await tollerMain.text();
  assert.match(tollerMainHtml, /Nova Scotia Duck Tolling Retriever/);
  // The canonical official name remains intact, but a case-only duplicate is not rendered in the hero.
  assert.equal(sqlite.prepare("SELECT official_fci_name FROM managed_breeds WHERE fci_number=312").get().official_fci_name, "NOVA SCOTIA DUCK TOLLING RETRIEVER");
  assert.doesNotMatch(tollerMainHtml, /NOVA SCOTIA DUCK TOLLING RETRIEVER/);
  assert.match(detailHtml, /LABRADOR RETRIEVER/);
  assert.match(tollerMainHtml, /45–51 cm/);
  assert.match(tollerMainHtml, /17–23 kg/);
  assert.match(tollerMainHtml, /Fotografia sa pripravuje/);
  const tollerFciResponse = await get(
    worker,
    d1,
    "/plemena/retrievery-sliedice-vodne/nova-scotia-duck-tolling-retriever/fci-standard",
  );
  assert.equal(tollerFciResponse.status, 200);
  const tollerFci = await tollerFciResponse.text();
  assert.match(tollerFci, /48–51 cm/);
  assert.match(tollerFci, /45–48 cm/);
  assert.match(tollerFci, /20–23 kg/);
  assert.match(tollerFci, /17–20 kg/);
  assert.match(tollerFci, /Úplný koniec odborného textu\./);
  // The removed standalone effective-standard date is not part of Notion 60.
  assert.doesNotMatch(tollerFci, /24\. 6\. 1987/);
  assert.doesNotMatch(tollerFci, /1987-06-24/);
  assert.doesNotMatch(tollerFci, /Chovateľská poznámka/);

  const fciOnly = await get(worker, d1, "/plemena/durice/ciernohorsky-horsky-duric");
  assert.equal(fciOnly.status, 200);
  const fciOnlyHtml = await fciOnly.text();
  assert.match(fciOnlyHtml, /Čiernohorský horský durič/);
  assert.match(fciOnlyHtml, /Fotografia sa pripravuje/);
  assert.match(fciOnlyHtml, /href="\/plemena\/durice\/ciernohorsky-horsky-duric\/fci-standard"/);
  assert.doesNotMatch(fciOnlyHtml, /FCI nomenklatúra/);
  const fciOnlyStandard = await get(worker, d1, "/plemena/durice/ciernohorsky-horsky-duric/fci-standard");
  assert.equal(fciOnlyStandard.status, 200);
  const fciOnlyStandardHtml = await fciOnlyStandard.text();
  assert.doesNotMatch(fciOnlyStandardHtml, /História plemena Čiernohorský horský durič/);
  assert.doesNotMatch(fciOnlyStandardHtml, /FCI nomenklatúra/);
  assert.doesNotMatch(fciOnlyStandardHtml, /Oficiálny FCI štandard \(PDF\)/);

  for (const [slug, group] of [
    ["nemecky-ovciak", "ovciarske-a-pastierske"],
    ["border-kolia", "ovciarske-a-pastierske"],
    ["rotvajler", "pince-bradace-molosy-salasnicke"],
    ["testovacie-plemeno-11", "ovciarske-a-pastierske"],
  ]) {
    const response = await get(worker, d1, `/plemena/${group}/${slug}`);
    assert.equal(response.status, 200, slug);
    assert.match(await response.text(), /fci-standard/, slug);
    const fciResponse = await get(worker, d1, `/plemena/${group}/${slug}/fci-standard`);
    assert.equal(fciResponse.status, 200, `${slug} FCI`);
  }

  duplicateBreedAsLegacy(sqlite, 5, "anglicky-koker-spaniel");
  duplicateBreedAsLegacy(sqlite, 161, "beagle");
  duplicateBreedAsLegacy(sqlite, 57, "madarska-vyzla");
  const canonicalAtlas = await get(worker, d1, "/plemena");
  assert.equal(canonicalAtlas.status, 200);
  const canonicalAtlasHtml = await canonicalAtlas.text();
  assert.match(canonicalAtlasHtml, /49–63 cm/);
  assert.match(canonicalAtlasHtml, /21–34 kg/);
  assert.doesNotMatch(canonicalAtlasHtml, /href="\/plemena\/beagle"/);
  assert.doesNotMatch(canonicalAtlasHtml, /href="\/plemena\/madarska-vyzla"/);
  assert.doesNotMatch(canonicalAtlasHtml, /href="\/plemena\/anglicky-koker-spaniel"/);
  assert.match(canonicalAtlasHtml, /"@type":"CollectionPage"/);
  assert.match(canonicalAtlasHtml, /Porovnať plemená/);
  assert.doesNotMatch(canonicalAtlasHtml, /Pokojnejšie|>\s*Aktívne\s*<\/button>/);
  const { urls: sitemapUrls } = await readPublicSitemap({
    requireIndex: true,
    getXml: async (path) => {
      const response = await get(worker, d1, path);
      assert.equal(response.status, 200, path);
      return response.text();
    },
  });
  const breedUrls = sitemapUrls.filter(
    (url) =>
      /^https:\/\/psipedia\.sk\/plemena\/[^/]+\/[^/]+$/.test(url) &&
      url !== "https://psipedia.sk/plemena/vyber-plemena",
  );
  assert.equal(breedUrls.length, 344);
  const groupUrls = sitemapUrls.filter((url) => /^https:\/\/psipedia\.sk\/plemena\/[^/]+$/.test(url) && url !== "https://psipedia.sk/plemena/vyber-plemena");
  assert.equal(groupUrls.length, 10);
  for (const url of groupUrls) {
    const path = new URL(url).pathname;
    const response = await get(worker, d1, path);
    assert.equal(response.status, 200, path);
    const html = await response.text();
    assert.match(html, /data-fci-group-landing=/);
    assert.ok(html.includes(`href="${url}"`), `canonical ${path}`);
    assert.doesNotMatch(html, /<meta name="robots" content="noindex/);
    for (const profile of breedUrls.filter((entry) => entry.startsWith(`${url}/`))) {
      assert.ok(html.includes(`href="${new URL(profile).pathname}"`), `server-rendered ${profile}`);
    }
  }
  const groupFour = await get(worker, d1, "/plemena/jazveciky");
  assert.match(await groupFour.text(), /deväť variet jazvečíka/);

  assert.ok(!sitemapUrls.some((url) => url.includes("/fci-standard")));
  assert.equal(new Set(sitemapUrls).size, sitemapUrls.length);
  for (const [legacySlug, canonicalSlug] of [
    ["anglicky-koker-spaniel", "anglicky-kokerspaniel"],
    ["beagle", "bigl"],
    ["madarska-vyzla", "madarsky-kratkosrsty-stavac-vyzla"],
  ]) {
    const legacy = await get(worker, d1, `/plemena/${legacySlug}`);
    assert.equal(legacy.status, 301);
    const group = {
      "anglicky-kokerspaniel": "retrievery-sliedice-vodne",
      bigl: "durice",
      "madarsky-kratkosrsty-stavac-vyzla": "stavace",
    }[canonicalSlug];
    assert.equal(legacy.headers.get("location"), `http://localhost/plemena/${group}/${canonicalSlug}`);
    const canonical = await get(worker, d1, `/plemena/${group}/${canonicalSlug}`);
    assert.equal(canonical.status, 200);
  }

  const detailSource = readFileSync(
    new URL("../app/plemena/[slug]/page.tsx", import.meta.url),
    "utf8",
  );
  const fciSource = readFileSync(
    new URL("../app/plemena/[slug]/fci-standard/page.tsx", import.meta.url),
    "utf8",
  );
  const listingSource = readFileSync(
    new URL("../components/breed-browser.tsx", import.meta.url),
    "utf8",
  );
  const navSource = readFileSync(
    new URL("../components/breed-section-nav.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(detailSource, /preview|breed-profile-next/i);
  assert.doesNotMatch(fciSource, /preview|breed-profile-next/i);
  assert.match(fciSource, /index:\s*false/);
  assert.doesNotMatch(listingSource, /Pokojnejšie|setEnergy|energyMatch|>\s*Aktívne\s*<\/button>/);
  assert.match(detailSource, /PublicDataCard/);
  assert.match(detailSource, /id="sporty"/);
  assert.doesNotMatch(navSource, /IntersectionObserver|aria-current|onClick/);
  assert.match(navSource, /href=\{`#\$\{item.id\}`\}/);
});

renderedTest("FCI preview rejects missing numbers, invalid groups and duplicate identities without writing", async () => {
  const { sqlite, d1 } = database();
  const runtimeEnv = (globalThis.__CLOUDFLARE_WORKERS_ENV__ ??= {});
  Object.assign(runtimeEnv, { DB: d1, ADMIN_EMAILS: "admin@psipedia.sk" });
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("fci-invalid", String(Date.now()));
  const { default: worker } = await import(workerUrl.href);
  const good = fciRecord({
    number: 122,
    name: "Labradorský retriever",
    official: "LABRADOR RETRIEVER",
    group: 8,
    slug: "labradorsky-retriever",
  });
  const unauthorized = await worker.fetch(
    new Request("http://localhost/api/admin/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ breeds: [good], preview: true }),
    }),
    {
      DB: d1,
      ADMIN_EMAILS: "admin@psipedia.sk",
      ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
    },
    { waitUntil() {}, passThroughOnException() {} },
  );
  assert.equal(unauthorized.status, 401);
  for (const breeds of [
    [{ ...good, fci_cislo: "" }],
    [{ ...good, fci_skupina: 11 }],
    [{ ...good, hmotnost_pes_kg: "4544545" }],
    [{ ...good, redakcny_profil: { dlzka_zivota: "15–12 rokov" } }],
    [good, { ...good, nazov_sk: "Duplikát" }],
  ]) {
    const response = await api(worker, d1, "/api/admin/import", { breeds, preview: true });
    assert.equal(response.status, 200);
    const preview = (await response.json()).preview;
    assert.ok(preview.errors.length > 0);
    assert.equal(sqlite.prepare("SELECT COUNT(*) count FROM managed_breeds").get().count, 0);
  }
});

test("breed encyclopedia relation storage remains bounded while editor follows Notion 60", () => {
  const migration = readFileSync(
    new URL("../drizzle/0023_big_shinko_yamashiro.sql", import.meta.url),
    "utf8",
  );
  assert.match(migration, /ADD `editorial_json`/);
  assert.match(migration, /ADD `sports_json`/);
  assert.match(migration, /ADD `related_breeds_json`/);
  assert.match(migration, /CREATE TABLE `breed_article_relations`/);
  assert.match(migration, /CREATE TABLE `breed_directory_relations`/);
  assert.match(migration, /source-data-exact/);
  assert.doesNotMatch(migration, /LIKE|fuzzy/i);
  const store = readFileSync(new URL("../lib/breed-store.ts", import.meta.url), "utf8");
  const relationQuery = store.slice(
    store.indexOf("export async function getBreedDetailRelations"),
    store.indexOf("function clean("),
  );
  assert.match(relationQuery, /LIMIT 5/);
  assert.match(relationQuery, /LIMIT 4/);
  assert.match(relationQuery, /LIMIT 3/);
  assert.doesNotMatch(relationQuery, /SELECT \*/);
  assert.match(store, /LIMIT 500/);
  const breedEditor = readFileSync(
    new URL("../components/admin-breed-editor.tsx", import.meta.url),
    "utf8",
  );
  for (const label of [
    "Redakcia starostlivosť o srsť",
    "Redakcia život v rodine",
    "Redakcia spolužitie so psami",
    "Zaujímavosti",
    "Časté chyby majiteľov",
    "Športy a aktivity",
  ])
    assert.match(breedEditor, new RegExp(label));
  assert.doesNotMatch(breedEditor, /<AdminBreedRelationGroup|breed-relations/);
  // This is only a visible-field change. Canonical relation IDs are still
  // read and saved by the existing model; no D1 or public relationship loss.
  for (const field of ["relatedArticleIds","relatedBreedIds","directoryProfileIds"])
    assert.match(breedEditor, new RegExp(field));
  const articleEditor = readFileSync(
    new URL("../components/admin-article-editor.tsx", import.meta.url),
    "utf8",
  );
  // The article editor shows compact selected-breed chips after its visual redesign.
  // Verify the canonical relation field and editable picker, not a legacy heading.
  assert.match(articleEditor, /Prepojené plemená/);
  assert.match(articleEditor, /relatedBreedIds/);
  assert.match(articleEditor, /id="article-breed-search"/);
  assert.match(articleEditor, /setRelatedBreedIds/);
});

test("FCI standard only combines verified identical male/female height AND weight", () => {
  const dog = [
    { label: "Výška", value: "38–41 cm" },
    { label: "Hmotnosť", value: "cca 23 kg" },
  ];
  const bitch = [
    { label: "Výška", value: "38–41 cm" },
    { label: "Hmotnosť", value: "cca 23 kg" },
  ];
  assert.deepEqual(fciSexMeasurementGroups(dog, bitch), [{ label: "Pes aj suka", facts: dog }]);

  assert.deepEqual(
    fciSexMeasurementGroups(dog, [
      { label: "Výška", value: "38–41 cm" },
      { label: "Hmotnosť", value: "22 kg" },
    ]).map((group) => group.label),
    ["Pes", "Suka"],
  );
  assert.deepEqual(
    fciSexMeasurementGroups(
      [{ label: "Výška", value: "38–41 cm" }],
      [{ label: "Výška", value: "38–41 cm" }],
    ).map((group) => group.label),
    ["Pes", "Suka"],
  );
  assert.deepEqual(
    fciSexMeasurementGroups(dog, []).map((group) => group.label),
    ["Pes"],
  );
  assert.deepEqual(fciSexMeasurementGroups([], []), []);
});

test("FCI measurement source receipt respects historical values and invalid fallbacks", () => {
  const fci=["55–60", "53–58"];
  const historic=publicBreedMeasurementWithSource("57–63 cm","height",fci);
  assert.deepEqual(historic,{
    value:"57–63 cm",source:"legacy",legacy:"57–63 cm",fci:"53–60 cm",
  });
  const missing=publicBreedMeasurementWithSource("454 cm","height",fci);
  assert.equal(missing.value,"53–60 cm");
  assert.equal(missing.source,"fci");
  const empty=publicBreedMeasurementWithSource("454 cm","height",[]);
  assert.equal(empty.value,"");
  assert.equal(empty.source,"none");
  const weight=publicBreedMeasurementWithSource("","weight",["22–25","24–28"]);
  assert.equal(weight.value,"22–28 kg");
  assert.equal(weight.source,"fci");
});

// Issue #1365: the public Labrador profile showed truncated editorial
// values (weight cut at 100 characters, a "Treba zvážiť" bullet cut at
// 240 characters). The FCI import must keep the full Notion values.
const LABRADOR_WEIGHT_1365 =
  "Orientačne podľa AKC: psy 65–80 lb (29,5–36,3 kg), sučky 55–70 lb (24,9–31,8 kg). FCI štandard hmotnosť neurčuje.";
const LABRADOR_CONSIDER_1365 =
  "Pri nedostatku pohybu a podnetov môže byť mladý labrador veľmi náročný na pozornosť. Treba počítať s pĺznutím, mokrou a zablatenou srsťou po práci vo vode a s dôslednou kontrolou hmotnosti. Nie je vhodné predpokladať, že každý labrador bude automaticky pokojný alebo bezproblémový pri deťoch a iných psoch.";

test("FCI import keeps long editorial values from #1365 instead of silently truncating them", () => {
  assert.equal(LABRADOR_WEIGHT_1365.length, 113);
  assert.equal(LABRADOR_CONSIDER_1365.length, 306);
  const record = fciRecord({
    number: 122,
    name: "Labradorský retriever",
    official: "LABRADOR RETRIEVER",
    group: 8,
    slug: "labradorsky-retriever",
  });
  record.redakcny_profil = {
    hmotnost: LABRADOR_WEIGHT_1365,
    na_co_si_dat_pozor: [LABRADOR_CONSIDER_1365],
  };
  const result = prepareFciBreedImport([record]);
  assert.deepEqual(result.errors, [], JSON.stringify(result.errors));
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].profile?.weight, LABRADOR_WEIGHT_1365);
  assert.deepEqual(result.records[0].profile?.consider, [LABRADOR_CONSIDER_1365]);
  // Over the 2000-character guard the import must fail loudly instead of
  // silently slicing the item, same as the admin save path.
  const tooLong = {
    ...record,
    redakcny_profil: { na_co_si_dat_pozor: ["x".repeat(2001)] },
  };
  const rejected = prepareFciBreedImport([tooLong]);
  assert.equal(rejected.records.length, 0);
  assert.equal(rejected.errors.length, 1);
  assert.match(rejected.errors[0].message, /presahuje limit 2000 znakov/);
});
