import { env } from "cloudflare:workers";
import { AFFILIATE_BANNER_PARTNERS } from "@/lib/affiliate-banner-rotation";
import {
  buildComparisonGroups, COMPARISON_FEED_MAX_BYTES, COMPARISON_SNAPSHOT_MAX_BYTES,
  freshComparisonDate, parseComparisonFeed, parseComparisonSources, validComparisonSnapshot,
  type ComparisonSource, type ComparisonSnapshot,
} from "@/lib/product-comparison";

type Bindings={BUCKET?:R2Bucket;PRODUCT_COMPARISON_SOURCES?:string;PRODUCT_COMPARISON_PUBLIC_ENABLED?:string};
const bindings=()=>env as unknown as Bindings;
export const PRODUCT_COMPARISON_HREF="/recenzie/porovnanie-cien";
const keyFor=(source:ComparisonSource)=`safe/product-comparison/v1/${source.id}.json`;

export function configuredComparisonSources(now=Date.now()){
  return parseComparisonSources(bindings().PRODUCT_COMPARISON_SOURCES,AFFILIATE_BANNER_PARTNERS,now);
}
export function comparisonPublicEnabled(){return bindings().PRODUCT_COMPARISON_PUBLIC_ENABLED==="true";}

async function readFreshSnapshot(bucket:R2Bucket,source:ComparisonSource,now:number):Promise<ComparisonSnapshot|null>{
  try{
    const object=await bucket.get(keyFor(source));
    if(!object||object.size>COMPARISON_SNAPSHOT_MAX_BYTES)return null;
    return validComparisonSnapshot(await object.json(),source,now);
  }catch{return null;}
}

/** Private R2 snapshots, explicitly excluded by /media/[...key].
 * Only current, approved and exact two-merchant matches can reach the public route. */
export async function getPublicComparisonGroups(){
  if(!comparisonPublicEnabled())return [];
  const bucket=bindings().BUCKET;
  const now=Date.now(),sources=configuredComparisonSources(now);
  if(!bucket||sources.length<2)return [];
  const valid:Array<{source:ComparisonSource;snapshot:ComparisonSnapshot}>=[];
  // Bounded per-source reads; avoid concurrent full snapshot bodies.
  for(const source of sources){
    const snapshot=await readFreshSnapshot(bucket,source,now);
    if(snapshot)valid.push({source,snapshot});
  }
  return valid.length>=2?buildComparisonGroups(valid):[];
}
export async function getComparisonAdminStatus(){
  const now=Date.now(),sources=configuredComparisonSources(now),bucket=bindings().BUCKET;
  const valid:Array<{source:ComparisonSource;snapshot:ComparisonSnapshot}>=[];
  const summary=[];
  for(const source of sources){
    const snapshot=bucket?await readFreshSnapshot(bucket,source,now):null;
    if(snapshot)valid.push({source,snapshot});
    summary.push({id:source.id,name:source.name,format:source.format,approvedUntil:source.approvedUntil,fetchedAt:snapshot?.fetchedAt??null,offers:snapshot?.offers.length??0});
  }
  // An operator can verify exact matches before opting in to the public page.
  // Never send feed paths, tracking URLs or whole snapshots to the client.
  const groups=valid.length>=2?buildComparisonGroups(valid):[];
  return {publicEnabled:comparisonPublicEnabled(),storageAvailable:!!bucket,sources:summary,comparisonCount:groups.length,
    preview:groups.slice(0,8).map(group=>({key:group.key,name:group.name,gtin:group.gtin,pack:group.pack.label,
      offers:group.offers.map(offer=>({merchant:offer.merchant,cents:offer.cents,centsPerKg:offer.centsPerKg,fetchedAt:offer.fetchedAt}))}))};
}

/** Bounded UTF-8 streaming decode; no URLs accepted and no server-side fetch. */
export async function readComparisonXml(request:Request){
  const declared=Number(request.headers.get("content-length")||"0");
  if(declared>COMPARISON_FEED_MAX_BYTES)throw new Error("XML môže mať najviac 8 MB.");
  if(!request.body)throw new Error("Vyberte produktový XML súbor.");
  const decoder=new TextDecoder("utf-8",{fatal:true});let text="",bytes=0;
  const reader=request.body.getReader();
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      bytes+=value.byteLength;
      if(bytes>COMPARISON_FEED_MAX_BYTES){await reader.cancel();throw new Error("XML môže mať najviac 8 MB.");}
      text+=decoder.decode(value,{stream:true});
    }
    text+=decoder.decode();
  }finally{reader.releaseLock();}
  return text;
}

export class ComparisonImportConflict extends Error {}
export async function importComparisonXml(sourceId:string,fetchedAt:string,xml:string){
  const now=Date.now();
  const source=configuredComparisonSources(now).find(x=>x.id===sourceId);
  if(!source)throw new Error("Zdroj zatiaľ nemá overené povolenie na porovnávanie cien.");
  if(!freshComparisonDate(fetchedAt,now))throw new Error("Čas prevzatia XML musí byť aktuálny (najviac 24 hodín).");
  const bucket=bindings().BUCKET;
  if(!bucket)throw new Error("Privátne úložisko nie je dostupné.");
  const result=parseComparisonFeed(xml,source,fetchedAt,now);
  const objectKey=keyFor(source),old=await bucket.head(objectKey);
  if(old?.customMetadata?.fetchedAt&&Date.parse(old.customMetadata.fetchedAt)>=Date.parse(fetchedAt))
    throw new ComparisonImportConflict("Novší alebo rovnaký export už je uložený.");
  // One atomic source replacement, not a row-by-row upsert. If another import
  // races, the condition fails and the newer snapshot is never overwritten.
  const onlyIf=new Headers(old?{"If-Match":old.httpEtag}:{"If-None-Match":"*"});
  const written=await bucket.put(objectKey,JSON.stringify(result.snapshot),{
    onlyIf,httpMetadata:{contentType:"application/json",cacheControl:"private, no-store"},
    customMetadata:{fetchedAt,importedAt:new Date(now).toISOString()},
  });
  if(!written)throw new ComparisonImportConflict("Medzitým bol uložený iný export. Skontrolujte posledný stav.");
  return {source:source.name,fetchedAt,products:result.products,accepted:result.accepted,rejected:result.rejected};
}
