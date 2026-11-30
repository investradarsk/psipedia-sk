import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  BREEDER_EDITORIAL_PATHS, DIRECTORY_CONTACT_EDITORIAL_PATHS,
  breederNotionChangedFields, breederAdminChangedFields,
  breederApplyNotionChanges, breederPreserveUneditedFields,
} from "../lib/notion-breeder-field-events.ts";
import { isDirectoryEventPilotCategory, isDirectoryFieldEventCategory } from "../lib/notion-directory-field-event-scope.ts";
import { planDirectoryExtraSqlTextMirror } from "../lib/directory-extra-sql-mirror.ts";
import { planDirectoryStep3PresentationSqlMirror } from "../lib/directory-sql-step3-live-mirror.ts";

test("signed Notion property IDs select only the breeder field actually edited", () => {
  const properties = {
    Facebook: { id: "FacebookOpaque", url: "https://www.facebook.com/izasterova" },
    Popis: { id: "descriptionOpaque", rich_text: [] },
    Služby: { id: "servicesOpaque", rich_text: [] },
    "SEO title": { id: "seoOpaque", rich_text: [] },
    "Sync stav": { id: "syncOpaque", select: { name: "Chyba" } },
  };
  assert.deepEqual(breederNotionChangedFields(properties, ["FacebookOpaque"]), ["facebookUrl"]);
  assert.deepEqual(breederNotionChangedFields(properties, ["Facebook"]), ["facebookUrl"]);
  assert.deepEqual(breederNotionChangedFields(properties, ["servicesOpaque"]), ["services"]);
  assert.deepEqual(breederNotionChangedFields(properties, ["syncOpaque"]), []);
  assert.deepEqual(breederNotionChangedFields(properties, []), []);
  assert.ok(!BREEDER_EDITORIAL_PATHS.includes("status"));
  assert.ok(!BREEDER_EDITORIAL_PATHS.includes("slug"));
  assert.ok(BREEDER_EDITORIAL_PATHS.includes("services"));
  assert.ok(!BREEDER_EDITORIAL_PATHS.includes("internalEmail"));
});

test("a Facebook edit does not overwrite legacy text, SEO or canonical identity", () => {
  const before = {
    name: "Duckmoors", slug: "duckmoors", status: "published",
    description: "Admin editorial description",
    facebookUrl: "",
    seo: { title: "Canonical SEO", description: "Admin SEO" },
  };
  const notion = {
    ...before, description: "Old conflicting Notion description",
    facebookUrl: "https://www.facebook.com/izasterova",
    seo: { title: "Different old Notion SEO", description: "Other SEO" },
  };
  const result = breederApplyNotionChanges(before, notion, ["facebookUrl"]);
  assert.equal(result.facebookUrl, notion.facebookUrl);
  assert.equal(result.description, before.description);
  assert.deepEqual(result.seo, before.seo);
  assert.equal(result.slug, before.slug);
  assert.equal(result.status, before.status);
  assert.equal(before.facebookUrl, "");
});

test("explicit blank Notion fields clear only selected values, never missing ones", () => {
  const previous = { facebookUrl: "https://example.com/real", seo: { title: "Valid" } };
  const incoming = { facebookUrl: "", seo: { title: "" } };
  assert.deepEqual(breederApplyNotionChanges(previous, incoming, ["facebookUrl", "seo.title"]),
    { facebookUrl: "", seo: { title: "" } });
  assert.deepEqual(breederApplyNotionChanges(previous, {}, ["facebookUrl"]), previous);
});

test("only explicitly saved Admin field deltas are exported", () => {
  const before = { facebookUrl: "", description: "Original", seo: { title: "Before" } };
  const after = { facebookUrl: "https://facebook.com/izasterova", description: "Original", seo: { title: "Before" } };
  assert.deepEqual(breederAdminChangedFields(before, after), ["facebookUrl"]);
  assert.deepEqual(breederAdminChangedFields(after, after), []);
  assert.deepEqual(breederAdminChangedFields({ services: ["Pracovný chov"] }, { services: ["Pracovný chovx"] }), ["services"]);
});


test("stale Admin form cannot undo a newer inbound Facebook edit", () => {
  const oldForm = {
    name: "Duckmoors", excerpt: "Old short text", description: "User changed description",
    facebookUrl: "", instagramUrl: "", seo: { title: "Old SEO" },
  };
  const latestD1 = {
    name: "Duckmoors", excerpt: "Old short text", description: "Earlier text",
    facebookUrl: "https://www.facebook.com/izasterova",
    instagramUrl: "", seo: { title: "Fresh Notion SEO" },
  };
  const result = breederPreserveUneditedFields(oldForm, latestD1, ["description"]);
  assert.equal(result.description, "User changed description");
  assert.equal(result.facebookUrl, latestD1.facebookUrl);
  assert.deepEqual(result.seo, latestD1.seo);
  assert.equal(result.name, "Duckmoors");
});


