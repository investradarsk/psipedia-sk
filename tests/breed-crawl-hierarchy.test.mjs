import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { combinedFciMeasurement, publicBreedMeasurement } from "../lib/breed-fci.ts";
import { compactBreedDimension } from "../lib/breed-comparison-values.ts";
import { parseBreedControlledValues } from "../lib/breed-workcopy-controlled.mjs";
import test from "node:test";
import { resolvePublicBreedFacts } from "../lib/breed-public-facts.mjs";

const page = readFileSync("app/plemena/page.tsx", "utf8");
const browser = readFileSync("components/breed-browser.tsx", "utf8");
const crawlIndex = readFileSync("components/breed-crawl-index.tsx", "utf8");

test("canonical breed cards remain reachable through SSR group URLs and the JSON-LD collection", () => {
  assert.doesNotMatch(page, /<BreedCrawlIndex/);
  assert.match(page, /items: breeds\.map\(\(breed\) => \(\{ name: breed\.name, path:/);
  assert.match(page, /buildCollectionPageJsonLd/);
  assert.match(browser, /fciGroup: String\(group\.number\)/);
  assert.match(browser, /<Link\s+href=\{breedAtlasHref\(/);
  assert.match(browser, /selectedGroup === String\(number\)/);
  assert.match(crawlIndex, /for \(const breed of breeds\)/);
});

test("breed crawl hierarchy does not create indexable pagination or filter variants", () => {
  assert.match(page, /buildListingPageMetadata\(\{/);
  assert.match(page, /path: "\/plemena"/);
  assert.doesNotMatch(page, /indexPagination:\s*true/);
  assert.match(page, /const policy = resolveListingIndexPolicy\("\/plemena", rawSearchParams\)/);
});

test("each FCI group previews three real cards and can be expanded independently", () => {
  assert.match(browser, /INITIAL_PER_GROUP = 3/);
  assert.match(browser, /expandedGroups/);
  assert.match(browser, /setExpandedGroups\(\(current\) =>/);
  assert.match(browser, /toggleGroup\(group\.number\)/);
  assert.match(browser, /groupBreeds\s*\.slice\(\s*0,\s*isGroupExpanded/);
  assert.match(browser, /Všetky plemená skupiny/);
  assert.doesNotMatch(browser, /setShown/);
});


test("atlas projection avoids full FCI and SEO blobs while retaining canonical index and search fields", () => {
  const store = readFileSync("lib/breed-store.ts", "utf8");
  const start = store.indexOf("export async function listPublishedCanonicalBreedAtlasCards");
  const end = store.indexOf("export type BreedSitemapIndexItem", start);
  assert.ok(start >= 0 && end > start);
  const part = store.slice(start, end);
  assert.match(part, /canonicalBreedIdsForRuntime/);
  assert.match(part, /ORDER BY fci_group,name/);
  // Public HTML must not wait for R2 HEAD/list subrequests per card.
  assert.match(part, /image:\s*ownedBreedImage\(row\.image_url\)/);
  assert.doesNotMatch(part, /withAvailableBreedImages|availableBreedImage|BUCKET\.(?:head|list)/);
  assert.doesNotMatch(part, /SELECT \*|SELECT.*fci_standard_json|SELECT.*seo_json/);
  assert.match(part, /SELECT f\.fci_vyska_pes_cm FROM breed_fci_standard/);
  assert.match(part, /SELECT f\.fci_hmotnost_suka_kg FROM breed_fci_standard/);
  assert.match(page, /listPublishedCanonicalBreedAtlasCards\(\)/);
  assert.match(browser, /BreedAtlasCard\[\]/);
  assert.match(crawlIndex, /BreedAtlasCard\[\]/);
  assert.match(store, /export type BreedAtlasCard\s*=\s*Pick<\s*ManagedBreedIndexItem\s*,/);
});

test("atlas SQL scalar FCI projections preserve measurement fallbacks without historic JSON", () => {
  const store = readFileSync("lib/breed-store.ts", "utf8");
  const start = store.indexOf("export async function listPublishedCanonicalBreedAtlasCards");
  const part = store.slice(start, store.indexOf("export type BreedSitemapIndexItem", start));
  // The read may be wrapped in a bounded transient-D1 retry; assert the SQL
  // independently of that execution wrapper so this remains a data contract.
  assert.match(part, /retryTransientPublicRead\(\(\) => database\s*\.prepare\(/);
  const raw = part.match(/\.prepare\(\s*`([\s\S]*?)`\s*,?\s*\)\s*\.all<BreedAtlasCardRow>\(\)/)?.[1];
  assert.ok(raw, "dedicated SQL projection exists");
  assert.equal((raw.match(/FROM breed_fci_standard/g) ?? []).length, 4, "four FCI scalar projections");
  assert.doesNotMatch(raw, /fci_standard_json|seo_json/);
  const sql = raw.replace("${canonicalBreedIdsForRuntime}", "SELECT id FROM managed_breeds WHERE status = 'published'");
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("CREATE TABLE managed_breeds (" +
      "id INTEGER, slug TEXT, name TEXT, image_url TEXT, fci_group INTEGER, fci_section TEXT," +
      "fci_section_number TEXT, origin TEXT, group_name TEXT, official_fci_name TEXT," +
      "accent TEXT, height TEXT, weight TEXT, intro TEXT, energy INTEGER, trainability INTEGER," +
      "family INTEGER, search_text TEXT, editorial_complete INTEGER, status TEXT)");
    db.exec("CREATE TABLE breed_fci_standard (" +
      "breed_id INTEGER PRIMARY KEY, fci_vyska_pes_cm TEXT, fci_vyska_suka_cm TEXT," +
      "fci_hmotnost_pes_kg TEXT, fci_hmotnost_suka_kg TEXT)");
    db.prepare("INSERT INTO breed_fci_standard VALUES (?,?,?,?,?)").run(1, "48–51", "45–48", "20–23", "17–20");
    db.exec("CREATE TABLE breed_public_facts(breed_id INTEGER PRIMARY KEY,origin_countries_json TEXT)");
    db.exec("CREATE TABLE breed_notion_controlled_values(breed_id INTEGER PRIMARY KEY,values_json TEXT)");
    db.prepare("INSERT INTO breed_notion_controlled_values VALUES (?,?)").run(1, JSON.stringify({heightMinCm: 45, heightMaxCm: 55, weightMinKg: 20, weightMaxKg: 25}));
    db.prepare("INSERT INTO breed_public_facts VALUES (?,?)").run(1,JSON.stringify(["Belgicko"]));
    const insert = db.prepare("INSERT INTO managed_breeds VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
    const basics = (id, height, weight, status="published") => [
      id, "breed-"+id, "Breed "+id, "", 8, "Retrievers", "1",
      "Slovensko", "Retrievery", "OFFICIAL", "forest", height, weight, "Opis",
      3, 4, 5, "search", 1, status,
    ];
    insert.run(...basics(1, "", ""));
    insert.run(...basics(2, "52–62 cm", "25–30 kg"));
    insert.run(...basics(3, "", "", "draft"));
    {
      assert.doesNotMatch(sql, /\$\{/, "all runtime interpolations are resolved");
      const rows = db.prepare(sql).all();
      assert.equal(rows.length, 2, "SQL-primary mode");
      const item = rows.find(row => row.slug === "breed-1");
      assert.equal(resolvePublicBreedFacts({origin:item.origin},{originCountries:JSON.parse(item.origin_countries_json)}).origin,"Belgicko");
      assert.equal(item.origin,"Slovensko","historical origin not mutated");
      const facts = resolvePublicBreedFacts({height: "Podľa FCI: 56–62 cm", weight: "28–35 kg"}, parseBreedControlledValues(item.controlled_values_json));
      assert.equal(compactBreedDimension(facts.height, "height"), "45–55 cm");
      assert.equal(compactBreedDimension(facts.weight, "weight"), "20–25 kg");
      assert.equal(publicBreedMeasurement(item.height, "height",
        combinedFciMeasurement([item.standard_dog_height ?? undefined, item.standard_bitch_height ?? undefined], "cm")), "45–51 cm");
      assert.equal(publicBreedMeasurement(item.weight, "weight",
        combinedFciMeasurement([item.standard_dog_weight ?? undefined, item.standard_bitch_weight ?? undefined], "kg")), "17–23 kg");
      const corrupt = rows.find(row => row.slug === "breed-2");
      assert.equal(corrupt.standard_dog_height, null);
      assert.equal(publicBreedMeasurement(corrupt.height, "height",
        combinedFciMeasurement([corrupt.standard_dog_height ?? undefined, corrupt.standard_bitch_height ?? undefined], "cm")), "52–62 cm");
      assert.equal(publicBreedMeasurement(corrupt.weight, "weight",
        combinedFciMeasurement([corrupt.standard_dog_weight ?? undefined, corrupt.standard_bitch_weight ?? undefined], "kg")), "25–30 kg");
    }
  } finally { db.close(); }
});

test("public dimensions remove FCI prose but keep qualifiers and valid separate ranges", () => {
  assert.equal(compactBreedDimension("Podľa FCI: 45-55cm v kohútiku (tolerancia ±1 cm).", "height"), "45–55 cm");
  assert.equal(compactBreedDimension("Podľa FCI: psy 56–62 cm, sučky 52–56 cm.", "height"), "psy 56–62 cm / sučky 52–56 cm");
  assert.equal(compactBreedDimension("Približne 2.5–4kg.", "weight"), "približne 2,5–4 kg");
  assert.equal(compactBreedDimension("Hmotnosť do 30 kg", "weight"), "do 30 kg");
  assert.equal(compactBreedDimension("FCI hmotnosť neurčuje.", "weight"), "");
  assert.equal(compactBreedDimension("Tolerancia (±1 cm).", "height"), "");
  assert.equal(compactBreedDimension("Záznam od 2026.", "height"), "");
});
