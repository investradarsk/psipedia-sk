"use client";
import { useEffect, useRef, useState } from "react";
import type { AuthorizationArticle, AuthorizationStatus } from "@/lib/article-authorization";
import { ArticleBlocks } from "@/components/article-blocks";
import { EditorialRichText } from "@/components/editorial-rich-text";
import { ImageDisplay } from "@/components/image-display";
import styles from "./admin-article-fullscreen-preview.module.css";

type Review = { article: AuthorizationArticle; status: AuthorizationStatus };
async function request<T>(token:string,action:string,feedback=""): Promise<T> {
  const response = await fetch("/api/article-authorization",{method:"POST",cache:"no-store",
    headers:{"content-type":"application/json"},body:JSON.stringify({token,action,feedback})});
  const data = await response.json() as T & {error?: string};
  if (!response.ok) throw new Error(data.error || "Autorizácia sa nepodarila.");
  return data;
}
export function ArticleAuthorizationView() {
  const tokenRef = useRef("");
  const [review,setReview]=useState<Review|null>(null);
  const [error,setError]=useState("");
  const [feedback,setFeedback]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    const key=window.location.hash.slice(1);
    let active=true;
    queueMicrotask(()=>{
      if(!active)return;
      if(!/^[a-f0-9]{64}$/.test(key)){setError("Odkaz nie je platný.");return;}
      void request<Review>(key,"read").then(data=>{if(active){tokenRef.current=key;setReview(data);}}).catch(e=>{if(active)setError(e instanceof Error?e.message:"Autorizácia sa nepodarila.");});
    });
    return ()=>{active=false;};
  },[]);
  async function submit(decision:"approved"|"changes_requested"){
    if(!review || busy || (decision==="changes_requested"&&!feedback.trim()))return;
    setBusy(true);setError("");
    try{
      await request<{ok:true}>(tokenRef.current,decision,feedback);
      setReview({...review,status:decision});
    }catch(e){setError(e instanceof Error?e.message:"Autorizácia sa nepodarila.");}
    finally{setBusy(false);}
  }
  const article=review?.article;
  return <main className={styles.page} style={{maxWidth:900,margin:"2rem auto"}}>
    <section style={{padding:"1rem 1.5rem",background:"#e9f1e9",color:"#203d30"}}>
      <strong>Neverejný náhľad na autorizáciu</strong>
      <p>Článok ešte nie je zverejnený. Po prečítaní ho môžete schváliť alebo poslať pripomienky.</p>
    </section>
    {error&&<p role="alert" style={{padding:16}}>{error}</p>}
    {!article&&!error&&<p role="status" style={{padding:16}}>Načítava sa rozhovor…</p>}
    {article&&review&&<>
      <article className={styles.article}>
        <div className={styles.eyebrow}>{article.category} · {article.author}</div>
        <h1>{article.title}</h1>
        <p className={styles.excerpt}>{article.excerpt}</p>
        {article.image&&<figure className={styles.image}>
          <ImageDisplay context="detail" src={article.image} alt={article.imageAlt||article.title}
            config={article.detailImageDisplay} referrerPolicy="no-referrer"/>
          {(article.imageCaption||article.imageCredit)&&<figcaption>{[article.imageCaption,article.imageCredit].filter(Boolean).join(" · ")}</figcaption>}
        </figure>}
        <div className={styles.prose}>
          <EditorialRichText document={article.introRichText}/>
          {article.takeaway.trim()&&<aside className={styles.takeaway}><strong>To najdôležitejšie</strong><EditorialRichText document={article.takeawayRichText}/></aside>}
          <ArticleBlocks blocks={article.blocks} preview/>
        </div>
      </article>
      <section style={{padding:"1.5rem",borderTop:"1px solid #d5e0d7"}}>
        <h2>Odsúhlasenie článku</h2>
        {review.status==="pending"?<>
          <label htmlFor="authorization-feedback">Pripomienky (voliteľné pri schválení)</label>
          <textarea id="authorization-feedback" value={feedback} onChange={e=>setFeedback(e.target.value)}
            maxLength={5000} rows={5} style={{display:"block",width:"100%",margin:"8px 0 16px"}}/>
          <div style={{display:"flex",gap:12,flexWrap:"wrap"}}>
            <button type="button" className="button button--dark" disabled={busy} onClick={()=>void submit("approved")}>Schvaľujem článok</button>
            <button type="button" className="button button--light" disabled={busy||!feedback.trim()} onClick={()=>void submit("changes_requested")}>Odoslať pripomienky</button>
          </div>
          <p>Schválením sa článok automaticky nezverejní. Odpoveď dostane redakcia v Admine.</p>
        </>:<p role="status">{review.status==="approved"?"Ďakujeme. Článok ste schválili.":"Ďakujeme. Vaše pripomienky sme zaznamenali."}</p>}
      </section>
    </>}
  </main>;
}
