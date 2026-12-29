"use client";
import { motionNames, type MotionReport } from "@/lib/dog-voice-motion";
import styles from "./admin-dog-voice-lab.module.css";

export function DogMotionReport({report,offset,seek}:{
  report:MotionReport; offset:number; seek:(at:number)=>void;
}){
  const visible=report.windows.filter(w=>w.activity || w.contact);
  return <section className={styles.voice} aria-label="Pohyb a kontakt s človekom">
    <div>
      <span>POHYB A KONTAKT S ČLOVEKOM · BETA</span>
      {visible.length ? <>
        <p>Vyber čas a pozri si, z čoho odhad vychádza.</p>
        <ul>
          {visible.map(w=><li key={w.start}>
            <button type="button" onClick={()=>seek(w.start-offset)}>
              {(w.start-offset).toFixed(1)} – {(w.end-offset).toFixed(1)} s
            </button>{" "}
            {[w.activity,w.contact].map(label=>label && motionNames[label]).filter(Boolean).join(" · ")}
          </li>)}
        </ul>
      </> : !report.failed && <p>{report.windows.length
        ? "Žiadna aktivita dostatočne neprevážila nad ostatnými."
        : "Skús aspoň tri sekundy bez strihu, počas ktorých vidno celé telo jedného psa."}</p>}
      {report.failed && <p>Časť analýzy pohybu sa nepodarilo dokončiť. Dostupné výsledky zostali zachované.</p>}
      <small>Kontakt vyhodnocujeme len pri viditeľnom zápästí jedného človeka. Titulky sú možnou interpretáciou situácie.</small>
    </div>
  </section>;
}
