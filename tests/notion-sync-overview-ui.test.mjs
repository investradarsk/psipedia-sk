import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

test("Notion audit page includes one shared read-only sync overview", async () => {
  const page = await readFile(new URL("../app/admin/nastroje/notion-audit/page.tsx", import.meta.url), "utf8");
  const component = await readFile(new URL("../components/admin-notion-sync-overview.tsx", import.meta.url), "utf8");
  assert.match(page, /<AdminNotionWorkspace initialTab="issues" \/>/);
  assert.doesNotMatch(component, /<AdminNotionDataQualityAudit \/>/);
  assert.match(component, /onClick=\{\(\) => void refresh\(\)\}/);
  assert.match(component, /credentials: "same-origin"/);
  assert.doesNotMatch(component, /runNotion|\bPOST\s*\(|\bPATCH\s*\(|method:\s*["\x27](POST|PATCH)["\x27]/);
});


test("read-only production preflight is shown without exposing config values or creating work", async () => {
  const endpoint = await readFile(new URL("../app/api/admin/notion-sync-overview/route.ts", import.meta.url), "utf8");
  const view = await readFile(new URL("../components/admin-notion-sync-overview.tsx", import.meta.url), "utf8");
  assert.match(endpoint, /notionSyncConfigurationPreflight/);
  assert.match(view, /read-only prednasadzovacia kontrola/);
  assert.match(view, /snapshot\.preflight\.map/);
  assert.match(view, /Neprezrádza tokeny/);
  assert.doesNotMatch(view, /NOTION_API_TOKEN|method:\s*["'](?:POST|PATCH)["']/);
});


test("Notion settings and audit resolve to the same three-tab workspace", async () => {
  const [settings, audit, ui] = await Promise.all([
    "../app/admin/nastavenia/notion/page.tsx",
    "../app/admin/nastroje/notion-audit/page.tsx",
    "../components/admin-notion-sync-overview.tsx",
  ].map(path => readFile(new URL(path, import.meta.url), "utf8")));
  assert.match(settings, /<AdminNotionWorkspace initialTab="fields" \/>/);
  assert.match(audit, /<AdminNotionWorkspace initialTab="issues" \/>/);
  for (const label of ["Stav synchronizácie", "Chyby a konflikty", "Nastavenia polí"]) {
    assert.ok(ui.includes(label), label);
  }
  assert.match(ui, /role="tablist"/);
  assert.match(ui, /aria-selected=\{tab === item\.value\}/);
  assert.match(ui, /tabIndex=\{focusedTab === item\.value \? 0 : -1\}/);
  assert.match(ui, /hidden=\{tab !== value\}/);
  assert.match(ui, /case "ArrowLeft"/);
  assert.match(ui, /case "ArrowRight"/);
  assert.match(ui, /<AdminNotionFieldSettings \/>/);
  assert.doesNotMatch(ui, /<AdminNotionManualTransfer \/>/);
  assert.doesNotMatch(ui, /<AdminNotionDataQualityAudit \/>/);
});


