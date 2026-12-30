"use client";
import { useMemo, useState } from "react";
import { bodyPattern, matchBody, checkExamples, contexts, example, readExamples, matchExample, voiceMatch, type Example } from "@/lib/dog-voice-personal";
import type { VocalEvent } from "@/lib/dog-voice-lab";
import styles from "./admin-dog-voice-lab.module.css";

const key="psipedia.dog.voice.examples.v1";
export function PersonalVoice({event,pulses,blocked,clip,signature,movements}:{movements:string[];signature?:number[];event:VocalEvent;pulses:number;blocked:boolean;clip:string}) {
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
  const checks=useMemo(()=>name?[checkExamples(data,name,event.vocal),checkExamples(data,name,event.vocal,true)]:[],[data,name,event.vocal]);
  const vector=example(event,pulses,blocked);
  const body=bodyPattern(movements);
  const similarBody=vector && matchBody(data,name,clip,event.vocal,body);
  const suggested=vector && voiceMatch(data,clip,event.vocal,signature);
  const match=vector && name && matchExample(data,name,clip,event.vocal,vector);
  const count=new Set(data.filter(x=>x.dog===name).map(x=>x.clip)).size;
  function save(remove:boolean,confirmed=label){
    try{
      const latest=readExamples(localStorage.getItem(key));
      const next=latest.filter(x=>remove ? x.dog!==name : x.clip!==clip || x.kind!==event.vocal);
      if(!remove){
        if(!vector || !name || !contexts[confirmed])return;
        if(next.length>=300){setMessage("Úložisko je plné. Vymaž nepotrebný profil.");return}
        next.push({dog:name,clip,kind:event.vocal,label:confirmed,vector,signature,body});
      }
      localStorage.setItem(key,JSON.stringify(next));
      setData(next);setMessage(remove?"Profil je vymazaný.":"Príklad uložený v tomto prehliadači.");
    }catch{setMessage("Prehliadač nepovolil zmenu úložiska.")}
  }
  return <details className={styles.moment} onToggle={e=>{if(e.currentTarget.open)load()}}>
    <summary>Ktorý pes sa ozval? · dobrovoľné učenie</summary>
    <p>Ulož iba prejav, pri ktorom poznáš psa aj situáciu. V tomto prehliadači ostane meno, označenie situácie a zachytené typy pohybov aj číselné merania vrátane spektra hlasu bez nahrávky. Nový príklad rovnakého zvuku z toho istého súboru nahradí predošlý.</p>
    <p>Na rozlíšenie hlasov treba aspoň dva profily a tri rôzne nahrávky rovnakého prejavu na každého psa. Príklady z AV5 bez spektra sa používajú len na porovnanie situácií.</p>
    <div className={styles.profileFields}>
      {suggested && <p>Hlas sa najviac podobá na profil <strong>{suggested}</strong>. Je to experimentálny odhad. Meno potvrď iba vtedy, ak psa poznáš. <button type="button" onClick={()=>setDog(suggested)}>Vybrať profil {suggested}</button></p>}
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
    {similarBody && <p>Rovnaké typy pohybov pri tomto zvuku · {name} · {similarBody.label} ({similarBody.n} z {similarBody.total} iných nahrávok). Vychádzame z tvojich označení.</p>}
    {match && <div className={styles.actions}>
      <button type="button" onClick={()=>save(false,contexts.indexOf(match.label))}>Potvrdiť a naučiť · {match.label}</button>
      <button type="button" className={styles.secondary} onClick={()=>{choose({sample,value:-1});setMessage("Vyber správnu situáciu a ulož príklad. Oprava sa zohľadní pri ďalšom porovnaní.")}}>Nesedí</button>
    </div>}
    <div className={styles.actions}>
      <button type="button" disabled={!name || !vector || label<0} onClick={()=>save(false)}>Uložiť príklad</button>
      {count>0 && <button type="button" className={styles.secondary} onClick={()=>{if(window.confirm("Vymazať všetky príklady pre profil "+name+"?"))save(true)}}>Vymazať profil</button>}
    </div>
    {name && <p>Hlasové príklady pre tento prejav · {new Set(data.filter(x=>x.dog===name && x.kind===event.vocal && x.signature && x.clip!==clip).map(x=>x.clip)).size}</p>}
    {count>0 && <details>
      <summary>Kontrola uložených situácií</summary>
      <p>Každú označenú nahrávku tohto prejavu porovnáme s ostatnými. Pri skúške ju vynecháme zo všetkých profilov.</p>
      {checks.map((c,i)=><p key={i}>{i?"Len podľa ostatných psov":"Podľa rovnakého psa"} · správne {c.correct} · nesprávne {c.wrong} · bez odhadu {c.unknown}</p>)}
      <small>Počítame zhodu s tvojimi označeniami. Kópie súborov s rôznymi údajmi môžu výsledok skresliť.</small>
    </details>}
    <p role="status">{message}</p>
  </details>
}
