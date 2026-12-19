import { Fragment, type ReactNode } from "react";
import {
  normalizeEditorialRichText,
  sanitizeEditorialHref,
  withoutStoredListMarkers,
  type EditorialParagraphStyle,
  type EditorialRichTextDocument,
  type EditorialRichTextInline,
} from "@/lib/editorial-content";

function renderInlineNode(node: EditorialRichTextInline, key: string): ReactNode {
  if (node.type === "hardBreak") return <br key={key} />;

  let content: ReactNode = node.text;
  for (const [index, mark] of (node.marks ?? []).entries()) {
    if (mark.type === "bold") content = <strong key={`${key}-bold-${index}`}>{content}</strong>;
    if (mark.type === "italic") content = <em key={`${key}-italic-${index}`}>{content}</em>;
    if (mark.type === "underline") content = <u key={`${key}-underline-${index}`}>{content}</u>;
    if (mark.type === "strike") content = <s key={index}>{content}</s>;
    if (mark.type === "subscript") content = <sub key={index}>{content}</sub>;
    if (mark.type === "superscript") content = <sup key={index}>{content}</sup>;
    if (mark.type === "fontSize") content = <span key={index} style={{ fontSize: mark.value / 16 + "rem" }}>{content}</span>;
    if (mark.type === "fontFamily") content = <span key={index} style={{ fontFamily: mark.value }}>{content}</span>;
    if (mark.type === "color") content = <span key={`${key}-color-${index}`} style={{ color: mark.color }}>{content}</span>;
    if (mark.type === "highlight") content = <mark key={`${key}-highlight-${index}`} style={{ backgroundColor: mark.color }}>{content}</mark>;
    if (mark.type === "link") {
      const href = sanitizeEditorialHref(mark.href, true);
      content = href
        ? <a key={`${key}-link-${index}`} href={href} target={href.startsWith("/") ? undefined : "_blank"} rel={href.startsWith("/") ? undefined : "noreferrer"}>{content}</a>
        : <Fragment key={`${key}-link-${index}`}>{content}</Fragment>;
    }
  }
  return <Fragment key={key}>{content}</Fragment>;
}

export function renderInline(nodes: EditorialRichTextInline[], keyPrefix: string) {
  return nodes.map((node, index) => renderInlineNode(node, `${keyPrefix}-${index}`));
}

export function editorialParagraphCss(block: EditorialParagraphStyle) {
  return { textAlign: block.textAlign, lineHeight: block.lineHeight, paddingInlineStart: block.indent ? block.indent * 1.5 + "rem" : undefined };
}
export function EditorialRichText({
  document,
  className,
  keyPrefix = "editorial-rich-text",
  afterParagraph,
}: {
  document: EditorialRichTextDocument | null | undefined;
  className?: string;
  keyPrefix?: string;
  afterParagraph?: ReadonlyMap<number, ReactNode>;
}) {
  // Strip stored list markers at render time: legacy articles can carry
  // "- " / "1. " prefixes inside rich-text list items, and the browser
  // would otherwise draw its own bullet/number next to them ("• – …",
  // "1. 1. …"). The stored document is never modified.
  const normalized = withoutStoredListMarkers(
    normalizeEditorialRichText(document),
  );
  if (!normalized || normalized.content.length === 0) return null;

  return (
    <div className={className}>
      {normalized.content.map((block, index) => {
        const key = `${keyPrefix}-${index}`;
        if (block.type === "paragraph") {
          const paragraph = <p key={key} style={editorialParagraphCss(block)}>{renderInline(block.content, key)}</p>;
          const addition = afterParagraph?.get(index);
          return addition ? <Fragment key={key}>{paragraph}{addition}</Fragment> : paragraph;
        }
        if (block.type === "heading") {
          const Heading = block.level === 4 ? "h4" : block.level === 3 ? "h3" : "h2";
          return <Heading key={key} style={editorialParagraphCss(block)}>{renderInline(block.content, key)}</Heading>;
        }
        if (block.type === "bulletList" || block.type === "orderedList") {
          const items = block.items.map((item, itemIndex) => <li key={`${key}-item-${itemIndex}`}>{renderInline(item, `${key}-item-${itemIndex}`)}</li>);
          return block.type === "bulletList" ? <ul key={key}>{items}</ul> : <ol key={key}>{items}</ol>;
        }
        if (block.type === "blockquote") return <blockquote key={key}>{renderInline(block.content, key)}</blockquote>;
        return <aside className={`editorial-rich-callout editorial-rich-callout--${block.tone}`} key={key}>{renderInline(block.content, key)}</aside>;
      })}
    </div>
  );
}
