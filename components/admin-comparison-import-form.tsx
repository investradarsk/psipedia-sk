"use client";
import { useState } from "react";
type Source={id:string;name:string;format:string};
export function ComparisonImportForm({sources}:{sources:Source[]}){
  const [selected,setSelected]=useState(sources[0]?.id??"");
  const [fetchedAt,setFetchedAt]=useState("");
  const [file,setFile]=useState<File|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [error,setError]=useState("");
  return <form onSubmit={async e=>{
    e.preventDefault();if(busy||!file||!selected||!fetchedAt)return;
    const date=new Date(fetchedAt);
    if(!Number.isFinite(date.getTime())||date.getTime()>Date.now()){setError("Zadajte skutočný čas prevzatia XML.");return;}
    if(file.size>8*1024*1024){setError("XML môže mať najviac 8 MB.");return;}
    setBusy(true);setError("");setMessage("");
    try{
      const response=await fetch("/api/admin/product-comparison",{method:"POST",headers:{"content-type":"application/xml","x-comparison-source":selected,"x-comparison-feed-fetched-at":date.toISOString()},body:file});
      const data=await response.json();
      if(!response.ok)throw new Error(data.error||"Import sa nepodaril.");
      setMessage(`Import ${data.source}: spracovaných ${data.products}, prijatých ${data.accepted}, vylúčených ${data.rejected}. Obnovte stránku pre nový neverejný prehľad presných zhôd. Verejne môžu byť iba ponuky aspoň dvoch obchodov.`);
    }catch(cause){setError(cause instanceof Error?cause.message:"Import sa nepodaril.");}finally{setBusy(false);}
  }} style={{display:"grid",gap:"1rem",maxWidth:620,margin:"1.5rem 0"}}>
    <h2>Import aktuálneho exportu</h2>
    <p>Vyberte UTF-8 XML stiahnuté z povoleného Dognet zdroja a uveďte skutočný čas prevzatia. Nový platný export nahradí predchádzajúci export príslušného obchodu; ostatné obchody zostanú nedotknuté.</p>
    <label>Zdroj<select value={selected} onChange={e=>setSelected(e.target.value)} required disabled={busy}>{sources.map(source=><option key={source.id} value={source.id}>{source.name} ({source.format})</option>)}</select></label>
    <label>Čas prevzatia XML (miestny čas zariadenia)<input type="datetime-local" value={fetchedAt} onChange={e=>setFetchedAt(e.target.value)} required disabled={busy}/></label>
    <label>XML súbor (max. 8 MB)<input type="file" accept=".xml,text/xml,application/xml" onChange={e=>setFile(e.target.files?.[0]??null)} required disabled={busy}/></label>
    <button type="submit" className="admin-primary-action" disabled={busy||!selected||!fetchedAt||!file}>{busy?"Importujem…":"Importovať overený XML feed"}</button>
    {message&&<p role="status">{message}</p>}{error&&<p role="alert">{error}</p>}
  </form>;
}
