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

/** Static, caller-owned SQL projection; never pass user input as expression. */
export function normalizedArticleSearchProjection(expression: string) {
  let projection = `SELECT id, lower(${expression}) AS archive_text FROM managed_articles`;
  const replacements = accentPairs.flatMap(([letters, ascii]) =>
    Array.from(letters).flatMap((letter) => [[letter, ascii], [letter.toUpperCase(), ascii]]),
  );
  // Chunk static unicode folding into small nested SELECTs so D1/SQLite never
  // has to parse a deeply nested expression. No article bodies are selected.
  for (let offset = 0; offset < replacements.length; offset += 12) {
    const folded = replacements.slice(offset, offset + 12).reduce(
      (value, [letter, ascii]) => `replace(${value}, '${letter}', '${ascii}')`, "archive_text",
    );
    projection = `SELECT id, ${folded} AS archive_text FROM (${projection})`;
  }
  // Imported NFD spellings use these combining marks.
  const normalized = [768, 769, 770, 771, 776, 778, 780, 807].reduce(
    (value, code) => `replace(${value}, char(${code}), '')`, "archive_text",
  );
  return `SELECT id, ${normalized} AS archive_text FROM (${projection})`;
}

function archiveSearchProjection() {
  const expression = "COALESCE(title,'') || ' ' || COALESCE(excerpt,'') || ' ' || COALESCE(category,'') || ' ' || CASE portal_section WHEN 'steniatka' THEN 'Šteniatka' WHEN 'novinky' THEN 'Novinky' ELSE '' END";
  return normalizedArticleSearchProjection(expression);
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
    // D1 rejects complex LIKE/GLOB patterns. instr is an exact substring
    // match (no wildcard syntax), and terms remain bound SQL values.
    conditions.push(`id IN (SELECT id FROM (${archiveSearchProjection()}) WHERE ${terms.map(() => "instr(archive_text, ?) > 0").join(" AND ")})`);
    bindings.push(...terms);
  }
  return { where: conditions.join(" AND "), bindings };
}
