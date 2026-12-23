"use client";
import {useEffect,useState} from "react";
import {MAX_SHIPPING_METHODS,SHOP_SHIPPING_COUNTRIES,parseShopShippingEuro,parseShopShippingSettings,shippingCountryLabel,type ShopShippingCountry,type ShopShippingSettings} from "@/lib/private-shop-shipping";
import styles from "./admin-shop-shipping-settings.module.css";
type Row={key:string;id:string|null;country:ShopShippingCountry;title:string;enabled:boolean;price:string;freeFrom:string;position:string};
const euros=(cents:number)=>(cents/100).toFixed(2).replace(".",",");
const draft=(settings:ShopShippingSettings):Row[]=>settings.methods.map(m=>({key:m.id,id:m.id,country:m.country,title:m.title,enabled:m.enabled,price:euros(m.priceCents),freeFrom:m.freeFromCents===null?"":euros(m.freeFromCents),position:String(m.position)}));
export function AdminShopShippingSettings({settings,onChange}:{settings:ShopShippingSettings;onChange:(updated:ShopShippingSettings)=>void}) {
  const [rows,setRows]=useState<Row[]>(()=>draft(settings));
  const [revision,setRevision]=useState(settings.revision);
  const [pending,setPending]=useState(false);
  const [message,setMessage]=useState("");
  const [error,setError]=useState("");
  const dirty=JSON.stringify(rows)!==JSON.stringify(draft(settings));
  const stale=settings.revision!==revision;
  useEffect(()=>{
    // If refresh finds a newer version while a user edits, preserve edits and
    // require explicit reset rather than overwriting either tab's changes.
    if(!dirty&&settings.revision!==revision){setRows(draft(settings));setRevision(settings.revision);}
  },[settings,revision,dirty]);
  function update(key:string,value:Partial<Row>){setRows(all=>all.map(row=>row.key===key?{...row,...value}:row));setMessage("");setError("");}
  function add(){setRows(all=>[...all,{key:crypto.randomUUID(),id:null,country:"SK",title:"",enabled:false,price:"",freeFrom:"",position:"0"}]);setError("");setMessage("");}
  async function save(){
    if(pending||stale)return;
    setError("");setMessage("");
    const methods=[];
    for(const row of rows){
      const priceCents=parseShopShippingEuro(row.price),freeFromCents=row.freeFrom.trim()?parseShopShippingEuro(row.freeFrom):null;
      if(!row.title.trim()||priceCents===null||(row.freeFrom.trim()&&freeFromCents===null)||!/^\d{1,5}$/.test(row.position)){
        setError("Doplň názov, platnú cenu v eurách a poradie každého spôsobu dopravy. Hranica zdarma môže zostať prázdna.");return;
      }
      methods.push({id:row.id,country:row.country,title:row.title,enabled:row.enabled,priceCents,freeFromCents,position:Number(row.position)});
    }
    setPending(true);
    try{
      const response=await fetch("/api/admin/eshop/shipping-settings",{method:"PUT",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({revision,methods})});
      const data:unknown=await response.json();
      if(!response.ok)throw Error(data!==null&&typeof data==="object"&&"error" in data&&typeof data.error==="string"?data.error:"Nastavenia dopravy sa nepodarilo uložiť.");
      const updated=parseShopShippingSettings(data);
      setRows(draft(updated));setRevision(updated.revision);onChange(updated);
      setMessage("Ceny a spôsoby dopravy sú uložené. Platí iba v súkromnom náhľade.");
    }catch(e){setError(e instanceof Error?e.message:"Nastavenia dopravy sa nepodarilo uložiť.");}
    finally{setPending(false);}
  }
  async function reload(){
    setPending(true);setError("");setMessage("");
    try{
      const response=await fetch("/api/admin/eshop/shipping-settings",{credentials:"same-origin",cache:"no-store"});
      if(!response.ok)throw Error("Nastavenia dopravy sa nepodarilo obnoviť.");
      const latest=parseShopShippingSettings(await response.json());
      setRows(draft(latest));setRevision(latest.revision);onChange(latest);
    }catch(e){setError(e instanceof Error?e.message:"Nastavenia dopravy sa nepodarilo obnoviť.");}
    finally{setPending(false);}
  }
  return <section className={styles.panel} aria-label="Ceny dopravy pre zákazníkov">
    <h2>Ceny dopravy pre zákazníkov</h2>
    <p>Vlastné ceny v EUR podľa krajiny. Nie sú odvodené z nákladov Printify či Printful. Bez povoleného spôsobu zostane doprava v náhľade nedostupná.</p>
    {!rows.length&&<p className={styles.empty}>Nastav svoj prvý spôsob dopravy. Zatiaľ neponúkame žiadny.</p>}
    {rows.map((row,index)=><fieldset key={row.key} className={styles.row} disabled={pending}>
      <legend>Spôsob dopravy {index+1}</legend>
      <label>Názov<input value={row.title} maxLength={100} onChange={e=>update(row.key,{title:e.target.value})} placeholder="Názov služby"/></label>
      <label>Krajina<select value={row.country} onChange={e=>update(row.key,{country:e.target.value as ShopShippingCountry})}>{SHOP_SHIPPING_COUNTRIES.map(c=><option key={c} value={c}>{shippingCountryLabel(c)}</option>)}</select></label>
      <label>Cena dopravy (€)<input inputMode="decimal" value={row.price} onChange={e=>update(row.key,{price:e.target.value})} placeholder="Zadaj cenu"/></label>
      <label>Doprava zdarma od (€)<input inputMode="decimal" value={row.freeFrom} onChange={e=>update(row.key,{freeFrom:e.target.value})} placeholder="Bez hranice"/></label>
      <label>Poradie<input type="number" min={0} max={99999} step={1} value={row.position} onChange={e=>update(row.key,{position:e.target.value})}/></label>
      <label className={styles.check}><input type="checkbox" checked={row.enabled} onChange={e=>update(row.key,{enabled:e.target.checked})}/>Povoliť zákazníkom</label>
      {row.id===null&&<button type="button" className={styles.secondary} onClick={()=>setRows(all=>all.filter(r=>r.key!==row.key))}>Odobrať nový spôsob</button>}
    </fieldset>)}
    {stale&&<p role="alert" className={styles.alert}>Nastavenia sa zmenili. Obnov uložené hodnoty pred ďalšou úpravou.</p>}
    {error&&<p role="alert" className={styles.alert}>{error}</p>}
    {message&&<p role="status">{message}</p>}
    <div className={styles.actions}>
      <button type="button" className={styles.secondary} disabled={pending||stale||rows.length>=MAX_SHIPPING_METHODS} onClick={add}>Pridať spôsob</button>
      <button type="button" className={styles.primary} disabled={pending||stale||!dirty} onClick={()=>void save()}>{pending?"Pracujem…":"Uložiť ceny dopravy"}</button>
      <button type="button" className={styles.secondary} disabled={pending} onClick={()=>void reload()}>Obnoviť uložené hodnoty</button>
    </div>
    <p>Pri dosiahnutí zadanej hranice medzisúčtu tovaru bude doprava zdarma. Vypnutím existujúci spôsob zachováš v nastaveniach, no prestane byť dostupný.</p>
  </section>;
}
