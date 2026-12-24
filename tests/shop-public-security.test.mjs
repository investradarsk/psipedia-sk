import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const list = (dir, filter) =>
  readdirSync(new URL(dir, root), { recursive: true })
    .filter(filter)
    .map((name) => `${dir}/${name}`);

const publicShopFiles = [
  ...list("components", (name) => name.startsWith("public-shop-") && name.endsWith(".tsx")),
  ...list("lib", (name) => name.startsWith("shop-public-") && name.endsWith(".ts")),
  ...list("app/obchod", (name) => name.endsWith(".tsx")),
];
const publicTexts = publicShopFiles.map(read).join("\n");

// Bezpečnosť a súkromie verejného obchodu pred spustením predaja:
// nič osobné sa neodosiela, košík/obľúbené/adresa zostávajú v prehliadači,
// admin API je len pre admina a v kóde nie sú secrety.
test("verejný obchod nič neodosiela na server ani tretím stranám", () => {
  for (const call of ["fetch(", "sendBeacon", "XMLHttpRequest", "WebSocket"]) {
    assert.ok(!publicTexts.includes(call), `nájdené odosielanie: ${call}`);
  }
  assert.ok(!/<form[^>]*\saction=/.test(publicTexts), "formulár s action");
  assert.ok(!publicTexts.includes("document.cookie"), "zápis cookies");
});

test("košík, obľúbené a návrh adresy zostávajú len v prehliadači", () => {
  assert.match(read("components/public-shop-cart.tsx"), /localStorage/);
  assert.match(read("components/public-shop-favorites.tsx"), /localStorage/);
  const account = read("components/public-shop-account.tsx");
  assert.match(account, /localStorage\.removeItem\(ADDRESS_STORAGE_KEY\)/);
  assert.match(account, /Vymazať uložený návrh adresy/);
});

test("admin API e-shopu je len pre admina a mutácie majú prísny pôvod", () => {
  const routes = list("app/api/admin/eshop", (name) => name.endsWith("route.ts"));
  assert.ok(routes.length >= 4, "chýbajú admin API trasy e-shopu");
  for (const route of routes) {
    const text = read(route);
    assert.match(text, /getAdminApiUser|requireAdminMutation/, route);
    assert.match(text, /unauthorizedAdminResponse/, route);
    if (/export async function (PUT|POST|DELETE|PATCH)/.test(text)) {
      assert.match(
        text,
        /requireAdminMutation\(\s*request,\s*\{\s*strictProvenance:\s*true\s*\}\s*\)/,
        route,
      );
    }
  }
});

test("v shop kóde nie sú natvrdo zapísané secrety", () => {
  const shopFiles = [
    ...publicShopFiles,
    ...list("lib", (name) => /^(shop-|printify-|printful-)/.test(name) && name.endsWith(".ts")),
    ...list("components", (name) => name.includes("shop") && name.endsWith(".tsx")),
  ];
  const secretPattern =
    /(api[_-]?key|token|secret|password)\s*[:=]\s*["'][A-Za-z0-9_\-./+]{16,}["']/i;
  for (const file of shopFiles) {
    assert.ok(!secretPattern.test(read(file)), `možný secret v ${file}`);
  }
});
