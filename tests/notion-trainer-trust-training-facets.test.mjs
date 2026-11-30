import test from "node:test";
import assert from "node:assert/strict";
import {
  TRAINER_TRUST_NOTION_PROPERTIES, changedTrainerTrustNotionFields,
  changedTrainerTrustAdminFields, preserveUneditedTrainerTrust,
} from "../lib/notion-trainer-trust-fields.ts";
import {
  getDirectoryFilterDefinition, normalizeDirectoryFilterValue,
  mergeDirectoryFilterValues, readDirectoryFilterValue, serviceFilterCategories,
} from "../lib/directory-filter-contract.ts";


test("trainer trust fields recognize Notion opaque IDs, including explicit false", () => {
  const props = {
    Overené: { id: "verified-id", type: "checkbox", checkbox: false },
    Odporúčané: { id: "featured-id", type: "checkbox", checkbox: true },
    Popis: { id: "description-id" },
  };
  assert.deepEqual(TRAINER_TRUST_NOTION_PROPERTIES, { verified: "Overené", featured: "Odporúčané" });
  assert.deepEqual(changedTrainerTrustNotionFields(props, ["verified-id"]), ["verified"]);
  assert.deepEqual(changedTrainerTrustNotionFields(props, ["featured-id"]), ["featured"]);
  assert.deepEqual(changedTrainerTrustNotionFields(props, ["Overené", "featured-id"]), ["verified", "featured"]);
  assert.deepEqual(changedTrainerTrustNotionFields(props, ["description-id"]), []);
});

test("stale trainer Admin form cannot reset a newer Notion checkbox", () => {
  const oldForm = { verified: false, featured: false };
  const live = { verified: true, featured: true };
  assert.deepEqual(changedTrainerTrustAdminFields(oldForm, { verified: true, featured: false }), ["verified"]);
  assert.deepEqual(changedTrainerTrustAdminFields(oldForm, oldForm), []);
  assert.deepEqual(preserveUneditedTrainerTrust(live, oldForm, []), live);
  assert.deepEqual(preserveUneditedTrainerTrust(live, { verified: false, featured: false }, ["verified"]),
    { verified: false, featured: true });
  assert.deepEqual(preserveUneditedTrainerTrust(live, { verified: false, featured: false }, ["featured"]),
    { verified: true, featured: false });
  assert.throws(() => preserveUneditedTrainerTrust(live, { featured: "no" }, ["featured"]),
    /TRAINER_TRUST_VALUE_INVALID/);
});

test("training facets are provisioned, tri-state, and isolated from Services V3", () => {
  const original = JSON.stringify({ unrelated: "keep", _psipedia_trainer_services_text: "Canicross" });
  let current = original;
  for (const [id, label] of [
    ["treneri.individual_training", "Individuálny výcvik"],
    ["treneri.group_training", "Skupinový výcvik"],
  ]) {
    const def = getDirectoryFilterDefinition(id);
    assert.ok(def);
    assert.equal(def.category, "treneri");
    assert.deepEqual(def.notion, { property: label, type: "select", status: "provisioned" });
    assert.deepEqual(normalizeDirectoryFilterValue(def, ""), { status: "missing", value: "unknown" });
    assert.deepEqual(normalizeDirectoryFilterValue(def, "Áno"), { status: "known", value: "yes" });
    assert.deepEqual(normalizeDirectoryFilterValue(def, "Nie"), { status: "known", value: "no" });
    assert.deepEqual(normalizeDirectoryFilterValue(def, "Neznáme"), { status: "known", value: "unknown" });
    current = mergeDirectoryFilterValues(current, "treneri", { [id]: "yes" });
    assert.deepEqual(readDirectoryFilterValue(current, id), { status: "known", value: "yes" });
  }
  assert.equal(JSON.parse(current).unrelated, "keep");
  assert.equal(JSON.parse(current)._psipedia_trainer_services_text, "Canicross");
  assert.throws(() => mergeDirectoryFilterValues(original, "treneri", { "chovatelske-stanice.visits_by_appointment": "yes" }),
    /Out-of-category/);
});


