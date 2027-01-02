type LocationKind = "district" | "city";

// Keep this list to verified spelling variants of the same administrative
// place. Do not fold neighboring towns, city districts or diacritics.
const aliases: Record<LocationKind, readonly (readonly string[])[]> = {
  district: [["Nové Mesto nad Váhom", "Nové Mesto n.Váhom"]],
  city: [],
};

export function isKosiceDistrict(value: string) {
  return /^Košice\s*[-–—]\s*okolie$/iu.test(value.trim());
}

function locationAliases(kind: LocationKind, value: string) {
  if (kind === "city" && !isKosiceDistrict(value)) {
    const parts = /^(Bratislava|Košice)\s*[-–—]\s*(.+)$/u.exec(value.trim());
    if (parts) {
      const [, city, area] = parts;
      return [
        ...new Set(
          [" – ", " - ", "-", "–", " — ", "—", " -", "- ", " –", "– ", " —", "— "]
            .map((separator) => city + separator + area)
            .concat(value),
        ),
      ];
    }
  }
  return aliases[kind].find((group) => group.includes(value));
}

export function canonicalDirectoryLocation(kind: LocationKind, value: string): string {
  return locationAliases(kind, value)?.[0] ?? value;
}

export function directoryLocationOptions(kind: LocationKind, values: string[]): string[] {
  const seenAliases = new Set<string>();
  return values.flatMap((value) => {
    if (kind === "city" && isKosiceDistrict(value)) return [];
    const group = locationAliases(kind, value);
    if (!group) return [value];
    const canonical = group[0];
    if (seenAliases.has(canonical)) return [];
    seenAliases.add(canonical);
    return [canonical];
  });
}

/** Reuse the same match for listing and cascading facets without modifying stored addresses. */
export function directoryLocationMatch(kind: LocationKind, expression: string, value: string) {
  const values = locationAliases(kind, value) ?? [value];
  const sql =
    values.length === 1
      ? `${expression} = ?`
      : `${expression} IN (${values.map(() => "?").join(", ")})`;
  return { sql, values };
}
