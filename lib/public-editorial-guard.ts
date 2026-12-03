/**
 * Shared boundary between publishable article content and Notion-only work notes.
 * Photo license attribution is handled separately: it must never disappear
 * unless the public article has an equivalent image-credit field.
 */
function normalizedEditorialText(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("sk")
    .replace(/[‐‑–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim().replace(/[:.]+$/, "");
}

export function isPrivateEditorialArticleHeading(value: string): boolean {
  const heading = normalizedEditorialText(value);
  return /^(?:psipedia bloky|pred publikovanim|synchronizacny manifest(?: psipedia bloky)?|socialne siete\s*-\s*(?:interny|redakcny) navrh|redakcne (?:poznamky|pokyny|podklady|instrukcie)(?:\s*-.*)?|redakcne prvky pre (?:administraciu|psipedia admin)|interne redakcne poznamky|technicke poznamky pre administraciu)$/.test(heading);
}

const articleUrlPlaceholder = /\[URL\s+článku\s+po\s+publikovaní\]/giu;

export function stripArticleUrlPlaceholder(value: string): string {
  return value.replace(articleUrlPlaceholder, "");
}

/** A generic social heading can introduce real reader-facing prose. The
 * legacy paragraph format also needs an explicit editorial marker to qualify. */
export function isNotionOnlySocialDraftHeading(
  value: string,
  subsections: readonly string[],
  paragraphs: readonly string[] = [],
): boolean {
  if (normalizedEditorialText(value) !== "socialne siete") return false;
  const normalized = new Set(subsections.map(normalizedEditorialText));
  if (normalized.has("facebook") && normalized.has("instagram")) return true;
  const platformPosts = paragraphs.filter(paragraph => /^(?:facebook|instagram)\s*:/.test(normalizedEditorialText(paragraph)));
  return platformPosts.some(paragraph => /^facebook\s*:/.test(normalizedEditorialText(paragraph)))
    && platformPosts.some(paragraph => /^instagram\s*:/.test(normalizedEditorialText(paragraph)))
    && platformPosts.some(paragraph => stripArticleUrlPlaceholder(paragraph) !== paragraph || /(?:^|\s)#psipedia\b/i.test(paragraph));
}

export function isPhotoAttributionHeading(value: string): boolean {
  const heading = normalizedEditorialText(value);
  return heading === "fotografia a licencia" || heading === "fotografia - licencia";
}

/** A Notion template callout is editorial guidance, never prose or a public tip.
 * Exclude only the instructional block, not the article paragraphs after it. */
export function isInternalArticleInstructionText(value: string): boolean {
  const note = normalizedEditorialText(value);
  return note.startsWith("tato sekcia je zdrojom obsahu pre synchronizaciu")
    || note.startsWith("odtialto az po koniec stranky patri iba verejny text clanku")
    || note.startsWith("nazov clanku patri iba do databazoveho pola");
}

/** Prevent unpublished review directives in old breed-sport notes from leaking. */
export function isInternalBreedSportNote(value: string): boolean {
  const note = normalizedEditorialText(value);
  return /\b(?:redakcne hodnotenie|redakcna kontrola|redakcny audit|finalny audit|finalne overit|finalna kontrola|pred publikovanim|overit pred publikovanim|overit zdroje)\b/.test(note);
}

/** Extract a photo license only when author, source and a known license are explicit. */
export function photoCreditFromNotionAttribution(value: string): string {
  const author = value.match(/\bautor\s*:\s*([^;\n]+)/i)?.[1]?.trim() ?? "";
  const source = value.match(/\bzdroj\s*:\s*([^;\n]+)/i)?.[1]?.trim() ?? "";
  let license = value.match(/\blicencia\s*:\s*([^;\n]+)/i)?.[1]?.trim() ?? "";
  license = license.split(/\.\s+(?=[A-ZÁČĎÉÍĽŇÓÔŔŠŤÚÝŽ])/u, 1)[0].replace(/[.;\s]+$/, "");
  if (!author || !source || !license || !/(?:creative commons|cc\s*0|cc\s*by|public domain|verejn[áa]\s+dom[ée]na|pexels license|unsplash license)/i.test(license)) return "";
  return [author, source, license].join(" · ").slice(0, 240);
}

/** The free-form credit may be partial. Do not hide the original license paragraph. */
export function hasCompletePublicPhotoCredit(credit: string | null | undefined, sourceUrl: string | null | undefined): boolean {
  return Boolean(credit?.trim() && /^https?:\/\//i.test(sourceUrl ?? "")
    && /(?:creative commons|cc\s*0|cc\s*by|public domain|verejn[áa]\s+dom[ée]na|pexels license|unsplash license|vlastn[áa] fotografia)/i.test(credit));
}
