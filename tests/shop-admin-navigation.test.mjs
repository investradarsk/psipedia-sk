import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");

function panelIds() {
  const registry = read("lib/shop-admin-navigation.ts");
  return [...registry.matchAll(/id: "(eshop-[a-z-]+)"/g)].map((match) => match[1]);
}

test("admin shop contents lists every panel once with a description", () => {
  const ids = panelIds();
  assert.ok(ids.length >= 14, "expected the admin shop panels");
  assert.equal(new Set(ids).size, ids.length, "panel ids must be unique");
  const registry = read("lib/shop-admin-navigation.ts");
  assert.equal(
    (registry.match(/description: "/g) ?? []).length,
    ids.length,
    "every panel needs a description",
  );
  const page = read("app/admin/eshop/eshop-client.tsx");
  assert.match(page, /aria-label="Obsah správy e-shopu"/);
  assert.match(page, /SHOP_ADMIN_PANEL_GROUPS\.map/);
  assert.match(page, /href=\{`#\$\{panel\.id\}`\}/);
});

test("every contents link has a matching anchor on the page", () => {
  const sources =
    read("app/admin/eshop/eshop-client.tsx") + read("components/admin-shop-catalog-workspace.tsx");
  for (const id of panelIds()) {
    assert.match(sources, new RegExp(`id="${id}"`), `missing anchor #${id}`);
  }
});

test("admin shop tables scroll sideways on mobile instead of overflowing", () => {
  const tableCss = [
    "components/admin-shop-analytics.module.css",
    "components/admin-shop-margins.module.css",
    "components/admin-shop-print-readiness.module.css",
    "components/admin-shop-shipping.module.css",
  ];
  for (const path of tableCss) {
    const css = read(path);
    assert.match(css, /overflow-x:\s*auto/, `${path} table wrapper must scroll`);
    assert.match(css, /min-width:\s*\d+px/, `${path} table needs a readable minimum width`);
  }
  assert.match(read("components/admin-shop-analytics.tsx"), /styles\.tableWrap/);
});

test("management overview contains scoped counts and opens linked details directly", () => {
  const preview = read("components/admin-real-shop-preview.tsx");
  const workspace = read("components/admin-shop-catalog-workspace.tsx");
  const page = read("app/admin/eshop/eshop-client.tsx");
  assert.match(page, /supplierNavigation=\{supplierNavigation\}/);
  assert.match(workspace, /adminNavigation=\{supplierNavigation\}/);
  assert.ok(preview.indexOf("{adminNavigation}") < preview.indexOf("<AdminShopDemoOrders"));
  assert.match(preview, /target instanceof HTMLDetailsElement\) target\.open = true/);
  assert.match(preview, /aria-label="Prehľad súkromného e-shopu"/);
  assert.match(preview, /product\.priceCents == null/);
  assert.match(preview, /Potvrdiť vymazanie všetkých testov/);
});

test("admin shop opens a lightweight authenticated shell; preview and live diagnostics are isolated", () => {
  const shell = read("app/admin/eshop/page.tsx");
  const client = read("app/admin/eshop/eshop-client.tsx");
  const api = read("app/api/admin/eshop/workspace-data/route.ts");
  assert.match(shell, /await requireAdminPageUser\("\/admin\/eshop"\)/);
  assert.doesNotMatch(
    shell,
    /readPrivateSupplierProducts|readSharedSupplierShopCatalogue|readShopShippingSettings/,
  );
  assert.match(shell, /<AdminShopDeferredWorkspace/);
  assert.match(client, /getData<Preview>\("preview"/);
  assert.match(client, /getData<Diagnostics>\("diagnostics"/);
  assert.match(client, /onClick=\{\(\)\s*=>\s*void loadDiagnostics\(\)\}/);
  assert.match(api, /await getAdminApiUser\(\)/);
  assert.match(api, /readSharedSupplierShopCatalogue\(\)/);
  assert.match(api, /readPrivateSupplierProducts\(\{\s*enrichMockups:\s*false\s*\}\)/);
  assert.match(api, /private, no-store/);
  assert.doesNotMatch(api, /export async function (POST|PUT|PATCH|DELETE)/);
});
