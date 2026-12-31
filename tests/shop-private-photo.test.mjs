import test from "node:test";
import assert from "node:assert/strict";
import {
  clearPhotoBackground,
  customerPhotoCrop,
  customerPhotoQuality,
  customerPhotoArtboard,
  panCustomerPhoto,
} from "../lib/shop-private-photo.ts";
test("photo crop covers square and remains bounded at every zoom and pan", () => {
  assert.deepEqual(customerPhotoCrop(1600, 800, 1, 50, 50), { size: 800, left: 400, top: 0 });
  assert.deepEqual(customerPhotoCrop(800, 1600, 2, 100, 100), { size: 400, left: 400, top: 1200 });
  for (const w of [128, 1920, 4000])
    for (const h of [128, 1080, 3000])
      for (const z of [-5, 1, 2, 3, 100]) {
        const bounds = customerPhotoCrop(w, h, z, 999, -20);
        assert.ok(
          bounds.left >= 0 &&
            bounds.top >= 0 &&
            bounds.left + bounds.size <= w + 1e-8 &&
            bounds.top + bounds.size <= h + 1e-8,
        );
      }
});

test("working PNG preserves crop resolution, caps memory and rejects too-small images", () => {
  assert.deepEqual(customerPhotoQuality(800.8), {
    pixels: 800,
    exportPixels: 800,
    canExport: true,
    centimetersAt300Dpi: 6.7,
  });
  assert.equal(customerPhotoQuality(599.99).canExport, false);
  assert.equal(customerPhotoQuality(600).canExport, true);
  assert.equal(customerPhotoQuality(7000).exportPixels, 2400);
  assert.equal(customerPhotoQuality(NaN).canExport, false);
  assert.equal(customerPhotoQuality(-1).canExport, false);
  const a = customerPhotoArtboard(800);
  assert.equal(a.width, 990);
  assert.equal(a.height, 1155);
  assert.ok(Math.abs(388 * a.scale - 800) < 1e-8);
  assert.deepEqual(customerPhotoArtboard(388), { width: 480, height: 560, scale: 1 });
});

test("drag moves the crop in the direction of the displayed photograph and clamps edges", () => {
  const crop = { zoom: 2, x: 50, y: 50 };
  assert.deepEqual(panCustomerPhoto(800, 800, crop, 40, -20, 200), { zoom: 2, x: 30, y: 60 });
  assert.deepEqual(panCustomerPhoto(800, 800, crop, 1000, -1000, 200), { zoom: 2, x: 0, y: 100 });
  assert.deepEqual(panCustomerPhoto(800, 800, { ...crop, zoom: 1 }, 20, 20, 200), {
    zoom: 1,
    x: 50,
    y: 50,
  });
  assert.equal(panCustomerPhoto(800, 800, crop, 10, 10, 0), crop);
});

import { readPrintifyPhotoArea, supplierDraftLayout } from "../lib/shop-printify-photo-area.ts";
const productId = "6b2e309ddc731c0883031ffc";
const merchant = {
  id: productId,
  shop_id: 5,
  blueprint_id: 68,
  print_provider_id: 9,
  variants: [{ id: 33719, is_enabled: true, is_available: true }],
  print_areas: [
    { variant_ids: [33719], placeholders: [{ position: "front", images: [{ id: "sample" }] }] },
  ],
};
const catalog = {
  variants: [{ id: 33719, placeholders: [{ position: "front", width: 2400, height: 1200 }] }],
};
const provider = { id: 9, title: "Example supplier", location: { country: "CZ" } };
const bindings = { PRINTIFY_API_TOKEN: "test-not-real", PRINTIFY_SHOP_ID: "5" };
function fakeReader(overrides = {}) {
  const calls = [];
  const data = {
    ["/v1/shops/5/products/" + productId + ".json"]: merchant,
    "/v1/catalog/blueprints/68/print_providers/9/variants.json": catalog,
    "/v1/catalog/print_providers/9.json": provider,
    ...overrides,
  };
  return {
    calls,
    fetch: async (url, init) => {
      assert.equal(init.method, "GET");
      assert.equal(new URL(url).origin, "https://api.printify.com");
      assert.equal(init.redirect, "manual");
      const path = new URL(url).pathname;
      calls.push(path);
      if (!(path in data)) throw Error(path);
      return Response.json(data[path]);
    },
  };
}
test("Printify print area reads exact merchant variant and actual provider dimensions, never writes", async () => {
  const mock = fakeReader();
  const result = await readPrintifyPhotoArea(bindings, productId, 33719, mock.fetch);
  assert.deepEqual(result, {
    status: "connected",
    productId,
    variantId: 33719,
    blueprintId: 68,
    providerId: 9,
    provider: "Example supplier",
    country: "CZ",
    position: "front",
    width: 2400,
    height: 1200,
  });
  assert.equal(mock.calls.length, 3);
  assert.equal(
    (await readPrintifyPhotoArea(bindings, productId, 33720, mock.fetch)).status,
    "unverified",
  );
});
test("reject ambiguous areas, foreign shop, unavailable variant, provider geometry mismatch, unsafe dimensions", async () => {
  const detail = "/v1/shops/5/products/" + productId + ".json";
  for (const changed of [
    { ...merchant, shop_id: 6 },
    { ...merchant, variants: [{ id: 33719, is_enabled: true, is_available: false }] },
    { ...merchant, print_areas: [...merchant.print_areas, ...merchant.print_areas] },
    {
      ...merchant,
      print_areas: [
        { variant_ids: [33719], placeholders: [{ position: "front", images: [{}, {}] }] },
      ],
    },
  ]) {
    const mock = fakeReader({ [detail]: changed });
    assert.notEqual(
      (await readPrintifyPhotoArea(bindings, productId, 33719, mock.fetch)).status,
      "connected",
    );
    assert.equal(mock.calls.length, 1);
  }
  for (const placeholders of [
    [{ position: "back", width: 2400, height: 1200 }],
    [{ position: "front", width: 99999, height: 1200 }],
  ]) {
    const mock = fakeReader({
      "/v1/catalog/blueprints/68/print_providers/9/variants.json": {
        variants: [{ id: 33719, placeholders }],
      },
    });
    assert.equal(
      (await readPrintifyPhotoArea(bindings, productId, 33719, mock.fetch)).status,
      "unverified",
    );
  }
});
test("supplier draft uses exact printable rectangle without upscaling crop; refuses too-small outputs", () => {
  const layout = supplierDraftLayout(2400, 1200, 1520);
  assert.ok(layout);
  assert.ok(layout.photoPixels <= 1520);
  assert.ok(layout.motifWidth <= 2400 * 0.8);
  assert.ok(layout.motifHeight <= 1200 * 0.8 + 1);
  assert.equal(supplierDraftLayout(400, 400, 1200), null);
  assert.equal(supplierDraftLayout(2400, 1200, 599), null);
  assert.equal(supplierDraftLayout(7000, 7000, 600), null);
});

import { localPhotoDraftFits, MAX_LOCAL_CART_ART_BYTES } from "../lib/shop-private-photo.ts";
import { createDemoOrder } from "../lib/shop-private-orders.ts";
test("working art memory is bounded and demo order serialization excludes the local PNG", () => {
  const artifact = {
    blob: new Blob(["synthetic bytes"], { type: "image/png" }),
    width: 990,
    height: 1155,
    filename: "draft.png",
    kind: "working",
  };
  assert.equal(localPhotoDraftFits(artifact, []), true);
  assert.equal(
    localPhotoDraftFits({ ...artifact, blob: new Blob(["x"], { type: "image/jpeg" }) }, []),
    false,
  );
  assert.equal(
    localPhotoDraftFits(artifact, [
      { photoDraft: { ...artifact, blob: { size: MAX_LOCAL_CART_ART_BYTES } } },
    ]),
    false,
  );
  const line = {
    id: "line",
    productId: "123",
    supplier: "Printify",
    title: "Test",
    variant: "M",
    variantKey: "id:5",
    owner: "",
    dog: "Neo",
    cents: 1000,
    quantity: 1,
    photo: "data:image/png;base64,private",
    photoDraft: artifact,
  };
  const order = createDemoOrder({
    id: "DEMO-1",
    createdAt: "2026-12-29T12:00:00Z",
    lines: [line],
    country: "SK",
    quote: null,
    shippingName: null,
  });
  assert.ok(order);
  assert.equal("photo" in order.lines[0], false);
  assert.equal("photoDraft" in order.lines[0], false);
});

import { readPrintfulTemplatePhotoArea } from "../lib/shop-printful-photo-area.ts";
import {
  localPhotoWorkingDimensions,
  photoDraftMatchesLine,
  localPrintManifest,
} from "../lib/shop-private-photo.ts";
test("48MP phone photo is downsampled locally; oversized or degenerate decode is refused", () => {
  const r = localPhotoWorkingDimensions(8000, 6000);
  assert.ok(r.resized);
  assert.ok(r.width * r.height <= 25_000_000);
  assert.ok(Math.abs(r.width / r.height - 4 / 3) < 0.001);
  assert.deepEqual(localPhotoWorkingDimensions(3024, 4032), {
    width: 3024,
    height: 4032,
    resized: false,
  });
  assert.equal(localPhotoWorkingDimensions(12000, 12000), null);
  assert.equal(localPhotoWorkingDimensions(120, 500), null);
});
const pfTemplate = {
  id: 123,
  product_id: 162,
  available_variant_ids: [6584],
  placements: [{ placement: "front", technique_key: "DTG" }],
};
const pfFiles = {
  product_id: 162,
  variant_printfiles: [{ variant_id: 6584, placements: { front: 1, back: 2 } }],
  printfiles: [
    { printfile_id: 1, width: 1800, height: 2400, dpi: 150 },
    { printfile_id: 2, width: 1800, height: 2400, dpi: 150 },
  ],
};
test("Printful exact template namespace, variant, technique and printfile mapping", async () => {
  const calls = [];
  const bindings = { PRINTFUL_API_TOKEN: "fake-test-token", PRINTFUL_STORE_ID: "9" };
  const fake = async (url, init) => {
    assert.equal(new URL(url).origin, "https://api.printful.com");
    assert.equal(init.method, "GET");
    assert.equal(init.redirect, "manual");
    calls.push(url);
    if (url.endsWith("/product-templates/123"))
      return Response.json({ code: 200, result: pfTemplate });
    assert.equal(init.headers["X-PF-Store-Id"], "9");
    assert.ok(url.endsWith("/mockup-generator/printfiles/162?technique=DTG"));
    return Response.json({ code: 200, result: pfFiles });
  };
  const out = await readPrintfulTemplatePhotoArea(bindings, "123", 6584, fake);
  assert.deepEqual(out, {
    status: "connected",
    supplier: "Printful",
    productId: "123",
    variantId: 6584,
    catalogProductId: 162,
    printfileId: 1,
    technique: "DTG",
    provider: "Printful",
    country: null,
    position: "front",
    width: 1800,
    height: 2400,
    dpi: 150,
  });
  assert.equal(calls.length, 2);
  assert.equal(
    (await readPrintfulTemplatePhotoArea(bindings, "123", 999, fake)).status,
    "unverified",
  );
  assert.equal(
    (
      await readPrintfulTemplatePhotoArea(bindings, "123", 6584, async () =>
        Response.json({
          code: 200,
          result: {
            ...pfTemplate,
            placements: [...pfTemplate.placements, ...pfTemplate.placements],
          },
        }),
      )
    ).status,
    "unverified",
  );
  assert.equal(
    (
      await readPrintfulTemplatePhotoArea(bindings, "123", 6584, async () =>
        Response.json({
          code: 200,
          result: {
            ...pfTemplate,
            placements: [{ placement: "front", technique_key: "EMBROIDERY" }],
          },
        }),
      )
    ).status,
    "unverified",
  );
  assert.equal(
    (await readPrintfulTemplatePhotoArea({ PRINTFUL_API_TOKEN: "fake" }, "123", 6584, fake)).status,
    "unconfigured",
  );
});
test("local handoff rejects different product/variant or forged PNG and never permits production", async () => {
  const area = {
    status: "connected",
    productId,
    variantId: 33719,
    blueprintId: 68,
    providerId: 9,
    provider: "Example",
    country: "CZ",
    position: "front",
    width: 2400,
    height: 1200,
  };
  const b = Buffer.alloc(24);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(b);
  b.writeUInt32BE(13, 8);
  b.writeUInt32BE(0x49484452, 12);
  b.writeUInt32BE(2400, 16);
  b.writeUInt32BE(1200, 20);
  const draft = {
    blob: new Blob([b], { type: "image/png" }),
    area,
    width: 2400,
    height: 1200,
    kind: "printify-area-draft",
    filename: "draft.png",
    variantId: "33719",
  };
  const line = { supplier: "Printify", productId, variantKey: "id:33719" };
  assert.equal(photoDraftMatchesLine(draft, line), true);
  assert.equal(photoDraftMatchesLine(draft, { ...line, variantKey: "id:9" }), false);
  assert.equal(await localPrintManifest(draft, { ...line, productId: "other" }), null);
  assert.equal(
    await localPrintManifest({ ...draft, blob: new Blob(["bad"], { type: "image/png" }) }, line),
    null,
  );
  const manifest = await localPrintManifest(draft, line);
  assert.equal(manifest.productionAllowed, false);
  assert.match(manifest.artwork.sha256, /^[a-f0-9]{64}$/);
});
test("Printify ambiguous shop configuration never probes or selects an account", async () => {
  for (const id of ["1e2", "0", "-1", "1.5"]) {
    assert.equal(
      (
        await readPrintifyPhotoArea(
          { ...bindings, PRINTIFY_SHOP_ID: id },
          productId,
          33719,
          async () => {
            throw Error("must not fetch");
          },
        )
      ).status,
      "unconfigured",
    );
  }
  const r = await readPrintifyPhotoArea(
    { PRINTIFY_API_TOKEN: "fake" },
    productId,
    33719,
    async () => Response.json([{ id: 5 }, null]),
  );
  assert.equal(r.status, "unconfigured");
});

test("photo background removal preserves enclosed islands and rejects ambiguous masks unchanged",()=>{
  const data=new Uint8ClampedArray(16*16*4).fill(255);
  const px=(x,y)=>(16*y+x)*4;
  for(let y=4;y<12;y++)for(let x=4;x<12;x++)
    if(x!==8 || y!==8)data.fill(20,px(x,y),px(x,y)+3);
  const mismatch=data.slice();
  mismatch[0]=0;
  for(const sample of [mismatch,new Uint8ClampedArray(data.length).fill(255)]){
    const original=sample.slice();
    assert.equal(clearPhotoBackground(sample,16),false);
    assert.deepEqual(sample,original);
  }
  assert.equal(clearPhotoBackground(data,16),true);
  assert.equal(data[3],0);
  assert.equal(data[px(8,8)+3],255);
  assert.equal(data[px(5,5)+3],255);
});
