export const EDITORIAL_RICH_TEXT_VERSION = 2 as const;
export const EDITORIAL_RICH_TEXT_LEGACY_VERSION = 1 as const;

/** Only six-digit opaque hexadecimal values are persisted as CSS colors. */
export function sanitizeEditorialColor(value: unknown): string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : "";
}

export const EDITORIAL_FONT_FAMILIES = ["Inter", "Newsreader", "Arial", "Georgia", "Verdana", "Times New Roman"] as const;
export type EditorialParagraphStyle = { textAlign?: "left" | "center" | "right" | "justify"; lineHeight?: number; indent?: number };
export function sanitizeEditorialFontSize(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 12 && value <= 48 ? value : undefined;
}
export function sanitizeEditorialFontFamily(value: unknown): string | undefined {
  return typeof value === "string" && (EDITORIAL_FONT_FAMILIES as readonly string[]).includes(value) ? value : undefined;
}
export function normalizeEditorialParagraphStyle(value: unknown): EditorialParagraphStyle {
  const v = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const out: EditorialParagraphStyle = {};
  if (v.textAlign === "left" || v.textAlign === "center" || v.textAlign === "right" || v.textAlign === "justify") out.textAlign = v.textAlign;
  if (typeof v.lineHeight === "number" && [1, 1.15, 1.5, 2].includes(v.lineHeight)) out.lineHeight = v.lineHeight;
  if (typeof v.indent === "number" && Number.isInteger(v.indent) && v.indent >= 1 && v.indent <= 4) out.indent = v.indent;
  return out;
}
export type EditorialRichTextMark =
  | { type: "bold" }
  | { type: "italic" }
  | { type: "underline" }
  | { type: "strike" | "subscript" | "superscript" }
  | { type: "fontSize"; value: number }
  | { type: "fontFamily"; value: string }
  | { type: "color"; color: string }
  | { type: "highlight"; color: string }
  | { type: "link"; href: string };

export type EditorialRichTextInline =
  | { type: "text"; text: string; marks?: EditorialRichTextMark[] }
  | { type: "hardBreak" };

export type EditorialRichTextBlock =
  | ({ type: "paragraph"; content: EditorialRichTextInline[] } & EditorialParagraphStyle)
  | ({ type: "heading"; level: 2 | 3 | 4; content: EditorialRichTextInline[] } & EditorialParagraphStyle)
  | { type: "bulletList" | "orderedList"; items: EditorialRichTextInline[][] }
  | { type: "blockquote"; content: EditorialRichTextInline[] }
  | { type: "callout"; tone: "info" | "tip" | "warning"; content: EditorialRichTextInline[] };

export type EditorialRichTextDocument = {
  version: typeof EDITORIAL_RICH_TEXT_VERSION | typeof EDITORIAL_RICH_TEXT_LEGACY_VERSION;
  type: "doc";
  content: EditorialRichTextBlock[];
};

const MAX_TEXT_LENGTH = 20_000;
const MAX_BLOCKS = 250;
const MAX_LIST_ITEMS = 100;
const MAX_INLINE_NODES = 500;

function safeText(value: unknown, max = MAX_TEXT_LENGTH) {
  return typeof value === "string" ? value.slice(0, max) : "";
}

export function sanitizeEditorialHref(value: unknown, allowInternal = true) {
  const href = safeText(value, 2_000).trim();
  if (!href) return "";
  if (allowInternal && href.startsWith("/") && !href.startsWith("//")) return href;
  try {
    const parsed = new URL(href);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : "";
  } catch {
    return "";
  }
}

function normalizeMarks(value: unknown, version: 1 | 2): EditorialRichTextMark[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const result: EditorialRichTextMark[] = [];
  let hasBold = false;
  let hasItalic = false;
  let hasLink = false;
  const seenStyle = new Set<string>();

  for (const raw of value.slice(0, 16)) {
    if (!raw || typeof raw !== "object") continue;
    const mark = raw as Record<string, unknown>;
    if (mark.type === "bold" && !hasBold) {
      result.push({ type: "bold" });
      hasBold = true;
      continue;
    }
    if (mark.type === "italic" && !hasItalic) {
      result.push({ type: "italic" });
      hasItalic = true;
      continue;
    }
    if (version === 2 && (mark.type === "color" || mark.type === "highlight")) {
      const color = sanitizeEditorialColor(mark.color);
      if (color && !seenStyle.has(mark.type)) {
        result.push({ type: mark.type, color });
        seenStyle.add(mark.type);
      }
      continue;
    }
    if (version === 2 && (mark.type === "underline" || mark.type === "strike" || mark.type === "subscript" || mark.type === "superscript")) {
      const key = mark.type === "subscript" || mark.type === "superscript" ? "script" : mark.type;
      if (!seenStyle.has(key)) {
        result.push({ type: mark.type });
        seenStyle.add(key);
      }
      continue;
    }
    if (version === 2 && (mark.type === "fontSize" || mark.type === "fontFamily") && !seenStyle.has(mark.type)) {
      if (mark.type === "fontSize") {
        const value = sanitizeEditorialFontSize(mark.value);
        if (value !== undefined) result.push({ type: "fontSize", value });
      } else {
        const value = sanitizeEditorialFontFamily(mark.value);
        if (value) result.push({ type: "fontFamily", value });
      }
      seenStyle.add(mark.type);
      continue;
    }
    if (mark.type === "link" && !hasLink) {
      const href = sanitizeEditorialHref(mark.href, true);
      if (href) {
        result.push({ type: "link", href });
        hasLink = true;
      }
    }
  }

  return result.length ? result : undefined;
}

function normalizeInline(value: unknown, version: 1 | 2): EditorialRichTextInline[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_INLINE_NODES).flatMap((raw): EditorialRichTextInline[] => {
    if (!raw || typeof raw !== "object") return [];
    const node = raw as Record<string, unknown>;
    if (node.type === "hardBreak") return [{ type: "hardBreak" }];
    if (node.type !== "text") return [];
    const text = safeText(node.text);
    if (!text) return [];
    const marks = normalizeMarks(node.marks, version);
    return [{ type: "text", text, ...(marks ? { marks } : {}) }];
  });
}

function normalizeListItems(value: unknown, version: 1 | 2) {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, MAX_LIST_ITEMS)
    .map((item) => normalizeInline(item, version))
    .filter((item) => item.length > 0);
}

export function normalizeEditorialRichText(value: unknown): EditorialRichTextDocument | null {
  if (!value || typeof value !== "object") return null;
  const doc = value as Record<string, unknown>;
  if (
    doc.type !== "doc" ||
    (doc.version !== EDITORIAL_RICH_TEXT_VERSION && doc.version !== EDITORIAL_RICH_TEXT_LEGACY_VERSION) ||
    !Array.isArray(doc.content)
  )
    return null;

  const version = doc.version as 1 | 2;
  const content = doc.content.slice(0, MAX_BLOCKS).flatMap((raw): EditorialRichTextBlock[] => {
    if (!raw || typeof raw !== "object") return [];
    const block = raw as Record<string, unknown>;
    if (block.type === "paragraph") {
      const inline = normalizeInline(block.content, version);
      return inline.length ? [{ type: "paragraph", content: inline, ...(version === 2 ? normalizeEditorialParagraphStyle(block) : {}) }] : [];
    }
    if (block.type === "heading") {
      const inline = normalizeInline(block.content, version);
      const level = block.level === 3 ? 3 : block.level === 2 ? 2 : version === 2 && block.level === 4 ? 4 : null;
      return level && inline.length ? [{ type: "heading", level, content: inline, ...(version === 2 ? normalizeEditorialParagraphStyle(block) : {}) }] : [];
    }
    if (block.type === "bulletList" || block.type === "orderedList") {
      const items = normalizeListItems(block.items, version);
      return items.length ? [{ type: block.type, items }] : [];
    }
    if (block.type === "blockquote") {
      const inline = normalizeInline(block.content, version);
      return inline.length ? [{ type: "blockquote", content: inline }] : [];
    }
    if (block.type === "callout") {
      const inline = normalizeInline(block.content, version);
      const tone = block.tone === "tip" || block.tone === "warning" ? block.tone : "info";
      return inline.length ? [{ type: "callout", tone, content: inline }] : [];
    }
    return [];
  });

  return { version, type: "doc", content };
}

const BULLET_MARKER_PATTERN = /^\s*[-*•–—]\s+(?=\S)/u;
const NUMBERED_MARKER_PATTERN = /^(\d+)[.)]\s+(?=\S)/u;
const LONE_MARKER_PATTERN = /^\s*[-*•–—]\s*$/u;

/**
 * Stored list items sometimes carry their own marker (imported from legacy
 * articles): bullet items start with "- ", "* ", "• ", "– " or "— ",
 * numbered items with "1. ", "2. ". The renderer already draws the marker,
 * so strip the stored one at render time. The stored data is never modified
 * here.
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

function inlinePlainText(inline: EditorialRichTextInline[]): string {
  return inline.map((node) => (node.type === "text" ? node.text : "\n")).join("");
}

function stripInlinePrefix(
  inline: EditorialRichTextInline[],
  length: number,
): EditorialRichTextInline[] {
  let remaining = length;
  const result: EditorialRichTextInline[] = [];
  for (const node of inline) {
    if (remaining <= 0) {
      result.push(node);
      continue;
    }
    if (node.type !== "text") {
      result.push(node);
      continue;
    }
    if (remaining >= node.text.length) {
      remaining -= node.text.length;
      continue;
    }
    result.push({ ...node, text: node.text.slice(remaining) });
    remaining = 0;
  }
  return result;
}

function cleanBulletListItem(
  inline: EditorialRichTextInline[],
): EditorialRichTextInline[] | null {
  const text = inlinePlainText(inline);
  if (LONE_MARKER_PATTERN.test(text)) return null;
  const match = text.match(BULLET_MARKER_PATTERN);
  if (!match) return inline;
  const stripped = stripInlinePrefix(inline, match[0].length);
  return inlinePlainText(stripped).trim() ? stripped : null;
}

function cleanOrderedListItems(
  items: EditorialRichTextInline[][],
): EditorialRichTextInline[][] {
  let expected = 1;
  const cleaned: EditorialRichTextInline[][] = [];
  for (const item of items) {
    const text = inlinePlainText(item);
    const match = text.match(NUMBERED_MARKER_PATTERN);
    if (match && Number(match[1]) === expected) {
      expected += 1;
      const stripped = stripInlinePrefix(item, match[0].length);
      if (inlinePlainText(stripped).trim()) cleaned.push(stripped);
      continue;
    }
    if (inlinePlainText(item).trim()) cleaned.push(item);
  }
  return cleaned;
}

/**
 * Render-time repair for rich-text documents whose list items still carry
 * a stored marker: the browser would otherwise draw its own bullet/number
 * next to the stored one ("• – …", "1. 1. …"). Items that are only a lone
 * marker ("- ", "– ") are dropped instead of rendering as an empty bullet,
 * and so are paragraphs consisting of a lone marker. Headings, quotes and
 * callouts are never touched — a heading such as "1. Xylitol" keeps its
 * number. Returns a new document; the input and the stored data are never
 * modified.
 */
export function withoutStoredListMarkers(
  document: EditorialRichTextDocument | null | undefined,
): EditorialRichTextDocument | null | undefined {
  if (!document) return document;
  const content: EditorialRichTextBlock[] = [];
  for (const block of document.content) {
    if (block.type === "bulletList") {
      const items = block.items.flatMap((item) => {
        const cleaned = cleanBulletListItem(item);
        return cleaned ? [cleaned] : [];
      });
      if (items.length) content.push({ ...block, items });
      continue;
    }
    if (block.type === "orderedList") {
      const items = cleanOrderedListItems(block.items);
      if (items.length) content.push({ ...block, items });
      continue;
    }
    if (
      block.type === "paragraph" &&
      LONE_MARKER_PATTERN.test(inlinePlainText(block.content))
    )
      continue;
    content.push(block);
  }
  return { ...document, content };
}

function parseInlineMarkdown(value: string): EditorialRichTextInline[] {
  const normalized = safeText(value);
  const pattern = /(\*\*[^*]+\*\*|_[^_]+_|\[[^\]]+\]\((?:https?:\/\/|\/)[^)]+\))/g;
  const parts = normalized.split(pattern).filter(Boolean);
  const nodes: EditorialRichTextInline[] = [];

  for (const part of parts) {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      nodes.push({ type: "text", text: part.slice(2, -2), marks: [{ type: "bold" }] });
      continue;
    }
    if (part.startsWith("_") && part.endsWith("_") && part.length > 2) {
      nodes.push({ type: "text", text: part.slice(1, -1), marks: [{ type: "italic" }] });
      continue;
    }
    const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (link) {
      const href = sanitizeEditorialHref(link[2], true);
      nodes.push(
        href
          ? { type: "text", text: link[1], marks: [{ type: "link", href }] }
          : { type: "text", text: link[1] },
      );
      continue;
    }
    nodes.push({ type: "text", text: part });
  }

  return nodes;
}

function inlineWithBreaks(lines: string[]) {
  return lines.flatMap((line, index): EditorialRichTextInline[] => [
    ...(index ? [{ type: "hardBreak" } as const] : []),
    ...parseInlineMarkdown(line),
  ]);
}

export function legacyRichTextToDocument(value: string): EditorialRichTextDocument {
  const lines = safeText(value).replace(/\r\n?/g, "\n").split("\n");
  const content: EditorialRichTextBlock[] = [];
  let paragraph: string[] = [];
  let quote: string[] = [];
  let listType: "bulletList" | "orderedList" | null = null;
  let listItems: string[] = [];

  const flushParagraph = () => {
    if (!paragraph.length) return;
    const inline = inlineWithBreaks(paragraph);
    if (inline.length) content.push({ type: "paragraph", content: inline });
    paragraph = [];
  };
  const flushQuote = () => {
    if (!quote.length) return;
    const inline = inlineWithBreaks(quote);
    if (inline.length) content.push({ type: "blockquote", content: inline });
    quote = [];
  };
  const flushList = () => {
    if (!listType || !listItems.length) return;
    const items = listItems
      .map((item) => parseInlineMarkdown(item))
      .filter((item) => item.length > 0);
    if (items.length) content.push({ type: listType, items });
    listType = null;
    listItems = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line.trim()) {
      flushParagraph();
      flushQuote();
      flushList();
      continue;
    }

    const heading = line.match(/^\s*(##|###)\s+(.+)$/);
    if (heading) {
      flushParagraph();
      flushQuote();
      flushList();
      content.push({
        type: "heading",
        level: heading[1] === "###" ? 3 : 2,
        content: parseInlineMarkdown(heading[2].trim()),
      });
      continue;
    }

    const blockquote = line.match(/^\s*>\s?(.*)$/);
    if (blockquote) {
      flushParagraph();
      flushList();
      quote.push(blockquote[1]);
      continue;
    }

    const bullet = line.match(/^\s*[-*•]\s+(.+)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    const nextListType = bullet ? "bulletList" : numbered ? "orderedList" : null;
    if (nextListType) {
      flushParagraph();
      flushQuote();
      if (listType && listType !== nextListType) flushList();
      listType = nextListType;
      listItems.push((bullet?.[1] ?? numbered?.[1] ?? "").trim());
      continue;
    }

    flushQuote();
    flushList();
    paragraph.push(line.trim());
  }

  flushParagraph();
  flushQuote();
  flushList();

  return {
    version: EDITORIAL_RICH_TEXT_LEGACY_VERSION,
    type: "doc",
    content: content.slice(0, MAX_BLOCKS),
  };
}

export function editorialRichTextPlainText(value: EditorialRichTextDocument | null | undefined) {
  const doc = normalizeEditorialRichText(value);
  if (!doc) return "";
  return doc.content
    .flatMap((block) => {
      if (block.type === "bulletList" || block.type === "orderedList") return block.items;
      return [block.content];
    })
    // Preserve the historical V1 plain-text projection. V2 formatting boundaries
    // are not word boundaries: join adjacent inline text exactly.
    .map((inline: EditorialRichTextInline[]) => doc.version === 1
      ? inline.filter((node): node is Extract<EditorialRichTextInline, { type: "text" }> => node.type === "text").map(node => node.text).join(" ")
      : inline.map(node => node.type === "text" ? node.text : "\n").join(""))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Strip a renderer-owned label only at the start of its callout, never elsewhere in the prose. */
export function withoutLeadingEditorialLabel(
  document: EditorialRichTextDocument,
  label: string,
): EditorialRichTextDocument {
  const first = document.content[0];
  if (!first || (first.type !== "paragraph" && first.type !== "heading")) return document;
  const text = first.content.map((node) => (node.type === "text" ? node.text : "\n")).join("");
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = text.match(
    new RegExp(String.raw`^\s*${escaped}(?:\s*[:–—-]\s*|\s*\n\s*|\s*$)`, "iu"),
  );
  if (!match) return document;
  let remaining = match[0].length;
  const content = first.content.flatMap((node) => {
    if (!remaining) return [node];
    const length = node.type === "text" ? node.text.length : 1;
    if (remaining >= length) {
      remaining -= length;
      return [];
    }
    const offset = remaining;
    remaining = 0;
    return node.type === "text" ? [{ ...node, text: node.text.slice(offset) }] : [];
  });
  return {
    ...document,
    content: [...(content.length ? [{ ...first, content }] : []), ...document.content.slice(1)],
  };
}
