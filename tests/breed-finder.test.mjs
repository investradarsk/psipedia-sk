import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  breedFinderQuestions, breedFinderSizeBands, breedFinderTimeNotice,
  evaluateBreedFinder, isBreedFinderComplete, rankBreedFinder,
} from "../lib/breed-finder.ts";

const base = {
  slug: "model", name: "Model", image: "", fciGroup: 1, size: "Stredné",
  energy: 3, trainability: 5, children: 4, otherDogs: 4, apartment: 4, grooming: 2, preyDrive: 1,
};
const answers = {
  home: "apartment", time: "regular", activity: "moderate", experience: "first",
  children: "yes", dogs: "yes", smallAnimals: "yes", grooming: "low", size: "medium",
};

test("breed finder requires every recognised option and rejects incomplete or malformed values", () => {
  assert.equal(isBreedFinderComplete(answers), true);
  assert.equal(breedFinderQuestions.length, 9);
  assert.equal(isBreedFinderComplete({ ...answers, home: "not-an-option" }), false);
  assert.equal(isBreedFinderComplete({}), false);
  assert.deepEqual(rankBreedFinder([base], {}), []);
});

test("breed finder compares atlas data without treating unknowns or invalid numbers as adverse", () => {
  const match = evaluateBreedFinder(base, answers);
  assert.equal(match.matches, 8);
  assert.equal(match.cautions, 0);
  assert.equal(match.unknowns, 0);
  const sparse = evaluateBreedFinder({ ...base, energy: 0, children: null, apartment: 9, otherDogs: undefined }, answers);
  assert.equal(sparse.matches, 4);
  assert.equal(sparse.cautions, 0);
  assert.equal(sparse.unknowns, 4);
  assert.equal(sparse.criteria.find((item) => item.label === "Pohyb a denný režim").status, "unknown");
});

test("known conflicting factors rank below good matches without fake compatibility percentages", () => {
  const good = { ...base, slug: "good", name: "Alfa" };
  const partial = { ...base, slug: "partial", energy: 0, children: 0, grooming: undefined };
  const high = { ...base, slug: "high", energy: 5, apartment: 1, preyDrive: 5, grooming: 5 };
  const missing = { slug: "missing", name: "No data", size: "", image: "", fciGroup: 1 };
  const found = rankBreedFinder([missing, high, partial, good], answers);
  assert.deepEqual(found.map((result) => result.breed.slug), ["good", "partial", "high"]);
  assert.equal(found[2].cautions, 4);
  assert.match(found[2].criteria.find((item) => item.label === "Lovecký inštinkt").reason, /oddelenie/);
  assert.ok(found.every((row) => !Object.hasOwn(row, "percent")));
  assert.deepEqual(rankBreedFinder([missing], answers), []);
  assert.equal(rankBreedFinder([good, partial], answers, 1).length, 1);
});

test("size bands use explicit controlled values and legacy ranges only", () => {
  for (const [value, expected] of [
    ["Veľmi malé", ["small"]], ["Malé", ["small"]], ["Stredné", ["medium"]],
    ["Veľké", ["large"]], ["Obrie", ["large"]],
    ["malý až stredne veľký", ["small", "medium"]],
    ["stredne veľký až veľký", ["medium", "large"]],
    ["Rôzne veľkosti", []], ["", []], ["~30 kg", []],
  ]) assert.deepEqual(breedFinderSizeBands(value), expected);
});

test("limited time never implies a high-energy recommendation or a guarantee", () => {
  const requestedSport = { ...answers, time: "little", activity: "sport" };
  const calm = { ...base, slug: "calm", energy: 2 };
  const active = { ...base, slug: "active", energy: 5 };
  const results = rankBreedFinder([active, calm], requestedSport);
  assert.equal(results[0].breed.slug, "calm");
  assert.match(breedFinderTimeNotice(requestedSport), /dostatok času/);
  assert.match(breedFinderTimeNotice({ ...answers, activity: "sport" }), /viac času/);
  assert.equal(breedFinderTimeNotice(answers), null);
});

test("breed finder respects no-preference answers and retains the one known daily-regime signal", () => {
  const broad = {
    home: "house", time: "regular", activity: "moderate", experience: "experienced",
    children: "no", dogs: "no", smallAnimals: "no", grooming: "any", size: "any",
  };
  assert.equal(isBreedFinderComplete(broad), true);
  const result = rankBreedFinder([base], broad)[0];
  assert.equal(result.criteria.length, 1);
  assert.equal(result.criteria[0].label, "Pohyb a denný režim");
});

test("public route is discoverable, canonical and does not send questionnaire answers", async () => {
  const read = (file) => readFile(new URL("../" + file, import.meta.url), "utf8");
  const [route, atlas, puppy, sitemap, store, component] = await Promise.all([
    "app/vyber-plemena/page.tsx", "app/plemena/page.tsx", "lib/portal.ts", "app/sitemap.ts",
    "lib/breed-store.ts", "components/breed-finder.tsx",
  ].map(read));
  assert.match(route, /listPublishedBreedFinderItems/);
  assert.match(route, /path: "\/vyber-plemena"/);
  assert.match(atlas, /href="\/vyber-plemena"/);
  assert.match(puppy, /href: "\/vyber-plemena"/);
  assert.match(sitemap, /sitemapEntry\("\/vyber-plemena"/);
  const readProjection = store.split("export async function listPublishedBreedFinderItems")[1].split("export async function getBreedOfTheDay")[0];
  assert.match(readProjection, /id IN \(\$\{canonicalBreedIdsForRuntime\}\)/);
  assert.match(readProjection, /publicDirectoryRelationTargetSql\("d"\)/);
  assert.match(readProjection, /breed_directory_relations/);
  assert.ok(!/\b(?:UPDATE|DELETE|INSERT)\b/.test(readProjection));
  assert.doesNotMatch(component, /\b(?:fetch|localStorage|sessionStorage|sendBeacon)\b\s*[.(]/);
  assert.match(component, /porovnat-plemena\?/);
  assert.match(component, /breedProfileHref\(breed.slug, breed.fciGroup\)/);
});
