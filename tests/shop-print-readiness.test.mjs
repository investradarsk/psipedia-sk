import test from "node:test";
import assert from "node:assert/strict";
import {
  assessPrintReadiness,
  parsePrintRegistry,
  printVariantKey,
} from "../lib/shop-print-readiness.ts";

const variant = (supplier, product, id) => ({
  key: printVariantKey(supplier, product, id),
  supplier,
  productTitle: product,
  variantTitle: id,
});

const verified = (sku) => ({
  fileName: "motif-front.png",
  widthPx: 4500,
  heightPx: 5400,
  placement: "front",
  status: "verified",
  sku,
  artworkOrigin: "Originálna grafika pre Psipediu",
  licenseNote: "Vlastná tvorba, bez cudzích prvkov",
  rightsChecked: true,
});

test("verified file with unique SKU is launch-ready", () => {
  const variants = [variant("printify", "p1", "v1")];
  const { variants: assessed, summary } = assessPrintReadiness(variants, {
    [variants[0].key]: verified("SKU-1"),
  });
  assert.equal(assessed[0].ready, true);
  assert.deepEqual(assessed[0].issues, []);
  assert.equal(summary.readyPercent, 100);
});

test("missing registry entry reports missing file and SKU", () => {
  const variants = [variant("printful", "p1", "v1")];
  const { variants: assessed, summary } = assessPrintReadiness(variants, {});
  assert.deepEqual(assessed[0].issues, ["missing_file", "missing_sku"]);
  assert.equal(summary.blocked, 1);
  assert.equal(summary.issueCounts.missing_file, 1);
});

test("unverified, undersized file without placement is flagged", () => {
  const variants = [variant("printify", "p1", "v1")];
  const { variants: assessed } = assessPrintReadiness(variants, {
    [variants[0].key]: {
      fileName: "small.png",
      widthPx: 800,
      heightPx: 600,
      placement: "",
      status: "draft",
      sku: "SKU-1",
    },
  });
  assert.deepEqual(assessed[0].issues, [
    "file_not_verified",
    "low_resolution",
    "missing_placement",
    "missing_artwork_origin",
    "missing_license_evidence",
  ]);
});

test("missing dimensions are reported instead of guessed", () => {
  const variants = [variant("printify", "p1", "v1")];
  const { variants: assessed } = assessPrintReadiness(variants, {
    [variants[0].key]: { ...verified("SKU-1"), widthPx: null },
  });
  assert.deepEqual(assessed[0].issues, ["missing_dimensions"]);
});

test("duplicate SKU within one supplier blocks both variants", () => {
  const variants = [variant("printify", "p1", "v1"), variant("printify", "p1", "v2")];
  const { variants: assessed, summary } = assessPrintReadiness(variants, {
    [variants[0].key]: verified("SKU-1"),
    [variants[1].key]: verified(" sku-1 "),
  });
  assert.deepEqual(assessed[0].issues, ["duplicate_sku"]);
  assert.deepEqual(assessed[1].issues, ["duplicate_sku"]);
  assert.equal(summary.ready, 0);
});

test("same SKU across different suppliers is not a duplicate", () => {
  const variants = [variant("printify", "p1", "v1"), variant("printful", "p1", "v1")];
  const { summary } = assessPrintReadiness(variants, {
    [variants[0].key]: verified("SKU-1"),
    [variants[1].key]: verified("SKU-1"),
  });
  assert.equal(summary.ready, 2);
});

test("empty catalogue has unknown readiness percent", () => {
  const { summary } = assessPrintReadiness([], {});
  assert.equal(summary.total, 0);
  assert.equal(summary.readyPercent, null);
});

test("parsePrintRegistry drops invalid rows and normalises fields", () => {
  const registry = parsePrintRegistry({
    "printify:p1:v1": { ...verified(" SKU-1 "), widthPx: -5, status: "bogus" },
    "printify:p1:v2": "nope",
  });
  assert.equal(registry["printify:p1:v1"].sku, "SKU-1");
  assert.equal(registry["printify:p1:v1"].widthPx, null);
  assert.equal(registry["printify:p1:v1"].status, "missing");
  assert.equal(registry["printify:p1:v2"], undefined);
  assert.deepEqual(parsePrintRegistry(null), {});
});

test("artwork origin and licence evidence are required for readiness", () => {
  const variants = [variant("printify", "p1", "v1")];
  const entry = verified("SKU-1");
  delete entry.artworkOrigin;
  entry.rightsChecked = false;
  const { variants: assessed, summary } = assessPrintReadiness(variants, {
    [variants[0].key]: entry,
  });
  assert.equal(assessed[0].ready, false);
  assert.deepEqual(assessed[0].issues, ["missing_artwork_origin", "missing_license_evidence"]);
  assert.equal(summary.issueCounts.missing_license_evidence, 1);
  const parsed = parsePrintRegistry({
    [variants[0].key]: { ...verified("SKU-1"), rightsChecked: "yes" },
  });
  assert.equal(parsed[variants[0].key].rightsChecked, false);
  assert.match(parsed[variants[0].key].artworkOrigin, /Originálna/);
});
