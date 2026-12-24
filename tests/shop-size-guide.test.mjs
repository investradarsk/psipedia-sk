import test from "node:test";
import assert from "node:assert/strict";
import {
  SIZE_SUPPLIER_NOTE,
  availableSizes,
  isClothingProduct,
  sizeFromVariantLabel,
  sizeGuideForProduct,
} from "../lib/shop-size-guide.ts";

test("sizes come only from real variant labels, in wearing order", () => {
  assert.deepEqual(availableSizes(["Black / XL", "White / S", "Black / M", "White / S"]), [
    "S",
    "M",
    "XL",
  ]);
  assert.equal(sizeFromVariantLabel("Black / 2XL"), "2XL");
  assert.equal(sizeFromVariantLabel("11 oz"), null);
  assert.deepEqual(availableSizes(["11 oz", "15 oz"]), []);
});

test("clothing is detected by sizes or category, mugs are not clothing", () => {
  assert.equal(
    isClothingProduct({ title: "Ja, pes a pivo", category: "Oblečenie", variants: [] }),
    true,
  );
  assert.equal(
    isClothingProduct({ title: "Tričko", category: "Ostatné", variants: ["Black / L"] }),
    true,
  );
  assert.equal(
    isClothingProduct({ title: "Môj parťák", category: "Domov", variants: ["11 oz"] }),
    false,
  );
  assert.equal(
    sizeGuideForProduct({ title: "Môj parťák", category: "Domov", variants: ["11 oz"] }),
    null,
  );
});

test("without supplier data no centimetre values are invented", () => {
  const guide = sizeGuideForProduct({
    title: "Ja, pes a pivo",
    category: "Oblečenie",
    variants: ["Black / S", "Black / M"],
  });
  assert.deepEqual(guide.sizes, ["S", "M"]);
  assert.equal(guide.supplierTable, null);
  assert.equal(guide.measurementsPending, true);
  assert.ok(guide.tips.length >= 2);
  const text = `${guide.tips.join(" ")} ${SIZE_SUPPLIER_NOTE}`;
  assert.doesNotMatch(text, /\d+\s*(cm|centimet)/);
  assert.match(SIZE_SUPPLIER_NOTE, /Printify/);
  assert.match(SIZE_SUPPLIER_NOTE, /Printful/);
});

test("owner-entered supplier table is passed through unchanged", () => {
  const table = "M: šírka 50 cm, dĺžka 70 cm (údaj dodávateľa)";
  const guide = sizeGuideForProduct({
    title: "Ja, pes a pivo",
    category: "Oblečenie",
    variants: ["Black / M"],
    sizeGuide: `  ${table}  `,
  });
  assert.equal(guide.supplierTable, table);
  assert.equal(guide.measurementsPending, false);
});

test("clothing without known sizes still gets measuring advice", () => {
  const guide = sizeGuideForProduct({
    title: "Mikina Psipedia",
    category: "Oblečenie",
    variants: ["Black"],
  });
  assert.deepEqual(guide.sizes, []);
  assert.equal(guide.measurementsPending, true);
  assert.ok(guide.tips.some((tip) => tip.includes("hrudník")));
});
