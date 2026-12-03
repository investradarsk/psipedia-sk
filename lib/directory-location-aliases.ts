type LocationKind = "district" | "city";

// Keep this list to verified spelling variants of the same administrative
// place. Do not fold neighboring towns, city districts or diacritics.
const aliases: Record<LocationKind, readonly (readonly string[])[]> = {
  district: [["Nové Mesto nad Váhom", "Nové Mesto n.Váhom"]],
  city: [["Bratislava – Dúbravka", "Bratislava - Dúbravka", "Bratislava-Dúbravka"]],
};

export function canonicalDirectoryLocation(kind: LocationKind, value: string): string {
  return aliases[kind].find((group) => group.includes(value))?.[0] ?? value;
}

export function directoryLocationOptions(kind: LocationKind, values: string[]): string[] {
  const seenAliases = new Set<string>();
  return values.flatMap((value) => {
    const group = aliases[kind].find((entry) => entry.includes(value));
    if (!group) return [value];
    const canonical = group[0];
    if (seenAliases.has(canonical)) return [];
    seenAliases.add(canonical);
    return [canonical];
  });
}

/** Reuse the same match for listing and cascading facets without modifying stored addresses. */
export function directoryLocationMatch(kind: LocationKind, expression: string, value: string) {
  const values = aliases[kind].find((group) => group.includes(value)) ?? [value];
  const sql =
    values.length === 1
      ? `${expression} = ?`
      : `${expression} IN (${values.map(() => "?").join(", ")})`;
  return { sql, values };
}
