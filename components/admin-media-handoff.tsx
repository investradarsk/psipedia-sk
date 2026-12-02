"use client";
import {useEffect,useRef,useState} from "react";
import {ImagePlus,X} from "lucide-react";
import {clearMediaTransfer,readMediaTransfer,type MediaTransfer} from "@/lib/admin-media-transfer";
import {roleLabel,type TransferRole} from "@/lib/admin-media-targets";
import type {AdminLibraryImage} from "@/lib/admin-media-selection";
import styles from "./admin-media-handoff.module.css";
export function AdminMediaHandoff({roles,disabled=false,onApply,label="Použiť fotografie",description}:{roles:readonly TransferRole[];disabled?:boolean;onApply:(role:TransferRole,images:AdminLibraryImage[])=>Promise<void>;label?:string;description?:string}){
 const [transfer,setTransfer]=useState<MediaTransfer|null>(null);
 const [busy,setBusy]=useState(false);const [error,setError]=useState("");const lock=useRef(false);
 useEffect(()=>{
  const update=()=>setTransfer(readMediaTransfer());
  const timer=window.setTimeout(update,0);
  window.addEventListener("psipedia-media-transfer-cleared",update);
  return()=>{window.clearTimeout(timer);window.removeEventListener("psipedia-media-transfer-cleared",update);};
 },[]);
 if(!transfer||!roles.includes(transfer.role))return null;
 async function apply(){
  if(disabled||lock.current||!transfer)return;
  const current=readMediaTransfer();if(!current||current.token!==transfer.token){setError("Výber vypršal. Vyber fotografie znova.");return;}
  lock.current=true;setBusy(true);setError("");
  try{await onApply(current.role,current.images);clearMediaTransfer(current.token);setTransfer(null);}
  catch(e){setError(e instanceof Error?e.message:"Prenos zlyhal. Skontroluj editor.");}
  finally{lock.current=false;setBusy(false);}
 }
 return <div className={styles.banner} data-media-transfer-banner role="region" aria-label="Fotografie z knižnice">
  <div className={styles.heading}><ImagePlus size={20}/><div><strong>{transfer.images.length} fotografií z knižnice</strong><small>{roleLabel[transfer.role]} · bez automatického uloženia</small></div><button type="button" disabled={busy} aria-label="Zrušiť prenos" onClick={()=>{clearMediaTransfer(transfer.token);setTransfer(null);}}><X size={18}/></button></div>
  <div className={styles.thumbs}>{transfer.images.map(image=><div key={image.key}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={image.url+"?w=160"} alt={image.alt||image.name}/></div>)}</div>
  <p>{description||"Potvrď výber a skontroluj ho v editore. Zmeny uložíš bežným tlačidlom Uložiť."}</p>
  <button type="button" className={styles.apply} disabled={disabled||busy} onClick={()=>void apply()}>{busy?"Pripravujem…":label}</button>
  {error&&<p role="alert">{error}</p>}
 </div>;
}
