"use client";
import { useState } from "react";
import { contexts, example, readExamples, matchExample, type Example } from "@/lib/dog-voice-personal";
import type { VocalEvent } from "@/lib/dog-voice-lab";
import styles from "./admin-dog-voice-lab.module.css";

const key="psipedia.dog.voice.examples.v1";
export function PersonalVoice({event,pulses,blocked,clip}:{event:VocalEvent;pulses:number;blocked:boolean;clip:string}) {
  const [dog,setDog]=useState("");
  const sample=JSON.stringify([clip,event.start,event.end,event.vocal,dog]);
  const [choice,choose]=useState({sample:"",value:-1});
  const label=sample===choice.sample?choice.value:-1;
  const [data,setData]=useState<Example[]>([]);
  const [message,setMessage]=useState("");
  function load(){
    try{setData(readExamples(localStorage.getItem(key)))}
    catch{setMessage("Úložisko nie je dostupné.")}
  }

  const name=dog.trim();
  const vector=example(event,pulses,blocked);
  const match=vector && name && matchExample(data,name,clip,event.vocal,vector);
  const count=new Set(data.filter(x=>x.dog===name).map(x=>x.clip)).size;
  function save(remove:boolean){
    try{
      const latest=readExamples(localStorage.getItem(key));
      const next=latest.filter(x=>x.dog!==name || (!remove && (x.clip!==clip || x.kind!==event.vocal)));
      if(!remove){
        if(!vector || !name || !contexts[label])return;
        if(next.length>=300){setMessage("Úložisko je plné. Vymaž nepotrebný profil.");return}
        next.push({dog:name,clip,kind:event.vocal,label,vector});
      }
      localStorage.setItem(key,JSON.stringify(next));
      setData(next);setMessage(remove?"Profil je vymazaný.":"Príklad uložený v tomto prehliadači.");
    }catch{setMessage("Prehliadač nepovolil zmenu úložiska.")}
  }
  return <details className={styles.moment} onToggle={e=>{if(e.currentTarget.open)load()}}>
    <summary>Učenie môjho psa · dobrovoľné</summary>
    <p>Ulož iba prejav, pri ktorom poznáš psa aj situáciu. V tomto prehliadači ostane meno, označenie situácie a číselné merania bez nahrávky. Nový príklad rovnakého zvuku z toho istého súboru nahradí predošlý.</p>
    <div className={styles.profileFields}>
      <label>Meno psa<input value={dog} maxLength={32} list="voice-dogs" onChange={e=>{setDog(e.target.value);setMessage("")}}/></label>
      <datalist id="voice-dogs">{[...new Set(data.map(x=>x.dog))].map(d=><option key={d} value={d}/>)}</datalist>
      <label>Čo sa vtedy dialo?<select value={label} onChange={e=>{choose({sample,value:Number(e.target.value)});setMessage("")}}>
        <option value={-1}>Vyber situáciu</option>
        {contexts.map((c,i)=><option key={c} value={i}>{c}</option>)}
      </select></label>
    </div>
    {!vector ? <p>Na učenie potrebujeme zreteľnejší prejav jedného psa.</p> :
      match ? <p>Podobné záznamy psa {name} · {match.label} ({match.n} z {match.total}). Je to podobnosť s tvojimi príkladmi, nie potvrdenie zámeru.</p> :
      <p>Porovnanie vyžaduje aspoň tri podobné prejavy z iných nahrávok toho istého psa. Uložených nahrávok pre tento profil je {count}.</p>}
    <div className={styles.actions}>
      <button type="button" disabled={!name || !vector || label<0} onClick={()=>save(false)}>Uložiť príklad</button>
      {count>0 && <button type="button" className={styles.secondary} onClick={()=>{if(window.confirm("Vymazať všetky príklady pre profil "+name+"?"))save(true)}}>Vymazať profil</button>}
    </div>
    <p role="status">{message}</p>
  </details>
}
