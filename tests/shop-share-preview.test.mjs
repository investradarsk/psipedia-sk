import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { isEligiblePublicMediaEdgeRequest } from "../lib/public-media-edge-cache.ts";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import {
  activeShopPreview,
  issueShopPreview,
  revokeShopPreview,
  readShopPreviewAccess,
} from "../lib/shop-share-preview-store.ts";
import { sharedShopProducts, readShopShareBody } from "../lib/shop-share-preview.ts";
import { durableShopPreviewMockups } from "../lib/shop-preview-mockup-snapshot.ts";
import { hashOpaqueToken } from "../lib/resource-access.ts";
import { initialShopCatalog, applyShopCatalog } from "../lib/shop-catalog-settings.ts";

function fixture() {
  const raw = new DatabaseSync(":memory:");
  raw.exec(
    readFileSync(
      new URL("../drizzle/0029_submission_moderation_security_foundation.sql", import.meta.url),
      "utf8",
    ),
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
  const expected = {
    id: "0",
    title: "Tričko",
    category: "Tričká",
    description: "Popis",
    priceCents: 1990,
    images: [image],
    variants: ["M"],
    variantImageIndexes: [[]],
    sizeGuide: "",
    photoPersonalization: false,
  };
  assert.deepEqual(result, [
    expected,
    { ...expected, id: "2", images: [] },
    { ...expected, id: "3", priceCents: null },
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
      pub.indexOf("const { products, complete, observedAt, source, staleSuppliers } = await readSharedSupplierShopCatalogue"),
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
    sharedShopProducts([{ ...products[0], image: products[1].image, gallery: [] }])[0].images,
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
    ])[0].images,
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

test("legacy Printify thumbnails are made same-origin CDN images without redirect or timestamp", () => {
  const id = "6b2bd8c499c9a8facf0b6441";
  const base =
    "https://images.printify.com/mockup/" +
    id +
    "/12100/102005/jazvecik-male-nohy-velka-osobnost-personalizovane-tricko.jpg";
  const p = {
    id,
    supplier: "Printify",
    title: "Jazvečík",
    category: "Tričká",
    description: "Popis",
    priceCents: 1900,
    image: base + "?camera_label=front-2&s=320&use_cdn_redirect=true&t=1798039354751",
    gallery: [{ url: base + "?camera_label=front-2", variantIds: [] }],
    variants: [],
    live: true,
  };
  assert.deepEqual(sharedShopProducts([p])[0].images, [base + "?camera_label=front-2"]);
  assert.deepEqual(
    sharedShopProducts([
      { ...p, image: base + "?camera_label=front-2&token=secret", gallery: [] },
    ])[0].images,
    [base + "?camera_label=front-2"],
  );
});
test("89 and 101 realistic draft products remain visible without inventing selling prices or photos", () => {
  for (const count of [89, 101]) {
    const products = Array.from({ length: count }, (_, i) => {
      const id = (i + 1).toString(16).padStart(24, "0");
      return {
        id,
        supplier: "Printify",
        title: "Tričko " + i,
        description: "Popis",
        category: "Tričká",
        priceCents: i < 17 ? 1990 : null,
        image: i < 12 ? "https://images.printify.com/mockup/" + id + "/12/123/front.jpg" : null,
        gallery: undefined,
        variants: [{ id: "private-sku", label: "M", available: true, costCents: 1234 }],
        live: true,
        privateCost: 700,
      };
    });
    const copy = { ...products[0], id: "f".repeat(24), title: "Copy of draft" };
    const hidden = { ...products[0], id: "e".repeat(24), title: "Hidden" };
    const settings = initialShopCatalog();
    settings.edits = [
      {
        key: "Printify:" + hidden.id,
        title: "Hidden",
        description: "Private",
        categoryId: "tricka",
        priceCents: 1990,
        variantIds: null,
        sizeGuide: "secret",
        hidden: true,
      },
    ];
    const visible = sharedShopProducts(applyShopCatalog(settings, [...products, copy, hidden]));
    assert.equal(visible.length, count);
    assert.equal(visible.filter((p) => p.priceCents !== null).length, 17);
    assert.equal(visible.filter((p) => p.images.length > 0).length, 12);
    assert.equal(visible.filter((p) => p.priceCents === null).length, count - 17);
    assert.equal(visible.filter((p) => p.images.length === 0).length, count - 12);
    assert.ok(
      visible.every(
        (p) =>
          Object.keys(p).sort().join(",") ===
          "category,description,id,images,photoPersonalization,priceCents,sizeGuide,title,variantImageIndexes,variants",
      ),
    );
    assert.doesNotMatch(
      JSON.stringify(visible),
      /private-sku|costCents|privateCost|"supplier"|"secret"|Copy of|Hidden/,
    );
  }
  const route = readFileSync("app/api/shop-share-preview/route.ts", "utf8");
  assert.match(route, /readSharedSupplierShopCatalogue\(\)/);
  assert.match(readFileSync("lib/private-supplier-products.ts", "utf8"), /readSupplierShopCatalogue\(\{ sharedPreview: true \}\)/);
});

test("durable snapshot is private, expires, scopes by merchant and guest never writes", async () => {
  let now = Date.now(),
    etag = 0;
  const objects = new Map();
  const bucket = {
    async get(key) {
      assert.match(key, /^quarantine\/shop-preview-mockups\/\d+\.json$/);
      const entry = objects.get(key);
      return entry
        ? { size: entry.body.length, etag: entry.etag, text: async () => entry.body }
        : null;
    },
    async put(key, body, options) {
      const existing = objects.get(key);
      const condition = options.onlyIf;
      if (existing ? condition.etagMatches !== existing.etag : condition.etagDoesNotMatch !== "*")
        return null;
      objects.set(key, { body, etag: String(++etag) });
      return { etag: String(etag) };
    },
  };
  const id = "a".repeat(24),
    other = "b".repeat(24);
  const photo = (id) => ({
    src: "https://images.printify.com/mockup/" + id + "/12/123/front.jpg",
    variantIds: [12],
    isDefault: true,
    position: "front",
  });
  const local = {
    get: async () => null,
    set: async () => {
      throw Error("unexpected local write");
    },
  };
  const admin = durableShopPreviewMockups(bucket, local, true, () => now);
  await admin.setCatalogue(8, { [id]: [photo(id), photo(other)], [other]: [photo(other)] });
  const guest = durableShopPreviewMockups(bucket, local, false, () => now);
  assert.deepEqual(await guest.getCatalogue(8), { [id]: [photo(id)], [other]: [photo(other)] });
  assert.deepEqual(await guest.getCatalogue(9), {});
  assert.equal(guest.setCatalogue, undefined);
  await guest.set(8, id, [photo(id)]);
  assert.equal(etag, 1);
  now += 7 * 24 * 60 * 60 * 1000;
  assert.deepEqual(await guest.getCatalogue(8), {});
  const publicMedia = readFileSync("app/media/[...key]/route.ts", "utf8");
  assert.ok(
    publicMedia.indexOf('segments[0] === "quarantine"') < publicMedia.indexOf("bucket.get(key"),
  );
  const route = readFileSync("app/api/admin/eshop/share-preview/mockups/route.ts", "utf8");
  assert.match(route, /requireAdminMutation\(request,\s*\{\s*strictProvenance:\s*true\s*\}\)/);
  assert.match(route, /readShopShareBody\(request\)/);
  assert.doesNotMatch(route, /export async function GET/);
  assert.match(
    readFileSync("lib/private-supplier-products.ts", "utf8"),
    /options.sharedPreview \? false : options.enrichMockups/,
  );
});

test("public media route refuses encoded-slash private keys before R2 and still serves public images", async () => {
  const keys = [];
  globalThis.__SHARE_MEDIA_TEST_ENV__ = {
    BUCKET: {
      async get(key) {
        keys.push(key);
        return {
          body: new Blob(["public-fixture"]).stream(),
          httpEtag: '"fixture"',
          writeHttpMetadata(headers) {
            headers.set("Content-Type", "image/webp");
          },
        };
      },
    },
  };
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "cloudflare:workers")
        return {
          url: "data:text/javascript,export const env=globalThis.__SHARE_MEDIA_TEST_ENV__",
          shortCircuit: true,
        };
      if (specifier === "@/lib/responsive-media")
        return {
          url: new URL("../lib/responsive-media.ts", import.meta.url).href,
          shortCircuit: true,
        };
      return nextResolve(specifier, context);
    },
  });
  try {
    const { GET } = await import("../app/media/[...key]/route.ts");
    for (const encoded of [
      "quarantine%2Fshop-preview-mockups%2F8.json",
      "safe%2Fprivate.webp",
      "quality-missing-candidates%2Fdraft.jpg",
    ]) {
      const response = await GET(new Request("https://psipedia.sk/media/" + encoded), {
        params: Promise.resolve({ key: [decodeURIComponent(encoded)] }),
      });
      assert.equal(response.status, 404);
      assert.equal(
        isEligiblePublicMediaEdgeRequest(new Request("https://psipedia.sk/media/" + encoded)),
        false,
      );
    }
    const normalPrivate = await GET(
      new Request("https://psipedia.sk/media/quarantine/shop-preview-mockups/8.json"),
      { params: Promise.resolve({ key: ["quarantine", "shop-preview-mockups", "8.json"] }) },
    );
    assert.equal(normalPrivate.status, 404);
    assert.deepEqual(keys, []);
    const publicResponse = await GET(
      new Request("https://psipedia.sk/media/articles/2026/dog.webp"),
      { params: Promise.resolve({ key: ["articles", "2026", "dog.webp"] }) },
    );
    assert.equal(publicResponse.status, 200);
    assert.equal(await publicResponse.text(), "public-fixture");
    assert.deepEqual(keys, ["articles/2026/dog.webp"]);
  } finally {
    hooks.deregister();
    delete globalThis.__SHARE_MEDIA_TEST_ENV__;
  }
});

test("maps verified pictures to public variant positions without leaking variant IDs", () => {
  const id = "a".repeat(24);
  const front = "https://images.printify.com/mockup/" + id + "/100/10/mug.jpg?camera_label=front";
  const green = front.replace("/10/", "/20/");
  const p = {
    id,
    supplier: "Printify",
    title: "Tričko",
    category: "Tričká",
    description: "",
    priceCents: 1900,
    image: front,
    gallery: [
      { url: front, variantIds: ["secret-black"] },
      { url: green, variantIds: ["secret-green"] },
      { url: "https://evil.example/x", variantIds: ["secret-green"] },
    ],
    variants: [
      { id: "secret-black", label: "Black / M", available: true },
      { id: "secret-green", label: "Green / M", available: true },
      { id: "private-unavailable", label: "Unavailable", available: false },
    ],
    sizeGuide: "<p>M: 50 cm</p>",
    photoPersonalization: true,
    live: true,
  };
  const [x] = sharedShopProducts([p]);
  assert.deepEqual(x.variants, ["Black / M", "Green / M"]);
  assert.deepEqual(x.variantImageIndexes, [[0], [1]]);
  assert.equal(x.sizeGuide, "M: 50 cm");
  assert.equal(x.photoPersonalization, true);
  assert.doesNotMatch(JSON.stringify(x), /secret-|private-unavailable|evil.example/);
});
test("guest flow has no mutation or durable personal storage and uses isolated read/check API", () => {
  const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const ui = read("components/shop-share-preview.tsx"),
    panes = read("components/shop-share-demo.tsx");
  assert.equal((ui.match(/fetch\(/g) || []).length, 1);
  assert.match(ui, /credentials: "omit"/);
  assert.doesNotMatch(
    ui + panes,
    /localStorage|sessionStorage|indexedDB|\/api\/admin|\/api\/orders|stripe/i,
  );
  assert.match(panes, /demo@example\.invalid/);
  assert.match(panes, /Vytvoriť skúšobnú objednávku/);
  assert.match(ui, /setProducts\(null\)/);
  assert.match(ui, /return <SharedStorefront products=\{products\}/);
});

test("large gallery retains genuine cover and prioritizes variant diversity in bounded payload", () => {
  const products = Array.from({ length: 101 }, (_, index) => {
    const id = (index + 1).toString(16).padStart(24, "0");
    const variants = Array.from({ length: 100 }, (_, i) => ({
      id: "internal-" + i,
      label: "Variant " + i,
      available: true,
    }));
    const gallery = Array.from({ length: 100 }, (_, i) => ({
      url: `https://images.printify.com/mockup/${id}/100/${i + 1}/mockup.jpg`,
      variantIds: i < 90 ? [variants[0].id] : [variants[i].id],
    }));
    return {
      id,
      supplier: "Printify",
      title: "Test " + index,
      category: "Tričká",
      description: "",
      priceCents: 1900,
      image: gallery[0].url,
      gallery,
      variants,
      live: true,
    };
  });
  const result = sharedShopProducts(products);
  assert.equal(result.length, 101);
  for (let i = 0; i < 101; i++) {
    const p = result[i];
    assert.equal(p.images.length, 12);
    assert.equal(p.images[0], products[i].image);
    assert.equal(p.variantImageIndexes.length, 100);
    for (let j = 90; j < 100; j++) assert.equal(p.variantImageIndexes[j].length, 1);
    assert.equal(p.variantImageIndexes[1].length, 0);
  }
  assert.doesNotMatch(JSON.stringify(result), /internal-/);
});


test("durable private catalogue avoids repeated supplier requests, expires, and never overwrites complete with partial", async () => {
  const { shopPreviewScope, readOrRefreshShopPreview, SHOP_PREVIEW_FRESH_MS } = await import("../lib/shop-preview-catalog-snapshot.ts");
  let now = 100_000, sequence = 0, calls = 0;
  const rows = new Map();
  const bucket = {
    async get(key) { const row = rows.get(key); return row ? {etag:row.etag,size:row.body.length,text:async()=>row.body} : null; },
    async put(key, body, options) {
      assert.match(key,/^quarantine\/shop-preview-catalogue\/v1\/[a-f0-9]{64}\.json$/);
      assert.doesNotMatch(body,/secret-token/);
      const current = rows.get(key);
      if (options.onlyIf.etagMatches ? current?.etag !== options.onlyIf.etagMatches : !!current) return null;
      rows.set(key,{etag:String(++sequence),body});return {etag:String(sequence)};
    },
  };
  const scope = await shopPreviewScope(["secret-token", "shop"]);
  const scope2 = await shopPreviewScope(["different-token", "shop"]);
  assert.notEqual(scope,scope2);
  const products = Array.from({length:460},(_,i)=>({id:String(i),supplier:"Printify",title:"Produkt "+i,category:"Ostatné",description:"",variants:[],image:null,priceCents:null,live:false}));
  const load = async () => { calls++;return {products,complete:true}; };
  const opts={clock:()=>now};
  const first=await readOrRefreshShopPreview(bucket, scope, load, opts);
  assert.equal(first.source,"live");assert.equal(first.products.length,460);
  const second=await readOrRefreshShopPreview(bucket, scope, load, opts);
  assert.equal(second.source,"snapshot");assert.equal(second.products.length,460);assert.equal(calls,1);
  now+=6*60_000;
  const partial=async()=>({products:products.slice(0,10),complete:false});
  const warm=await readOrRefreshShopPreview(bucket,scope,partial,{...opts,maxAge:5*60_000});
  assert.equal(warm.products.length,460);assert.equal(warm.source,"snapshot");assert.equal(sequence,1);
  now+=SHOP_PREVIEW_FRESH_MS;
  const expired=await readOrRefreshShopPreview(bucket,scope,partial,opts);
  assert.equal(expired.complete,false);assert.equal(expired.products.length,10);assert.equal(sequence,1);
  assert.equal((await readOrRefreshShopPreview(bucket,scope2,load,opts)).source,"live");
  assert.equal(rows.size,2);
  const corrupted=[...rows.values()][0];corrupted.body="not json";
  assert.equal((await readOrRefreshShopPreview(bucket,scope,load,opts)).source,"live");
});

test("cached preview still checks link and applies current settings; warmer is gated",()=>{
 const route=readFileSync("app/api/shop-share-preview/route.ts","utf8");
 assert.ok(route.indexOf("const access = await readShopPreviewAccess")<route.indexOf("await readSharedSupplierShopCatalogue()"));
 assert.ok(route.indexOf("await readSharedSupplierShopCatalogue()")<route.lastIndexOf("await readShopPreviewAccess"));
 assert.match(route,/sharedShopProducts\(applyShopCatalog\(settings, products/);
 const helper=readFileSync("lib/private-supplier-products.ts","utf8");
 assert.match(helper,/if \(!\(await activeShopPreview\(db\)\)\) return/);
 assert.match(readFileSync("worker/index.ts","utf8"),/warmSharedSupplierShopCatalogue\(env.DB\)/);
});

test("transient supplier failure keeps the last independently verified source only, without renewing its age",async()=>{
 const {shopPreviewScope,readOrRefreshShopPreview,SHOP_PREVIEW_SOURCE_MAX_AGE_MS}=await import("../lib/shop-preview-catalog-snapshot.ts");
 const scope=await shopPreviewScope(["test"]);let now=1_000_000,etag=0,body=null;
 const bucket={async get(){return body?{etag:String(etag),size:body.length,text:async()=>body}:null},async put(_key,value,opts){if(opts.onlyIf.etagMatches&&opts.onlyIf.etagMatches!==String(etag))return null;body=value;etag++;return {etag:String(etag)}}};
 const product=(id,supplier)=>({id,supplier,title:id,description:"",category:"Ostatné",priceCents:null,image:null,variants:[],live:false});
 const rows=[...Array.from({length:479},(_,i)=>product(String(i),"Printify")),product("template","Printful")];
 const options={clock:()=>now,maxAge:0};
 const live=await readOrRefreshShopPreview(bucket,scope,async()=>({products:rows,complete:false,health:{Printify:"connected",Printful:"transient"}}),options);
 assert.equal(live.products.length,480);
 now+=5*60_000;
 const failure=()=>Promise.resolve({products:[product("new-template","Printful")],complete:false,health:{Printify:"transient",Printful:"connected"}});
 const retained=await readOrRefreshShopPreview(bucket,scope,failure,options);
 assert.equal(retained.products.length,480);assert.deepEqual(retained.staleSuppliers,["Printify"]);assert.equal(retained.complete,false);
 assert.ok(retained.products.some(p=>p.id==="new-template"));assert.ok(!retained.products.some(p=>p.id==="template"));
 now+=SHOP_PREVIEW_SOURCE_MAX_AGE_MS;
 const expired=await readOrRefreshShopPreview(bucket,scope,failure,options);assert.equal(expired.products.length,1);
 now+=1000;
 await readOrRefreshShopPreview(bucket,scope,async()=>({products:rows,complete:false,health:{Printify:"connected",Printful:"transient"}}),options);
 now+=1000;
 const denied=await readOrRefreshShopPreview(bucket,scope,async()=>({products:[],complete:false,health:{Printify:"excluded",Printful:"excluded"}}),options);
 assert.equal(denied.products.length,0);assert.deepEqual(denied.staleSuppliers,[]);
});

test("shared preview hides ambiguous variant labels, including truncation collisions",()=>{
  const p={id:"a".repeat(24),supplier:"Printify",title:"Test",category:"Domov",description:"",priceCents:1490,priceCurrency:"EUR",live:true,image:null,variants:[
    {id:"1",label:"M",available:true},{id:"2",label:"M",available:true},
    {id:"3",label:"L",available:true},{id:"4",label:"x".repeat(100)+"A",available:true},{id:"5",label:"x".repeat(100)+"B",available:true}
  ]};
  assert.deepEqual(sharedShopProducts([p])[0].variants,["L"]);
});

test("durable mockup snapshot and preview catalogue cover the full supplier caps", async () => {
  const rows = new Map();
  let etag = 0;
  const bucket = {
    async get(key) {
      const row = rows.get(key);
      return row ? { etag: row.etag, size: row.body.length, text: async () => row.body } : null;
    },
    async put(key, body, options) {
      const current = rows.get(key);
      if (options.onlyIf.etagMatches ? current?.etag !== options.onlyIf.etagMatches : !!current)
        return null;
      rows.set(key, { etag: String(++etag), body });
      return { etag: String(etag) };
    },
  };
  const id = (i) => i.toString(16).padStart(24, "0");
  const local = { get: async () => null, set: async () => {}, getCatalogue: async () => ({}) };
  const admin = durableShopPreviewMockups(bucket, local, true, () => 1_000_000);
  const updates = {};
  for (let i = 0; i < 1500; i++)
    updates[id(i)] = [
      {
        src: "https://images.printify.com/mockup/" + id(i) + "/12/123/front.jpg",
        variantIds: [12],
        isDefault: true,
        position: "front",
      },
    ];
  await admin.setCatalogue(8, updates);
  assert.equal(Object.keys(await admin.getCatalogue(8)).length, 1500);

  const { shopPreviewScope, readOrRefreshShopPreview, SHOP_PREVIEW_CATALOG_MAX_PRODUCTS } =
    await import("../lib/shop-preview-catalog-snapshot.ts");
  assert.equal(SHOP_PREVIEW_CATALOG_MAX_PRODUCTS, 1750);
  const products = Array.from({ length: 1750 }, (_, i) => ({
    id: String(i),
    supplier: i < 1500 ? "Printify" : "Printful",
    title: "Produkt " + i,
    category: "Ostatné",
    description: "",
    variants: [],
    image: null,
    priceCents: null,
    live: false,
  }));
  const scope = await shopPreviewScope(["token", "shop"]);
  let calls = 0;
  const load = async () => {
    calls++;
    return { products, complete: true };
  };
  assert.equal((await readOrRefreshShopPreview(bucket, scope, load, { clock: () => 2_000_000 })).products.length, 1750);
  const cached = await readOrRefreshShopPreview(bucket, scope, load, { clock: () => 2_000_001 });
  assert.equal(cached.source, "snapshot");
  assert.equal(cached.products.length, 1750);
  assert.equal(calls, 1);

  // The Admin photo warmer must reach the last batch of a 1,500-product catalogue.
  assert.match(readFileSync("app/api/admin/eshop/share-preview/mockups/route.ts", "utf8"), /offset > 1500/);
  assert.match(readFileSync("components/admin-shop-share-preview.tsx", "utf8"), /batch < 250/);
});
