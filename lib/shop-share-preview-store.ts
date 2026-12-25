import { createOpaqueToken, hashOpaqueToken, isStoredTokenUsable } from "./resource-access.ts";

const scope = ["SHOP_PREVIEW", "catalog", "shop-preview-read"] as const;
const where = "resource_type=? AND subject_id=? AND purpose=?";
export const validShopPreviewToken = (token: unknown): token is string =>
  typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);
export const SHOP_SHARE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  "CDN-Cache-Control": "no-store",
  "Cloudflare-CDN-Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};

export async function activeShopPreview(db: D1Database, now = new Date()) {
  const row = await db
    .prepare(
      `SELECT expires_at AS expiresAt FROM resource_access_tokens WHERE ${where} AND used_at IS NULL AND revoked_at IS NULL AND expires_at>? ORDER BY expires_at DESC LIMIT 1`,
    )
    .bind(...scope, now.toISOString())
    .first<{ expiresAt: string }>();
  return row ? { expiresAt: row.expiresAt } : null;
}

export async function issueShopPreview(db: D1Database, now = new Date()) {
  const token = createOpaqueToken();
  const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
  // Batch is transactional; replacing a link revokes only links for this preview.
  const results = await db.batch([
    db
      .prepare(
        `UPDATE resource_access_tokens SET revoked_at=? WHERE ${where} AND revoked_at IS NULL`,
      )
      .bind(now.toISOString(), ...scope),
    db
      .prepare(
        "INSERT INTO resource_access_tokens (id,resource_type,subject_id,purpose,token_hash,expires_at,created_at) VALUES (?,?,?,?,?,?,?)",
      )
      .bind(
        crypto.randomUUID(),
        ...scope,
        await hashOpaqueToken(token),
        expiresAt,
        now.toISOString(),
      ),
  ]);
  if (results.some((r) => !r.success) || results[1]?.meta.changes !== 1)
    throw Error("Link creation failed");
  return { token, expiresAt };
}

export async function revokeShopPreview(db: D1Database, now = new Date()) {
  const result = await db
    .prepare(`UPDATE resource_access_tokens SET revoked_at=? WHERE ${where} AND revoked_at IS NULL`)
    .bind(now.toISOString(), ...scope)
    .run();
  if (!result.success) throw Error("Link revocation failed");
}

export async function readShopPreviewAccess(db: D1Database, token: unknown, now = new Date()) {
  if (!validShopPreviewToken(token)) return null;
  const row = await db
    .prepare(
      `SELECT expires_at AS expiresAt, used_at AS usedAt, revoked_at AS revokedAt FROM resource_access_tokens WHERE ${where} AND token_hash=? LIMIT 1`,
    )
    .bind(...scope, await hashOpaqueToken(token))
    .first<{ expiresAt: string; usedAt: string | null; revokedAt: string | null }>();
  return row && isStoredTokenUsable(row, now) ? { expiresAt: row.expiresAt } : null;
}
