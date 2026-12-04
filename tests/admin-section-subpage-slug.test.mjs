import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";

const editor = readFileSync(new URL("../components/admin-section-editor.tsx", import.meta.url), "utf8");
const store = readFileSync(new URL("../lib/section-store.ts", import.meta.url), "utf8");

function sourceFunction(source, signature) {
  const start = source.indexOf(signature);
  assert.notEqual(start, -1, signature);
  const end = source.indexOf("\n}\n", start);
  assert.notEqual(end, -1, signature);
  return stripTypeScriptTypes(source.slice(start, end + 3));
}

function nextDefaultSubpageSlug() {
  const source = sourceFunction(editor, "function nextDefaultSubpageSlug(");
  return new Function(source + "\nreturn nextDefaultSubpageSlug;")();
}

function createStoreFixture() {
  const clean = sourceFunction(store, "function cleanSubpages(");
  const save = sourceFunction(store, "export async function saveManagedPortalSections(").replace(/^export /, "");
  const calls = [];
  const db = {
    prepare() { calls.push("prepare"); return { bind: (...args) => args }; },
    async batch(statements) { calls.push("batch"); return statements; },
  };
  const exposed = new Function(
    "database", "portalSections", "cleanHeroConfig", "adminFieldLabels", "ensure", "listManagedPortalSections",
    clean + "\n" + save + "\nreturn saveManagedPortalSections;",
  )(
    () => db,
    [{ slug: "steniatka" }, { slug: "aktivity" }],
    () => ({}),
    new Set(),
    async () => { calls.push("ensure"); },
    async () => { calls.push("read"); return []; },
  );
  return { calls, save: exposed };
}

test("a draft with duplicated normalized subpage slug is rejected before any section write", async () => {
  const { calls, save } = createStoreFixture();
  const section = { slug: "steniatka", label: "Šteniatka", subpages: [
    { slug: "nova-podsekcia", label: "Prvá" },
    { slug: " /nova-podsekcia/ ", label: "Druhá" },
  ] };
  await assert.rejects(save([section], "test@example.invalid"), /Adresa podsekcie „nova-podsekcia“ sa opakuje/);
  assert.deepEqual(calls, []);
  assert.match(editor, /role=\{error \? "alert" : "status"\}/);
});

test("distinct defaults are selected per section without renaming any existing slug", async () => {
  const suggest = nextDefaultSubpageSlug();
  const existing = [{ slug: " /nova-podsekcia/ " }, { slug: "nova-podsekcia-2" }, { slug: "nova-podsekcia-4" }];
  assert.equal(suggest([]), "nova-podsekcia");
  assert.equal(suggest(existing), "nova-podsekcia-3");
  assert.deepEqual(existing.map(({ slug }) => slug), [" /nova-podsekcia/ ", "nova-podsekcia-2", "nova-podsekcia-4"]);
  assert.match(editor, /slug: nextDefaultSubpageSlug\(section\.subpages\)/);

  const { calls, save } = createStoreFixture();
  const first = suggest([]);
  const second = suggest([{ slug: first }]);
  await save([
    { slug: "steniatka", label: "Šteniatka", subpages: [{ slug: first, label: "Prvá" }, { slug: second, label: "Druhá" }] },
    { slug: "aktivity", label: "Aktivity", subpages: [{ slug: first, label: "Ďalšia" }] },
  ], "test@example.invalid");
  assert.deepEqual(calls, ["ensure", "prepare", "prepare", "batch", "read"]);
});
