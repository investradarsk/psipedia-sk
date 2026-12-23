import {
  emptyShopTestRecords,
  parseShopTestRecords,
  type ShopTestRecords,
} from "./shop-private-test-records.ts";
export const MAX_TEST_RECORD_BYTES = 500_000;
export class TestRecordsConflict extends Error {}
export async function testRecordsOwnerKey(email: string) {
  const normal = email.trim().toLowerCase();
  if (!normal) throw Error("Chýba identita správcu.");
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normal));
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, "0")).join("");
}
export async function readShopTestRecords(
  db: D1Database,
  ownerKey: string,
): Promise<ShopTestRecords> {
  // No lazy DDL: missing reviewed migration fails closed.
  const row = await db
    .prepare("SELECT revision,payload_json FROM admin_shop_test_records WHERE owner_key=?")
    .bind(ownerKey)
    .first<{ revision: number; payload_json: string }>();
  if (!row) return emptyShopTestRecords();
  const data = parseShopTestRecords(JSON.parse(row.payload_json));
  if (data.revision !== row.revision || data.revision === 0)
    throw Error("Neplatná uložená verzia.");
  return data;
}
export async function saveShopTestRecords(
  db: D1Database,
  ownerKey: string,
  previous: number,
  next: ShopTestRecords,
): Promise<ShopTestRecords> {
  const data = parseShopTestRecords(next);
  if (data.revision !== previous + 1) throw Error("Neplatná verzia testu.");
  const payload = JSON.stringify(data);
  if (new TextEncoder().encode(payload).byteLength > MAX_TEST_RECORD_BYTES)
    throw Error("Testovacie záznamy sú príliš veľké.");
  const now = new Date().toISOString();
  const result =
    previous === 0
      ? await db
          .prepare(
            "INSERT OR IGNORE INTO admin_shop_test_records(owner_key,revision,payload_json,updated_at) VALUES(?,?,?,?)",
          )
          .bind(ownerKey, data.revision, payload, now)
          .run()
      : await db
          .prepare(
            "UPDATE admin_shop_test_records SET revision=?,payload_json=?,updated_at=? WHERE owner_key=? AND revision=?",
          )
          .bind(data.revision, payload, now, ownerKey, previous)
          .run();
  if (Number(result.meta?.changes) !== 1)
    throw new TestRecordsConflict("Testovacie záznamy sa zmenili. Obnov stránku.");
  return data;
}
