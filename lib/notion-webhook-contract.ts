import notionSdk from "@notionhq/client";
const { verifyWebhookSignature } = notionSdk;

/** Official Notion SDK raw-body HMAC, event scope and metadata echo detection. */
export type NotionWebhookEvent = {
  id?: string;
  /** Provider event time; not evidence of the exact value of any property. */
  timestamp?: string;
  type?: string;
  subscription_id?: string;
  /** Signed provider input. Treat missing or malformed authors as ambiguous. */
  authors?: unknown;
  /** Sanitized complete author identities, retained for article echo suppression. */
  articleAuthors?: unknown;
  /** Internal inbox provenance, never set from a provider payload. */
  completeProperties?: true;
  entity?: { id?: string; type?: string; entity_type?: string };
  data?: { updated_properties?: string[] };
};

export type WebhookPageProperties = { properties?: Record<string, unknown> };
export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const EVENT_TYPES = new Set(["page.created", "page.properties_updated", "page.content_updated", "page.deleted"]);
type NotionBotAuthor = { id: string; type: "bot" };

/** Keep only complete bot-only candidates. Never filter/truncate an ambiguous
 * author or property list into an apparently safe self-authored event. */
export function notionWebhookBotAuthors(type: unknown, authors: unknown, properties: unknown): NotionBotAuthor[] | undefined {
  if (type !== "page.properties_updated" || !Array.isArray(authors) ||
      !authors.length || authors.length > 32 || !Array.isArray(properties) ||
      !properties.length || properties.length > 100) return undefined;
  for (const property of properties) {
    if (typeof property !== "string" || !property.length || property.length > 128) return undefined;
  }
  const clean: NotionBotAuthor[] = [];
  for (const author of authors) {
    if (!author || typeof author !== "object" || Array.isArray(author) ||
        author.type !== "bot" || typeof author.id !== "string" || !UUID.test(author.id)) return undefined;
    clean.push({ id: author.id.toLowerCase(), type: "bot" });
  }
  return clean;
}

/** Preserve author identities for content, creation and property events.
 * Do not change directory's stricter property-only echo contract. */
export function articleEventAuthors(authors:unknown):{id:string;type:"bot"|"person"}[]|undefined{
  if(!Array.isArray(authors)||!authors.length||authors.length>32)return undefined;
  const result:{id:string;type:"bot"|"person"}[]=[];
  for(const a of authors){
    if(!a||typeof a!=="object"||Array.isArray(a)||typeof a.id!=="string"||!UUID.test(a.id)||
       (a.type!=="bot"&&a.type!=="person"))return undefined;
    result.push({id:a.id.toLowerCase(),type:a.type});
  }
  return result;
}

const SYNC_ONLY = new Set([
  "Sync stav", "Sync chyba", "Sync hash", "Posledný sync",
  "Psipedia ID", "URL Psipedia",
]);

/** Preserve the existing app-facing API and strict missing-token rejection. */
export async function verifyNotionWebhook(body: string, signature: string | null, secret: string): Promise<boolean> {
  if (!secret) return false;
  return verifyWebhookSignature({ body, signature, verificationToken: secret });
}

export function sameSource(left: string | undefined, right: string | undefined) {
  if (!left || !right) return false;
  return left.replaceAll("-", "").toLowerCase() === right.replaceAll("-", "").toLowerCase();
}

/**
 * Notion supplies property IDs (not values), occasionally property names.
 * A metadata-only echo is not a human editorial change. If Notion omits the
 * changed-property list, each agenda must choose an explicit safe fallback;
 * mapped Directory field events defer instead of claiming a no-op succeeded.
 */
export function metadataOnlyChange(event: NotionWebhookEvent, page: WebhookPageProperties) {
  if (event.type !== "page.properties_updated" || !event.data?.updated_properties?.length) return false;
  const names = new Map<string, string>();
  for (const [name, raw] of Object.entries(page.properties ?? {})) {
    const id = raw && typeof raw === "object" ? (raw as { id?: unknown }).id : undefined;
    if (typeof id === "string") names.set(id, name);
    names.set(name, name);
  }
  return event.data.updated_properties.every(id => SYNC_ONLY.has(names.get(id) ?? ""));
}

