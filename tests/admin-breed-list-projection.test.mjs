import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { resolvePublicBreedFacts } from "../lib/breed-public-facts.mjs";

const source = readFileSync(new URL("../lib/breed-store.ts", import.meta.url), "utf8");
const start = source.indexOf("export async function listManagedBreedSummaries");
const end = source.indexOf("export async function listPublishedBreedIndex", start);
const fn = source.slice(start, end);
const found = source.match(/const sqlBreedSummarySql = `([\s\S]*?)`;/);
const sqlRead = source.match(/const sqlBreedSummarySql = `([\s\S]*?)`;/);
if (!sqlRead) throw Error("SQL-primary admin summary statement is missing.");
if (!found) throw Error("Admin breed summary statement is missing.");

test("breed list queries only scalar overview and FCI references, not full JSON bodies", () => {
  assert.doesNotMatch(found[1], /(?:,\s*|\bSELECT\s+)editorial_json\b/);
  assert.doesNotMatch(found[1], /(?:,\s*|\bSELECT\s+)fci_standard_json\b/);
  assert.match(found[1], /AS\s*editorial_overview/);
  assert.match(found[1], /AS\s*fci_standard_pdf/);
  assert.match(found[1], /AS\s*fci_nomenklatura_url/);
  assert.match(found[1], /sports_json/);
  assert.match(found[1], /article_relation_count/);
  assert.match(found[1], /directory_relation_count/);
  assert.match(found[1], /ORDER\s*BY\s*fci_group,\s*name\s*LIMIT\s*\?/);
  assert.match(sqlRead[1], /AS\s*editorial_overview/);
  assert.match(sqlRead[1], /AS\s*fci_standard_pdf/);
  assert.match(sqlRead[1], /AS\s*fci_nomenklatura_url/);
  assert.match(sqlRead[1], /breed_editorial_text/);
  assert.match(sqlRead[1], /breed_fci_standard/);
  assert.doesNotMatch(sqlRead[1], /json_extract\(editorial_json|json_valid\(fci_standard_json/);
  assert.match(fn, /result\s*\.results\s*\.map\(\s*fromSummaryRow\s*\)/);
});

test("canonical summary works with complete, sparse and absent SQL rows after physical drop", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(
      "CREATE TABLE managed_breeds (id INTEGER PRIMARY KEY, slug TEXT, name TEXT, status TEXT, image_url TEXT, fci_number INTEGER, fci_group INTEGER, fci_section TEXT, fci_section_number TEXT, origin TEXT, group_name TEXT, official_fci_name TEXT, accent TEXT, updated_at TEXT, editorial_json TEXT, sports_json TEXT, fci_standard_json TEXT, needs TEXT, exercise TEXT, training TEXT, health TEXT, intro TEXT)",
    );
    db.exec("CREATE TABLE breed_article_relations(breed_id INTEGER)");
    db.exec("CREATE TABLE breed_directory_relations(breed_id INTEGER)");
    const add = db.prepare(
      "INSERT INTO managed_breeds VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    );
    const samples = [
      [
        1,
        "breed-1",
        "Complete",
        "published",
        "/media/a.png",
        347,
        1,
        "",
        "",
        "Švajčiarsko",
        "FCI",
        "FCI Name",
        "gold",
        "2026-10-25",
        JSON.stringify({ overview: "Overený text", coatCare: "x".repeat(11000) }),
        JSON.stringify([{ key: "agility", label: "Agility", rating: 5 }]),
        JSON.stringify({
          fci_standard_pdf: "https://example.test/fci.pdf",
          otherSection: "x".repeat(17000),
        }),
        "Pohyb",
        "",
        "",
        "",
      ],
      [
        2,
        "breed-2",
        "Draft",
        "draft",
        "",
        null,
        2,
        "",
        "",
        "",
        "FCI",
        "Name",
        "blue",
        "2026-10-24",
        "broken JSON",
        "[]",
        "{malformed",
        "",
        "",
        "",
        "",
      ],
      [
        3,
        "breed-3",
        "Sparse",
        "draft",
        "",
        15,
        3,
        "",
        "",
        "",
        "FCI",
        "Name",
        "gray",
        "2026-10-22",
        JSON.stringify({ overview: "  ", coatCare: "x".repeat(3300) }),
        JSON.stringify([{ key: "running", label: "Beh", rating: 2 }]),
        JSON.stringify({
          fci_nomenklatura_url: "https://example.test/list",
          otherField: "x".repeat(3300),
        }),
        "",
        "",
        "",
        "",
      ],
    ];
    for (const row of samples) add.run(...row, "Úvod plemena");
    db.prepare("INSERT INTO breed_article_relations(breed_id) VALUES (?)").run(1);
    db.prepare("INSERT INTO breed_directory_relations(breed_id) VALUES (?)").run(1);

    db.exec("CREATE TABLE breed_editorial_text(breed_id INTEGER PRIMARY KEY, overview TEXT); CREATE TABLE breed_fci_standard(breed_id INTEGER PRIMARY KEY, fci_fci_standard_pdf TEXT, fci_fci_nomenklatura_url TEXT);");
    db.exec("INSERT INTO breed_editorial_text VALUES (1,'Overený text'),(3,'  '); INSERT INTO breed_fci_standard VALUES (1,'https://example.test/fci.pdf',NULL),(3,NULL,'https://example.test/list'); ALTER TABLE managed_breeds DROP COLUMN editorial_json; ALTER TABLE managed_breeds DROP COLUMN fci_standard_json;");
    db.exec("CREATE TABLE breed_public_facts(breed_id INTEGER PRIMARY KEY,origin_countries_json TEXT)");
    db.prepare("INSERT INTO breed_public_facts VALUES (?,?)").run(1,JSON.stringify(["Belgicko","Francúzsko"]));
    const projection = db.prepare(found[1]).all(500);
    assert.equal(resolvePublicBreedFacts({origin:projection[0].origin},{originCountries:JSON.parse(projection[0].origin_countries_json)}).origin,"Belgicko, Francúzsko");
    assert.equal(projection[0].origin,"Švajčiarsko","historical origin remains untouched");
    assert.equal(projection[1].origin_countries_json,null,"missing fact row retains fallback");
    assert.deepEqual(
      projection.map((row) => [row.id, row.article_relation_count, row.directory_relation_count]),
      [
        [1, 1, 1],
        [2, 0, 0],
        [3, 0, 0],
      ],
    );
    for (let i = 0; i < samples.length; i++) {
      const row = projection[i];
      assert.equal(row.editorial_overview ?? "", ["Overený text", "", "  "][i]);
      assert.equal(row.fci_standard_pdf ?? "", ["https://example.test/fci.pdf", "", ""][i]);
      assert.equal(row.fci_nomenklatura_url ?? "", ["", "", "https://example.test/list"][i]);
    }
    assert.equal(
      projection.some((row) => String(row.editorial_overview).includes("x".repeat(1000))),
      false,
    );
  } finally {
    db.close();
  }
});


test("breed editor searches all directory records and loads selected links regardless of alphabet", () => {
  const editorFn = source.slice(
    source.indexOf("export async function getBreedEditorOptions"),
    source.indexOf("export async function getBreedDetailRelations"),
  );
  const statements = [...editorFn.matchAll(/database\.prepare\(\s*"([^"]+)"/g)].map((match) => match[1]);
  assert.equal(statements.length, 3);
  assert.doesNotMatch(statements[2], /LIMIT\s+500/i);
  assert.match(statements[2], /json_each\(\?\)/);
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("CREATE TABLE directory_profiles(id INTEGER PRIMARY KEY,name TEXT,category TEXT,city TEXT,region TEXT)");
    const insert = db.prepare("INSERT INTO directory_profiles VALUES (?,?,?,'Malinovo','Bratislavský kraj')");
    for (let id = 1; id <= 550; id++) insert.run(id, "Stanica " + id, "chovatelske-stanice");
    insert.run(1859, "zo Šaštínskeho lesa", "chovatelske-stanice");
    const selected = db.prepare(statements[2]).all(JSON.stringify([1859]));
    assert.deepEqual(selected.map((row) => row.id), [1859]);
  } finally {
    db.close();
  }

  const route = readFileSync(new URL("../app/api/admin/breeds/relation-options/route.ts", import.meta.url), "utf8");
  assert.match(route, /slug LIKE \?/);
  assert.match(route, /category=\?/);
  assert.match(route, /getAdminApiUser/);
  const picker = readFileSync(new URL("../components/admin-breed-relation-group.tsx", import.meta.url), "utf8");
  assert.ok(picker.indexOf('className={styles.selectedList}') < picker.indexOf('className={styles.resultList}'));
  assert.match(picker, /selectedIds\.includes\(item\.id\)/);
  assert.match(picker, /checked onChange/);
});
