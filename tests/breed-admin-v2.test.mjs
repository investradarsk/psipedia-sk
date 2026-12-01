import test from "node:test";
import assert from "node:assert/strict";
import { mergeManagedBreedEdit } from "../lib/breed-sync-preservation.ts";
import {
  adminBreedCounts,
  breedCompletenessIssues,
  defaultAdminBreedFilters,
  filterAdminBreeds,
  ADMIN_BREED_PAGE_SIZE,
  paginateAdminBreeds,
  sortAdminBreedRows,
  normalizeAdminBreedSearch,
  validateBulkBreedStatus,
} from "../lib/admin-breeds.ts";

const complete = {
  id: 1,
  slug: "biely-svajciarsky-ovciak",
  name: "Biely švajčiarsky ovčiak",
  status: "published",
  fciGroup: 1,
  fciSection: "Ovčiarske psy",
  origin: "Švajčiarsko",
  group: "Ovčiarske a pastierske psy",
  officialFciName: "WHITE SWISS SHEPHERD DOG",
  completenessIssues: [],
};

const sparse = {
  id: 2,
  slug: "burgosky-stavac",
  name: "Burgoský stavač",
  status: "draft",
  fciGroup: 7,
  fciSection: "Kontinentálne stavače",
  origin: "Španielsko",
  group: "Stavače",
  officialFciName: "PERDIGUERO DE BURGOS",
  completenessIssues: ["Chýba prehľad", "Bez športov"],
};

test("admin breed search is diacritic-insensitive and combines filters", () => {
  assert.equal(normalizeAdminBreedSearch("Švajčiarsko"), "svajciarsko");
  const bySearch = filterAdminBreeds([complete, sparse], { ...defaultAdminBreedFilters, query: "svajciarsky" });
  assert.deepEqual(bySearch.map((breed) => breed.id), [1]);
  const byGroupStatus = filterAdminBreeds([complete, sparse], { ...defaultAdminBreedFilters, fciGroup: "7", status: "draft" });
  assert.deepEqual(byGroupStatus.map((breed) => breed.id), [2]);
  const bySectionOrigin = filterAdminBreeds([complete, sparse], { ...defaultAdminBreedFilters, fciSection: "Ovčiarske psy", origin: "Švajčiarsko" });
  assert.deepEqual(bySectionOrigin.map((breed) => breed.id), [1]);
});

test("completeness uses only deterministically available fields and never invents a score", () => {
  assert.deepEqual(breedCompletenessIssues({
    image: "",
    overview: "",
    needs: "",
    exercise: "",
    training: "",
    health: "",
    fciNumber: null,
    hasFciReference: false,
    sportsCount: 0,
    articleRelationCount: 0,
    directoryRelationCount: 0,
  }), [
    "Chýba obrázok",
    "Chýba prehľad",
    "Chýba praktický obsah",
    "Chýba FCI referencia",
    "Bez športov",
    "Bez prepojení",
  ]);
  assert.deepEqual(breedCompletenessIssues({
    image: "/media/breed.webp",
    overview: "Overený prehľad",
    needs: "Denné potreby",
    exercise: "",
    training: "",
    health: "",
    fciNumber: 347,
    hasFciReference: true,
    sportsCount: 1,
    articleRelationCount: 1,
    directoryRelationCount: 0,
  }), []);
});

test("counts and incomplete filter reflect issue presence rather than percentages", () => {
  assert.deepEqual(adminBreedCounts([complete, sparse]), { all: 2, published: 1, draft: 1, incomplete: 1 });
  assert.deepEqual(
    filterAdminBreeds([complete, sparse], { ...defaultAdminBreedFilters, completeness: "incomplete" }).map((breed) => breed.id),
    [2],
  );
  assert.deepEqual(
    filterAdminBreeds([complete, sparse], { ...defaultAdminBreedFilters, completeness: "complete" }).map((breed) => breed.id),
    [1],
  );
});

test("500 breed rows render in 50-item slices with exact page counts and no omissions", () => {
  const breeds = Array.from({length:500}, (_, i) => ({id:i+1}));
  assert.equal(ADMIN_BREED_PAGE_SIZE,50);
  const pages = Array.from({length:10}, (_, i) => paginateAdminBreeds(breeds,i+1));
  assert.deepEqual(pages.map(p=>p.items.length),Array(10).fill(50));
  assert.deepEqual(pages.flatMap(p=>p.items).map(b=>b.id),breeds.map(b=>b.id));
  assert.deepEqual([pages[0].from,pages[0].to,pages[9].from,pages[9].to],[1,50,451,500]);
  assert.equal(pages[5].page,6);
  assert.equal(pages[5].totalItems,500);
  assert.equal(pages[5].totalPages,10);
});

test("pagination clamps after filtering or deleting rows and handles zero, invalid, partial pages", () => {
  const breeds = Array.from({length:103}, (_,i)=>({id:i+1}));
  assert.deepEqual(paginateAdminBreeds(breeds,3).items.map(b=>b.id),[101,102,103]);
  assert.equal(paginateAdminBreeds(breeds,999).page,3);
  assert.equal(paginateAdminBreeds(breeds.slice(0,25),3).page,1);
  assert.equal(paginateAdminBreeds(breeds.slice(0,25),3).to,25);
  assert.equal(paginateAdminBreeds(breeds,0).page,1);
  assert.equal(paginateAdminBreeds(breeds,NaN).page,1);
  const empty = paginateAdminBreeds([],20);
  assert.deepEqual(empty.items,[]);
  assert.deepEqual([empty.page,empty.totalPages,empty.from,empty.to],[1,1,0,0]);
  assert.equal(paginateAdminBreeds(breeds,2,999).pageSize,100);
});

test("breed admin UI renders only a page and keeps bulk selection scoped to the current page", async () => {
  const {readFileSync} = await import("node:fs");
  const component=readFileSync(new URL("../components/admin-breed-dashboard.tsx",import.meta.url),"utf8");
  assert.match(component,/paginateAdminBreeds\(sortedVisible, requestedPage\)/);
  assert.match(component,/<AdminRecordTable/);
  assert.match(component,/rows=\{pageData\.items\}/);
  assert.match(component,/rowDataAttribute="data-admin-breed-row"/);
  assert.doesNotMatch(component,/\{visible\.map\(\(breed\) => <article/);
  assert.match(component,/const visibleIds = pageData\.items\.map/);
  assert.match(component,/selectedBreeds = breeds\.filter/);
  assert.match(component,/setRequestedPage\(1\)/);
  assert.match(component,/Strana \{pageData\.page\} z \{pageData\.totalPages\}/);
  assert.match(component,/loading="lazy" decoding="async"/);
  assert.match(component,/serverSorting=\{\{/);
  assert.match(component,/selection=\{\{/);
});

test("bulk publication accepts explicit fresh snapshots only", () => {
  const payload = validateBulkBreedStatus({
    status: "published",
    confirmedCount: 2,
    breeds: [
      { id: 2, status: "draft", updatedAt: "2026-09-18T20:00:00.000Z" },
      { id: 3, status: "draft", updatedAt: "2026-09-18T21:00:00.000Z" },
    ],
  });
  assert.equal(payload.status, "published");
  assert.deepEqual(payload.breeds.map((breed) => breed.id), [2, 3]);
  assert.throws(() => validateBulkBreedStatus({
    status: "published",
    confirmedCount: 1,
    breeds: [{ id: 2, status: "published", updatedAt: "2026-09-18T20:00:00.000Z" }],
  }), /požadovaný stav/);
  assert.throws(() => validateBulkBreedStatus({
    status: "draft",
    confirmedCount: 2,
    breeds: [
      { id: 2, status: "published", updatedAt: "2026-09-18T20:00:00.000Z" },
      { id: 2, status: "published", updatedAt: "2026-09-18T20:00:00.000Z" },
    ],
  }), /neplatný/);
});


test("partial admin edits preserve untouched FCI/SEO/media; explicit clears remain possible", () => {
  const existing = {
    slug: "labrador", name: "Labrador", status: "draft",
    fciStandard: { oci: "Hnedé", telo: "Pevné" },
    editorial: { overview: "Odborný text", healthTip: "Kontrola" },
    gallery: [{ imageUrl: "/media/breeds/one.webp" }],
    image: "/media/breeds/cover.webp",
    sports: [{ key: "agility", label: "Agility", rating: 4 }],
    seo: { title: "FCI plemeno", canonicalUrl: "https://psipedia.sk/plemena/labrador", ogImage: "/media/breeds/og.webp", noindex: true },
    relatedArticleIds: [5], relatedBreedIds: [6],
  };
  const edited = mergeManagedBreedEdit(existing, {
    character: "Zmenená povaha",
    fciStandard: { oci: "Jantárové" },
    editorial: { healthTip: "Nová kontrola" },
    seo: { description: "Nový meta popis" },
  });
  assert.deepEqual(edited.fciStandard, { oci: "Jantárové", telo: "Pevné" });
  assert.deepEqual(edited.editorial, { overview: "Odborný text", healthTip: "Nová kontrola" });
  assert.deepEqual(edited.seo, { ...existing.seo, description: "Nový meta popis" });
  for (const field of ["gallery", "image", "sports", "relatedArticleIds", "relatedBreedIds"]) {
    assert.deepEqual(edited[field], existing[field], `editor erased ${field}`);
  }
  const cleared = mergeManagedBreedEdit(existing, { gallery: [], seo: { ogImage: "" }, fciStandard: { oci: "" } });
  assert.deepEqual(cleared.gallery, []);
  assert.equal(cleared.seo.ogImage, "");
  assert.equal(cleared.fciStandard.oci, "");
  assert.equal(cleared.fciStandard.telo, "Pevné");
});

test("breed grid sorts the entire matching set before pagination, including Slovak accents", () => {
  const fixture = [
    { ...complete, id: 12, fciGroup: 2, name: "Žltý", updatedAt: "2026-11-01" },
    { ...complete, id: 13, fciGroup: 1, name: "Čierny", updatedAt: "2026-11-03" },
    { ...complete, id: 14, fciGroup: 1, name: "Áron", updatedAt: "2026-11-02" },
    { ...complete, id: 15, fciGroup: 1, name: "Biely", updatedAt: "2026-11-04" },
  ];
  const byGroup = sortAdminBreedRows(fixture, { id: "fci", desc: false });
  assert.deepEqual(byGroup.map(x => x.id), [14, 15, 13, 12]);
  const byName = sortAdminBreedRows(fixture, { id: "name", desc: false });
  assert.deepEqual(byName.map(x => x.name), ["Áron", "Biely", "Čierny", "Žltý"]);
  assert.deepEqual(sortAdminBreedRows(fixture, { id: "name", desc: true }).map(x => x.name),
    ["Žltý", "Čierny", "Biely", "Áron"]);
  const page = paginateAdminBreeds(sortAdminBreedRows(fixture, { id: "name", desc: true }), 2, 2);
  assert.deepEqual(page.items.map(x => x.id), [15, 14]);
  assert.equal(fixture[0].name, "Žltý", "sorting must not mutate the original list");
});
