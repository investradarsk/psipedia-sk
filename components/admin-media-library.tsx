"use client";
import { useCallback,useEffect,useRef,useState } from "react";
import { AdminMediaTransform } from "@/components/admin-media-transform";
import { AdminGalleryDropzone } from "@/components/admin-gallery-dropzone";
import { uploadAdminImage } from "@/lib/admin-image-upload";
import styles from "./admin-media-library.module.css";

type Item={object_key:string;image_url:string;filename:string;title:string;alt_text:string;credit:string;credit_url:string;mime_type:string;byte_size:number;uploaded_at:string;width:number|null;height:number|null;archived_at:string|null};
type Usage={items:{table:string;id:string;title:string}[];truncated:boolean;scope:string;error?:string};
type Gallery={id:string;name:string;source_prefix:string|null;count:number;bytes?:number};
type Storage={items:number;bytes:number;trash_bytes:number;trash_items:number;unhashed:number;duplicates:{groups:number;copies:number;potential_bytes:number}|null};
type Removal={key:string;references:string[];aliases:string[];unused:boolean;eligibleAt:string|null;canDelete:boolean;exists:boolean;bytes:number;deleted?:boolean};
const formatBytes=(n:number)=>n>=1e9?(n/1e9).toFixed(2)+" GB":(n/1e6).toFixed(1)+" MB";
type Catalogue={items:Item[];galleries:Gallery[];total:number;offset:number;limit:number};
const prefixes=["articles","authors","breeds","events","directory","help","lost-found","eshops","section-visuals","facebook-images","media-library"];
const empty:Catalogue={items:[],galleries:[],total:0,offset:0,limit:48};
async function command(payload:Record<string,unknown>){
  const response=await fetch("/api/admin/media-library",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});
  const body=await response.json() as {error?:string;id:string;scanned:number;inserted:number;nextCursor:string|null;hashed?:number;skipped?:number;deleted?:boolean;references?:string[];aliases?:string[];eligibleAt?:string|null};
  if(!response.ok)throw new Error(body.error||"Operácia zlyhala.");
  return body;
}
const errorText=(e:unknown)=>e instanceof Error?e.message:"Operácia zlyhala.";
export function AdminMediaLibrary(){
  const [data,setData]=useState<Catalogue>(empty);
  const [storage,setStorage]=useState<Storage|null>(null);const [duplicates,setDuplicates]=useState(false);const [sort,setSort]=useState("");const [removal,setRemoval]=useState<Removal|null>(null);
  const [gallery,setGallery]=useState("");const [q,setQ]=useState("");const [mime,setMime]=useState("");
  const [shape,setShape]=useState("");const [from,setFrom]=useState("");const [to,setTo]=useState("");const [archived,setArchived]=useState(false);
  const [offset,setOffset]=useState(0);const [revision,setRevision]=useState(0);
  const [loading,setLoading]=useState(true);const [importing,setImporting]=useState(false);const [loadFailed,setLoadFailed]=useState(false);const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");const [notice,setNotice]=useState("");
  const [name,setName]=useState("");const [target,setTarget]=useState("");
  const [selected,setSelected]=useState<string[]>([]);const [detail,setDetail]=useState<Item|null>(null);
  const [usage,setUsage]=useState<Usage|null>(null);const [usageLoading,setUsageLoading]=useState(false);
  const locked=useRef(false);const stopImport=useRef(false);
  const refresh=useCallback(()=>setRevision(v=>v+1),[]);
  useEffect(()=>{
    const controller=new AbortController();
    const timer=setTimeout(()=>{
      setLoading(true);
      const params=new URLSearchParams({gallery,q,mime,shape,from,to,sort,duplicates:duplicates?"1":"0",archived:archived?"1":"0",offset:String(offset)});
      void fetch("/api/admin/media-library?storage=1",{cache:"no-store",signal:controller.signal}).then(async r=>{if(r.ok){const result=await r.json() as Storage;if(!controller.signal.aborted)setStorage(result);}}).catch(()=>{});
      fetch("/api/admin/media-library?"+params,{cache:"no-store",signal:controller.signal})
        .then(async r=>{const body=await r.json() as Catalogue & {error?:string};if(!r.ok)throw new Error(body.error||"Načítanie zlyhalo.");return body as Catalogue;})
        .then(body=>{if(!controller.signal.aborted){setData(body);setLoadFailed(false);}})
        .catch(e=>{if(!controller.signal.aborted){setError(errorText(e));setLoadFailed(true);setData(empty);}})
        .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    },180);
    return()=>{clearTimeout(timer);controller.abort();};
  },[gallery,q,mime,shape,from,to,archived,offset,revision,duplicates,sort]);
  function resetPage(){setOffset(0);setSelected([]);setDetail(null);setUsage(null);setRemoval(null);}
  async function checkUsage(item:Item){
    setUsageLoading(true);setUsage(null);setError("");
    try{const response=await fetch("/api/admin/media-library?"+new URLSearchParams({usage:item.object_key}),{cache:"no-store"});const result=await response.json() as Usage;if(!response.ok)throw Error(result.error||"Kontrola použitia zlyhala.");setUsage(result);}catch(e){setError(errorText(e));}finally{setUsageLoading(false);}
  }
  async function measure(item:Item){
    await perform(async()=>{const image=new Image();image.src=item.image_url;await image.decode();const width=image.naturalWidth,height=image.naturalHeight;await command({action:"dimensions",key:item.object_key,width,height});setDetail(current=>current?.object_key===item.object_key?{...current,width,height}:current);setNotice("Rozmery uložené.");});
  }
  async function saveVariant(item:Item,file:File){
    const uploaded=await uploadAdminImage(file,"media-library");
    await command({action:"register",key:uploaded.imageKey,gallery:gallery||undefined});
    if(uploaded.imageKey!==item.object_key)await command({action:"edit",key:uploaded.imageKey,title:(item.title||item.filename).slice(0,175)+" – upravené",alt_text:item.alt_text,credit:item.credit,credit_url:item.credit_url});
    setNotice("Upravená verzia je uložená v knižnici. Pôvodný obrázok zostal nezmenený.");refresh();
  }
  function chooseGallery(id:string){setGallery(id);setDuplicates(false);resetPage();}
  async function checkRemoval(key:string){const r=await fetch("/api/admin/media-library?"+new URLSearchParams({removal:key}),{cache:"no-store"});if(!r.ok)throw Error("Úplná kontrola použitia zlyhala; mazanie nie je povolené.");return await r.json() as Removal;}
  async function hashExisting(){setImporting(true);try{await perform(async()=>{stopImport.current=false;let after:string|null=null,hashed=0,skipped=0;do{if(stopImport.current)break;const result=await command({action:"hash-legacy",after});hashed+=result.hashed??0;skipped+=result.skipped??0;after=result.nextCursor;setNotice("Kontrola identických súborov: "+hashed+" vypočítaných, "+skipped+" preskočených.");}while(after);});}finally{setImporting(false);}}
  async function purge(keys:string[]){if(!keys.length||!window.confirm("Natrvalo vymazať "+keys.length+" fotografií z R2? Ukonči ostatné úpravy a importy. Vymažú sa iba overené fotografie v koši aspoň 24 hodín."))return;
    await perform(async()=>{let deleted=0,blocked=0;for(const key of keys){try{const result=await command({action:"purge",key,confirmation:"DELETE-R2",maintenance:true});if(result.deleted)deleted++;else blocked++;}catch{blocked++;}}setNotice("Natrvalo vymazané: "+deleted+". Zablokované alebo neoverené: "+blocked+".");resetPage();});}
  async function auditSelected(keys:string[]){await perform(async()=>{let unused=0,used=0,unknown=0;const candidates:string[]=[];for(const key of keys.slice(0,8)){try{const result=await checkRemoval(key);if(result.unused){unused++;candidates.push(key);}else used++;}catch{unknown++;}}setSelected(candidates);setNotice("Skontrolované najviac 8: nepoužívané kandidáty "+unused+", chránené "+used+", neoverené "+unknown+". Vybrané zostali iba kandidáty. Žiadne mazanie.");});}
  async function perform(task:()=>Promise<void>){
    if(locked.current)return;locked.current=true;setBusy(true);setError("");setNotice("");
    try{await task();}catch(e){setError(errorText(e));}
    finally{locked.current=false;setBusy(false);refresh();}
  }
  async function upload(files:File[]){
    await perform(async()=>{
      let count=0;const failures:string[]=[];
      for(const file of files){
        try{
          const uploaded=await uploadAdminImage(file,"media-library");
          await command({action:"register",key:uploaded.imageKey,gallery:gallery||undefined});count++;
        }catch(e){failures.push(file.name+": "+errorText(e));}
      }
      setNotice("Pridané fotografie: "+count+" z "+files.length+".");
      if(failures.length)setError(failures.join(" | ")+" Ak bol súbor nahratý, môže ho doplniť import z R2.");
      resetPage();
    });
  }
  async function importExisting(){
    setImporting(true);
    try{await perform(async()=>{
      stopImport.current=false;let scanned=0,inserted=0;
      for(const prefix of prefixes){
        let cursor:string|null=null;
        do{
          if(stopImport.current){setNotice("Import zastavený. Pridané: "+inserted+". Ďalšie spustenie bezpečne zopakuje kontrolu.");return;}
          const result=await command({action:"import",prefix,cursor});
          scanned+=result.scanned;inserted+=result.inserted;
          setNotice("Import "+prefix+": skontrolované "+scanned+", nové "+inserted+".");
          cursor=result.nextCursor;
        }while(cursor);
      }
      setNotice("Import dokončený. Skontrolované "+scanned+", nové "+inserted+".");
    });}finally{setImporting(false);}
  }
  const active=data.galleries.find(g=>g.id===gallery);
  const disabled=busy||loading||loadFailed;
  return <section className={styles.library} aria-label="Knižnica médií">
    <div className={styles.toolbar}>
      <AdminGalleryDropzone label="Nahrať fotografie" onFiles={upload} busy={busy} disabled={loading||archived||loadFailed} maxFiles={20} onRejected={setError}/>
      <button type="button" onClick={()=>void importExisting()} disabled={disabled}>Načítať existujúce z R2</button>
      <button type="button" onClick={()=>void hashExisting()} disabled={disabled}>Zistiť identické staršie fotografie</button>
      {importing&&<button type="button" onClick={()=>{stopImport.current=true;}}>Zastaviť import</button>}
      <button type="button" onClick={()=>{resetPage();refresh();}} disabled={busy}>Obnoviť</button>
    </div>
    {storage&&<p className={styles.notice}>Evidované R2: {storage.items} fotografií · {formatBytes(storage.bytes)} · Kôš: {storage.trash_items} / {formatBytes(storage.trash_bytes)} · Identické kópie: {storage.duplicates?.copies??0} · Bez hashu: {storage.unhashed}. Nejde o celý R2 bucket.</p>}
    {notice&&<p role="status" className={styles.notice}>{notice}</p>}
    {error&&<p role="alert" className={styles.error}>{error}</p>}
    <div className={styles.layout}>
      <aside className={styles.sidebar}>
        <h2>Galérie</h2>
        <button type="button" aria-pressed={!gallery&&!archived&&!duplicates} disabled={busy} onClick={()=>{setArchived(false);chooseGallery("");}}>Všetky médiá</button>
        {data.galleries.map(g=><button type="button" key={g.id} aria-pressed={g.id===gallery&&!archived} disabled={busy} onClick={()=>{setArchived(false);chooseGallery(g.id);}}>{g.name} <span title={formatBytes(g.bytes??0)}>{g.count}</span></button>)}
        <button type="button" aria-pressed={duplicates} disabled={busy} onClick={()=>{setArchived(false);setGallery("");setDuplicates(true);resetPage();}}>Identické fotografie</button>
        <button type="button" aria-pressed={archived} disabled={busy} onClick={()=>{setArchived(true);chooseGallery("");}}>Kôš</button>
        <form className={styles.create} onSubmit={e=>{e.preventDefault();void perform(async()=>{const result=await command({action:"create-gallery",name});setName("");setArchived(false);chooseGallery(result.id);});}}>
          <label htmlFor="media-gallery-name">Nová galéria</label>
          <input id="media-gallery-name" value={name} onChange={e=>setName(e.target.value)} maxLength={120} required placeholder="Názov galérie"/>
          <button disabled={disabled||!name.trim()}>Vytvoriť</button>
        </form>
        {active&&<div className={styles.galleryActions}>
          <button type="button" disabled={disabled} onClick={()=>void perform(async()=>{await command({action:"normalize-order",gallery});setNotice("Poradie galérie pripravené na úpravu.");})}>Pripraviť poradie</button>
          <button type="button" disabled={disabled} onClick={()=>{const next=window.prompt("Nový názov galérie",active.name);if(next?.trim())void perform(async()=>{await command({action:"rename-gallery",id:active.id,name:next});});}}>Premenovať</button>
          <button type="button" disabled={disabled} onClick={()=>{if(window.confirm("Odstrániť galériu? Fotografie zostanú v knižnici."))void perform(async()=>{await command({action:"delete-gallery",id:active.id});chooseGallery("");});}}>Odstrániť galériu</button>
        </div>}
      </aside>
      <div className={styles.content}>
        <h2>{archived?"Kôš":duplicates?"Identické fotografie":active?.name||"Všetky médiá"}</h2>
        <div className={styles.filters}>
          <label>Hľadať<input value={q} placeholder="Názov alebo ALT" onChange={e=>{setQ(e.target.value);resetPage();}}/></label>
          <label>Formát<select value={mime} onChange={e=>{setMime(e.target.value);resetPage();}}><option value="">Všetky</option>{["jpeg","png","webp","avif"].map(f=><option key={f} value={"image/"+f}>{f.toUpperCase()}</option>)}</select></label>
          <label>Rozmery<select value={shape} onChange={e=>{setShape(e.target.value);resetPage();}}><option value="">Všetky</option><option value="landscape">Na šírku</option><option value="portrait">Na výšku</option><option value="square">Štvorec</option><option value="unknown">Nezistené</option></select></label>
          <label>Zoradenie<select value={sort} onChange={e=>{setSort(e.target.value);resetPage();}}><option value="">Predvolené</option><option value="size">Najväčšie súbory</option></select></label>
          <label>Od<input type="date" value={from} onChange={e=>{setFrom(e.target.value);resetPage();}}/></label>
          <label>Do<input type="date" value={to} onChange={e=>{setTo(e.target.value);resetPage();}}/></label>
        </div>
        <div className={styles.toolbar}>
          <span>{loading?"Načítavam…":data.total+" fotografií"} · {selected.length} vybraných</span>
          <button type="button" disabled={disabled||!data.items.length} onClick={()=>setSelected(data.items.map(i=>i.object_key))}>Vybrať stranu</button>
          <button type="button" disabled={!selected.length||busy} onClick={()=>setSelected([])}>Zrušiť výber</button>
          <button type="button" disabled={disabled||!selected.length} onClick={()=>void auditSelected(selected)}>Overiť nepoužívané (max. 8)</button>
          {!archived&&<button type="button" disabled={disabled||!selected.length} onClick={()=>void perform(async()=>{for(const key of selected)await command({action:"archive",key});setNotice("Fotografie presunuté do koša.");resetPage();})}>Presunúť výber do koša</button>}
          {archived&&<><button type="button" disabled={disabled||!selected.length} onClick={()=>void purge(selected)}>Natrvalo vymazať výber</button><button type="button" disabled={disabled||!data.items.length} onClick={()=>void purge(data.items.map(i=>i.object_key))}>Vyprázdniť zobrazenú stranu koša</button></>}
          <select aria-label="Cieľová galéria" value={target} onChange={e=>setTarget(e.target.value)}><option value="">Pridať do galérie…</option>{data.galleries.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select>
          <button type="button" disabled={disabled||!target||!selected.length||archived} onClick={()=>void perform(async()=>{await command({action:"add",gallery:target,keys:selected});setNotice("Fotografie boli pridané do galérie.");setSelected([]);})}>Pridať</button>
          {active&&<button type="button" disabled={disabled||!selected.length} onClick={()=>void perform(async()=>{await command({action:"remove",gallery,keys:selected});setSelected([]);})}>Odobrať z galérie</button>}
        </div>
        {!loading&&!data.items.length&&<p>Žiadne fotografie. Nahraj nové alebo načítaj existujúce z R2.</p>}
        <div className={styles.grid} aria-busy={loading}>
          {data.items.map((item,index)=><article key={item.object_key} className={styles.tile}>
            <button type="button" className={styles.preview} disabled={loading||usageLoading} onClick={()=>{setDetail({...item});setUsage(null);setRemoval(null);}}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={item.image_url+"?w=320"} alt={item.alt_text||item.title||item.filename} loading="lazy" decoding="async"/>
            </button>
            <label className={styles.tileLabel}><input type="checkbox" checked={selected.includes(item.object_key)} disabled={disabled} onChange={e=>setSelected(prev=>e.target.checked?[...prev,item.object_key]:prev.filter(k=>k!==item.object_key))}/><span title={item.title||item.filename}>{item.title||item.filename}</span></label>
            {active&&!archived&&<div className={styles.toolbar}><button type="button" aria-label="Posunúť fotografiu dopredu" disabled={disabled||index===0} onClick={()=>void perform(async()=>{await command({action:"normalize-order",gallery});await command({action:"reorder",gallery,key:item.object_key,other:data.items[index-1].object_key});})}>↑</button><button type="button" aria-label="Posunúť fotografiu dozadu" disabled={disabled||index===data.items.length-1} onClick={()=>void perform(async()=>{await command({action:"normalize-order",gallery});await command({action:"reorder",gallery,key:item.object_key,other:data.items[index+1].object_key});})}>↓</button></div>}
          </article>)}
        </div>
        <div className={styles.toolbar}>
          <button type="button" disabled={disabled||offset===0} onClick={()=>{setOffset(Math.max(0,offset-48));setSelected([]);setDetail(null);}}>Predchádzajúca</button>
          <span>{data.total?Math.min(offset+1,data.total):0}–{Math.min(offset+48,data.total)} / {data.total}</span>
          <button type="button" disabled={disabled||offset+48>=data.total} onClick={()=>{setOffset(offset+48);setSelected([]);setDetail(null);}}>Ďalšia</button>
        </div>
      </div>
      {detail&&<aside className={styles.detail} aria-label="Detail fotografie">
        <div className={styles.toolbar}><h2>Detail fotografie</h2><button type="button" onClick={()=>setDetail(null)}>Zavrieť</button></div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className={styles.detailImage} src={detail.image_url+"?w=640"} alt={detail.alt_text||detail.filename}/>
        <p>{detail.filename} · {(detail.byte_size/1024).toFixed(0)} kB · {detail.mime_type} · {detail.width&&detail.height?detail.width+" × "+detail.height+" px":"Rozmery nezistené"}</p>
        <button type="button" disabled={busy} onClick={()=>void measure(detail)}>Zistiť rozmery</button>
        <AdminMediaTransform key={detail.object_key} source={detail.image_url} name={detail.filename} disabled={busy||!!detail.archived_at} onSave={file=>saveVariant(detail,file)}/>
        <button type="button" disabled={busy||usageLoading} onClick={()=>void checkUsage(detail)}>{usageLoading?"Kontrolujem…":"Kde sa fotografia používa?"}</button>
        {usage&&<div className={styles.usage}><strong>Priame odkazy v obsahu</strong>{usage.items.length?<ul>{usage.items.map(item=><li key={item.table+":"+item.id}>{item.title} <small>({item.table} · {item.id})</small></li>)}</ul>:<p>Nenašli sa priame odkazy.</p>}{usage.truncated&&<p>Zobrazená je len časť výsledkov.</p>}<small>Kontrola nezahŕňa externé weby ani kompatibilné kópie. Nie je podkladom na fyzické vymazanie.</small></div>}
        <button type="button" disabled={busy} onClick={()=>void perform(async()=>{setRemoval(await checkRemoval(detail.object_key));})}>Overiť bezpečnosť vymazania</button>
        {removal?.key===detail.object_key&&<div className={styles.usage}><strong>{removal.unused?"Bez nájdených databázových odkazov":"Chránená fotografia"}</strong><p>{removal.references.join(", ")}{removal.aliases.length?" · kompatibilné kópie: "+removal.aliases.length:""}</p><small>{removal.eligibleAt?"Mazanie najskôr: "+new Date(removal.eligibleAt).toLocaleString("sk-SK"):"Najskôr presuň do koša."}</small><small>Externé odkazy a neuložené editory nie sú overiteľné.</small></div>}
        {!!detail.archived_at&&<button type="button" disabled={busy} onClick={()=>void purge([detail.object_key])}>Natrvalo vymazať z R2</button>}
        <form className={styles.create} onSubmit={e=>{e.preventDefault();void perform(async()=>{await command({action:"edit",key:detail.object_key,title:detail.title,alt_text:detail.alt_text,credit:detail.credit,credit_url:detail.credit_url});setNotice("Údaje uložené.");});}}>
          <label>Názov<input value={detail.title} maxLength={200} onChange={e=>setDetail({...detail,title:e.target.value})}/></label>
          <label>ALT text<textarea value={detail.alt_text} maxLength={500} onChange={e=>setDetail({...detail,alt_text:e.target.value})}/></label>
          <label>Autor / zdroj<input value={detail.credit} maxLength={500} onChange={e=>setDetail({...detail,credit:e.target.value})}/></label>
          <label>URL zdroja<input type="url" value={detail.credit_url} maxLength={2048} onChange={e=>setDetail({...detail,credit_url:e.target.value})}/></label>
          <button disabled={busy}>Uložiť údaje</button>
        </form>
        <div className={styles.galleryActions}>
          <button type="button" onClick={()=>void navigator.clipboard.writeText(new URL(detail.image_url,window.location.origin).href).then(()=>setNotice("URL skopírovaná.")).catch(()=>setError("URL sa nepodarilo skopírovať."))}>Kopírovať URL</button>
          <a href={detail.image_url} download={detail.filename}>Stiahnuť originál</a>
          <a href={detail.image_url} target="_blank" rel="noreferrer">Otvoriť originál</a>
          <button type="button" disabled={busy} onClick={()=>void perform(async()=>{await command({action:detail.archived_at?"restore":"archive",key:detail.object_key});setNotice(detail.archived_at?"Fotografia obnovená.":"Fotografia skrytá z knižnice. Verejné odkazy sa nemenia.");setDetail(null);setSelected([]);})}>{detail.archived_at?"Obnoviť z koša":"Presunúť do koša"}</button>
        </div>
      </aside>}
    </div>
  </section>;
}
