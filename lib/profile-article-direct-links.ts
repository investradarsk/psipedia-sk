import { normalizeArticleBlocks, publicArticleBlocks } from "@/lib/article-blocks";

/** Only canonical internal paths, never an external URL or a similarly named slug. */
export function publicProfilePath(href: string): string | undefined {
  if (!href || !(href.startsWith("/") && !href.startsWith("//")) && !/^https:\/\//i.test(href)) return;
  try {
    const url = new URL(href, "https://psipedia.sk");
    if (url.protocol !== "https:" || !["psipedia.sk", "www.psipedia.sk"].includes(url.hostname) || url.username || url.password || url.port) return;
    return url.pathname.replace(/\/+$/, "");
  } catch {
    return;
  }
}

/** Consider explicit links in the public body only, not sources or private notes. */
export function directProfileArticleMatch(
  json: string | null,
  paths: ReadonlySet<string>,
  hasImageCredit = false,
): boolean {
  if (!json || !paths.size) return false;
  try {
    const matches = (href: string) => {
      const path = publicProfilePath(href);
      return Boolean(path && paths.has(path));
    };
    return publicArticleBlocks(normalizeArticleBlocks(JSON.parse(json)), { hasImageCredit }).some(block => {
      if (block.type === "related") return Boolean(block.title && matches(block.href));
      if (block.type === "cta") return Boolean(block.buttonText && matches(block.url));
      if (!("richText" in block) || !block.richText) return false;
      return block.richText.content.some(node =>
        ("items" in node ? node.items.flat() : node.content).some(part =>
          part.type === "text" && Boolean(part.text.trim()) &&
          part.marks?.some(mark => mark.type === "link" && matches(mark.href))
        )
      );
    });
  } catch {
    return false;
  }
}
