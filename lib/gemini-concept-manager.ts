export function geminiConceptDate(value: string): string {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat("sk-SK", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Bratislava",
  }).format(parsed);
}

/** Accent-insensitive native concept search. */
export function geminiConceptMatchesSearch(
  draft: { name: string; city?: string | null }, search: string,
): boolean {
  const fold = (value: string) => value.normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("sk-SK");
  const query = fold(search.trim());
  return !query || fold(draft.name).includes(query) || fold(draft.city ?? "").includes(query);
}
