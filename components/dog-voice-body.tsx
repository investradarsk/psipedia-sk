"use client";
import { useEffect, useRef, useState } from "react";
import { contextFromNote, type Context, type VocalEvent } from "@/lib/dog-voice-lab";
import {
  bodySignals,
  interpretBody,
  summarizeBodyScene,
  summarizeSurroundings,
  sceneNames,
  type BodySignal,
} from "@/lib/dog-voice-body";
import { inspectBodyMedia, type BodyFrame } from "@/lib/dog-voice-body-client";
import { landmarkNames, postureLabels, skeleton } from "@/lib/dog-voice-anatomy-client";
import styles from "./dog-voice-body.module.css";

export function DogVoiceBody({
  sharedFile,
  sharedOffset = 0,
  sharedDuration = 30,
  sharedContext = "",
  sharedContextKey = "unknown",
  sharedReady = false,
  sharedVocalEvents = [],
  onSharedSignalsChange,
  sharedBreed = "",
}: {
  sharedFile?: File | null;
  sharedOffset?: number;
  sharedDuration?: number;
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
  const [media, setMedia] = useState<{ url: string; video: boolean } | null>(null);
  const [frames, setFrames] = useState<BodyFrame[]>([]);
  const [at, setAt] = useState(0);
  const [duration, setDuration] = useState(0);
  const [offset, setOffset] = useState(0);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [contextDraft, setContext] = useState<string | null>(null);
  const [signalsByDog, setSignalsByDog] = useState<Record<number, BodySignal[]>>({});
  const [selectedDog, setSelectedDog] = useState(1);
  const [breedDraft, setBreedDraft] = useState("");
  const signals = signalsByDog[selectedDog] ?? [];
  const [done, setDone] = useState(false);
  const [isShared, setIsShared] = useState(false);
  const breed = isShared ? sharedBreed : breedDraft;
  const context = contextDraft ?? (isShared ? sharedContext : "");
  const autoStarted = useRef(false);
  const wasShared = useRef(false);
  useEffect(() => {
    if (!sharedFile) {
      if (wasShared.current) {
        abort.current?.abort();
        if (url.current) URL.revokeObjectURL(url.current);
        url.current = null;
        setMedia(null);
        setReady(false);
        setFrames([]);
        setDone(false);
        setBusy(false);
        setError("");
        setSignalsByDog({});
        setSelectedDog(1);
        setContext(null);
        setIsShared(false);
        wasShared.current = false;
      }
      return;
    }
    wasShared.current = true;
    abort.current?.abort();
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = URL.createObjectURL(sharedFile);
    setMedia({ url: url.current, video: true });
    setIsShared(true);
    setOffset(sharedOffset);
    setAt(sharedOffset);
    setReady(false);
    setFrames([]);
    setDone(false);
    setSignalsByDog({});
    setSelectedDog(1);
    setContext(null);
    setError("");
    setBusy(false);
    autoStarted.current = false;
  }, [sharedFile, sharedOffset, sharedDuration]);
  useEffect(
    () => () => {
      abort.current?.abort();
      if (url.current) URL.revokeObjectURL(url.current);
    },
    [],
  );
  const frame =
    frames.length &&
    (!media?.video || (at >= frames[0].at && at <= frames[frames.length - 1].at + 0.5))
      ? frames.reduce((best, f) => (Math.abs(f.at - at) < Math.abs(best.at - at) ? f : best))
      : undefined;
  const interpretation = interpretBody(signals, breed);
  const contextKey =
    isShared && contextDraft === null ? sharedContextKey : contextFromNote(context);
  const scene = summarizeBodyScene(frames, contextKey);
  const surroundings = summarizeSurroundings(frames, isShared ? sharedVocalEvents : [], isShared ? sharedOffset : offset);
  const contextComplete = contextKey !== "unknown" && context.trim().length >= 12;
  useEffect(() => {
    const singleDog =
      frames.some((frame) => frame.dogs.length === 1) &&
      frames.every((frame) => frame.dogs.length <= 1);
    onSharedSignalsChange?.(isShared && sharedReady && singleDog ? (signalsByDog[1] ?? []) : []);
  }, [isShared, sharedReady, frames, signalsByDog, onSharedSignalsChange]);
  const contextLabel = {
    unknown: "Nejednoznačný",
    play: "Hra",
    alert: "Reakcia na podnet",
    attention: "Sociálny kontakt",
    distance: "Potreba odstupu",
    alone: "Odlúčenie",
  }[contextKey];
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
        isShared ? sharedDuration : 30,
      );
      if (!controller.signal.aborted) setFrames(result);
    } catch {
      if (!controller.signal.aborted)
        setError(
          "Automatické rozpoznávanie obrazu nie je dostupné. Záber môžete posúdiť podľa viditeľných znakov nižšie.",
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
  useEffect(() => {
    if (isShared && sharedReady && ready && !busy && !autoStarted.current) {
      autoStarted.current = true;
      void run();
    }
    // Start exactly once for each shared clip; uploading a different clip resets it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isShared, sharedReady, ready, busy]);
  return (
    <section className={styles.panel} aria-labelledby="body-lab-title">
      <h2 id="body-lab-title">2. Čo hovorí reč tela psa</h2>
      <p>
        Fotografia alebo video, aj bez štekotu. Vyhodnotíme anatomické body, odhad viditeľného
        postoja a jeho zmeny. Pri nejasnom alebo zakrytom zábere označíme len body s dostatočnou
        oporou. Samotný postoj nepreukazuje emóciu ani zámer.
      </p>
      {isShared && (
        <p role="status">Používame video z analýzy Psí hlas. Netreba ho nahrávať znova.</p>
      )}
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
            setIsShared(false);
            wasShared.current = false;
            setContext(null);
            autoStarted.current = false;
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
                  if (isShared) e.currentTarget.currentTime = offset;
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
            {!busy && frame?.scene?.filter(item => item.kind !== "large-animal" || frames.filter(f => f.scene?.some(o => o.kind === "large-animal")).length >= 2).map((item, index) => (
              <div className={styles.surroundingDetection} key={item.kind + index}
                style={{left: `${item.box.x * 100}%`, top: `${item.box.y * 100}%`, width: `${item.box.w * 100}%`, height: `${item.box.h * 100}%`}}>
                <span>{sceneNames[item.kind]}</span>
              </div>
            ))}
            {!busy && frame?.dogs.some((dog) => dog.anatomy?.points.length) && (
              <svg
                className={styles.skeleton}
                viewBox="0 0 1000 1000"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                {frame.dogs.map((dog, i) => {
                  const pts = new Map(dog.anatomy?.points.map((p) => [p.id, p]));
                  return (
                    <g key={i}>
                      {skeleton.map(([a, b]) => {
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
                      {dog.anatomy?.points.map((p) => (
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
            )}
          </div>
          {ready && (
            <button className={styles.primary} onClick={run} disabled={busy}>
              {busy ? `Analýza obrazu · ${progress} %` : "Analyzovať reč tela"}
            </button>
          )}
          {!contextComplete && (
            <small>
              Opis situácie pomôže spresniť vyhodnotenie, ale nie je potrebný na rozpoznanie psov.
            </small>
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
            Najvyšší počet v analyzovanom úseku: {Math.max(...frames.map((f) => f.dogs.length))}.
            Počet nie je presný, najmä pri prekrytí psov. Neurčuje, či ide o hru alebo konflikt.
          </p>
          {frames.length > 1 && (
            <p>
              Najmenej dva psy sa podarilo zachytiť na{" "}
              {frames.filter((f) => f.dogs.length >= 2).length} z {frames.length} vzorkovaných
              snímok. Pri hre sledujte prestávky, striedanie rolí a ochotu oboch pokračovať.
            </p>
          )}
          {frame?.dogs.map((dog, i) => (
            <div className={styles.anatomyCard} key={i}>
              <strong>
                Pes {i + 1} ·{" "}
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
              <small>
                Skóre detekcie psa {Math.round(dog.score * 100)} %; nejde o istotu postoja alebo
                emócie.
              </small>
            </div>
          ))}
        </div>
      )}
      {done && (
        <div className={styles.result} aria-live="polite">
          <small>Čo sa pes môže snažiť komunikovať? Automatické pozorovania a kontext.</small>
          <h3>{error ? "Automatické vyhodnotenie nie je dostupné" : scene.title}</h3>
          <p>{error ? "Skúste iný záber alebo doplňte viditeľné znaky nižšie." : scene.detail}</p>
          {!error && <section aria-label="Celá situácia">
            <h4>Celá situácia: {surroundings.title}</h4>
            <p>{surroundings.detail}</p>
            {surroundings.evidence.map(item => <p key={item}>{item}</p>)}
          </section>}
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
      <label className={styles.context}>
        Čo sa dialo približne 10 sekúnd pred záznamom? (nepovinné)
        <textarea
          value={context}
          onChange={(e) => setContext(e.target.value)}
          maxLength={1000}
          placeholder="Napríklad: dva psy sa stretli na lúke, jeden priniesol loptičku a druhý sa približoval…"
        />
        <small>
          {contextComplete
            ? `Kontext odhadnutý iba z opisu: ${contextLabel}. Nepotvrdzuje pozorované správanie.`
            : "Kontext môžete doplniť po analýze; bez neho sa význam správania nemusí dať určiť."}
        </small>
      </label>
      {!isShared && (
        <label className={styles.context}>
          Plemeno alebo typ psa (na správne čítanie uší, chvosta a hlasu)
          <input
            value={breedDraft}
            maxLength={100}
            onChange={(e) => setBreedDraft(e.target.value)}
            placeholder="Napríklad mops, špic, kokeršpaniel"
          />
        </label>
      )}
      {breed && <p>Plemeno použité pri interpretácii: {breed}.</p>}
      <label className={styles.context}>
        Signály označujem pre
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
        <legend>Voliteľné spresnenie: čo na psovi {selectedDog} pozorujete?</legend>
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
      {signals.length > 0 && (
        <div className={styles.result} aria-live="polite">
          <small>Spresnenie reči tela psa {selectedDog} podľa vašich pozorovaní</small>
          <h3>{interpretation.title}</h3>
          <p>{interpretation.detail}</p>
          <p>
            <strong>Istota:</strong> {interpretation.confidence}. <strong>Alternatíva:</strong>{" "}
            {interpretation.alternative}
          </p>
          {interpretation.evidence.map((item) => (
            <p key={item}>{item}</p>
          ))}
          <small>
            Nie je to doslovný preklad psa ani odborné posúdenie rizika. Záznam a doplnený kontext
            ostávajú v zariadení.
          </small>
        </div>
      )}
      {Object.entries(signalsByDog).some(([, value]) => value.length > 0) && (
        <div className={styles.result} aria-live="polite">
          <h3>Reč tela podľa jednotlivých psov</h3>
          {Object.entries(signalsByDog)
            .filter(([, value]) => value.length > 0)
            .map(([dog, value]) => {
              const result = interpretBody(value, breed);
              return (
                <p key={dog}>
                  <strong>Pes {dog}:</strong> {result.title} (istota {result.confidence}).{" "}
                  {result.detail}
                </p>
              );
            })}
        </div>
      )}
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
