import { SaxesParser } from "saxes";

export const COMPARISON_FEED_MAX_BYTES = 8 * 1024 * 1024;
export const COMPARISON_SNAPSHOT_MAX_BYTES = 3 * 1024 * 1024;
export const COMPARISON_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_PRODUCTS = 30_000;
const MAX_ELIGIBLE = 8_000;
const MAX_XML_DEPTH = 24;
const MAX_TAGS = 700_000;

type Partner = { id: string; name: string; href: string };
export type ComparisonSource = {
  id: string; name: string; trackingBase: string; host: string;
  format: "heureka" | "google";
  categoryPrefixes: string[];
  weightParamNames: string[];
  quantityParamNames: string[];
  approvedUntil: string;
  policy: string;
};
type Pack = { key: string; grams: number | null; label: string };
export type ComparisonOffer = {
  sourceId: string; gtin: string; name: string; category: string;
  pack: Pack; cents: number; productUrl: string;
  availability: "in-stock" | "unknown";
};
export type ComparisonSnapshot = {
  schema: 1; sourceId: string; policy: string; fetchedAt: string;
  offers: ComparisonOffer[];
};
export type ComparisonGroup = {
  key: string; gtin: string; name: string; pack: Pack;
  offers: Array<ComparisonOffer & { merchant: string; link: string; fetchedAt: string; centsPerKg: number | null }>;
};

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function normalized(value: string) { return value.normalize("NFKC").trim().replace(/\s+/g," ").toLocaleLowerCase("sk"); }
function boundedStrings(value: unknown, min: number, max: number): string[] | null {
  if (!Array.isArray(value) || value.length < min || value.length > max ||
      value.some(x=>typeof x !== "string" || !x.trim() || x.length > 200)) return null;
  return Array.from(new Set((value as string[]).map(normalized))).sort();
}
function parseDate(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().replace(".000Z","Z") === value.replace(".000Z","Z") ? time : null;
}
export function freshComparisonDate(value: unknown, now = Date.now()): value is string {
  const ms = parseDate(value);
  return ms !== null && ms <= now && now - ms < COMPARISON_MAX_AGE_MS;
}

/** Campaign XML availability is NOT permission to run a comparison portal.
 * Operators must verify the live campaign, permitted comparison usage,
 * access to its feed, EUR price semantics and product deeplink method.
 * No defaults: every approved source and category is an explicit opt-in. */
export function parseComparisonSources(raw: unknown, partners: readonly Partner[], now = Date.now()): ComparisonSource[] {
  if (typeof raw !== "string" || raw.length > 16_000) return [];
  let decoded: unknown;
  try { decoded = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(decoded) || decoded.length > 8) return [];
  const sources: ComparisonSource[] = [];
  const seen = new Set<string>();
  for (const item of decoded) {
    const row = record(item);
    const id = row?.id;
    if (typeof id !== "string" || seen.has(id)) return [];
    seen.add(id);
    const partner = partners.find(p=>p.id === id);
    if (!row || !partner || row.campaignActive !== true || row.feedApproved !== true ||
        row.comparisonApproved !== true || row.deeplinksApproved !== true || row.currency !== "EUR") continue;
    const validUntil = parseDate(row.approvedUntil);
    if (validUntil === null || validUntil <= now || validUntil > now + 366 * COMPARISON_MAX_AGE_MS) continue;
    if (row.format !== "heureka" && row.format !== "google") continue;
    const categoryPrefixes = boundedStrings(row.categoryPrefixes,1,25);
    const weightParamNames = boundedStrings(row.weightParamNames ?? [],0,12);
    const quantityParamNames = boundedStrings(row.quantityParamNames ?? [],0,12);
    if (!categoryPrefixes || !weightParamNames || !quantityParamNames) continue;
    let base: URL, merchant: URL;
    try {
      base = new URL(partner.href);
      merchant = new URL(base.searchParams.get("url") || "");
    } catch { continue; }
    if (base.protocol !== "https:" || base.hostname !== "go.dognet.com" || !base.searchParams.get("chid") ||
        merchant.protocol !== "https:" || merchant.username || merchant.password || merchant.port) continue;
    const host = merchant.hostname.replace(/^www\./,"");
    const approvedUntil = row.approvedUntil as string;
    const policy = JSON.stringify([id,row.format,host,categoryPrefixes,weightParamNames,quantityParamNames,approvedUntil]);
    sources.push({id,name:partner.name,trackingBase:base.href,host,format:row.format,categoryPrefixes,weightParamNames,quantityParamNames,approvedUntil,policy});
  }
  return sources;
}
export function comparisonProductUrl(raw: string, source: ComparisonSource): string | null {
  if (typeof raw !== "string" || raw.length > 1600 || /[\u0000-\u0020\u007f]/.test(raw)) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        url.hostname.replace(/^www\./,"") !== source.host || url.pathname === "/") return null;
    url.hash = "";
    return url.href;
  } catch { return null; }
}
export function comparisonAffiliateUrl(raw: string, source: ComparisonSource): string | null {
  const target = comparisonProductUrl(raw,source);
  if (!target) return null;
  const tracked = new URL(source.trackingBase);
  tracked.searchParams.set("url",target);
  return tracked.href;
}
function categoryAllowed(category: string, source: ComparisonSource) {
  const value = normalized(category);
  return source.categoryPrefixes.some(prefix => value === prefix ||
    [" |","|"," > ",">"," / ","/"].some(separator=>value.startsWith(prefix+separator)));
}

/** Normalize GS1 GTIN-8/12/13/14; never fall back to merchant SKU or product name. */
export function canonicalGtin(raw: string): string | null {
  const value = raw.trim();
  if (!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(value) || /^0+$/.test(value)) return null;
  const digits = value.split("").map(Number);
  const check = digits.pop()!;
  const sum = digits.reverse().reduce((s,d,i)=>s+d*(i%2===0?3:1),0);
  return (10-sum%10)%10 === check ? value.padStart(14,"0") : null;
}
function numberOfGrams(raw: string): number | null {
  const m = raw.trim().match(/^(\d{1,6}(?:[.,]\d{1,3})?)\s*(kg|g)$/i);
  if (!m) return null;
  const value = Number(m[1].replace(",","."))*(m[2].toLowerCase()==="kg"?1000:1);
  return Number.isInteger(value) && value>0 && value<=100_000 ? value : null;
}
/** Only explicit net-pack fields, not names, titles, shipping weights or recommended dog weight. */
export function exactComparisonPack(value: string): Pack | null {
  const raw = value.trim().replace(/,/g,".");
  const multiple = raw.match(/^(\d{1,3})\s*[x×]\s*(\d{1,6}(?:\.\d{1,3})?\s*(?:kg|g))$/i);
  if (multiple) {
    const count = Number(multiple[1]), each = numberOfGrams(multiple[2]);
    if (!each || count<1 || count*each>100_000) return null;
    if (count === 1) return exactComparisonPack(multiple[2]);
    return {key:`weight:${count}x${each}g`,grams:count*each,label:`${count} × ${each>=1000?each/1000+" kg":each+" g"}`};
  }
  const grams = numberOfGrams(raw);
  if (grams) return {key:`weight:${grams}g`,grams,label:grams>=1000?`${grams/1000} kg`:`${grams} g`};
  const pieces = raw.match(/^(\d{1,3})\s*(?:ks|kus|kusy|kusov|pcs|pc)$/i);
  const count = pieces ? Number(pieces[1]) : 0;
  return count>0 ? {key:`pieces:${count}`,grams:null,label:`${count} ks`} : null;
}
function priceCents(value:string, format:ComparisonSource["format"]):number|null{
  const match=value.trim().match(format==="google"?/^(\d{1,7}(?:[.,]\d{1,2})?)\s+EUR$/i:/^(\d{1,7}(?:[.,]\d{1,2})?)(?:\s+EUR)?$/i);
  if(!match)return null;
  const cents=Math.round(Number(match[1].replace(",","."))*100);
  return Number.isSafeInteger(cents)&&cents>0&&cents<=100_000_000?cents:null;
}
type Entry={fields:Map<string,string[]>;params:Map<string,string[]>};
function add(map:Map<string,string[]>,key:string,value:string){
  const next=map.get(key)??[]; if(next.length>=20) throw new Error("XML obsahuje príliš veľa opakovaných polí.");
  next.push(value.trim());map.set(key,next);
}
const FIELDS=new Set(["EAN","GTIN","PRODUCTNAME","PRODUCT","TITLE","CATEGORYTEXT","PRODUCT_TYPE","GOOGLE_PRODUCT_CATEGORY","URL","LINK","PRICE_VAT","PRICE","CURRENCY","AVAILABILITY","DELIVERY_DATE","NET_WEIGHT","PACK_WEIGHT","PACK_SIZE","NET_QUANTITY","PACK_COUNT"]);
function values(map:Map<string,string[]>,keys:readonly string[]) {
  return keys.flatMap(k=>map.get(k)??[]).filter(Boolean);
}
function consistent(value:string[]):string|null {
  const unique = [...new Set(value)];
  return unique.length===1 ? unique[0] : null;
}
function rowOffer(entry:Entry,source:ComparisonSource):ComparisonOffer|null {
  const {fields,params}=entry;
  const codes=values(fields,["EAN","GTIN"]);
  const gtins=codes.map(canonicalGtin);
  if (!codes.length||gtins.some(v=>!v)||new Set(gtins).size!==1) return null;
  const gtin=gtins[0]!;
  // PRODUCTNAME is preferred over PRODUCT (the latter can intentionally be marketing text).
  const name=consistent(values(fields,source.format==="google"?["TITLE"]:fields.has("PRODUCTNAME")?["PRODUCTNAME"]:["PRODUCT"]));
  const category=consistent(values(fields,source.format==="google"?fields.has("PRODUCT_TYPE")?["PRODUCT_TYPE"]:["GOOGLE_PRODUCT_CATEGORY"]:["CATEGORYTEXT"]));
  const price=consistent(values(fields,source.format==="google"?["PRICE"]:["PRICE_VAT"]));
  const link=consistent(values(fields,source.format==="google"?["LINK"]:["URL"]));
  if(!name||name.length>220||!category||!categoryAllowed(category,source)||!link||!price) return null;
  const currency=values(fields,["CURRENCY"]);
  if(currency.some(x=>x.toUpperCase()!=="EUR")) return null;
  const cents=priceCents(price,source.format),productUrl=comparisonProductUrl(link,source);
  if(cents===null||!productUrl) return null;
  const netValues=values(fields,["NET_WEIGHT","PACK_WEIGHT","PACK_SIZE","NET_QUANTITY"]).concat(values(params,source.weightParamNames));
  const counts=values(fields,["PACK_COUNT"]).concat(values(params,source.quantityParamNames)).map(raw=>{
    const value=raw.trim().match(/^(\d{1,3})(?:\s*(?:ks|kus|kusy|kusov|pcs|pc))?$/i);
    return value?Number(value[1]):0;
  });
  if(counts.some(count=>count<1)||new Set(counts).size>1) return null;
  const packs=netValues.map(exactComparisonPack);
  if(packs.some(p=>!p)||new Set(packs.map(p=>p!.key)).size>1) return null;
  const pack=packs[0]??(counts.length?exactComparisonPack(`${counts[0]} ks`):null);
  if(!pack) return null;
  // Do not guess whether a merchant's weight means the total or each of
  // several packages. Multiple packs must be explicitly encoded as NxM.
  if(counts.length){
    const multi=pack.key.match(/^weight:(\d+)x/);
    const pieces=pack.key.match(/^pieces:(\d+)$/);
    if(counts[0]!==Number(multi?.[1]??pieces?.[1]??1))return null;
  }
  const availability = values(fields,["AVAILABILITY"]).map(normalized);
  if(availability.some(v=>!["in stock","in_stock","skladom","available"].includes(v))) return null;
  const delivery=values(fields,["DELIVERY_DATE"]);
  if(delivery.some(v=>!/^\d{1,3}$/.test(v))) return null;
  const inStock=availability.length>0 || delivery.length>0&&delivery.every(v=>v==="0");
  return {sourceId:source.id,gtin,name,category,pack,cents,productUrl,availability:inStock?"in-stock":"unknown"};
}

/** Strict bounded parser. No DOCTYPE, entity declarations, external resolution,
 * network requests or rendering of feed HTML. Malformed whole feed never replaces a snapshot. */
export function parseComparisonFeed(xml:string,source:ComparisonSource,fetchedAt:string,now=Date.now()) {
  if (!freshComparisonDate(fetchedAt,now)) throw new Error("Uveď aktuálny čas prevzatia súboru (najviac 24 hodín).");
  if(new TextEncoder().encode(xml).length>COMPARISON_FEED_MAX_BYTES||!xml.trim()) throw new Error("XML je prázdne alebo presahuje 8 MB.");
  if(/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("XML deklarácie DTD a entít nie sú povolené.");
  const parser=new SaxesParser({xmlns:false});
  const stack:string[]=[];
  let entry:Entry|null=null,entryDepth=0,products=0,tags=0,eligible=0;
  let capture:{depth:number,key:string,text:string,param:boolean,invalid?:boolean}|null=null;
  let param:{name:string|null,value:string|null}|null=null;
  const unique=new Map<string,ComparisonOffer>();
  const conflicts=new Set<string>();
  const itemName=source.format==="heureka"?"SHOPITEM":"ITEM";
  function closeCapture(depth:number){
    if (!capture||capture.depth!==depth||!entry) return;
    if(capture.invalid){capture=null;return;}
    if(capture.param&&param){
      if(capture.key==="PARAM_NAME") param.name=param.name===null?capture.text.trim():"";
      if(capture.key==="VAL") param.value=param.value===null?capture.text.trim():"";
    } else add(entry.fields,capture.key,capture.text);
    capture=null;
  }
  parser.on("doctype",()=>{throw new Error("DTD nie je povolené.");});
  parser.on("error",()=>{throw new Error("XML feed má neplatnú štruktúru.");});
  parser.on("opentag",tag=>{
    const name=tag.name.split(":").at(-1)!.toUpperCase();
    stack.push(name);
    if(++tags>MAX_TAGS||stack.length>MAX_XML_DEPTH) throw new Error("XML prekročilo bezpečný rozsah spracovania.");
    if(stack.length===1 && ((source.format==="heureka"&&name!=="SHOP")||(source.format==="google"&&name!=="RSS"))) throw new Error("XML nezodpovedá vybranému formátu.");
    const expected=source.format==="heureka"?stack.join("/")==="SHOP/SHOPITEM":stack.join("/")==="RSS/CHANNEL/ITEM";
    if(expected){
      if(++products>MAX_PRODUCTS)throw new Error("XML má viac položiek, než podporuje tento import.");
      entry={fields:new Map(),params:new Map()};entryDepth=stack.length;
      return;
    }
    if(!entry) return;
    if(capture&&stack.length>capture.depth)capture.invalid=true;
    if(stack.length===entryDepth+1 && name==="PARAM"){param={name:null,value:null};return;}
    if(stack.length===entryDepth+1&&FIELDS.has(name)) capture={depth:stack.length,key:name,text:"",param:false};
    if(stack.length===entryDepth+2&&param&&["PARAM_NAME","VAL"].includes(name)) capture={depth:stack.length,key:name,text:"",param:true};
  });
  const captureText=(text:string)=>{
    if(!capture||stack.length!==capture.depth) return;
    capture.text+=text;
    if(capture.text.length>2000) throw new Error("XML obsahuje príliš dlhé produktové pole.");
  };
  parser.on("text",captureText);parser.on("cdata",captureText);
  parser.on("closetag",()=>{
    if(entry){
      const name=stack.at(-1),depth=stack.length;closeCapture(depth);
      if(name==="PARAM"&&depth===entryDepth+1){
        if(param?.name&&param.value){
          const key=normalized(param.name);
          if(source.weightParamNames.includes(key)||source.quantityParamNames.includes(key)) add(entry.params,key,param.value);
        }
        param=null;
      }
      if(name===itemName&&depth===entryDepth){
        const offer=rowOffer(entry,source);
        if(offer){
          if(++eligible>MAX_ELIGIBLE) throw new Error("Príliš veľa porovnateľných ponúk; použite schválený užší feed.");
          const key=`${offer.gtin}:${offer.pack.key}`;
          const before=unique.get(key);
          if(conflicts.has(key)) { /* keep conflicting duplicate excluded */ }
          else if(before && (before.cents!==offer.cents||before.productUrl!==offer.productUrl)){
            unique.delete(key);conflicts.add(key);
          } else unique.set(key,offer);
        }
        entry=null;param=null;capture=null;
      }
    }
    stack.pop();
  });
  parser.write(xml).close();
  if(!products) throw new Error("XML neobsahuje žiadne produktové položky pre zvolený formát.");
  const snapshot:ComparisonSnapshot={schema:1,sourceId:source.id,policy:source.policy,fetchedAt,offers:[...unique.values()]};
  if(new TextEncoder().encode(JSON.stringify(snapshot)).length>COMPARISON_SNAPSHOT_MAX_BYTES) throw new Error("Normalizované ponuky prekročili bezpečný limit.");
  return {snapshot,products,accepted:snapshot.offers.length,rejected:products-snapshot.offers.length};
}

export function validComparisonSnapshot(input:unknown,source:ComparisonSource,now=Date.now()):ComparisonSnapshot|null{
  const row=record(input);
  if(!row||row.schema!==1||row.sourceId!==source.id||row.policy!==source.policy||!freshComparisonDate(row.fetchedAt,now)||!Array.isArray(row.offers)||row.offers.length>MAX_ELIGIBLE) return null;
  const offers:ComparisonOffer[]=[];
  const seen=new Set<string>();
  for(const candidate of row.offers){
    const value=record(candidate),pack=record(value?.pack);
    if(!value||value.sourceId!==source.id||typeof value.gtin!=="string"||canonicalGtin(value.gtin)!==value.gtin||
      typeof value.name!=="string"||!value.name||value.name.length>220||typeof value.category!=="string"||!categoryAllowed(value.category,source)||
      typeof value.cents!=="number"||!Number.isSafeInteger(value.cents)||value.cents<=0||value.cents>100_000_000||
      typeof value.productUrl!=="string"||!comparisonProductUrl(value.productUrl,source)||
      (value.availability!=="in-stock"&&value.availability!=="unknown")||!pack||typeof pack.label!=="string") return null;
    const exact=exactComparisonPack(pack.label);
    if(!exact||exact.key!==pack.key||exact.grams!==pack.grams)return null;
    const key=`${value.gtin}:${exact.key}`;
    if(seen.has(key)) return null;
    seen.add(key);
    offers.push({sourceId:source.id,gtin:value.gtin,name:value.name,category:value.category,pack:exact,cents:value.cents,productUrl:value.productUrl,availability:value.availability});
  }
  return {schema:1,sourceId:source.id,policy:source.policy,fetchedAt:row.fetchedAt,offers};
}
export function buildComparisonGroups(input:readonly {source:ComparisonSource;snapshot:ComparisonSnapshot}[]):ComparisonGroup[]{
  const groups=new Map<string,ComparisonGroup>();
  for(const {source,snapshot} of input){
    for(const offer of snapshot.offers){
      const link=comparisonAffiliateUrl(offer.productUrl,source);
      if(!link)continue;
      const key=`${offer.gtin}:${offer.pack.key}`;
      const group=groups.get(key)??{key,gtin:offer.gtin,name:offer.name,pack:offer.pack,offers:[]};
      if(group.offers.some(x=>x.sourceId===source.id))continue;
      group.offers.push({...offer,merchant:source.name,link,fetchedAt:snapshot.fetchedAt,centsPerKg:offer.pack.grams?Math.round(offer.cents*1000/offer.pack.grams):null});
      groups.set(key,group);
    }
  }
  return [...groups.values()].filter(g=>g.offers.length>=2).map(group=>({...group,offers:[...group.offers].sort((a,b)=>a.cents-b.cents||a.merchant.localeCompare(b.merchant,"sk"))})).sort((a,b)=>a.name.localeCompare(b.name,"sk")||a.key.localeCompare(b.key));
}
