import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  STAGED_BREED_MERGE_HEADINGS,
  stripStagedBreedMerge,
} from "../lib/breed-compact-public.ts";
import { BREED_COMPACT_HEADINGS } from "../lib/breed-notion-compact-consolidation.mjs";

test("public transitional headings match every supported field migration", () => {
  assert.deepEqual(
    [...STAGED_BREED_MERGE_HEADINGS].sort(),
    Object.values(BREED_COMPACT_HEADINGS).sort(),
  );
});

test("staged merged fields never repeat older visible FCI or practical content", () => {
  const samples = [
    ["FCI lebka", "Pôvodný opis lebky.",
      " — Oči podľa FCI: tmavé oči. — Uši podľa FCI: vzpriamené uši."],
    ["FCI telo", "Pôvodný opis tela.",
      " — Chvost podľa FCI: nízko nesený. — Krk podľa FCI: pevný."],
    ["Prehľad", "Pôvodný prehľad plemena.",
      " — Každodenné potreby: dlhé vychádzky."],
    ["Zdravie", "Pôvodný zdravotný text.",
      " — Praktický tip k zdraviu: vyšetrenie kĺbov."],
    ["História", "Pôvodná história.",
      " — Historický súhrn podľa FCI: plemeno pochádza z Európy."],
  ];
  for (const [field,base,staging] of samples) {
    assert.equal(stripStagedBreedMerge(base+staging),base,field);
  }
  assert.equal(stripStagedBreedMerge("Veta — to je iba pomlčka."),"Veta — to je iba pomlčka.");
  assert.equal(stripStagedBreedMerge(undefined),"");
  assert.equal(stripStagedBreedMerge(""),"");
});

test("public breed and FCI pages show only the consolidated Notion 60 fields", async () => {
  const breed=await readFile(new URL("../app/plemena/[slug]/page.tsx",import.meta.url),"utf8");
  const fci=await readFile(new URL("../app/plemena/[slug]/fci-standard/page.tsx",import.meta.url),"utf8");
  for(const snippet of [
    "textParagraphs(editorial.overview)",
    "textParagraphs(breed.exercise)",
    "textParagraphs(breed.training)",
    "textParagraphs(breed.health)",
    "textParagraphs(breed.history)",
    "textParagraphs(editorial.coatCare)",
    "textParagraphs(breed.character)",
  ]) assert.ok(breed.includes(snippet),snippet);
  for(const snippet of [
    'textItem("FCI lebka", fci.hlava_lebecna_cast)',
    'textItem("Telo", fci.telo)',
    'textItem("Srsť", fci.srst)',
  ]) assert.ok(fci.includes(snippet),snippet);
  for(const legacy of [
    "editorial.exerciseTip", "editorial.trainingTip",
    "editorial.healthTip", "editorial.coatTip",
    "workingTrial", "publicFciDate",
  ]) assert(!breed.includes(legacy),legacy);
  assert(breed.includes("textParagraphs(breed.needs)"),"Everyday needs now have their own visible paragraph");
  assert(fci.includes("fci.oci"));
  assert(fci.includes("fci.hlava_tvarova_cast"));
  assert(!fci.includes("fci.fci_nomenklatura_url"));
});

test("public rating views use one scale and never expose unknown values", async () => {
  const { BREED_SUMMARY_RATINGS, BREED_DETAIL_RATINGS, isPublicBreedRating, publicBreedRatings } =
    await import("../lib/breed-public-ratings.ts");
  for (const invalid of [0, -1, 6, 2.5, NaN, Infinity, null, undefined, "3"]) {
    assert.equal(isPublicBreedRating(invalid), false);
  }
  for (const valid of [1, 2, 3, 4, 5]) assert.equal(isPublicBreedRating(valid), true);
  const aidi = { energy: 0, trainability: 0, family: 3, children: 0 };
  assert.deepEqual(publicBreedRatings(aidi, BREED_SUMMARY_RATINGS), []);
  assert.deepEqual(publicBreedRatings(aidi), []);
  assert.deepEqual(publicBreedRatings({}), []);
  assert.deepEqual(publicBreedRatings({ energy: 5, trainability: 2, family: 4, children: 3 }),
    [["Energia", 5], ["Trénovateľnosť", 2], ["Vzťah k deťom", 3]]);
  assert.deepEqual(publicBreedRatings({ family: 4, children: 3 }, BREED_SUMMARY_RATINGS), [["Vzťah k deťom", 3]]);
  assert.deepEqual(publicBreedRatings({ family: 3, children: 3 }), [["Vzťah k deťom", 3]]);
  assert.deepEqual(publicBreedRatings({ family: 3 }), []);
  assert.equal(BREED_DETAIL_RATINGS.length, 8);
  assert.equal(new Set(BREED_DETAIL_RATINGS.map(([key]) => key)).size, 8);
  for (const path of ["../components/breed-card.tsx", "../components/breed-comparison.tsx", "../app/plemena/[slug]/page.tsx"]) {
    const source = await readFile(new URL(path, import.meta.url), "utf8");
    assert.ok(source.includes("@/lib/breed-public-ratings"), path);
  }
});

test("comparison projects and renders the canonical children rating", async () => {
  const store = await readFile(new URL("../lib/breed-store.ts", import.meta.url), "utf8");
  const comparison = store
    .split("export async function listPublishedBreedsForComparison()")[1]
    ?.split("export async function getBreedOfTheDay")[0];
  assert.ok(comparison);
  assert.match(comparison, /energy,trainability,children,intro/);
  assert.match(comparison, /children: row\.children/);
  assert.doesNotMatch(comparison, /\bfamily\b/);
  const component = await readFile(new URL("../components/breed-comparison.tsx", import.meta.url), "utf8");
  assert.match(component, /BREED_SUMMARY_RATINGS\.filter/);
});


test("breed comparison does not offer a breed already chosen on the opposite side", async () => {
  const source = await readFile(new URL("../components/breed-comparison.tsx", import.meta.url), "utf8");
  assert.match(source, /breeds\.filter\(\(breed\) => breed\.slug !== secondSlug\)\.map/);
  assert.match(source, /breeds\.filter\(\(breed\) => breed\.slug !== firstSlug\)\.map/);
  assert.equal((source.match(/aria-describedby="compare-distinct-hint"/g) ?? []).length, 2);
  assert.match(source, /Vyber dve rozdielne plemená/);
  assert.match(source, /selectBreeds\(secondSlug, firstSlug\)/);
});
