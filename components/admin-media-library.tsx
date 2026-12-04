"use client";
import { useEffect,useRef,useState, type MouseEvent } from "react";
import { ArrowDown, ArrowUp, Check, ChevronDown, Copy, Folder, FolderPlus, Heart, Image as ImageIcon, Images, Info, LayoutGrid, List, Search, SlidersHorizontal, Trash2, Upload, X, Clock, GripVertical, RefreshCw, Maximize2 } from "lucide-react";
import { AdminDrawer, AdminModalDialog } from "@/components/admin-interaction-system";
import { AdminMediaTransform } from "@/components/admin-media-transform";
import { AdminGalleryDropzone } from "@/components/admin-gallery-dropzone";
import { uploadAdminImage } from "@/lib/admin-image-upload";
import { AdminMediaAssignDialog } from "@/components/admin-media-assign-dialog";
import { storeMediaTransfer } from "@/lib/admin-media-transfer";
import type { AdminLibraryImage } from "@/lib/admin-media-selection";
import { differenceHash, compareVisualHashes } from "@/lib/admin-media-visual-similarity";
import { mediaGalleryPath, type MediaGalleryPathEntry } from "@/lib/admin-media-gallery-path";
import styles from "./admin-media-library.module.css";

type Item={object_key:string;image_url:string;filename:string;title:string;alt_text:string;credit:string;credit_url:string;mime_type:string;byte_size:number;uploaded_at:string;width:number|null;height:number|null;archived_at:string|null;sha256?:string|null;favorite?:number};
type Usage={items:{table:string;id:string;title:string}[];truncated:boolean;scope:string;error?:string};
type Gallery = MediaGalleryPathEntry & { source_prefix: string | null; count: number; bytes?: number };
type Storage={purgeEnabled?:boolean;items:number;bytes:number;trash_bytes:number;trash_items:number;unhashed:number;duplicates:{groups:number;copies:number;potential_bytes:number}|null};
type Removal={key:string;references:string[];aliases:string[];unused:boolean;locked?:boolean;purgeEnabled?:boolean;eligibleAt:string|null;canDelete:boolean;exists:boolean;bytes:number;deleted?:boolean};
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
  const [view,setView]=useState<"grid"|"list">("grid");const [density,setDensity]=useState("medium");const [fit,setFit]=useState<"cover"|"contain">("contain");
  const [filtersOpen,setFiltersOpen]=useState(false);const [maintenanceOpen,setMaintenanceOpen]=useState(false);const [sidebarOpen,setSidebarOpen]=useState(true);const [reordering,setReordering]=useState(false);const [recent,setRecent]=useState(false);
  const [zoom,setZoom]=useState<Item|null>(null);const [bulkOpen,setBulkOpen]=useState(false);const [bulkField,setBulkField]=useState("credit");const [bulkValue,setBulkValue]=useState("");const [auditResults,setAuditResults]=useState<Record<string,"unused"|"used"|"unknown">>({});const [reviewOnly,setReviewOnly]=useState(false);
  const [comparison,setComparison]=useState<{rows:Item[];pairs:{left:string;right:string;distance:number}[];total:number;truncated:boolean;skipped:number}|null>(null);
  const [assignImages,setAssignImages]=useState<AdminLibraryImage[]|null>(null);
  const selectionAnchor=useRef<string|null>(null);const dragged=useRef<string|null>(null);
  const [storage,setStorage]=useState<Storage|null>(null);const [duplicates,setDuplicates]=useState(false);const [sort,setSort]=useState("");const [removal,setRemoval]=useState<Removal|null>(null);
  const [gallery,setGallery]=useState("");const [q,setQ]=useState("");const [mime,setMime]=useState("");
  const [shape,setShape]=useState("");const [from,setFrom]=useState("");const [to,setTo]=useState("");const [archived,setArchived]=useState(false);
  const [offset,setOffset]=useState(0);const [revision,setRevision]=useState(0);
  const [loading,setLoading]=useState(true);const [importing,setImporting]=useState(false);const [loadFailed,setLoadFailed]=useState(false);const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");const [notice,setNotice]=useState("");
  const [name,setName]=useState("");const [target,setTarget]=useState("");
  const [folderName, setFolderName] = useState("");
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [selected,setSelected]=useState<string[]>([]);const [detail,setDetail]=useState<Item|null>(null);
  const [usage,setUsage]=useState<Usage|null>(null);const [usageLoading,setUsageLoading]=useState(false);
  const locked=useRef(false);const stopImport=useRef(false);
  function refresh(){setLoading(true);setSelected([]);selectionAnchor.current=null;setOffset(0);setRevision(v=>v+1);}
  useEffect(()=>{
    const controller=new AbortController();
    const timer=setTimeout(()=>{
      setLoading(true);
      const params=new URLSearchParams({gallery,q,mime,shape,from,to,sort:recent?"recent":sort,duplicates:duplicates?"1":"0",archived:archived?"1":"0",offset:String(offset)});
      void fetch("/api/admin/media-library?storage=1",{cache:"no-store",signal:controller.signal}).then(async r=>{if(r.ok){const result=await r.json() as Storage;if(!controller.signal.aborted)setStorage(result);}}).catch(()=>{});
      fetch("/api/admin/media-library?"+params,{cache:"no-store",signal:controller.signal})
        .then(async r=>{const body=await r.json() as Catalogue & {error?:string};if(!r.ok)throw new Error(body.error||"Načítanie zlyhalo.");return body as Catalogue;})
        .then(body=>{if(!controller.signal.aborted){setData(previous=>offset===0?body:{...body,items:[...previous.items,...body.items.filter(item=>!previous.items.some(existing=>existing.object_key===item.object_key))]});setLoadFailed(false);}})
        .catch(e=>{if(!controller.signal.aborted){setError(errorText(e));setLoadFailed(true);setData(empty);}})
        .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    },180);
    return()=>{clearTimeout(timer);controller.abort();};
  },[gallery,q,mime,shape,from,to,archived,offset,revision,duplicates,sort,recent]);
  function resetPage(){setLoading(true);setRevision(v=>v+1);setOffset(0);setSelected([]);selectionAnchor.current=null;setDetail(null);setUsage(null);setRemoval(null);setAuditResults({});setReviewOnly(false);setReordering(false);}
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
  function chooseGallery(id: string) {
    setSidebarOpen(false);
    setGallery(id);
    setDuplicates(false);
    setRecent(false);
    setCreatingFolder(false);
    setFolderName("");
    setTarget("");
    resetPage();
  }
  function openDetail(item:Item){setDetail({...item});setUsage(null);setRemoval(null);}
  function chooseItem(item:Item,event:MouseEvent){const key=item.object_key;const anchor=selectionAnchor.current;const rows=visibleItems.map(i=>i.object_key);setSelected(old=>{if(event.shiftKey&&anchor&&rows.includes(anchor)){const start=rows.indexOf(anchor),end=rows.indexOf(key);return [...new Set([...old,...rows.slice(Math.min(start,end),Math.max(start,end)+1)])].slice(0,48);}if(event.ctrlKey||event.metaKey||old.length)return old.includes(key)?old.filter(k=>k!==key):[...old,key].slice(0,48);return [key];});selectionAnchor.current=key;}
  async function favorite(keys:string[],enabled=true){await perform(async()=>{await command({action:"favorite",keys,enabled});setDetail(current=>current&&keys.includes(current.object_key)?{...current,favorite:enabled?1:0}:current);setNotice(enabled?"Pridané medzi obľúbené.":"Odstránené z obľúbených.");});}
  async function move(key:string,other:string){if(!reordering||!gallery||key===other)return;await perform(async()=>{await command({action:"normalize-order",gallery});await command({action:"reorder",gallery,key,other});});}
  async function addDragged(id:string){const key=dragged.current;dragged.current=null;if(!key||archived||busy)return;const keys=selected.includes(key)?selected:[key];if(id==="favorites"){await favorite(keys);return;}await perform(async()=>{await command({action:"add",gallery:id,keys});setNotice("Výber pridaný do galérie.");});}
  async function checkRemoval(key:string){const r=await fetch("/api/admin/media-library?"+new URLSearchParams({removal:key}),{cache:"no-store"});if(!r.ok)throw Error("Úplná kontrola použitia zlyhala; mazanie nie je povolené.");return await r.json() as Removal;}
  async function hashExisting(){setImporting(true);try{await perform(async()=>{stopImport.current=false;let after:string|null=null,hashed=0,skipped=0;do{if(stopImport.current)break;const result=await command({action:"hash-legacy",after});hashed+=result.hashed??0;skipped+=result.skipped??0;after=result.nextCursor;setNotice("Kontrola identických súborov: "+hashed+" vypočítaných, "+skipped+" preskočených.");}while(after);});}finally{setImporting(false);}}
  async function purge(keys:string[]){if(!storage?.purgeEnabled){setError("Trvalé mazanie R2 je vypnuté. Vyžaduje režim údržby.");return;}if(!keys.length||!window.confirm("Natrvalo vymazať "+keys.length+" fotografií z R2? Potvrď, že všetky ostatné editory, importy a automatické zápisy sú zastavené. Vymažú sa iba overené fotografie v koši aspoň 24 hodín."))return;
    await perform(async()=>{let deleted=0,blocked=0;const failures:string[]=[];for(const key of keys){try{const result=await command({action:"purge",key,confirmation:"DELETE-R2",maintenance:true});if(result.deleted)deleted++;else{blocked++;if(failures.length<4)failures.push(key.split("/").at(-1)+": "+(result.references?.length?"Používa sa v "+result.references.join(", "):result.aliases?.length?"Existujú kompatibilné kópie":"Nespĺňa podmienky mazania"));}}catch(e){blocked++;if(failures.length<4)failures.push(key.split("/").at(-1)+": "+errorText(e));}}setNotice("Natrvalo vymazané: "+deleted+". Zablokované alebo neoverené: "+blocked+".");if(failures.length)setError(failures.join(" | "));resetPage();});}
  async function auditSelected(keys:string[]){await perform(async()=>{let unused=0,used=0,unknown=0;const candidates:string[]=[];const results:Record<string,"unused"|"used"|"unknown">={};for(const key of keys.slice(0,8)){try{const result=await checkRemoval(key);if(result.unused){unused++;candidates.push(key);results[key]="unused";}else{used++;results[key]="used";}}catch{unknown++;results[key]="unknown";}}setAuditResults(old=>({...old,...results}));setSelected(candidates);setNotice("Skontrolované najviac 8: nepoužívané kandidáty "+unused+", chránené "+used+", neoverené "+unknown+". Vybrané zostali iba kandidáty. Žiadne mazanie.");},false);}
  function libraryImages(keys:string[]){const result:AdminLibraryImage[]=[];for(const key of keys){const item=data.items.find(row=>row.object_key===key)??(detail?.object_key===key?detail:null);if(!item||item.archived_at)throw Error("Niektoré fotografie už nie sú dostupné. Vyber ich znova.");result.push({kind:"library",key:item.object_key,url:item.image_url,name:item.filename,type:item.mime_type,size:item.byte_size,alt:item.alt_text,credit:item.credit});}return result;}
  function assignContent(keys:string[]){try{setAssignImages(libraryImages(keys));}catch(e){setError(errorText(e));}}
  function openFacebook(keys:string[],graphic=false){try{const images=libraryImages(keys);window.location.assign(storeMediaTransfer("/admin/facebook-obrazky",graphic?"graphic":"facebook",images));}catch(e){setError(errorText(e));}}
  async function compareSimilar(){
    const candidates=(selected.length>1?visibleItems.filter(item=>selected.includes(item.object_key)):visibleItems).slice(0,48);
    if(candidates.length<2)return;
    await perform(async()=>{
      const hashes:{key:string;hash:string}[]=[];
      let skipped=0,checked=0;
      // Small, bounded thumbnail scan; no R2 writes, no original replacement.
      for(let start=0;start<candidates.length;start+=4){
        await Promise.all(candidates.slice(start,start+4).map(async item=>{
          try{
            const url=new URL(item.image_url+"?w=160",window.location.origin);
            if(url.origin!==window.location.origin||!url.pathname.startsWith("/media/"))throw Error("Invalid thumbnail");
            const response=await fetch(url,{signal:AbortSignal.timeout(10000),redirect:"error"});
            if(!response.ok)throw Error("Thumbnail unavailable");
            const blob=await response.blob();if(blob.size>8*1024*1024)throw Error("Thumbnail too large");
            const bitmap=await createImageBitmap(blob);
            try{
              const canvas=document.createElement("canvas");canvas.width=9;canvas.height=8;
              const ctx=canvas.getContext("2d",{willReadFrequently:true});if(!ctx)throw Error("Canvas unavailable");
              ctx.drawImage(bitmap,0,0,9,8);
              hashes.push({key:item.object_key,hash:differenceHash(ctx.getImageData(0,0,9,8).data)});
            }finally{bitmap.close();}
          }catch{skipped++;}
        }));
        checked=Math.min(start+4,candidates.length);
        setNotice("Porovnávam náhľady: "+checked+" / "+candidates.length+".");
      }
      const result=compareVisualHashes(hashes);
      setComparison({rows:candidates,...result,skipped});
      setNotice("Vizuálne porovnanie: "+result.total+" možných dvojíc; neoverené "+skipped+".");
    },false);
  }
  async function perform(task:()=>Promise<void>,reload=true){
    if(locked.current)return;locked.current=true;setBusy(true);setError("");setNotice("");
    try{await task();}catch(e){setError(errorText(e));}
    finally{locked.current=false;setBusy(false);if(reload)refresh();}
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
  const galleriesById = new Map(data.galleries.map((entry) => [entry.id, entry]));
  const active = galleriesById.get(gallery);
  const folders = data.galleries.filter((entry) => entry.id !== "favorites");
  const rootGalleries = folders.filter((entry) => !entry.parent_id);
  const folderPath = mediaGalleryPath(galleriesById, gallery);
  const childFolders = active ? folders.filter((entry) => entry.parent_id === active.id) : [];
  const canCreateFolder = active && active.id !== "favorites" && Object.hasOwn(active, "parent_id");
  const disabled=busy||loading||loadFailed;
  const visibleItems=reviewOnly?data.items.filter(item=>auditResults[item.object_key]==="unused"):data.items;
  const title=archived?"Kôš":duplicates?"Identické fotografie":recent?"Nedávne":gallery==="favorites"?"Obľúbené":active?.name||"Všetky médiá";
  const filterCount=[mime,shape,from,to].filter(Boolean).length;
  return <section className={styles.library} aria-label="Knižnica médií" data-media-library-v2>
    <div className={styles.topbar}>
      <div><h2>Správa fotografií</h2><p>Všetky galérie a fotografie na jednom mieste</p></div>
      <div className={styles.toolbar}><div className={styles.upload}><Upload size={17} aria-hidden="true"/><AdminGalleryDropzone label="Nahrať fotografie" onFiles={upload} busy={busy&&!importing} disabled={disabled||archived} maxFiles={20} onRejected={setError}/></div>
      <button type="button" onClick={()=>{resetPage();refresh();}} disabled={busy}><RefreshCw size={16}/> Obnoviť</button>
      <button type="button" aria-expanded={maintenanceOpen} onClick={()=>setMaintenanceOpen(v=>!v)}><SlidersHorizontal size={16}/> Úložisko <ChevronDown size={14}/></button></div>
    </div>
    <div className={styles.stats}>
      <div><span>Fotografie v evidencii</span><strong>{storage?storage.items.toLocaleString("sk-SK"):"—"}</strong><small>Unikátne kľúče súborov</small></div>
      <div><span>Evidované úložisko</span><strong>{storage?formatBytes(storage.bytes):"—"}</strong><small>Nie celý R2 bucket</small></div>
      <div><span>Identické kópie</span><strong>{storage?storage.duplicates?.copies??0:"—"}</strong><small>{storage?formatBytes(storage.duplicates?.potential_bytes??0)+" potenciálne":"Výpočet hashov"}</small></div>
      <div><span>Kôš</span><strong>{storage?storage.trash_items:"—"}</strong><small>{storage?formatBytes(storage.trash_bytes):"—"}</small></div>
    </div>
    {maintenanceOpen&&<div className={styles.maintenance}><div className={styles.toolbar}><button type="button" onClick={()=>void importExisting()} disabled={disabled}>Načítať existujúce z R2</button><button type="button" onClick={()=>void hashExisting()} disabled={disabled}>Zistiť identické staršie fotografie</button></div><p>Bez hashu: {storage?.unhashed??"—"}. Kontroly sú ručné a nič automaticky nemažú.</p></div>}
    {importing&&<div className={styles.maintenance}><div className={styles.progress} role="progressbar" aria-label="Spracovanie súborov"/><button type="button" onClick={()=>{stopImport.current=true;}}>Zastaviť spracovanie</button></div>}
    {notice&&<p role="status" className={styles.notice}>{notice}</p>}
    {error&&<p role="alert" className={styles.error}>{error}</p>}
    <div className={styles.layout}>
      <button type="button" className={styles.mobileNav} aria-expanded={sidebarOpen} onClick={()=>setSidebarOpen(v=>!v)}><Folder size={17}/> Knižnica a galérie <ChevronDown size={16}/></button>
      <aside className={styles.sidebar} data-open={sidebarOpen}>
        <h2>Knižnica</h2>
        <button type="button" aria-pressed={!gallery&&!archived&&!duplicates&&!recent} disabled={busy} onClick={()=>{setArchived(false);chooseGallery("");}}><Images size={17}/> Všetky médiá</button>
        <button type="button" aria-pressed={recent} disabled={busy} onClick={()=>{setArchived(false);chooseGallery("");setRecent(true);}}><Clock size={17}/> Nedávne</button>
        <button type="button" aria-pressed={gallery==="favorites"&&!archived} disabled={busy} onClick={()=>{setArchived(false);chooseGallery("favorites");}} onDragOver={e=>{if(dragged.current&&!archived)e.preventDefault();}} onDrop={e=>{e.preventDefault();void addDragged("favorites");}}><Heart size={17}/> Obľúbené <span>{data.galleries.find(g=>g.id==="favorites")?.count??0}</span></button>
        <button type="button" aria-pressed={duplicates} disabled={busy} onClick={()=>{setArchived(false);chooseGallery("");setDuplicates(true);setSort("");}}><Copy size={17}/> Duplicity</button>
        <button type="button" aria-pressed={archived} disabled={busy} onClick={()=>{setArchived(true);chooseGallery("");}}><Trash2 size={17}/> Kôš <span>{storage?.trash_items??0}</span></button>
        <div className={styles.sidebarHeading}><h2>Galérie</h2><span>{rootGalleries.length}</span></div>
        {rootGalleries.map(g=><button type="button" key={g.id} aria-pressed={g.id===gallery&&!archived} disabled={busy} onClick={()=>{setArchived(false);chooseGallery(g.id);}} onDragOver={e=>{if(dragged.current&&!archived)e.preventDefault();}} onDrop={e=>{e.preventDefault();void addDragged(g.id);}}><Folder size={17}/><span className={styles.galleryName}>{g.name}</span><span title={formatBytes(g.bytes??0)}>{g.count}</span></button>)}
        <form className={styles.create} onSubmit={e=>{e.preventDefault();void perform(async()=>{const result=await command({action:"create-gallery",name});setName("");setArchived(false);chooseGallery(result.id);});}}>
          <label htmlFor="media-gallery-name">Nová galéria</label><input id="media-gallery-name" value={name} onChange={e=>setName(e.target.value)} maxLength={120} required placeholder="Názov galérie"/><button disabled={disabled||!name.trim()}><FolderPlus size={16}/> Vytvoriť</button>
        </form>
        {active&&active.id!=="favorites"&&<div className={styles.galleryActions}>
          <button type="button" disabled={disabled} onClick={()=>{const next=window.prompt("Nový názov galérie",active.name);if(next?.trim())void perform(async()=>{await command({action:"rename-gallery",id:active.id,name:next});});}}>Premenovať galériu</button>
          <button type="button" className={styles.danger} disabled={disabled || childFolders.length > 0}
            title={childFolders.length ? "Najprv odstráň podpriečinky." : undefined}
            onClick={()=>{if(window.confirm("Odstrániť galériu? Fotografie zostanú v knižnici."))void perform(async()=>{await command({action:"delete-gallery",id:active.id});chooseGallery(active.parent_id ?? "");});}}>Odstrániť galériu</button>
        </div>}
      </aside>
      <div className={styles.content}>
        <div className={styles.contentHeader}><div><h2>{title}</h2><p>{loading?"Načítavam…":data.total.toLocaleString("sk-SK")+" fotografií"}{active?" · "+formatBytes(active.bytes??0):""}</p></div>
          <div className={styles.toolbar}><button type="button" aria-label="Mriežka" title="Mriežka" aria-pressed={view==="grid"} onClick={()=>setView("grid")}><LayoutGrid size={18}/></button><button type="button" aria-label="Zoznam" title="Zoznam" aria-pressed={view==="list"} onClick={()=>setView("list")}><List size={18}/></button></div>
        </div>
        {active && active.id !== "favorites" && (
          <>
            {folderPath.length > 1 && (
              <nav className={styles.toolbar + " " + styles.folderNavigation} aria-label="Cesta k priečinku">
                {folderPath.slice(0, -1).map((entry) => (
                  <button type="button" key={entry.id} disabled={busy} onClick={() => chooseGallery(entry.id)}>
                    <span>{entry.name}</span>
                  </button>
                ))}
                <span aria-current="location">{active.name}</span>
              </nav>
            )}
            {(childFolders.length > 0 || canCreateFolder) && (
              <div className={styles.toolbar + " " + styles.folderNavigation} role="group" aria-label="Podpriečinky">
                {childFolders.map((entry) => (
                  <button
                    type="button"
                    key={entry.id}
                    disabled={disabled}
                    onClick={() => chooseGallery(entry.id)}
                    onDragOver={(event) => {
                      if (dragged.current && !archived) event.preventDefault();
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      void addDragged(entry.id);
                    }}
                  >
                    <Folder size={17} aria-hidden="true" />
                    <span>{entry.name}</span>
                    <span>({entry.count})</span>
                  </button>
                ))}
                {canCreateFolder && !creatingFolder && (
                  <button type="button" disabled={disabled} onClick={() => setCreatingFolder(true)}>
                    <FolderPlus size={16} aria-hidden="true" /> Nový priečinok
                  </button>
                )}
              </div>
            )}
            {canCreateFolder && creatingFolder && (
              <form
                className={styles.toolbar}
                onSubmit={(event) => {
                  event.preventDefault();
                  void perform(async () => {
                    const result = await command({ action: "create-gallery", name: folderName, parentId: active.id });
                    chooseGallery(result.id);
                  });
                }}
              >
                <label htmlFor="media-subfolder-name">Názov priečinka</label>
                <input
                  id="media-subfolder-name"
                  value={folderName}
                  onChange={(event) => setFolderName(event.target.value)}
                  maxLength={120}
                  required
                />
                <button type="submit" disabled={disabled || !folderName.trim()}>Vytvoriť priečinok</button>
                <button type="button" disabled={busy} onClick={() => setCreatingFolder(false)}>Zrušiť</button>
              </form>
            )}
          </>
        )}
        <div className={styles.searchbar}><label className={styles.search}><Search size={18}/><input aria-label="Hľadať fotografie" value={q} placeholder="Hľadať podľa názvu alebo ALT…" onChange={e=>{setQ(e.target.value);resetPage();}}/></label><button type="button" aria-expanded={filtersOpen} onClick={()=>setFiltersOpen(v=>!v)}><SlidersHorizontal size={17}/> Filtre{filterCount?" ("+filterCount+")":""}</button><select aria-label="Zoradenie" value={sort} disabled={recent||reordering} onChange={e=>{setSort(e.target.value);resetPage();}}><option value="">Predvolené</option><option value="recent">Najnovšie</option><option value="oldest">Najstaršie</option><option value="size">Najväčšie</option></select></div>
        {filtersOpen&&<div className={styles.filters}>
          <label>Formát<select value={mime} onChange={e=>{setMime(e.target.value);resetPage();}}><option value="">Všetky</option>{["jpeg","png","webp","avif"].map(f=><option key={f} value={"image/"+f}>{f.toUpperCase()}</option>)}</select></label>
          <label>Orientácia<select value={shape} onChange={e=>{setShape(e.target.value);resetPage();}}><option value="">Všetky</option><option value="landscape">Na šírku</option><option value="portrait">Na výšku</option><option value="square">Štvorec</option><option value="unknown">Nezistené</option></select></label>
          <label>Od<input type="date" value={from} onChange={e=>{setFrom(e.target.value);resetPage();}}/></label><label>Do<input type="date" value={to} onChange={e=>{setTo(e.target.value);resetPage();}}/></label>
          <button type="button" onClick={()=>{setMime("");setShape("");setFrom("");setTo("");resetPage();}}>Zrušiť filtre</button>
        </div>}
        <div className={styles.viewbar}><div className={styles.toolbar}><button type="button" disabled={disabled||!visibleItems.length} onClick={()=>setSelected(visibleItems.slice(0,48).map(i=>i.object_key))}>Vybrať (max. 48)</button>
        {active&&!archived&&!duplicates&&<button type="button" aria-pressed={reordering} disabled={disabled||!!q||!!filterCount||reviewOnly||(!reordering&&data.total<2)} onClick={()=>{setSort("");setOffset(0);setReordering(v=>!v);setSelected([]);setRevision(v=>v+1);setLoading(true);}}><GripVertical size={17}/> {reordering?"Ukončiť zoradenie":"Upraviť poradie"}</button>}
        <button type="button" disabled={disabled||reviewOnly||!visibleItems.some(i=>!auditResults[i.object_key])} onClick={()=>void auditSelected(visibleItems.filter(i=>!auditResults[i.object_key]).slice(0,8).map(i=>i.object_key))}>Overiť ďalších 8</button>
        <button type="button" disabled={disabled||visibleItems.length<2} onClick={()=>void compareSimilar()}>Porovnať podobnosť (48)</button>
        <button type="button" aria-pressed={reviewOnly} disabled={busy||!Object.values(auditResults).includes("unused")} onClick={()=>{setReviewOnly(v=>!v);setSelected([]);}}>Nepoužívané kandidáty</button></div>
        <div className={styles.toolbar}>{view==="grid"&&<><select aria-label="Veľkosť náhľadov" value={density} onChange={e=>setDensity(e.target.value)}><option value="small">Malé</option><option value="medium">Stredné</option><option value="large">Veľké</option></select><button type="button" aria-pressed={fit==="contain"} onClick={()=>setFit(v=>v==="contain"?"cover":"contain")}>{fit==="contain"?"Celé fotografie":"Orezané náhľady"}</button></>}</div></div>
        {reordering&&<p className={styles.hint}>Presuň fotografiu na inú a vymeň ich poradie. Prístupnou alternatívou sú šípky. Zoradenie je uložené v galérii.</p>}
        {duplicates&&<p className={styles.hint}>Skupiny sú zoradené podľa SHA-256. Ide o identické bajty, nie iba podobné fotografie. Súbory bez hashu zatiaľ nie sú porovnané.</p>}
        {reviewOnly&&<p className={styles.hint}>Zobrazuje len kandidátov overených počas tejto návštevy. Nejde o potvrdenie bezpečného odstránenia.</p>}
        {selected.length>0&&<div className={styles.selectionBar} role="region" aria-label="Akcie výberu"><strong>{selected.length} vybraných</strong><button type="button" aria-label="Zrušiť výber" disabled={busy} onClick={()=>{setSelected([]);selectionAnchor.current=null;}}><X size={16}/></button>
          <button type="button" disabled={disabled} onClick={()=>void auditSelected(selected)}>Overiť použitie (8)</button>
          {!archived&&<><button type="button" disabled={disabled} onClick={()=>assignContent(selected)}>Priradiť k obsahu</button><button type="button" disabled={disabled||selected.length>10} onClick={()=>openFacebook(selected)}>Facebook príspevok</button>{selected.length===1&&<button type="button" disabled={disabled} onClick={()=>openFacebook(selected,true)}>Editor grafiky</button>}<button type="button" disabled={disabled} onClick={()=>void favorite(selected,gallery!=="favorites")}><Heart size={16}/> {gallery==="favorites"?"Odobrať obľúbené":"Obľúbené"}</button>
          <button type="button" disabled={disabled} onClick={()=>{setBulkValue("");setBulkOpen(true);}}>Upraviť údaje</button>
          <select aria-label="Cieľová galéria" value={target} onChange={e=>setTarget(e.target.value)}><option value="">Vybrať cieľovú galériu…</option>{folders.filter((entry) => entry.id !== gallery).map((entry) => (
            <option key={entry.id} value={entry.id}>
              {mediaGalleryPath(galleriesById, entry.id).map((part) => part.name).join(" / ")}
            </option>
          ))}</select>
          <button type="button" disabled={disabled||!target} onClick={()=>void perform(async()=>{await command({action:"add",gallery:target,keys:selected});setNotice("Fotografie boli pridané do galérie.");setSelected([]);})}>Pridať</button>
          {active && active.id !== "favorites" && (
            <button type="button" disabled={disabled || !target} onClick={() => void perform(async () => {
              await command({ action: "move", source: gallery, gallery: target, keys: selected });
              setNotice("Fotografie boli presunuté.");
            })}>
              Presunúť
            </button>
          )}
          {active&&<button type="button" disabled={disabled} onClick={()=>void perform(async()=>{await command({action:"remove",gallery,keys:selected});setSelected([]);})}>Odobrať z galérie</button>}
          <button type="button" className={styles.danger} disabled={disabled} onClick={()=>void perform(async()=>{for(const key of selected)await command({action:"archive",key});setNotice("Fotografie presunuté do koša.");resetPage();})}><Trash2 size={16}/> Do koša</button></>}
          {archived&&<><button type="button" disabled={disabled} onClick={()=>void perform(async()=>{for(const key of selected)await command({action:"restore",key});resetPage();})}>Obnoviť výber</button><button type="button" className={styles.danger} disabled={disabled||!storage?.purgeEnabled} onClick={()=>void purge(selected)}>Natrvalo vymazať</button></>}
        </div>}
        {archived&&!storage?.purgeEnabled&&<p className={styles.hint}>Trvalé mazanie z R2 je vypnuté mimo režimu údržby. Do koša môžeš ukladať a kontrolovať fotografie.</p>}
        {archived&&<button type="button" className={styles.danger} disabled={disabled||!data.items.length||!storage?.purgeEnabled} onClick={()=>void purge(data.items.slice(0,48).map(i=>i.object_key))}>Vyprázdniť najviac 48 fotografií z koša</button>}
        {!loading&&!visibleItems.length&&<div className={styles.emptyState}><ImageIcon size={34}/><h3>Žiadne fotografie</h3><p>{reviewOnly?"Zatiaľ nemáš overené kandidáty.":duplicates?"Najprv vypočítaj hashe starších súborov v časti Úložisko.":"Zmeň výber alebo nahraj nové fotografie."}</p></div>}
        <div className={styles.grid} data-view={view} data-density={density} data-fit={fit} aria-busy={loading}>
          {visibleItems.map((item,index)=>{const checked=selected.includes(item.object_key);const groupStart=duplicates&&item.sha256&&(index===0||visibleItems[index-1].sha256!==item.sha256);return <div key={item.object_key} className={styles.tile} data-selected={checked} data-reordering={reordering} draggable={!disabled&&!archived} onDragStart={e=>{dragged.current=item.object_key;e.dataTransfer.setData("text/plain",item.object_key);e.dataTransfer.effectAllowed="copyMove";}} onDragEnd={()=>{dragged.current=null;}} onDragOver={e=>{if(reordering&&dragged.current)e.preventDefault();}} onDrop={e=>{if(!reordering||!dragged.current)return;e.preventDefault();const source=dragged.current;dragged.current=null;void move(source,item.object_key);}}>
            {groupStart&&<span className={styles.groupLabel}>Identická skupina · {item.sha256?.slice(0,8)}</span>}
            <button type="button" className={styles.preview} aria-label={"Vybrať "+(item.title||item.alt_text||item.filename)} aria-pressed={checked} disabled={disabled||usageLoading} onClick={e=>chooseItem(item,e)} onDoubleClick={()=>setZoom(item)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={item.image_url+(density==="large"?"?w=640":"?w=320")} alt={item.alt_text||item.title||item.filename} loading="lazy" decoding="async" draggable={false}/>
              <span className={styles.checkmark}>{checked&&<Check size={17}/>}</span>
              {item.favorite===1&&<Heart className={styles.favoriteMark} size={19} fill="currentColor"/>}
            </button>
            <div className={styles.tileInfo}><div className={styles.tileMeta}><strong title={item.title||item.alt_text||item.filename}>{item.title||item.alt_text||"Fotografia"}</strong><small>{formatBytes(item.byte_size)} · {item.mime_type.split("/")[1].toUpperCase()}{item.archived_at?.startsWith("purge:")?" · Nedokončené mazanie":""}{auditResults[item.object_key]==="unused"?" · Kandidát":auditResults[item.object_key]==="used"?" · Chránená":auditResults[item.object_key]==="unknown"?" · Neoverená":""}</small></div><button type="button" title="Detail fotografie" aria-label={"Detail: "+(item.title||item.filename)} disabled={disabled||usageLoading} onClick={()=>openDetail(item)}><Info size={17}/></button></div>
            {reordering&&<div className={styles.reorder}><button type="button" aria-label="Posunúť dopredu" disabled={disabled||index===0} onClick={()=>void move(item.object_key,visibleItems[index-1].object_key)}><ArrowUp size={16}/></button><button type="button" aria-label="Posunúť dozadu" disabled={disabled||index===visibleItems.length-1} onClick={()=>void move(item.object_key,visibleItems[index+1].object_key)}><ArrowDown size={16}/></button></div>}
          </div>;})}
        </div>
        <div className={styles.more}><span>{Math.min(data.items.length,data.total)} / {data.total} fotografií</span>{data.items.length<data.total&&<button type="button" disabled={disabled} onClick={()=>{setLoading(true);setOffset(offset+48);}}>Načítať ďalších 48</button>}</div>
      </div>
    </div>
      {detail&&<AdminDrawer open title="Detail fotografie" description={detail.title||"Informácie a úprava fotografie"} onClose={()=>{if(!busy&&!usageLoading)setDetail(null);}}><div className={styles.detail}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className={styles.detailImage} src={detail.image_url+"?w=640"} alt={detail.alt_text||detail.filename}/>
        <div className={styles.toolbar}><button type="button" onClick={()=>setZoom(detail)}><Maximize2 size={16}/> Zväčšiť</button>{!detail.archived_at&&<button type="button" disabled={busy} onClick={()=>void favorite([detail.object_key],!detail.favorite)}><Heart size={16} fill={detail.favorite?"currentColor":"none"}/>{detail.favorite?"Odobrať z obľúbených":"Obľúbené"}</button>}</div>
        <p>{detail.filename} · {(detail.byte_size/1024).toFixed(0)} kB · {detail.mime_type} · {detail.width&&detail.height?detail.width+" × "+detail.height+" px":"Rozmery nezistené"}</p>
        {!detail.archived_at&&<div className={styles.transferActions}><button type="button" disabled={busy} onClick={()=>assignContent([detail.object_key])}>Priradiť k obsahu</button><button type="button" disabled={busy} onClick={()=>openFacebook([detail.object_key])}>Facebook príspevok</button><button type="button" disabled={busy} onClick={()=>openFacebook([detail.object_key],true)}>Editor grafiky</button></div>}
        <button type="button" disabled={busy} onClick={()=>void measure(detail)}>Zistiť rozmery</button>
        <AdminMediaTransform key={detail.object_key} source={detail.image_url} name={detail.filename} disabled={busy||!!detail.archived_at} onSave={file=>saveVariant(detail,file)}/>
        <button type="button" disabled={busy||usageLoading} onClick={()=>void checkUsage(detail)}>{usageLoading?"Kontrolujem…":"Kde sa fotografia používa?"}</button>
        {usage&&<div className={styles.usage}><strong>Priame odkazy v obsahu</strong>{usage.items.length?<ul>{usage.items.map(item=><li key={item.table+":"+item.id}>{item.title} <small>({item.table} · {item.id})</small></li>)}</ul>:<p>Nenašli sa priame odkazy.</p>}{usage.truncated&&<p>Zobrazená je len časť výsledkov.</p>}<small>Kontrola nezahŕňa externé weby ani kompatibilné kópie. Nie je podkladom na fyzické vymazanie.</small></div>}
        <button type="button" disabled={busy} onClick={()=>void perform(async()=>{setRemoval(await checkRemoval(detail.object_key));})}>Overiť bezpečnosť vymazania</button>
        {removal?.key===detail.object_key&&<div className={styles.usage}><strong>{removal.locked?"Nedokončené trvalé mazanie – vyžaduje kontrolu správcu":removal.unused?"Bez nájdených databázových odkazov":"Chránená fotografia"}</strong><p>{removal.references.join(", ")}{removal.aliases.length?" · kompatibilné kópie: "+removal.aliases.length:""}</p><small>{removal.locked?"Obnovenie je zablokované.":removal.eligibleAt?"Mazanie najskôr: "+new Date(removal.eligibleAt).toLocaleString("sk-SK"):"Najskôr presuň do koša."}</small><small>Externé odkazy a neuložené editory nie sú overiteľné.</small></div>}
        {!!detail.archived_at&&<button type="button" disabled={busy||!storage?.purgeEnabled||detail.archived_at?.startsWith("purge:")||removal?.canDelete===false} onClick={()=>void purge([detail.object_key])}>Natrvalo vymazať z R2</button>}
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
          <button type="button" disabled={busy||detail.archived_at?.startsWith("purge:")} onClick={()=>void perform(async()=>{await command({action:detail.archived_at?"restore":"archive",key:detail.object_key});setNotice(detail.archived_at?"Fotografia obnovená.":"Fotografia skrytá z knižnice. Verejné odkazy sa nemenia.");setDetail(null);setSelected([]);})}>{detail.archived_at?"Obnoviť z koša":"Presunúť do koša"}</button>
        </div>
      </div></AdminDrawer>}
    {zoom&&<AdminModalDialog open title={zoom.title||"Náhľad fotografie"} className={styles.zoomDialog} onClose={()=>setZoom(null)}><div className={styles.zoomBody}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={zoom.image_url+"?w=1920"} alt={zoom.alt_text||zoom.title||zoom.filename}/></div></AdminModalDialog>}
    {assignImages&&<AdminMediaAssignDialog images={assignImages} onClose={()=>setAssignImages(null)}/>}
    {comparison&&<AdminModalDialog open title="Vizuálne podobné fotografie" description="Orientačné porovnanie najviac 48 náhľadov. Výsledok nie je dôkaz totožnosti ani povolenie na mazanie." className={styles.zoomDialog} onClose={()=>setComparison(null)}>
      <p className={styles.hint}>{comparison.total} možných dvojíc · {comparison.skipped} neoverených náhľadov{comparison.truncated?" · zobrazených prvých 40":""}</p>
      {!comparison.pairs.length&&<p>V tomto výbere sa nenašli podobné dvojice.</p>}
      <div className={styles.similarityList}>{comparison.pairs.map(pair=>{
        const left=comparison.rows.find(row=>row.object_key===pair.left)!;const right=comparison.rows.find(row=>row.object_key===pair.right)!;
        return <article key={pair.left+"|"+pair.right} className={styles.similarityPair}><div className={styles.similarityImages}>{[left,right].map(item=><div key={item.object_key}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={item.image_url+"?w=320"} alt={item.alt_text||item.title||item.filename}/><small>{item.title||item.alt_text||"Fotografia"} · {formatBytes(item.byte_size)}</small></div>)}</div><div className={styles.toolbar}><small>Rozdiel odtlačku: {pair.distance}/64</small><button type="button" onClick={()=>{setSelected([pair.left,pair.right]);setComparison(null);}}>Označiť obe fotografie</button></div></article>;
      })}</div>
    </AdminModalDialog>}
    {bulkOpen&&<AdminModalDialog open title="Hromadná úprava údajov" description={selected.length+" fotografií. Ostatné polia zostanú nezmenené."} onClose={()=>{if(!busy)setBulkOpen(false);}} footer={<button type="button" disabled={disabled||!selected.length} onClick={()=>void perform(async()=>{await command({action:"bulk-edit",keys:selected,field:bulkField,value:bulkValue});setBulkOpen(false);setNotice("Údaje uložené.");})}>Uložiť zmenu</button>}><div className={styles.create}><label>Pole<select value={bulkField} onChange={e=>{setBulkField(e.target.value);setBulkValue("");}}><option value="title">Názov</option><option value="alt_text">ALT text</option><option value="credit">Autor / zdroj</option><option value="credit_url">URL zdroja</option></select></label><label>Nová hodnota<textarea value={bulkValue} onChange={e=>setBulkValue(e.target.value)} maxLength={bulkField==="credit_url"?2048:bulkField==="title"?200:500}/></label><small>Prázdna hodnota vymaže zvolené pole.</small></div></AdminModalDialog>}
  </section>;
}
