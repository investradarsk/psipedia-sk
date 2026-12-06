/** Display only measurements present in the source; keep its original explanation available. */
export function breedComparisonValue(value: string, kind?: "height" | "weight" | "lifespan") {
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return { summary: "Neuvedené", explanation: "" };
  if (text.length <= 70) return { summary: text, explanation: "" };
  if (kind === "weight" && /(?:štandard|FCI).{0,60}neurčuje/iu.test(text)) {
    return { summary: "Hmotnosť nie je v štandarde určená", explanation: text };
  }
  if (kind) {
    const unit = kind === "height" ? "cm" : kind === "weight" ? "kg" : "(?:rokov|roky|roka|rok)";
    const measured = new RegExp(
      `\\d+(?:[.,]\\d+)?(?:\\s*(?:[–—-]|až)\\s*\\d+(?:[.,]\\d+)?)?\\s*${unit}(?![\\p{L}])`,
      "giu",
    );
    const values = [...text.matchAll(measured)].map((match) => match[0]);
    if (values.length) {
      const approximate = /orientač|približ|zvyčajne/iu.test(text) ? "Orientačne " : "";
      return { summary: approximate + [...new Set(values)].join(" / "), explanation: text };
    }
  }
  // Do not cut prose mid-word, nor fabricate a measurement when none was supplied.
  return { summary: "Pozrieť podrobnosti", explanation: text };
}

/** Compact dimensions shared by atlas cards and the public profile.
 * Keep actual measurements, bounds and their labels; never turn a tolerance
 * into a height or manufacture one interval from two sex-specific facts.
 */
export function compactBreedDimension(value: string, kind: "height" | "weight"): string {
  const unit = kind === "height" ? "cm" : "kg";
  const original = value.replace(/\s+/g, " ").trim();
  if (!original || /(?:neurčuje|nie je určen[áý]|neuvádza)/iu.test(original)) return "";
  const text = original
    .replace(/\([^)]*(?:toleranci|odchýlk|±)[^)]*\)/giu, "")
    .replace(/(?:±|\+\/-)\s*\d+(?:[.,]\d+)?\s*(?:cm|kg)\b/giu, "");
  const number = "\\d+(?:[.,]\\d+)?";
  const qualifier = "(?:do|od|minimálne|maximálne|najmenej|najviac|približne|orientačne|zvyčajne|cca\\.?|až)";
  const measured = new RegExp(
    "(?<![\\p{L}\\d.,+−-])(?:(" + qualifier + ")\\s+)?(" + number + ")" +
    "(?:\\s*(?:[–—-]|až)\\s*(" + number + "))?\\s*" + unit + "(?![\\p{L}])",
    "giu",
  );
  const spans = [...text.matchAll(measured)];
  if (!spans.length || spans.length > 2) return "";
  const values = spans.map((match, index) => {
    const prefix = text.slice(index ? spans[index - 1].index! + spans[index - 1][0].length : 0, match.index);
    const sex = spans.length === 2 ? /\b(pes|psy|suka|suky|sučky|sučka)\s*:?\s*$/iu.exec(prefix)?.[1] : "";
    const lo = match[2].replace(".", ",");
    const hi = match[3]?.replace(".", ",");
    return [sex, match[1]?.toLowerCase(), lo + (hi && hi !== lo ? "–" + hi : "") + " " + unit].filter(Boolean).join(" ");
  });
  return [...new Set(values)].join(" / ");
}
