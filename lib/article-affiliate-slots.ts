import type { ArticleBlock } from "./article-blocks";
import { legacyRichTextToDocument, normalizeEditorialRichText } from "./editorial-content.ts";

const MIN_PROSE_WORDS = 300;
const MAX_EXTRA_SLOTS = 3;

type ReadingUnit = {
  blockIndex: number;
  paragraphIndex: number;
  words: number;
  kind: "prose" | "heading" | "other";
};

/**
 * The existing rail/intro (or its footer fallback) accounts for one slot.
 * Only add up to three between body paragraphs or before a new section,
 * with enough real prose before, between and after. Don't split a paragraph,
 * interview quote, list, media, or existing editorial promotion.
 */
export function planArticleAffiliateSlots(blocks: readonly ArticleBlock[]) {
  const units: ReadingUnit[] = [];
  for (const [blockIndex, block] of blocks.entries()) {
    if (block.type !== "text") {
      const kind = (block.type === "h2" || block.type === "h3") && block.text.trim()
        ? "heading" : "other";
      units.push({ blockIndex, paragraphIndex: -1, words: 0, kind });
      continue;
    }
    const document = normalizeEditorialRichText(block.richText ?? legacyRichTextToDocument(block.content));
    for (const [paragraphIndex, part] of (document?.content ?? []).entries()) {
      if (part.type !== "paragraph") {
        units.push({ blockIndex, paragraphIndex, words: 0, kind: part.type === "heading" ? "heading" : "other" });
        continue;
      }
      const text = part.content.map((inline) => inline.type === "text" ? inline.text : " ").join("");
      const words = text.match(/[\p{L}\p{N}]+(?:[-’'][\p{L}\p{N}]+)*/gu)?.length ?? 0;
      if (words) units.push({ blockIndex, paragraphIndex, words, kind: "prose" });
    }
  }

  let remaining = units.reduce((sum, unit) => sum + unit.words, 0);
  let sinceLast = 0;
  const slots: { blockIndex: number; paragraphIndex: number }[] = [];
  for (const [index, unit] of units.entries()) {
    remaining -= unit.words;
    sinceLast += unit.words;
    const next = units[index + 1];
    if (remaining < MIN_PROSE_WORDS || slots.length >= MAX_EXTRA_SLOTS) break;
    if (unit.kind !== "prose" || (next?.kind !== "prose" && next?.kind !== "heading")) continue;
    // Keep an ad away from a preceding rich card/media block even in very short paragraphs.
    if (units[index - 1]?.kind === "other" && unit.words < 75) continue;
    if (next.kind === "heading" && units[index + 2]?.kind !== "prose") continue;
    if (sinceLast < MIN_PROSE_WORDS) continue;
    slots.push({ blockIndex: unit.blockIndex, paragraphIndex: unit.paragraphIndex });
    sinceLast = 0;
  }
  return slots;
}
