import type { ShopPreviewImage, ShopPreviewProduct } from "./shop-supplier-preview.ts";
import { galleryPhotos } from "./shop-detail-selection.ts";

export type LazyMockupEntry =
  | { status: "loading" }
  | { status: "ready"; images: unknown[] }
  | { status: "unavailable" };
export type LazyMockupResponse = { status: string; images?: unknown[] };
export const isPrivatePrintifyId = (id: string) => /^[a-f0-9]{24}$/i.test(id);
const positionLabel = (label: unknown) =>
  typeof label === "string" ? ({front:"Predná strana",back:"Zadná strana",left:"Ľavá strana",right:"Pravá strana"} as Record<string,string>)[label] : undefined;

function safeMockupUrl(value: unknown, id: string): string | null {
  if(typeof value!=="string"||value.length>2000)return null;
  try {
    const url=new URL(value);
    return url.protocol==="https:"&&url.hostname==="images.printify.com"&&!url.username&&!url.password&&!url.port&&
      url.pathname.startsWith("/mockup/"+id+"/")?url.href:null;
  }catch{return null;}
}

/** Merge genuine lazy supplier images without reintroducing deselected variants
 * or changing product, price, descriptions, or variant metadata. */
export function applyLazyPrintifyMockups(product: ShopPreviewProduct, entry: LazyMockupEntry|undefined): ShopPreviewProduct {
  if (product.supplier !== "Printify" || !isPrivatePrintifyId(product.id) || entry?.status !== "ready") return product;
  const known = new Set(product.variants.flatMap(v=>v.id?[v.id]:[]));
  const map=new Map<string,ShopPreviewImage>(galleryPhotos(product).map(i=>[i.url,i]));
  const ordered=[...entry.images.slice(0,100)].sort((a,b)=>Number(!!b&&typeof b==="object"&&(b as Record<string,unknown>).isDefault===true)-Number(!!a&&typeof a==="object"&&(a as Record<string,unknown>).isDefault===true));
  for(const raw of ordered){
    if(!raw||typeof raw!=="object"||Array.isArray(raw))continue;
    const i=raw as Record<string,unknown>,url=safeMockupUrl(i.src,product.id);
    if(!url||!Array.isArray(i.variantIds)||!i.variantIds.every(v=>Number.isSafeInteger(v)&&Number(v)>0))continue;
    const ids=i.variantIds.map(String).filter(id=>known.has(id));
    if(i.variantIds.length&&!ids.length)continue;
    const old=map.get(url),label=positionLabel(i.position);
    map.set(url,{url,variantIds:[...new Set([...(old?.variantIds??[]),...ids])],...(old?.label?{label:old.label}:label?{label}:{})});
  }
  const gallery=[...map.values()].slice(0,100);
  if(!gallery.length)return product;
  return {...product,image:gallery[0].url,gallery};
}

/** One bounded queue per mounted private preview. Duplicate intersections from
 * category cards, grid cards, and product detail share the same request.
 * A transient/rate-limited endpoint response gets at most one retry. */
export function createLazyMockupQueue(
  fetcher: (id:string)=>Promise<LazyMockupResponse>,
  update: (id:string,entry:LazyMockupEntry)=>void,
  {concurrency=4,retryDelayMs=5000}: {concurrency?:number;retryDelayMs?:number} = {},
) {
  const seen=new Set<string>(), pending: {id:string,retries:number}[]=[];
  let active=0, paused=false, closed=false, timer: ReturnType<typeof setTimeout>|undefined;
  const limit=Math.min(4,Math.max(1,concurrency));
  function pause() {
    if(paused||closed)return;
    paused=true;
    timer=setTimeout(()=>{paused=false;pump();},retryDelayMs);
  }
  function pump() {
    while(!closed&&!paused&&active<limit&&pending.length) {
      const job=pending.shift()!;
      active++;
      void Promise.resolve().then(()=>fetcher(job.id)).catch(()=>({status:"unavailable"} as LazyMockupResponse))
        .then(result=>{
          if(closed)return;
          if(result.status==="connected"&&Array.isArray(result.images)) {
            update(job.id,{status:"ready",images:result.images}); return;
          }
          if((result.status==="rate_limited"||result.status==="unavailable")&&job.retries===0){
            pending.push({...job,retries:1});
            pause();
            return;
          }
          update(job.id,{status:"unavailable"});
        }).finally(()=>{active--;pump();});
    }
  }
  return {
    request(id:string) {
      if(closed||!isPrivatePrintifyId(id)||seen.has(id))return;
      seen.add(id);pending.push({id,retries:0});update(id,{status:"loading"});pump();
    },
    close(){closed=true;pending.length=0;if(timer)clearTimeout(timer);},
  };
}
