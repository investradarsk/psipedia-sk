"use client";
import { useEffect, useRef, useState } from "react";
import type { BodyFrame } from "@/lib/dog-voice-body-client";
import { motionSegment } from "@/lib/dog-voice-motion";
import { estimateMotion, observeWrists } from "@/lib/dog-voice-motion-client";

const names:Record<string,string>={
  eating_drinking:"Jedenie alebo pitie",lying_sleeping:"Ležanie alebo spánok",
  playing_alone:"Samostatná hra",sitting:"Sed",standing:"Stoj",walking_run:"Chôdza alebo beh",
  hand_feeding:"Kŕmenie z ruky",no_interaction:"Bez sústavného kontaktu",
  petting:"Hladkanie",playing_together:"Spoločná hra",
};
export function DogMotionTrial({frames,offset,url,seek}:{
  frames:BodyFrame[]; offset:number; url:string; seek:(at:number)=>void;
}){
  const segment=motionSegment(frames,offset);
  const job=useRef<AbortController|null>(null);
  const [busy,setBusy]=useState(false);
  const [activity,setActivity]=useState("");
  const [contact,setContact]=useState("");
  useEffect(()=>()=>job.current?.abort(),[]);
  if(!segment.length) return <p>Na skúšobný odhad pohybu potrebujem aspoň päť snímok toho istého psa. Skús záber, v ktorom vidno celé telo aspoň tri sekundy bez strihu.</p>;
  const start=segment[0].at-offset;
  async function run(){
    if(job.current) return;
    const controller=new AbortController();
    job.current=controller;
    const {signal}=controller;
    setBusy(true);
    setActivity("");
    setContact("");
    try{
      const label=await estimateMotion(segment,signal);
      if(!signal.aborted) setActivity(label?names[label]:"Viaceré možnosti majú podobné skóre.");
    } catch {
      if(!signal.aborted) setActivity("Model pohybu sa nepodarilo spustiť.");
    }
    try{
      signal.throwIfAborted();
      const wrists=await observeWrists(segment,url,signal);
      const label=wrists?await estimateMotion(segment,signal,wrists):null;
      if(!signal.aborted) setContact(!wrists?"Na posúdenie kontaktu treba súvisle vidieť jedného človeka a jeho zápästie."
        :label?names[label]:"Kontakt sa nedá spoľahlivo rozlíšiť.");
    } catch {
      if(!signal.aborted) setContact("Detekcia zápästia alebo model kontaktu nie sú dostupné.");
    } finally {
      if(!signal.aborted) setBusy(false);
      job.current=null;
    }
  }
  return <section aria-label="Skúšobné modely pohybu">
    <h3>Pohyb a kontakt s človekom · beta</h3>
    <p>Odhad z polohy tela pri dvoch snímkach za sekundu. Spracovanie prebieha v zariadení a nemení titulky.</p>
    <button type="button" onClick={()=>seek(start)}>Prejsť na úsek {start.toFixed(1)} – {(segment.at(-1)!.at-offset).toFixed(1)} s</button>{" "}
    <button type="button" disabled={busy} onClick={run}>{busy?"Vyhodnocujem…":"Vyskúšať modely pohybu"}</button>
    <div aria-live="polite">
      {activity && <p><strong>Aktivita psa</strong> · {activity}</p>}
      {contact && <p><strong>Kontakt s človekom</strong> · {contact}</p>}
    </div>
    <small>Experimentálny výsledok. Neurčuje emóciu ani význam štekania.</small>
  </section>;
}
