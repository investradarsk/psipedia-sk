import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");
test("all Help public, Admin and partner paths use the same four D1 owners", async () => {
  const sources = await Promise.all([
    read("lib/help-landing-store.ts"),
    read("lib/help-store.ts"),
    read("lib/help-organization-store.ts"),
    read("lib/adoption-store.ts"),
    read("lib/lost-found-dog-store.ts"),
    read("lib/partner-help-editor.ts"),
    read("lib/partner-profile-changes.ts"),
    read("lib/admin-notion-review-lock.ts"),
  ]);
  const [landing, help, organizations, adoptions, reports, partner, partnerProfiles, locks] = sources;
  const owners = ["help_cases", "help_organizations", "adoption_dogs", "lost_found_dog_reports"];
  for (const name of owners) {
    assert.ok(landing.includes(name), "landing must read D1 " + name);
  }
  assert.match(help, /FROM help_cases/);
  assert.match(organizations, /FROM help_organizations/);
  assert.match(adoptions, /FROM adoption_dogs/);
  assert.match(reports, /FROM lost_found_dog_reports/);
  for (const owner of ["help_cases", "adoption_dogs", "lost_found_dog_reports"])
    assert.ok(partner.includes('table: "' + owner + '"'), "partner must edit canonical " + owner);
  assert.ok(partnerProfiles.includes("FROM help_organizations"));
  assert.match(partner, /c\.status='APPROVED' AND a\.status='ACTIVE'/);
  assert.match(partner, /WHERE id=\? AND updated_at=\?/);
  assert.match(locks, /admin_entity_reviews/);
  assert.match(locks, /partner_help_claims/);
  assert.match(locks, /partner_memberships/);
});

test("all four Admin Help write handlers persist to D1 without a retired profile writeback", async () => {
  const cases = [
    ["app/api/admin/organizations/[id]/route.ts","updateOrganizationFromAdmin(","organizations"],
    ["app/api/admin/adoptions/[id]/route.ts","updateAdoptionFromAdmin(","adoptions"],
    ["app/api/admin/help/[id]/route.ts","updateManagedHelpCase(","help-cases"],
    ["app/api/admin/lost-found/[id]/route.ts","updateAdminDogReport(","lost-found"],
  ];
  for (const [path, writer] of cases) {
    const source = await read(path);
    const put = source.slice(source.indexOf("export async function PUT("));
    assert.ok(put.includes(writer),path+" must use its SQL editor");
    assert.ok(!put.includes("syncSavedNotionRecord({"),path+" must not invoke retired sync");
    const get = source.slice(source.indexOf("export async function GET("),
      source.indexOf("export async function PUT("));
    assert.ok(!get.includes("syncSavedNotionRecord({"),path+" GET must be read-only");
  }
});
