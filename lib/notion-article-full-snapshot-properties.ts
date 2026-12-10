import type { ArticleFullSnapshot } from "./article-full-snapshot";

type Property = Record<string, unknown>;
export type NotionSnapshotProperties = Record<string, Property>;
type ScalarKeys = "slug" | "title" | "excerpt" | "category" | "portalSection" |
  "portalSubpage" | "newsCategory" | "status" | "author" | "authorProfileId" |
  "imageUrl" | "imageAlt" | "imageCaption" | "imageCredit" | "imageCreditUrl" |
  "readingMinutes" | "publishedAt" | "contentUpdatedAt" | "showUpdated" |
  "socialCaption" | "seoTitle" | "metaDescription" | "canonicalUrl" | "noindex" |
  "focusKeyword" | "ogTitle" | "ogDescription" | "ogImageUrl" |
  "thumbnailImageDisplay" | "detailImageDisplay";
export type ArticleScalarSnapshot = Pick<ArticleFullSnapshot, ScalarKeys>;

// The remaining snapshot keys are supplied by the lossless body/media/relation
// adapter. Never fill them with guesses or copy them from destination history.
const subpages = {
  starostlivost: {
    zdravie: "Zdravie", vyziva: "Výživa", vycvik: "Každodenná výchova",
    spravanie: "Správanie", "srst-a-hygiena": "Srsť a hygiena", senior: "Psí senior",
  },
  aktivity: {
    "psie-sporty": "Psie športy", trening: "Tréning", "vylety-so-psom": "Výlety so psom",
    "dog-friendly-miesta": "Dog-friendly miesta", "dovolenka-so-psom": "Dovolenka so psom",
  },
  steniatka: {
    "pred-kupou-psa": "Pred kúpou psa", "vyber-plemena": "Výber plemena",
    "vyber-chovatela": "Výber chovateľa", "prve-dni": "Prvé dni doma",
    socializacia: "Socializácia", hygiena: "Hygiena", krmenie: "Kŕmenie",
    "ockovanie-a-zdravie": "Očkovanie a zdravie", "vycvik-steniatka": "Výcvik šteniatka",
    "rast-a-vyvoj": "Rast a vývoj", puberta: "Puberta",
  },
  recenzie: {
    krmiva: "Krmivá", maskrty: "Maškrty", hracky: "Hračky",
    "postroje-a-vodidla": "Postroje a vodidlá", "gps-lokatory": "GPS lokátory",
    peleche: "Pelechy", cestovanie: "Cestovanie", "vycvikova-vybava": "Výcviková výbava",
  },
} as const satisfies Record<string, Record<string, string>>;
export type ArticleAuthorOption = { id: number; name: string };
export type ArticleNotionScalarOptions = {
  authors: readonly ArticleAuthorOption[];
  // Populate from current Admin settings; static fallback covers verified
  // taxonomy on 2026-12-10, not future changes.
  subpages?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  siteUrl: string;
};
const simple = [
  ["slug", "Slug", "rich_text"], ["title", "Názov", "title"], ["excerpt", "Perex", "rich_text"],
  ["category", "Kategória článku (Admin)", "select"], ["portalSection", "Sekcia portálu", "select"],
  ["newsCategory", "Typ novinky (Admin)", "select"], ["status", "Stav článku (Admin)", "select"],
  ["imageUrl", "Hlavný obrázok URL", "url"], ["imageAlt", "Alt text obrázka", "rich_text"],
  ["imageCaption", "Popis fotografie", "rich_text"], ["imageCredit", "Kredit fotografie", "rich_text"],
  ["imageCreditUrl", "Zdroj obrázka", "url"], ["readingMinutes", "Čas čítania (minúty)", "number"],
  ["publishedAt", "Dátum publikácie", "date"], ["contentUpdatedAt", "Dátum poslednej aktualizácie", "date"],
  ["showUpdated", "Zobraziť aktualizáciu", "checkbox"], ["socialCaption", "Popis na sociálne siete", "rich_text"],
  ["seoTitle", "SEO title", "rich_text"], ["metaDescription", "Meta description", "rich_text"],
  ["canonicalUrl", "Canonical URL", "url"], ["noindex", "Noindex", "checkbox"],
  ["focusKeyword", "Hlavné kľúčové slovo", "rich_text"], ["ogTitle", "OG title", "rich_text"],
  ["ogDescription", "OG popis", "rich_text"], ["ogImageUrl", "OG obrázok", "url"],
] as const;
const nullableText = new Set(["imageAlt", "imageCaption", "imageCredit"]);
const nullableSelect = new Set(["newsCategory"]);
function encode(type: string, value: unknown): Property {
  if (type === "title" || type === "rich_text") {
    const chars = Array.from(String(value ?? ""));
    const parts = [];
    for (let i = 0; i < chars.length; i += 900) {
      parts.push({type: "text", text: {content: chars.slice(i, i + 900).join("")}});
    }
    return {[type]: parts};
  }
  if (type === "select") return {select: value == null || value === "" ? null : {name: value}};
  if (type === "date") return {date: value == null || value === "" ? null : {start: value}};
  if (type === "url") return {url: value === "" ? null : value};
  return {[type]: value};
}
function decode(properties: NotionSnapshotProperties, name: string, type: string): unknown {
  const prop = properties[name];
  if (!prop || prop.has_more === true || (prop.type != null && prop.type !== type) ||
      !Object.hasOwn(prop, type) || prop[type] === undefined) {
    throw Error("ARTICLE_NOTION_PROPERTY_UNREADABLE:" + name);
  }
  const value = prop[type];
  if (type === "title" || type === "rich_text") {
    if (!Array.isArray(value)) throw Error("ARTICLE_NOTION_TEXT_INVALID:" + name);
    return value.map(part => {
      if (typeof part?.plain_text === "string") return part.plain_text;
      if (part?.type === "text" && typeof part.text?.content === "string") return part.text.content;
      throw Error("ARTICLE_NOTION_TEXT_INVALID:" + name);
    }).join("");
  }
  if (type === "select" || type === "date") {
    if (value === null) return null;
    const field = type === "select" ? "name" : "start";
    if (typeof (value as Record<string, unknown>)?.[field] !== "string") throw Error("ARTICLE_NOTION_OPTION_INVALID:" + name);
    const result=(value as Record<string, unknown>)[field] as string;
    return type==="date"?new Date(result).toISOString():result;
  }
  if (type === "number" && (value === null || typeof value === "number" && Number.isFinite(value))) return value;
  if (type === "url" && (value === null || typeof value === "string")) return value;
  if (type === "checkbox" && typeof value === "boolean") return value;
  throw Error("ARTICLE_NOTION_PROPERTY_INVALID:" + name);
}
function absolute(value: unknown, siteUrl: string) {
  return typeof value === "string" && value.startsWith("/") ? new URL(value, siteUrl).href : value;
}
function relativeMedia(value: unknown, siteUrl: string) {
  if (typeof value !== "string" || !value) return null;
  const parsed = new URL(value, siteUrl);
  return parsed.origin === new URL(siteUrl).origin && /^\/(media|images)\//.test(parsed.pathname)
    ? parsed.pathname + parsed.search + parsed.hash : value;
}
function areas(section: string, options: ArticleNotionScalarOptions): Readonly<Record<string, string>> {
  return (options.subpages ?? subpages)[section as keyof typeof subpages] ?? {};
}
const displays = [
  ["thumbnailImageDisplay", "Náhľad", ["auto", "crop", "blur"]],
  ["detailImageDisplay", "Detail", ["natural", "crop", "blur"]],
] as const;
export function encodeNotionArticleScalars(snapshot: ArticleScalarSnapshot, options: ArticleNotionScalarOptions): NotionSnapshotProperties {
  const result: NotionSnapshotProperties = {};
  for (const [key, name, type] of simple) {
    const value = key === "imageUrl" || key === "ogImageUrl" ? absolute(snapshot[key], options.siteUrl) : snapshot[key];
    result[name] = encode(type, value);
  }
  const area = snapshot.portalSubpage ? areas(snapshot.portalSection, options)[snapshot.portalSubpage] : null;
  if (snapshot.portalSubpage && !area) throw Error("ARTICLE_NOTION_SUBPAGE_UNKNOWN:" + snapshot.portalSubpage);
  result["Podsekcia"] = encode("select", area);
  // Same author choices as Admin, including the existing legacy-name mode.
  // Never invent an ID for an old custom name.
  if(snapshot.authorProfileId===null){
    result["Autor článku (Admin)"]=encode("select","Vlastné / legacy meno");
    result["Redakčný autor"]=encode("rich_text",snapshot.author);
  }else{
    if(!options.authors.some(author=>author.id===snapshot.authorProfileId&&author.name===snapshot.author))
      throw Error("ARTICLE_NOTION_AUTHOR_UNKNOWN:"+snapshot.author);
    result["Autor článku (Admin)"]=encode("select",snapshot.author);
    result["Redakčný autor"]=encode("rich_text",snapshot.author);
  }
  result["Autor profil ID"]=encode("number",snapshot.authorProfileId);
  for (const [key, name] of displays) {
    const display = snapshot[key];
    result[name + " - režim"] = encode("select", display?.mode ?? null);
    result[name + " - X"] = encode("number", display?.x ?? null);
    result[name + " - Y"] = encode("number", display?.y ?? null);
    result[name + " - zoom"] = encode("number", display?.zoom ?? null);
  }
  return result;
}
export function decodeNotionArticleScalars(properties: NotionSnapshotProperties, options: ArticleNotionScalarOptions): ArticleScalarSnapshot {
  const result: Record<string, unknown> = {};
  for (const [key, name, type] of simple) {
    let value = decode(properties, name, type);
    if (nullableText.has(key) || nullableSelect.has(key)) value = value || null;
    if (key === "canonicalUrl") value = value ?? "";
    if (key === "imageUrl" || key === "ogImageUrl") value = relativeMedia(value, options.siteUrl);
    result[key] = value;
  }
  const label = decode(properties, "Podsekcia", "select");
  if (label === null) result.portalSubpage = null;
  else {
    const matches = Object.entries(areas(String(result.portalSection), options)).filter(([, value]) => value === label);
    if (matches.length !== 1) throw Error("ARTICLE_NOTION_SUBPAGE_UNKNOWN:" + label);
    result.portalSubpage = matches[0][0];
  }
  const author = decode(properties, "Autor článku (Admin)", "select");
  if(author==="Vlastné / legacy meno"){
    result.author=decode(properties,"Redakčný autor","rich_text");
    result.authorProfileId=null;
  }else{
    const authors = options.authors.filter(option => option.name === author);
    if (authors.length !== 1) throw Error("ARTICLE_NOTION_AUTHOR_UNKNOWN:" + author);
    result.author = authors[0].name;
    result.authorProfileId = authors[0].id;
  }
  for (const [key, name, modes] of displays) {
    const mode = decode(properties, name + " - režim", "select");
    const x = decode(properties, name + " - X", "number");
    const y = decode(properties, name + " - Y", "number");
    const zoom = decode(properties, name + " - zoom", "number");
    if (mode === null && x === null && y === null && zoom === null) result[key] = null;
    else {
      if (!(modes as readonly unknown[]).includes(mode) || typeof x !== "number" ||
          typeof y !== "number" || typeof zoom !== "number") throw Error("ARTICLE_NOTION_DISPLAY_INCOMPLETE:" + name);
      result[key] = {mode, x, y, zoom};
    }
  }
  return result as ArticleScalarSnapshot;
}
