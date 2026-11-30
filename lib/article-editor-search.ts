import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

export type ArticleTextRange = { from: number; to: number };
/** Match literal text within prose blocks, including text split by inline marks.
 * Atom widgets are deliberately excluded; their private fields are not prose. */
export function findArticleTextRanges(doc: ProseMirrorNode, query: string, matchCase = false): ArticleTextRange[] {
  if (!query || /[\r\n]/.test(query)) return [];
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
  const pattern = new RegExp(escaped,matchCase ? "gu" : "giu");
  const ranges: ArticleTextRange[] = [];
  doc.descendants((node,pos) => {
    if (node.isAtom && !node.isText) return false;
    if (!node.isTextblock) return true;
    const text = node.textBetween(0,node.content.size,"\n","\ufffc");
    for (const match of text.matchAll(pattern)) {
      if (match.index !== undefined) ranges.push({from:pos+1+match.index,to:pos+1+match.index+match[0].length});
    }
    return false;
  });
  return ranges;
}
