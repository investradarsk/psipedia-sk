import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import {
  activeShopPreview,
  issueShopPreview,
  revokeShopPreview,
  readShopPreviewAccess,
} from "../lib/shop-share-preview-store.ts";
import { sharedShopProducts, readShopShareBody } from "../lib/shop-share-preview.ts";
import { hashOpaqueToken } from "../lib/resource-access.ts";
import { initialShopCatalog, applyShopCatalog } from "../lib/shop-catalog-settings.ts";

function fixture() {
  const raw = new DatabaseSync(":memory:");
  raw.exec(
    readFileSync(
      new URL("../drizzle/0029_submission_moderation_security_foundation.sql", import.meta.url),
      "utf8",
    )
      .split("CREATE TABLE `resource_access_tokens`")[1]
      .split("CREATE TABLE `resource_management_sessions`")[0]
      .replace(/^/, "CREATE TABLE `resource_access_tokens`"),
  );
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            first: async () => raw.prepare(sql).get(...values) ?? null,
            run: async () => ({
              success: true,
              meta: { changes: Number(raw.prepare(sql).run(...values).changes) },
            }),
          };
        },
      };
    },
    async batch(statements) {
      raw.exec("BEGIN");
      try {
        const results = [];
        for (const s of statements) results.push(await s.run());
        raw.exec("COMMIT");
        return results;
      } catch (e) {
        raw.exec("ROLLBACK");
        throw e;
      }
    },
  };
  return { raw, db };
}
test("preview links are hashed, multi-use, scoped, expire and are revoked when rotated", async () => {
  const { raw, db } = fixture();
  const now = new Date("2026-12-25T18:00:00Z");
  const a = await issueShopPreview(db, now);
  assert.equal(a.token.length, 43);
  const stored = raw.prepare("SELECT * FROM resource_access_tokens").get();
  assert.equal(stored.token_hash, await hashOpaqueToken(a.token));
  assert.notEqual(stored.token_hash, a.token);
  assert.deepEqual(await activeShopPreview(db, now), { expiresAt: a.expiresAt });
  assert.deepEqual(await readShopPreviewAccess(db, a.token, now), { expiresAt: a.expiresAt });
  assert.deepEqual(await readShopPreviewAccess(db, a.token, now), { expiresAt: a.expiresAt });
  assert.equal(await readShopPreviewAccess(db, a.token, new Date(a.expiresAt)), null);
  assert.equal(await readShopPreviewAccess(db, "bad", now), null);
  raw
    .prepare("UPDATE resource_access_tokens SET purpose='other' WHERE token_hash=?")
    .run(stored.token_hash);
  assert.equal(await readShopPreviewAccess(db, a.token, now), null);
  raw
    .prepare("UPDATE resource_access_tokens SET purpose='shop-preview-read' WHERE token_hash=?")
    .run(stored.token_hash);
  const b = await issueShopPreview(db, now);
  assert.equal(await readShopPreviewAccess(db, a.token, now), null);
  assert.ok(await readShopPreviewAccess(db, b.token, now));
  await revokeShopPreview(db, now);
  assert.equal(await readShopPreviewAccess(db, b.token, now), null);
  assert.equal(await activeShopPreview(db, now), null);
});
test("projection only exposes customer fields, configured prices and real mockups", () => {
  const id = "a".repeat(24);
  const image = "https://images.printify.com/mockup/" + id + "/123/456/mug.jpg?s=320";
  const product = {
    id,
    supplier: "Printify",
    title: "Tričko",
    category: "Tričká",
    description: "<p>Popis</p>",
    priceCents: 1990,
    image,
    gallery: [{ url: "https://evil.example/x", variantIds: [] }],
    variants: [
      { id: "sku-secret", label: "M", available: true },
      { label: "Unknown", available: null },
    ],
    live: true,
    privateCost: 700,
    secret: "secret",
  };
  const result = sharedShopProducts([
    product,
    { ...product, title: "Copy of test" },
    { ...product, image: null },
    { ...product, priceCents: null },
  ]);
  assert.deepEqual(result, [
    {
      id: "0",
      title: "Tričko",
      category: "Tričká",
      description: "Popis",
      priceCents: 1990,
      images: [image],
      variants: ["M"],
      photoPersonalization: false,
    },
  ]);
  const settings = initialShopCatalog();
  settings.edits = [
    {
      key: "Printify:" + id,
      title: "Tričko",
      description: "Popis",
      categoryId: "tricka",
      priceCents: 1990,
      variantIds: null,
      sizeGuide: "secret",
      hidden: true,
    },
  ];
  assert.deepEqual(sharedShopProducts(applyShopCatalog(settings, [product])), []);
});
test("public request requires same origin, JSON and bounded body", async () => {
  const opts = {
    method: "POST",
    headers: { origin: "https://psipedia.sk", "content-type": "application/json" },
  };
  const url = "https://psipedia.sk/api/shop-share-preview";
  assert.deepEqual(
    await readShopShareBody(new Request(url, { ...opts, body: '{"action":"read"}' })),
    { action: "read" },
  );
  assert.equal(
    await readShopShareBody(
      new Request(url, {
        ...opts,
        headers: { ...opts.headers, origin: "https://example.com" },
        body: "{}",
      }),
    ),
    null,
  );
  assert.equal(
    await readShopShareBody(new Request(url, { ...opts, body: '"' + "x".repeat(1024) + '"' })),
    null,
  );
});
test("routes keep authorization and sales gates independent", () => {
  const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const pub = read("app/api/shop-share-preview/route.ts");
  assert.ok(
    pub.indexOf("const access = await readShopPreviewAccess") <
      pub.indexOf("const { products } = await readSupplierShopCatalogue"),
  );
  assert.match(
    read("app/api/admin/eshop/share-preview/route.ts"),
    /requireAdminMutation\(request, \{ strictProvenance: true \}\)/,
  );
  assert.match(read("app/api/admin/eshop/share-preview/route.ts"), /getAdminApiUser\(\)/);
  assert.match(
    read("app/autorizacia/eshop/page.tsx"),
    /index: false, follow: false, noarchive: true/,
  );
  assert.match(read("lib/shop-public-server.ts"), /if \(!isPublicShopGateOpen\(\)\)/);
});

test("101 real supplier previews use bounded galleries and exclude wrong product mockups", () => {
  const products = Array.from({ length: 101 }, (_, index) => {
    const id = (index + 1).toString(16).padStart(24, "0");
    const gallery = Array.from({ length: 40 }, (_, i) => ({
      url: "https://images.printify.com/mockup/" + id + "/12/" + (100 + i) + "/front.jpg",
      variantIds: ["secret"],
    }));
    return {
      id,
      supplier: "Printify",
      title: "Produkt " + index,
      description: "Popis",
      category: "Tričká",
      priceCents: 1900,
      image: gallery[0].url,
      gallery,
      variants: [{ label: "M", available: true, id: "secret" }],
      live: true,
    };
  });
  const result = sharedShopProducts(products);
  assert.equal(result.length, 101);
  assert.ok(result.every((p) => p.images.length === 12));
  assert.deepEqual(
    sharedShopProducts([{ ...products[0], image: products[1].image, gallery: [] }]),
    [],
  );
  const pf = {
    ...products[0],
    supplier: "Printful",
    image: "https://files.cdn.printful.com/upload/product-templates/ab/" + "a".repeat(32) + "_t",
    gallery: [],
  };
  assert.equal(sharedShopProducts([pf])[0].images[0], pf.image);
  assert.deepEqual(
    sharedShopProducts([
      { ...pf, image: "https://files.cdn.printful.com/files/private-print.png" },
    ]),
    [],
  );
});
test("shared path and API stay outside Worker Admin auth and external tracking", () => {
  const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  assert.match(read("worker/index.ts"), /ADMIN_AUTH_PATHS = \["\/admin", "\/api\/admin"\]/);
  assert.match(read("worker/index.ts"), /startsWith\("\/autorizacia\/"\)/);
  assert.match(read("worker/index.ts"), /script-src 'self' 'unsafe-inline'/);
  assert.match(read("components/programmatic-ad-loader.tsx"), /startsWith\("\/autorizacia\/"\)/);
  assert.match(read("lib/site-analytics-public.ts"), /"autorizacia"/);
  assert.match(read("components/shop-share-preview.tsx"), /credentials: "omit"/);
  assert.match(read("components/shop-share-preview.tsx"), /referrerPolicy: "no-referrer"/);
});
