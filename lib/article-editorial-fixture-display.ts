import { normalizeImageDisplayConfig, type ImageDisplayConfig, type ImageDisplayContext } from "./image-display.ts";

export type EditorialHeroDisplay = { thumbnail:ImageDisplayConfig|null; detail:ImageDisplayConfig|null };
export const editorialDisplayCells = {
  thumbnail: ["Náhľad - režim","Náhľad - X","Náhľad - Y","Náhľad - zoom"],
  detail: ["Detail - režim","Detail - X","Detail - Y","Detail - zoom"],
} as const;

export function exactEditorialDisplay(value: unknown, context: ImageDisplayContext): ImageDisplayConfig | null | undefined {
  if (value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 4) return;
  const raw = value as Record<string,unknown>;
  try {
    const next = normalizeImageDisplayConfig(raw,context);
    if (!next || next.mode !== raw.mode || next.x !== raw.x || next.y !== raw.y || next.zoom !== raw.zoom) return;
    return next;
  } catch { return; }
}

const object = (x: unknown) => x && typeof x === "object" && !Array.isArray(x) ? x as Record<string,unknown> : undefined;

export function readNotionEditorialDisplay(properties: Record<string,unknown>): EditorialHeroDisplay | undefined {
  function one(context:ImageDisplayContext) {
    const [mode,...numbers] = editorialDisplayCells[context].map(name => object(properties[name]));
    if (mode?.type !== "select" || mode.has_more === true || numbers.some(x => x?.type !== "number" || x.has_more === true)) return;
    const [x,y,zoom] = numbers.map(p => p?.number);
    if (mode.select === null && x === null && y === null && zoom === null) return null;
    const name = object(mode.select)?.name;
    return exactEditorialDisplay({mode:name,x,y,zoom},context);
  }
  const thumbnail=one("thumbnail"), detail=one("detail");
  if (thumbnail === undefined || detail === undefined) return;
  return {thumbnail,detail};
}

export function readStoredEditorialDisplay(raw: {thumbnail:unknown;detail:unknown}): EditorialHeroDisplay | undefined {
  const values = {} as EditorialHeroDisplay;
  for (const context of ["thumbnail","detail"] as const) {
    const value = raw[context];
    if (value !== null && typeof value !== "string") return;
    try {
      const exact=exactEditorialDisplay(value === null ? null : JSON.parse(value),context);
      if (exact === undefined) return;
      values[context]=exact;
    } catch { return; }
  }
  return values;
}

export type StoredEditorialDisplayPointer = {
  thumbnail: string|null; detail: string|null; imageUrl: string; imageKey: string;
};

export async function writeGuardedFixtureDisplay(
  database: Pick<D1Database,"prepare">, input: {
    articleId:number; editor:string; revision:string; pageId:string; contentHash:string;
    previous:StoredEditorialDisplayPointer; desired:EditorialHeroDisplay;
    lifecycle?: import("./article-editorial-receipt-cas.ts").EditorialLifecycleWitness;
  },
) {
  const {articleId,editor,revision,pageId,contentHash,previous,desired}=input;
  const thumbnail=exactEditorialDisplay(desired.thumbnail,"thumbnail"), detail=exactEditorialDisplay(desired.detail,"detail");
  if (thumbnail === undefined || detail === undefined || !readStoredEditorialDisplay(previous) || !previous.imageKey || !previous.imageUrl)
    throw Error("NOTION_ARTICLE_FIXTURE_DISPLAY_INVALID");
  const updatedAt=new Date(Math.max(Date.now(), Date.parse(revision)+1)).toISOString();
  const result=await database.prepare(`
    UPDATE managed_articles SET thumbnail_display_json=?7,detail_display_json=?8,updated_at=?1,updated_by=?2
    WHERE id=?3 AND updated_at=?4 AND status = ?13 AND published_at IS ?14
      AND thumbnail_display_json IS ?9 AND detail_display_json IS ?10 AND image_url IS ?11 AND image_key IS ?12
      AND EXISTS(SELECT 1 FROM article_notion_sync WHERE article_id=?3 AND notion_page_id=?5 AND content_hash=?6)
      AND NOT EXISTS(SELECT 1 FROM article_notion_editorial_outbox WHERE article_id=?3 OR notion_page_id=?5)
  `).bind(updatedAt,editor,articleId,revision,pageId,contentHash,thumbnail?JSON.stringify(thumbnail):null,
    detail?JSON.stringify(detail):null,previous.thumbnail,previous.detail,previous.imageUrl,previous.imageKey,input.lifecycle?.status ?? "draft",input.lifecycle?.publishedAt ?? null).run();
  if (!result.success || result.meta.changes!==1) throw Error("NOTION_ARTICLE_FIXTURE_DISPLAY_WRITE_CONFLICT");
  return updatedAt;
}

export function proveDisplaySelectOptions(schema:unknown, sourceId:string, desired:EditorialHeroDisplay) {
  const data=object(schema), properties=object(data?.properties);
  const norm=(value:unknown)=>typeof value==="string"?value.toLowerCase().replaceAll("-",""):undefined;
  if (data?.object!=="data_source" || !norm(sourceId) || norm(data.id)!==norm(sourceId) || !properties) return;
  const output:Record<string,{id:string}|null>={};
  for (const context of ["thumbnail","detail"] as const) {
    const [mode,...numbers]=editorialDisplayCells[context];
    const prop=object(properties[mode]), choices=object(prop?.select)?.options;
    if (prop?.type!=="select" || !Array.isArray(choices) || numbers.some(key=>object(properties[key])?.type!=="number")) return;
    const valid=choices.map(object);
    const byName=new Map<string,string>(), ids=new Set<string>();
    for(const option of valid){
      if(typeof option?.id!=="string"||!option.id||typeof option.name!=="string"||
        byName.has(option.name)||ids.has(option.id)) return;
      byName.set(option.name,option.id);ids.add(option.id);
    }
    const value=desired[context];
    const selected=value?byName.get(value.mode):null;
    if(selected===undefined)return;
    output[mode]=selected?{id:selected}:null;
  }
  return output;
}

export function bindEditorialDisplayToImage(display:EditorialHeroDisplay, image:string) {
  return {image, thumbnail:display.thumbnail, detail:display.detail};
}
