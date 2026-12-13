import { env } from "cloudflare:workers";
import { getManagedArticleById, type ManagedArticle } from "@/lib/article-store";
import { legacyArticleBlocks } from "@/lib/article-blocks";

export const authorizationHeaders = {
  "Cache-Control": "private, no-store",
  "CDN-Cache-Control": "no-store",
  "Cloudflare-CDN-Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};

export function authorizationDatabase() {
  const db = (env as unknown as { DB?: D1Database }).DB;
  if (!db) throw new Error("AUTHORIZATION_DATABASE_UNAVAILABLE");
  return db;
}

export type AuthorizationStatus = "pending" | "approved" | "changes_requested" | "revoked";
type ReviewRow = {
  id: number;
  article_id: number;
  article_version: string;
  status: AuthorizationStatus;
  created_at: string;
  expires_at: string;
  responded_at: string | null;
  feedback: string;
};

const rowFields = "id, article_id, article_version, status, created_at, expires_at, responded_at, feedback";
export function validAuthorizationToken(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}
function hex(bytes: Uint8Array) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
async function tokenHash(token: string) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))));
}
export function authorizationArticle(article: ManagedArticle) {
  return {
    title: article.title, excerpt: article.excerpt, category: article.category,
    author: article.author, image: article.image, imageAlt: article.imageAlt,
    imageCaption: article.imageCaption, imageCredit: article.imageCredit,
    imageCreditUrl: article.imageCreditUrl, detailImageDisplay: article.detailImageDisplay,
    introRichText: article.introRichText, takeaway: article.takeaway,
    takeawayRichText: article.takeawayRichText,
    blocks: article.blocks?.length ? article.blocks : legacyArticleBlocks(article.sections, article.sources),
  };
}
export type AuthorizationArticle = ReturnType<typeof authorizationArticle>;
export type AuthorizationReceipt = {
  id: number; status: AuthorizationStatus | "expired" | "stale";
  createdAt: string; expiresAt: string; respondedAt: string | null; feedback: string;
};
function receipt(row: ReviewRow, article: ManagedArticle): AuthorizationReceipt {
  const status = row.status === "revoked" ? "revoked" :
    article.status !== "draft" || row.article_version !== article.updatedAt ? "stale" :
    row.status === "pending" && row.expires_at <= new Date().toISOString() ? "expired" : row.status;
  return { id: row.id, status, createdAt: row.created_at, expiresAt: row.expires_at,
    respondedAt: row.responded_at, feedback: row.feedback };
}
export async function listArticleAuthorizations(id: number) {
  const article = await getManagedArticleById(id);
  if (!article) return null;
  const db = authorizationDatabase();
  const result = await db.prepare("SELECT " + rowFields + " FROM article_authorizations WHERE article_id=? ORDER BY id DESC LIMIT 20").bind(id).all<ReviewRow>();
  if (!result.success) throw new Error("AUTHORIZATION_READ_FAILED");
  return result.results.map(row => receipt(row, article));
}
export async function createArticleAuthorization(id: number) {
  const article = await getManagedArticleById(id);
  if (!article || article.status !== "draft") return null;
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await tokenHash(token);
  const now = new Date();
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + 14 * 86400000).toISOString();
  const db = authorizationDatabase();
  const versionGuard = "EXISTS (SELECT 1 FROM managed_articles WHERE id=? AND updated_at=? AND status='draft')";
  const results = await db.batch([
    db.prepare("UPDATE article_authorizations SET status='revoked' WHERE article_id=? AND status='pending' AND " + versionGuard).bind(id, id, article.updatedAt),
    db.prepare("INSERT INTO article_authorizations (article_id,token_hash,article_version,created_at,expires_at) SELECT ?,?,?,?,? WHERE " + versionGuard)
      .bind(id, hash, article.updatedAt, createdAt, expiresAt, id, article.updatedAt),
  ]);
  if (results.some(r => !r.success) || results[1]?.meta.changes !== 1) return null;
  return { url: "https://psipedia.sk/autorizacia#" + token, expiresAt };
}
export async function revokeArticleAuthorization(articleId: number, id: number) {
  const result = await authorizationDatabase().prepare(
    "UPDATE article_authorizations SET status='revoked' WHERE article_id=? AND id=? AND status='pending'"
  ).bind(articleId, id).run();
  return result.success && result.meta.changes === 1;
}
async function lookup(token: string) {
  return authorizationDatabase().prepare("SELECT " + rowFields + " FROM article_authorizations WHERE token_hash=?")
    .bind(await tokenHash(token)).first<ReviewRow>();
}
export async function readArticleAuthorization(token: string) {
  const row = await lookup(token);
  if (!row || row.status === "revoked" || row.expires_at <= new Date().toISOString()) return null;
  const article = await getManagedArticleById(row.article_id);
  if (!article || article.status !== "draft" || row.article_version !== article.updatedAt) return null;
  return { article: authorizationArticle(article), status: row.status };
}
export async function respondToArticleAuthorization(token: string, decision: "approved" | "changes_requested", feedback: string) {
  const now = new Date().toISOString();
  // One decision only, on the exact saved draft version, with the expiry check
  // in the same SQL statement as the write. Never modifies managed_articles.
  const result = await authorizationDatabase().prepare(
    "UPDATE article_authorizations SET status=?,feedback=?,responded_at=? WHERE token_hash=? AND status='pending' AND expires_at>? AND EXISTS (SELECT 1 FROM managed_articles a WHERE a.id=article_authorizations.article_id AND a.updated_at=article_authorizations.article_version AND a.status='draft')"
  ).bind(decision, feedback, now, await tokenHash(token), now).run();
  return result.success && result.meta.changes === 1;
}
