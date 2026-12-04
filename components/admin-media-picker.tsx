"use client";
import {useEffect,useState} from "react";
import { Check, Heart, Images, Search, X } from "lucide-react";
import {AdminModalDialog} from "@/components/admin-interaction-system";
import type {AdminLibraryImage} from "@/lib/admin-media-selection";
import { mediaGalleryPath, type MediaGalleryPathEntry } from "@/lib/admin-media-gallery-path";
import styles from "./admin-media-picker.module.css";
type Row={object_key:string;image_url:string;filename:string;title:string;alt_text:string;credit:string;mime_type:string;byte_size:number;favorite?:number};
type Page={items:Row[];galleries:MediaGalleryPathEntry[];total:number;error?:string};
export function AdminMediaPicker({disabled=false,limit=1,facebookCompatible=false,onSelect}:{disabled?:boolean;limit?:number;facebookCompatible?:boolean;onSelect:(images:AdminLibraryImage[])=>void|Promise<void>}){
  const [open,setOpen]=useState(false);
  return <><button type="button" className="admin-upload-button" disabled={disabled||limit<=0} onClick={()=>setOpen(true)}>Z knižnice médií</button>
    {open&&<PickerDialog limit={Math.max(1,Math.min(48,limit))} facebookCompatible={facebookCompatible} onSelect={onSelect} onClose={()=>setOpen(false)}/>}</>;
}
function PickerDialog({limit,facebookCompatible,onSelect,onClose}:{limit:number;facebookCompatible:boolean;onSelect:(images:AdminLibraryImage[])=>void|Promise<void>;onClose:()=>void}){
  const [gallery,setGallery]=useState("");const [q,setQ]=useState("");const [offset,setOffset]=useState(0);const [fit,setFit]=useState<"contain"|"cover">("contain");const [sort,setSort]=useState("");
  const [page,setPage]=useState<Page>({items:[],galleries:[],total:0});const [loading,setLoading]=useState(true);
  const [selected,setSelected]=useState<AdminLibraryImage[]>([]);const [error,setError]=useState("");const [busy,setBusy]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    const timer=setTimeout(()=>{
      setLoading(true);setError("");
      const query=new URLSearchParams({gallery,q,sort,offset:String(offset)});
      fetch("/api/admin/media-library?"+query,{cache:"no-store",signal:controller.signal})
        .then(async r=>{const data=await r.json() as Page;if(!r.ok)throw Error(data.error||"Knižnica nie je dostupná.");return data;})
        .then(data=>{if(!controller.signal.aborted)setPage(previous=>offset===0?data:{...data,items:[...previous.items,...data.items.filter(row=>!previous.items.some(old=>old.object_key===row.object_key))]});})
        .catch(e=>{if(!controller.signal.aborted){setPage({items:[],galleries:[],total:0});setError(e instanceof Error?e.message:"Načítanie zlyhalo.");}})
        .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    },150);
    return()=>{clearTimeout(timer);controller.abort();};
  },[gallery,q,offset,sort]);
  function toggle(row:Row){
    const value:AdminLibraryImage={kind:"library",key:row.object_key,url:row.image_url,name:row.filename,type:row.mime_type,size:row.byte_size,alt:row.alt_text,credit:row.credit};
    setSelected(old=>old.some(item=>item.key===value.key)?old.filter(item=>item.key!==value.key):limit===1?[value]:old.length<limit?[...old,value]:old);
  }
  async function confirm(){
    if(!selected.length||busy)return;setBusy(true);setError("");
    try{await onSelect(selected);onClose();}catch(e){setError(e instanceof Error?e.message:"Výber zlyhal.");}finally{setBusy(false);}
  }
  const galleriesById = new Map(page.galleries.map((entry) => [entry.id, entry]));
  return <AdminModalDialog open title="Vybrať z knižnice médií" description="Použi už uložené fotografie. Výber ešte neukladá ani nepublikuje profil." onClose={()=>{if(!busy)onClose();}} className={styles.dialog}
    footer={<div className={styles.toolbar}><span>Vybrané: {selected.length}/{limit}</span><button type="button" disabled={busy} onClick={()=>setSelected([])}>Zrušiť výber</button><button type="button" disabled={busy||!selected.length} onClick={()=>void confirm()}>{busy?"Pripravujem…":"Použiť výber"}</button></div>}>
    <div className={styles.toolbar}><label><span><Images size={15}/> Galéria</span><select value={gallery} disabled={busy} onChange={e=>{setGallery(e.target.value);setOffset(0);setLoading(true);}}><option value="">Všetky médiá</option><option value="favorites">Obľúbené</option>{page.galleries.filter((entry) => entry.id !== "favorites").map((entry) => (
      <option key={entry.id} value={entry.id}>
        {mediaGalleryPath(galleriesById, entry.id).map((part) => part.name).join(" / ")}
      </option>
    ))}</select></label>
      <label><span><Search size={15}/> Hľadať</span><input value={q} disabled={busy} onChange={e=>{setQ(e.target.value);setOffset(0);setLoading(true);}} placeholder="Názov alebo ALT"/></label><label>Zoradenie<select value={sort} disabled={busy} onChange={e=>{setSort(e.target.value);setOffset(0);setLoading(true);}}><option value="">Predvolené</option><option value="recent">Najnovšie</option><option value="oldest">Najstaršie</option><option value="size">Najväčšie</option></select></label><button type="button" aria-pressed={fit==="contain"} onClick={()=>setFit(v=>v==="contain"?"cover":"contain")}>{fit==="contain"?"Celé fotografie":"Orezané náhľady"}</button></div>
    {selected.length>0&&<div className={styles.selectedStrip} aria-label="Poradie vybraných fotografií">{selected.map((item,index)=><button type="button" disabled={busy} key={item.key} title={"Odobrať: "+item.name} aria-label={"Odobrať fotografiu "+(index+1)} onClick={()=>setSelected(old=>old.filter(x=>x.key!==item.key))}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={item.url+"?w=160"} alt={item.alt||item.name}/><span>{index+1}</span><X size={12}/></button>)}</div>}
    {error&&<p role="alert">{error}</p>}{loading&&<p role="status">Načítavam…</p>}
    {!loading&&!page.items.length&&!error&&<p>Žiadne fotografie v tomto výbere.</p>}
    <div className={styles.grid} data-fit={fit} aria-busy={loading}>
      {page.items.map(row=>{const checked=selected.some(item=>item.key===row.object_key);const incompatible=facebookCompatible&&(!["image/jpeg","image/png","image/webp"].includes(row.mime_type)||row.byte_size>8*1024*1024);
        return <button type="button" key={row.object_key} aria-pressed={checked} disabled={busy||loading||incompatible||(!checked&&limit>1&&selected.length>=limit)} className={styles.tile} aria-label={row.title||row.alt_text||row.filename} onClick={()=>toggle(row)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={row.image_url+"?w=320"} alt={row.alt_text||row.title||row.filename} loading="lazy" decoding="async"/><span className={styles.mark}>{checked&&<Check size={17}/>}</span>{row.favorite===1&&<Heart className={styles.favorite} size={16} fill="currentColor"/>}<span className={styles.name}>{row.title||row.alt_text||"Fotografia"}</span>
          {incompatible&&<small>Nepodporovaný formát / veľkosť</small>}{checked&&<small>✓ Vybrané</small>}
        </button>;})}
    </div>
    <div className={styles.more}><span>{Math.min(page.items.length,page.total)} / {page.total}</span>{page.items.length<page.total&&<button type="button" disabled={busy||loading} onClick={()=>{setOffset(offset+48);setLoading(true);}}>Načítať ďalších 48</button>}</div>
  </AdminModalDialog>;
}
