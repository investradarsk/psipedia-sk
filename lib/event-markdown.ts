import { createElement as h, type ReactNode } from "react";

// Deliberately small Markdown subset. React escapes every text node; HTML is
// never parsed, decoded, or passed to dangerouslySetInnerHTML.
export function safeEventLink(value: string): string | null {
  if (/[\s\\\u0000-\u001f\u007f]/.test(value)) return null;
  if (/^\/(?!\/)/.test(value) || /^#[a-zA-Z0-9_-]+$/.test(value)) return value;
  try {
    const url = new URL(value);
    return ["https:", "http:", "mailto:"].includes(url.protocol) ? value : null;
  } catch { return null; }
}
function linkPlainText(text: string, offset: number): ReactNode[] {
  const result: ReactNode[] = [];
  let start = 0;
  for (const match of text.matchAll(/\bhttps?:\/\/[^\s<>"'\]]+/giu)) {
    let url = match[0].replace(/[.,;:!?]+$/u, "");
    if (url.endsWith(")") && !url.includes("(")) url = url.slice(0, -1);
    const href = safeEventLink(url);
    if (!href) continue;
    result.push(text.slice(start, match.index), h("a", { key: offset + match.index, href, rel: "nofollow noopener noreferrer" }, url));
    start = match.index + url.length;
  }
  return [...result, text.slice(start)];
}

function inline(value: string, depth = 0, allowLinks = true): ReactNode[] {
  if (depth > 5) return [value];
  const pattern = /\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|\[([^\]\n]+)\]\(([^)\n]+)\)/g;
  const nodes: ReactNode[] = [];
  let cursor = 0;
  for (const match of value.matchAll(pattern)) {
    nodes.push(...(allowLinks ? linkPlainText(value.slice(cursor, match.index), cursor) : [value.slice(cursor, match.index)]));
    const key = match.index;
    if (match[1]) nodes.push(h("strong", { key }, ...inline(match[1], depth + 1, allowLinks)));
    else if (match[2]) nodes.push(h("em", { key }, match[2]));
    else {
      const href = allowLinks && safeEventLink(match[4]);
      nodes.push(href ? h("a", { key, href, rel: "nofollow noopener noreferrer" }, ...inline(match[3], depth + 1, false)) : match[0]);
    }
    cursor = match.index! + match[0].length;
  }
  nodes.push(...(allowLinks ? linkPlainText(value.slice(cursor), cursor) : [value.slice(cursor)]));
  return nodes;
}
// A Slovak date at the start of a line is prose, not a numbered list item.
const slovakCalendarDate = /^(?:0?[1-9]|[12]\d|3[01])\.\s+(?:januára|februára|marca|apríla|mája|júna|júla|augusta|septembra|októbra|novembra|decembra)(?![\p{L}\p{N}_])/iu;

// Event prose imported with serialized line breaks should render like native Markdown.
// Leave double-escaped backslashes alone; this is a display-only compatibility step.
export function normalizeEventMarkdownLineBreaks(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(/(?<!\\)\\(?:r\\n|n)/g, "\n");
}

export function eventMarkdownListMarker(line: string): string {
  return slovakCalendarDate.test(line) ? "" : /^(?:[-*•] |\d+\. )/.exec(line)?.[0] ?? "";
}

export function renderEventMarkdown(value: string): ReactNode[] {
  const lines = normalizeEventMarkdownLineBreaks(value).split("\n");
  const result: ReactNode[] = [];
  for (let i = 0; i < lines.length;) {
    const key = i;
    if (!lines[i].trim()) { i++; continue; }
    if (/^#{2,3} /.test(lines[i])) { result.push(h("h3", { key }, ...inline(lines[i++].replace(/^#{2,3} /, "")))); continue; }
    let marker = eventMarkdownListMarker(lines[i]);
    if (marker) {
      const ordered = /^\d/.test(marker);
      const items: ReactNode[] = [];
      while (marker && ordered === /^\d/.test(marker)) {
        items.push(h("li", { key: i }, ...inline(lines[i++].slice(marker.length))));
        marker = i < lines.length ? eventMarkdownListMarker(lines[i]) : "";
      }
      result.push(h(ordered ? "ol" : "ul", { key }, ...items)); continue;
    }
    const paragraph: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^#{2,3} /.test(lines[i]) && !eventMarkdownListMarker(lines[i])) paragraph.push(lines[i++]);
    result.push(h("p", { key }, ...inline(paragraph.join("\n"))));
  }
  return result;
}
