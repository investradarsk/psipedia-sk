import type { PhraseKey } from "./dog-voice-phrases.ts";
import { facialMuzzleRegion } from "./dog-voice-face-motion.ts";
import {
  classifyBarkSequence,
  HARSH_ROUGHNESS,
  TONAL_TONALITY,
  interpretKeypoints,
  quadrupedKeypoints,
} from "./dog-voice-evidence.ts";
import type { VideoFrame } from "./dog-voice-analysis-client";
import type { BodyFrame } from "./dog-voice-body-client";
import { bodySignals, type BodySignal } from "./dog-voice-body.ts";
import {
  interpretVocalEvent,
  uncertainNote,
  type Context,
  type VocalEvent,
  type VocalInterpretation,
} from "./dog-voice-lab.ts";

const postureNames = { sit: "Sed", lie: "Ľah", stand: "Stoj" };
export function closestBodyFrame(frames: readonly BodyFrame[], at: number) {
  let nearest: BodyFrame | undefined;
  for (const frame of frames) {
    const distance = Math.abs(frame.at - at);
    if (distance <= 0.251 && (!nearest || distance < Math.abs(nearest.at - at))) nearest = frame;
  }
  return nearest;
}

function face(frame: BodyFrame) {
  if (frame.dogs.length !== 1) return;
  const { box, anatomy } = frame.dogs[0];
  const nose = anatomy?.points.find((p) => p.id === 2);
  const eye = anatomy?.points.find((p) => p.id === 0 || p.id === 1);
  const neck = anatomy?.points.find((p) => p.id === 3);
  if (!nose || !eye || !neck || !box.w || !box.h) return;
  if (nose.x < box.x || nose.x > box.x + box.w || nose.y < box.y || nose.y > box.y + box.h) return;
  return { box, nose, eye, neck };
}

// A moving patch can drift onto a hand or the background. Anchor to a visible
// nose and eye instead. Never replace a region chosen by the user.
export function alignMuzzle(frame: VideoFrame, sample?: BodyFrame): VideoFrame {
  if (frame.muzzle && !frame.automaticRegion) return frame;
  const base = {
    ...frame,
    dog: sample?.dogs[0]?.box ?? null,
    muzzle: null,
    motion: null,
    automaticRegion: false,
  };
  const detail = sample?.dogs.length === 1 && sample.dogs[0].face;
  const contour = detail ? facialMuzzleRegion(detail) : null;
  if (contour) return { ...base, automaticRegion: true, muzzle: contour };
  const head = sample && face(sample);
  if (!head) return base;
  const { nose, eye, box } = head;
  const w = Math.min(box.w * 0.5, Math.max(box.w * 0.19, Math.abs(nose.x - eye.x) * 1.6));
  const h = Math.min(box.h * 0.5, Math.max(box.h * 0.29, Math.abs(nose.y - eye.y) * 1.6));
  const x = Math.max(0, Math.min(1 - w, nose.x * 0.7 + eye.x * 0.3 - w / 2));
  const y = Math.max(0, Math.min(1 - h, nose.y * 0.7 + eye.y * 0.3 - h / 2));
  return { ...base, automaticRegion: true, muzzle: { x, y, w, h } };
}

function bow(frame: BodyFrame) {
  const anatomy = frame.dogs[0]?.anatomy;
  if (!anatomy || anatomy.posture === "sit" || anatomy.posture === "lie") return false;
  const points = Object.fromEntries(anatomy.points.map((p) => [quadrupedKeypoints[p.id], p]));
  return interpretKeypoints(points).playBow;
}

// Work in source time. A clipped sound uses relative seconds, body samples use absolute seconds.
export function describeMoment(frames: readonly BodyFrame[], start: number, end: number) {
  const local = frames.filter((f) => f.at >= start - 0.25 && f.at <= end + 0.25);
  const multiSamples = local.filter((f) => f.dogs.length > 1);
  const multiple = multiSamples.length > 0;
  if (multiple) {
    // Keep source attribution uncertain even for an isolated candidate,
    // but do not claim a second dog when only one frame shows two boxes.
    const corroborated = frames.filter((f) =>
      f.at >= start - 0.55 && f.at <= end + 0.55 && f.dogs.length > 1,
    ).length >= 2;
    return {
      multiple,
      detail: corroborated
        ? "Viac psov v zábere. Zdroj zvuku je neistý."
        : "Nejednoznačná druhá detekcia psa. Zdroj zvuku je neistý.",
    };
  }
  const visible = local.filter((f) => f.dogs.length === 1);
  if (!visible.length)
    return {
      multiple,
      detail: frames.length ? "V tomto okamihu sa psa nepodarilo rozpoznať." : "",
    };
  const tracks = new Set(visible.map((f) => f.dogs[0].trackId).filter(Boolean));
  if (tracks.size > 1)
    return { multiple: true, detail: "Sledovanie sa prerušilo. Nemožno potvrdiť rovnakého psa." };
  const postures = visible.map((f) => f.dogs[0].anatomy?.posture);
  const posture = postures[0];
  const parts: string[] = [];
  if (posture && postures.every((p) => p === posture)) {
    parts.push(postureNames[posture] + (visible.length === 1 ? " (jedna snímka)" : ""));
  } else if (new Set(postures.filter(Boolean)).size > 1) {
    parts.push("Odhady postoja sa líšia");
  } else parts.push("Postoj neurčený");

  const repeatedBow = visible.length >= 2 && visible.length === local.length && visible.every(bow);
  if (repeatedBow) parts.push("predok tela nízko, zadok hore");
  const facing = visible.map((f) => {
    const head = face(f);
    if (!head) return 0;
    const dx = (head.nose.x - head.neck.x) / head.box.w;
    return Math.abs(dx) > 0.18 ? Math.sign(dx) : 0;
  });
  const measured = facing.filter(Boolean);
  if (measured.length >= 2 && measured.every((d) => d === measured[0]))
    parts.push(measured[0] > 0 ? "hlava doprava v obraze" : "hlava doľava v obraze");
  else if (measured.length === 1) {
    const direction = measured[0];
    parts.push(direction === 1 ? "hlava doprava (1 snímka)" : "hlava doľava (1 snímka)");
  } else if (
    measured.length === 0 &&
    visible.some((f) => f.dogs[0].anatomy?.points.some((p) => p.id === 2))
  ) {
    parts.push("viditeľný nos");
  }
  const heights = visible.map((f) => {
    const { anatomy, box } = f.dogs[0];
    const nose = anatomy?.points.find((p) => p.id === 2);
    const neck = anatomy?.points.find((p) => p.id === 3);
    return nose && neck && box.h > 0 ? (nose.y - neck.y) / box.h : null;
  });
  if (heights.length >= 2 && heights.every((h) => h !== null && h > 0.12))
    parts.push("nos pod úrovňou krku");
  if (heights.length >= 2 && heights.every((h) => h !== null && h < -0.12))
    parts.push("nos nad úrovňou krku");
  return { multiple, repeatedBow, detail: parts.join(" · ") };
}

function nearNose(f: BodyFrame, kind: "sports ball" | "bowl") {
  const dog = f.dogs[0];
  const nose = dog.anatomy?.points.find((p) => p.id === 2);
  if (!nose || !dog.anatomy?.points.some((p) => p.id === 0 || p.id === 1)) return false;
  return f.scene?.some((o) => {
    if (o.kind !== kind || o.score < 0.55) return false;
    const b = o.box;
    // Distance to the observed box, relative to the dog in the same frame.
    const dx = Math.max(0, b.x - nose.x, nose.x - b.x - b.w);
    const dy = Math.max(0, b.y - nose.y, nose.y - b.y - b.h);
    return Math.hypot(dx / dog.box.w, dy / dog.box.h) <= 0.2;
  });
}

// No audio event is synthesized. The silent summary never enters the sound timeline.
export function silentInvitation(frames: readonly BodyFrame[]) {
  if (frames.some((f) => f.dogs.length > 1)) return;
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1],
      b = frames[i];
    const id = a.dogs[0]?.trackId;
    if (
      !id ||
      id !== b.dogs[0]?.trackId ||
      b.cut ||
      b.at <= a.at ||
      b.at - a.at > 0.55 ||
      !bow(a) ||
      !bow(b) ||
      nearNose(a, "bowl") ||
      nearNose(b, "bowl")
    )
      continue;
    const ball = nearNose(a, "sports ball") && nearNose(b, "sports ball");
    return {
      at: a.at,
      caption: ball ? "Zahráme sa s loptičkou?" : "Zahráme sa?",
      meaning:
        "Na dvoch po sebe idúcich snímkach je predná časť tela nízko a zadná vyššie. " +
        (ball ? "Pri nose opakovane vidno loptu. " : "") +
        "Môže ísť aj o naťahovanie.",
    };
  }
}

// These are editorial hypotheses. A window of audio is not a word or a speaker ID.
function requestAtSound(
  event: VocalEvent,
  frames: readonly BodyFrame[],
  offset: number,
  context: Context,
  note: string,
  play: boolean,
  discomfort: boolean,
) {
  const local = frames.filter(
    (f) => f.at >= offset + event.start - 0.5 && f.at <= offset + event.end + 0.25,
  );
  const track = local[0]?.dogs[0]?.trackId;
  if (
    !track ||
    local.length < 2 ||
    local.some(
      (f, i) =>
        f.dogs.length !== 1 ||
        f.dogs[0].trackId !== track ||
        (i > 0 && (f.cut || f.at - local[i - 1].at > 0.55 || f.at <= local[i - 1].at)),
    )
  )
    return;
  const heads = local.filter((f) => {
    const ids = f.dogs[0].anatomy?.points.map((p) => p.id) ?? [];
    return ids.includes(2) && (ids.includes(0) || ids.includes(1));
  });
  const atSound = (f: BodyFrame) =>
    f.at >= offset + event.start - 0.1 && f.at <= offset + event.end + 0.1;
  if (heads.length < 2 || !heads.some(atSound)) return;
  const near = (kind: "sports ball" | "bowl") => {
    const matches = heads.filter((f) => {
      return nearNose(f, kind);
    });
    return matches.length >= 2 && matches.some(atSound);
  };
  const clean = note
    .slice(0, 1001)
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
  if (uncertainNote(clean)) return;
  const whine = event.vocal === "whimper" || event.vocal === "yip";
  const bark = event.vocal === "bark";
  if ((!bark && !whine) || !(event.score >= 0.35)) return;
  const explain = (caption: string, reason: string, alternative: string) => ({
    caption,
    meaning:
      (bark ? "Pri štekaní" : event.vocal === "whimper" ? "Pri kňučaní" : "Pri krátkom zvuku") +
      " opakovane vidno oko a nos psa. " +
      reason,
    alternative,
    confidence: "nízka" as const,
    specific: true as const,
  });
  if (discomfort && whine)
    return explain(
      "Nie je mi príjemne. Daj mi chvíľu.",
      "Označili ste aj viacero prejavov napätia. Príčinu z videa neurčíme.",
      "Môže ísť o neistotu alebo reakciu na podnet. Záznam nepotvrdzuje bolesť ani chorobu.",
    );
  if (
    !["play", "unknown", "attention"].includes(context) ||
    /\b(stuh\w*|vrci\w*|vrcal\w*|boji\w*|bolest\w*|zlak\w*|strach|brani\w*|ustup\w*|zran\w*|chory|chora|zvon\w*|zazvon\w*|navstev\w*)\b/.test(
      clean,
    )
  )
    return;
  const ball = near("sports ball"),
    bowl = near("bowl");
  const fetchNote = /\b(lopt\w*|aport\w*)\b/.test(clean);
  const treat = /\b(pamlso?k\w*|maskrt\w*|odmen\w*)\b/.test(clean);
  const kibble = /\b(granul\w*|krmiv\w*)\b/.test(clean);
  const outside =
    /\b(von|venc\w*|prechadzk\w*|voditk\w*|vodzk\w*|vyvenc\w*|cika\w*|vycika\w*)\b/.test(clean);
  if (
    [ball || fetchNote, bowl || treat || kibble, outside].filter(Boolean).length !== 1 ||
    (treat && kibble)
  )
    return;
  if (
    (ball || fetchNote) &&
    bark &&
    (context === "unknown" || context === "play") &&
    (play ||
      (ball && fetchNote) ||
      (fetchNote && /\b(prinies\w*|donies\w*|aport\w*|hodil\w*|polozil\w*)\b/.test(clean)))
  ) {
    return explain(
      "Hoď mi loptičku!",
      (ball ? "Pri nose opakovane vidno loptu. " : "") +
        (play
          ? ball
            ? "Poloha tela alebo označené prejavy naznačujú hru."
            : "Poloha tela alebo označené prejavy naznačujú hru a v opise spomínate loptu."
          : "Hru s loptičkou naznačuje váš opis."),
      "Pes môže hračku len držať alebo si pýtať pozornosť.",
    );
  }
  if (ball && bark && heads.every((f) => f.dogs[0].anatomy?.posture === "sit"))
    return explain(
      "Zahráme sa s loptičkou?",
      "Pes sedí a pri nose opakovane vidno loptu.",
      "Môže len čakať na pokyn. Samotné sedenie neprezrádza zámer.",
    );
  if (context === "play" || play) return;
  if (
    outside &&
    /\b(dver\w*|vchod\w*|brank\w*|voditk\w*|vodzk\w*)\b/.test(clean) &&
    !/\b(zvon\w*|zazvon\w*|klop\w*|navstev\w*)\b/.test(clean)
  ) {
    const toilet =
      /\b(cika\w*|vycika\w*)\b/.test(clean) && /\b(zvycajne|vzdy|bezne|pravidelne)\b/.test(clean);
    return explain(
      toilet ? "Pustíš ma von? Potrebujem sa vycikať." : "Pôjdeme von?",
      "Váš opis spája tento prejav s odchodom von." +
        (toilet ? " Spomínate aj obvyklý signál pred cikaním." : ""),
      "Môže ísť aj o reakciu na niečo vonku. Zo zvuku sa potreba vyvenčiť nedá potvrdiť.",
    );
  }
  if (
    (treat || kibble) &&
    (bowl || /\b(drz\w*|ukaz\w*|syp\w*|nasyp\w*|priprav\w*|v ruke|trenu\w*)\b/.test(clean))
  )
    return explain(
      treat ? "Dáš mi pamlsok?" : "Dáš mi granule?",
      (bowl ? "Pri nose opakovane vidno misku. " : "") +
        (treat ? "Pamlsok alebo odmenu uvádzate v opise." : "Krmivo uvádzate v opise."),
      "Môže ísť o očakávanie alebo snahu získať pozornosť. Hlad sa tým nepotvrdzuje.",
    );
  if (bowl)
    return explain(
      "Pozrieš sa mi do misky?",
      "Pri nose opakovane vidno misku. Jej obsah nepoznáme.",
      "Pes môže misku iba skúmať. Nedá sa rozlíšiť hlad od smädu.",
    );
}

export function interpretMoment(
  event: VocalEvent,
  context: Context,
  options: {
    events: VocalEvent[];
    frames: readonly BodyFrame[];
    offset: number;
    interference?: readonly string[];
    situation?: string;
    globalCaution?: boolean;
    reportedDogs?: number;
    signals?: readonly BodySignal[];
    breed?: string;
    dogLabel?: string;
  },
): VocalInterpretation & { body: string; specific?: boolean; phrase?: PhraseKey | "audio" } {
  const { frames, offset, events, breed, dogLabel } = options;
  const scene = describeMoment(frames, offset + event.start, offset + event.end);
  const cues = new Set(scene.multiple ? [] : options.signals);
  const marked = bodySignals.filter(([id]) => cues.has(id)).map(([, label]) => label);
  const body = scene.detail;
  const summary = [body, marked.length ? "Označené pri zvuku: " + marked.join(", ") : ""]
    .filter(Boolean)
    .join(". ");
  const result = interpretVocalEvent(event, context, {
    events,
    breed,
    dogLabel,
    bodySummary: summary,
  });
  const base = { ...result, body };
  if (options.interference?.length) {
    return {
      ...base,
      confidence: "nízka",
      caption: "Možný psí zvuk v zmiešanej nahrávke.",
      meaning: "V zvukovom okne sú aj ďalšie signály. Zdroj ani význam nie sú spoľahlivo určené.",
      evidence: [
        result.evidence[0],
        "Možný prekrývajúci sa zvuk: " + options.interference.join(", "),
        summary,
      ].filter(Boolean),
    };
  }
  if (options.reportedDogs !== undefined && options.reportedDogs !== 1)
    return {
      ...base,
      confidence: "nízka",
      caption: "Zdroj zvuku je neistý.",
      meaning: "Podľa uvedeného počtu psov nevieme priradiť prejav jedinému psovi.",
      evidence: [result.evidence[0], "Uvedený počet psov: " + options.reportedDogs],
    };
  if (scene.multiple)
    return {
      ...base,
      confidence: "nízka",
      caption: "Zdroj zvuku je neistý.",
      evidence: [result.evidence[0], scene.detail],
      meaning: scene.detail,
    };
  const play =
    (scene.repeatedBow || cues.has("bow")) &&
    (cues.has("loose") || cues.has("tailLoose") || cues.has("reciprocal"));
  const caution =
    [
      "stiff",
      "avoid",
      "tucked",
      "tailStiff",
      "weightBack",
      "whaleEye",
      "piloerection",
      "weightForward",
    ].some((id) => cues.has(id as BodySignal)) ||
    (cues.has("earsBack") && cues.has("lip"));
  const discomfort =
    (cues.has("tucked") || cues.has("weightBack") || cues.has("avoid")) &&
    (cues.has("stiff") || cues.has("earsBack") || cues.has("lip") || cues.has("whaleEye"));
  const nearbyBarks = events.filter(
    (e) => e.vocal === "bark" && Math.abs(e.start - event.start) <= 3,
  );
  const alertRun =
    event.vocal === "bark" &&
    nearbyBarks.length >= 3 &&
    classifyBarkSequence(nearbyBarks).pattern === "poplach/frustrácia";
  const request = requestAtSound(
    event,
    frames,
    offset,
    context,
    event.start <= 10 ? (options.situation ?? "") : "",
    play || Boolean(scene.repeatedBow),
    discomfort,
  );
  if (
    request &&
    (discomfort ||
      (!caution &&
        !alertRun &&
        !options.globalCaution &&
        !cues.has("headTurn") &&
        !cues.has("earsBack") &&
        !cues.has("lip")))
  )
    return { ...base, ...request, evidence: [...base.evidence, request.meaning] };
  if ((alertRun || options.globalCaution) && !caution && (play || context === "play" || request))
    return {
      ...base,
      confidence: "nízka",
      caption: "Daj mi chvíľu.",
      meaning: alertRun
        ? "Rýchle drsnejšie štekanie môže sprevádzať aj rozrušenie. Konkrétna prosba je neistá."
        : "V zázname ste označili aj možné napätie. Nevieme, či súvisí práve s týmto zvukom.",
    };
  if (caution && (play || context === "play"))
    return {
      ...base,
      confidence: "nízka",
      caption: "Zmiešané signály. Daj mi chvíľu.",
      meaning: "Pri tomto zvuku ste označili aj možné známky napätia. Doprajte psovi prestávku.",
    };
  if (caution)
    return {
      ...base,
      confidence: "nízka",
      caption: "Možno potrebujem viac priestoru.",
      meaning: "Označené prejavy môžu sprevádzať neistotu. Samotný zvuk príčinu neprezradí.",
    };
  if (
    play &&
    (event.vocal === "bark" || event.vocal === "growl") &&
    (context === "play" || context === "unknown")
  )
    return {
      ...base,
      confidence: "nízka",
      caption: "Zahráme sa?",
      meaning: "Úklona a uvoľnenosť alebo striedanie rolí môžu spolu so zvukom naznačovať hru.",
    };
  if (scene.repeatedBow && event.vocal === "bark" && (context === "unknown" || context === "play"))
    return {
      ...base,
      confidence: "nízka",
      phrase: "bow",
      caption: "Možno ťa pozývam do hry.",
      meaning:
        "Pri štekaní zostáva predok tela nižšie než zadná časť. Podobne môže vyzerať aj naťahovanie.",
    };
  if (context === "unknown" && event.vocal === "bark") {
    // Only use a local run of barks. Do not mix in unrelated calls elsewhere in the recording.
    const index = events.indexOf(event);
    if (index >= 0) {
      let left = index,
        right = index;
      while (
        left > 0 &&
        events[left - 1].vocal === "bark" &&
        events[left].start - events[left - 1].end <= 3
      )
        left--;
      while (
        right + 1 < events.length &&
        events[right + 1].vocal === "bark" &&
        events[right + 1].start - events[right].end <= 3
      )
        right++;
      const series = events.slice(left, right + 1);
      const ambiguous = frames.some(
        (f) =>
          f.dogs.length > 1 &&
          f.at >= offset - 0.25 + events[left].start &&
          f.at <= offset + events[right].end + 0.25,
      );
      if (!ambiguous && series.length >= 3) {
        const { pattern } = classifyBarkSequence(series);
        if (pattern === "poplach/frustrácia")
          return {
            ...base,
            phrase: index === left ? "alert" : "alertMore",
            caption: index === left ? "Pozor, niečo sa deje!" : "Stále ma to rozrušuje.",
            meaning:
              "Rýchla séria drsnejších štekov môže byť reakciou na podnet alebo prejavom frustrácie.",
          };
        if (pattern === "kontakt/hra")
          return {
            ...base,
            phrase: index === left ? "contact" : "contactMore",
            caption: index === left ? "Si tam?" : "Ozveš sa mi?",
            meaning: "Tonálnejší štekot s prestávkami môže sprevádzať pokus o kontakt alebo hru.",
          };
      }
    }
  }
  if (context === "unknown" && event.vocal !== "dog" && !scene.multiple) {
    const observed = frames.filter(
      (f) => f.at >= offset + event.start - 0.25 && f.at <= offset + event.end + 0.25,
    );
    const id = observed[0]?.dogs[0]?.trackId;
    const repeatedFace =
      id &&
      observed.length >= 2 &&
      observed.every((f) => f.dogs.length === 1 && f.dogs[0].trackId === id && face(f));
    if (event.score >= 0.35 && (repeatedFace || event.acoustic)) {
      const rough = event.acoustic && event.acoustic.roughness >= HARSH_ROUGHNESS;
      const tonal = event.acoustic && event.acoustic.tonality >= TONAL_TONALITY && !rough;
      const voices = {
        bark: rough
          ? "Hej, čo sa deje?"
          : tonal || repeatedFace
            ? "Všimneš si ma?"
            : "Hej, som tu!",
        whimper: "Všimneš si ma?",
        yip: "Počkaj chvíľku!",
        howl: "Haló, počuješ ma?",
        growl: "Daj mi trochu priestoru.",
      };
      return { ...base, phrase: "audio", caption: voices[event.vocal] };
    }
  }
  return context === "unknown" ? { ...base, phrase: "audio" } : base;
}
