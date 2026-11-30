type FieldObservation = { present:false } | { present:true; value:unknown };

export const ESHOP_V2_FIELDS = {
  name: "Názov",
  websiteUrl: "Web",
  description: "Popis",
  sourceUrl: "Zdroj",
  focusTags: "Zameranie",
  logoUrl: "Logo URL",
} as const;
export type EshopV2Field = keyof typeof ESHOP_V2_FIELDS;

export function observeEshopV2Property(properties: Record<string, unknown> | undefined, field: EshopV2Field): FieldObservation {
  const property = properties?.[ESHOP_V2_FIELDS[field]] as Record<string, unknown> | undefined;
  if (!property) return { present: false };
  const type = field === "name" ? "title" : field === "description" ? "rich_text" : field === "focusTags" ? "multi_select" : "url";
  if (property.type !== type) return { present: false };
  const raw = property[type];
  if (type === "url") return raw === null || typeof raw === "string"
    ? { present: true, value: typeof raw === "string" ? raw.trim() : "" } : { present: false };
  if (!Array.isArray(raw) || raw.length >= 25) return { present: false };
  if (type === "multi_select") {
    if (raw.length > 12 || raw.some(item => typeof item?.name !== "string" || !item.name.trim())) return { present: false };
    const tags = raw.map(item => item.name.trim());
    if (new Set(tags.map(tag => tag.toLocaleLowerCase("sk-SK"))).size !== tags.length) return { present: false };
    return { present: true, value: tags };
  }
  if (raw.some(item => typeof item?.plain_text !== "string")) return { present: false };
  return { present: true, value: raw.map(item => item.plain_text).join("").replace(/\r\n?/g, "\n").trim() };
}
