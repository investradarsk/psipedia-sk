import assert from "node:assert/strict";
import test from "node:test";
import { adminProfileEditorHref } from "../lib/admin-profile-editor-href.ts";

test("native profile editor links need no Notion mapping", () => {
  const expected = { breeds: "plemena", directory: "adresar", events: "podujatia", eshops: "recenzie/eshopy", organizations: "organizacie", adoptions: "adopcie", "help-cases": "pomoc", "lost-found": "stratene-najdene" };
  for (const [scope, path] of Object.entries(expected)) assert.equal(adminProfileEditorHref(scope, 7), "/admin/" + path + "/7");
  assert.equal(adminProfileEditorHref("directory:veterinari", 7), "/admin/adresar/7");
  for (const invalid of ["7", 0, -1, 1.5, Infinity, NaN, null]) assert.equal(adminProfileEditorHref("directory", invalid), null);
  assert.equal(adminProfileEditorHref("unknown", 7), null);
  assert.equal(adminProfileEditorHref("constructor", 7), null);
});
