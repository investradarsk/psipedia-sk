import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  DIRECTORY_FILTER_CONTRACT_VERSION, directoryFilterRegistry,
  mergeDirectoryFilterValues, serviceFilterCategories, serviceFiltersForCategory,
  unconfirmedDirectoryCategoryFilters,
} from "../lib/directory-filter-contract.ts";
import {
  buildDirectoryCategoryFilterPatch, getDirectoryCategoryFilterFields, getVisibleDirectoryCategoryFilterFields,
  readDirectoryCategoryFilterOriginals, scopeDirectoryCategoryFilterChanges,
} from "../lib/directory-category-filter-editor.ts";

const source = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const empty = {};

test("all ten categories and 21 registered facets use valid labeled options", () => {
  assert.equal(serviceFilterCategories.length, 10);
  assert.equal(directoryFilterRegistry.length, 21);
  for (const category of serviceFilterCategories) {
    const fields = getDirectoryCategoryFilterFields(category, empty);
    const definitions = serviceFiltersForCategory(category);
    assert.equal(fields.length, definitions.length);
    assert.ok(fields.length >= 2);
    for (const field of fields) {
      const definition = definitions.find((def) => def.id === field.id);
      assert.ok(definition, field.id);
      assert.equal(field.label, definition.label);
      assert.equal(field.initialValue, "");
      assert.equal(field.status, "missing");
      assert.deepEqual(field.options.map(({ value }) => value), definition.allowedValues);
      assert.ok(field.options.some(({ value, label }) => value === "unknown" && label === "Neznáme"));
      if (field.valueType === "tri_state") {
        assert.deepEqual(field.options.map(({ label }) => label), ["Áno", "Nie", "Neznáme"]);
      }
    }
  }
  const clinic = getDirectoryCategoryFilterFields("veterinari", empty).find((field) => field.id === "veterinari.facility_type");
  assert.deepEqual(clinic.options.map(({ label }) => label), ["Ambulancia", "Klinika", "Nemocnica", "Neznáme"]);
});

test("only Admin can edit the independent historical emergency value while public catalog ownership stays unchanged", () => {
  const emergency = "veterinari.emergency";
  const original = { [emergency]: "yes" };
  const admin = getVisibleDirectoryCategoryFilterFields("veterinari", original, {}, "admin");
  assert.deepEqual(admin.map(field => field.id), ["veterinari.facility_type", emergency]);
  assert.equal(admin.find(field => field.id === emergency).initialValue, "yes");
  assert.deepEqual(admin.find(field => field.id === emergency).options.map(option => option.value), ["yes", "no", "unknown"]);
  assert.deepEqual(getVisibleDirectoryCategoryFilterFields("veterinari", {}, {}, "partner").map(field => field.id), ["veterinari.facility_type"]);
  assert.deepEqual(getVisibleDirectoryCategoryFilterFields("veterinari", {}).map(field => field.id), ["veterinari.facility_type"]);
  for (const category of serviceFilterCategories.filter(cat => cat !== "veterinari")) {
    assert.deepEqual(getVisibleDirectoryCategoryFilterFields(category, {}, {}, "admin"),
      getVisibleDirectoryCategoryFilterFields(category, {}, {}, "partner"), category);
  }
  assert.equal(getVisibleDirectoryCategoryFilterFields("veterinari", {}, {}, "admin")
    .find(field => field.id === emergency).status, "missing");
  assert.deepEqual(buildDirectoryCategoryFilterPatch("veterinari", {}, {}).updates, {});
  assert.deepEqual(buildDirectoryCategoryFilterPatch("veterinari", {}, {[emergency]: "yes"}).updates, {[emergency]: "yes"});
  const ui = source("components/directory-category-filter-fields.tsx");
  assert.match(ui, /audience = "partner"/);
  assert.match(ui, /getVisibleDirectoryCategoryFilterFields\(category, originalValues, reviewStates, audience\)/);
  assert.match(ui, /data-emergency-filter-authority/);
  assert.match(ui, /Verejný filter Pohotovosť v adresári a na mape používa výlučne Pohotovosť v sekcii Služby V3/);
  assert.match(source("components/admin-service-profile-values.tsx"), /Táto explicitná voľba Pohotovosť v Služby V3 rozhoduje o verejnom filtri v adresári a na mape/);
  const adminEditor = source("components/admin-directory-editor.tsx");
  assert.match(adminEditor, /<DirectoryCategoryFilterFields[\s\S]*?audience="admin"/);
  const partnerEditor = source("components/partner-profile-edit-form.tsx");
  assert.doesNotMatch(partnerEditor, /audience="admin"/);
});

test("missing, explicit unknown, explicit no, original no and unchanged are distinct", () => {
  const cat = "veterinari", id = "veterinari.emergency";
  assert.deepEqual(buildDirectoryCategoryFilterPatch(cat, empty, {}).updates, {});
  assert.equal(getDirectoryCategoryFilterFields(cat, empty).find((field) => field.id === id).initialValue, "");
  assert.deepEqual(buildDirectoryCategoryFilterPatch(cat, empty, { [id]: "unknown" }).updates, { [id]: "unknown" });
  assert.deepEqual(buildDirectoryCategoryFilterPatch(cat, empty, { [id]: "no" }).updates, { [id]: "no" });
  assert.equal(getDirectoryCategoryFilterFields(cat, { [id]: "unknown" }).find((field) => field.id === id).initialValue, "unknown");
  assert.deepEqual(buildDirectoryCategoryFilterPatch(cat, { [id]: "unknown" }, { [id]: "unknown" }).updates, {});
  assert.deepEqual(buildDirectoryCategoryFilterPatch(cat, { [id]: "nie" }, { [id]: "no" }).updates, {});
  assert.deepEqual(buildDirectoryCategoryFilterPatch(cat, { [id]: "no" }, { [id]: "yes" }).updates, { [id]: "yes" });
});

test("invalid/conflicting baseline only resolves after explicit valid selection", () => {
  const cat = "veterinari", id = "veterinari.emergency";
  assert.equal(getDirectoryCategoryFilterFields(cat, { [id]: false }).find((field) => field.id === id).status, "invalid");
  const conflicts = { [id]: "conflict" };
  const field = getDirectoryCategoryFilterFields(cat, { [id]: "yes" }, conflicts).find((row) => row.id === id);
  assert.equal(field.status, "conflict");
  assert.equal(field.initialValue, "");
  assert.match(field.hint, /Konflikt/);
  assert.deepEqual(buildDirectoryCategoryFilterPatch(cat, { [id]: "yes" }, {}, conflicts).updates, {});
  assert.deepEqual(buildDirectoryCategoryFilterPatch(cat, { [id]: "yes" }, { [id]: "yes" }, conflicts).updates, { [id]: "yes" });
  assert.deepEqual(buildDirectoryCategoryFilterPatch(cat, { [id]: false }, { [id]: "unknown" }).updates, { [id]: "unknown" });
  assert.throws(() => buildDirectoryCategoryFilterPatch(cat, empty, { [id]: "invalid" }), /Nepovolená hodnota/);
});

test("changing category cannot serialize stale hidden fields", () => {
  const draft = { "veterinari.emergency": "no", "treneri.group_training": "yes" };
  const scoped = scopeDirectoryCategoryFilterChanges("treneri", draft);
  assert.deepEqual(scoped, { "treneri.group_training": "yes" });
  assert.deepEqual(buildDirectoryCategoryFilterPatch("treneri", empty, scoped).updates, scoped);
  assert.throws(() => buildDirectoryCategoryFilterPatch("treneri", empty, draft), /inej kategórie/);
  assert.throws(() => buildDirectoryCategoryFilterPatch("treneri", empty, { "fake.field": "no" }), /Neznámy filter/);
  assert.throws(() => buildDirectoryCategoryFilterPatch("bogus", empty, {}), /Neplatná kategória/);
});

test("safe patch preserves unrelated data and blocks malformed source data", () => {
  const category = "veterinari", id = "veterinari.emergency";
  const def = directoryFilterRegistry.find((item) => item.id === id);
  const raw = JSON.stringify({ "Organizácia": "Klub", "_audit": { reviewed: true }, [def.d1.key]: "no",
    "_psipedia_filter_v1_treneri_group_training": "yes" });
  const originals = readDirectoryCategoryFilterOriginals(category, raw);
  const patch = buildDirectoryCategoryFilterPatch(category, originals, { [id]: "yes" });
  assert.deepEqual(patch, { category, contractVersion: DIRECTORY_FILTER_CONTRACT_VERSION, updates: { [id]: "yes" } });
  const merged = JSON.parse(mergeDirectoryFilterValues(raw, patch.category, patch.updates));
  assert.equal(merged[def.d1.key], "yes");
  assert.equal(merged["Organizácia"], "Klub");
  assert.deepEqual(merged._audit, { reviewed: true });
  assert.equal(merged._psipedia_filter_v1_treneri_group_training, "yes");
  assert.throws(() => readDirectoryCategoryFilterOriginals(category, "not json"), /Neplatný zdrojový JSON/);
  assert.throws(() => readDirectoryCategoryFilterOriginals(category, "[]"), /musí byť objekt/);
});

test("shared UI is accessible, callback-only, responsive and mounted in both editors", () => {
  const ui = source("components/directory-category-filter-fields.tsx");
  const css = source("components/directory-category-filter-fields.module.css");
  assert.match(ui, /"use client"/);
  assert.match(ui, /htmlFor=\{id\}/);
  assert.match(ui, /aria-describedby=\{hintId\}/);
  assert.match(ui, /aria-invalid=/);
  assert.match(ui, /disabled=\{disabled\}/);
  assert.match(ui, /useId\(\)/);
  assert.match(ui, /onChange\(next, buildDirectoryCategoryFilterPatch/);
  assert.match(css, /min-width:\s*0/);
  assert.match(css, /min-height:\s*44px/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /max-width:\s*660px/);
  assert.doesNotMatch(ui, /\bfetch\s*\(|\bXMLHttpRequest\b|\/api\//);
  const admin = source("components/admin-directory-editor.tsx");
  const partner = source("components/partner-profile-edit-form.tsx");
  assert.match(admin, /<DirectoryCategoryFilterFields/);
  assert.match(partner, /<DirectoryCategoryFilterFields/);
  assert.match(admin, /scopeDirectoryCategoryFilterChanges/);
  assert.match(admin, /setFilterChanges\(\{\}\)/);
  assert.match(admin, /action: "set-category-filters"/);
  assert.match(partner, /Object\.assign\(patch, filterPatch\.updates\)/);
  assert.match(partner, /if \(!Object\.keys\(patch\)\.length && !mediaAssetId && !galleryMediaIds\.length\)/);
  assert.match(source("app/partner/profily/[resourceId]/upravit/page.tsx"), /directoryCategory=\{editor\.resource\.directoryCategory\}/);
  const api = source("app/api/admin/directory/[id]/route.ts");
  assert.match(api, /getAdminApiUser\(\)/);
  const store = source("lib/directory-store.ts").split("export async function saveDirectoryCategoryFilters")[1];
  assert.match(api, /saveDirectoryCategoryFilters\(/);
  assert.match(store, /planDirectory0170FilterSqlMirror/);
  assert.match(store, /SET updated_at=\?1,updated_by=\?2/);
  assert.doesNotMatch(api.slice(api.indexOf('if (body.action === "set-category-filters")'),api.indexOf('if (body.action === "set-reviewed")')),/SET source_data_json/);
  assert.match(store, /row\.category!==category/);
});

test("all 21 facets require an exact persisted D1 receipt, including explicit Neznáme", () => {
  for (const category of serviceFilterCategories) {
    const defs = serviceFiltersForCategory(category);
    const changes = Object.fromEntries(defs.map((def, i) => [
      def.id, def.allowedValues[i % def.allowedValues.length],
    ]));
    const raw = JSON.stringify({ unrelated: "unchanged", previous: 42 });
    const written = JSON.parse(mergeDirectoryFilterValues(raw, category, changes));
    assert.deepEqual(unconfirmedDirectoryCategoryFilters(category, written, changes), [], category);
    assert.deepEqual(unconfirmedDirectoryCategoryFilters(category, JSON.parse(raw), changes),
      Object.keys(changes), "Missing facet choices cannot be acknowledged: " + category);
    const id = defs[0].id;
    const altered = { ...written, [defs[0].d1.key]: "invalid" };
    assert.deepEqual(unconfirmedDirectoryCategoryFilters(category, altered, changes), [id]);
  }
  const salon = "salony-a-sluzby";
  const updates = {
    "salony-a-sluzby.nail_trimming": "yes",
    "salony-a-sluzby.hand_stripping": "unknown",
  };
  const written = JSON.parse(mergeDirectoryFilterValues("{}", salon, updates));
  assert.deepEqual(unconfirmedDirectoryCategoryFilters(salon, written, updates), []);
  const unknownKey = directoryFilterRegistry.find(x => x.id === "salony-a-sluzby.hand_stripping").d1.key;
  delete written[unknownKey];
  assert.deepEqual(unconfirmedDirectoryCategoryFilters(salon, written, updates),
    ["salony-a-sluzby.hand_stripping"], "Explicit unknown must differ from missing");
});

test("Admin facet editor never clears choices from a partial or unconfirmed PATCH", () => {
  const editor = source("components/admin-directory-editor.tsx");
  const api = source("app/api/admin/directory/[id]/route.ts");
  assert.match(editor, /onChange=\{\(next\) => \{ setFilterChanges\(\{ \.\.\.next \}\); setFormDirty\(true\); \}\}/);
  assert.match(editor, /const unconfirmed = unconfirmedDirectoryCategoryFilters\(/);
  assert.match(editor, /if \(unconfirmed\.length\) \{\s*throw new Error\(/);
  assert.match(editor, /setFilterSourceData\(savedProfile\.importData \?\? \{\}\)/);
  const store = source("lib/directory-store.ts").split("export async function saveDirectoryCategoryFilters")[1];
  assert.match(api, /saveDirectoryCategoryFilters\(/);
  assert.match(store, /const saved=await db\.prepare\(/);
  assert.match(store, /Object\.entries\(values\)\.some/);
  assert.match(store, /DirectoryCategoryFilterSaveError\("Kategóriové filtre sa v D1 nepotvrdili\.",409\)/);
  assert.match(api, /status:error\.status,headers:\{"cache-control":"no-store"\}/);
});

test("all five public contacts are plain text, form-dirty and format-agnostic", () => {
  const editor = source("components/admin-directory-editor.tsx");
  const api = source("app/api/admin/directory/[id]/route.ts");
  for (const id of [
    "directory-phone", "directory-public-email", "directory-website",
    "directory-facebook", "directory-instagram",
  ]) {
    assert.match(editor, new RegExp('id="' + id + '" type="text"'));
  }
  assert.match(editor, /onChange=\{\(event\) => \{ touchContact\("facebookUrl"\); setFacebookUrl\(event\.target\.value\); setFormDirty\(true\); \}\}/);
  assert.match(editor, /onChange=\{\(event\) => \{ touchContact\("instagramUrl"\); setInstagramUrl\(event\.target\.value\); setFormDirty\(true\); \}\}/);
  assert.match(editor, /contactOriginalValues/);
  assert.match(editor, /contactEditedFields/);
  assert.match(editor, /noValidate/);
  assert.match(editor, /Kontakty sú obyčajné textové polia/);
  assert.doesNotMatch(api, /Neplatný nepovinný odkaz bol vynechaný/);
});
