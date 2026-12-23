import type { PrintifyCatalogue } from "./printify-catalog";
import type { PrintfulCatalogue } from "./printful-catalog";
type Category = "Oblečenie" | "Domov" | "Doplnky" | "Ostatné";
export type ShopPreviewProduct = {
  id: string; supplier: "Printify" | "Printful"; title: string; category: string;
  description: string; priceCents: number | null; image: string | null;
  variants: { id?: string; label: string; available: boolean | null }[]; live: boolean; sizeGuide?: string;
};
type ConfigRow = {id:string; category:Category; description:string; priceCents:number|null; image:string|null; title:string; variants:string[]};
type RecordValue = Record<string,unknown>;
const obj = (x:unknown): RecordValue|null => x && typeof x==="object"&&!Array.isArray(x)? x as RecordValue:null;
const clip=(x:unknown,n=200)=>typeof x==="string"?x.trim().slice(0,n):"";
const category=(v:unknown):Category => v==="Oblečenie"||v==="Domov"||v==="Doplnky"?v:"Ostatné";
const cents=(v:unknown):number|null=>typeof v==="number"&&Number.isSafeInteger(v)&&v>0&&v<=1000000?v:null;
function photo(value:unknown, supplier:"Printify"|"Printful", id:string):string|null {
  if(typeof value!=="string"||value.length>2000)return null;
  try {
    const u=new URL(value);if(u.protocol!=="https:"||u.username||u.password||u.port)return null;
    if(supplier==="Printify")return u.hostname==="images.printify.com"&&u.pathname.startsWith("/mockup/"+id+"/")?u.href:null;
    return u.hostname==="files.cdn.printful.com"&&/^\/upload\/product-templates\/[a-f0-9]{2}\/[a-f0-9]{32}_t$/.test(u.pathname)&&!u.search?u.href:null;
  }catch{return null;}
}
function parseRows(values:unknown,supplier:"Printify"|"Printful"):ConfigRow[]{
  if(!Array.isArray(values)||values.length>50)return [];
  const seen=new Set<string>(); const out:ConfigRow[]=[];
  for(const raw of values){
    const row=obj(raw);if(!row)continue;const id=clip(row.id,40);
    if(!(supplier==="Printify"?/^[a-f0-9]{24}$/i.test(id):/^\d{1,15}$/.test(id))||seen.has(id))continue;
    seen.add(id);const image=photo(row.image,supplier,id);
    const title=clip(row.title),variants=Array.isArray(row.variants)?[...new Set(row.variants.map(x=>clip(x,100)).filter(Boolean))].slice(0,100):[];
    if(supplier==="Printful"&&(!image||!title))continue;
    out.push({id,category:category(row.category),description:clip(row.description,350),priceCents:cents(row.priceCents),image,title,variants});
  } return out;
}
/** Only the authenticated Admin page calls this. Verified snapshot URLs live in a runtime secret, not source. */
export function buildSupplierShopPreview(catalogue:PrintifyCatalogue, raw?:string, printful?:PrintfulCatalogue):ShopPreviewProduct[]{
  let config:RecordValue|null=null;
  try{if(raw&&raw.length<=100000)config=obj(JSON.parse(raw));}catch{/* invalid optional data stays unavailable */}
  const pconfig=new Map(parseRows(config?.printify,"Printify").map(r=>[r.id,r]));
  const products:ShopPreviewProduct[]=[];
  if(catalogue.status==="connected")for(const p of catalogue.products){
    const conf=pconfig.get(p.id);
    // Prefer actual API mockup, use separately verified seller thumbnail only when missing.
    const real=(p.images.find(i=>i.isDefault)??p.images[0])?.src;
    products.push({id:p.id,supplier:"Printify",title:p.title,category:conf?.category??"Ostatné",description:conf?.description??"",priceCents:conf?.priceCents??null,
      image:photo(real,"Printify",p.id)??conf?.image??null,
      variants:p.variants.filter(v=>v.enabled).map(v=>({id:String(v.id),label:v.title,available:v.available})),live:true});
  }
  const saved=parseRows(config?.printful,"Printful");
  const savedById=new Map(saved.map(p=>[p.id,p]));
  const templates=printful?.templates;
  if(templates?.status==="connected")for(const p of templates.products){
    const conf=savedById.get(p.id);
    // Current API template identity wins; stored category, working seller price and verified photo only fill missing fields.
    products.push({id:p.id,supplier:"Printful",title:p.title,category:conf?.category??"Ostatné",description:conf?.description??"",priceCents:conf?.priceCents??null,
      image:p.image??conf?.image??null,variants:p.variants,live:true});
  }
  else for(const p of saved)products.push({id:p.id,supplier:"Printful",title:p.title,category:p.category,description:p.description,priceCents:p.priceCents,image:p.image,variants:p.variants.map(label=>({label,available:null})),live:false});
  if(printful?.store.status==="connected"){
    // Template and synced product identifiers are different namespaces. Skip exact explicit external-ID matches only.
    const known=new Set(templates?.status==="connected"?templates.products.map(p=>p.externalId).filter(Boolean):[]);
    for(const p of printful.store.products)if(!p.externalId||!known.has(p.externalId))products.push({id:p.id,supplier:"Printful",title:p.title,category:"Ostatné",description:"",priceCents:null,image:p.image,variants:p.variants,live:true});
  }
  return products;
}
