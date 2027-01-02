import type { ArticleBlock } from "@/lib/article-blocks";

type SourceBlock = Extract<ArticleBlock, { type: "source" }>;

function sourceHeading(value: string): boolean {
  const heading = value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("sk").replace(/\s+/g, " ").trim();
  return heading === "odborne zdroje" || heading === "odborne a povodne zdroje";
}

function urlKey(value: string): string {
  return value.trim().replace(/\/$/, "");
}

/** Existing editorial source links remain authoritative. Do not render the
 * same link a second time just because a Notion manifest also added a
 * structured source block. Preserve genuinely additional source blocks. */
export function planArticleSourceDisplay(blocks: ArticleBlock[]): {
  contentBlocks: ArticleBlock[];
  sourceBlocks: SourceBlock[];
  hasManualSourceSection: boolean;
} {
  const contentBlocks = blocks.filter(block => block.type !== "source");
  const sourceBlocks = blocks.filter(
    (block): block is SourceBlock => block.type === "source",
  );
  const citedUrls = new Set<string>();
  let inSourceSection = false;
  let hasManualSourceSection = false;
  for (const block of contentBlocks) {
    if (block.type === "h2") inSourceSection = sourceHeading(block.text);
    else if (block.type === "h3" && sourceHeading(block.text)) inSourceSection = true;
    if (!inSourceSection) continue;
    if (block.type === "h2" || block.type === "h3") {
      hasManualSourceSection ||= sourceHeading(block.text);
      continue;
    }
    const entries = block.type === "bullet-list" || block.type === "numbered-list"
      ? block.items
      : "content" in block && typeof block.content === "string"
        ? [block.content]
        : [];
    for (const entry of entries) {
      for (const match of entry.matchAll(/https?:\/\/[^\s)\]]+/g))
        citedUrls.add(urlKey(match[0]));
    }
  }
  return {
    contentBlocks,
    sourceBlocks: sourceBlocks.filter(source =>
      !citedUrls.has(urlKey(source.url))),
    hasManualSourceSection,
  };
}


function isExplicitPhotoCredit(value: string) {
  return /^(?:(?:ilustračná\s+)?fotografia|foto|kredit fotografie|zdroj fotografie)\s*:/iu.test(value.trim());
}

/** Public-only bibliography projection. Keep the editor's existing projection unchanged. */
export function splitPhotoLicense(value?: string | null) {
  const credit = value?.trim() ?? "";
  const match = /(?:,?\s*(?:CC BY(?:-SA|-NC|-ND)? [\d.]+\s*)?\(?(https?:\/\/creativecommons\.org\/licenses\/(by(?:-sa|-nc|-nd)?)\/(\d\.\d)\/?)\)?)$/iu.exec(credit);
  if (!match) return { credit, license: null };
  return { credit: credit.slice(0,match.index).trim(), license: { href: match[1], label: "CC " + match[2].toUpperCase() + " " + match[3] } };
}

export function planCollapsibleArticleSources(blocks: ArticleBlock[], photoUrl?: string | null) {
  const contentBlocks: ArticleBlock[] = [];
  const manualBlocks: ArticleBlock[] = [];
  const structured: SourceBlock[] = [];
  const citedUrls = new Set<string>();
  let inBibliography = false;
  let manualCount = 0;
  const isSourceHeading = (value: string) => {
    const heading = value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("sk").replace(/\s+/g, " ").trim().replace(/:$/, "").trim();
    return sourceHeading(value) || [
      "zdroje", "odborne zdroje", "odborne a povodne zdroje", "pouzite zdroje",
      "zdroje a literatura", "zdroje a odkazy", "zdroje a fotografie", "pouzita literatura",
      "literatura", "referencie", "zdroje informacii", "pouzite a odborne zdroje",
    ].includes(heading);
  };
  const rememberUrls = (value: string) => {
    for (const match of value.matchAll(/https?:\/\/[^\s)\]]+/g)) citedUrls.add(urlKey(match[0]));
  };
  for (const block of blocks) {
    if (block.type === "source") {
      structured.push(block);
      continue;
    }
    if (block.type === "h2" || block.type === "h3") {
      inBibliography = isSourceHeading(block.text);
      if (!inBibliography) contentBlocks.push(block);
      continue;
    }
    // Never hide promos, related articles, media or other unrelated blocks.
    if (!inBibliography || (block.type !== "text" && block.type !== "bullet-list" && block.type !== "numbered-list")) {
      contentBlocks.push(block);
      continue;
    }
    if (block.type === "bullet-list" || block.type === "numbered-list") {
      const entries = block.items.filter(item => item.trim());
      if (!entries.length) continue;
      manualCount += entries.filter(entry => !isExplicitPhotoCredit(entry)).length;
      entries.forEach(rememberUrls);
    } else if (block.type === "text") {
      if (!block.content.trim()) continue;
      rememberUrls(block.content);
      if (block.richText?.content.length) {
        for (const node of block.richText.content) {
          const entries = "items" in node ? node.items : [node.content];
          for (const entry of entries) {
            const text = entry.map(part => part.type === "text" ? part.text : " ").join("");
            if (!text.trim()) continue;
            if (!isExplicitPhotoCredit(text)) manualCount += 1;
            for (const part of entry) {
              if (part.type !== "text") continue;
              for (const mark of part.marks ?? []) {
                if (mark.type === "link") citedUrls.add(urlKey(mark.href));
              }
            }
          }
        }
      } else {
        manualCount += block.content.split(/\r?\n/).filter(line => line.trim() && !isExplicitPhotoCredit(line)).length;
      }
    }
    manualBlocks.push(block);
  }
  const sourceBlocks = structured.filter(source => {
    if (!source.label.trim()) return false;
    if (photoUrl && urlKey(source.url) === urlKey(photoUrl) && /^(?:fotografia|foto|zdroj fotografie|licencia fotografie)(?: a licencia)?$/iu.test(source.label.trim())) return false;
    let validUrl = false;
    try {
      const url = new URL(source.url);
      validUrl = url.protocol === "http:" || url.protocol === "https:";
    } catch { /* note-only sources may still be useful */ }
    if (!validUrl && !source.note?.trim()) return false;
    const key = urlKey(source.url);
    if (validUrl && citedUrls.has(key)) return false;
    if (validUrl) citedUrls.add(key);
    return true;
  });
  const sourceCount = manualCount + sourceBlocks.length;
  // A disclosure with zero sources is not rendered. Keep standalone credit
  // visible instead of hiding it with the empty bibliography.
  if (!sourceCount) contentBlocks.push(...manualBlocks.splice(0));
  return { contentBlocks, manualBlocks, sourceBlocks, sourceCount };
}
