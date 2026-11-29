import notionSdk from "@notionhq/client";
const { Client, LogLevel, isHTTPResponseError } = notionSdk;
import type { ImagesBindingLike } from "@/lib/private-media";

export type NotionSyncBindings = {
  profileAuthorityPreview?: import("./notion-profile-authority.ts").ProfileAuthorityBindings["profileAuthorityPreview"];
  NOTION_PROFILE_AUTHORITY_MODE?: string;
  NOTION_API_TOKEN?: string;
  BUCKET?: R2Bucket;
  IMAGES?: ImagesBindingLike;
};

export type NotionPage = {
  id: string;
  last_edited_time?: string;
  properties?: Record<string, unknown>;
};

type NotionQueryResponse = {
  results?: NotionPage[];
  has_more?: boolean;
  next_cursor?: string | null;
};

const NOTION_API_BASE = "https://api.notion.com/v1/";
const NOTION_VERSION = "2025-09-03";
const MAX_REMOTE_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_REMOTE_IMAGE_REDIRECTS = 3;
const REMOTE_IMAGE_EXTENSIONS = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["image/avif", "avif"],
]);

export function notionFlagEnabled(value: unknown) {
  return typeof value === "string" && (value === "1" || value.toLowerCase() === "true");
}

export function notionPropertyRecord(page: NotionPage, name: string) {
  const value = page.properties?.[name];
  return value && typeof value === "object" ? value as Record<string, unknown> : null;
}

export function notionRichTextPlainText(value: unknown) {
  if (!Array.isArray(value)) return "";
  return value.map((item) => {
    if (!item || typeof item !== "object") return "";
    const record = item as Record<string, unknown>;
    return typeof record.plain_text === "string" ? record.plain_text : "";
  }).join("").replace(/\s+/g, " ").trim();
}

export function notionTitleProperty(page: NotionPage, name: string) {
  return notionRichTextPlainText(notionPropertyRecord(page, name)?.title);
}

export function notionRichTextProperty(page: NotionPage, name: string) {
  return notionRichTextPlainText(notionPropertyRecord(page, name)?.rich_text);
}

export function notionUrlProperty(page: NotionPage, name: string) {
  const value = notionPropertyRecord(page, name)?.url;
  return typeof value === "string" ? value.trim() : "";
}

export function notionSelectProperty(page: NotionPage, name: string) {
  const select = notionPropertyRecord(page, name)?.select;
  return select && typeof select === "object" && typeof (select as Record<string, unknown>).name === "string"
    ? String((select as Record<string, unknown>).name)
    : "";
}

export function notionNumberProperty(page: NotionPage, name: string) {
  const value = notionPropertyRecord(page, name)?.number;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function notionDateStartProperty(page: NotionPage, name: string) {
  const value = notionPropertyRecord(page, name)?.date;
  if (!value || typeof value !== "object") return "";
  const start = (value as Record<string, unknown>).start;
  return typeof start === "string" ? start : "";
}

export function notionTextValue(value: string) {
  return { rich_text: value ? [{ type: "text", text: { content: value.slice(0, 1900) } }] : [] };
}

const NOTION_MAX_RETRIES = 4;
const NOTION_RETRY_BASE_MS = 250;
const NOTION_RETRY_MAX_MS = 8_000;
const NOTION_RETRY_AFTER_MAX_MS = 60_000;
const NOTION_MIN_REQUEST_GAP_MS = 350;
let nextNotionRequestSlot = 0;
let notionRateLimitedUntil = 0;

// Isolate-local pacing limits bursts when several sync sweeps share a Worker.
// Only numeric timestamps are shared across requests, never pending promises.
// Durable cross-isolate quotas still require separate operational monitoring.
async function paceNotionRequest(staged = false) {
  for (;;) {
    const now = Date.now();
    const reserved = Math.max(now, nextNotionRequestSlot, staged ? notionRateLimitedUntil : 0);
    nextNotionRequestSlot = reserved + NOTION_MIN_REQUEST_GAP_MS;
    await wait(reserved - now);
    // A 429 may have arrived while this request was already waiting.
    if (!staged || Date.now() >= notionRateLimitedUntil) return;
  }
}


export function notionRetryDelayMs(
  attempt: number,
  retryAfter: string | null = null,
  now = Date.now(),
) {
  const clean = retryAfter?.trim() ?? "";
  if (clean) {
    const seconds = Number(clean);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(NOTION_RETRY_AFTER_MAX_MS, Math.max(0, Math.round(seconds * 1_000)));
    }
    const timestamp = Date.parse(clean);
    if (Number.isFinite(timestamp)) {
      return Math.min(NOTION_RETRY_AFTER_MAX_MS, Math.max(0, timestamp - now));
    }
  }
  const exponent = Math.max(0, Math.trunc(attempt));
  return Math.min(NOTION_RETRY_MAX_MS, NOTION_RETRY_BASE_MS * (2 ** exponent));
}

export function notionRetryableStatus(status: number) {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504 || status === 529;
}

function wait(ms: number) {
  return ms > 0 ? new Promise<void>((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

/** One SDK-backed transport for all adapters that use notionRequest.
 * Keep the existing bounded retry policy for now, so adoption does not
 * change the behavior of historical article/directory/help writebacks.
 * The SDK itself does not retry here; otherwise retries would multiply.
 */
export async function notionRequest<T>(
  bindings: NotionSyncBindings,
  path: string,
  init: RequestInit = {},
  options: { retryTransient?: boolean; timeoutMs?: number } = {},
): Promise<T> {
  const token = bindings.NOTION_API_TOKEN?.trim();
  if (!token) throw new Error("NOTION_API_TOKEN nie je nakonfigurovaný.");

  // Only relative Notion API paths are accepted. Never forward absolute URLs,
  // caller-controlled hosts, user tokens or arbitrary request methods.
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("#")) {
    throw new Error("NOTION_SDK_UNSAFE_API_PATH");
  }
  const url = new URL(NOTION_API_BASE + path.slice(1));
  if (url.origin !== "https://api.notion.com" || !url.pathname.startsWith("/v1/")) {
    // Callers use /pages, /blocks and /data_sources, not /v1/... prefixes.
    // The base path below is set to https://api.notion.com/v1/.
    throw new Error("NOTION_SDK_UNSAFE_API_PATH");
  }
  const method = (init.method ?? "GET").toLowerCase();
  if(bindings.profileAuthorityPreview&&method!=="get"&&!(method==="post"&&path.split("/").length===4&&path.startsWith("/data_sources/")&&path.endsWith("/query")))throw Error("V3_PREVIEW_NOTION_WRITE_FORBIDDEN");
  if (method !== "get" && method !== "post" && method !== "patch" && method !== "delete") {
    throw new Error("NOTION_SDK_UNSUPPORTED_METHOD");
  }
  if (init.body !== undefined && typeof init.body !== "string") {
    throw new Error("NOTION_SDK_JSON_BODY_REQUIRED");
  }
  let body: Record<string, unknown> | undefined;
  if (typeof init.body === "string") {
    const parsed: unknown = JSON.parse(init.body);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("NOTION_SDK_JSON_OBJECT_REQUIRED");
    }
    body = parsed as Record<string, unknown>;
  }

  const client = new Client({
    auth: token,
    notionVersion: NOTION_VERSION,
    retry: false,
    ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
    logLevel: LogLevel.ERROR,
    logger: () => { /* do not log provider data, tokens or HTTP bodies */ },
  });
  const query: Record<string, string | string[]> = {};
  for (const [key, value] of url.searchParams) {
    const prior = query[key];
    query[key] = prior === undefined ? value
      : Array.isArray(prior) ? [...prior, value] : [prior, value];
  }
  const headers = Object.fromEntries(new Headers(init.headers).entries());
  // Authentication and Notion-Version remain owned by SDK runtime secrets.
  for (const key of Object.keys(headers)) {
    if (key === "authorization" || key === "notion-version") delete headers[key];
  }
  for (let attempt = 0; attempt <= NOTION_MAX_RETRIES; attempt += 1) {
    await paceNotionRequest(bindings.NOTION_PROFILE_AUTHORITY_MODE === "validated-text");
    try {
      return await client.request<Record<string, unknown>>({
        path: url.pathname.slice("/v1/".length),
        method,
        ...(url.search ? { query } : {}),
        ...(body ? { body } : {}),
        headers,
      }) as unknown as T;
    } catch (error) {
      if (!isHTTPResponseError(error)) throw error;
      if (bindings.NOTION_PROFILE_AUTHORITY_MODE === "validated-text" && error.status === 429) {
        const delay=notionRetryDelayMs(attempt,error.headers instanceof Headers?error.headers.get("retry-after"):null);
        notionRateLimitedUntil=Math.max(notionRateLimitedUntil,Date.now()+delay);
      }
      if (options.retryTransient !== false && attempt < NOTION_MAX_RETRIES && notionRetryableStatus(error.status)) {
        await wait(notionRetryDelayMs(attempt, error.headers.get("retry-after")));
        continue;
      }
      // Retain the existing error contract without exposing raw provider data.
      throw new Error(`Notion API ${error.status}: ${error.message.slice(0, 500)}`);
    }
  }
  throw new Error("Notion API retry limit bol vyčerpaný.");
}

export async function listReadyNotionPages(
  bindings: NotionSyncBindings,
  dataSourceId: string,
  maxItems = 100,
) {
  const id = dataSourceId.trim();
  if (!id) throw new Error("Notion data-source ID nie je nakonfigurované.");

  const results: NotionPage[] = [];
  let cursor: string | null = null;
  do {
    const pageSize = Math.min(100, maxItems - results.length);
    const response = await notionRequest<NotionQueryResponse>(
      bindings,
      `/data_sources/${encodeURIComponent(id)}/query`,
      {
        method: "POST",
        body: JSON.stringify({
          filter: { property: "Stav", select: { equals: "Ready" } },
          sorts: [{ timestamp: "last_edited_time", direction: "descending" }],
          page_size: pageSize,
          ...(cursor ? { start_cursor: cursor } : {}),
        }),
      },
    );
    results.push(...(response.results ?? []));
    cursor = response.has_more && response.next_cursor ? response.next_cursor : null;
  } while (cursor && results.length < maxItems);

  return results.slice(0, maxItems);
}

export async function updateNotionSyncState(
  bindings: NotionSyncBindings,
  pageId: string,
  values: {
    state: "Synchronizované" | "Chyba" | "Čaká na sync";
    psipediaId?: number;
    error?: string;
    syncedAt?: string;
    extraProperties?: Record<string, unknown>;
  },
) {
  const properties: Record<string, unknown> = {
    "Sync stav": { select: { name: values.state } },
    "Sync chyba": notionTextValue(values.error ?? ""),
    ...(values.extraProperties ?? {}),
  };
  if (values.psipediaId) properties["Psipedia ID"] = notionTextValue(String(values.psipediaId));
  if (values.syncedAt) properties["Posledný sync"] = { date: { start: values.syncedAt } };

  await notionRequest(
    bindings,
    `/pages/${encodeURIComponent(pageId)}`,
    { method: "PATCH", body: JSON.stringify({ properties }) },
  );
}

export async function sha256Bytes(bytes: Uint8Array) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function sha256Text(value: string) {
  return sha256Bytes(new TextEncoder().encode(value));
}

export function safeRemoteImageUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Hlavný obrázok URL nie je platná webová adresa.");
  }

  if (url.protocol !== "https:") {
    throw new Error("Hlavný obrázok musí používať HTTPS adresu.");
  }
  if (url.username || url.password || (url.port && url.port !== "443")) {
    throw new Error("Hlavný obrázok URL obsahuje nepovolené prihlasovacie údaje alebo port.");
  }

  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  const isIpv4 = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname);
  const isIpv6 = hostname.includes(":");
  if (
    !hostname
    || hostname === "localhost"
    || hostname.endsWith(".localhost")
    || hostname.endsWith(".local")
    || hostname.endsWith(".internal")
    || isIpv4
    || isIpv6
  ) {
    throw new Error("Hlavný obrázok URL musí smerovať na verejnú HTTPS doménu.");
  }

  return url;
}

function detectedRemoteImageType(bytes: Uint8Array) {
  const decoder = new TextDecoder();
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes.length >= 8
    && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, index) => bytes[index] === byte)
  ) return "image/png";
  if (
    bytes.length >= 12
    && decoder.decode(bytes.slice(0, 4)) === "RIFF"
    && decoder.decode(bytes.slice(8, 12)) === "WEBP"
  ) return "image/webp";
  if (bytes.length >= 16 && decoder.decode(bytes.slice(4, 8)) === "ftyp") {
    const brands = decoder.decode(bytes.slice(8, Math.min(bytes.length, 40)));
    if (brands.includes("avif") || brands.includes("avis")) return "image/avif";
  }
  return null;
}

async function readRemoteImageBody(response: Response) {
  if (!response.body) throw new Error("Zdroj hlavného obrázka nevrátil dáta.");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value?.byteLength) continue;
      total += value.byteLength;
      if (total > MAX_REMOTE_IMAGE_BYTES) {
        await reader.cancel();
        throw new Error("Hlavný obrázok môže mať najviac 8 MB.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function downloadRemoteImage(sourceUrl: string) {
  let url = safeRemoteImageUrl(sourceUrl);

  for (let redirectCount = 0; redirectCount <= MAX_REMOTE_IMAGE_REDIRECTS; redirectCount += 1) {
    const response = await fetch(url.toString(), {
      redirect: "manual",
      headers: {
        Accept: "image/avif,image/webp,image/png,image/jpeg",
        "User-Agent": "PsipediaNotionSync/1.0 (+https://psipedia.sk/kontakt)",
        "Api-User-Agent": "PsipediaNotionSync/1.0 (+https://psipedia.sk/kontakt)",
      },
    });

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      if (redirectCount >= MAX_REMOTE_IMAGE_REDIRECTS) {
        throw new Error("Hlavný obrázok má príliš veľa presmerovaní.");
      }
      const location = response.headers.get("location");
      if (!location) throw new Error("Presmerovanie hlavného obrázka nemá cieľovú adresu.");
      url = safeRemoteImageUrl(new URL(location, url).toString());
      continue;
    }

    if (!response.ok) {
      throw new Error(`Hlavný obrázok sa nepodarilo stiahnuť (HTTP ${response.status}).`);
    }

    const declaredLength = Number(response.headers.get("content-length") || "0");
    if (Number.isFinite(declaredLength) && declaredLength > MAX_REMOTE_IMAGE_BYTES) {
      throw new Error("Hlavný obrázok môže mať najviac 8 MB.");
    }

    const bytes = await readRemoteImageBody(response);
    const contentType = detectedRemoteImageType(bytes);
    const extension = contentType ? REMOTE_IMAGE_EXTENSIONS.get(contentType) : null;
    if (!contentType || !extension) {
      throw new Error("Hlavný obrázok musí byť JPG, PNG, WebP alebo AVIF.");
    }
    return {
      bytes,
      contentType,
      extension,
      contentHash: await sha256Bytes(bytes),
      finalUrl: url.toString(),
    };
  }

  throw new Error("Hlavný obrázok sa nepodarilo stiahnuť.");
}


export async function optimizeRemoteImageForStorage(
  bindings: Pick<NotionSyncBindings, "IMAGES">,
  remote: Awaited<ReturnType<typeof downloadRemoteImage>>,
) {
  const images = bindings.IMAGES;
  if (!images) {
    return {
      bytes: remote.bytes,
      contentType: remote.contentType,
      extension: remote.extension,
      optimized: false,
    };
  }

  try {
    const source = new Blob([remote.bytes.slice().buffer], { type: remote.contentType }).stream();
    const transformed = await images.input(source)
      .transform({ width: 2000, height: 2000, fit: "scale-down", metadata: "none" })
      .output({ format: "image/webp", quality: 82, anim: false });
    const response = await transformed.response();
    if (!response.ok) throw new Error("Image transformation failed");
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!bytes.byteLength || bytes.byteLength > MAX_REMOTE_IMAGE_BYTES) {
      throw new Error("Optimized image is invalid");
    }
    return {
      bytes,
      contentType: "image/webp",
      extension: "webp",
      optimized: true,
    };
  } catch (error) {
    console.error(JSON.stringify({
      event: "remote_image_optimization_fallback",
      error: error instanceof Error ? error.message : String(error),
    }));
    return {
      bytes: remote.bytes,
      contentType: remote.contentType,
      extension: remote.extension,
      optimized: false,
    };
  }
}

export type PreparedNotionImage = {
  imageUrl: string | null;
  imageKey: string | null;
  uploadedKey: string | null;
  replacedKeys: string[];
  sourceContentHash: string | null;
  sourceUrl: string | null;
};

export async function prepareNotionMainImage(args: {
  bindings: NotionSyncBindings;
  sourceUrl: string;
  sourcePageUrl?: string;
  altText?: string;
  folder: "articles" | "breeds" | "events" | "directory" | "help" | "adoptions" | "eshops" | "lost-found";
  existingImageUrl?: string | null;
  existingImageKey?: string | null;
  /** Stable identity of a verified Notion Files entry (not the signed download URL). */
  notionFileIdentity?: string;
}): Promise<PreparedNotionImage> {
  const sourceUrl = args.sourceUrl.trim();
  if (!sourceUrl) {
    return {
      imageUrl: args.existingImageUrl ?? null,
      imageKey: args.existingImageKey ?? null,
      uploadedKey: null,
      replacedKeys: [],
      sourceContentHash: null,
      sourceUrl: null,
    };
  }

  const bucket = args.bindings.BUCKET;
  if (!bucket) {
    throw new Error("Cloudflare R2 úložisko nie je pripojené; hlavný obrázok sa nedá synchronizovať.");
  }

  const sourceFingerprint = await sha256Text(sourceUrl);
  const notionFileIdentityHash=args.notionFileIdentity?await sha256Text(args.notionFileIdentity):undefined;
  if (args.existingImageKey) {
    const currentObject = await bucket.head(args.existingImageKey);
    const metadata = currentObject?.customMetadata;
    if (metadata?.sourceUrlHash === sourceFingerprint || metadata?.notionSourceHash === sourceFingerprint || (notionFileIdentityHash&&metadata?.notionFileIdentityHash===notionFileIdentityHash)) {
      return {
        imageUrl: args.existingImageUrl || `/media/${args.existingImageKey}`,
        imageKey: args.existingImageKey,
        uploadedKey: null,
        replacedKeys: [],
        sourceContentHash: metadata?.sourceContentHash ?? null,
        sourceUrl,
      };
    }
  }

  const remote = await downloadRemoteImage(sourceUrl);
  const stored = await optimizeRemoteImageForStorage(args.bindings, remote);
  const key = `${args.folder}/${new Date().getUTCFullYear()}/${crypto.randomUUID()}.${stored.extension}`;
  const imageUrl = `/media/${key}`;

  await bucket.put(key, stored.bytes, {
    httpMetadata: {
      contentType: stored.contentType,
      cacheControl: "public, max-age=31536000, immutable",
    },
    customMetadata: {
      source: "notion-sync",
      notionSourceHash: sourceFingerprint,
      ...(notionFileIdentityHash?{notionFileIdentityHash}:{}),
      sourceUrlHash: sourceFingerprint,
      sourceContentHash: remote.contentHash,
      notionSourceUrl: sourceUrl.slice(0, 400),
      imageSourceUrl: (args.sourcePageUrl ?? "").slice(0, 400),
      altText: (args.altText ?? "").slice(0, 250),
      optimized: stored.optimized ? "1" : "0",
    },
  });

  return {
    imageUrl,
    imageKey: key,
    uploadedKey: key,
    replacedKeys: args.existingImageKey && args.existingImageKey !== key ? [args.existingImageKey] : [],
    sourceContentHash: remote.contentHash,
    sourceUrl,
  };
}

export async function cleanupNotionImageKeys(
  bucket: R2Bucket | undefined,
  keys: Array<string | null | undefined>,
) {
  if (!bucket) return;
  const unique = [...new Set(keys.filter((value): value is string => Boolean(value)))];
  await Promise.all(unique.map((key) => bucket.delete(key).catch(() => undefined)));
}

/**
 * D1 can commit even when its response is lost. Only delete a newly uploaded
 * R2 object when a successful canonical query proves it is not referenced.
 * A failed verification intentionally leaves an orphan for later recovery.
 */
export async function cleanupUnreferencedNotionUpload(
  database: D1Database,
  bucket: R2Bucket | undefined,
  uploadedKey: string | null | undefined,
) {
  if (!uploadedKey) return;
  try {
    const referenced = await database.prepare(
      "SELECT 1 AS used FROM directory_profiles WHERE image_key = ? LIMIT 1",
    ).bind(uploadedKey).first<{ used: number }>();
    if (!referenced) await cleanupNotionImageKeys(bucket, [uploadedKey]);
  } catch {
    // Unknown D1 state: never assume a failed response means a failed commit.
  }
}
