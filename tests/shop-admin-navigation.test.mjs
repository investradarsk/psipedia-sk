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
  const page = read("app/admin/eshop/page.tsx");
  assert.match(page, /aria-label="Obsah správy e-shopu"/);
  assert.match(page, /SHOP_ADMIN_PANEL_GROUPS\.map/);
  assert.match(page, /href=\{`#\$\{panel\.id\}`\}/);
});

test("every contents link has a matching anchor on the page", () => {
  const sources =
    read("app/admin/eshop/page.tsx") + read("components/admin-shop-catalog-workspace.tsx");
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
