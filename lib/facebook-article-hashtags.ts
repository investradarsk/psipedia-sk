export type FacebookHashtagArticle = { title: string; excerpt?: string; category?: string };

const TOPICS: ReadonlyArray<readonly [string, RegExp]> = [
  ["PostrojPrePsa", /\bpostroj[a-z]*\b/],
  ["ObojokPrePsa", /\boboj(?:ok|k[a-z]+)\b/],
  ["Vodidlo", /\bvodidl[a-z]+\b/],
  ["VybavaPrePsa", /\b(?:vybav|postroj|obojok|obojk|vodidl|gps|lokator)[a-z]*\b/],
  ["VychovaSteniatka", /\b(?:steniat|stena|stenat|stenac)[a-z]*\b/],
  ["SocializaciaPsa", /\bsocializ[a-z]+\b/],
  ["VycvikPsa", /\b(?:vycvik|trenov|trening|poslusn|privolan)[a-z]*\b/],
  ["PrechadzkySoPsom", /\b(?:prechadzk|vencen)[a-z]+\b/],
  ["SpravaniePsov", /\b(?:spravan|reaktiv|agresi|strach|stekan)[a-z]*\b/],
  ["ZdraviePsa", /\b(?:zdravi|veterinar|ockov|ochoren|liecb)[a-z]*\b/],
  ["VyzivaPsa", /\b(?:vyziv|krmiv|krmen|granul|barf)[a-z]*\b/],
  ["StarostlivostOPsa", /\b(?:starostliv|hygien|srst|labk|kupani)[a-z]*\b/],
  ["PsiSenior", /\b(?:senior|starsi pes|starsieho psa|starnut)[a-z]*\b/],
  ["PsiePlemena", /\b(?:plemen|chovatel|chovnost|fci|retriev|ovciak|terier)[a-z]*\b/],
  ["PsieSporty", /\b(?:agility|canicross|nosework|obedience|mushing|bikejoring|sport)[a-z]*\b/],
  ["VyletySoPsom", /\b(?:turisti|vylet|dovolenk|cestov|ubytov)[a-z]*\b/],
  ["AdopciaPsa", /\b(?:adopc|adopt|utulok|utulk|zachran)[a-z]*\b/],
  ["Canisterapia", /\bcanisterap[a-z]*\b/],
  ["NovinkyZoSvetaPsov", /\b(?:novink|vyskum|studi)[a-z]+\b/],
];

function normalize(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function topicText(value = "") {
  return normalize(value.slice(0, 1600).replace(/https?:\/\/\S+/gi, " ").replace(/<[^>]*>/g, " "));
}

export function suggestFacebookArticleHashtags({ title, excerpt, category }: FacebookHashtagArticle): string[] {
  const sources = [topicText(title), topicText(excerpt), topicText(category)];
  const matched = TOPICS.map(([tag, pattern], index) => {
    const source = sources.findIndex(text => pattern.test(text));
    return { tag, index, score: source < 0 ? 0 : sources.length - source };
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score || a.index - b.index);
  // Don't invent a specific subject from an ambiguous title or rubric.
  return ["Psipedia", ...matched.map(item => item.tag), "ZivotSoPsom", "Psy"]
    .slice(0, Math.min(5, Math.max(3, matched.length + 1))).map(tag => "#" + tag);
}

export function appendFacebookArticleHashtags(caption: string, suggestions: readonly string[], maximum = 15000): string {
  const seen = new Set(Array.from(caption.matchAll(/(?<![\p{L}\p{M}\p{N}_])#[\p{L}\p{M}\p{N}_]+/gu), tag => normalize(tag[0])));
  let next = caption;
  let added = 0;
  for (const tag of suggestions.slice(0, 5)) {
    const key = normalize(tag);
    if (!/^#[\p{L}\p{N}][\p{L}\p{M}\p{N}_]{0,47}$/u.test(tag) || seen.has(key)) continue;
    const separator = !next ? "" : added ? " " : next.endsWith("\n\n") ? "" : next.endsWith("\n") ? "\n" : "\n\n";
    if (next.length + separator.length + tag.length > maximum) break;
    next += separator + tag;
    seen.add(key);
    added++;
  }
  return next;
}
