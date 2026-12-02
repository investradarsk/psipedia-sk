"use client";

import {useEffect,useMemo,useRef,useState} from "react";
import {getCoreRowModel,useReactTable,type ColumnDef} from "@tanstack/react-table";
import {useVirtualizer} from "@tanstack/react-virtual";
import {useRouter} from "next/navigation";
import {AdminActionButton, AdminDestructiveConfirmDialog} from "@/components/admin-interaction-system";
import {AdminFormFeedback} from "@/components/admin-form-feedback";
import {AdminInlineRowActions,AdminInlineCellInput} from "@/components/admin-inline-edit-controls";
import {EditorActionBar,EditorWorkspace} from "@/components/admin-editor-workspace";
import type {CatalogEditorItem} from "@/lib/service-catalog-admin-editor-view";
import styles from "./admin-service-catalog.module.css";

type Category={id:string;label:string};
type Draft={name:string;categories:string[];kind:"service"|"attribute";group:string;meaning:string};
const empty=():Draft=>({name:"",categories:[],kind:"service",group:"",meaning:""});
type ErrorResponse={error?:string;option?:{id:string;version:number}};
export function AdminServiceCatalogWorkspace({items,categories,writeEnabled,builtinOverridesEnabled=true,loadError}:{
  items:readonly CatalogEditorItem[];categories:readonly Category[];writeEnabled:boolean;
  builtinOverridesEnabled?:boolean;mirrorEnabled?:boolean;pageCreationEnabled?:boolean;loadError:string|null;
}){
  const router=useRouter();
  const [query,setQuery]=useState("");
  const [kind,setKind]=useState("all");
  const [category,setCategory]=useState("all");
  const [showRetired,setShowRetired]=useState(false);
  const [filtersOpen,setFiltersOpen]=useState(false);
  const [selectedId,setSelectedId]=useState<string|null>(null);
  const [creating,setCreating]=useState(false);
  const [editing,setEditing]=useState<CatalogEditorItem|null>(null);
  const [draft,setDraft]=useState<Draft>(empty);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [messageIsError,setMessageIsError]=useState(false);
  const [archiveCandidate,setArchiveCandidate]=useState<CatalogEditorItem|null>(null);
  const [inlineDraft,setInlineDraft]=useState<{id:string;version:number|null;label:string;meaning:string}|null>(null);
  const [inlineBusy,setInlineBusy]=useState(false);
  const visible=useMemo(()=>items.filter(item=>{
    const q=query.trim().toLocaleLowerCase("sk");
    return (!q||[item.label,item.group,item.meaning].some(s=>s.toLocaleLowerCase("sk").includes(q)))
      &&(kind==="all"||item.kind===kind)
      &&(category==="all"||item.categories.includes(category))
      &&(showRetired?item.status==="RETIRED":item.status!=="RETIRED");
  }),[items,query,kind,category,showRetired]);
  const selected=visible.find(item=>item.id===selectedId)??visible[0]??null;
  const catalogColumns=useMemo<ColumnDef<CatalogEditorItem>[]>(()=>[
    {id:"name",accessorFn:item=>item.label},
  ],[]);
  const catalogTable=useReactTable({data:visible,columns:catalogColumns,getCoreRowModel:getCoreRowModel(),getRowId:item=>item.id});
  const rows=catalogTable.getRowModel().rows;
  const listRef=useRef<HTMLDivElement>(null);
  const virtualizer=useVirtualizer({
    count:rows.length,
    getScrollElement:()=>listRef.current,
    estimateSize:()=>62,
    overscan:6,
    getItemKey:index=>rows[index]?.id??index,
  });
  useEffect(()=>{virtualizer.scrollToOffset(0);},[query,kind,category,virtualizer]);
  const activeFilterCount=Number(kind!=="all")+Number(category!=="all");
  const dirty=editing?
    draft.name!==editing.label||draft.group!==editing.group||draft.meaning!==editing.meaning||
      JSON.stringify([...draft.categories].sort())!==JSON.stringify([...editing.categories].sort()):
    draft.name.length>0||draft.categories.length>0||draft.group.length>0||draft.meaning.length>0||draft.kind!=="service";
  const draftValid=writeEnabled&&!loadError&&draft.name.trim().length>=3&&draft.categories.length>0;
  const mayEdit=(item:CatalogEditorItem)=>writeEnabled&&!loadError&&
    (item.source==="built_in"?builtinOverridesEnabled:item.status==="ACTIVE");
  // Existing legacy DRAFT rows can be retired, not accidentally promoted by
  // the ordinary editor. New options use ACTIVE from the first canonical save.
  const mayRetire=(item:CatalogEditorItem)=>writeEnabled&&!loadError&&
    item.source==="admin"&&item.status!=="RETIRED";
  const mayInlineEdit=(item:CatalogEditorItem)=>mayEdit(item)&&item.version!==null;
  const activeInline=inlineDraft&&visible.some(item=>
    item.id===inlineDraft.id&&item.version===inlineDraft.version)?inlineDraft:null;

  function beginInline(item:CatalogEditorItem) {
    if(!mayInlineEdit(item)||busy||inlineBusy)return;
    setInlineDraft({id:item.id,version:item.version,label:item.label,meaning:item.meaning});
    setMessage("");setMessageIsError(false);
  }
  async function saveInline(){
    const draft=activeInline;
    const item=visible.find(row=>row.id===draft?.id);
    if(!draft||!item||inlineBusy||busy||!draft.label.trim())return;
    setInlineBusy(true);setMessage("");setMessageIsError(false);
    try{
      const response=await fetch("/api/admin/service-catalog/options/"+encodeURIComponent(item.id),{
        method:"PATCH",credentials:"same-origin",cache:"no-store",
        headers:{"content-type":"application/json"},
        body:JSON.stringify({
          action:"edit",expectedVersion:draft.version,name:draft.label,
          meaning:draft.meaning,categories:[...item.categories],group:item.group,
        }),
      });
      const result=await response.json() as ErrorResponse;
      if(!response.ok||!result.option?.id)throw new Error(result.error||"Úpravu katalógu sa nepodarilo uložiť.");
      setInlineDraft(null);
      setMessage("Zmena uložená v kanonickom katalógu. Synchronizáciu do Notion spravuje katalóg V3.");
      router.refresh();
    }catch(error){
      setMessageIsError(true);setMessage(error instanceof Error?error.message:"Uloženie zlyhalo.");
    }finally{setInlineBusy(false);}
  }
  const close=()=>{setEditing(null);setCreating(false);setDraft(empty());};
  async function persist(){
    if(busy||!draftValid||!dirty&&editing)return;
    setBusy(true);setMessage("");setMessageIsError(false);
    try{
      const isEdit=Boolean(editing);
      const fields={
        name:draft.name,categories:draft.categories,
        group:draft.group||undefined,meaning:draft.meaning||undefined,
      };
      // Kind is immutable for every saved entry. Include it only on POST.
      const body=isEdit
        ? {...fields,action:"edit",expectedVersion:editing!.version}
        : {...fields,kind:draft.kind};
      const res=await fetch(isEdit?
        "/api/admin/service-catalog/options/"+encodeURIComponent(editing!.id):
        "/api/admin/service-catalog/options",{
          method:isEdit?"PATCH":"POST",headers:{"content-type":"application/json"},
          body:JSON.stringify(body),cache:"no-store",
        });
      const data=await res.json() as ErrorResponse;
      if(!res.ok||!data.option?.id)throw new Error(data.error??"Uloženie služby nebolo potvrdené.");
      setSelectedId(data.option.id);
      close();
      setMessage("Úprava katalógu bola uložená. Existujúce identifikátory a väzby na profily zostali zachované.");
      router.refresh();
    }catch(e){
      setMessageIsError(true);
      setMessage(e instanceof Error?e.message:"Uloženie sa nepodarilo.");
    }finally{setBusy(false);}
  }
  function beginEdit(item:CatalogEditorItem){
    if(!mayEdit(item)||busy)return;
    setMessage("");setMessageIsError(false);
    setDraft({name:item.label,categories:[...item.categories],kind:item.kind,group:item.group,meaning:item.meaning});
    setEditing(item);
  }
  async function archive(item:CatalogEditorItem,reactivate=false){
    if(busy||!(reactivate?writeEnabled&&!loadError&&item.source==="admin"&&item.status==="RETIRED":mayRetire(item)))return;
    setBusy(true);setMessage("");setMessageIsError(false);
    try{
      const res=await fetch("/api/admin/service-catalog/options/"+encodeURIComponent(item.id),{
        method:"PATCH",headers:{"content-type":"application/json"},cache:"no-store",
        body:JSON.stringify(reactivate?{action:"reactivate",expectedVersion:item.version}:{action:"retire",expectedVersion:item.version}),
      });
      const data=await res.json() as ErrorResponse;
      if(!res.ok||!data.option?.id)throw new Error(data.error??"Archivácia sa nepodarila.");
      setSelectedId(null);setArchiveCandidate(null);setMessage(reactivate?"Služba bola znovu aktivovaná.":"Služba bola archivovaná.");router.refresh();
    }catch(e){setMessageIsError(true);setMessage(e instanceof Error?e.message:"Chyba archivácie.");}
    finally{setBusy(false);}
  }
  const openEditor=creating||Boolean(editing);
  return <section className={styles.stack} aria-label="Katalóg služieb a vlastností" data-admin-directory-catalog>
    {loadError&&<p role="alert" className={styles.error}>{loadError}</p>}
    {!builtinOverridesEnabled&&!loadError&&
      <p className={styles.notice}>Pôvodné služby sa budú dať upravovať po bezpečnom použití migrácie 0149. Nové služby zostávajú upraviteľné.</p>}
    <div className={styles.filterBar} role="search" aria-label="Filtrovať katalóg služieb" data-admin-list-filters>
      <label className={styles.searchField}>Vyhľadávanie
        <input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Hľadať službu"/>
      </label>
      <button type="button" className={styles.filterToggle} aria-expanded={filtersOpen} aria-controls="services-v3-simple-filters"
        onClick={()=>setFiltersOpen(old=>!old)}>Filtre {activeFilterCount?("("+activeFilterCount+")"):""} <span aria-hidden="true">{filtersOpen?"−":"+"}</span></button>
      <div id="services-v3-simple-filters" className={styles.advancedFilters} data-admin-list-advanced data-expanded={filtersOpen}>
        <label><input type="checkbox" checked={showRetired} onChange={e=>setShowRetired(e.target.checked)}/> Archivované</label>
        <label>Typ<select value={kind} onChange={e=>setKind(e.target.value)}>
          <option value="all">Služby a vlastnosti</option><option value="service">Služby</option><option value="attribute">Vlastnosti</option>
        </select></label>
        <label>Kategória<select value={category} onChange={e=>setCategory(e.target.value)}>
          <option value="all">Všetky kategórie</option>{categories.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}
        </select></label>
      </div>
      <AdminActionButton variant="primary" disabled={!writeEnabled||Boolean(loadError)}
        onClick={()=>{setDraft(empty());setEditing(null);setCreating(true);setMessage("");}}>+ Nová služba</AdminActionButton>
    </div>
    <p role="status" className={styles.count} data-admin-list-results>Nájdených možností: {visible.length}</p>
    <div className={styles.layout}>
      <div className={styles.list} ref={listRef} tabIndex={0} role="region" aria-label="Možnosti katalógu">
        {rows.length?(
          <div className={styles.virtualList} style={{height:virtualizer.getTotalSize()}}>
            {virtualizer.getVirtualItems().map(virtualRow=>{
              const row=rows[virtualRow.index];
              const item=row.original;
              return <div key={row.id} data-index={virtualRow.index}
                ref={virtualizer.measureElement} className={styles.virtualRow}
                style={{transform:`translateY(${virtualRow.start}px)`}}>
                {activeInline?.id===item.id
                  ? <div className={styles.inlineEditor}>
                      <AdminInlineCellInput label={"Názov služby "+item.label}
                        value={activeInline.label} maxLength={100} required disabled={inlineBusy}
                        onChange={label=>setInlineDraft(current=>current?{...current,label}:null)}/>
                      <textarea className={styles.inlineMeaning} aria-label={"Popis služby "+item.label}
                        value={activeInline.meaning} maxLength={500} rows={2} disabled={inlineBusy}
                        onChange={event=>setInlineDraft(current=>current?{...current,meaning:event.target.value}:null)}/>
                    </div>
                  : <button type="button" className={styles.listItem}
                      aria-pressed={selected?.id===item.id} onClick={()=>setSelectedId(item.id)}>
                      <strong>{item.label}</strong>
                      <small>{item.kind==="service"?"Služba":"Vlastnosť"} · {item.group}</small>
                    </button>}
                {mayInlineEdit(item)&&<span className={styles.inlineActions}><AdminInlineRowActions
                  editing={activeInline?.id===item.id} busy={inlineBusy}
                  disabled={busy||Boolean(activeInline&&activeInline.id!==item.id)||
                    (activeInline?.id===item.id&&(!activeInline.label.trim()||activeInline.meaning.trim().length<10))}
                  onEdit={()=>beginInline(item)}
                  onSave={()=>void saveInline()}
                  onCancel={()=>{if(!inlineBusy)setInlineDraft(null);}}
                /></span>}
              </div>;
            })}
          </div>
        ):<p className={styles.count}>Žiadna služba nevyhovuje filtrom.</p>}
      </div>
      <div className={styles.detail} aria-label="Detail vybranej možnosti">
        {selected?<><h2>{selected.label}</h2>
          <dl className={styles.detailGrid}>
            <dt>Kategórie</dt><dd>{selected.categories.map(id=>categories.find(c=>c.id===id)?.label??id).join(", ")}</dd>
            <dt>Skupina</dt><dd>{selected.group}</dd>
            <dt>Popis</dt><dd>{selected.meaning}</dd>
          </dl>
          <div className={styles.actions}>
            <AdminActionButton disabled={!mayEdit(selected)||busy} onClick={()=>beginEdit(selected)}>Upraviť</AdminActionButton>
            {selected.source==="admin"&&selected.status==="RETIRED"&&<AdminActionButton disabled={!writeEnabled||Boolean(loadError)||busy} onClick={()=>void archive(selected,true)}>Znovu aktivovať</AdminActionButton>}
            {selected.source==="admin"&&
              <AdminActionButton variant="destructive" disabled={!mayRetire(selected)||busy}
                onClick={()=>setArchiveCandidate(selected)}>Archivovať</AdminActionButton>}
            {selected.source==="admin"&&selected.status==="DRAFT"&&
              <p className={styles.muted}>Historický koncept: bežný editor ho neaktivuje. Je možné ho archivovať; pre novú službu použi Nová služba.</p>}
            {selected.source==="built_in"&&<p className={styles.muted}>Pôvodná služba. ID a typ zostanú zachované.</p>}
          </div>
        </>:<p>Vyber službu zo zoznamu.</p>}
      </div>
    </div>
    <AdminFormFeedback error={messageIsError?message:undefined} message={!messageIsError?message:undefined}
      errorClassName={styles.error} successClassName={styles.notice}/>
    <details className={styles.statusDetails}>
      <summary>Technické informácie o synchronizácii</summary>
      <p>Služby sa ukladajú v Psipedii. Prenos do Notionu sa vykonáva automaticky na pozadí.</p>
    </details>
    {openEditor&&<EditorWorkspace mode="modal" open
      title={editing?"Upraviť službu":"Nová služba"}
      description="Zadaj názov a vyber jednu alebo viac kategórií."
      sections={[{id:"service-option-main",label:"Základné údaje"}]}
      dirty={dirty} onClose={close}
      actions={(requestClose)=><EditorActionBar
        secondary={<AdminActionButton disabled={busy} onClick={requestClose}>Zrušiť</AdminActionButton>}
        primary={<AdminActionButton variant="primary" disabled={busy||!draftValid||Boolean(editing&&!dirty)}
          onClick={persist}>{busy?"Ukladám…":"Uložiť"}</AdminActionButton>}/>}>
      <section id="service-option-main" data-admin-editor-section tabIndex={-1} className={styles.formGrid}>
        <label>Názov služby<input value={draft.name} maxLength={100}
          onChange={e=>setDraft(old=>({...old,name:e.target.value}))}/></label>
        <fieldset><legend>Kategórie</legend>
          {categories.map(c=><label key={c.id} style={{display:"flex",alignItems:"center",gap:8,padding:"6px 0"}}>
            <input type="checkbox" checked={draft.categories.includes(c.id)}
              onChange={e=>setDraft(old=>({...old,categories:e.target.checked?
                [...old.categories,c.id]:old.categories.filter(x=>x!==c.id)}))}/>{c.label}
          </label>)}
        </fieldset>
        <details><summary>Voliteľné podrobnosti</summary>
          <label>Typ<select value={draft.kind} disabled={Boolean(editing)}
            onChange={e=>setDraft(old=>({...old,kind:e.target.value as Draft["kind"]}))}>
            <option value="service">Služba</option><option value="attribute">Vlastnosť</option>
          </select></label>
          <label>Skupina<input maxLength={80} value={draft.group}
            onChange={e=>setDraft(old=>({...old,group:e.target.value}))}/></label>
          <label>Popis<textarea maxLength={500} value={draft.meaning}
            onChange={e=>setDraft(old=>({...old,meaning:e.target.value}))}/></label>
        </details>
      </section>
    </EditorWorkspace>}
    <AdminDestructiveConfirmDialog
      open={archiveCandidate!==null}
      title="Archivovať službu"
      description="Existujúce profily sa nezmažú."
      affectedCount={archiveCandidate ? 1 : 0}
      affectedLabel="službu"
      confirmLabel="Archivovať"
      pending={busy}
      onCancel={()=>{if(!busy)setArchiveCandidate(null);}}
      onConfirm={()=>{if(archiveCandidate)void archive(archiveCandidate);}}
    />
  </section>;
}
