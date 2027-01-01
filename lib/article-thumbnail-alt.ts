/** A thumbnail inside a named article link must not repeat the same headline.
 * Keep editorially supplied scene descriptions, but silence title-only and
 * historical generated placeholders in the row's accessible link name. */
export function articleRowThumbnailAlt(alt: string, title?: string) {
  const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLocaleLowerCase("sk");
  const text = normalize(alt);
  const headline = title ? normalize(title) : "";
  if (!text || text === "ilustračná fotografia k článku") return "";
  if (headline && (text === headline || text === `ilustračná fotografia k článku: ${headline}`)) return "";
  return alt;
}
