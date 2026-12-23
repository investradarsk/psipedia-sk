"use client";
import {useQuery} from "@tanstack/react-query";
import type {readPrivateSupplierShipping} from "@/lib/private-supplier-shipping";
import styles from "./admin-shop-shipping.module.css";
type ShippingInfo=Awaited<ReturnType<typeof readPrivateSupplierShipping>>;
async function loadShipping(signal:AbortSignal):Promise<ShippingInfo>{
  const response=await fetch("/api/admin/eshop/shipping",{method:"GET",credentials:"same-origin",cache:"no-store",signal});
  if(!response.ok)throw Error("Dodávateľské náklady na dopravu sa nepodarilo načítať.");
  return await response.json() as ShippingInfo;
}
const describeStatus=(status:string)=>({
  connected:"Načítané sadzby dodávateľa.",
  partial:"Načítané iba niektoré varianty; chýbajúce sadzby zostávajú neznáme.",
  unconfigured:"Printify ešte nie je prepojený.",
  unauthorized:"Printify odmietol čítanie sadzieb. Prístup potrebuje oprávnenie catalog.read.",
  unavailable:"Dodávateľské sadzby nie sú momentálne dostupné.",
  available:"Overené sadzby",
  unknown:"Sadzba sa nedá spoľahlivo určiť",
} as Record<string,string>)[status]??"Sadzby neoverené";
function amount(money:{currency:string;minorUnits:number}){
  return new Intl.NumberFormat("sk-SK",{minimumFractionDigits:2,maximumFractionDigits:2}).format(money.minorUnits/100)+" "+money.currency;
}
export function AdminShopShipping() {
  // Explicit read only. No polling, checkout requests, address or customer data.
  const shipping=useQuery({queryKey:["admin","eshop","supplier-shipping","SK"],queryFn:({signal})=>loadShipping(signal),enabled:false,retry:false,refetchOnWindowFocus:false,refetchOnReconnect:false});
  return <section className={styles.panel} aria-label="Dodávateľské náklady na dopravu">
    <div className={styles.top}>
      <div><h2>Doprava na Slovensko</h2><p>Orientačné výrobné náklady na dopravu podľa katalógu Printify. Nejde o cenu dopravy pre zákazníka.</p></div>
      <button type="button" disabled={shipping.isFetching} onClick={()=>void shipping.refetch()}>{shipping.isFetching?"Načítavam…":shipping.data?"Obnoviť sadzby":"Načítať sadzby"}</button>
    </div>
    {!shipping.data&&!shipping.isError&&!shipping.isFetching&&<p className={styles.muted}>Sadzby sa načítajú až po kliknutí. Printful zatiaľ nemáme plne prepojený.</p>}
    {shipping.isError&&<p role="alert" className={styles.alert}>{shipping.error instanceof Error?shipping.error.message:"Sadzby sa nepodarilo načítať."}</p>}
    {shipping.data&&<><p role="status">{describeStatus(shipping.data.status)} {shipping.dataUpdatedAt>0&&<time dateTime={new Date(shipping.dataUpdatedAt).toISOString()}>Kontrola: {new Intl.DateTimeFormat("sk-SK",{dateStyle:"short",timeStyle:"short",timeZone:"Europe/Bratislava"}).format(shipping.dataUpdatedAt)}</time>}{shipping.isError?" · Posledný výsledok, obnovenie zlyhalo.":""}</p>
      {shipping.data.products.map(product=><article key={product.productId} className={styles.product}>
        <h3>{product.title}</h3><p className={styles.muted}>{describeStatus(product.status)}{product.handlingDays!==null?" · Spracovanie u dodávateľa: "+product.handlingDays+" dní":""}</p>
        {product.variants.length>0&&<details><summary>{product.variants.length} variantov so sadzbou</summary>
          <div className={styles.tableWrap}><table><thead><tr><th>Variant</th><th>Prvý kus</th><th>Ďalší kus</th><th>Región sadzby</th></tr></thead><tbody>
            {product.variants.map(item=><tr key={item.variantId}><th scope="row">{item.label}</th><td>{amount(item.firstItem)}</td><td>{amount(item.additionalItem)}</td><td>{item.match==="SK"?"Slovensko":"Ostatné krajiny podľa dodávateľa"}</td></tr>)}
          </tbody></table></div>
        </details>}
      </article>)}
      <p className={styles.muted}>Meny ponechávame presne podľa dodávateľa. Kombinácie objednávok, príplatky, dane, počet balíkov a finálny termín doručenia sa overia až pred spustením predaja.</p>
    </>}
  </section>;
}
