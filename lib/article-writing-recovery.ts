import type { ArticleBlock } from "./article-blocks";
import type { EditorialRichTextDocument } from "./editorial-content";

export type ArticleWritingSnapshot = {
  title: string; slug: string; slugEdited: boolean; excerpt: string;
  intro: string; introRichText: EditorialRichTextDocument;
  takeaway: string; takeawayRichText: EditorialRichTextDocument; blocks: ArticleBlock[];
};
export type ArticleWritingRecovery = { version: 1; base: string | null; savedAt: number; snapshot: ArticleWritingSnapshot };
export function articleWritingKey(id: number | undefined, section: string, area: string | null | undefined) {
  return "psipedia:article-writing:v1:" + (id === undefined ? "new:" + encodeURIComponent(section + ":" + (area ?? "")) : String(id));
}
export function readArticleWritingRecovery(raw: string | null): ArticleWritingRecovery | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as ArticleWritingRecovery;
    if (value.version !== 1 || (value.base !== null && typeof value.base !== "string") ||
        !Number.isFinite(value.savedAt) || !value.snapshot || !Array.isArray(value.snapshot.blocks) ||
        typeof value.snapshot.slugEdited !== "boolean" ||
        !["title","slug","excerpt","intro","takeaway"].every(key => typeof value.snapshot[key as keyof ArticleWritingSnapshot] === "string") ||
        value.snapshot.introRichText?.type !== "doc" || value.snapshot.takeawayRichText?.type !== "doc") return null;
    return value;
  } catch { return null; }
}
export function articleWritingStats(snapshot: Pick<ArticleWritingSnapshot,"intro"|"takeaway"|"blocks">) {
  const prose = snapshot.blocks.flatMap(block => {
    switch (block.type) {
      case "text": case "tip": case "warning": case "quote": return [block.content];
      case "h2": case "h3": return [block.text];
      case "bullet-list": case "numbered-list": return block.items;
      case "table": return [...block.headers,...block.rows.flat()];
      default: return [];
    }
  });
  const text = [snapshot.intro,snapshot.takeaway,...prose].join(" ").replace(/\s+/gu," ").trim();
  const words = text ? text.split(" ").length : 0;
  return {words, characters:[...text].length, readingMinutes:words ? Math.max(1,Math.ceil(words/200)) : 0};
}
