"use client";
import {useEffect,useState} from "react";
import {AdminModalDialog} from "@/components/admin-interaction-system";
import {mediaTargets,roleLabel,type MediaTarget,type TransferRole} from "@/lib/admin-media-targets";
import {storeMediaTransfer} from "@/lib/admin-media-transfer";
import type {AdminLibraryImage} from "@/lib/admin-media-selection";
import styles from "./admin-media-library.module.css";
type Target={id:number;title:string;detail:string;path:string;roles:TransferRole[]};
export function AdminMediaAssignDialog({images,onClose}:{images:AdminLibraryImage[];onClose:()=>void}){
 const [agenda,setAgenda]=useState<MediaTarget>(images.length>1?"breeds":"directory");
 const [query,setQuery]=useState("");const [items,setItems]=useState<Target[]>([]);
 const [target,setTarget]=useState<Target|null>(null);const [role,setRole]=useState<TransferRole|null>(null);
 const [loading,setLoading]=useState(false);const [error,setError]=useState("");
 const compatible=(row:Target)=>row.roles.filter(role=>images.length===1||role==="gallery");
 useEffect(()=>{
  const controller=new AbortController();
  const timer=window.setTimeout(async()=>{
   if(query.trim().length<2&&!/^\d$/.test(query.trim())){setItems([]);setLoading(false);return;}
   setLoading(true);setError("");
   try{const response=await fetch("/api/admin/media-library/targets?"+new URLSearchParams({target:agenda,q:query}),{signal:controller.signal,cache:"no-store"});
    const body=await response.json() as {items?:Target[];error?:string};if(!response.ok||!body.items)throw Error(body.error||"Vyhľadávanie zlyhalo.");
    if(!controller.signal.aborted)setItems(body.items);
   }catch(e){if(!controller.signal.aborted){setItems([]);setError(e instanceof Error?e.message:"Vyhľadávanie zlyhalo.");}}
   finally{if(!controller.signal.aborted)setLoading(false);}
  },220);
  return()=>{window.clearTimeout(timer);controller.abort();};
 },[agenda,query]);
 function reset(){setTarget(null);setRole(null);setItems([]);}
 function proceed(){if(!target||!role||!compatible(target).includes(role))return;try{window.location.assign(storeMediaTransfer(target.path,role,images));}catch(e){setError(e instanceof Error?e.message:"Výber sa nepodarilo preniesť.");}}
 return <AdminModalDialog open title="Priradiť fotografie k obsahu" description={images.length+" fotografií · otvorí existujúci editor, nič automaticky neuloží"} onClose={onClose} footer={<button type="button" disabled={!target||!role||loading} onClick={proceed}>Otvoriť editor s výberom</button>}>
  <div className={styles.create}><label>Agenda<select value={agenda} onChange={e=>{setAgenda(e.target.value as MediaTarget);reset();setQuery("");}}>{Object.entries(mediaTargets).filter(([,spec])=>images.length===1||(spec.roles as readonly string[]).includes("gallery")).map(([id,spec])=><option key={id} value={id}>{spec.label}</option>)}</select></label>
  <label>Názov alebo ID záznamu<input value={query} onChange={e=>{setQuery(e.target.value);reset();}} placeholder="Vyhľadaj konkrétny profil alebo článok"/></label>
  {loading&&<p role="status">Vyhľadávam…</p>}{error&&<p role="alert">{error}</p>}
  {query.trim().length>=2&&!loading&&!items.length&&!error&&<p>Žiadny záznam.</p>}
  <div className={styles.targetResults}>{items.map(row=><button type="button" key={row.id} disabled={!compatible(row).length} aria-pressed={target?.id===row.id} onClick={()=>{setTarget(row);setRole(compatible(row)[0]??null);}}><strong>{row.title}</strong><small>#{row.id} · {row.detail}{!compatible(row).length?" · Nepodporuje tento výber":""}</small></button>)}</div>
  {target&&<fieldset className={styles.create}><legend>Použitie fotografie</legend>{compatible(target).map(option=><label key={option}><span><input type="radio" name="media-assignment-role" checked={role===option} onChange={()=>setRole(option)}/> {roleLabel[option]}</span></label>)}<p>{role==="gallery"?"Pridanie zachová existujúce fotografie a ich poradie.":"Zmení iba vybranú obrazovú pozíciu po uložení v editore."}</p></fieldset>}
  </div>
 </AdminModalDialog>;
}
