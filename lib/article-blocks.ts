import { isInternalArticleInstructionText, isNotionOnlySocialDraftHeading, isPhotoAttributionHeading, isPrivateEditorialArticleHeading, stripArticleUrlPlaceholder } from "@/lib/public-editorial-guard";
import type { ArticleSection, ArticleSource } from "@/lib/content";
import {
  editorialRichTextPlainText,
  legacyRichTextToDocument,
  normalizeEditorialRichText,
  type EditorialRichTextDocument,
  type EditorialRichTextInline,
} from "@/lib/editorial-content";
import { normalizeEditorialExternalVideo, type EditorialVideoProvider } from "@/lib/editorial-video";
import {
  getArticlePromoTarget,
  isArticlePromoKey,
  normalizeArticlePromoVariant,
  type ArticlePromoKey,
  type ArticlePromoVariant,
} from "@/lib/article-promo";

export type ArticleBlockImage = {
  url: string;
  imageKey?: string | null;
  alt: string;
  caption?: string;
  credit?: string;
  size?: ArticleImageSize;
  widthPercent?: 25 | 50 | 75 | 100;
  alignment?: ArticleTextAlignment;
};

export type ArticleImageSize = "normal" | "wide";
export type ArticleTextAlignment = "left" | "center" | "right";

export type ArticleBlock =
  | { id: string; type: "text"; content: string; richText?: EditorialRichTextDocument; alignment?: ArticleTextAlignment }
  | { id: string; type: "h2" | "h3"; text: string; richText?: EditorialRichTextDocument }
  | ({ id: string; type: "image" } & ArticleBlockImage)
  | { id: string; type: "gallery"; images: ArticleBlockImage[] }
  | { id: string; type: "bullet-list" | "numbered-list"; items: string[] }
  | { id: string; type: "tip" | "warning"; content: string; richText?: EditorialRichTextDocument }
  | { id: string; type: "quote"; content: string; richText?: EditorialRichTextDocument; attribution?: string }
  | { id: string; type: "table"; headers: string[]; rows: string[][] }
  | { id: string; type: "source"; label: string; url: string; accessedAt?: string; note?: string }
  | { id: string; type: "related"; title: string; href: string; description?: string }
  | { id: string; type: "breed-banner"; breedId: number; title: string; href: string; image: string }
  | { id: string; type: "psipedia-promo"; promoKey: ArticlePromoKey; variant: ArticlePromoVariant }
  | { id: string; type: "cta"; text: string; buttonText: string; url: string; newTab: boolean; sponsored: boolean }
  | { id: string; type: "embed"; url: string; title?: string; caption?: string; provider?: EditorialVideoProvider; videoId?: string };

export const articleBlockLabels: Record<ArticleBlock["type"], string> = {
  text: "Text",
  h2: "Nadpis H2",
  h3: "Nadpis H3",
  image: "Obrázok",
  gallery: "Galéria",
  "bullet-list": "Odrážkový zoznam",
  "numbered-list": "Číslovaný zoznam",
  tip: "Tip z praxe",
  warning: "Dôležité upozornenie",
  quote: "Citát",
  table: "Tabuľka",
  source: "Zdroj",
  related: "Súvisiaci článok",
  "psipedia-promo": "Promo Psipedie",
  "breed-banner": "Plemeno",
  cta: "CTA",
  embed: "Video / embed",
};

export function createArticleBlock(type: ArticleBlock["type"], id = crypto.randomUUID()): ArticleBlock {
  if (type === "text") return { id, type, content: "", alignment: "left" };
  if (type === "h2" || type === "h3") return { id, type, text: "" };
  if (type === "image") return { id, type, url: "", imageKey: null, alt: "", caption: "", credit: "", size: "normal" };
  if (type === "gallery") return { id, type, images: [] };
  if (type === "bullet-list" || type === "numbered-list") return { id, type, items: [""] };
  if (type === "tip" || type === "warning") return { id, type, content: "" };
  if (type === "quote") return { id, type, content: "", attribution: "" };
  if (type === "table") return { id, type, headers: ["Stĺpec 1", "Stĺpec 2"], rows: [["", ""]] };
  if (type === "source") return { id, type, label: "", url: "", note: "" };
  if (type === "related") return { id, type, title: "", href: "", description: "" };
  if (type === "breed-banner") return { id, type, breedId: 0, title: "", href: "", image: "" };
  if (type === "psipedia-promo") return { id, type, promoKey: "veterinari", variant: "auto" };
  if (type === "cta") return { id, type, text: "", buttonText: "Pozrieť produkt", url: "", newTab: true, sponsored: false };
  return { id, type: "embed", url: "", title: "", caption: "" };
}

export function legacyArticleBlocks(
  sections: ArticleSection[],
  sources: ArticleSource[],
): ArticleBlock[] {
  const blocks: ArticleBlock[] = [];
  (Array.isArray(sections) ? sections : []).forEach((section, sectionIndex) => {
    if (!section || typeof section !== "object") return;
    if (section.heading) blocks.push({ id: `legacy-h2-${sectionIndex}`, type: "h2", text: section.heading });
    (Array.isArray(section.paragraphs) ? section.paragraphs : []).forEach((paragraph, paragraphIndex) => {
      blocks.push({ id: `legacy-text-${sectionIndex}-${paragraphIndex}`, type: "text", content: paragraph });
    });
    if (Array.isArray(section.bullets) && section.bullets.length) {
      blocks.push({ id: `legacy-list-${sectionIndex}`, type: "bullet-list", items: section.bullets });
    }
    if (section.tip) blocks.push({ id: `legacy-tip-${sectionIndex}`, type: "tip", content: section.tip });
  });
  (Array.isArray(sources) ? sources : []).forEach((source, index) => {
    if (source && typeof source === "object") {
      blocks.push({ id: `legacy-source-${index}`, type: "source", ...source });
    }
  });
  return blocks;
}

function safeText(value: unknown, max = 20_000) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function safeId(value: unknown, index: number) {
  const id = safeText(value, 100);
  return id || `block-${index + 1}`;
}

function safeUrl(value: unknown, allowInternal = false) {
  const url = safeText(value, 2_000);
  if (allowInternal && url.startsWith("/")) return url;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? url : "";
  } catch {
    return "";
  }
}

function safeAlignment(value: unknown): ArticleTextAlignment {
  return value === "center" || value === "right" ? value : "left";
}

function safeImageSize(value: unknown): ArticleImageSize {
  return value === "wide" ? "wide" : "normal";
}

function safeImage(value: unknown): ArticleBlockImage | null {
  if (!value || typeof value !== "object") return null;
  const image = value as Partial<ArticleBlockImage>;
  const url = safeText(image.url, 2_000);
  if (!url || (!url.startsWith("/media/") && !url.startsWith("/images/") && !/^https:\/\//i.test(url))) return null;
  return {
    url,
    imageKey: safeText(image.imageKey, 500) || null,
    alt: safeText(image.alt, 300),
    caption: safeText(image.caption, 500) || undefined,
    credit: safeText(image.credit, 500) || undefined,
    size: safeImageSize(image.size),
    ...([25, 50, 75, 100].includes(Number(image.widthPercent)) && typeof image.widthPercent === "number" ? { widthPercent: image.widthPercent } : {}),
    ...(image.alignment === "left" || image.alignment === "center" || image.alignment === "right" ? { alignment: image.alignment } : {}),
  };
}

export function normalizeArticleBlocks(value: unknown): ArticleBlock[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 250).flatMap((raw, index): ArticleBlock[] => {
    if (!raw || typeof raw !== "object") return [];
    const block = raw as Record<string, unknown>;
    const id = safeId(block.id, index);
    const type = safeText(block.type, 30) as ArticleBlock["type"];
    if (type === "text") {
      const suppliedRichText = normalizeEditorialRichText(block.richText);
      const legacyContent = safeText(block.content);
      const richText = suppliedRichText ?? legacyRichTextToDocument(legacyContent);
      const content = legacyContent || editorialRichTextPlainText(richText);
      return [{ id, type, content, richText, alignment: safeAlignment(block.alignment) }];
    }
    if (type === "h2" || type === "h3") {
      const richText = normalizeEditorialRichText(block.richText);
      const heading = richText?.content[0];
      const text = safeText(block.text, 300);
      const compatible = richText?.content.length === 1 && heading?.type === "heading" && heading.level === (type === "h2" ? 2 : 3)
        && heading.content.map(node => node.type === "text" ? node.text : "\n").join("").trim() === text;
      return [{ id, type, text, ...(compatible && richText ? { richText } : {}) }];
    }
    if (type === "image") {
      const image = safeImage(block);
      return image ? [{ id, type, ...image }] : [{ id, type, url: "", imageKey: null, alt: "", caption: "", credit: "", size: "normal" }];
    }
    if (type === "gallery") {
      const images = Array.isArray(block.images) ? block.images.map(safeImage).filter((item): item is ArticleBlockImage => Boolean(item)).slice(0, 24) : [];
      return [{ id, type, images }];
    }
    if (type === "bullet-list" || type === "numbered-list") {
      const items = Array.isArray(block.items) ? block.items.map((item) => safeText(item, 2_000)).filter(Boolean).slice(0, 100) : [];
      return [{ id, type, items }];
    }
    if (type === "tip" || type === "warning") {
      const suppliedRichText = normalizeEditorialRichText(block.richText);
      const legacyContent = safeText(block.content, 5_000);
      const richText = suppliedRichText ?? legacyRichTextToDocument(legacyContent);
      const content = legacyContent || editorialRichTextPlainText(richText).slice(0, 5_000);
      return [{ id, type, content, richText }];
    }
    if (type === "quote") {
      const suppliedRichText = normalizeEditorialRichText(block.richText);
      const legacyContent = safeText(block.content, 5_000);
      const richText = suppliedRichText ?? legacyRichTextToDocument(legacyContent);
      const content = legacyContent || editorialRichTextPlainText(richText).slice(0, 5_000);
      return [{ id, type, content, richText, attribution: safeText(block.attribution, 300) || undefined }];
    }
    if (type === "table") {
      const headers = Array.isArray(block.headers) ? block.headers.map((item) => safeText(item, 500)).slice(0, 12) : [];
      const rows = Array.isArray(block.rows) ? block.rows.slice(0, 100).map((row) => Array.isArray(row) ? row.slice(0, 12).map((item) => safeText(item, 2_000)) : []) : [];
      return [{ id, type, headers, rows }];
    }
    if (type === "source") return [{ id, type, label: safeText(block.label, 500), url: safeUrl(block.url), accessedAt: /^\d{4}-\d{2}-\d{2}$/.test(safeText(block.accessedAt, 10)) ? safeText(block.accessedAt, 10) : undefined, note: safeText(block.note, 1_000) || undefined }];
    if (type === "related") return [{ id, type, title: safeText(block.title, 500), href: safeUrl(block.href, true), description: safeText(block.description, 1_000) || undefined }];
    if (type === "breed-banner") {
      const breedId = typeof block.breedId === "number" && Number.isSafeInteger(block.breedId) && block.breedId > 0 ? block.breedId : 0;
      const href = safeText(block.href, 500);
      return [{ id, type, breedId, title: safeText(block.title, 300), href: /^\/plemena\/[a-z0-9-]+(?:\/[a-z0-9-]+)?$/.test(href) ? href : "", image: safeImage({ url: block.image })?.url ?? "" }];
    }
    if (type === "psipedia-promo") {
      const promoKey = safeText(block.promoKey, 100);
      if (!isArticlePromoKey(promoKey)) return [];
      return [{ id, type, promoKey, variant: normalizeArticlePromoVariant(block.variant) }];
    }
    if (type === "cta") return [{ id, type, text: safeText(block.text, 500), buttonText: safeText(block.buttonText, 120), url: safeUrl(block.url, true), newTab: block.newTab === true, sponsored: block.sponsored === true }];
    if (type === "embed") {
      const url = safeUrl(block.url);
      const title = safeText(block.title, 500) || undefined;
      const caption = safeText(block.caption, 1_000) || undefined;
      const video = normalizeEditorialExternalVideo({ url, title, caption });
      return [{
        id,
        type,
        url,
        title,
        caption,
        provider: video?.provider,
        videoId: video?.videoId,
      }];
    }
    return [];
  });
}

export function articleBlockSources(blocks: ArticleBlock[]) {
  return blocks
    .filter((block): block is Extract<ArticleBlock, { type: "source" }> => block.type === "source")
    .filter((block) => block.label && block.url)
    .map(({ label, url, accessedAt }) => ({ label, url, ...(accessedAt ? { accessedAt } : {}) }));
}

function headingSlug(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70) || "cast";
}

/**
 * Hide Notion-only trailing sections in every public projection (body, TOC,
 * word count and JSON-LD). A photo-credit section is public attribution unless
 * the Admin image-credit and source URL are populated. Never modify the DB here.
 */
export function publicArticleBlocks(
  blocks: ArticleBlock[],
  options: { hasImageCredit?: boolean } = {},
): ArticleBlock[] {
  let privateTail = false;
  let privateSocialSection = false;
  return blocks.filter((block, index) => {
    if (block.type === "h2") privateSocialSection = false;
    if (
      (block.type === "text" || block.type === "tip" || block.type === "warning" || block.type === "quote")
      && isInternalArticleInstructionText(block.content)
    ) return false;
    if (block.type === "h2" || block.type === "h3") {
      let socialDraft = false;
      if (block.type === "h2") {
        const subsections: string[] = [];
        const paragraphs: string[] = [];
        for (let cursor = index + 1; cursor < blocks.length; cursor += 1) {
          const next = blocks[cursor];
          if (next.type === "h2") break;
          if (next.type === "h3") subsections.push(next.text);
          if (next.type === "text") paragraphs.push(next.content);
        }
        socialDraft = isNotionOnlySocialDraftHeading(block.text, subsections, paragraphs);
      }
      if (
        isPrivateEditorialArticleHeading(block.text)
        || (options.hasImageCredit && isPhotoAttributionHeading(block.text))
      ) privateTail = true;
      if (socialDraft) privateSocialSection = true;
    }
    // Source blocks are appended separately by the importer and may follow
    // the social section without another H2. Do not lose that bibliography.
    return !privateTail && (!privateSocialSection || block.type === "source");
  }).map(block => {
    if (block.type !== "text" && block.type !== "tip" && block.type !== "warning" && block.type !== "quote") return block;
    const content = stripArticleUrlPlaceholder(block.content);
    if (content === block.content) return block;
    const richText = block.richText && {
      ...block.richText,
      content: block.richText.content.map(node => {
        const clean = (inline: EditorialRichTextInline[]) =>
          inline.map(part => part.type === "text" ? { ...part, text: stripArticleUrlPlaceholder(part.text) } : part);
        return "items" in node ? { ...node, items: node.items.map(clean) } : { ...node, content: clean(node.content) };
      }),
    };
    return { ...block, content, ...(richText ? { richText } : {}) };
  });
}

export function articleBlockHeadings(blocks: ArticleBlock[]) {
  const used = new Map<string, number>();
  return blocks.flatMap((block) => {
    if ((block.type !== "h2" && block.type !== "h3") || !block.text) return [];
    const base = headingSlug(block.text);
    const count = (used.get(base) ?? 0) + 1;
    used.set(base, count);
    return [{ blockId: block.id, id: count === 1 ? base : `${base}-${count}`, level: block.type === "h2" ? 2 as const : 3 as const, text: block.text }];
  });
}

export function articleBlockImageKeys(blocks: ArticleBlock[]) {
  const keys = new Set<string>();
  blocks.forEach((block) => {
    if (block.type === "image" && block.imageKey) keys.add(block.imageKey);
    if (block.type === "gallery") block.images.forEach((image) => { if (image.imageKey) keys.add(image.imageKey); });
  });
  return [...keys];
}

export function articleBlockPlainText(blocks: ArticleBlock[]) {
  return blocks.flatMap((block) => {
    if (block.type === "text" || block.type === "tip" || block.type === "warning" || block.type === "quote") return [block.content];
    if (block.type === "h2" || block.type === "h3") return [block.text];
    if (block.type === "bullet-list" || block.type === "numbered-list") return block.items;
    if (block.type === "table") return [...block.headers, ...block.rows.flat()];
    if (block.type === "source") return [block.label, block.note ?? ""];
    if (block.type === "related") return [block.title, block.description ?? ""];
    if (block.type === "psipedia-promo") {
      const target = getArticlePromoTarget(block.promoKey);
      return target ? [target.label, target.purpose] : [];
    }
    if (block.type === "cta") return [block.text, block.buttonText];
    if (block.type === "image") return [block.alt, block.caption ?? "", block.credit ?? ""];
    if (block.type === "gallery") return block.images.flatMap((image) => [image.alt, image.caption ?? "", image.credit ?? ""]);
    return [];
  }).join(" ").replace(/[\[\]_*`]/g, " ");
}

const BULLET_MARKER_PATTERN = /^\s*[-*•]\s+(?=\S)/u;
const NUMBERED_MARKER_PATTERN = /^(\d+)[.)]\s+(?=\S)/u;

/**
 * Stored list items sometimes carry their own marker (imported from Notion):
 * bullet items start with "- ", "* " or "• ", numbered items with "1. ", "2. ".
 * The renderer already draws the marker, so strip the stored one at render
 * time. The stored data in D1 is never modified here.
 */
export function stripBulletListMarker(item: string): string {
  return item.replace(BULLET_MARKER_PATTERN, "").trim();
}

export function cleanBulletListItems(items: string[]): string[] {
  return items.map(stripBulletListMarker);
}

/**
 * Strip a stored "N. " / "N) " prefix only when N is the running expected
 * number (starting at 1). Items without a prefix do not change the expected
 * number, so interleaved "1. …", "…" , "2. …" data is repaired in order,
 * while legitimate numbers (e.g. "2. svetová vojna" as the first item) stay.
 */
export function cleanNumberedListItems(items: string[]): string[] {
  let expected = 1;
  return items.map((item) => {
    const match = item.match(NUMBERED_MARKER_PATTERN);
    if (!match || Number(match[1]) !== expected) return item;
    expected += 1;
    return item.slice(match[0].length).trim();
  });
}

export type ArticleFaqItem = { question: string; answer: string };

function normalizeFaqHeading(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Extract the "Najčastejšie otázky" section (h2, diacritics-insensitive)
 * as question/answer pairs: each h3 is a question, the following blocks
 * until the next h3/h2 are its answer as plain text. Returns null when
 * there is no complete pair.
 */
export function extractArticleFaq(blocks: ArticleBlock[]): ArticleFaqItem[] | null {
  if (!Array.isArray(blocks)) return null;
  const faqIndex = blocks.findIndex(
    (block) => block.type === "h2" && normalizeFaqHeading(block.text) === "najcastejsie otazky",
  );
  if (faqIndex === -1) return null;
  const items: ArticleFaqItem[] = [];
  let question: string | null = null;
  let answerBlocks: ArticleBlock[] = [];
  const flush = () => {
    if (question) {
      const answer = articleBlockPlainText(answerBlocks).replace(/\s+/g, " ").trim();
      if (answer) items.push({ question, answer });
    }
    question = null;
    answerBlocks = [];
  };
  for (let index = faqIndex + 1; index < blocks.length; index += 1) {
    const block = blocks[index];
    if (block.type === "h2") break;
    if (block.type === "h3") {
      flush();
      const text = block.text.trim();
      if (text) question = text;
      continue;
    }
    if (question) answerBlocks.push(block);
  }
  flush();
  return items.length ? items : null;
}

export function buildArticleFaqJsonLd(blocks: ArticleBlock[], canonical: string) {
  const faq = extractArticleFaq(blocks);
  if (!faq) return null;
  return {
    "@type": "FAQPage",
    "@id": `${canonical}#faq`,
    mainEntity: faq.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  };
}
