"use client";

import { useEffect, useRef, useState } from "react";
import {
  analyzeAudio,
  analyzeFrames,
  type SoundAnalysis,
  type VideoFrame,
} from "@/lib/dog-voice-analysis-client";
import {
  buildSubtitleFile,
  captionEnd,
  contextFromNote,
  dogVoiceMediaKind,
  contextIsComplete,
  CLIP_LIMIT_BYTES,
  CLIP_LIMIT_SECONDS,
  selectClipWindow,
  mergeVocalWindows,
  roiAround,
  timeLabel,
  vocalNames,
  type Box,
  type Context,
} from "@/lib/dog-voice-lab";
import styles from "./admin-dog-voice-lab.module.css";
import { combineDogCommunication, type BodySignal } from "@/lib/dog-voice-body";
import { inspectBodyMedia, type BodyFrame } from "@/lib/dog-voice-body-client";
import {
  alignMuzzle,
  closestBodyFrame,
  describeMoment,
  interpretMoment,
} from "@/lib/dog-voice-timeline";
import { bodySignals } from "@/lib/dog-voice-body";
import { DogSkeleton, DogVoiceBody } from "./dog-voice-body";
import { exportDogVideo } from "@/lib/dog-voice-export-client";
import { buildFeedbackRecord, emptyFeedback, type FeedbackProfile } from "@/lib/dog-voice-feedback";
import { DeleteContribution, DogProfileFields, FeedbackPanel } from "./dog-voice-feedback-panel";

const contexts: [Context, string][] = [
  ["unknown", "Podľa opisu / neznámy"],
  ["play", "Hra"],
  ["alert", "Reakcia na podnet"],
  ["attention", "Vyhľadáva kontakt"],
  ["distance", "Žiada odstup / nepohoda"],
  ["alone", "Odlúčenie / sám doma"],
];

export function AdminDogVoiceLab({
  publicBeta = false,
  breeds = [],
  includeBody = false,
}: {
  publicBeta?: boolean;
  includeBody?: boolean;
  breeds?: { id: number; name: string }[];
} = {}) {
  const video = useRef<HTMLVideoElement>(null);
  const audioPlayer = useRef<HTMLAudioElement>(null);
  const player = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (!expanded) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExpanded(false);
    };
    const close = () => {
      if (!document.fullscreenElement) setExpanded(false);
    };
    document.addEventListener("keydown", escape);
    document.addEventListener("fullscreenchange", close);
    return () => {
      document.removeEventListener("keydown", escape);
      document.removeEventListener("fullscreenchange", close);
    };
  }, [expanded]);
  async function toggleFullscreen() {
    if (expanded) {
      if (document.fullscreenElement === player.current)
        await document.exitFullscreen().catch(() => {});
      setExpanded(false);
      return;
    }
    setExpanded(true);
    // Keep overlays and playback controls; CSS viewport mode covers iOS too.
    if (player.current?.requestFullscreen) {
      try {
        await player.current.requestFullscreen();
      } catch {
        /* viewport fallback */
      }
    }
  }
  const mouthPreview = useRef<HTMLCanvasElement>(null);
  const job = useRef<AbortController | null>(null);
  const urlRef = useRef<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const isAudio = file ? dogVoiceMediaKind(file) === "audio" : false;
  const mediaElement = () => (isAudio ? audioPlayer.current : video.current);
  const [url, setUrl] = useState<string | null>(null);
  const [sourceDuration, setSourceDuration] = useState(0);
  const [clipStart, setClipStart] = useState(0);
  const [clipLength, setClipLength] = useState(CLIP_LIMIT_SECONDS);
  const { start: offset, duration } = selectClipWindow(sourceDuration, clipStart, clipLength);
  const [aspect, setAspect] = useState(16 / 9);
  const [time, setTime] = useState(0);
  const [selectedContext, setContext] = useState<Context>("unknown");
  const [situation, setSituation] = useState("");
  const [profile, setProfile] = useState<FeedbackProfile>({ ...emptyFeedback });
  const [feedbackKey, setFeedbackKey] = useState(0);
  function changeProfile<K extends keyof FeedbackProfile>(key: K, value: FeedbackProfile[K]) {
    setProfile((previous) => ({ ...previous, [key]: value }));
  }
  const descriptions = [profile.before, situation, profile.after]
    .map(contextFromNote)
    .filter((value) => value !== "unknown");
  const suggestedContext = new Set(descriptions).size === 1 ? descriptions[0] : "unknown";
  const context = selectedContext === "unknown" ? suggestedContext : selectedContext;
  const contextComplete = contextIsComplete(context, situation, profile.before);
  const breedName =
    profile.breed || breeds.find((breed) => String(breed.id) === profile.breedId)?.name || "";
  const [seed, setSeed] = useState<{ box: Box; at: number } | null>(null);
  const [rawFrames, setFrames] = useState<VideoFrame[]>([]);
  const [dogDetectionAvailable, setDogDetectionAvailable] = useState<boolean | null>(null);
  const [visionError, setVisionError] = useState("");
  const [sounds, setSounds] = useState<SoundAnalysis | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [audioError, setAudioError] = useState("");
  const [done, setDone] = useState(false);
  const [creative, setCreative] = useState(true);
  const [bodyFrames, setBodyFrames] = useState<BodyFrame[]>([]);
  const [momentCues, setMomentCues] = useState<Record<number, BodySignal[]>>({});
  const [showPose, setShowPose] = useState(true);
  const [bodyCues, setBodyCues] = useState<BodySignal[]>([]);
  const [dogAssignments, setDogAssignments] = useState<string[]>([]);
  useEffect(
    () => () => {
      job.current?.abort();
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    [],
  );
  const events = mergeVocalWindows(sounds?.windows ?? []);
  const frames =
    !seed && bodyFrames.length
      ? rawFrames.map((f) => alignMuzzle(f, closestBodyFrame(bodyFrames, f.at + offset)))
      : rawFrames;
  const observedDogFrames = frames.filter((f) => f.dog).length;
  const observedMuzzleFrames = frames.filter((f) => f.muzzle).length;
  const detectedSeconds = events.reduce((sum, event) => sum + event.end - event.start, 0);
  const communication = combineDogCommunication(
    events,
    context,
    bodyCues,
    !isAudio && observedDogFrames > 0,
  );

  const activeIndex = events.findIndex(
    (e, i) => e.start <= time && time < captionEnd(events, i, duration),
  );
  const active = events[activeIndex];
  const moments = events.map((event, i) =>
    interpretMoment(event, context, {
      events,
      breed: breedName,
      dogLabel: dogAssignments[i] || undefined,
      offset,
      frames: bodyFrames,
      signals: momentCues[i],
    }),
  );
  const activeResult = moments[activeIndex];
  const subtitle = activeResult;
  const pose = closestBodyFrame(bodyFrames, time + offset);
  const currentBody = describeMoment(bodyFrames, time + offset, time + offset).detail;
  const frame = frames[Math.min(frames.length - 1, Math.max(0, Math.floor(time * 4)))];
  const muzzle = done
    ? !seed && bodyFrames.length && frame
      ? alignMuzzle(frame, pose).muzzle
      : frame?.muzzle
    : seed?.box;
  const dog = bodyFrames.length ? pose?.dogs[0]?.box : frame?.dog;
  const sounding = active && time < active.end ? active : undefined;
  const activeWindow = sounds?.windows.find((w) => w.start <= time && time < w.end);
  const amplitude = sounds?.wave ?? [];
  const maxAmplitude = Math.max(0.015, ...amplitude);
  useEffect(() => {
    const canvas = mouthPreview.current;
    const el = video.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    function draw() {
      if (!canvas || !ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (!el || !muzzle || el.readyState < 2 || el.seeking) return;
      const sx = muzzle.x * el.videoWidth,
        sy = muzzle.y * el.videoHeight;
      const sw = muzzle.w * el.videoWidth,
        sh = muzzle.h * el.videoHeight;
      if (!sw || !sh) return;
      const scale = Math.min(canvas.width / sw, canvas.height / sh);
      const w = sw * scale,
        h = sh * scale;
      ctx.drawImage(el, sx, sy, sw, sh, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
    }
    draw();
    el?.addEventListener("seeked", draw);
    el?.addEventListener("loadeddata", draw);
    return () => {
      el?.removeEventListener("seeked", draw);
      el?.removeEventListener("loadeddata", draw);
    };
  }, [muzzle, time, url]);

  function chooseFile(next?: File) {
    job.current?.abort();
    job.current = null;
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
    setUrl(null);
    setFile(null);
    setSourceDuration(0);
    setClipStart(0);
    setClipLength(CLIP_LIMIT_SECONDS);
    setTime(0);
    setSeed(null);
    setBodyCues([]);
    setSituation("");
    setProfile({ ...emptyFeedback });
    setFeedbackKey((key) => key + 1);
    setContext("unknown");
    setFrames([]);
    setDogDetectionAvailable(null);
    setVisionError("");
    setSounds(null);
    setDogAssignments([]);
    setBodyFrames([]);
    setMomentCues({});
    setProgress(null);
    setError("");
    setAudioError("");
    setDone(false);
    setExpanded(false);
    if (!next) return;
    if (next.size > CLIP_LIMIT_BYTES || !next.size) {
      setError("Vyberte neprázdne video alebo audio do 500 MB.");
      return;
    }
    if (!dogVoiceMediaKind(next)) {
      setError("Vyberte podporované video alebo zvukový súbor.");
      return;
    }
    const link = URL.createObjectURL(next);
    urlRef.current = link;
    setUrl(link);
    setFile(next);
  }
  function changeWindow(start: number, length: number) {
    if (progress) return;
    const next = selectClipWindow(sourceDuration, start, length);
    setClipStart(next.start);
    setClipLength(next.duration);
    const el = mediaElement();
    if (el) {
      el.pause();
      el.currentTime = next.start;
    }
    setTime(0);
    setSeed(null);
    setBodyCues([]);
    setFrames([]);
    setDogDetectionAvailable(null);
    setVisionError("");
    setAudioError("");
    setError("");
    setSounds(null);
    setDogAssignments([]);
    setBodyFrames([]);
    setMomentCues({});
    setDone(false);
    setFeedbackKey((key) => key + 1);
  }
  function updatePlayback(el: HTMLMediaElement) {
    if (!progress && el.currentTime >= offset + duration && duration > 0) {
      el.pause();
      if (el.currentTime > offset + duration + 0.02) el.currentTime = offset + duration;
    }
    setTime(Math.max(0, Math.min(duration, el.currentTime - offset)));
  }
  async function run(forcePlayback = false, correctedSeed = seed, visualOnly = false) {
    const el = mediaElement();
    if (!el || !file || !duration || duration > CLIP_LIMIT_SECONDS || progress) return;
    el.pause();
    const controller = new AbortController();
    job.current = controller;
    setError("");
    if (!visualOnly) setAudioError("");
    setFrames([]);
    setDogDetectionAvailable(null);
    setVisionError("");
    if (!visualOnly) {
      setSounds(null);
      setDogAssignments([]);
      setBodyFrames([]);
      setMomentCues({});
    }
    setDone(false);
    setFeedbackKey((key) => key + 1);
    setProgress(visualOnly ? "Aktualizujem sledovanie papule…" : "Pripravujem analýzu zvuku…");
    let soundTimes: number[] = [];
    let firstSoundAt = visualOnly ? time : 0;
    try {
      if (!visualOnly)
        try {
          const audio = await analyzeAudio(
            file,
            duration,
            controller.signal,
            forcePlayback,
            (mode) => {
              setProgress(
                mode === "playback"
                  ? "Získavam zvuk pri tichom prehrávaní (môže trvať dĺžku úseku)…"
                  : "Pripravujem analýzu zvuku…",
              );
            },
            offset,
            sourceDuration,
          );
          if (controller.signal.aborted) return;
          setSounds(audio);
          const detected = mergeVocalWindows(audio.windows);
          soundTimes = detected.map((e) => (e.start + e.end) / 2);
          const firstSound = detected[0];
          firstSoundAt = firstSound ? Math.min(firstSound.end - 0.001, firstSound.start + 0.02) : 0;
          // Show the already-available sound result during visual inference.
          setTime(firstSoundAt);
        } catch (e) {
          if (controller.signal.aborted) return;
          setAudioError(e instanceof Error ? e.message : "Zvuk nie je dostupný.");
        }
      if (isAudio || !(el instanceof HTMLVideoElement)) {
        if (!controller.signal.aborted) {
          setDone(true);
          el.currentTime = offset + firstSoundAt;
          setTime(firstSoundAt);
        }
        return;
      }
      setProgress(visualOnly ? "Aktualizujem sledovanie papule…" : "Načítavam detektor psa…");
      try {
        const visual = await analyzeFrames(
          el,
          duration,
          correctedSeed,
          controller.signal,
          (p) =>
            setProgress(
              (visualOnly ? "Aktualizujem sledovanie papule" : "Analyzujem obraz") +
                " · " +
                p +
                " %",
            ),
          offset,
        );
        if (controller.signal.aborted) return;
        setFrames(visual.frames);
        setDogDetectionAvailable(visual.dogDetectionAvailable);
        if (!visual.dogDetectionAvailable) {
          setVisionError(
            "Automatická detekcia psa nie je v tomto prehliadači dostupná. Zvuk a ručne označená oblasť videa sa vyhodnocujú nezávisle.",
          );
        }
      } catch {
        if (controller.signal.aborted) return;
        setVisionError("Sledovanie papule zlyhalo. Pokračujem rozborom tela.");
        setDogDetectionAvailable(false);
      }
      if (includeBody && !visualOnly) {
        try {
          setProgress("Vyhodnocujem postoj a pohyb…");
          const samples = await inspectBodyMedia(
            el,
            controller.signal,
            (p) => setProgress("Postoj a pohyb · " + p + " %"),
            offset,
            duration,
            soundTimes,
          );
          if (controller.signal.aborted) return;
          setBodyFrames(samples);
        } catch {
          if (controller.signal.aborted) return;
          setVisionError((previous) =>
            [previous, "Rozbor tela sa nepodaril. Dostupné titulky zostávajú v prehrávači."]
              .filter(Boolean)
              .join(" "),
          );
        }
      }
      setDone(true);
      el.currentTime = offset + firstSoundAt;
      setTime(firstSoundAt);
    } catch {
      if (!controller.signal.aborted) {
        setVisionError(
          "Obraz sa nepodarilo spracovať. Zvukové výsledky, ak sú dostupné, zostali zachované.",
        );
        setDogDetectionAvailable(false);
        setDone(true);
        el.currentTime = offset + firstSoundAt;
        setTime(firstSoundAt);
      }
    } finally {
      if (job.current === controller) {
        job.current = null;
        setProgress(null);
      }
    }
  }
  function download() {
    const blob = new Blob([buildSubtitleFile(events, context, dogAssignments, moments, duration)], {
      type: "text/plain;charset=utf-8",
    });
    const link = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = link;
    anchor.download = "psipedia-psi-hlas.srt";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(link), 1000);
  }
  async function exportVideo() {
    if (!file || !done || progress) return;
    const controller = new AbortController();
    job.current = controller;
    setError("");
    video.current?.pause();
    setProgress("Pripravujem výstupné video…");
    try {
      const result = await exportDogVideo(
        file,
        duration,
        frames,
        sounds,
        events,
        context,
        creative,
        controller.signal,
        (p) => setProgress("Exportujem video · " + p + " %"),
        offset,
        dogAssignments,
        moments,
      );
      if (controller.signal.aborted) return;
      const link = URL.createObjectURL(result.blob);
      const a = document.createElement("a");
      a.href = link;
      a.download = "psipedia-psi-hlas." + result.extension;
      a.click();
      setTimeout(() => URL.revokeObjectURL(link), 1000);
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Export zlyhal.");
    } finally {
      if (job.current === controller) {
        job.current = null;
        setProgress(null);
      }
    }
  }
  function position(box: Box) {
    return {
      left: box.x * 100 + "%",
      top: box.y * 100 + "%",
      width: box.w * 100 + "%",
      height: box.h * 100 + "%",
    };
  }
  return (
    <section className={styles.lab} aria-label="Experiment Psí hlas">
      <div className={styles.top}>
        <div>
          <span className={styles.eyebrow}>PSIPEDIA.SK / PSÍ HLAS</span>
          <h2>Čo nám pes naznačuje?</h2>
          <p>
            Na jednej časovej osi uvidíte, čo počuť a ako pes drží telo. Titulky ponúkajú možný
            význam prejavu.
          </p>
        </div>
        <span className={styles.badge}>{publicBeta ? "Beta verzia" : "Správa experimentu"}</span>
      </div>
      <div className={styles.controls}>
        <label className={styles.upload}>
          1. Vyberte video alebo zvuk
          <input
            type="file"
            accept="video/*,audio/*,.mov,.mp4,.webm,.mp3,.m4a,.wav,.aac,.ogg,.opus,.flac"
            disabled={!!progress}
            onChange={(e) => chooseFile(e.target.files?.[0])}
          />
          <small>
            MP4, MOV, WebM, MP3, M4A, WAV · do 500 MB. Úsek do 30 sekúnd. Záznam zostáva v
            prehliadači.
          </small>
        </label>
        <label>
          2. Kontext situácie (nepovinné)
          <select value={selectedContext} onChange={(e) => setContext(e.target.value as Context)}>
            {contexts.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <small>
            Vyberte kategóriu alebo ju opíšte nižšie. Bez kontextu zvuk stále rozpoznáme, ale zámer
            nemusí byť určiteľný.
          </small>
        </label>
        <label className={styles.situation}>
          Čo sa dialo približne 10 sekúnd pred zvukom? (nepovinné)
          <textarea
            maxLength={500}
            rows={3}
            value={situation}
            disabled={!!progress}
            placeholder="Napríklad: Neo bol pri dverách, zazvonil zvonček, prišla návšteva a pozeral sa na dvere."
            onChange={(e) => setSituation(e.target.value)}
          />
          <small>
            {!contextComplete
              ? "Opis situácie môžete doplniť aj po analýze a spresniť tak interpretáciu."
              : "Použitý kontext: " +
                contexts.find(([value]) => value === context)?.[1] +
                (selectedContext === "unknown" ? " (odhad z opisu)." : " (váš výber).")}
          </small>
        </label>
        {sourceDuration > CLIP_LIMIT_SECONDS && (
          <section className={styles.profileFields} aria-label="Výber časového úseku">
            <h3>Vyberte úsek záznamu na analýzu</h3>
            <p>
              Celý záznam: {timeLabel(sourceDuration)} · Vybraný úsek: {timeLabel(offset)} –{" "}
              {timeLabel(offset + duration)}
            </p>
            <div className={styles.feedbackGrid}>
              <label>
                Začiatok úseku ({timeLabel(offset)})
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, sourceDuration - 1)}
                  step={0.1}
                  aria-label="Začiatok úseku"
                  value={offset}
                  disabled={!!progress}
                  onChange={(e) => changeWindow(Number(e.target.value), clipLength)}
                />
              </label>
              <label>
                Dĺžka úseku ({duration.toFixed(1)} s)
                <input
                  type="range"
                  min={Math.min(1, sourceDuration - offset)}
                  max={Math.min(CLIP_LIMIT_SECONDS, sourceDuration - offset)}
                  step={0.1}
                  aria-label="Dĺžka úseku"
                  value={duration}
                  disabled={!!progress}
                  onChange={(e) => changeWindow(offset, Number(e.target.value))}
                />
              </label>
            </div>
            <small>
              Analýza aj export budú obsahovať iba vybranú časť. Záznam sa nikam neodosiela.
            </small>
          </section>
        )}
        <DogProfileFields
          profile={profile}
          change={changeProfile}
          disabled={!!progress}
          breeds={breeds}
        />
        <div className={styles.actions}>
          <button
            type="button"
            disabled={!duration || duration > CLIP_LIMIT_SECONDS || !!progress}
            onClick={() => run()}
          >
            Spustiť analýzu
          </button>
          {progress && (
            <button
              type="button"
              className={styles.secondary}
              onClick={() => {
                job.current?.abort();
                setProgress("Ukončujem…");
              }}
            >
              Zrušiť
            </button>
          )}
          <label className={styles.toggle}>
            <input
              type="checkbox"
              checked={creative}
              onChange={(e) => setCreative(e.target.checked)}
            />{" "}
            Titulky s odhadom významu
          </label>
        </div>
      </div>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {visionError && (
        <p role="status" className={styles.error}>
          {visionError}
        </p>
      )}
      {audioError && (
        <p role="status" className={styles.error}>
          {audioError} {!isAudio && "Obraz sa vyhodnocuje samostatne."}
          {!progress && (
            <button className={styles.secondary} type="button" onClick={() => run(true)}>
              Skúsiť zvuk pri prehrávaní
            </button>
          )}
        </p>
      )}
      {progress && (
        <p role="status" className={styles.status}>
          {progress}
        </p>
      )}
      <div className={styles.console}>
        <div className={styles.monitor}>
          <header>
            <span>● {isAudio ? "AUDIO" : "VIDEO"} / PSÍ HLAS</span>
            <span>
              {timeLabel(time)} / {timeLabel(duration)}
            </span>
          </header>
          {url ? (
            <div ref={player} className={expanded ? styles.expandedPlayer : styles.player}>
              {isAudio ? (
                <div className={styles.audioOnly}>
                  <audio
                    ref={audioPlayer}
                    src={url}
                    preload="metadata"
                    onTimeUpdate={(e) => updatePlayback(e.currentTarget)}
                    onSeeked={(e) => updatePlayback(e.currentTarget)}
                    onLoadedMetadata={(e) => {
                      const d = e.currentTarget.duration;
                      if (!Number.isFinite(d) || d <= 0) {
                        setError("Dĺžku zvuku sa nepodarilo určiť.");
                        setSourceDuration(0);
                      } else setSourceDuration(d);
                    }}
                    onError={() => setError("Prehliadač tento formát zvuku neprehrá.")}
                  />
                  <strong>Samostatná zvuková stopa</strong>
                  <span>{file?.name}</span>
                  <small>Bez obrazu sa reč tela nevyhodnocuje.</small>
                  {subtitle && creative && <strong aria-live="polite">{subtitle.caption}</strong>}
                </div>
              ) : (
                <div
                  className={styles.videoFrame}
                  style={
                    expanded
                      ? { width: `min(100%, calc((100dvh - 100px) * ${aspect}))` }
                      : { maxWidth: aspect < 1 ? 420 : "100%" }
                  }
                >
                  <video
                    ref={video}
                    src={url}
                    playsInline
                    preload="metadata"
                    onTimeUpdate={(e) => updatePlayback(e.currentTarget)}
                    onSeeked={(e) => updatePlayback(e.currentTarget)}
                    onLoadedMetadata={(e) => {
                      const d = e.currentTarget.duration;
                      if (e.currentTarget.videoHeight)
                        setAspect(e.currentTarget.videoWidth / e.currentTarget.videoHeight);
                      if (!Number.isFinite(d) || d <= 0) {
                        setError("Dĺžku videa sa nepodarilo určiť.");
                        setSourceDuration(0);
                      } else setSourceDuration(d);
                    }}
                    onError={() => setError("Prehliadač tento formát videa neprehrá.")}
                  />
                  {showPose && pose && !progress && <DogSkeleton frame={pose} />}
                  {dog && (
                    <span className={styles.dogBox} style={position(dog)}>
                      PES
                    </span>
                  )}
                  {muzzle && (
                    <span className={styles.muzzleBox} style={position(muzzle)}>
                      {!seed ? (bodyFrames.length ? "NOS" : "NÁVRH OBLASTI") : "PAPUĽA"}
                    </span>
                  )}
                  {!progress && (
                    <button
                      type="button"
                      aria-label="Označiť oblasť papule kliknutím do obrazu"
                      className={styles.markLayer}
                      onClick={(e) => {
                        const bounds = e.currentTarget.getBoundingClientRect();
                        video.current?.pause();
                        const corrected = {
                          box: roiAround(
                            (e.clientX - bounds.left) / bounds.width,
                            (e.clientY - bounds.top) / bounds.height,
                          ),
                          at: Math.max(0, (video.current?.currentTime ?? offset) - offset),
                        };
                        setSeed(corrected);
                        if (done || sounds) {
                          void run(false, corrected, true);
                        } else {
                          setDone(false);
                          setFrames([]);
                          setDogDetectionAvailable(null);
                          setVisionError("");
                        }
                      }}
                    />
                  )}
                  {subtitle && creative && (
                    <div className={styles.subtitle}>
                      <small>
                        INTERPRETÁCIA PSIPEDIA · ISTOTA {subtitle.confidence.toUpperCase()}
                      </small>
                      <strong>{subtitle.caption}</strong>
                      {subtitle.body && <span>{subtitle.body}</span>}
                    </div>
                  )}
                </div>
              )}
              <div className={styles.playback}>
                <button
                  type="button"
                  disabled={!!progress}
                  onClick={() => {
                    const el = mediaElement();
                    if (el) {
                      if (el.paused) {
                        if (el.currentTime < offset || el.currentTime >= offset + duration - 0.02) {
                          el.currentTime = offset;
                        }
                        void el.play();
                      } else el.pause();
                    }
                  }}
                >
                  Prehrať / pauza
                </button>
                <input
                  type="range"
                  min={0}
                  max={Math.max(duration, 0.01)}
                  step={0.05}
                  aria-label={isAudio ? "Čas zvuku" : "Čas videa"}
                  value={Math.min(time, duration)}
                  disabled={!!progress}
                  onChange={(e) => {
                    const el = mediaElement();
                    if (el) el.currentTime = offset + Number(e.target.value);
                    setTime(Number(e.target.value));
                  }}
                />
                <span>{timeLabel(time)}</span>
                {!isAudio && (
                  <button
                    type="button"
                    disabled={!!progress && !expanded}
                    onClick={() => void toggleFullscreen()}
                  >
                    {expanded ? "Zavrieť celú obrazovku" : "Celá obrazovka"}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className={styles.placeholder}>
              <span>◉</span>
              <strong>Nahrajte video alebo zvuk svojho psa</strong>
              <small>Po analýze sa zobrazí rámovanie psa, časové titulky a zvukové udalosti.</small>
            </div>
          )}
          <p className={styles.hint}>
            {isAudio
              ? "Zvukové udalosti uvidíte v časovej osi. Pre reč tela použite video alebo fotografiu."
              : seed
                ? "Papuľa označená ručne. Ak už analýza prebehla, oprava automaticky prepočíta obraz bez opakovania zvuku."
                : "Pri dobre viditeľnej hlave systém navrhne oblasť papule. Ak netrafí papuľu, kliknite na ňu. Pred prvou analýzou je označenie voliteľné."}
          </p>
        </div>
        <div className={styles.telemetry}>
          <header>
            <span>01 / ZVUKOVÁ STOPA</span>
            <span>
              {sounds?.capture === "playback"
                ? "ZVUK Z PREHRÁVANIA"
                : sounds
                  ? "PSIPEDIA"
                  : "ČAKÁ NA VIDEO"}
            </span>
          </header>
          <div className={styles.wave} aria-label="Nameraná intenzita zvuku">
            {amplitude.length ? (
              amplitude.map((peak, i) => (
                <i
                  key={i}
                  style={{
                    height: Math.max(3, (peak / maxAmplitude) * 100) + "%",
                    opacity: (i / amplitude.length) * duration <= time ? 1 : 0.35,
                  }}
                />
              ))
            ) : (
              <small>Zvuk zatiaľ nebol analyzovaný</small>
            )}
          </div>
          {!isAudio && (
            <div className={styles.mouthPreview}>
              <span>02 / VÝREZ SLEDOVANEJ OBLASTI</span>
              <canvas
                ref={mouthPreview}
                width={280}
                height={110}
                aria-label="Skutočný výrez sledovanej oblasti"
              />
              {!muzzle && <small>Ak sa oblasť nenájde, kliknite na papuľu vo videu.</small>}
            </div>
          )}
          <div className={styles.metrics}>
            <div>
              <small>DRUH ZVUKU</small>
              <strong>{sounding ? vocalNames[sounding.vocal] : "–"}</strong>
            </div>
            <div>
              <small>SKÓRE ZVUKU</small>
              <strong>
                {activeWindow?.vocal ? Math.round(activeWindow.score * 100) + " %" : "–"}
              </strong>
              <small>
                {activeWindow?.vocal && activeWindow.score < 0.35
                  ? "Slabšie rozpoznanie podtypu. "
                  : ""}
                Nie je to istota zámeru.
              </small>
            </div>
            {!isAudio && (
              <div>
                <small>03 / OBLASŤ PAPULE</small>
                <strong>
                  {frame?.automaticRegion && bodyFrames.length
                    ? "Podľa nosa"
                    : frame?.motion != null
                      ? (frame.motion * 100).toFixed(1) + " %"
                      : "–"}
                </strong>
                <small>
                  {muzzle
                    ? frame?.automaticRegion && bodyFrames.length
                      ? "Poloha odhadnutá z bodov hlavy"
                      : "Zmena sledovanej obrazovej oblasti"
                    : "Neoznačená alebo stratená oblasť"}
                </small>
              </div>
            )}
          </div>
          <div className={styles.interpretation}>
            <small>1. Čo pes asi hovorí</small>
            {bodyFrames.length > 0 && (
              <>
                <p>{currentBody}</p>
                <label>
                  <input
                    type="checkbox"
                    checked={showPose}
                    onChange={(e) => setShowPose(e.target.checked)}
                  />{" "}
                  Zobraziť anatomické body
                </label>
              </>
            )}
            <p>
              {active && activeResult
                ? activeResult.caption + " " + activeResult.meaning
                : done && !sounds
                  ? "Zvuk nie je dostupný na vyhodnotenie."
                  : sounds || done
                    ? "V tejto chvíli nebol spoľahlivo rozpoznaný psí zvuk."
                    : "Výsledok sa zobrazí po analýze."}
            </p>
            {activeResult && (
              <small>
                Istota: {activeResult.confidence}. Alternatíva: {activeResult.alternative}
              </small>
            )}
          </div>
        </div>
      </div>
      {(done || sounds) && (
        <div className={styles.results}>
          <div className={styles.resultsTitle}>
            <div>
              <h3>Vyhodnotenie záznamu</h3>
              <span>
                {isAudio
                  ? "Zvuk a uvedený kontext; bez obrazu nevieme hodnotiť reč tela."
                  : "Zvuk, obraz a kontext sa posudzujú oddelene a spájajú sa do interpretácie."}
              </span>
            </div>
          </div>
          {done && (
            <div className={styles.combinedResult} aria-live="polite">
              <small>Spoločné vyhodnotenie komunikácie</small>
              <h4>{communication.title}</h4>
              <p>{communication.detail}</p>
              <ul>
                {communication.evidence.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )}
          <dl className={styles.signalSummary}>
            <div>
              <dt>Psie zvuky</dt>
              <dd>
                {sounds
                  ? events.length + " úsekov · " + detectedSeconds.toFixed(1) + " s"
                  : "Zvuk nedostupný"}
              </dd>
            </div>
            {!isAudio && (
              <>
                <div>
                  <dt>Pes v zábere</dt>
                  <dd>
                    {dogDetectionAvailable === false
                      ? "Detekcia nedostupná"
                      : frames.length
                        ? Math.round((observedDogFrames / frames.length) * 100) +
                          " % analyzovaných snímok"
                        : "Obraz zatiaľ neoverený"}
                  </dd>
                </div>
                <div>
                  <dt>{seed ? "Oblasť papule" : "Automatický návrh oblasti"}</dt>
                  <dd>
                    {observedMuzzleFrames
                      ? Math.round((observedMuzzleFrames / frames.length) * 100) +
                        " % snímok sledovaných"
                      : "Nesledovaná"}
                  </dd>
                </div>
              </>
            )}
            <div>
              <dt>Uvedená situácia</dt>
              <dd>
                {context === "unknown"
                  ? "Kontext nejednoznačný"
                  : contexts.find(([k]) => k === context)?.[1]}
              </dd>
            </div>
          </dl>
          {situation.trim() && (
            <p>
              <strong>Váš opis:</strong> {situation}
            </p>
          )}
          {!isAudio && (
            <p>
              {seed
                ? "Oblasť papule ste označili vy."
                : bodyFrames.length
                  ? "Rámik vychádza z polohy nosa, oka a krku. Otvorenie úst z neho nevieme určiť. Polohu môžete opraviť kliknutím."
                  : "Oblasť navrhnutá podľa pohybu. Polohu môžete opraviť kliknutím."}
            </p>
          )}
          {includeBody && !isAudio && (
            <p>
              <a href="#body-lab-title">2. Čo hovorí reč tela ↓</a>
            </p>
          )}
          <p>
            Percentá obrazu vyjadrujú pokrytie záznamu, percentá zvuku skóre detekcie. Nie je
            dostupné overené percento správnosti interpretácie významu.
          </p>
        </div>
      )}
      {includeBody && (
        <DogVoiceBody
          sharedFile={isAudio ? null : file}
          sharedOffset={offset}
          key={JSON.stringify([url, offset, duration])}
          sharedTime={time}
          sharedFrames={bodyFrames}
          sharedReady={done && !isAudio}
          sharedVocalEvents={events}
          onSharedSignalsChange={setBodyCues}
          sharedBreed={breedName}
          sharedContextKey={context}
          sharedContext={
            situation ||
            (context === "unknown" ? "" : contexts.find(([key]) => key === context)?.[1] || "")
          }
        />
      )}
      <div className={styles.results}>
        <div className={styles.resultsTitle}>
          <div>
            <h3>Časová os zvukov</h3>
            <span>
              {done || sounds ? events.length + " rozpoznaných úsekov" : "Počkajte na analýzu."}
            </span>
          </div>
          <button
            type="button"
            className={styles.secondary}
            disabled={!done || !events.length || !!progress}
            onClick={download}
          >
            Stiahnuť titulky SRT
          </button>
          {!isAudio && (
            <button
              type="button"
              className={styles.secondary}
              disabled={!done || !!progress}
              onClick={exportVideo}
            >
              Exportovať video
            </button>
          )}
        </div>
        {events.length ? (
          <ol>
            {events.map((event, i) => (
              <li key={i}>
                <button
                  type="button"
                  disabled={!!progress}
                  onClick={() => {
                    const el = mediaElement();
                    if (el) el.currentTime = offset + event.start;
                    setTime(event.start);
                  }}
                >
                  {timeLabel(event.start)} – {timeLabel(event.end)}
                </button>
                <div>
                  {(() => {
                    const result = moments[i];
                    return (
                      <>
                        <strong>
                          {dogAssignments[i] ? dogAssignments[i] + " · " : ""}
                          {vocalNames[event.vocal]}
                        </strong>
                        {creative && (
                          <p>
                            <em>Čo pes asi hovorí: „{result.caption}“</em>
                          </p>
                        )}
                        <p>{result.meaning}</p>
                        {!isAudio &&
                          done &&
                          includeBody &&
                          !describeMoment(bodyFrames, offset + event.start, offset + event.end)
                            .multiple && (
                            <details className={styles.moment}>
                              <summary>
                                Spresniť reč tela pri tomto zvuku ({momentCues[i]?.length ?? 0})
                              </summary>
                              <p>
                                Označte len to, čo pri tomto zvuku vidíte. Uši, pysky a celý chvost
                                model automaticky nerozpoznáva.
                              </p>
                              {bodySignals.map(([id, label]) => (
                                <label key={id}>
                                  <input
                                    type="checkbox"
                                    checked={momentCues[i]?.includes(id) ?? false}
                                    onChange={(e) => {
                                      const checked = e.currentTarget.checked;
                                      setMomentCues((prev) => {
                                        const before = prev[i] ?? [];
                                        return {
                                          ...prev,
                                          [i]: checked
                                            ? [...before, id]
                                            : before.filter((x) => x !== id),
                                        };
                                      });
                                    }}
                                  />
                                  {label}
                                </label>
                              ))}
                            </details>
                          )}
                        <p>
                          <strong>Istota:</strong> {result.confidence}.{" "}
                          <strong>Alternatíva:</strong> {result.alternative}
                        </p>
                        <ul className={styles.evidenceList}>
                          {result.evidence.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                        <label>
                          Ktorý pes vydal tento zvuk?{" "}
                          <select
                            value={dogAssignments[i] ?? ""}
                            disabled={!!progress}
                            onChange={(e) =>
                              setDogAssignments((previous) => {
                                const next = [...previous];
                                next[i] = e.target.value;
                                return next;
                              })
                            }
                          >
                            <option value="">Neviem / neurčený</option>
                            {[1, 2, 3, 4, 5].map((number) => (
                              <option key={number} value={"Pes " + number}>
                                Pes {number}
                              </option>
                            ))}
                          </select>
                        </label>
                        <p>
                          Pri viacerých psoch systém neurčuje hovoriaceho zo zvuku; priradenie je
                          vaše a prejaví sa v titulkoch aj exporte.
                        </p>
                      </>
                    );
                  })()}
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p>
            {done && !sounds
              ? "Zvuk nie je dostupný na vyhodnotenie."
              : done
                ? "Model nezachytil dostatočne silný psí zvuk; nevytvárame titulky k nezisteným zvukom."
                : "Zatiaľ bez výsledkov."}
          </p>
        )}
      </div>
      {done && (
        <FeedbackPanel
          key={feedbackKey}
          profile={profile}
          change={changeProfile}
          disabled={!!progress}
          record={buildFeedbackRecord({
            profile,
            situation,
            context,
            events,
            duration,
            frames: frames.length,
            dogFrames: observedDogFrames,
            dogDetectionAvailable,
            muzzleFrames: seed ? observedMuzzleFrames : 0,
          })}
        />
      )}
      <DeleteContribution />
      <details className={styles.sources}>
        <summary>Metodika, zdroje a hranice experimentu</summary>
        <p>
          YAMNet klasifikuje zvuky AudioSet; EfficientDet-Lite0 deteguje psa. Pri označení papule
          meriame zmenu obrazovej oblasti, nie slová. Výsledkom je pozorovanie a dobrovoľná hravá
          interpretácia, nikdy diagnostika či čítanie mysle.
        </p>
        <p>
          Výskum Abzaliev a kol. (2024) na 74 psoch skúmal klasifikáciu kontextov a zvukov, nie
          preklad viet. Akustické porovnanie vychádza z Yin &amp; McCowan (2004): štekot pri rušení
          býva drsnejší, nižší, dlhší a rýchlejšie opakovaný, pri izolácii a hre tonálnejší a
          modulovanejší. Mortonove motivačno-štrukturálne pravidlá rozlišujú nízke drsné zvuky od
          vysokých tonálnych. Výšku vždy porovnávame v rámci záznamu a psa, nie ako univerzálnu
          hranicu.
        </p>
        <ul>
          <li>
            <a
              href="https://aclanthology.org/2024.lrec-main.1432/"
              target="_blank"
              rel="noreferrer"
            >
              Towards Dog Bark Decoding (LREC-COLING 2024)
            </a>
          </li>
          <li>
            <a
              href="https://huggingface.co/litert-community/MediaPipe-AudioClassifier-YAMNet"
              target="_blank"
              rel="noreferrer"
            >
              YAMNet · Apache-2.0
            </a>
          </li>
          <li>
            <a
              href="https://huggingface.co/litert-community/MediaPipe-ObjectDetector-EfficientDet-Lite0"
              target="_blank"
              rel="noreferrer"
            >
              EfficientDet-Lite0 · Apache-2.0
            </a>
          </li>
        </ul>
      </details>
    </section>
  );
}
