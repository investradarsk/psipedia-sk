import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DIRECTORY_FIELD_EVENT_CATEGORIES, directoryPropertyEventMissingChangedIds, isDirectoryFieldEventCategory, isDirectoryEventPilotCategory } from "../lib/notion-directory-field-event-scope.ts";
import { breederNotionChangedFields, breederApplyNotionChanges, breederAdminChangedFields } from "../lib/notion-breeder-field-events.ts";
import { directoryFilterRegistry, serviceFiltersForCategory } from "../lib/directory-filter-contract.ts";

const repoFile = path => readFile(new URL("../" + path, import.meta.url), "utf8");

const directoryCategories = [
  "chovatelske-stanice",
  "treneri",
  "chovatelske-kluby",
  "kynologicke-kluby",
  "veterinari",
  "fyzioterapia",
  "dalsie-sluzby",
  "salony-a-sluzby",
  "hotely-a-opatrovanie",
  "vencenie",
];


test("Popis, contacts and SEO use the same per-field Notion property ID mapping for every category", () => {
  const props = {
    Popis: { id: "prop-description" },
    "Telefón": { id: "prop-phone" },
    "SEO title": { id: "prop-seo" },
    "Sync chyba": { id: "prop-synchronization-metadata" },
  };
  assert.deepEqual(breederNotionChangedFields(props, ["prop-description"]), ["description"]);
  assert.deepEqual(breederNotionChangedFields(props, ["prop-phone", "prop-seo"]),
    ["publicPhone", "seo.title"]);
  assert.deepEqual(breederNotionChangedFields(props, ["prop-synchronization-metadata"]), []);
});

test("a signed explicit empty description only clears that field (Tarabora regression)", () => {
  const before = {
    name: "Psia škola Tarabora", category: "treneri", status: "draft",
    description: "Original popis", excerpt: "Keep excerpt",
    services: ["Keep independent service"],
    seo: { title: "Keep SEO" },
  };
  const incoming = {
    ...before, description: "", excerpt: "Unrelated remote change",
    services: [], seo: { title: "Unrelated remote SEO" },
  };
  const next = breederApplyNotionChanges(before, incoming, ["description"]);
  assert.equal(next.description, "");
  assert.equal(next.excerpt, before.excerpt);
  assert.deepEqual(next.services, before.services);
  assert.deepEqual(next.seo, before.seo);
  assert.deepEqual(breederAdminChangedFields(before, next), ["description"]);
});


