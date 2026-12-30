"use client";

import { LiveVoice } from "./dog-voice-live";
import { PersonalVoice } from "./dog-voice-personal";
import { recall } from "@/lib/dog-voice-memory";
import { situation } from "@/lib/dog-voice-context";
import { readSignals } from "@/lib/dog-voice-signals";
import { catalogue, searchCatalogue, sources } from "@/lib/dog-voice-ethogram";
import { CommunicationReview } from "./dog-communication-review";
import { analyzeMotion } from "@/lib/dog-voice-motion-client";
import type { MotionReport } from "@/lib/dog-voice-motion";
import { DogMotionReport } from "./dog-voice-motion";
import { AutomaticDogReport } from "./dog-voice-automatic-report";
import { automaticMoment, initialVoiceEvent, automaticCues, speechMoment, buildAutomaticSubtitleFile } from "@/lib/dog-voice-automatic";
import { acousticSummary } from "@/lib/dog-communication-sound";
import { contourEvidence, facialMuzzleRegion, faceMotionAtSound, faceMotionEvidence } from "@/lib/dog-voice-face-motion";
import { eventContext, muzzleOverlap, visualTimeline } from "@/lib/dog-communication-motion";
import { useMemo, useEffect, useRef, useState } from "react";
import {
  analyzeAudio,
  analyzeFrames,
  type SoundAnalysis,
  type VideoFrame,
} from "@/lib/dog-voice-analysis-client";
import {
  captionEnd,
  dogVoiceMediaKind,
  CLIP_LIMIT_BYTES,
  EXTENDED_CLIP_SECONDS,
  CLIP_LIMIT_SECONDS,
  selectClipWindow,
  MIN_DOG_AUDIO_RMS,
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
} from "@/lib/dog-voice-timeline";
import { bodySignals } from "@/lib/dog-voice-body";
import { tipMotion } from "@/lib/dog-voice-tail";
import { BodyReadout, DogSkeleton, DogVoiceBody } from "./dog-voice-body";
import { exportDogVideo } from "@/lib/dog-voice-export-client";
import { buildFeedbackRecord, emptyFeedback, type FeedbackProfile } from "@/lib/dog-voice-feedback";
import { DeleteContribution, DogProfileFields, FeedbackPanel } from "./dog-voice-feedback-panel";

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
  const isPhoto = Boolean(file?.type.match(/^image\/(jpeg|png|webp)$/));
  const [speed, setSpeed] = useState(1);
  const [reportedCount, setReportedCount] = useState("");
  const isAudio = file ? dogVoiceMediaKind(file) === "audio" : false;
  const mediaElement = () => (isAudio ? audioPlayer.current : video.current);
  const [url, setUrl] = useState<string | null>(null);
  const [sourceDuration, setSourceDuration] = useState(0);
  const [clipStart, setClipStart] = useState(0);
  const [clipLength, setClipLength] = useState(CLIP_LIMIT_SECONDS);
  const { start: offset, duration } = selectClipWindow(
    sourceDuration,
    clipStart,
    clipLength,
    EXTENDED_CLIP_SECONDS,
  );
  const [aspect, setAspect] = useState(16 / 9);
  const [time, setTime] = useState(0);
  const context: Context = "unknown";
  const [profile, setProfile] = useState<FeedbackProfile>({ ...emptyFeedback });
  const [feedbackKey, setFeedbackKey] = useState(0);
  function changeProfile<K extends keyof FeedbackProfile>(key: K, value: FeedbackProfile[K]) {
    setProfile((previous) => ({ ...previous, [key]: value }));
  }
  const [seed, setSeed] = useState<{ box: Box; at: number } | null>(null);
  const [rawFrames, setFrames] = useState<VideoFrame[]>([]);
  const [dogDetectionAvailable, setDogDetectionAvailable] = useState<boolean | null>(null);
  const [visionError, setVisionError] = useState("");
  const [sounds, setSounds] = useState<SoundAnalysis | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [audioError, setAudioError] = useState("");
  const [soundOnly, setSoundOnly] = useState(false);
  const [done, setDone] = useState(false);
  const [creative, setCreative] = useState(true);
  const [motionReport, setMotionReport] = useState<MotionReport | null>(null);
  const [query,setQuery]=useState("");
  const groups=useMemo(()=>searchCatalogue(query),[query]);
  const [markTip,setMarkTip]=useState(false);
  const [tipAttempt,setTipAttempt]=useState(false);
  const [detailFrames,setDetailFrames]=useState<BodyFrame[]>([]);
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
  const events = useMemo(() => mergeVocalWindows(sounds?.windows ?? []), [sounds]);
  const measurements = useMemo(
    () =>
      events.map((e) => ({
        ...acousticSummary(e, sounds?.windows ?? [], sounds?.trace ?? []),
        phases: eventContext(bodyFrames, e, offset),
        nose: muzzleOverlap(bodyFrames, e.start + offset, e.end + offset),
        facial: faceMotionAtSound(bodyFrames, e.start + offset, e.end + offset),
      })),
    [events, sounds, bodyFrames, offset],
  );
  const frames = useMemo(
    () =>
      !seed && bodyFrames.length
        ? rawFrames.map((f) => alignMuzzle(f, closestBodyFrame(bodyFrames, f.at + offset)))
        : rawFrames,
    [bodyFrames, seed, rawFrames, offset],
  );
  const observedDogFrames = frames.filter((f) => f.dog).length;
  const observedMuzzleFrames = frames.filter((f) => f.muzzle).length;
  const detectedSeconds = events.reduce((sum, event) => sum + event.end - event.start, 0);
  const communication = combineDogCommunication(
    events.filter((_, i) => !measurements[i].mix.length),
    context,
    [],
    !isAudio && observedDogFrames > 0,
  );

  const activeIndex = events.findIndex(
    (e, i) => e.start <= time && time < captionEnd(events, i, duration),
  );
  const active = events[activeIndex];
  const memory = useMemo(() => events.map((_,i) =>
    recall(events, sounds?.detail.details ?? [], bodyFrames, offset, i)),
    [events,sounds,bodyFrames,offset]);
  const signals=useMemo(()=>{
    const clean=events.filter((_,i)=>!measurements[i].mix.length);
    const base=readSignals(bodyFrames,clean,offset,events);
    const detail=readSignals(detailFrames,clean,offset,events);
    const items=base.items.filter(x=>!detail.items.some(y=>x.kind===y.kind && x.start<=y.end && y.start<=x.end));
    return {base,detail,items:items.concat(detail.items).sort((a,b)=>a.start-b.start),
      eyes:base.eyeWindows+detail.eyeWindows,body:base.bodyPairs+detail.bodyPairs};
  },[bodyFrames,detailFrames,events,measurements,offset]);
  const moments = useMemo(
    () => events.map((event, i) => {
      const m = memory[i];
      const mixed = !!measurements[i].mix.length;
      const raw = automaticMoment(event, {
        events, offset, frames: bodyFrames, interference: measurements[i].mix, windows: motionReport?.windows,
      });
      const line = speechMoment(event, raw, mixed, {
        index:i, previous:m.previous, pulses:sounds?.detail.details[i]?.pulses,
      });
      if(event.uncertainWhimper && !mixed){
        const note="Kňučanie sa v ďalšom časovom výreze nepotvrdilo alebo chýba dostatok zvuku. Môže ísť aj o dychčanie.";
        return {...line,caption:"Hm…",body:"Možné kňučanie alebo dychčanie",meaning:note,
          confidence:"nízka" as const,specific:false,evidence:[note,...m.evidence]};
      }
      const blocked=mixed || m.scene.ambiguous;
      const main=situation(event,events,bodyFrames,signals.base.items,offset,blocked);
      const zoom=situation(event,events,detailFrames,signals.detail.items,offset,blocked);
      const best=main.priority>=zoom.priority?main:zoom;
      const replace=best.caption && (best.priority===3 || (!raw.specific && raw.phrase==="audio" && (!m.line || best.priority===2)));
      return {...line,
        caption: replace ? best.caption! : !mixed && m.line && raw.phrase === "audio" ? m.line : line.caption,
        ...(replace?{meaning:best.meaning!,confidence:"nízka" as const,specific:true}:{}),
        evidence: [...new Set([...line.evidence,...main.evidence,...zoom.evidence,...m.evidence,
          ...contourEvidence(measurements[i].facial)])],
      };
    }),
    [events, offset, bodyFrames, measurements, motionReport, sounds, memory, signals, detailFrames],
  );
  const activeResult = moments[activeIndex];
  const subtitle = activeResult;
  const cues = useMemo(() => automaticCues(events,moments,bodyFrames,offset,duration,motionReport?.windows),
    [events,moments,bodyFrames,offset,duration,motionReport]);
  const currentCue = cues.find(c => c.start <= time && time < c.end);
  const silent = done && !events.length ? currentCue ?? cues[0] : undefined;
  const visualCaption = done && currentCue?.visual ? currentCue.caption : null;
  const automaticSrt = useMemo(() => buildAutomaticSubtitleFile(events,moments,bodyFrames,offset,duration,motionReport?.windows),[events,moments,bodyFrames,offset,duration,motionReport]);
  const preferred = moments.findIndex((m) => m.specific);
  const clearMoment = moments.findIndex(
    (_, i) => !measurements[i].mix.length && events[i].vocal !== "dog",
  );
  const featuredIndex =
    activeIndex >= 0 ? activeIndex : preferred >= 0 ? preferred : Math.max(0, clearMoment);
  const featured = moments[featuredIndex];
  const featuredEvent = events[featuredIndex];
  async function inspectMoment(tip?:{x:number;y:number}){
    const el=video.current;
    if(!el || progress || job.current || !done)return;
    el.pause();
    const at=Math.max(0,Math.min(duration,el.currentTime-offset));
    const controller=new AbortController();
    job.current=controller;
    setError("");
    setProgress("Pripravujem detail…");
    try{
      const samples=await inspectBodyMedia(el,controller.signal,p=>{
        if(!controller.signal.aborted)setProgress("Detail pohybu · "+p+" %");
      },offset,duration,[],at,tip);
      if(!controller.signal.aborted){setDetailFrames(samples);setTipAttempt(!!tip);setMarkTip(false)}
    }catch{
      if(!controller.signal.aborted)setError("Detail sa nepodarilo spracovať. Pôvodný rozbor zostal zachovaný.");
    }finally{
      if(job.current===controller){
        job.current=null;
        setProgress(null);
        el.currentTime=offset+at;
        setTime(at);
      }
    }
  }
  // Decoders can round a seek just below an event boundary in a trimmed clip.
  // Seek inside the event without changing its measured or exported timestamps.
  function seekSound(event:{start:number;end:number}){
    seekMoment(Math.min(event.start+.02,(event.start+event.end)/2));
  }
  function seekMoment(at: number) {
    const el = mediaElement();
    if (el) {
      el.pause();
      el.currentTime = offset + at;
    }
    setTime(at);
  }
  const coarse=closestBodyFrame(bodyFrames,time+offset);
  const fine=closestBodyFrame(detailFrames,time+offset);
  const pose=fine && Math.abs(fine.at-time-offset)<=.06 && (!coarse || Math.abs(fine.at-time-offset)<=Math.abs(coarse.at-time-offset))?fine:coarse;
  const tipResult=useMemo(()=>tipMotion(detailFrames),[detailFrames]);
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
    const previous = mediaElement();
    if (previous) previous.playbackRate = 1;
    setSourceDuration(0);
    setSpeed(1);
    setReportedCount("");
    setClipStart(0);
    setClipLength(CLIP_LIMIT_SECONDS);
    setTime(0);
    setSeed(null);
    setBodyCues([]);
    setProfile({ ...emptyFeedback });
    setFeedbackKey((key) => key + 1);
    setFrames([]);
    setDogDetectionAvailable(null);
    setVisionError("");
    setSounds(null);
    setDogAssignments([]);
    setMotionReport(null);
    setBodyFrames([]); setDetailFrames([]); setMarkTip(false); setTipAttempt(false);
    setMomentCues({});
    setProgress(null);
    setError("");
    setAudioError("");
    setDone(false);
    setSoundOnly(false);
    setExpanded(false);
    if (!next) return;
    if (next.size > CLIP_LIMIT_BYTES || !next.size) {
      setError("Vyberte neprázdne video alebo audio do 500 MB.");
      return;
    }
    const photo = includeBody && /^image\/(jpeg|png|webp)$/.test(next.type);
    if (photo && next.size > 20 * 1024 * 1024) {
      setError("Fotografia môže mať najviac 20 MB.");
      return;
    }
    if (!photo && !dogVoiceMediaKind(next)) {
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
    const next = selectClipWindow(sourceDuration, start, length, EXTENDED_CLIP_SECONDS);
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
    setMotionReport(null);
    setBodyFrames([]); setDetailFrames([]); setMarkTip(false); setTipAttempt(false);
    setMomentCues({});
    setDone(false);
    setSoundOnly(false);
    setFeedbackKey((key) => key + 1);
  }
  function updatePlayback(el: HTMLMediaElement) {
    if (!progress && el.currentTime >= offset + duration && duration > 0) {
      el.pause();
      if (el.currentTime > offset + duration + 0.02) el.currentTime = offset + duration;
    }
    setTime(Math.max(0, Math.min(duration, el.currentTime - offset)));
  }
  async function run(forcePlayback = false, correctedSeed = seed, visualOnly = false, audioOnly = false) {
    const el = mediaElement();
    if (!el || !file || !duration || duration > EXTENDED_CLIP_SECONDS || progress) return;
    el.pause();
    setSoundOnly(audioOnly);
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
      setMotionReport(null);
      setBodyFrames([]); setDetailFrames([]); setMarkTip(false); setTipAttempt(false);
      setMomentCues({});
    }
    setDone(false);
    setFeedbackKey((key) => key + 1);
    setProgress(visualOnly ? "Aktualizujem sledovanie papule…" : "Pripravujem analýzu zvuku…");
    let soundTimes: number[] = [];
    let hasSound = false;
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
            !publicBeta,
          );
          if (controller.signal.aborted) return;
          setSounds(audio);
          const detected = mergeVocalWindows(audio.windows);
          soundTimes = audio.detail.details.flatMap((e) => e.pulses.length
            ? e.pulses.map(p => (p.start+p.end)/2) : [(e.start+e.end)/2]);
          const firstSound = initialVoiceEvent(detected, audio.windows);
          hasSound = !!firstSound;
          firstSoundAt = firstSound ? Math.min(firstSound.end - 0.001, firstSound.start + 0.02) : 0;
          // Show the already-available sound result during visual inference.
          setTime(firstSoundAt);
        } catch (e) {
          if (controller.signal.aborted) return;
          setAudioError(e instanceof Error ? e.message : "Zvuk nie je dostupný.");
        }
      if (audioOnly || isAudio || !(el instanceof HTMLVideoElement)) {
        if (!controller.signal.aborted) {
          setDone(true);
          el.currentTime = offset + firstSoundAt;
          setTime(firstSoundAt);
        }
        return;
      }
      setProgress(visualOnly ? "Aktualizujem sledovanie papule…" : "Načítavam detektor psa…");
      let reuse = false;
      if (includeBody && !visualOnly) {
        try {
          setProgress("Vyhodnocujem postoj a pohyb…");
          const samples = await inspectBodyMedia(
            el,
            controller.signal,
            (p) => {
              if (!controller.signal.aborted) setProgress("Postoj a pohyb · " + p + " %");
            },
            offset,
            duration,
            soundTimes,
          );
          if (controller.signal.aborted) return;
          setBodyFrames(samples);
          let motion: MotionReport | undefined;
          if (url) {
            setProgress("Vyhodnocujem aktivitu psa…");
            const report = await analyzeMotion(samples, offset, url, controller.signal, () => {
              if (!controller.signal.aborted) setProgress("Porovnávam pohyb psa a zápästia…");
            }).catch(() => ({ windows: [], failed: true }));
            if (controller.signal.aborted) return;
            motion = report;
            setMotionReport(report);
          }
          if (!visualOnly && !hasSound) {
            const first = automaticCues([],[],samples,offset,duration,motion?.windows)[0];
            if (first) firstSoundAt = Math.min(first.start+.02,(first.start+first.end)/2);
          }
          if (!correctedSeed && samples.length) {
            // Body inference already contains the full-frame detections used for the overlay.
            // Retain the 4 Hz display grid without doing another detector pass.
            setFrames(
              Array.from({ length: Math.ceil(duration * 4) }, (_, i) => ({
                at: i / 4,
                dog: null,
                muzzle: null,
                motion: null,
              })),
            );
            setDogDetectionAvailable(true);
            reuse = true;
          }
        } catch {
          if (controller.signal.aborted) return;
          setVisionError((previous) =>
            [previous, "Rozbor tela sa nepodaril. Dostupné titulky zostávajú v prehrávači."]
              .filter(Boolean)
              .join(" "),
          );
        }
      }
      if (!reuse) {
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
          setVisionError("Sledovanie papule zlyhalo. Dostupné výsledky zostali zachované.");
          setDogDetectionAvailable(false);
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
    const blob = new Blob([automaticSrt], {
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
        [],
        moments,
        bodyFrames,
        showPose,
        cues,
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
            Čo by asi povedal váš pes? Automaticky vyhodnotíme zvuky, anatómiu, okolie a priebeh. Po analýze uvidíte odhad a dôkazy. Nejde o doslovný preklad.
          </p>
        </div>
        <span className={styles.badge}>{publicBeta ? "Beta verzia" : "Správa experimentu"} · AV12 · hlas a obraz</span>
      </div>
      <LiveVoice disabled={!!progress} />
      <div id="dog-clip-input" className={styles.controls}>
        <label className={styles.upload}>
          1. Vyberte video, fotografiu alebo zvuk
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,video/*,audio/*,.mov,.mp4,.webm,.mp3,.m4a,.wav,.aac,.ogg,.opus,.flac"
            disabled={!!progress}
            onChange={(e) => chooseFile(e.target.files?.[0])}
          />
          <small>
            JPG, PNG, WebP do 20 MB. Video alebo zvuk do 500 MB. Predvolene 30 s, voliteľne do 60 s.
            Záznam zostáva v prehliadači.
          </small>
        </label>
        <p>Stačí nahrať záznam a spustiť analýzu. Systém vyhodnotí obraz aj zvuk bez vášho opisu.</p>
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
                  max={Math.min(EXTENDED_CLIP_SECONDS, sourceDuration - offset)}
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
        {!isPhoto && (
          <div className={styles.actions}>
            <button
              type="button"
              disabled={!duration || duration > EXTENDED_CLIP_SECONDS || !!progress}
              onClick={() => run()}
            >
              Spustiť analýzu
            </button>
            {file && !isAudio && (
              <button type="button" className={styles.secondary}
                disabled={!duration || duration > EXTENDED_CLIP_SECONDS || !!progress}
                onClick={() => { setCreative(true); void run(false, seed, false, true); }}>
                Len zvuk a titulky
              </button>
            )}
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
        )}
      </div>
      {!file && includeBody && (
        <p id="body-lab-title">
          Pre analýzu tela vyberte fotografiu alebo video v{" "}
          <a href="#dog-clip-input">spoločnom vstupe</a>.
        </p>
      )}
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
          {audioError} {!isAudio && !soundOnly && "Obraz sa vyhodnocuje samostatne."}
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
      {isPhoto && url ? (
        <DogVoiceBody
          key={url}
          photoUrl={url}
        />
      ) : (
        <>
          {creative && silent && (
            <section className={styles.voice} aria-label="Odhad z reči tela">
              <div>
                <span>{silent.label.toUpperCase()} · BEZ POTVRDENÉHO ZVUKU</span>
                <h3>„{silent.caption}“</h3>
                <p>{silent.body}</p>
              </div>
              <button type="button" onClick={() => seekMoment(silent.start)}>
                Prejsť na pohyb · {timeLabel(silent.start)}
              </button>
            </section>
          )}
          {creative && featured && featuredEvent && (
            <section className={styles.voice} aria-label="Čo by pes asi povedal">
              <div>
                <span>ČO BY PES ASI POVEDAL? · {"playful" in featured ? "HRAVÝ TITULOK" : "ODHAD"}</span>
                <h3>
                  „{featured.caption}“
                </h3>
                <p>{featured.meaning}</p>
                <small>Zvuk · {featuredEvent.uncertainWhimper?"Možné kňučanie":vocalNames[featuredEvent.vocal]} · skóre detektora {featuredEvent.score.toFixed(2)} z 1</small>
                <p>Obraz · {memory[featuredIndex].scene.body} Istota významu · {featured.confidence}.</p>
                {done && file && <PersonalVoice event={featuredEvent}
                  movements={signals.base.items.filter(x=>x.track===memory[featuredIndex].scene.track &&
                    x.start<featuredEvent.end && x.end>featuredEvent.start).map(x=>x.kind)} signature={sounds?.signatures?.[featuredIndex]}
                  pulses={sounds?.detail.details[featuredIndex]?.pulses.length ?? 0}
                  blocked={!!featuredEvent.uncertainWhimper || !!measurements[featuredIndex].mix.length || memory[featuredIndex].scene.ambiguous || Number(reportedCount)>1}
                  clip={file.size+"-"+file.lastModified}/>}
                <details>
                  <summary>Prečo tento odhad?</summary>
                  {featured.evidence
                    .filter((e) => e && e !== featured.meaning)
                    .map((text, index) => (
                      <p key={index}>{text}</p>
                    ))}
                  <p>{featured.alternative}</p>
                  {!isAudio && !soundOnly && (
                    <p>
                      {measurements[featuredIndex].nose
                        ? "V čase zvuku sme porovnali snímky okolia nosa. Zmenu môže spôsobiť aj otočenie hlavy."
                        : "Počas zvuku chýba súvislá dvojica snímok papule."}{" "}
                      Otvorenie čeľuste ani pôvodcu zvuku tým nevieme potvrdiť.
                    </p>
                  )}
                </details>
              </div>
              <button type="button" disabled={!!progress} onClick={() => seekSound(featuredEvent)}>
                Prejsť na zvuk · {timeLabel(featuredEvent.start)}
              </button>
            </section>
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
                      {subtitle && creative && (
                        <strong data-dog-caption="" aria-live="polite">{subtitle.caption}</strong>
                      )}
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
                      {pose?.dogs && pose.dogs.length > 1
                        ? pose.dogs.map((item) => (
                            <span
                              className={styles.dogBox}
                              key={item.trackId}
                              style={position(item.box)}
                            >
                              STOPA {item.trackId}
                            </span>
                          ))
                        : dog && (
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
                          aria-label={markTip?"Označiť špičku chvosta":"Označiť oblasť papule kliknutím do obrazu"}
                          className={styles.markLayer}
                          onClick={(e) => {
                            const bounds = e.currentTarget.getBoundingClientRect();
                            video.current?.pause();
                            if(markTip){
                              void inspectMoment({x:(e.clientX-bounds.left)/bounds.width,y:(e.clientY-bounds.top)/bounds.height});
                              return;
                            }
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
                      {!progress && pose?.tip && <span aria-hidden="true" style={{position:"absolute",pointerEvents:"none",left:pose.tip.x*100+"%",top:pose.tip.y*100+"%",width:16,height:16,border:"3px solid #ffdc65",borderRadius:"50%",transform:"translate(-50%,-50%)",zIndex:5}}/>}
                      {visualCaption && creative && (
                        <div className={styles.subtitle}>
                          <small>{currentCue?.label.toUpperCase()}</small>
                          <strong data-dog-caption="">{visualCaption}</strong>
                        </div>
                      )}
                      {subtitle && creative && (
                        <div className={styles.subtitle}>
                          <small>
                            INTERPRETÁCIA PSIPEDIA · ISTOTA {subtitle.confidence.toUpperCase()}{"playful" in subtitle && " · HRAVÝ TITULOK"}
                          </small>
                          <strong data-dog-caption="">{subtitle.caption}</strong>
                          {subtitle.body && <span>{subtitle.body}</span>}
                        </div>
                      )}
                    </div>
                  )}
                  {markTip && <strong>Klikni na špičku chvosta vo videu.</strong>}
                  <div className={styles.playback}>
                    <button
                      type="button"
                      disabled={!!progress}
                      onClick={() => {
                        const el = mediaElement();
                        if (el) {
                          if (el.paused) {
                            if (
                              el.currentTime < offset ||
                              el.currentTime >= offset + duration - 0.02
                            ) {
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
                    <select
                      aria-label="Rýchlosť prehrávania"
                      value={speed}
                      disabled={!!progress}
                      onChange={(e) => {
                        const v = Number(e.currentTarget.value);
                        setSpeed(v);
                        const el = mediaElement();
                        if (el) el.playbackRate = v;
                      }}
                    >
                      {[0.25, 0.5, 0.75, 1, 1.5].map((v) => (
                        <option key={v} value={v}>
                          {v}×
                        </option>
                      ))}
                    </select>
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
                  <small>
                    Po analýze sa zobrazí rámovanie psa, časové titulky a zvukové udalosti.
                  </small>
                </div>
              )}
              {(done || events.length > 0) && creative && (
                <section className={styles.transcript} aria-label="Titulky psa">
                  <strong>Čo by pes povedal?</strong>
                  {done && sounds && !events.length && (
                    <p role="status">{sounds.windows.some(w => w.energy >= MIN_DOG_AUDIO_RMS)
                      ? "Zvuk je prítomný, ale nepodarilo sa rozpoznať psí prejav."
                      : "Zvuková stopa je tichá alebo sa ju nepodarilo zachytiť."}</p>
                  )}
                  {cues.length ? <>
                    <p>Ťuknutím na vetu sa vrátiš na dané miesto. Vety sú voľnou interpretáciou.</p>
                    <div>
                      {cues.map(c => (
                        <button disabled={!!progress} key={c.start} type="button" aria-current={currentCue === c}
                          onClick={() => seekMoment(Math.min(c.start+.02,(c.start+c.end)/2))}>
                          <small>{timeLabel(c.start)} · {c.label}</small>
                          „{c.caption}“
                        </button>
                      ))}
                    </div>
                  </> : <p>Skús iný úsek záznamu.</p>}
                  {!events.length && !audioError && sounds &&
                    <button type="button" disabled={!!progress} onClick={() => void run(true, seed, false, true)}>
                      Znova skúsiť iba zvuk pri prehrávaní
                    </button>}
                </section>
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
                  <strong>{activeWindow?.vocal ? activeWindow.score.toFixed(2) : "–"}</strong>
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
                        ? pose?.dogs.length === 1 && pose.dogs[0].face && facialMuzzleRegion(pose.dogs[0].face)
                          ? "Podľa kontúry tváre" : "Podľa nosa"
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
          {done && includeBody && !isAudio && !soundOnly && (
            <section className={styles.signals} aria-label="Časová os reči tela">
              <h3>Reč tela v čase · {signals.items.length} pozorovaní</h3>
              <p>Pri jednom psovi sledujeme oči, uši, papuľu, hlavu, postoj, zdvih aj striedanie labiek, posun trupu, koreň chvosta, zastavenie a úklon. Pri bočnom zábere hľadáme aj kývanie chvosta. Pri dvoch psoch porovnávame úklon, priblíženie, zastavenie a odstup. Ide o experimentálny odhad.</p>
              {pose && <BodyReadout frame={pose}/>}
              <button type="button" disabled={!!progress} aria-pressed={markTip} onClick={()=>{video.current?.pause();setMarkTip(!markTip);if(!markTip)video.current?.scrollIntoView({block:"center"})}}>
                {markTip?"Zrušiť označenie":"Sledovať špičku chvosta po označení"}</button>
              {markTip && <p>Klikni na špičku chvosta v zastavenom videu. Potrebujeme bočný záber jedného psa.</p>}
              {tipAttempt && (tipResult?<p>Označený bod · {tipResult.start.toFixed(2)} – {tipResult.end.toFixed(2)} s · {tipResult.points} vzoriek · posledný posun {tipResult.direction>0?"nahor":"nadol"} · počet zmien smeru {tipResult.changes} · priemerne {tipResult.speed.toFixed(2)} dĺžky trupu za sekundu kolmo na os trupu v obraze. Skontroluj žltý krúžok. Sledovanie môže prejsť na pozadie.</p>:<p>Na meranie pohybu označeného bodu chýba súvislý posun alebo spoľahlivá poloha trupu.</p>)}
              <button type="button" disabled={!!progress} onClick={()=>void inspectMoment()}>Preskúmať detail pri {(offset+time).toFixed(2)} s</button>
              <p>Na kontrolu krokov vyber bočný záber, kde vidno aspoň tri labky. V úseku do dvoch sekúnd skontrolujeme stred každých 40 ms. Počet rôznych snímok závisí od záznamu. Nový detail nahradí predchádzajúci.</p>
              {!!detailFrames.length && <strong>Detail od {detailFrames[0].at.toFixed(2)} do {detailFrames[detailFrames.length-1].at.toFixed(2)} s · {detailFrames.length} vzoriek</strong>}
              {!signals.eyes && <p>Na posúdenie žmurkania chýbajú dostatočne blízke zábery oboch očí.</p>}
              {!signals.body && <p>Na posúdenie zastavenia chýbajú porovnateľné zábery trupu a labiek.</p>}
              {!signals.items.length && <p>Žiadnu zmenu sa nepodarilo spoľahlivo zachytiť. Pes sa aj tak mohol hýbať.</p>}
              {signals.items.map(x=>{
                const group=catalogue.find(g=>g.id===(x.kind==="turn"?"head":x.kind))!;
                const [name,url,level]=sources[x.source??group.source];
                return <article key={x.kind+"-"+x.start}>
                  <button type="button" disabled={!!progress} onClick={()=>seekMoment(x.start)}>{(offset+x.start).toFixed(2)} – {(offset+x.end).toFixed(2)} s · {x.title}</button>
                  <p>{x.detail}</p><p>{x.interpretation}</p>
                  <a href={url} target="_blank" rel="noreferrer">{level} · {name}</a>
                </article>;
              })}
            </section>
          )}
          {done && (
            <CommunicationReview
              frames={bodyFrames}
              offset={offset}
              aspect={aspect}
              events={events}
              trace={sounds?.trace ?? []}
              time={time}
              duration={duration}
              disabled={!!progress}
              seek={seekMoment}
            />
          )}
          {(done || sounds) && (
            <div className={styles.results}>
              <div className={styles.resultsTitle}>
                <div>
                  <h3>Vyhodnotenie záznamu</h3>
                  <span>
                    {isAudio
                      ? "Automatická analýza zvuku; bez obrazu nevieme hodnotiť reč tela."
                      : "Zvuk, obraz a okolie sa posudzujú oddelene a spájajú do interpretácie."}
                  </span>
                </div>
              </div>
              {done && (
                <div className={styles.combinedResult} aria-live="polite">
                  <small>Spoločné vyhodnotenie komunikácie</small>
                  <h4>{communication.title}</h4>
                  <p>{communication.detail}</p>
                  <ul>
                    {events.length > 0 && measurements.every((m) => m.mix.length) && (
                      <li>
                        Pri každom prejave sa zachytil aj iný možný zvuk. Pôvodcu nemožno určiť.
                      </li>
                    )}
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
              </dl>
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
                Percentá obrazu vyjadrujú pokrytie. Skóre detektora je surová hodnota od 0 do 1.
                Presnosť odhadu významu zatiaľ nepoznáme.
              </p>
            </div>
          )}
          {done && sounds && (
            <section className={styles.results} aria-label="Detailný akustický rozbor">
              <h3>Detailný akustický rozbor</h3>
              <p>Merania zo zvukovej stopy: intervaly po 10 ms a frekvenčné vzorky po 50 ms. Úroveň dBFS je relatívna k digitálnemu záznamu, nie hlasitosť psa v priestore.</p>
              <p>Referenčná úroveň: {sounds.detail.baseline === null ? "neurčená" : sounds.detail.baseline.toFixed(1) + " dBFS"} ({sounds.detail.baselineSource}).</p>
              {!sounds.detail.details.length && <p>Bez potvrdeného psieho zvuku. Akustická analýza neoddeľuje náhodný ruch ako štekot.</p>}
              {sounds.detail.sequences.length > 0 && (
                <>
                  <h4>Opakované zvukové impulzy a rytmus</h4>
                  {sounds.detail.sequences.map((sequence, i) => (
                    <p key={i}>
                      {vocalNames[sequence.vocal]} · {sequence.pulses.length} oddelených impulzov ·
                      stredná pauza {sequence.medianPause?.toFixed(2) ?? "—"} s ·
                      stredný rozostup začiatkov {sequence.medianOnsetSpacing?.toFixed(2) ?? "—"} s ·
                      tempo {sequence.ratePerMinute ?? "—"}/min (odvodené z rozostupov, nie počet štekov za minútu).
                    </p>
                  ))}
                </>
              )}
              {sounds.detail.details.map((detail, i) => {
                const fmt = (r:{low:number; median:number; high:number}|null, unit="") =>
                  r ? r.low + " / " + r.median + " / " + r.high + unit : "nevyhodnotené";
                return (
                  <details open={i === 0} key={i} className={styles.moment}>
                    <summary>{vocalNames[detail.vocal]} · {timeLabel(detail.start)} – {timeLabel(detail.end)}</summary>
                    <p><button type="button" onClick={()=>seekMoment(detail.start)}>Prehrať od začiatku detekcie</button></p>
                    <dl className={styles.signalSummary}>
                      <div><dt>Trvanie detekcie</dt><dd>{detail.durationDetected.toFixed(2)} s</dd></div>
                      <div><dt>Skóre detektora zvuku</dt><dd>{detail.score.toFixed(2)} / 1 (nie pravdepodobnosť emócie)</dd></div>
                      <div><dt>Úroveň zvuku (10. / 50. / 90. percentil)</dt><dd>{fmt(detail.level, " dBFS")}</dd></div>
                      <div><dt>Odstup od referenčnej úrovne</dt><dd>{detail.contrast === null ? "nevyhodnotené" : detail.contrast + " dB"}</dd></div>
                      <div><dt>Vzorky pri digitálnom maxime</dt><dd>{detail.clipping === null ? "nevyhodnotené" : detail.clipping + " %"}</dd></div>
                      <div><dt>Dominantná frekvencia (10. / 50. / 90. percentil)</dt><dd>{fmt(detail.dominant," Hz")}</dd></div>
                      <div><dt>Spektrálne ťažisko (10. / 50. / 90. percentil)</dt><dd>{fmt(detail.centroid," Hz")}</dd></div>
                      <div><dt>Odhad základnej frekvencie (10. / 50. / 90. percentil)</dt><dd>{fmt(detail.pitch," Hz")}</dd>
                      <small>Periodické vzorky: {detail.periodicCoverage === null ? "nevyhodnotené" : detail.periodicCoverage + " %"}. Zmiešaný, nestály alebo slabý signál nie je spoľahlivá výška hlasu.</small></div>
                      <div><dt>Drsnosť (0–1) a tonalita (0–1)</dt><dd>{fmt(detail.roughness)} · {fmt(detail.tonality)}</dd><small>Spektrálne ukazovatele, nie priamo emócia ani HNR.</small></div>
                      <div><dt>Prechody cez nulu a pomer špička/RMS</dt><dd>{fmt(detail.zeroCrossings)} · {fmt(detail.crestFactor)}</dd></div>
                    </dl>
                    {detail.pitchCurves.length > 0 && (
                      <>
                        <h5>Pohyb výšky tónu počas impulzu</h5>
                        {detail.pitchCurves.map((curve,j)=><p key={j}>{timeLabel(curve.start)} – {timeLabel(curve.end)} · {curve.from} → {curve.to} Hz · {curve.trend} ({curve.semitones} poltónov)</p>)}
                      </>
                    )}
                    {detail.pulses.length > 0 ? (
                      <>
                        <h5>Oddelené impulzy v detekovanom úseku</h5>
                        <p>Odhad podľa obálky úrovne, nie overený počet jednotlivých štekov.</p>
                        {detail.pulses.map((pulse,j)=><p key={j}>{j+1}. {timeLabel(pulse.start)} – {timeLabel(pulse.end)} · {(pulse.end-pulse.start).toFixed(2)} s
                          {j>0 && " · pauza "+detail.pauses[j-1].toFixed(2)+" s"}{pulse.boundary && " · možný neúplný impulz"}</p>)}
                      </>
                    ) : <p>Počet zvukových impulzov neurčený.</p>}
                    {detail.warnings.length > 0 && <ul>{detail.warnings.map(w=><li key={w}>{w}</li>)}</ul>}
                    <p>Výška, rytmus, dĺžka a drsnosť sa líšia podľa situácie aj konkrétneho psa. Samotné merania nestačia na potvrdenie zámeru.</p>
                  </details>
                );
              })}
            </section>
          )}
          {done && !publicBeta && sounds && (
            <details className={styles.signals}>
              <summary>AV9 · kontrola vrčania, kňučania a dychčania</summary>
              <p>Skúšobný model prechádza celý zvuk vrátane miest bez titulku. Návrhy nemenia titulky ani uložené príklady.</p>
              {!sounds.av9 ? <p>Porovnanie nie je dostupné.</p> : <>
                <p>Vyhodnotené okná · {sounds.av9.measured} z {sounds.av9.total}. Zobrazujeme len zhodné susedné okná bez rozpoznaného rušenia. Okná sa prekrývajú.</p>
                <p>Pri overovaní prahu na vynechaných psoch model zachytil 121 zo 146 okien vrčania a chybne označil ďalších 143. Počty sú pred spojením okien. Pri kňučaní neuspel ani v jednom z piatich okien. Návrhy skontroluj posluchom.</p>
                {!sounds.av9.segments.length && <p>Žiadny súvislý návrh. Na porovnanie dvoch okien treba aspoň 1,4625 s záznamu. Krátky zvuk mohol uniknúť.</p>}
                {sounds.av9.segments.map(item=><article key={item.start}>
                  <button type="button" disabled={!!progress} onClick={()=>seekMoment(item.start)}>
                    {(item.start+offset).toFixed(2)} – {(item.end+offset).toFixed(2)} s · {item.label}
                  </button>
                  <p>Pôvodný rozbor · {item.primary.join(", ") || "bez psieho zvuku"} · AV9 porovnal {item.count} okien</p>
                </article>)}
              </>}
            </details>
          )}
          {done && (
            <AutomaticDogReport mode={isAudio ? "audio" : "video"} frames={bodyFrames}
              events={events} offset={offset} duration={duration} audioAvailable={!!sounds}
              seek={seekMoment} />
          )}
          {done && includeBody && !isAudio && motionReport && (
            <DogMotionReport report={motionReport} offset={offset} seek={seekMoment} />
          )}
          {includeBody && file && !soundOnly && !isAudio && (
            <DogVoiceBody
              sharedFile={isAudio ? null : file}
              sharedOffset={offset}
              key={JSON.stringify([url, offset, duration])}
              sharedTime={time}
              sharedFrames={bodyFrames}
              sharedReady={done && !isAudio}
              sharedVocalEvents={events}
              onSharedSignalsChange={setBodyCues}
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
                disabled={!done || !automaticSrt || !!progress}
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
                      onClick={() => seekSound(event)}
                    >
                      {timeLabel(event.start)} – {timeLabel(event.end)}
                    </button>
                    <div>
                      {(() => {
                        const result = moments[i];
                        return (
                          <>
                            <strong>
                              {event.uncertainWhimper?"Možné kňučanie":vocalNames[event.vocal]}
                            </strong>
                            {creative && (
                              <p>
                                <em>Možný význam · {result.caption}</em>
                              </p>
                            )}
                            <p>{result.meaning}</p>
                            {!publicBeta && sounds?.contextRanks?.[i] && <details>
                              <summary>AV8 · skúšobné modely pre štekot</summary>
                              <p>Prvé miesto pre aktivitu · {sounds.contextRanks[i].activity}. Prvé miesto pre prostredie · {sounds.contextRanks[i].environment}.</p>
                              <p>Na 2 482 odložených ukážkach dosiahli modely presnosť 19,6 % pre aktivitu a 11,1 % pre prostredie. Toto poradie je nespoľahlivé a titulky ho nepoužívajú.</p>
                            </details>}
                            {!publicBeta && sounds?.comparisons?.[i] && <p>Pomocný detektor · pôvodný {sounds.comparisons[i].original.toFixed(3)} · AV6 {sounds.comparisons[i].candidate.toFixed(3)} · prah 0,95. Iba porovnanie výrezu.</p>}
                            {contourEvidence(measurements[i].facial).map(text=><p key={text}>{text}</p>)}
                            {memory[i].scene.visible.length>1 && measurements[i].facial?.tracks.map(t=>
                              <p key={t.id}>Stopa {t.id} · {t.observed?"zmena obrysu papule pri zvuku":"bez potvrdenej zmeny papule"}. Pôvodca zvuku zostáva neistý.</p>)}
                            {memory[i].evidence.slice(1).map(text=><p key={text}>{text}</p>)}
                            {event.vocal==="bark" && !!sounds?.detail.details[i]?.strikes.length &&
                              <details className={styles.moment}>
                                <summary>Jednotlivé impulzy v štekote · {sounds.detail.details[i].strikes.length}</summary>
                                <p>Jeden štek môže obsahovať viac impulzov. Ťuknutím prejdeš na konkrétny čas.</p>
                                {sounds.detail.details[i].strikes.map(p=><p key={p.start}>
                                  <button type="button" disabled={!!progress} onClick={()=>seekMoment(p.start)}>
                                    {(p.start+offset).toFixed(2)} s
                                  </button>{" "}
                                  {Math.round((p.end-p.start)*1000)} ms · {p.db} dBFS · dominantná zložka {p.dominant} Hz
                                  {p.hz!==null && " · periodicita "+p.hz+" Hz"}
                                  {p.boundary && " · možný neúplný impulz"}
                                </p>)}
                              </details>}
                            <details className={styles.moment}>
                              <summary>Merania a súvislosti</summary>
                              <p>
                                Trvanie detekcie {(event.end - event.start).toFixed(2)} s ·
                                dominantná zložka{" "}
                                {event.acoustic?.dominantHz
                                  ? Math.round(event.acoustic.dominantHz) + " Hz"
                                  : "—"}{" "}
                                · periodicita{" "}
                                {measurements[i].periodicHz
                                  ? measurements[i].periodicHz + " Hz"
                                  : "neurčená"}{" "}
                                · najvyššia úroveň {measurements[i].peakDb ?? "—"} dBFS
                              </p>
                              <small>
                                Model hodnotí prekrývajúce sa okná po 0,975 s. Časy sú približné.
                                Merania patria celej zvukovej stope.
                              </small>
                              {bodyFrames.length > 0 && (
                                <>
                                  {measurements[i].phases.map((detail, k) => (
                                    <p key={k}>
                                      <b>
                                        {
                                          ["2 s pred prejavom", "Počas prejavu", "2 s po prejave"][
                                            k
                                          ]
                                        }
                                      </b>{" "}
                                      · {detail}
                                    </p>
                                  ))}
                                  <p>
                                    {measurements[i].nose
                                      ? "Priemerná zmena jasu v okolí nosa po odčítaní zmeny osvetlenia dosiahla " +
                                        measurements[i].nose?.change +
                                        " z 255. Môže ju spôsobiť aj otočenie hlavy."
                                      : "Na porovnanie výrezu papule počas zvuku chýba súvislá dvojica snímok."}{" "}
                                    {faceMotionEvidence(measurements[i].facial, !!measurements[i].mix.length)}
                                  </p>
                                </>
                              )}
                            </details>
                            {!isAudio &&
                              done &&
                              includeBody &&
                              !describeMoment(bodyFrames, offset + event.start, offset + event.end)
                                .multiple && (
                                <details className={styles.moment}>
                                  <summary>
                                    Dobrovoľná spätná väzba k tomuto zvuku ({momentCues[i]?.length ?? 0})
                                  </summary>
                                  <p>
                                    Ak chcete, zaznamenajte vlastné pozorovanie. Automatický výsledok sa nezmení.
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
                            {done && <label>
                              Spätná väzba: Ktorý pes vydal tento zvuk?{" "}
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
                            </label>}
                            <p>Priradenie je dobrovoľné a nemení automatické titulky.</p>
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
                    ? "Model nepotvrdil psí zvuk. Pri dostupných snímkach sledujte titulky viditeľných signálov tela."
                    : "Zatiaľ bez výsledkov."}
              </p>
            )}
          </div>
          {done && (
            <>
            <DogProfileFields profile={profile} change={changeProfile} disabled={!!progress} breeds={breeds} />
            <FeedbackPanel
              key={feedbackKey}
              profile={profile}
              change={changeProfile}
              disabled={!!progress}
              extended={duration > CLIP_LIMIT_SECONDS || events.length > 64}
              count={reportedCount}
              onCount={setReportedCount}
              observation={() => ({
                schema: "psipedia.observation/2",
                pipeline: "local-17-v2",
                offset,
                review: "unverified",
                training: false,
                machine: {
                  visual: visualTimeline(bodyFrames, offset, aspect),
                  sounds: measurements.map((m, i) => ({
                    ...m,
                    start: events[i].start,
                    end: events[i].end,
                    vocal: events[i].vocal,
                    acoustic: events[i].acoustic,
                  })),
                },
                user: {
                  dogCount: reportedCount ? Number(reportedCount) : null,
                  bodyCues,
                  momentCues,
                  dogAssignments,
                },
              })}
              record={buildFeedbackRecord({
                profile,
                situation: "",
                context,
                events,
                duration,
                frames: frames.length,
                dogFrames: observedDogFrames,
                dogDetectionAvailable,
                muzzleFrames: seed ? observedMuzzleFrames : 0,
              })}
            />
            </>
          )}
        </>
      )}
      <DeleteContribution />
      <details className={styles.sources}>
        <summary>Katalóg prejavov · ako čítať pozorovania</summary>
        <p>150 telesných a 50 zvukových prejavov na ručné pozorovanie. Zdroje vysvetľujú súvislosti v skupine. Presnosť automatického rozpoznania z nich nevyplýva. Ružová plocha pri papuli sama nepotvrdzuje jazyk. Sledovanie špičky chvosta vyžaduje označenie vo videu.</p>
        <label>Hľadať prejav
          <input type="search" className={styles.signalQuery} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Napr. uši, žmurknutie, stuhnutie" />
        </label>
        <p aria-live="polite">Počet skupín · {groups.length} z {catalogue.length}</p>
        {groups.map(g=>{
          const [name,url,level]=sources[g.source];
          return <details key={g.id} className={styles.signalGroup}>
            <summary>{g.area} · {g.title}</summary>
            <ul>{g.items.map(item=><li key={item}>{item}</li>)}</ul>
            <p>{g.note}</p>
            <a href={url} target="_blank" rel="noreferrer">{level} · {name}</a>
          </details>;
        })}
      </details>
      <details className={styles.sources}>
        <summary>Metodika, zdroje a hranice experimentu</summary>
        <p>
          Priebeh periodicity sa odhaduje z 50 ms okien upravenou metódou{" "}
          <a href="https://pubmed.ncbi.nlm.nih.gov/12002874/" target="_blank" rel="noreferrer">
            YIN
          </a>
          . Hlas človeka alebo hudba môžu ovplyvniť celý priebeh. Úroveň dBFS závisí aj od
          mikrofónu.
        </p>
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
