// Keep public searches literal; SQL LIKE metacharacters must not act as filters.
export function normalizeLostFoundSearch(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

export function literalLostFoundLikePattern(value: string) {
  return "%" + normalizeLostFoundSearch(value).replace(/[!%_]/g, (symbol) => "!" + symbol) + "%";
}

// SQLite lower() is ASCII-only, so explicitly fold both cases of Slovak letters.
const slovakLetters = "ÁÄČĎÉÍĹĽŇÓÔŔŠŤÚÝŽ";

export function normalizedLostFoundLocationSql(field: "r.district" | "r.city" | "r.location_description") {
  let sql = `lower(COALESCE(${field}, ''))`;
  for (const letter of slovakLetters) {
    const target = normalizeLostFoundSearch(letter);
    sql = `replace(replace(${sql}, '${letter}', '${target}'), '${letter.toLowerCase()}', '${target}')`;
  }
  return sql;
}
