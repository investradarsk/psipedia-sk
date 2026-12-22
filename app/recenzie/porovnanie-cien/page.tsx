import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Breadcrumbs, PageContainer } from "@/components/page-system";
import { getPublicComparisonGroups, PRODUCT_COMPARISON_HREF } from "@/lib/product-comparison-store";
import styles from "./comparison.module.css";

export const dynamic="force-dynamic";
export const metadata:Metadata={
  title:"Porovnanie cien produktov pre psov",
  description:"Aktuálne ceny rovnakého balenia u zapojených slovenských e-shopov.",
  robots:{index:false,follow:true},
};
const eur=new Intl.NumberFormat("sk-SK",{style:"currency",currency:"EUR"});
const date=new Intl.DateTimeFormat("sk-SK",{dateStyle:"short",timeStyle:"short",timeZone:"Europe/Bratislava"});
const clean=(value:string)=>value.normalize("NFD").replace(/\p{Diacritic}/gu,"").toLowerCase();
function scalar(value:string|string[]|undefined){return Array.isArray(value)?value[0]??"":value??"";}
const size=30;

export default async function ProductComparisonPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
  const groups=await getPublicComparisonGroups();
  if(!groups.length)notFound();
  const raw=await searchParams;
  const query=scalar(raw.q).trim().slice(0,100);
  const terms=clean(query).split(/\s+/).filter(Boolean).slice(0,8);
  const filtered=groups.filter(g=>terms.every(t=>clean(g.name+" "+g.gtin+" "+g.pack.label).includes(t)));
  const totalPages=Math.max(1,Math.ceil(filtered.length/size));
  const rawPage=scalar(raw.strana);
  const page=/^\d{1,5}$/.test(rawPage)?Math.max(1,Math.min(Number(rawPage),totalPages)):1;
  const link=(next:number)=>PRODUCT_COMPARISON_HREF+"?"+new URLSearchParams({...(query?{q:query}:{}),strana:String(next)});
  return <main id="obsah">
    <PageContainer>
      <Breadcrumbs><Link href="/">Domov</Link><span>/</span><Link href="/recenzie">Recenzie a testy</Link><span>/</span><span>Porovnanie cien</span></Breadcrumbs>
      <header className={styles.hero}>
        <h1>Porovnanie cien produktov pre psov</h1>
        <p>Rovnaké balenie, rôzne e-shopy. Porovnávame iba ponuky s overiteľným rovnakým čiarovým kódom a výslovne uvedenou veľkosťou balenia.</p>
        <p className={styles.disclosure}><strong>Partnerské odkazy:</strong> pri nákupe môžeme získať províziu. Poradie ponúk určuje cena produktu, nie provízia. Porovnanie nezahŕňa celý trh ani cenu dopravy; aktuálnu cenu a dostupnosť si overte v e-shope. Uvedený čas označuje prevzatie produktového feedu.</p>
      </header>
      <form className={styles.search} action={PRODUCT_COMPARISON_HREF}>
        <label htmlFor="product-comparison-search">Hľadať produkt alebo EAN</label>
        <div><input id="product-comparison-search" name="q" defaultValue={query} maxLength={100} placeholder="Názov, čiarový kód, balenie"/><button type="submit">Hľadať</button>{query&&<Link href={PRODUCT_COMPARISON_HREF}>Zrušiť filter</Link>}</div>
      </form>
      <p className={styles.count}>Nájdené presné porovnania: {filtered.length}</p>
      {!filtered.length?<p>Pre tento výraz sme nenašli rovnaké balenie v aspoň dvoch zapojených obchodoch.</p>:
      <div className={styles.products}>{filtered.slice((page-1)*size,page*size).map(group=><article key={group.key} className={styles.product}>
        <header><h2>{group.name}</h2><p>{group.pack.label} · GTIN {group.gtin}</p></header>
        <ul className={styles.offers} aria-label="Ponuky zoradené od najnižšej ceny produktu">
          {group.offers.map(offer=><li key={offer.sourceId} className={styles.offer}>
            <div><strong>{offer.merchant}</strong><small>{offer.availability==="in-stock"?"Skladom podľa feedu":"Dostupnosť overte u predajcu"}</small></div>
            <div><strong>{eur.format(offer.cents/100)}</strong>{offer.centsPerKg!==null&&<small>{eur.format(offer.centsPerKg/100)}/kg</small>}</div>
            <div><small>Prevzaté <time dateTime={offer.fetchedAt}>{date.format(new Date(offer.fetchedAt))}</time></small></div>
            <a href={offer.link} rel="sponsored nofollow noopener" target="_blank" aria-label={`Ponuka ${group.name} v ${offer.merchant} (partnerský odkaz)`}>Do e-shopu ↗</a>
          </li>)}
        </ul>
      </article>)}</div>}
      {totalPages>1&&<nav aria-label="Strany porovnania" className={styles.paging}>{page>1&&<Link href={link(page-1)} rel="nofollow">← Predošlá</Link>}<span>Strana {page} / {totalPages}</span>{page<totalPages&&<Link href={link(page+1)} rel="nofollow">Ďalšia →</Link>}</nav>}
    </PageContainer>
  </main>;
}
