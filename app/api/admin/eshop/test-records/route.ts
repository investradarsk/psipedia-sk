import { env } from "cloudflare:workers";
import { getAdminApiUser, requireAdminMutation, unauthorizedAdminResponse } from "@/lib/admin-auth";
import { applyShopTestMutation } from "@/lib/shop-private-test-records";
import {
  readShopTestRecords,
  saveShopTestRecords,
  testRecordsOwnerKey,
  TestRecordsConflict,
} from "@/lib/shop-private-test-store";
export const dynamic = "force-dynamic";
const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const LIMIT = 120_000;
function database() {
  const db = (env as unknown as { DB?: D1Database }).DB;
  if (!db) throw Error("Testovacie úložisko nie je dostupné.");
  return db;
}
async function bounded(request: Request) {
  if (!request.body || Number(request.headers.get("content-length")) > LIMIT) return null;
  const reader = request.body.getReader(),
    decoder = new TextDecoder();
  let raw = "",
    size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return raw + decoder.decode();
      size += value.byteLength;
      if (size > LIMIT) {
        void reader.cancel().catch(() => {});
        return null;
      }
      raw += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}
export async function GET() {
  const user = await getAdminApiUser();
  if (!user) return unauthorizedAdminResponse();
  try {
    return json(await readShopTestRecords(database(), await testRecordsOwnerKey(user.email)));
  } catch {
    return json({ error: "Testovacie úložisko zatiaľ nie je dostupné." }, 503);
  }
}
export async function PUT(request: Request) {
  const auth = await requireAdminMutation(request, { strictProvenance: true });
  if (auth.response || !auth.user) return auth.response ?? unauthorizedAdminResponse();
  try {
    const raw = await bounded(request);
    if (raw === null) return json({ error: "Príliš veľký alebo prázdny test." }, 413);
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return json({ error: "Neplatný test." }, 400);
    }
    const db = database(),
      key = await testRecordsOwnerKey(auth.user.email);
    const current = await readShopTestRecords(db, key);
    if (!body || body.revision !== current.revision)
      return json({ error: "Testovacie záznamy sa zmenili. Obnov stránku." }, 409);
    let next;
    try {
      next = applyShopTestMutation(current, body.change);
    } catch {
      return json({ error: "Neplatný testovací záznam alebo dosiahnutý limit." }, 400);
    }
    return json(await saveShopTestRecords(db, key, current.revision, next));
  } catch (error) {
    if (error instanceof TestRecordsConflict) return json({ error: error.message }, 409);
    return json({ error: "Testovacie záznamy sa nepodarilo uložiť." }, 503);
  }
}
