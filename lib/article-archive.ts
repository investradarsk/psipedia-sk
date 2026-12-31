import { articleSearchTerms, matchesArticleText } from "./article-search-text.ts";

export const ARTICLE_ARCHIVE_PAGE_SIZE = 12;
export const ARTICLE_ARCHIVE_INDEX_OPTIONS = { indexPagination: true, paginationParam: "strana" } as const;

export const archiveCategories = [
  { slug: "", label: "Všetky" },
  { slug: "novinky", label: "Novinky", section: "novinky" },
  { slug: "steniatka", label: "Šteniatka", section: "steniatka" },
  { slug: "plemena", label: "Plemená" },
  { slug: "vycvik", label: "Výcvik" },
  { slug: "zdravie", label: "Zdravie" },
  { slug: "vyziva", label: "Výživa" },
  { slug: "zivot-so-psom", label: "Život so psom" },
] as const;

type ArchiveCategory = (typeof archiveCategories)[number];
export type ArticleArchiveState = { category: ArchiveCategory; query: string; page: number };
type Params = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] ?? "" : value ?? "";

export function parseArticleArchive(params: Params = {}): ArticleArchiveState {
  const pageValue = first(params.strana).trim();
  const requested = /^[1-9]\d*$/.test(pageValue) ? Number(pageValue) : 1;
  return {
    category: archiveCategories.find((category) => category.slug === first(params.tema)) ?? archiveCategories[0],
    query: first(params.hladat).trim().slice(0, 100),
    page: Number.isSafeInteger(requested) && requested > 0 ? Math.min(requested, 10000) : 1,
  };
}

export function articleArchiveHref(state: ArticleArchiveState, page = state.page) {
  const params = new URLSearchParams();
  if (state.category.slug) params.set("tema", state.category.slug);
  if (state.query) params.set("hladat", state.query);
  if (page > 1) params.set("strana", String(page));
  return params.size ? `/clanky?${params}` : "/clanky";
}

export function archiveArticleMatches(
  article: { title: string; excerpt: string; category: string; portalSection?: string },
  state: ArticleArchiveState,
) {
  const selected = state.category;
  const sectionName = article.portalSection === "steniatka" ? "Šteniatka" : article.portalSection === "novinky" ? "Novinky" : "";
  const categoryMatches = !selected.slug || ("section" in selected
    ? article.portalSection === selected.section : article.category === selected.label);
  return categoryMatches && matchesArticleText(`${article.title} ${article.excerpt} ${article.category} ${sectionName}`, articleSearchTerms(state.query));
}

// SQLite's lower()/NOCASE handle ASCII only. Normalize the accents used in
// Slovak/Czech text explicitly (including uppercase, common foreign names),
// so a query without diacritics matches the same tokens as the legacy UI.
const accentPairs = [
  ["áàâäãå", "a"], ["čćç", "c"], ["ď", "d"], ["éèêëě", "e"], ["íìîï", "i"],
  ["ĺľ", "l"], ["ňńñ", "n"], ["óòôöõ", "o"], ["ŕř", "r"], ["šś", "s"], ["ť", "t"],
  ["úùûüů", "u"], ["ýÿ", "y"], ["žźż", "z"],
] as const;

function archiveGlobTerm(term: string) {
  // GLOB character sets handle accented variants without building a huge
  // nested replace() expression (or materializing the archive in JS).
  const pattern = Array.from(term, (character) => {
    const letters = accentPairs.find(([, ascii]) => ascii === character)?.[0];
    if (letters) return `[${character}${letters}${letters.toUpperCase()}]`;
    if ("*?[]".includes(character)) return `[${character}]`;
    const upper = character.toUpperCase();
    return upper !== character && upper.length === 1 && character.charCodeAt(0) > 127
      ? `[${character}${upper}]` : character;
  }).join("");
  return `*${pattern}*`;
}

export function buildArticleArchiveFilter(state: ArticleArchiveState, nowIso: string) {
  const conditions = ["(status = 'published' OR (status = 'scheduled' AND published_at <= ?))"];
  const bindings: string[] = [nowIso];
  if (state.category.slug) {
    if ("section" in state.category) {
      conditions.push("portal_section = ?");
      bindings.push(state.category.section);
    } else {
      conditions.push("category = ?");
      bindings.push(state.category.label);
    }
  }
  const terms = articleSearchTerms(state.query);
  if (terms.length) {
    const expression = "COALESCE(title,'') || ' ' || COALESCE(excerpt,'') || ' ' || COALESCE(category,'') || ' ' || CASE portal_section WHEN 'steniatka' THEN 'Šteniatka' WHEN 'novinky' THEN 'Novinky' ELSE '' END";
    // NFC is normal in stored text; additionally ignore common combining marks
    // for imported decomposed Slovak/Czech spellings.
    const normalized = [768, 769, 770, 771, 776, 778, 780, 807].reduce(
      (value, code) => `replace(${value}, char(${code}), '')`, `lower(${expression})`,
    );
    for (const term of terms) {
      conditions.push(`${normalized} GLOB ?`);
      bindings.push(archiveGlobTerm(term));
    }
  }
  return { where: conditions.join(" AND "), bindings };
}
