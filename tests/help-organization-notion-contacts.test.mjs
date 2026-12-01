import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("Public organization email accepts plain text without format enforcement", () => {
  const code=read("lib/help-organization-admin-input.ts");
  const email=code.split("function nullableEmail(")[1].split("function nullableImageKey(")[0];
  assert.match(email,/return nullableString\(object, "publicEmail", "Verejný e-mail", 320\)/);
  assert.doesNotMatch(email,/Nemá platný formát|nemá platný formát|@.*@/);
});

test("Organization editor writes through the local canonical store, without Notion writeback", () => {
  const route=read("app/api/admin/organizations/[id]/route.ts");
  assert.match(route,/await updateOrganizationFromAdmin\(id, body\.payload, user\.email, expectedUpdatedAt,/);
  assert.doesNotMatch(route,/notion-targeted-admin-save|queueHelpNotionAdminChange|notion-events-help-sync/);
});
