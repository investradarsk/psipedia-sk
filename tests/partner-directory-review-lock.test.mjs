import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("all directory partner grants activate the existing reviewed flag", () => {
  const lock=read("lib/partner-directory-review.ts");
  const sqlLock=read("lib/partner-directory-review-sql.ts");
  const owner=read("lib/partner-admin-store.ts");
  const moderation=read("lib/partner-new-profile-admin.ts");
  const claim=read("lib/partner-claims-admin.ts");
  assert.match(owner,/await ensurePartnerDirectoryReviewLock/);
  assert.match(claim,/await ensurePartnerOwnerMembershipAdmin/);
  assert.equal((moderation.match(/partnerDirectoryReviewLockStatement\(/g)??[]).length,2,
    "both create and link-existing moderation paths are protected");
  assert.match(lock,/setManagedDirectoryProfileReviewed\(/);
  assert.match(lock,/FROM directory_profile_review_state s/);
  assert.match(sqlLock,/INSERT INTO directory_profile_review_state/);
  assert.match(sqlLock,/m\.revoked_at IS NULL/);
  assert.match(sqlLock,/ON CONFLICT\(profile_id\) DO UPDATE SET/);
  assert.match(sqlLock,/WHERE p.id=\(\{CANONICAL_SQL\}\)/);
});

test("Admin identifies actual owner and cannot uncheck reviewed while partner access exists", () => {
  const owner=read("lib/partner-admin-store.ts");
  const page=read("app/admin/adresar/[id]/page.tsx");
  const editor=read("components/admin-directory-editor.tsx");
  const store=read("lib/directory-store.ts");
  const route=read("app/api/admin/directory/[id]/route.ts");
  assert.match(owner,/m\.revoked_at IS NULL/);
  assert.match(owner,/await decryptPii\(emailCiphertext/);
  assert.match(page,/getDirectoryPartnerOwnerAdmin/);
  assert.match(editor,/Tento profil spravuje partner/);
  assert.match(editor,/Záznam sa upravuje cez Admin a partnerský účet/);
  assert.match(editor,/disabled=\{reviewSaving \|\| Boolean\(partnerOwner\) \|\| partnerOwnershipUnavailable\}/);
  assert.match(store,/DIRECTORY_PARTNER_MANAGED_REVIEW_LOCK/);
  assert.match(store,/r\.directory_profile_id=directory_profiles\.id/);
  assert.match(route,/DIRECTORY_PARTNER_MANAGED_REVIEW_LOCK/);
  assert.match(route,/status: 409/);
});
