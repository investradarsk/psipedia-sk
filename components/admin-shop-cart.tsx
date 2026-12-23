"use client";

import {useState} from "react";
import type {ShopPreviewProduct} from "@/lib/shop-supplier-preview";
import {
  SHOP_CART_MAX_NAME, SHOP_CART_MAX_QUANTITY, canReviewCart, cartCount, cartCurrentProduct,
  cartDraft, cartLineIsCurrent, cartLineSubtotal, cartSubtotal, cartVariantsForProduct,
  createCartLine, editCartLine, validCartQuantity, type ShopCartDraft, type ShopCartLine,
} from "@/lib/shop-private-cart";
import {formatPreviewPrice} from "@/lib/shop-preview-catalog";
import { initialPhotoForVariant } from "@/lib/shop-detail-selection";
import type { CheckoutDetails } from "@/lib/shop-private-checkout";
import { AdminShopCheckoutForm, CheckoutDetailsSummary } from "./admin-shop-checkout-form";
import styles from "./admin-shop-cart.module.css";

type Props = {
  lines: ShopCartLine[];
  products?: readonly ShopPreviewProduct[];
  onChange: (lines: ShopCartLine[]) => void;
  onContinue: () => void;
};
type Edit = {id:string; draft:ShopCartDraft};
type Stage = "cart" | "checkout" | "review" | "complete";

function CartPhoto({src,title}:{src:string;title:string}) {
  const [unavailable,setUnavailable]=useState(false);
  return unavailable?null:
    // eslint-disable-next-line @next/next/no-img-element -- Verified real supplier photo.
    <img className={styles.cartPhoto} src={src} alt={"Produktový náhľad: "+title} referrerPolicy="no-referrer" onError={()=>setUnavailable(true)}/>;
}
/** Render only inside the protected Admin storefront's modal. No network calls, real order or payments. */
export function AdminShopCart({lines,products,onChange,onContinue}:Props) {
  const [stage,setStage]=useState<Stage>("cart");
  const [editing,setEditing]=useState<Edit|null>(null);
  const [error,setError]=useState("");
  const [checkoutDetails,setCheckoutDetails]=useState<CheckoutDetails|null>(null);
  const current=(line:ShopCartLine)=>!products||cartLineIsCurrent(line,products);
  const ready=canReviewCart(lines)&&lines.every(current);
  const itemCount=cartCount(lines);

  function changeQuantity(line:ShopCartLine, quantity:number){
    if (!validCartQuantity(quantity)) return;
    if (editing && editing.id===line.id) {
      setEditing({...editing,draft:{...editing.draft,quantity}});
      return;
    }
    onChange(lines.map(item=>item.id===line.id?{...item,quantity}:item));
    setError("");
  }
  function beginEdit(line:ShopCartLine){
    setError("");
    setEditing({id:line.id,draft:cartDraft(line)});
  }
  function updateDraft(patch:Partial<ShopCartDraft>) {
    setEditing(value=>value?{...value,draft:{...value.draft,...patch}}:value);
  }
  function saveEdit(line:ShopCartLine) {
    if (!editing || editing.id!==line.id) return;
    const product=products?cartCurrentProduct(line,products):undefined;
    const edited=products
      ? product?createCartLine(product,editing.draft,line.id):null
      : editCartLine(line,editing.draft);
    if(!edited){
      setError("Skontroluj variant, meno psa, počet kusov a aktuálnu cenu. Produkt môže byť už nedostupný.");
      return;
    }
    onChange(lines.map(item=>item.id===line.id?edited:item));
    setEditing(null);setError("");
  }
  function remove(lineId:string) {
    onChange(lines.filter(line=>line.id!==lineId));
    if(editing?.id===lineId)setEditing(null);
    setError("");
    setStage("cart");
  }
  function review() {
    if(ready&&!editing){setStage("checkout");setError("");}
  }
  function complete() {
    if(ready&&checkoutDetails){
      setCheckoutDetails(null);
      setStage("complete");
    }
  }

  return <section className={styles.cart} aria-label="Testovací objednávkový proces">
    <p className={styles.banner}><strong>DEMO · Neverejný obchod.</strong> Žiadna platba, skutočná objednávka ani odoslanie dodávateľovi. Údaje z tohto košíka sa neukladajú.</p>
    {stage==="cart"?<>
      <h3 className={styles.heading}>Obsah košíka <small>({itemCount} ks)</small></h3>
      {!lines.length?<p className={styles.empty}>Košík je zatiaľ prázdny.</p>:<ul className={styles.lines}>
        {lines.map((line,index)=>{
          const product=products?cartCurrentProduct(line,products):undefined;
          const editForLine=editing && editing.id===line.id ? editing : null;
          const options=products?(product?cartVariantsForProduct(product):[]):line.variants;
          const selectedKey=editForLine?.draft.variant??"";
          const lineName=line.title+" ("+(index+1)+")";
          const selectedValue=line.variantKey.startsWith("id:")?line.variantKey.slice(3):line.variant;
          const photo=product?initialPhotoForVariant(product,selectedValue):"";
          return <li key={line.id} className={styles.line}>
            <div className={styles.productLine}>
              {photo&&<CartPhoto key={photo} src={photo} title={line.title}/>}
              <div className={styles.description}>
              <h4>{line.title}</h4>
              <p>{line.supplier} · {line.variant} · {formatPreviewPrice(line.cents)} / ks</p>
              <p><strong>Meno psa:</strong> {line.dog}{line.owner&&<> · <strong>Tvoje meno:</strong> {line.owner}</>}</p>
              {!current(line)&&<p className={styles.warning} role="status">Cena alebo variant sa zmenili, prípadne produkt nie je dostupný. Uprav položku alebo ju odstráň.</p>}
              </div>
            </div>
            <div className={styles.quantity} role="group" aria-label={"Počet kusov: "+lineName}>
              <button type="button" aria-label={"Znížiť počet: "+lineName} disabled={(editForLine?editForLine.draft.quantity:line.quantity)<=1} onClick={()=>changeQuantity(line,(editForLine?editForLine.draft.quantity:line.quantity)-1)}>−</button>
              <output aria-live="polite">{editForLine?editForLine.draft.quantity:line.quantity}</output>
              <button type="button" aria-label={"Zvýšiť počet: "+lineName} disabled={(editForLine?editForLine.draft.quantity:line.quantity)>=SHOP_CART_MAX_QUANTITY} onClick={()=>changeQuantity(line,(editForLine?editForLine.draft.quantity:line.quantity)+1)}>+</button>
            </div>
            <strong className={styles.amount}>{formatPreviewPrice(cartLineSubtotal(line))}</strong>
            <div className={styles.itemActions}>
              {!editForLine&&<button type="button" disabled={Boolean(editing)||(Boolean(products)&&!product)} className={styles.light} aria-label={"Upraviť položku: "+lineName} onClick={()=>beginEdit(line)}>Upraviť</button>}
              <button type="button" className={styles.light} aria-label={"Odstrániť položku: "+lineName} onClick={()=>remove(line.id)}>Odstrániť</button>
            </div>
            {editForLine&&<form className={styles.edit} onSubmit={event=>{event.preventDefault();saveEdit(line)}}>
              <label>Tvoje meno (voliteľné)<input maxLength={SHOP_CART_MAX_NAME} value={editForLine.draft.owner} onChange={e=>updateDraft({owner:e.target.value})}/></label>
              <label>Meno psa<input maxLength={SHOP_CART_MAX_NAME} required value={editForLine.draft.dog} onChange={e=>updateDraft({dog:e.target.value})}/></label>
              <label>Variant<select aria-label="Variant" value={options.some(v=>v.key===selectedKey)?selectedKey:""} required onChange={e=>updateDraft({variant:e.target.value})}>
                {!options.some(v=>v.key===selectedKey)&&<option value="">Vyber dostupný variant</option>}
                {options.map(variant=><option key={variant.key} value={variant.key}>{variant.label}</option>)}
              </select></label>
              {product&&product.priceCents!==line.cents&&<p className={styles.warning}>Nová cena za kus: {product.priceCents!==null?formatPreviewPrice(product.priceCents):"ešte nie je určená"}.</p>}
              <p className={styles.editHint}>Zmeny sa do košíka započítajú po uložení úpravy.</p>
              {error&&<p role="alert" className={styles.warning}>{error}</p>}
              <div className={styles.actions}>
                <button type="submit" className={styles.primary}>Uložiť úpravu</button>
                <button type="button" className={styles.light} onClick={()=>{setEditing(null);setError("")}}>Zrušiť</button>
              </div>
            </form>}
          </li>;
        })}
      </ul>}
      <div className={styles.summary}>
        <span>Medzisúčet produktov</span><strong aria-live="polite">{formatPreviewPrice(cartSubtotal(lines))}</strong>
        <p>Doprava a ďalšie poplatky ešte nie sú nakonfigurované.</p>
      </div>
      <div className={styles.actions}>
        <button type="button" className={styles.light} onClick={onContinue}>Pokračovať v prehliadaní</button>
        <button type="button" className={styles.primary} onClick={review} disabled={!ready||Boolean(editing)}>Pokračovať k pokladni</button>
      </div>
    </>:stage==="checkout"?<>
      {!ready&&<p role="alert" className={styles.warning}>Niektoré položky už nie sú aktuálne. Vráť sa do košíka a skontroluj ich.</p>}
      <AdminShopCheckoutForm initial={checkoutDetails} onBack={()=>setStage("cart")}
        onSubmit={details=>{if(ready){setCheckoutDetails(details);setStage("review");}}}/>
    </>:<>
      <div className={styles.review}>
        <h3 className={styles.heading}>{stage==="complete"?"Simulácia dokončená":"Kontrola testovacej objednávky"}</h3>
        <p>{stage==="complete"?"Test úspešne dokončený. Nič nebolo zaplatené, uložené ani odoslané.":"Skontroluj si zvolené produkty, počty kusov, varianty a mená pred simuláciou."}</p>
        {stage==="review"&&checkoutDetails&&<CheckoutDetailsSummary details={checkoutDetails} onEdit={()=>setStage("checkout")}/>}
        <ul className={styles.reviewLines}>
          {lines.map(line=><li key={line.id}><div>
            <strong>{line.quantity}× {line.title}</strong>
            <p>{line.variant} · Meno psa: {line.dog}{line.owner&&" · Tvoje meno: "+line.owner}</p>
          </div><strong>{formatPreviewPrice(cartLineSubtotal(line))}</strong></li>)}
        </ul>
        <div className={styles.summary}><span>Medzisúčet produktov ({itemCount} ks)</span><strong>{formatPreviewPrice(cartSubtotal(lines))}</strong><p>Doprava, dane a ostávajúce poplatky nie sú súčasťou simulácie; konečnú cenu zatiaľ nepočítame.</p></div>
        {!ready&&<p role="alert" className={styles.warning}>Niektoré položky už nie sú aktuálne. Vráť sa do košíka a skontroluj ich.</p>}
        <div className={styles.actions}>
          <button type="button" className={styles.light} onClick={()=>setStage("cart")}>Späť do košíka</button>
          {stage==="review"?<button type="button" disabled={!ready||!checkoutDetails} className={styles.primary} onClick={complete}>Simulovať dokončenie · bez platby</button>:<button type="button" className={styles.primary} onClick={onContinue}>Ukončiť ukážku</button>}
        </div>
      </div>
    </>}
  </section>;
}
