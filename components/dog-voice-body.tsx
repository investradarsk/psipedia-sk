"use client";
import { useEffect, useRef, useState } from "react";
import { contextFromNote } from "@/lib/dog-voice-lab";
import { bodySignals, interpretBody, type BodySignal } from "@/lib/dog-voice-body";
import { inspectBodyMedia, type BodyFrame } from "@/lib/dog-voice-body-client";
import styles from "./dog-voice-body.module.css";

export function DogVoiceBody() {
  const image = useRef<HTMLImageElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const abort = useRef<AbortController | null>(null);
  const url = useRef<string | null>(null);
  const [media, setMedia] = useState<{ url: string; video: boolean } | null>(null);
  const [frames, setFrames] = useState<BodyFrame[]>([]);
  const [at, setAt] = useState(0);
  const [duration, setDuration] = useState(0);
  const [offset, setOffset] = useState(0);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [context, setContext] = useState("");
  const [signals, setSignals] = useState<BodySignal[]>([]);
  const [done, setDone] = useState(false);
  useEffect(() => () => { abort.current?.abort(); if (url.current) URL.revokeObjectURL(url.current); }, []);
  const frame = frames.length && (!media?.video || (at >= frames[0].at && at <= frames[frames.length-1].at + 0.5)) ? frames.reduce((best, f) => Math.abs(f.at-at) < Math.abs(best.at-at) ? f : best) : undefined;
  const interpretation = interpretBody(signals);
  const contextLabel = { unknown: "Nejednoznačný", play: "Hra", alert: "Reakcia na podnet", attention: "Sociálny kontakt", distance: "Potreba odstupu", alone: "Odlúčenie" }[contextFromNote(context)];
  async function run() {
    const source = media?.video ? video.current : image.current;
    if (!source || !ready || busy) return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true); setProgress(0); setError(""); setFrames([]); setDone(false);
    if (source instanceof HTMLVideoElement) source.pause();
    try { setFrames(await inspectBodyMedia(source, controller.signal, setProgress, media?.video ? offset : 0)); }
    catch { if (!controller.signal.aborted) setError("Automatické rozpoznávanie obrazu nie je dostupné. Záber môžete posúdiť podľa viditeľných znakov nižšie."); }
    finally { if (!controller.signal.aborted) { setBusy(false); setDone(true); if (source instanceof HTMLVideoElement) source.currentTime = offset; setAt(offset); } }
  }
  return <section className={styles.panel} aria-labelledby="body-lab-title">
    <h2 id="body-lab-title">Reč tela psa</h2>
    <p>Fotografia alebo video, aj bez štekotu. Beta rozpoznáva psy v obraze; držanie uší, chvosta či emócie zatiaľ automaticky neurčuje. Pomôžte jej označením toho, čo skutočne vidíte.</p>
    <label className={styles.upload}>Vyberte fotografiu alebo video
      <input type="file" accept="image/jpeg,image/png,image/webp,video/*,.mov" disabled={busy} onChange={(event) => {
        const file = event.target.files?.[0]; if (!file) return;
        abort.current?.abort(); if (url.current) URL.revokeObjectURL(url.current);
        setMedia(null); setReady(false); setFrames([]); setOffset(0); setAt(0); setDuration(0); setSignals([]); setDone(false); setError("");
        const isVideo = file.type.startsWith("video/") || /\.(mov|mp4|webm|m4v)$/i.test(file.name);
        if (!isVideo && !/^image\/(jpeg|png|webp)$/.test(file.type)) { setError("Použite JPG, PNG, WebP alebo podporované video."); return; }
        if (file.size > (isVideo ? 500 : 20) * 1024 * 1024) { setError("Video najviac 500 MB, fotografia 20 MB."); return; }
        url.current = URL.createObjectURL(file); setMedia({url: url.current, video: isVideo});
      }}/>
    </label>
    {media && <div className={styles.preview}>
      <div className={styles.mediaFrame}>
      {media.video ? <video ref={video} src={media.url} controls={!busy} playsInline preload="metadata" onLoadedData={e=>{setReady(true);setDuration(e.currentTarget.duration)}} onTimeUpdate={e=>setAt(e.currentTarget.currentTime)} onError={()=>setError("Video sa nedá prehrať.")}/> :
      // Local blob preview is intentionally not optimized or sent to the server.
      // eslint-disable-next-line @next/next/no-img-element
      <img ref={image} src={media.url} alt="Vybraný záber psa" onLoad={()=>setReady(true)} onError={()=>setError("Fotografiu nemožno načítať.")}/>}
      {!busy && frame?.dogs.map((dog,i)=><div className={styles.detection} key={i} style={{left:`${dog.box.x*100}%`,top:`${dog.box.y*100}%`,width:`${dog.box.w*100}%`,height:`${dog.box.h*100}%`}}><span>Pes {i+1}</span></div>)}
      </div>
      {ready && <button className={styles.primary} onClick={run} disabled={busy}>{busy ? `Analýza obrazu · ${progress} %` : "Rozpoznať psy v obraze"}</button>}
      {media.video && <small>Analýza najviac 30 sekúnd od vybraného začiatku.</small>}
      {media.video && Number.isFinite(duration) && duration > 30 && <label className={styles.context}>Začiatok analýzy: {offset.toFixed(1)} s
        <input type="range" min={0} max={Math.max(0,duration-1)} step={0.5} value={offset} disabled={busy} onChange={e=>{
          const next=Number(e.target.value); setOffset(next); setFrames([]); setDone(false);
          if(video.current){video.current.currentTime=next;setAt(next)}
        }}/>
      </label>}
    </div>}
    {error && <p role="status">{error}</p>}
    {done && frames.length > 0 && <div className={styles.evidence}>
      <strong>{frame ? `Automaticky zistené: ${frame.dogs.length} ${frame.dogs.length === 1 ? "pes" : frame.dogs.length >= 2 && frame.dogs.length <= 4 ? "psy" : "psov"} v aktuálnej analyzovanej snímke` : "Aktuálna snímka nie je súčasťou analýzy."}</strong>
      <p>Najvyšší počet v analyzovanom úseku: {Math.max(...frames.map(f=>f.dogs.length))}. Počet nie je presný, najmä pri prekrytí psov. Neurčuje, či ide o hru alebo konflikt.</p>
      {frames.length > 1 && <p>Najmenej dva psy sa podarilo zachytiť na {frames.filter(f=>f.dogs.length>=2).length} z {frames.length} vzorkovaných snímok. Pri hre sledujte prestávky, striedanie rolí a ochotu oboch pokračovať.</p>}
      {frame?.dogs.map((dog, i)=><small key={i}>Pes {i+1}: skóre detekcie {Math.round(dog.score*100)} % (nie istota emócie)</small>)}
    </div>}
    <label className={styles.context}>Čo sa vtedy dialo? (nepovinná poznámka)<textarea value={context} onChange={e=>setContext(e.target.value)} maxLength={1000} placeholder="Napríklad sa stretli dva psy na lúke…"/><small>Kontext odhadnutý iba z opisu: {contextLabel}. Nepotvrdzuje pozorované správanie.</small></label>
    <fieldset className={styles.signals}><legend>Čo na zázname pozorujete? (nepovinné)</legend>
      {bodySignals.map(([id,label])=><label key={id}><input type="checkbox" checked={signals.includes(id)} onChange={e=>setSignals(prev=>e.target.checked?[...prev,id]:prev.filter(x=>x!==id))}/>{label}</label>)}
    </fieldset>
    <div className={styles.result} aria-live="polite"><small>Interpretácia označených pozorovaní</small><h3>{interpretation.title}</h3><p>{interpretation.detail}</p><small>Nie je to doslovný preklad psa ani odborné posúdenie rizika. Záznam a doplnený kontext ostávajú v zariadení.</small></div>
    <p className={styles.sources}>Podklady: <a href="https://www.rspca.org.uk/en/adviceandwelfare/pets/dogs/behaviour/understanding" target="_blank" rel="noreferrer">RSPCA</a> · <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC5199004/" target="_blank" rel="noreferrer">výskum hracej úklony</a> · <a href="https://animalfacs.github.io/DogFACS/" target="_blank" rel="noreferrer">DogFACS</a></p>
  </section>;
}
