"use client";
import { faceMotionGeometry } from "@/lib/dog-voice-face-motion";
import { closestBodyFrame } from "@/lib/dog-voice-timeline";
import { useEffect, useRef, useState } from "react";
import type { Context, VocalEvent } from "@/lib/dog-voice-lab";
import { AutomaticDogReport } from "./dog-voice-automatic-report";
import {
  bodySignals,
  summarizeBodyScene,
  summarizeSurroundings,
  sceneNames,
  type BodySignal,
} from "@/lib/dog-voice-body";
import { inspectBodyMedia, type BodyFrame } from "@/lib/dog-voice-body-client";
import { landmarkNames, postureLabels, skeleton } from "@/lib/dog-voice-anatomy-client";
import { faceContours, faceRegion } from "@/lib/dog-voice-face-client";
import styles from "./dog-voice-body.module.css";

export function BodyReadout({frame}:{frame:BodyFrame}){
  return <>{frame.dogs.map((dog,i)=>{
    const pts=dog.anatomy?.points.filter(p=>p.score>=.6)??[];
    const parts=[["Hlava a krk",2,3],["Predné labky",7,10],["Zadné labky",13,16],["Bedrá a koreň chvosta",11,14,4]] as const;
    const face=faceMotionGeometry(dog,frame.imageAspect??0);
    const pct=(n:number)=>Math.round(n*100)+" %";
    return <details key={i} className={styles.anatomyCard}>
      <summary>Viditeľnosť a merania · stopa {dog.trackId??i+1} · {frame.at.toFixed(2)} s</summary>
      <p>Body s dostatočným skóre modelu. Pomlčka znamená chýbajúce meranie.</p>
      {parts.map(([name,...ids])=><p key={name}><strong>{name}</strong> · {ids.map(id=>pts.some(p=>p.id===id)?landmarkNames[id]:"—").join(" / ")}</p>)}
      {face?<><p>Výška očného obrysu vľavo a vpravo v obraze · {pct(face.leftFirst?face.eyeL:face.eyeR)} / {pct(face.leftFirst?face.eyeR:face.eyeL)}</p>
        <p>Výška obrysu papule · {face.lowerSpan===null?"—":pct(face.lowerSpan)}</p>
        <p>Hodnoty sú v pomere k rozostupu očí. Z obrysov nevieme určiť smer pohľadu.</p></>:<p>Na porovnanie obrysov tváre chýbajú spoľahlivé body.</p>}
    </details>;
  })}</>;
}

export function DogSkeleton({ frame }: { frame: BodyFrame }) {
  return (
    <svg
      className={styles.skeleton}
      viewBox="0 0 1000 1000"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {frame.dogs.map((dog, i) => {
        const pts = new Map(dog.anatomy?.points.map((p) => [p.id, p]));
        const facial = new Map(dog.face?.points.map(p => [p.id,p]));
        const colors = { ears: "#60a5fa", eyes: "#4ade80", nose: "#fb923c", mouth: "#f472b6" };
        return (
          <g key={i}>
            {skeleton.map(([a, b]) => {
              if (dog.face && a <= 2 && b <= 2) return null;
              const p = pts.get(a),
                q = pts.get(b);
              return p && q ? (
                <line
                  key={a + ":" + b}
                  x1={p.x * 1000}
                  y1={p.y * 1000}
                  x2={q.x * 1000}
                  y2={q.y * 1000}
                  vectorEffect="non-scaling-stroke"
                />
              ) : null;
            })}
            {faceContours.flatMap(contour => contour.slice(1).map((id,j) => {
              const a=facial.get(contour[j]), b=facial.get(id);
              return a && b ? <line key={`face-${a.id}-${b.id}`} x1={a.x*1000} y1={a.y*1000} x2={b.x*1000} y2={b.y*1000} style={{stroke:colors[faceRegion(id)],strokeWidth:1.3}} vectorEffect="non-scaling-stroke" /> : null;
            }))}
            {dog.face?.points.map(p => <circle key={`face-${p.id}`} cx={p.x*1000} cy={p.y*1000} r="5" style={{fill:colors[faceRegion(p.id)],strokeWidth:0.8}} vectorEffect="non-scaling-stroke" data-face-point={p.id} />)}
            {dog.anatomy?.points.filter(p => !dog.face || p.id > 2).map((p) => (
              <circle
                key={p.id}
                cx={p.x * 1000}
                cy={p.y * 1000}
                r="7"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </g>
        );
      })}
    </svg>
  );
}

export function DogVoiceBody({
  photoUrl,
  sharedFile,
  sharedOffset = 0,
  sharedFrames,
  sharedTime = 0,
  sharedReady = false,
  sharedVocalEvents = [],
  onSharedSignalsChange,
}: {
  photoUrl?: string;
  sharedFile?: File | null;
  sharedOffset?: number;
  sharedFrames?: BodyFrame[];
  sharedTime?: number;
  sharedContext?: string;
  sharedContextKey?: Context;
  sharedReady?: boolean;
  sharedVocalEvents?: readonly VocalEvent[];
  onSharedSignalsChange?: (signals: BodySignal[]) => void;
  sharedBreed?: string;
} = {}) {
  const image = useRef<HTMLImageElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const abort = useRef<AbortController | null>(null);
  const url = useRef<string | null>(null);
  const [media, setMedia] = useState<{ url: string; video: boolean } | null>(
    photoUrl ? { url: photoUrl, video: false } : null,
  );
  const [localFrames, setFrames] = useState<BodyFrame[]>([]);
  const [at, setAt] = useState(0);
  const [duration, setDuration] = useState(0);
  const [offset, setOffset] = useState(0);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [signalsByDog, setSignalsByDog] = useState<Record<number, BodySignal[]>>({});
  const [selectedDog, setSelectedDog] = useState(1);
  const signals = signalsByDog[selectedDog] ?? [];
  const [localDone, setDone] = useState(false);
  const isShared = Boolean(sharedFile);
  const frames = isShared && sharedFrames ? sharedFrames : localFrames;
  const done = isShared ? sharedReady : localDone;
  useEffect(
    () => () => {
      abort.current?.abort();
      if (url.current) URL.revokeObjectURL(url.current);
    },
    [],
  );
  const frame = isShared
    ? closestBodyFrame(frames, sharedOffset + sharedTime)
    : frames.length &&
        (!media?.video || (at >= frames[0].at && at <= frames[frames.length - 1].at + 0.5))
      ? frames.reduce((best, f) => (Math.abs(f.at - at) < Math.abs(best.at - at) ? f : best))
      : undefined;
  const contextKey = "unknown";
  const scene = summarizeBodyScene(frames, contextKey);
  const surroundings = summarizeSurroundings(
    frames,
    isShared ? sharedVocalEvents : [],
    isShared ? sharedOffset : offset,
  );
  useEffect(() => {
    const singleDog =
      new Set(frames.flatMap((f) => f.dogs.map((d) => d.trackId))).size === 1 &&
      frames.some((frame) => frame.dogs.length === 1) &&
      frames.every((frame) => frame.dogs.length <= 1);
    onSharedSignalsChange?.(isShared && sharedReady && singleDog ? (signalsByDog[1] ?? []) : []);
  }, [isShared, sharedReady, frames, signalsByDog, onSharedSignalsChange]);
  async function run() {
    const source = media?.video ? video.current : image.current;
    if (!source || !ready || busy) return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    setProgress(0);
    setError("");
    setFrames([]);
    setDone(false);
    if (source instanceof HTMLVideoElement) source.pause();
    try {
      const result = await inspectBodyMedia(
        source,
        controller.signal,
        setProgress,
        media?.video ? offset : 0,
        30,
      );
      if (!controller.signal.aborted) setFrames(result);
    } catch {
      if (!controller.signal.aborted)
        setError(
          "Automatické rozpoznávanie obrazu nie je dostupné. Skúste iný záber.",
        );
    } finally {
      if (!controller.signal.aborted) {
        setBusy(false);
        setDone(true);
        if (source instanceof HTMLVideoElement) source.currentTime = offset;
        setAt(offset);
      }
    }
  }
  return (
    <section className={styles.panel} aria-labelledby="body-lab-title">
      <h2 id="body-lab-title">2. Čo hovorí reč tela psa</h2>
      <p>
        Fotografia alebo video, aj bez štekotu. Vyhodnotíme anatomické body, odhad viditeľného
        postoja a jeho zmeny. Pri nejasnom alebo zakrytom zábere označíme len body s dostatočnou
        oporou. Samotný postoj nepreukazuje emóciu ani zámer.
      </p>
      {isShared && (
        <p role="status">
          Rozbor sleduje čas hlavného prehrávača. Nevyhodnotiteľné oblasti označí samostatne.
        </p>
      )}
      {!isShared && !photoUrl && (
        <label className={styles.upload}>
          Vyberte fotografiu alebo video
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,video/*,.mov"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              abort.current?.abort();
              if (url.current) URL.revokeObjectURL(url.current);
              setMedia(null);
              setReady(false);
              setFrames([]);
              setOffset(0);
              setAt(0);
              setDuration(0);
              setSignalsByDog({});
              setSelectedDog(1);
              setDone(false);
              setError("");
              const isVideo =
                file.type.startsWith("video/") || /\.(mov|mp4|webm|m4v)$/i.test(file.name);
              if (!isVideo && !/^image\/(jpeg|png|webp)$/.test(file.type)) {
                setError("Použite JPG, PNG, WebP alebo podporované video.");
                return;
              }
              if (file.size > (isVideo ? 500 : 20) * 1024 * 1024) {
                setError("Video najviac 500 MB, fotografia 20 MB.");
                return;
              }
              url.current = URL.createObjectURL(file);
              setMedia({ url: url.current, video: isVideo });
            }}
          />
        </label>
      )}
      {media && (
        <div className={styles.preview}>
          <div className={styles.mediaFrame}>
            {media.video ? (
              <video
                ref={video}
                src={media.url}
                controls={!busy}
                playsInline
                preload="metadata"
                onLoadedData={(e) => {
                  setReady(true);
                  setDuration(e.currentTarget.duration);
                }}
                onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
                onError={() => setError("Video sa nedá prehrať.")}
              />
            ) : (
              // Local blob preview is intentionally not optimized or sent to the server.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                ref={image}
                src={media.url}
                alt="Vybraný záber psa"
                onLoad={() => setReady(true)}
                onError={() => setError("Fotografiu nemožno načítať.")}
              />
            )}
            {!busy &&
              frame?.dogs.map((dog, i) => (
                <div
                  className={styles.detection}
                  key={i}
                  style={{
                    left: `${dog.box.x * 100}%`,
                    top: `${dog.box.y * 100}%`,
                    width: `${dog.box.w * 100}%`,
                    height: `${dog.box.h * 100}%`,
                  }}
                >
                  <span>Pes {i + 1}</span>
                </div>
              ))}
            {!busy &&
              frame?.scene
                ?.filter(
                  (item) =>
                    item.kind !== "large-animal" ||
                    frames.filter((f) => f.scene?.some((o) => o.kind === "large-animal")).length >=
                      2,
                )
                .map((item, index) => (
                  <div
                    className={styles.surroundingDetection}
                    key={item.kind + index}
                    style={{
                      left: `${item.box.x * 100}%`,
                      top: `${item.box.y * 100}%`,
                      width: `${item.box.w * 100}%`,
                      height: `${item.box.h * 100}%`,
                    }}
                  >
                    <span>{sceneNames[item.kind]}</span>
                  </div>
                ))}
            {!busy && frame?.dogs.some((dog) => dog.anatomy?.points.length) && (
              <DogSkeleton frame={frame} />
            )}
          </div>
          {ready && (
            <button className={styles.primary} onClick={run} disabled={busy}>
              {busy
                ? `Analýza obrazu · ${progress} %`
                : photoUrl
                  ? "Spustiť analýzu"
                  : "Analyzovať reč tela"}
            </button>
          )}
          {busy && (
            <button
              type="button"
              onClick={() => {
                abort.current?.abort();
                setBusy(false);
                setDone(false);
              }}
            >
              Zrušiť
            </button>
          )}
          {media.video && <small>Analýza najviac 30 sekúnd od vybraného začiatku.</small>}
          {media.video && !isShared && Number.isFinite(duration) && duration > 30 && (
            <label className={styles.context}>
              Začiatok analýzy: {offset.toFixed(1)} s
              <input
                type="range"
                min={0}
                max={Math.max(0, duration - 1)}
                step={0.5}
                value={offset}
                disabled={busy}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setOffset(next);
                  setFrames([]);
                  setDone(false);
                  if (video.current) {
                    video.current.currentTime = next;
                    setAt(next);
                  }
                }}
              />
            </label>
          )}
        </div>
      )}
      {error && <p role="status">{error}</p>}
      {done && frames.length > 0 && (
        <div className={styles.evidence}>
          <strong>
            {frame
              ? `Automaticky zistené: ${frame.dogs.length} ${frame.dogs.length === 1 ? "pes" : frame.dogs.length >= 2 && frame.dogs.length <= 4 ? "psy" : "psov"} v aktuálnej analyzovanej snímke`
              : "Aktuálna snímka nie je súčasťou analýzy."}
          </strong>
          <p>
            Najvyšší počet detegovaných rámikov v analyzovanom úseku: {Math.max(...frames.map((f) => f.dogs.length))}.
            Počet nie je presný, najmä pri prekrytí psov. Neurčuje, či ide o hru alebo konflikt.
          </p>
          {frames.length > 1 && (
            <p>
              Najmenej dva rámiky psa na{" "}
              {frames.filter((f) => f.dogs.length >= 2).length} z {frames.length} vzorkovaných
              snímok. {frames.filter((f) => f.dogs.length >= 2).length === 1
                ? "Druhý pes nie je potvrdený."
                : "Samotné rámiky nepreukazujú, či psy spolu komunikujú."}
            </p>
          )}
          {!isShared && frame && <BodyReadout frame={frame} />}
          {frame?.dogs.map((dog, i) => (
            <div className={styles.anatomyCard} key={i}>
              <strong>
                Stopa {dog.trackId ?? i + 1} ·{" "}
                {dog.anatomy?.posture
                  ? `Odhad postoja: ${postureLabels[dog.anatomy.posture]}`
                  : "Postoj zatiaľ neurčený"}
              </strong>
              {dog.anatomy ? (
                <>
                  <small>Rozpoznané anatomické body: {dog.anatomy.points.length} zo 17</small>
                  <p>
                    {dog.anatomy.points.length
                      ? dog.anatomy.points.map((p) => landmarkNames[p.id]).join(", ")
                      : "Nie je dostatok viditeľných bodov."}
                  </p>
                  {dog.anatomy.posture === "sit" && (
                    <p>
                      Pes pravdepodobne sedí. Sed sám o sebe môže znamenať čakanie, pozornosť alebo
                      odpočinok; rozhodujú ďalšie signály.
                    </p>
                  )}
                </>
              ) : (
                <small>
                  Anatomický model sa na tejto snímke nedal použiť. Rámik zobrazuje iba detekciu
                  psa.
                </small>
              )}
              {dog.face ? <p><strong>Tvár: {dog.face.points.length} zo 46 kandidátnych bodov</strong><br />Modrá: uši · zelená: oči · oranžová: nos · ružová: papuľa a brada. Body prešli kontrolou zhodnosti pri zrkadlení; nejde o potvrdenú viditeľnosť ani istotu emócie.</p> : <small>Detailné body tváre: nedostatok spoľahlivého obrazového signálu alebo model nie je dostupný.</small>}
              <small>
                Skóre detektora psa {dog.score.toFixed(2)} z 1. Hodnota nevyjadruje istotu postoja
                ani emócie.
              </small>
            </div>
          ))}
        </div>
      )}
      {done && (
        <div className={styles.result} aria-live="polite">
          <small>Čo sa pes môže snažiť komunikovať? Automatické pozorovania.</small>
          <h3>{error ? "Automatické vyhodnotenie nie je dostupné" : scene.title}</h3>
          <p>{error ? "Skúste iný záber." : scene.detail}</p>
          {!error && (
            <section aria-label="Celá situácia">
              <h4>Celá situácia: {surroundings.title}</h4>
              <p>{surroundings.detail}</p>
              {surroundings.evidence.map((item) => (
                <p key={item}>{item}</p>
              ))}
            </section>
          )}
          {scene.evidence.map((item) => (
            <p key={item}>{item}</p>
          ))}
          <p>
            <strong>Istota:</strong> {scene.confidence}. <strong>Alternatíva:</strong>{" "}
            {scene.alternative}
          </p>
          <small>
            Odhad postoja vychádza z obrazu. Význam správania závisí od kontextu; nejde o doslovný
            preklad psa.
          </small>
        </div>
      )}
      {!isShared && done && (
        <AutomaticDogReport mode={media?.video ? "video" : "photo"} frames={frames} events={[]}
          offset={media?.video ? offset : 0} duration={media?.video ? Math.min(30, duration - offset) : 0}
          audioAvailable={false} />
      )}
      {done && <details className={styles.sources}>
      <summary>Dobrovoľné vlastné pozorovania (nemenia automatický výsledok)</summary>
      <p>Všetky označenia sú nepovinné.</p>
      <label className={styles.context}>
        Spätnú väzbu označujem pre
        <select value={selectedDog} onChange={(e) => setSelectedDog(Number(e.target.value))}>
          {[1, 2, 3, 4, 5].map((number) => (
            <option key={number} value={number}>
              Pes {number}
            </option>
          ))}
        </select>
        <small>
          Pri viacerých psoch označte každého zvlášť. Detektor nepozná totožnosť, preto čísla musia
          zodpovedať vášmu označeniu v zábere.
        </small>
      </label>
      <fieldset className={styles.signals}>
        <legend>Celý záznam · čo na psovi {selectedDog} pozorujete?</legend>
        {bodySignals.map(([id, label]) => (
          <label key={id}>
            <input
              type="checkbox"
              checked={signals.includes(id)}
              onChange={(e) =>
                setSignalsByDog((previous) => {
                  const current = previous[selectedDog] ?? [];
                  return {
                    ...previous,
                    [selectedDog]: e.target.checked
                      ? [...current, id]
                      : current.filter((x) => x !== id),
                  };
                })
              }
            />
            {label}
          </label>
        ))}
      </fieldset>
      </details>}
      <p className={styles.sources}>
        Podklady:{" "}
        <a
          href="https://www.rspca.org.uk/en/adviceandwelfare/pets/dogs/behaviour/understanding"
          target="_blank"
          rel="noreferrer"
        >
          RSPCA
        </a>{" "}
        ·{" "}
        <a
          href="https://pmc.ncbi.nlm.nih.gov/articles/PMC5199004/"
          target="_blank"
          rel="noreferrer"
        >
          výskum hracej úklony
        </a>{" "}
        ·{" "}
        <a href="https://animalfacs.github.io/DogFACS/" target="_blank" rel="noreferrer">
          DogFACS
        </a>{" "}
        · Yin &amp; McCowan (2004), Animal Behaviour 68:343–355 · Morton (1977),
        motivačno-štrukturálne pravidlá · Beerda a kol. (1998), stresové signály · Quaranta a kol.
        (2007), asymetria vrtenia chvostom (automaticky ju nemeriame)
      </p>
    </section>
  );
}
