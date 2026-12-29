import { audioPhrase, phraseFor } from "./dog-voice-phrases.ts";
import { motionNames, type MotionWindow } from "./dog-voice-motion.ts";
import { classifyBarkSequence } from "./dog-voice-evidence.ts";
import { movementCaption } from "./dog-voice-transition.ts";
import { faceMotionAtSound, faceMotionEvidence } from "./dog-voice-face-motion.ts";
import { summarizeFaces } from "./dog-voice-face-client.ts";
import { detailedMeasurements } from "./dog-voice-detail.ts";
import type { BodyFrame } from "./dog-voice-body-client";
import { summarizeBodyScene, summarizeSurroundings, sceneNames } from "./dog-voice-body.ts";
import { intervalSummary } from "./dog-communication-motion.ts";
import { vocalNames, captionEnd, srtTime, type SoundWindow, type VocalEvent, type VocalInterpretation } from "./dog-voice-lab.ts";
import { silentInvitation, interpretMoment, describeMoment } from "./dog-voice-timeline.ts";

type Region = { label: string; alternatives: readonly (readonly number[])[]; limit: string };
const regions: readonly Region[] = [
  { label: "Oči", alternatives: [[0], [1]], limit: "Smer pohľadu, žmurkanie ani očný kontakt nie sú potvrdené." },
  { label: "Uši", alternatives: [], limit: "Základná kostra nemeria ušnice; kandidátne kontúry sú v samostatnej analýze tváre." },
  { label: "Papuľa", alternatives: [[2]], limit: "Základná kostra meria nos; detailné kontúry nie sú meraním otvorenia čeľuste ani jazyka." },
  { label: "Hlava a krk", alternatives: [[2, 3]], limit: "Orientácia v obraze nie je presný smer pohľadu." },
  { label: "Trup a chrbát", alternatives: [[3, 4], [5, 11], [8, 14]], limit: "Napätie svalov ani tvar chrbtice sa priamo nemerajú." },
  { label: "Ľavá predná labka", alternatives: [[5, 6, 7]], limit: "Poloha kĺbov nepreukazuje zaťaženie." },
  { label: "Pravá predná labka", alternatives: [[8, 9, 10]], limit: "Poloha kĺbov nepreukazuje zaťaženie." },
  { label: "Ľavá zadná labka", alternatives: [[11, 12, 13]], limit: "Poloha kĺbov nepreukazuje zaťaženie." },
  { label: "Pravá zadná labka", alternatives: [[14, 15, 16]], limit: "Poloha kĺbov nepreukazuje zaťaženie." },
  { label: "Chvost", alternatives: [[4]], limit: "Model sleduje iba koreň, nie špičku, nesenie ani vrtenie." },
];

// Keep every event on the timeline, but open at the first unmasked, typed sound.
export function initialVoiceEvent(events: readonly VocalEvent[], windows: readonly SoundWindow[]) {
  return events.find((e) => e.vocal !== "dog" && !windows.some(
    (w) => w.start < e.end && w.end > e.start && w.background?.length,
  )) ?? events[0];
}

// A model window is in source time. An event must fit inside it and
// match a single continuous dog track before it can affect the caption.
function contextAtSound(event:VocalEvent, frames:readonly BodyFrame[], offset:number,
  windows:readonly MotionWindow[]) {
  if (event.vocal==="dog" || !(event.score>=.35)) return;
  const start=offset+event.start, end=offset+event.end;
  const window=windows.find(w=>w.start<=start && w.end>=end);
  if (!window) return;
  const local=frames.filter(f=>f.at>=start-.5 && f.at<=end+.5);
  if(local.length<2 || local.some((f,i)=>f.dogs.length!==1 || f.dogs[0].trackId!==window.track ||
    f.dogs[0].score<.55 || f.cut || (i>0 && (f.at<=local[i-1].at || f.at-local[i-1].at>.55)))) return;
  const near=local.filter(f=>f.at>=window.start && f.at<=window.end);
  if(near.length<2 || !near.some(f=>f.at>=start-.25 && f.at<=end+.25)) return;
  const person=near.every(f=>f.scene?.filter(o=>o.kind==="person" && o.score>=.55).length===1);
  const contact=person ? window.contact : null;
  const activity=window.activity;
  const ball=near.filter(f=>{
    const dog=f.dogs[0];
    const points=dog.anatomy?.points.filter(p=>[2,7,10].includes(p.id) && p.score>=.55) ?? [];
    return f.scene?.some(o=>o.kind==="sports ball" && o.score>=.55 && points.some(p=>{
      const b=o.box;
      return Math.hypot(Math.max(0,b.x-p.x,p.x-b.x-b.w)/dog.box.w,
        Math.max(0,b.y-p.y,p.y-b.y-b.h)/dog.box.h)<=.2;
    }));
  });
  const ballAtSound=ball.length>=2 && ball.some(f=>f.at>=start-.25 && f.at<=end+.25);
  const bowl=near.some(f=>f.scene?.some(o=>o.kind==="bowl" && o.score>=.55));
  const bow=describeMoment(near,start,end).repeatedBow;
  const conflict=activity==="playing_alone" && contact==="playing_together";
  if(conflict) return;
  const play=!bowl && (contact==="playing_together" || (activity==="playing_alone" && !contact)) &&
    !["eating_drinking","lying_sleeping"].includes(activity ?? "");
  return {activity,contact,play,ballAtSound,bow};
}

/** No owner text, manual signals, dog count, speaker labels, profile or priors
 * can enter this automated analysis. They belong in the separate feedback record.
 */
export function automaticMoment(event: VocalEvent, options: {
  windows?: readonly MotionWindow[];
  events: readonly VocalEvent[]; frames: readonly BodyFrame[]; offset: number; interference?: readonly string[];
}) {
  const result = interpretMoment(event, "unknown", {
    events: [...options.events],
    frames: options.frames,
    offset: options.offset,
    interference: options.interference,
  });
  // A second box or a track switch makes the speaker uncertain. Keep the
  // same sound-only interpretation as the preview, never a visual attribution.
  if (!options.interference?.length && event.vocal !== "dog" && options.frames.length &&
      describeMoment(options.frames, options.offset + event.start, options.offset + event.end).multiple) {
    const audio = interpretMoment(event, "unknown", {
      events: [...options.events], frames: [], offset: options.offset,
    });
    result.caption = audio.caption;
    result.phrase = audio.phrase;
    result.meaning = "Odhad vychádza iba zo zvuku. " + result.body;
    result.evidence = [...audio.evidence, result.body];
  }
  const movement = movementCaption(options.frames, options.offset + event.start, options.offset + event.end);
  let body = movement ?? result.body;
  const match = !options.interference?.length && options.windows?.length
    ? contextAtSound(event,options.frames,options.offset,options.windows) : undefined;
  if(match){
    const labels=[match.contact==="no_interaction"?null:match.contact,match.activity]
      .map(label=>label && motionNames[label]).filter(Boolean);
    if(labels.length){
      const detail="Odhad pohybu · "+labels.join(" · ");
      result.evidence=[...result.evidence,detail];
      if(!movement) body=detail;
    }
    const barks=options.events.filter(e=>e.vocal==="bark" && Math.abs(e.start-event.start)<=3);
    const warning=options.events.some(e=>e.vocal==="growl" && e.end>=event.start-1 && e.start<=event.end+1)
      || (barks.length>=3 && classifyBarkSequence(barks).pattern==="poplach/frustrácia");
    if(!warning && event.vocal==="bark" && match.play && (match.ballAtSound || match.bow)){
      result.phrase = match.ballAtSound ? "ball" : "play";
      result.caption=match.ballAtSound?"Hodíš mi loptičku?":"Poď sa so mnou hrať!";
      result.meaning=match.ballAtSound
        ? "Pri štekaní opakovane vidno loptičku pri nose alebo prednej labke. Pohyb pripomína hru."
        : "Pri štekaní pes opakovane znižuje prednú časť tela a pohyb pripomína hru.";
      result.specific=true;
      result.confidence="nízka";
      result.evidence=[...result.evidence,result.meaning];
    }
  }
  const motion = options.frames.length ? faceMotionAtSound(options.frames, options.offset + event.start, options.offset + event.end) : null;
  const concurrent = !options.interference?.length && motion && !motion.ambiguous && motion.tracks.length === 1 && motion.tracks[0].observed;
  return {
    ...result,
    body: concurrent ? [body, "Zmena obrysu papule pri zvuku"].filter(Boolean).join(" · ") : body,
    evidence: options.frames.length ? [...result.evidence, faceMotionEvidence(motion, !!options.interference?.length)] : result.evidence,
    alternative: result.alternative.replace(
      "Doplňte, čo sa dialo približne 10 sekúnd pred zvukom a na čo pes reagoval.",
      "Z dostupného zvuku a obrazu nie je potvrdený konkrétny podnet ani zámer.",
    ),
  };
}

/** Detailed evidence report, including unobservable regions and silent
 * intervals. Coverage is a count of sampled frames, not intent accuracy.
 */
export function buildAutomaticReport(input: {
  mode: "photo" | "audio" | "video";
  frames: readonly BodyFrame[];
  events: readonly VocalEvent[];
  offset: number;
  duration: number;
  audioAvailable: boolean;
}) {
  const { mode, frames, events, offset, duration, audioAvailable } = input;
  const observed = frames.filter((frame) => frame.dogs.length > 0);
  const scene = summarizeSurroundings(frames, events, offset);
  const body = summarizeBodyScene(frames, "unknown");
  const trackIds = [...new Set(frames.flatMap((f) =>
    f.dogs.flatMap((d) => d.trackId === undefined ? [] : [d.trackId]),
  ))];
  const tracks = trackIds.map((id) => {
    const samples = frames.flatMap((f) =>
      f.dogs.filter((d) => d.trackId === id).slice(0, 1).map((d) => ({ at: f.at, dog: d, aspect: f.imageAspect })),
    );
    const present = samples.filter((s) => s.dog.anatomy?.points.length);
    const coverage = regions.map((region) => {
      const count = samples.filter(({dog}) => {
        const ids = new Set(dog.anatomy?.points.filter((p) => p.score >= 0.55).map((p) => p.id));
        return region.alternatives.some((set) => set.every((id) => ids.has(id)));
      }).length;
      return { label: region.label, count, total: samples.length, limit: region.limit };
    });
    const postures = (["sit", "stand", "lie"] as const).map((posture) => ({
      posture: { sit: "Sed", stand: "Stoj", lie: "Ľah" }[posture],
      count: samples.filter((s) => s.dog.anatomy?.posture === posture).length,
    })).filter((p) => p.count > 0);
    return { id, samples: samples.length, anatomicalSamples: present.length,
      first: Math.max(0, samples[0].at - offset), last: Math.max(0, samples.at(-1)!.at - offset),
      coverage, postures, detail: detailedMeasurements(samples), face: summarizeFaces(samples) };
  });
  const segments = mode === "video" && duration > 0 ? Array.from(
    {length: Math.min(20, Math.ceil(duration / 3))}, (_, i) => {
      const start = i * 3, end = Math.min(duration, start + 3);
      return {
        start, end,
        picture: intervalSummary(frames, offset + start, offset + end),
        visibleSignals: summarizeBodyScene(frames.filter((f) =>
          f.at >= offset + start && f.at < offset + end), "unknown").evidence.slice(1),
        sounds: audioAvailable
          ? events.filter((e) => e.start < end && e.end > start).map((e) => vocalNames[e.vocal])
          : [],
      };
    },
  ) : [];
  // Compare only contiguous, single-track observations with one object of
  // a class. A change in projected distance is not a real-world approach.
  const interactions = Object.keys(sceneNames).flatMap((kind) => {
    const runs: { at: number; gap: number; track: number }[][] = [];
    let run: { at: number; gap: number; track: number }[] = [];
    for (const f of frames) {
      const dog = f.dogs.length === 1 ? f.dogs[0] : undefined;
      const candidates = f.scene?.filter((item) => item.kind === kind && item.score >= .55) ?? [];
      const object = candidates.length === 1 ? candidates[0] : undefined;
      const prev = run.at(-1);
      if (!dog || dog.trackId === undefined || !object || f.cut ||
          (prev && (prev.track !== dog.trackId || f.at <= prev.at || f.at - prev.at > .55))) {
        if (run.length >= 3) runs.push(run);
        run = [];
      }
      if (!dog || dog.trackId === undefined || !object) continue;
      const gap = Math.hypot(
        dog.box.x + dog.box.w / 2 - object.box.x - object.box.w / 2,
        dog.box.y + dog.box.h / 2 - object.box.y - object.box.h / 2,
      );
      run.push({at:f.at, gap, track:dog.trackId});
    }
    if (run.length >= 3) runs.push(run);
    return runs.flatMap((r) => {
      const delta = r.at(-1)!.gap - r[0].gap;
      if (Math.abs(delta) < .07) return [];
      const label = sceneNames[kind as keyof typeof sceneNames];
      return [{
        label, track: r[0].track, start: r[0].at - offset, end:r.at(-1)!.at - offset,
        detail: delta < 0
          ? "Rozostup rámikov bol na konci menší."
          : "Rozostup rámikov bol na konci väčší.",
      }];
    });
  });
  const soundEvents = events.map((event) => ({
    start: event.start, end: event.end, label: vocalNames[event.vocal],
    faceMotion: mode === "video" ? faceMotionAtSound(frames, offset+event.start, offset+event.end) : null,
    phases: mode === "video" ? [
      intervalSummary(frames, Math.max(offset, offset + event.start - 10), offset + event.start),
      intervalSummary(frames, offset + event.start, offset + event.end),
      intervalSummary(frames, offset + event.end, Math.min(offset + duration, offset + event.end + 5)),
    ] : [],
  }));
  return {
    mode, audioAvailable, samples: frames.length, dogSamples: observed.length,
    scene, body, tracks, segments, interactions, soundEvents,
  };
}

/** A silent caption reports repeated, visible evidence only. Two neighbouring
 * timestamps must agree on one track; never use feedback or guesses. */
export function visualCaptionAt(frames: readonly BodyFrame[], at: number) {
  const movement = movementCaption(frames,at-.25,at+.25);
  if (movement) return movement;
  const local = frames.filter((f) => Math.abs(f.at - at) <= .51);
  if (local.length < 2 || local.some((f) => f.dogs.length !== 1)) return null;
  const id = local[0].dogs[0].trackId;
  if (id === undefined || local.some((f,i) => f.dogs[0].trackId !== id ||
      (i > 0 && (f.cut || f.at - local[i-1].at > .55)))) return null;
  const description = describeMoment(local, local[0].at, local.at(-1)!.at);
  if (description.multiple) return null;
  const text = description.detail.split(" · ").filter((part) =>
    /^(Sed|Stoj|Ľah)$|predok tela nízko|hlava (doprava|doľava) v obraze/.test(part),
  ).join(" · ");
  return text || null;
}

// Keep the diagnostic interpretation intact for the evidence report.
export function speechMoment(event: VocalEvent, result: ReturnType<typeof automaticMoment>, mixed: boolean,
  timing?: { index: number; previous?: VocalEvent; pulses?: readonly {start:number; end:number}[] },
) {
  if (timing && !mixed && result.phrase) {
    const key = result.phrase === "audio"
      ? audioPhrase(event, timing.previous, timing.pulses) : result.phrase;
    const caption = phraseFor(key, event, timing.index);
    const rhythm = key === "rapid" || key === "spaced"
      ? [`V úseku počuť ${timing.pulses?.length} impulzov. Prestávky sú ${key === "rapid" ? "krátke" : "dlhšie"}.`] : [];
    return { ...result, caption, playful: true, evidence: [...result.evidence, ...rhythm] };
  }
  if (!mixed && event.vocal !== "dog" && !result.caption.includes(": možn")) return result;
  const lines = {
    bark: "Hej, som tu!", growl: "Grrr…", whimper: "Počuješ ma?",
    howl: "Haló, je tam niekto?", yip: "Jaj!", dog: "Hej, počuješ ma?",
  };
  return {...result, caption: mixed ? "Haló?" : lines[event.vocal],
    meaning: result.caption + " " + result.meaning, playful: true};
}

function visualSpeech(cue: string) {
  if (cue.includes("sadá") || cue.includes("posadí")) return "Sadám si.";
  if (cue.includes("vstáva")) return "Už vstávam!";
  if (cue.includes("líha")) return "Idem si ľahnúť.";
  if (cue.includes("dvíha")) return "Dvíham hlavu.";
  if (cue.includes("skláňa")) return "Skláňam hlavu.";
  if (cue.includes("predok tela nízko")) return "Skláňam sa k zemi.";
  if (cue.includes("Sed")) return "Tu si posedím.";
  if (cue.includes("Ľah")) return "Tu si poležím.";
  if (cue.includes("Stoj")) return "Tu stojím.";
  return "Hlavu mám otočenú nabok.";
}

const activityLines: Record<string,string> = {
  sitting:"Tu si posedím.", standing:"Tu stojím.", lying_sleeping:"Tu si poležím.",
  walking_run:"Už idem!", playing_alone:"Hrám sa!", eating_drinking:"Dávam si niečo pod zub alebo na pitie.",
};

function bodyLine(frames: readonly BodyFrame[], at: number, windows: readonly MotionWindow[]) {
  const local = frames.filter(f=>Math.abs(f.at-at)<=.51);
  const observed = visualCaptionAt(frames,at);
  const invitation = silentInvitation(local);
  const track = local[0]?.dogs[0]?.trackId;
  const stable = track !== undefined && local.length>=2 && local.every((f,i)=>
    f.dogs.length===1 && f.dogs[0].trackId===track && f.dogs[0].score>=.55 &&
    (!i || (!f.cut && f.at>local[i-1].at && f.at-local[i-1].at<=.55)));
  const activity = stable && windows.find(w=>w.start<=at && at<w.end && w.track===track)?.activity;
  if (invitation && stable) return {caption:invitation.caption,body:invitation.meaning,label:"Odhad z reči tela"};
  if (activity && activityLines[activity] && !observed?.startsWith("Pes ") &&
      !/Sed|Stoj|Ľah/.test(observed ?? "")) {
    return {caption:activityLines[activity],body:motionNames[activity],label:"Odhad pohybu"};
  }
  if (observed) return {caption:visualSpeech(observed),body:observed,label:"Pozorovanie reči tela"};
  if (stable) return {caption:"Tu som!",body:"V obraze vidno psa. Jeho zámer sa nedá určiť.",label:"Hravý titulok z obrazu"};
}

export function automaticCues(
  events: VocalEvent[], moments: readonly (VocalInterpretation & {body:string; playful?:boolean})[],
  frames: readonly BodyFrame[], offset: number, duration: number, windows: readonly MotionWindow[] = [],
) {
  const cues = events.map((e,i) => ({
    start:e.start, end:captionEnd(events,i,duration), caption:moments[i].caption,
    label: moments[i].playful ? "Hravý titulok · odhad významu" : "Interpretácia Psipedia · istota " + moments[i].confidence,
    body:moments[i].body, visual:false,
  }));
  const soundCues = [...cues];
  for (let start=0; frames.length && start<duration; start+=.5) {
    const end=Math.min(start+.5,duration);
    if (soundCues.some((cue) => cue.start < end && cue.end > start)) continue;
    const at = offset+(start+end)/2;
    const line = bodyLine(frames,at,windows);
    if (!line) continue;
    const {body,caption,label} = line;
    const previous=cues.at(-1);
    if (previous?.visual && previous.body===body && previous.caption===caption && previous.end===start) previous.end=end;
    else cues.push({start,end,caption,label,body,visual:true});
  }
  return cues.sort((a,b)=>a.start-b.start);
}

export function buildAutomaticSubtitleFile(...args: Parameters<typeof automaticCues>) {
  return automaticCues(...args).map((cue,i)=>
    (i+1)+"\n"+srtTime(cue.start)+" --> "+srtTime(cue.end)+"\n["+cue.label+"] "+cue.caption+
    (cue.body ? "\n"+cue.body : "")+"\n"
  ).join("\n");
}
