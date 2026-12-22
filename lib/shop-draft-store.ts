import { env } from "cloudflare:workers";
import { INITIAL_SHOP_DRAFTS, SHOP_DRAFT_KEY, validateShopDrafts } from "./shop-draft-catalog";

export class ShopDraftConflict extends Error {}
function bucket() {
  const store = (env as unknown as { BUCKET?: R2Bucket }).BUCKET;
  if (!store) throw new Error("Súkromný katalóg je nedostupný.");
  return store;
}

export async function readShopDrafts() {
  const object = await bucket().get(SHOP_DRAFT_KEY);
  if (!object) return { drafts: INITIAL_SHOP_DRAFTS, revision: null };
  return { drafts: validateShopDrafts(await object.json()), revision: object.etag };
}

export async function writeShopDrafts(input: unknown, revision: unknown) {
  const drafts = validateShopDrafts(input);
  if (revision !== null && (typeof revision !== "string" || !/^[a-f0-9]{32,64}$/i.test(revision))) {
    throw new Error("Neplatná verzia katalógu.");
  }
  // An existing catalogue cannot be replaced by a stale session.
  const onlyIf = revision === null ? { etagDoesNotMatch: "*" } : { etagMatches: revision };
  const saved = await bucket().put(SHOP_DRAFT_KEY, JSON.stringify(drafts), {
    onlyIf,
    httpMetadata: { contentType: "application/json", cacheControl: "private, no-store" },
  });
  if (!saved)
    throw new ShopDraftConflict("Katalóg bol zmenený. Obnov stránku pred ďalším uložením.");
  return { drafts, revision: saved.etag };
}
