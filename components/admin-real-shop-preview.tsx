"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { PawMark } from "./icons";
import type { ShopPreviewProduct } from "@/lib/shop-supplier-preview";
import { formatPreviewPrice } from "@/lib/shop-preview-catalog";
import styles from "./admin-shop-storefront-preview.module.css";
import real from "./admin-real-shop-preview.module.css";

type Line={id:string;title:string;variant:string;owner:string;dog:string;cents:number};
function Photo({p}:{p:ShopPreviewProduct}) {
  const [failed,setFailed]=useState(false);
  return p.image&&!failed?
    // eslint-disable-next-line @next/next/no-img-element -- Verified real supplier mockup, not a local illustration
    <img className={real.photo} src={p.image} alt={p.title+" – produktový náhľad od "+p.supplier} onError={()=>setFailed(true)} referrerPolicy="no-referrer" loading="eager" />
    :<div className={real.noPhoto} role="img" aria-label="Náhľad od dodávateľa zatiaľ nie je dostupný">Fotografia zatiaľ nie je dostupná</div>;
}
export function AdminRealShopPreview({products,categoryList=[]}:{products:ShopPreviewProduct[];categoryList?:{name:string;description:string}[]}) {
  const [category,setCategory]=useState("Všetky");
  const [selected,setSelected]=useState<ShopPreviewProduct|null>(null);
  const [variant,setVariant]=useState("");
  const [owner,setOwner]=useState("");const [dog,setDog]=useState("");
  const [cart,setCart]=useState<Line[]>([]); const [cartOpen,setCartOpen]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const d=dialog.current;if((selected||cartOpen)&&d&&!d.open)d.showModal();
    else if(!selected&&!cartOpen&&d?.open)d.close();
  },[selected,cartOpen]);
  const categories=["Všetky",...new Set([...categoryList.map(c=>c.name),...products.map(p=>p.category)])];
  const activeCategory=categories.includes(category)?category:"Všetky";
  const visible=products.filter(p=>activeCategory==="Všetky"||p.category===activeCategory);
  const categoryDescription=categoryList.find(c=>c.name===activeCategory)?.description;
  const total=cart.reduce((n,l)=>n+l.cents,0);
  function close(){setSelected(null);setCartOpen(false)}
  function open(p:ShopPreviewProduct){setCartOpen(false);setSelected(p);setOwner("");setDog("");setVariant(p.variants.find(v=>v.available!==false)?.label??"")}
  function add(){if(!selected||!selected.priceCents||!selected.variants.some(v=>v.label===variant&&v.available!==false)||!dog.trim())return;
    setCart(old=>[...old,{id:crypto.randomUUID(),title:selected.title,variant,owner:owner.trim(),dog:dog.trim(),cents:selected.priceCents!}]);setSelected(null);setCartOpen(true)}
  const hero=products.find(p=>p.image);
  return <div className={styles.store}>
    <div className={styles.privateBar}><span><b>🔒 Neverejný obchod</b> · reálne koncepty dodávateľov, pracovné ceny</span><Link href="/admin">Späť do Adminu →</Link></div>
    <header className={styles.header}><div className={styles.wrap+" "+styles.headerInner}>
      <a href="#obsah" className={styles.brand}><span className={styles.brandMark}><PawMark size={29}/></span><span className={styles.wordmark}>psi<span>pedia</span><small>.sk</small></span><span className={styles.shopLabel}>OBCHOD</span></a>
      <nav aria-label="Obchod"><a href="#produkty">Darčeky</a><a href="#ako">Ako to funguje</a></nav>
      <button type="button" className={styles.cartButton} onClick={()=>{setSelected(null);setCartOpen(true)}}>Košík <b>{cart.length}</b></button>
    </div></header>
    <main className={styles.wrap} id="obsah">
      <section className={styles.hero}><div className={styles.heroCopy}><span className={styles.kicker}>DARČEKY S PRÍBEHOM</span><h1>Pre ľudí, ktorí<br/>žijú psami.</h1><p>Originálne darčeky s menom vášho štvornohého parťáka. Vyrobené na mieru.</p><a className={styles.primaryLight} href="#produkty">Objaviť kolekciu →</a></div>
      {hero?<div className={styles.heroVisual}><div className={real.heroPhoto}><Photo key={hero.id} p={hero}/></div><div className={styles.heroTag}><span>Produktový náhľad</span><strong>{hero.title}</strong><small>{hero.supplier}</small></div></div>:<div className={styles.heroVisual}><div className={real.noPhoto}>Pripravujeme fotografie produktov</div></div>}</section>
      <section id="produkty" className={styles.catalog}>
        <div className={styles.sectionHeading}><div><span className={styles.kicker}>KOLEKCIA PSIPEDIA</span><h2>Darčeky na mieru</h2></div><p>{products.length} skutočných dodávateľských konceptov. Ceny sú orientačný návrh predaja v EUR.</p></div>
        <div className={styles.filters} aria-label="Kategórie produktov">{categories.map(c=><button type="button" key={c} aria-pressed={activeCategory===c} onClick={()=>setCategory(c)}>{c}</button>)}</div>
        {categoryDescription&&<p className={real.note}>{categoryDescription}</p>}
        {!visible.length?<p className={real.note}>{activeCategory==="Všetky"?"Zatiaľ nemáme dostupné produkty od dodávateľov. Nevymýšľame ukážkové ponuky.":"V tejto kategórii zatiaľ nie sú produkty."}</p>:<div className={styles.grid}>{visible.map(p=><article key={p.supplier+p.id} className={styles.card}>
          <div className={styles.cardArt}><Photo key={p.id} p={p}/><span className={styles.personalBadge}>Personalizované</span></div>
          <div className={styles.cardBody}><small>{p.category} · {p.supplier}</small><h3>{p.title}</h3><p>{p.description||"Nový koncept dodávateľa."}</p>
          <div className={styles.cardBottom}><strong>{p.priceCents?formatPreviewPrice(p.priceCents):"Cena pripravujeme"}</strong><button type="button" onClick={()=>open(p)}>Prispôsobiť →</button></div>
          {!p.live&&<small className={real.source}>Uložená šablóna, dostupnosť ešte neoverená</small>}</div>
        </article>)}</div>}
      </section>
      <section className={styles.how} id="ako"><div><span className={styles.kicker}>AKO TO FUNGUJE</span><h2>Darček, ktorý nikto iný nemá.</h2></div><ol><li><b>Vyberte produkt</b><p>Reálny náhľad od dodávateľa.</p></li><li><b>Pridajte meno</b><p>Vyberte variant a doplňte meno psa.</p></li><li><b>Skontrolujte zadanie</b><p>Výslednú tlačovú grafiku pripravíme pred výrobou.</p></li></ol></section>
    </main>
    <footer className={styles.footer}><div className={styles.wrap}><strong>Psipedia · Obchod</strong><span>Neverejná ukážka. Nič sa neobjednáva ani neplatí.</span></div></footer>
    <dialog ref={dialog} className={styles.dialog} aria-label={selected?.title??"Testovací košík"} onCancel={e=>{e.preventDefault();close()}}>
      <div className={styles.modalHeader}><h2>{selected?.title??"Testovací košík"}</h2><button type="button" className={styles.close} aria-label="Zavrieť" onClick={close}>×</button></div>
      {selected&&<div className={styles.productConfig}><div><Photo key={selected.id} p={selected}/><small className={styles.hint}>Fotografia dodávateľa. Vaše meno sa doplní až pri príprave tlače.</small></div><form className={styles.form} onSubmit={e=>{e.preventDefault();add()}}>
        <label>Tvoje meno (voliteľné)<input maxLength={25} value={owner} onChange={e=>setOwner(e.target.value)}/></label>
        <label>Meno psa<input maxLength={25} required value={dog} onChange={e=>setDog(e.target.value)}/></label>
        <label>Variant<select value={variant} onChange={e=>setVariant(e.target.value)}>{!variant&&<option value="">Vyberte</option>}{selected.variants.map(v=><option disabled={v.available===false} key={v.label} value={v.label}>{v.label}{v.available===false?" · nedostupný":""}</option>)}</select></label>
        {selected.sizeGuide&&<div className={real.note} style={{whiteSpace:"pre-wrap"}}><b>Veľkostná tabuľka / poznámka</b><p>{selected.sizeGuide}</p></div>}
        {!selected.live&&<p className={styles.hint}>Varianty z uloženej šablóny, dostupnosť zatiaľ neoverená.</p>}
        <div className={styles.priceLine}><strong>{selected.priceCents?formatPreviewPrice(selected.priceCents):"Cena pripravujeme"}</strong><button type="submit" className={styles.primary} disabled={!selected.priceCents||!variant||!dog.trim()}>Do testovacieho košíka</button></div>
      </form></div>}
      {cartOpen&&!selected&&<div className={styles.cartBody}>{cart.length===0?<p>Košík je prázdny.</p>:cart.map(l=><div key={l.id} className={real.cartLine}><div><b>{l.title}</b><p>{l.variant} · {l.owner?l.owner+" & ":""}{l.dog}</p></div><strong>{formatPreviewPrice(l.cents)}</strong><button type="button" onClick={()=>setCart(old=>old.filter(x=>x.id!==l.id))}>Odstrániť</button></div>)}<div className={styles.priceLine}><strong>{formatPreviewPrice(total)}</strong><button className={styles.primary} type="button" onClick={close}>Pokračovať v prehliadaní</button></div><p>Testovací košík bez platby, objednávky a odoslania dodávateľovi.</p></div>}
    </dialog>
  </div>;
}
