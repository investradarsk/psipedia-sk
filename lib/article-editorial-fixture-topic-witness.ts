export const editorialTopicsProperty = "Témy článku";
type JSONObject = Record<string, unknown>;
export type EditorialTopicOption = { id: string; name: string };
export type EditorialTopicWitness = { propertyId: string; scope: EditorialTopicOption[]; desired: EditorialTopicOption[]; admin: string };

function record(value: unknown): JSONObject | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JSONObject : undefined;
}

function opaqueId(value: unknown): value is string {
  return typeof value === "string" && value.length <= 160 && /^\S+$/.test(value) &&
    !["__proto__", "prototype", "constructor"].includes(value);
}

function normalizedId(value: unknown) {
  return typeof value === "string" ? value.replaceAll("-", "").toLowerCase() : "";
}

function labelKey(value: string) {
  return value.trim().replace(/\s+/g, " ").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** Resolve IDs from a fresh page and data-source schema; labels are never sent
 * to Notion because a label PATCH can implicitly create a new option. */
export function proveEditorialTopicOptions(
  sourceValue: unknown, configuredId: string, pageCell: unknown,
  wanted: readonly string[], previous?: EditorialTopicWitness,
): Omit<EditorialTopicWitness, "admin"> {
  const source = record(sourceValue);
  const props = record(source?.properties);
  const schema = record(props?.[editorialTopicsProperty]);
  const schemaOptions = record(schema?.multi_select);
  const cell = record(pageCell);
  const expectedId = normalizedId(configuredId);
  if (!/^[a-f0-9]{32}$/.test(expectedId) || source?.object !== "data_source" ||
      normalizedId(source.id) !== expectedId || !props || schema?.type !== "multi_select" ||
      !opaqueId(schema.id) || schema.id !== cell?.id || cell.type !== "multi_select" ||
      schemaOptions?.has_more === true || !Array.isArray(schemaOptions?.options) ||
      cell.has_more === true || !Array.isArray(cell.multi_select) ||
      Object.entries(props).some(([name, p]) => name !== editorialTopicsProperty &&
        (name === schema.id || record(p)?.id === schema.id))) {
    throw Error("NOTION_ARTICLE_FIXTURE_TOPIC_SCHEMA_UNVERIFIED");
  }
  const labels = new Map<string, EditorialTopicOption>(), keys = new Set<string>(), ids = new Set<string>();
  for (const raw of schemaOptions.options) {
    const option = record(raw);
    if (!opaqueId(option?.id) || typeof option?.name !== "string" || !option.name.trim())
      throw Error("NOTION_ARTICLE_FIXTURE_TOPIC_SCHEMA_UNVERIFIED");
    const key = labelKey(option.name);
    if (keys.has(key) || ids.has(option.id))
      throw Error("NOTION_ARTICLE_FIXTURE_TOPIC_SCHEMA_AMBIGUOUS");
    keys.add(key);
    ids.add(option.id);
    labels.set(option.name, { id: option.id, name: option.name });
  }
  const selected = new Set<string>();
  for (const raw of cell.multi_select) {
    const option = record(raw);
    if (!opaqueId(option?.id) || typeof option?.name !== "string" || selected.has(option.name) ||
        labels.get(option.name)?.id !== option.id)
      throw Error("NOTION_ARTICLE_FIXTURE_TOPIC_SELECTION_UNVERIFIED");
    selected.add(option.name);
  }
  const resolve = (label: string) => {
    const answer = labels.get(label);
    if (!answer) throw Error("NOTION_ARTICLE_FIXTURE_TOPIC_OPTION_UNKNOWN");
    return answer;
  };
  if (wanted.length >= 25 || new Set(wanted).size !== wanted.length)
    throw Error("NOTION_ARTICLE_FIXTURE_TOPIC_OPTION_UNKNOWN");
  const desired = [...wanted].sort().map(resolve);
  if (previous && (previous.propertyId !== schema.id ||
      previous.scope.some(o => labels.get(o.name)?.id !== o.id) ||
      JSON.stringify(desired) !== JSON.stringify(previous.desired)))
    throw Error("NOTION_ARTICLE_FIXTURE_TOPIC_SCHEMA_CHANGED");
  return { propertyId: schema.id, scope: [...new Set([...wanted, ...selected])].sort().map(resolve), desired };
}

export const editorialTopicAssignmentQuery = `SELECT json_group_array(json_array(topic_id,label,is_active,label_matches)) AS topics FROM (
  SELECT a.topic_id,t.label,t.is_active,(SELECT count(*) FROM article_topics same WHERE same.label=t.label) AS label_matches
  FROM article_topic_assignments a LEFT JOIN article_topics t ON t.id=a.topic_id
  WHERE a.article_id=? ORDER BY a.topic_id
)`;

export function editorialTopicAssignments(topics: unknown): string | undefined {
  if (!Array.isArray(topics)) return undefined;
  const rows: Array<[number, string, number, number]> = [];
  for (const raw of topics) {
    const t = record(raw);
    if (!t || typeof t.id !== "number" || !Number.isSafeInteger(t.id) || t.id < 1 ||
        typeof t.label !== "string" || t.isActive !== true) return undefined;
    rows.push([t.id, t.label, 1, 1]);
  }
  if (new Set(rows.map(t => t[0])).size !== rows.length) return undefined;
  return JSON.stringify(rows.sort((a,b) => a[0] - b[0]));
}
