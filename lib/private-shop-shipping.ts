/** Customer-facing rates configured by an Admin, NOT supplier rates. All money is EUR cents. */
export type ShopShippingCountry = "SK" | "CZ";
export type ShopShippingMethod = {
  id: string;
  country: ShopShippingCountry;
  title: string;
  enabled: boolean;
  priceCents: number;
  freeFromCents: number | null;
  position: number;
};
export type ShopShippingSettings = { revision: number; methods: ShopShippingMethod[] };
export type ShopShippingQuote = { methodId: string; country: ShopShippingCountry; priceCents: number; totalCents: number; freeShipping: boolean };
export const SHOP_SHIPPING_COUNTRIES = ["SK", "CZ"] as const;
export const MAX_SHIPPING_METHODS = 50;
const MAX_CENTS = 1_000_000;
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const keys = (v: Record<string, unknown>, expected: string[]) => Object.keys(v).length === expected.length && expected.every(k => Object.hasOwn(v,k));
const integer = (v: unknown, maximum: number): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= maximum;
const country = (v: unknown): v is ShopShippingCountry => v === "SK" || v === "CZ";
const idValid = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v);
export function initialShopShippingSettings(): ShopShippingSettings { return {revision:0,methods:[]}; }
export function shippingCountryLabel(value: ShopShippingCountry) { return value === "CZ" ? "Česko" : "Slovensko"; }
function parseMethod(value: unknown, id: string): ShopShippingMethod {
  if (!object(value) || !keys(value,["id","country","title","enabled","priceCents","freeFromCents","position"])) throw Error("Neplatný spôsob dopravy.");
  const {country: destination,title,enabled,priceCents,freeFromCents,position}=value;
  if (!country(destination)) throw Error("Vyber Slovensko alebo Česko.");
  if (typeof title !== "string" || !title.trim() || title.length > 100 || /[\u0000-\u001f\u007f]/.test(title)) throw Error("Zadaj názov dopravy do 100 znakov.");
  if (typeof enabled !== "boolean") throw Error("Neplatný stav dopravy.");
  if (!integer(priceCents, MAX_CENTS)) throw Error("Zadaj cenu v EUR od 0 do 10 000.");
  if (freeFromCents !== null && !integer(freeFromCents, MAX_CENTS)) throw Error("Zadaj hranicu dopravy zdarma v EUR od 0 do 10 000 alebo ju nechaj prázdnu.");
  if (!integer(position,99999)) throw Error("Neplatné poradie.");
  return {id,country:destination,title:title.trim(),enabled,priceCents,freeFromCents,position};
}
function assertUnique(methods: ShopShippingMethod[]) {
  if (new Set(methods.map(m=>m.id)).size!==methods.length) throw Error("Spôsob dopravy sa opakuje.");
  if (new Set(methods.map(m=>m.country+"\0"+m.title.toLocaleLowerCase("sk"))).size!==methods.length) throw Error("Názvy spôsobov dopravy sa v jednej krajine nesmú opakovať.");
}
/** Validate stored payloads strictly. Corruption is not silently treated as a free rate. */
export function parseShopShippingSettings(value: unknown): ShopShippingSettings {
  if (!object(value) || !keys(value,["revision","methods"]) || !integer(value.revision,Number.MAX_SAFE_INTEGER)
      || !Array.isArray(value.methods) || value.methods.length>MAX_SHIPPING_METHODS) throw Error("Uložené nastavenia dopravy sú neplatné.");
  if (value.revision===0&&value.methods.length) throw Error("Neplatná verzia nastavení.");
  const methods=value.methods.map(m=>{
    if(!object(m)||!idValid(m.id)) throw Error("Neplatný identifikátor dopravy.");
    return parseMethod(m,m.id);
  });
  assertUnique(methods);
  return {revision:value.revision,methods};
}
export function applyShopShippingMutation(current: ShopShippingSettings,payload:unknown,newId:()=>string=()=>crypto.randomUUID()): ShopShippingSettings {
  if(!object(payload)||!keys(payload,["revision","methods"])||payload.revision!==current.revision||current.revision>=Number.MAX_SAFE_INTEGER) throw Error("Nastavenia dopravy sa zmenili. Obnov stránku.");
  if(!Array.isArray(payload.methods)||payload.methods.length>MAX_SHIPPING_METHODS) throw Error("Najviac 50 spôsobov dopravy.");
  const existing=new Set(current.methods.map(m=>m.id));
  const supplied=new Set<string>();
  const methods=payload.methods.map(m=>{
    if(!object(m)) throw Error("Neplatný spôsob dopravy.");
    if(m.id!==null){
      if(!idValid(m.id)||!existing.has(m.id)||supplied.has(m.id)) throw Error("Neplatný alebo duplicitný spôsob dopravy.");
      supplied.add(m.id);
    }
    const id=m.id===null?newId():m.id as string;
    if(!idValid(id)) throw Error("Neplatný identifikátor dopravy.");
    if(m.id===null && existing.has(id)) throw Error("Neplatný identifikátor dopravy.");
    return parseMethod(m,id);
  });
  if(supplied.size!==existing.size) throw Error("Existujúcu dopravu namiesto odstránenia vypni.");
  assertUnique(methods);
  return {revision:current.revision+1,methods};
}
/** Exact country only: disabled rates cannot be selected; never substitute another region. */
export function getShippingMethods(settings:ShopShippingSettings,destination:string):ShopShippingMethod[] {
  if(!country(destination))return [];
  return settings.methods.filter(m=>m.enabled&&m.country===destination&&integer(m.priceCents,MAX_CENTS)
    &&(m.freeFromCents===null||integer(m.freeFromCents,MAX_CENTS)))
    .sort((a,b)=>a.position-b.position||a.title.localeCompare(b.title,"sk")||a.id.localeCompare(b.id));
}
/** No quote for unknown methods, unsupported destination, stale choice or invalid subtotal. */
export function quoteShipping(settings:ShopShippingSettings,destination:string,methodId:string,subtotalCents:number):ShopShippingQuote|null {
  if(!integer(subtotalCents,Number.MAX_SAFE_INTEGER)||!country(destination))return null;
  const method=getShippingMethods(settings,destination).find(m=>m.id===methodId);
  if(!method)return null;
  const freeShipping=method.priceCents===0||(method.freeFromCents!==null&&subtotalCents>=method.freeFromCents);
  const priceCents=freeShipping?0:method.priceCents;
  const totalCents=subtotalCents+priceCents;
  if(!Number.isSafeInteger(totalCents))return null;
  return {methodId,country:destination,priceCents,totalCents,freeShipping};
}
/** Exact text parsing; blank is not zero. Accept decimal dot or Slovak comma, never exponent. */
export function parseShopShippingEuro(value:string):number|null {
  const clean=value.trim();
  if(!/^\d{1,5}([.,]\d{1,2})?$/.test(clean))return null;
  const [whole,fraction=""]=clean.replace(",",".").split(".");
  const cents=Number(whole)*100+Number(fraction.padEnd(2,"0"));
  return integer(cents,MAX_CENTS)?cents:null;
}
