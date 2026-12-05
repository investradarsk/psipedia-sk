"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { geminiAutomationCatalog, geminiAutomationSections } from "@/lib/gemini-automation-catalog";
import { geminiConceptDate } from "@/lib/gemini-concept-manager";
import { filterGeminiConcepts } from "@/lib/gemini-concept-fuzzy-search";
import type { GeminiConceptRow } from "@/lib/gemini-canonical-concepts";
import { canonicalGeminiStatusLabel } from "@/lib/gemini-canonical-status";
import styles from "./admin-gemini-all-concepts.module.css";

const PAGE_SIZE = 25;
export function AdminGeminiAllConcepts() {
  const [rows,setRows] = useState<GeminiConceptRow[]>([]);
  const [loading,setLoading] = useState(true);
  const [hasLoaded,setHasLoaded] = useState(false);
  const [error,setError] = useState("");
  const [revision,setRevision] = useState(0);
  const [search,setSearch] = useState("");
  const [category,setCategory] = useState("ALL");
  const [status,setStatus] = useState("DRAFT");
  const [sortBy,setSortBy] = useState("date");
  const [page,setPage] = useState(1);
  useEffect(()=>{
    const controller = new AbortController();
    async function load() {
      setLoading(true);setError("");
      try {
        const response = await fetch("/api/admin/gemini-automation/canonical-concepts",
          {credentials:"same-origin",cache:"no-store",signal:controller.signal});
        const data = await response.json() as {drafts?:GeminiConceptRow[];error?:string};
        if(!response.ok || !Array.isArray(data.drafts)) throw Error(data.error || "Načítanie zlyhalo.");
        if(!controller.signal.aborted) { setRows(data.drafts); setHasLoaded(true); }
      } catch(cause) {
        if(!controller.signal.aborted) setError(cause instanceof Error?cause.message:"Načítanie zlyhalo.");
      } finally { if(!controller.signal.aborted) setLoading(false); }
    }
    void load();
    return ()=>controller.abort();
  },[revision]);
  const all = useMemo(()=>rows.flatMap(draft=>{
    const item = geminiAutomationCatalog.find(entry=>entry.stableKey===draft.stableKey);
    return item?[{item,draft}]:[];
  }),[rows]);
  const statuses = [...new Set(["DRAFT",...rows.map(row=>row.status)])];
  const visible = useMemo(()=>filterGeminiConcepts(all.filter(({item,draft})=>
    (category==="ALL"||category===item.stableKey)&&(status==="ALL"||draft.status===status)),search)
    .sort((a,b)=>sortBy==="name"?a.draft.name.localeCompare(b.draft.name,"sk"):
      sortBy==="category"?a.item.label.localeCompare(b.item.label,"sk"):
      (Date.parse(b.draft.updatedAt)||0)-(Date.parse(a.draft.updatedAt)||0)),
    [all,category,status,search,sortBy]);
  const maxPage=Math.max(1,Math.ceil(visible.length/PAGE_SIZE));
  const currentPage=Math.min(page,maxPage);
  const displayed=visible.slice((currentPage-1)*PAGE_SIZE,currentPage*PAGE_SIZE);
  return <div className={styles.workspace} data-admin-content-module="gemini-concepts">
    <section className={styles.intro} aria-label="Súhrn konceptov">
      <div><span className={styles.eyebrow}>CENTRÁLNY PREHĽAD · 22 KATEGÓRIÍ</span>
        <h2>Všetky koncepty Gemini</h2><p>Priamo z existujúcich obsahových tabuliek Psipedie. Každý záznam otvoríš v jeho bežnom editore.</p></div>
      <div className={styles.counter} aria-live="polite">
        <strong>{loading||error?"—":rows.filter(row=>row.status==="DRAFT").length}</strong><span>Čakajúcich konceptov</span></div>
    </section>
    <div className={styles.toolbar} role="search" aria-label="Filtre Gemini konceptov" data-admin-list-filters>
      <label>Hľadať koncept<input type="search" autoComplete="off" placeholder="Názov, lokalita alebo kategória"
        value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/></label>
      <label>Kategória<select value={category} onChange={e=>{setCategory(e.target.value);setPage(1);}}>
        <option value="ALL">Všetkých 22 kategórií</option>
        {geminiAutomationSections.map(section=><optgroup key={section.key} label={section.label}>
          {geminiAutomationCatalog.filter(item=>item.section===section.key).map(item=><option key={item.stableKey} value={item.stableKey}>{item.label}</option>)}
        </optgroup>)}</select></label>
      <label>Stav<select value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}>
        <option value="ALL">Všetky stavy</option>{statuses.map(value=><option key={value} value={value}>{canonicalGeminiStatusLabel(value)}</option>)}
      </select></label>
      <button type="button" className={styles.reload} disabled={loading} onClick={()=>setRevision(n=>n+1)}>↻ Obnoviť</button>
    </div>
    {error&&<p role="alert" className={styles.warning}>{error} {hasLoaded?"Zobrazené údaje môžu byť neaktuálne.":"Údaje nie sú dostupné."}</p>}
    <p className={styles.progress} role="status">{loading?"Načítavam koncepty…":!hasLoaded?"Počet záznamov nie je dostupný.":`Zobrazené ${visible.length} z ${rows.length} záznamov.`}</p>
    <div className={styles.tableToolbar}><strong>Koncepty</strong>
      <label>Zoradiť podľa <select value={sortBy} onChange={e=>{setSortBy(e.target.value);setPage(1);}}>
        <option value="date">Posledná úprava</option><option value="name">Názov A–Z</option><option value="category">Kategória A–Z</option>
      </select></label><span>{hasLoaded?`${visible.length} výsledkov · Strana ${currentPage} z ${maxPage}`:"—"}</span></div>
    <div className={styles.tableScroll} role="region" aria-label="Tabuľka Gemini konceptov" tabIndex={0} data-admin-list-table>
      <table className={styles.table}><thead><tr><th>Názov</th><th>Kategória</th><th>Mesto</th><th>Stav</th><th>Upravené</th><th>Akcie</th></tr></thead>
        <tbody>{displayed.map(({item,draft})=><tr key={draft.agenda+":"+draft.id}>
          <td><strong className={styles.name}>{draft.name||"Nepomenovaný koncept"}</strong></td>
          <td>{item.label}</td><td>{draft.city||"—"}</td>
          <td><span className={styles.status+" "+(draft.status==="DRAFT"?styles.status_new:"")}>{canonicalGeminiStatusLabel(draft.status)}</span></td>
          <td><time dateTime={draft.updatedAt}>{geminiConceptDate(draft.updatedAt)}</time></td>
          <td><Link className={styles.open} href={draft.editorUrl}>Editor →</Link></td>
        </tr>)}</tbody></table>
      {!loading&&!error&&!displayed.length&&<p className={styles.empty}>Žiadne koncepty nezodpovedajú filtrom.</p>}
    </div>
    <div className={styles.pager} data-admin-list-pagination>
      <button type="button" disabled={currentPage<=1} onClick={()=>setPage(currentPage-1)}>Predchádzajúca</button>
      <span>{hasLoaded?`Strana ${currentPage} / ${maxPage}`:"—"}</span>
      <button type="button" disabled={currentPage>=maxPage} onClick={()=>setPage(currentPage+1)}>Ďalšia</button>
    </div>
    <p className={styles.footnote}>Úpravu, zverejnenie aj odstránenie vykonáš v existujúcom editore záznamu. Nič sa automaticky nepublikuje.</p>
  </div>;
}
