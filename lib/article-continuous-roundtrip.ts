/** Stage 4: strict edit-to-existing-fields bridge. It never writes SQL or Notion.
 *
 * The parent article save workflow remains the ONLY write path; no migration,
 * no schema changes, no alternative article format in storage.
 */
import type { ArticleBlock } from "@/lib/article-blocks";
import {
  editorialRichTextPlainText, legacyRichTextToDocument, normalizeEditorialRichText,
  type EditorialRichTextDocument,
} from "@/lib/editorial-content";
import {
  editorialToTiptap, tiptapToEditorial,
  type TiptapEditorialNode,
} from "@/lib/tiptap-editorial-bridge";

export type ContinuousArticleFields = {
  intro: string;
  introRichText: EditorialRichTextDocument;
  takeaway: string;
  takeawayRichText: EditorialRichTextDocument;
  blocks: ArticleBlock[];
};

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Neplatný obsah: ${label}.`);
  }
  return value as Record<string, unknown>;
}
function snapshot<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
function makeId(): string {
  return crypto.randomUUID();
}
function provenancedBlock(node: TiptapEditorialNode): ArticleBlock | null {
  if (node.attrs?.sourceBlock == null) return null;
  const original = record(node.attrs.sourceBlock, "pôvodný blok");
  if (typeof original.id !== "string" || !original.id.trim() || typeof original.type !== "string") {
    throw new Error("Blok stratil svoju pôvodnú identitu.");
  }
  return snapshot(original) as ArticleBlock;
}
function proseDocument(nodes: TiptapEditorialNode[]): EditorialRichTextDocument {
  return tiptapToEditorial({ type: "doc", content: nodes });
}
function nodeContent(node: TiptapEditorialNode): string {
  return (node.content ?? []).map(child =>
    child.type === "text" ? child.text ?? "" : child.type === "hardBreak" ? "\n" : "").join("");
}
/** Compare supported editorial semantics instead of ProseMirror JSON decoration
 * (links add target/rel attrs and list nodes may add default attributes).
 * Untouched legacy raw markdown and future metadata must remain byte-for-byte.
 */
function sameEditorialContent(
  expected: EditorialRichTextDocument,
  actual: EditorialRichTextDocument,
): boolean {
  const original = normalizeEditorialRichText(expected);
  const converted = normalizeEditorialRichText(actual);
  return Boolean(original && converted)
    && JSON.stringify(original!.content) === JSON.stringify(converted!.content);
}
function sameRichText(original: ArticleBlock, nodes: TiptapEditorialNode[]): boolean {
  if (original.type !== "text") return false;
  const source = original.richText ?? legacyRichTextToDocument(original.content);
  return sameEditorialContent(source, proseDocument(nodes));
}

type PendingProse = { key: string; original: ArticleBlock | null; nodes: TiptapEditorialNode[]; firstNodeIndex: number };

/** Converts one editable Tiptap document back into the *existing* fields.
 *
 * A new or changed paragraph/list stays in a text ArticleBlock; unchanged body
 * widgets return their exact JSON snapshots; headings remain native h2/h3.
 * Removed content is intentional. Unsupported node types and invalid rich-text
 * marks still fail visibly rather than saving a stale or partial document.
 */
export function continuousDocumentToArticleFields(
  value: unknown,
  options: {
    originalIntro?: { intro: string; introRichText: EditorialRichTextDocument };
    onBlockPosition?: (block: ArticleBlock, nodeIndex: number) => void;
  } = {},
): ContinuousArticleFields {
  const doc = record(value, "Tiptap dokument");
  if (doc.type !== "doc" || !Array.isArray(doc.content)) throw new Error("Neplatný dokument článku.");
  const nodes = doc.content as TiptapEditorialNode[];
  // The visual divider is an editing aid, not required content. When it
  // disappears, recover only the leading nodes still marked as introduction.
  const boundary = nodes.findIndex(node => node.type === "psipediaArticleWidget" && node.attrs?.kind === "boundary");
  const isWidget = (node: TiptapEditorialNode) => node.type === "psipediaArticleWidget";
  const firstBody = nodes.findIndex(node => isWidget(node) || node.attrs?.sourceField !== "intro");
  const introEnd = boundary >= 0 ? boundary : firstBody < 0 ? nodes.length : firstBody;
  const introNodes = nodes.slice(0, introEnd).filter(node => !isWidget(node));
  const takeawayNode = nodes.find(node => isWidget(node) && node.attrs?.kind === "takeaway");
  const parsedIntro = proseDocument(introNodes);
  const originalIntro = options.originalIntro;
  const keepOriginalIntro = Boolean(originalIntro)
    && sameEditorialContent(originalIntro!.introRichText, parsedIntro);
  const introRichText = keepOriginalIntro ? snapshot(originalIntro!.introRichText) : parsedIntro;
  const takeawayRichText = takeawayNode
    ? record(takeawayNode.attrs?.document, "To najdôležitejšie") as EditorialRichTextDocument
    : legacyRichTextToDocument("");
  editorialToTiptap(takeawayRichText);
  const takeaway = typeof takeawayNode?.attrs?.rawTakeaway === "string"
    ? takeawayNode.attrs.rawTakeaway
    : editorialRichTextPlainText(takeawayRichText);

  const blocks: ArticleBlock[] = [];
  const usedOrigins = new Set<string>();
  let pending: PendingProse | null = null;
  const flush = () => {
    if (!pending) return;
    const { nodes: content, original, firstNodeIndex } = pending;
    const richText = proseDocument(content);
    const editorNodeId = content[0]?.attrs?.editorNodeId;
    const freshId = typeof editorNodeId === "string" && /^[0-9a-f-]{36}$/i.test(editorNodeId) ? editorNodeId : makeId();
    const plainText = editorialRichTextPlainText(richText);
    const unchanged = original?.type === "text" && sameRichText(original, content);
    // Tiptap inserts editable spacer/trailing paragraphs around atom widgets.
    // Never persist a standalone blank paragraph group as editorial content.
    // Preserve nonempty legacy snapshots even if their rich-text projection is empty.
    if (content.every(node => node.type === "paragraph") && !plainText
      && !(unchanged && original?.type === "text" && original.content.trim())) {
      pending = null;
      return;
    }
    if (unchanged && original?.type === "text") {
      blocks.push(snapshot(original));
    } else if (content.length === 1 && content[0].type === "heading" && content[0].attrs?.level !== 4) {
      const level = content[0].attrs?.level;
      if (level !== 2 && level !== 3 && level !== 4) throw new Error("Nepodporovaná úroveň nadpisu.");
      const text = nodeContent(content[0]);
      const id = original?.id ?? freshId;
      const heading = richText.content[0];
      const styled = heading?.type === "heading" && (Object.keys(heading).some(key => ["textAlign", "lineHeight", "indent"].includes(key)) || heading.content.some(inline => inline.type === "text" && Boolean(inline.marks?.length)));
      const previous = original && (original.type === "h2" || original.type === "h3") ? { ...original } : null;
      if (previous) delete previous.richText;
      blocks.push({ ...previous, id, type: level === 2 ? "h2" : "h3", text, ...(styled ? { richText } : {}) });
    } else {
      const id = original?.id ?? freshId;
      const inherited = original?.type === "text" ? original : null;
      blocks.push({
        ...(inherited ?? {}), id, type: "text",
        content: plainText, richText,
      });
    }
    const saved = blocks[blocks.length - 1];
    const originIndex = content[0]?.attrs?.sourceBlockIndex;
    const originKey = original && typeof originIndex === "number" ? `${originIndex}:${original.id}` : null;
    if (originKey && usedOrigins.has(originKey)) saved.id = freshId;
    if (originKey) usedOrigins.add(originKey);
    options.onBlockPosition?.(saved, firstNodeIndex);
    pending = null;
  };

  const usedHeadingOrigins = new Set<string>();
  for (const [bodyIndex, node] of nodes.entries()) {
    if (node === takeawayNode || (isWidget(node) && node.attrs?.kind === "boundary")) continue;
    if (bodyIndex < introEnd && !isWidget(node)) continue;
    if (node.type === "psipediaArticleWidget") {
      flush();
      if (node.attrs?.kind !== "block") throw new Error("Nepodporovaný vložený prvok článku.");
      const block = record(node.attrs.block, "vložený blok") as ArticleBlock;
      const previous = provenancedBlock(node);
      if (!previous || previous.id !== block.id || previous.type !== block.type) {
        throw new Error("Identita vloženého bloku sa zmenila. Ukladanie bolo zastavené.");
      }
      blocks.push(snapshot(block));
      options.onBlockPosition?.(block, bodyIndex);
      continue;
    }
    if (!["paragraph", "heading", "bulletList", "orderedList", "blockquote", "psipediaCallout"].includes(node.type)) {
      throw new Error(`Nepodporovaný uzol: ${node.type}.`);
    }
    const sourceOriginal = provenancedBlock(node);
    const originIndex = typeof node.attrs?.sourceBlockIndex === "number"
      ? node.attrs.sourceBlockIndex : null;
    const originKey = sourceOriginal ? `${originIndex ?? "-"}:${sourceOriginal.id}` : null;
    const splitHeading = sourceOriginal?.type === "h2" || sourceOriginal?.type === "h3";
    // Enter after a native H2/H3 can inherit the old ProseMirror provenance.
    // Preserve its first descendant as the original heading, but create a
    // separate fresh block for every subsequent paragraph/heading. Otherwise
    // a two-line heading turns into one generic body text block on save.
    const original = splitHeading && usedHeadingOrigins.has(originKey!)
      ? null : sourceOriginal;
    if (splitHeading) usedHeadingOrigins.add(originKey!);
    const sourceNodeIndex = typeof node.attrs?.sourceNodeIndex === "number" ? node.attrs.sourceNodeIndex : -1;
    const originalProseNode = sourceOriginal?.type === "text"
      ? editorialToTiptap(sourceOriginal.richText ?? legacyRichTextToDocument(sourceOriginal.content)).content[sourceNodeIndex]
      : null;
    const newHeading = node.type === "heading" && originalProseNode?.type !== "heading";
    const key = splitHeading || newHeading ? `split-heading:${bodyIndex}`
      : original ? originKey! : "new";
    if (pending && pending.key !== key) flush();
    if (!pending) pending = { key, original, nodes: [], firstNodeIndex: bodyIndex };
    pending.nodes.push(node);
  }
  flush();
  return {
    intro: keepOriginalIntro ? originalIntro!.intro : editorialRichTextPlainText(introRichText), introRichText,
    takeaway, takeawayRichText, blocks,
  };
}
