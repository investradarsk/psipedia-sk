"use client";

import { useEffect,useMemo,useState } from "react";
import Link from "next/link";
import { geminiConceptDate, geminiConceptMatchesSearch } from "@/lib/gemini-concept-manager";
import { canonicalGeminiStatusLabel } from "@/lib/gemini-canonical-status";
import type { GeminiConceptRow } from "@/lib/gemini-canonical-concepts";
import styles from "./admin-gemini-notion-drafts.module.css";

export function AdminGeminiCanonicalDrafts({stableKey,deepLinkDraftId,initiallyExpanded=false}:{
  stableKey:string;deepLinkDraftId?:string;initiallyExpanded?:boolean;
}) {
  const [rows,setRows]=useState<GeminiConceptRow[]>([]);
  const [expanded,setExpanded]=useState(Boolean(deepLinkDraftId)||initiallyExpanded);
  const [search,setSearch]=useState("");
  const [filter,setFilter]=useState("DRAFT");
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    if(!expanded&&!deepLinkDraftId)return;
    const controller=new AbortController();
    async function load(){
      setLoading(true);setError("");
      try{
        const response=await fetch("/api/admin/gemini-automation/canonical-concepts?stable_key="+encodeURIComponent(stableKey),
          {credentials:"same-origin",cache:"no-store",signal:controller.signal});
        const data=await response.json() as {drafts?:GeminiConceptRow[];error?:string};
        if(!response.ok||!Array.isArray(data.drafts))throw Error(data.error||"Koncepty sa nepodarilo načítať.");
        if(controller.signal.aborted)return;
        setRows(data.drafts);
        if(deepLinkDraftId){
          const row=data.drafts.find(item=>String(item.id)===deepLinkDraftId);
          if(row){window.location.assign(row.editorUrl);return;}
          setError("Požadovaný D1 koncept sa v kategórii nenašiel. Staršie odkazy nájdeš cez Všetky koncepty.");
        }
      }catch(cause){if(!controller.signal.aborted)setError(cause instanceof Error?cause.message:"Načítanie zlyhalo.");}
      finally{if(!controller.signal.aborted)setLoading(false);}
    }
    void load();return()=>controller.abort();
  },[stableKey,deepLinkDraftId,expanded,revision]);
  const statuses=[...new Set(["DRAFT",...rows.map(row=>row.status)])];
  const visible=useMemo(()=>rows.filter(row=>(filter==="ALL"||row.status===filter)&&geminiConceptMatchesSearch(row,search)),[rows,filter,search]);
  return <section className={styles.manager} aria-label="Koncepty vytvorené automatizáciou">
    <div className={styles.header}>
      <button type="button" className={styles.headerToggle} aria-expanded={expanded}
        onClick={()=>setExpanded(value=>!value)}><span aria-hidden="true">{expanded?"▾":"▸"}</span> Koncepty z automatizácie</button>
      {expanded&&<button type="button" className={styles.refresh} disabled={loading} onClick={()=>setRevision(n=>n+1)}>Obnoviť</button>}
    </div>
    {expanded&&<div className={styles.body}>
      <div className={styles.filterBar}>
        <label className={styles.search}>Hľadať koncept<input type="search" value={search} onChange={event=>setSearch(event.target.value)}/></label>
        <label className={styles.filter}>Stav<select value={filter} onChange={event=>setFilter(event.target.value)}>
          <option value="ALL">Všetky stavy</option>{statuses.map(value=><option key={value} value={value}>{canonicalGeminiStatusLabel(value)}</option>)}
        </select></label>
      </div>
      <p className={styles.stats}>Zobrazené {visible.length} z {rows.length} záznamov.</p>
      {loading&&<p className={styles.note} role="status">Načítavam koncepty…</p>}
      {error&&<p className={styles.error} role="alert">{error}</p>}
      {!loading&&!error&&!visible.length&&<p className={styles.note}>Žiadne koncepty nezodpovedajú filtrom.</p>}
      <ul className={styles.list}>{visible.map(row=><li className={styles.item} key={row.agenda+":"+row.id}>
        <div className={styles.summary}>
          <strong className={styles.name}>{row.name||"Nepomenovaný koncept"}</strong>
          <span className={styles.meta}>{row.city?row.city+" · ":""}Upravené {geminiConceptDate(row.updatedAt)}</span>
          <span className={styles.status+" "+(row.status==="DRAFT"?styles.status_new:"")}>{canonicalGeminiStatusLabel(row.status)}</span>
        </div><div className={styles.actions}><Link className={styles.primary} href={row.editorUrl}>Otvoriť editor →</Link></div>
      </li>)}</ul>
    </div>}
  </section>;
}
