import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { readShopCatalogSettings, saveShopCatalogSettings } from "../lib/shop-catalog-store.ts";
import {
  initialShopCatalog,
  applyShopCatalogMutation,
  applyShopCatalog,
  sortedShopCategories,
  shopProductEdit,
  editableVariants,
} from "../lib/shop-catalog-settings.ts";

const p = {
  id: "abc",
  supplier: "Printify",
  title: "Gildan Sweatshirt",
  category: "Oblečenie",
  description: "Original",
  priceCents: 2400,
  image: null,
  live: true,
  variants: [
    { id: "1", label: "Čierna / S", available: true },
    { id: "2", label: "Zelená / M", available: false },
    { id: "3", label: "Čierna / L", available: null },
    { label: "Neoverená šablóna", available: null },
  ],
};
const create = (s, value) =>
  applyShopCatalogMutation(s, { revision: s.revision, kind: "category", value }, [], () => "nova");
const edit = (s, overrides) =>
  applyShopCatalogMutation(
    s,
    { revision: s.revision, kind: "product", value: { ...shopProductEdit(s, p), ...overrides } },
    [p],
  );
test("initial categories and automatic product classification", () => {
  const s = initialShopCatalog();
  assert.deepEqual(
    sortedShopCategories(s).map((c) => c.name),
    ["Tričká", "Hrnčeky", "Mikiny", "Tašky"],
  );
  assert.equal(applyShopCatalog(s, [p])[0].category, "Mikiny");
  assert.deepEqual(
    editableVariants(p).map((v) => v.id),
    ["1", "3"],
  );
});
test("category creation, ordered edit, duplicate name and revision validation", () => {
  let s = create(initialShopCatalog(), {
    id: null,
    name: "Darčeky",
    description: "Pre psov",
    position: 1,
  });
  assert.equal(sortedShopCategories(s)[0].name, "Darčeky");
  s = create(s, { id: "nova", name: "Doplnky", description: "Nové", position: 99 });
  assert.equal(sortedShopCategories(s).at(-1).name, "Doplnky");
  assert.throws(
    () => create(s, { id: null, name: "TRIČKÁ", description: "", position: 2 }),
    /už existuje/,
  );
  assert.throws(
    () => applyShopCatalogMutation(s, { revision: 0, kind: "category", value: {} }, []),
    /medzičasom/,
  );
});
test("product overrides persist independent data, do not mutate suppliers and filter exact IDs", () => {
  const s = edit(initialShopCatalog(), {
    title: "Moja mikina",
    description: "Vlastný text",
    priceCents: 2990,
    categoryId: "tasky",
    sizeGuide: "S: 52 cm",
    variantIds: ["1"],
  });
  const result = applyShopCatalog(s, [p])[0];
  assert.equal(result.title, "Moja mikina");
  assert.equal(result.description, "Vlastný text");
  assert.equal(result.category, "Tašky");
  assert.equal(result.priceCents, 2990);
  assert.equal(result.sizeGuide, "S: 52 cm");
  assert.deepEqual(
    result.variants.map((v) => v.id),
    ["1"],
  );
  assert.equal(p.title, "Gildan Sweatshirt");
  assert.equal(p.variants.length, 4);
  const renamed = create(s, { id: "tasky", name: "Nová kategória", description: "", position: 40 });
  assert.equal(applyShopCatalog(renamed, [p])[0].category, "Nová kategória");
});
test("rejects unavailable, invented and unknown supplier variants; saved selection cannot restore unavailable variant", () => {
  const s = initialShopCatalog();
  assert.throws(() => edit(s, { variantIds: ["2"] }), /nedostupný|nie je dostupný/);
  assert.throws(() => edit(s, { variantIds: ["invented"] }), /nie je dostupný/);
  assert.throws(() => edit(s, { priceCents: 14.5 }), /predajnú cenu/);
  assert.throws(() => edit(s, { categoryId: "missing" }), /Kategória neexistuje/);
  assert.throws(
    () =>
      applyShopCatalogMutation(
        s,
        { revision: 0, kind: "product", value: shopProductEdit(s, p) },
        [],
      ),
    /overiť/,
  );
  const changed = edit(s, { variantIds: ["1"] });
  const unavailable = { ...p, variants: [{ id: "1", label: "Čierna / S", available: false }] };
  assert.deepEqual(applyShopCatalog(changed, [unavailable])[0].variants, []);
  assert.deepEqual(applyShopCatalog(edit(s, { variantIds: [] }), [p])[0].variants, []);
  assert.deepEqual(applyShopCatalog(edit(s, { hidden: true }), [p]), []);
});
test("API provenance, DB compare-and-swap and private preview remain independent from supplier writes", () => {
  const source = readFileSync("app/api/admin/eshop/catalog/route.ts", "utf8");
  assert.match(
    source.replace(/\s/g, ""),
    /requireAdminMutation\(request,\{strictProvenance:true\}\)/,
  );
  assert.match(source, /getAdminApiUser\(\)/);
  assert.match(
    source.replace(/\s/g, ""),
    /awaitreadPrivateSupplierProducts\(\{enrichMockups:false\}\)/,
  );
  const db = readFileSync("lib/shop-catalog-store.ts", "utf8");
  assert.match(db, /INSERT OR IGNORE/);
  assert.match(db, /WHERE id=1 AND revision=\?/);
  const ui = readFileSync("components/admin-shop-catalog-workspace.tsx", "utf8");
  assert.match(ui, /Nič|nič nemeníme u dodávateľov/);
  assert.doesNotMatch(ui, /https:\/\/api\.printi(?:fy|ful)/);
});

test("D1 settings are durable across reads and reject concurrent insert or update", async () => {
  const sqlite = new DatabaseSync(":memory:");
  try {
    const db = {
      prepare(sql) {
        const stmt = sqlite.prepare(sql);
        function bind(...args) {
          return {
            async first() {
              return stmt.get(...args) ?? null;
            },
            async run() {
              return { meta: { changes: Number(stmt.run(...args).changes) } };
            },
            bind,
          };
        }
        return bind();
      },
    };
    const initial = await readShopCatalogSettings(db);
    const updated = create(initial, { id: null, name: "Test", description: "Popis", position: 1 });
    await saveShopCatalogSettings(db, 0, updated, "admin@example.invalid");
    assert.deepEqual(await readShopCatalogSettings(db), updated);
    await assert.rejects(
      saveShopCatalogSettings(db, 0, updated, "admin@example.invalid"),
      /práve zmenil/,
    );
    const next = create(updated, { id: "nova", name: "Druhá", description: "Popis", position: 2 });
    await saveShopCatalogSettings(db, 1, next, "admin@example.invalid");
    assert.deepEqual(await readShopCatalogSettings(db), next);
    await assert.rejects(
      saveShopCatalogSettings(db, 1, next, "admin@example.invalid"),
      /práve zmenil/,
    );
  } finally {
    sqlite.close();
  }
});

test("supplier refresh retains Admin copy, EUR price and chosen variants without resurrecting hidden photos", () => {
  const edited = edit(initialShopCatalog(), {
    title: "Moje tričko",
    description: "Vlastný popis",
    priceCents: 3190,
    variantIds: ["1"],
    sizeGuide: "Vlastná tabuľka",
  });
  const updated = {
    ...p,
    title: "Nový názov dodávateľa",
    description: "Dodávateľský text",
    priceCents: 999,
    variants: [...p.variants, { id: "4", label: "Červená / M", available: true }],
    image: "new-default",
    gallery: [
      { url: "new-default", variantIds: ["4"] },
      { url: "new-black", variantIds: ["1"] },
    ],
  };
  const item = applyShopCatalog(edited, [updated])[0];
  assert.equal(item.title, "Moje tričko");
  assert.equal(item.description, "Vlastný popis");
  assert.equal(item.priceCents, 3190);
  assert.deepEqual(
    item.variants.map((x) => x.id),
    ["1"],
  );
  assert.deepEqual(
    item.gallery.map((x) => x.url),
    ["new-black"],
  );
  assert.equal(item.image, "new-black");
  assert.equal(item.sizeGuide, "Vlastná tabuľka");
});

test("customer photo preview is explicitly enabled per product; legacy settings are safe", () => {
  const settings = initialShopCatalog();
  assert.equal(applyShopCatalog(settings, [p])[0].photoPersonalization, false);
  const enabled = edit(settings, { photoPersonalization: true });
  assert.equal(applyShopCatalog(enabled, [p])[0].photoPersonalization, true);
  assert.equal(applyShopCatalog(enabled, [{ ...p, id: "other" }])[0].photoPersonalization, false);
  assert.equal(
    applyShopCatalog(edit(enabled, { photoPersonalization: false }), [p])[0].photoPersonalization,
    false,
  );
  assert.throws(
    () => edit(settings, { photoPersonalization: "true" }),
    /personalizácie fotografie/,
  );
});


test("explicit photo promises restore the uploader even for older unchecked drafts", () => {
  for(const title of ["Hrnček s vlastnou fotkou psa – Tvoj pes, tvoj poklad", "Tričko – personalizovaná plaketa s vlastnou fotkou a menom psa", "Mikina – personalizovaná s fotkou a menom psa"]) {
    const row={...p,title};
    const base=initialShopCatalog();
    assert.equal(applyShopCatalog(base,[row])[0].photoPersonalization,true);
    const older={...base,edits:[{...shopProductEdit(base,row),photoPersonalization:false}]};
    assert.equal(applyShopCatalog(older,[row])[0].photoPersonalization,true);
    assert.equal(shopProductEdit(older,row).photoPersonalization,true);
  }
  for(const title of ["Cane Corso – barokový portrét", "Taška Nova Scotia toller fotogram", "Tričko s portrétom a vlastným menom"]) {
    assert.equal(applyShopCatalog(initialShopCatalog(),[{...p,title}])[0].photoPersonalization,false);
  }
});

test("edit cap and stored payload cover a 1,500-product Printify plus 250-product Printful catalogue", async () => {
  const base = initialShopCatalog();
  const filler = (count) =>
    Array.from({ length: count }, (_, i) => ({
      key: "Printify:" + i,
      title: "Produkt " + i,
      description: "Popis ".repeat(60),
      categoryId: null,
      priceCents: 2490,
      variantIds: null,
      sizeGuide: "",
      hidden: false,
    }));
  // Past the old 1,000-edit cap a new product edit still succeeds.
  const grown = { ...base, edits: filler(1200) };
  const edited = edit(grown, { title: "Ďalší produkt" });
  assert.equal(edited.edits.length, 1201);
  // The new cap still fails closed.
  assert.throws(() => edit({ ...base, edits: filler(1750) }, {}), /1 750/);
  // A payload past the old 250k cap saves and reads back.
  const sqlite = new DatabaseSync(":memory:");
  try {
    const db = {
      prepare(sql) {
        const stmt = sqlite.prepare(sql);
        function bind(...args) {
          return {
            async first() {
              return stmt.get(...args) ?? null;
            },
            async run() {
              return { meta: { changes: Number(stmt.run(...args).changes) } };
            },
            bind,
          };
        }
        return bind();
      },
    };
    const settings = { ...base, revision: 1, edits: filler(1200) };
    assert.ok(JSON.stringify(settings).length > 250000);
    await saveShopCatalogSettings(db, 0, settings, "admin@example.invalid");
    assert.equal((await readShopCatalogSettings(db)).edits.length, 1200);
  } finally {
    sqlite.close();
  }
});
