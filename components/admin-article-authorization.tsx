"use client";
import { useCallback,useEffect,useState } from "react";
import type { AuthorizationReceipt } from "@/lib/article-authorization";

const labels={pending:"Čaká na schválenie",approved:"Schválené",changes_requested:"Pripomienky",revoked:"Odvolané",expired:"Platnosť vypršala",stale:"Článok sa zmenil"};
export function AdminArticleAuthorization({articleId}:{articleId:number}){
  const [reviews,setReviews]=useState<AuthorizationReceipt[]>([]);
  const [link,setLink]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [copied,setCopied]=useState(false);
  const endpoint="/api/admin/articles/"+articleId+"/authorization";
  const refresh = useCallback(async (signal?: AbortSignal)=>{
    try{
      const response=await fetch(endpoint,{cache:"no-store",signal});
      const data=await response.json() as {error?: string; reviews?: AuthorizationReceipt[]};
      if(!response.ok)throw new Error(data.error||"Autorizácie nie sú dostupné.");
      if (!Array.isArray(data.reviews)) throw new Error("Neplatná odpoveď servera.");
      if (!signal?.aborted) {setReviews(data.reviews);setError("");}
    }catch(e){if(!signal?.aborted)setError(e instanceof Error?e.message:"Autorizácie nie sú dostupné.");}
  },[endpoint]);
  useEffect(()=>{const controller=new AbortController();queueMicrotask(()=>{if(!controller.signal.aborted)void refresh(controller.signal);});return ()=>controller.abort();},[refresh]);
  async function mutate(action:"create"|"revoke",reviewId?:number){
    setBusy(true);setError("");setCopied(false);
    try{
      const response=await fetch(endpoint,{method:"POST",headers:{"content-type":"application/json"},
        body:JSON.stringify({action,reviewId}),cache:"no-store"});
      const data=await response.json() as {error?: string; url?: string};
      if(!response.ok)throw new Error(data.error||"Operácia sa nepodarila.");
      if(action==="create" && !data.url)throw new Error("Server nevrátil autorizačný odkaz.");
      setLink(action==="create"?(data.url??""):"");
      await refresh();
    }catch(e){setError(e instanceof Error?e.message:"Operácia sa nepodarila.");}
    finally{setBusy(false);}
  }
  return <section id="autorizacia-clanku" className="admin-panel" style={{padding:16}}>
    <h3>Autorizácia článku</h3>
    <p>Súkromný odkaz sprístupní len poslednú uloženú verziu na 14 dní. Ak máš neuložené zmeny, pred vytvorením odkazu ich ulož. Vytvorenie nového odkazu zruší predchádzajúci čakajúci odkaz. Schválenie článok nezverejní.</p>
    <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
      <button type="button" className="admin-secondary-action" disabled={busy} onClick={()=>void mutate("create")}>Vytvoriť odkaz na autorizáciu</button>
      <button type="button" className="admin-secondary-action" disabled={busy} onClick={()=>void refresh()}>Obnoviť stav</button>
    </div>
    {error&&<p role="alert">{error}</p>}
    {link&&<div style={{marginTop:12}}>
      <label htmlFor="article-authorization-link">Odkaz pre respondentku alebo respondenta</label>
      <input id="article-authorization-link" readOnly value={link} style={{width:"100%"}} onFocus={e=>e.target.select()}/>
      <button type="button" className="admin-secondary-action" onClick={()=>void navigator.clipboard.writeText(link).then(()=>setCopied(true)).catch(()=>setError("Odkaz skopíruj ručne."))}>{copied?"Skopírované":"Skopírovať odkaz"}</button>
      <a href={link} target="_blank" rel="noopener noreferrer">Otvoriť náhľad</a>
      <p>Odkaz si skopíruj pred zatvorením stránky. Z bezpečnostných dôvodov sa jeho plná hodnota neukladá.</p>
    </div>}
    {reviews.length>0&&<div style={{marginTop:12}}>
      {reviews.map(review=><div key={review.id} style={{borderTop:"1px solid #d5e0d7",padding:"12px 0"}}>
        <strong>{labels[review.status]}</strong>
        <p>Vytvorené: {new Date(review.createdAt).toLocaleString("sk-SK")} · Platnosť do: {new Date(review.expiresAt).toLocaleString("sk-SK")}</p>
        {review.respondedAt&&<p>Odpoveď: {new Date(review.respondedAt).toLocaleString("sk-SK")}</p>}
        {review.feedback&&<p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{review.feedback}</p>}
        {review.status==="pending"&&<button type="button" className="admin-secondary-action" disabled={busy} onClick={()=>void mutate("revoke",review.id)}>Zrušiť odkaz</button>}
      </div>)}
    </div>}
  </section>;
}
