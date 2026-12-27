import type { Box, Context, VocalEvent } from "./dog-voice-lab";
import type { SceneClass, SceneObject } from "./dog-voice-detector-client";
import { breedCautions } from "./dog-breed-cautions.ts";
import {
  displacementCluster,
  interpretKeypoints,
  type Keypoint,
  type QuadrupedKeypoint,
} from "./dog-voice-evidence.ts";

/** Visible evidence, not a calibrated model of emotions or speech. */
export const bodySignals = [
  ["bow", "Predná časť tela je nízko, zadok hore"],
  ["loose", "Uvoľnené telo a pružný pohyb"],
  ["reciprocal", "Psy sa striedajú, robia prestávky a obaja sa vracajú"],
  ["stiff", "Strnulé telo alebo náhle stuhnutie"],
  ["avoid", "Odvracia sa alebo sa snaží vzdialiť"],
  ["tucked", "Chvost je stiahnutý k telu"],
  ["earsBack", "Uši pritlačené dozadu"],
  ["lip", "Olizovanie pyskov alebo zívanie"],
  ["relaxed", "Uvoľnená papuľa a prirodzená poloha uší"],
  ["tailLoose", "Chvost sa hýbe voľne a celé telo je mäkké"],
  ["tailStiff", "Chvost je vysoko, tuhý alebo sa hýbe len krátko a rýchlo"],
  ["weightForward", "Váha tela je dopredu a pes sa uprene pozerá"],
  ["weightBack", "Váha tela je dozadu, pes sa krčí alebo cúva"],
  ["whaleEye", "Vidno bielko oka pri odvrátenej hlave"],
  ["piloerection", "Srsť na chrbte alebo kohútiku je naježená"],
  ["pawLift", "Jedna predná labka je zdvihnutá"],
  ["headTurn", "Pes odvracia hlavu alebo pohľad"],
] as const;
export type BodySignal = (typeof bodySignals)[number][0];
export function interpretBody(rawSignals: readonly BodySignal[], breed = "") {
  // Duplicate ticks of the same cue are one observation, not independent evidence.
  const signals = [...new Set(rawSignals)];
  const has = (id: BodySignal) => signals.includes(id);
  const labels = new Map<string, string>(bodySignals);
  const evidence = signals.map((signal) => labels.get(signal) ?? signal);
  evidence.push(...displacementCluster(signals).evidence);
  evidence.push(...breedCautions(breed));
  const concernCues = (
    [
      "stiff",
      "avoid",
      "tucked",
      "tailStiff",
      "weightForward",
      "weightBack",
      "whaleEye",
      "piloerection",
    ] as const
  ).filter(has);
  const concern = concernCues.length > 0;
  const play = has("bow") && (has("loose") || has("reciprocal") || has("tailLoose"));
  const finish = (
    title: string,
    detail: string,
    confidence: "nízka" | "stredná",
    alternative: string,
  ) => ({ title, detail, confidence, alternative, evidence });
  if (concern)
    return finish(
      play ? "Zmiešané signály" : "Možný nepokoj alebo potreba odstupu",
      "Viditeľné znaky môžu sprevádzať neistotu alebo napätie. Doprajte psovi priestor; nevyvodzujte bezpečnosť iba zo záberu. Vrtieci chvost pri tuhom tele, naježení a tvrdom pohľade nie je dôkaz priateľskosti.",
      concernCues.length >= 3 && !play ? "stredná" : "nízka",
      "Môže ísť aj o silné vzrušenie, frustráciu alebo reakciu na podnet mimo záberu. Pri eskalácii kontakt ukončite a zvážte trénera alebo veterinára.",
    );
  if (play)
    return finish(
      "Možná výzva na hru",
      "Hracia úklona a uvoľnený pohyb spolu podporujú túto interpretáciu. Sledujte aj reakciu druhého psa, prestávky a dobrovoľné striedanie rolí.",
      "stredná",
      "Ak druhý pes ustupuje, stuhne alebo sa prestane vracať, môže žiadať prestávku napriek hracej úklone prvého psa.",
    );
  if (has("bow"))
    return finish(
      "Postoj pripomína hraciu úklonu",
      "Bez následnej reakcie a pohybu nemožno potvrdiť zámer.",
      "nízka",
      "Môže ísť aj o naťahovanie, neistotu alebo prípravu na pohyb iným smerom.",
    );
  if (has("earsBack") || has("lip") || has("pawLift") || has("headTurn"))
    return finish(
      "Signály vyžadujú kontext",
      "Odvrátenie hlavy, oblizovanie, zívanie či zdvihnutá labka môžu sprevádzať neistotu alebo snahu situáciu upokojiť, ale majú aj iné príčiny. Samostatne neukazujú spoľahlivo emocionálny stav.",
      "nízka",
      "Môže ísť o bežný pohyb, očakávanie, pach, únavu alebo zdravotný problém.",
    );
  if ((has("loose") || has("tailLoose")) && has("relaxed"))
    return finish(
      "Možné uvoľnenie",
      "Kombinácia pozorovaných signálov je zlučiteľná s uvoľneným držaním tela.",
      "stredná",
      "Aj uvoľnene vyzerajúci pes môže zmeniť reakciu pri priblížení alebo dotyku; sledujte, či môže dobrovoľne odísť.",
    );
  return finish(
    "Nedostatok podkladov",
    "Z dostupných znakov sa zatiaľ nedá rozumne určiť, čo pes komunikuje.",
    "nízka",
    "Označte viac súčasne viditeľných znakov a doplňte, čo sa dialo pred záznamom.",
  );
}

/**
 * Automatic posture estimate from the dog's silhouette inside the detection
 * box. Features are measured in the browser (see dog-voice-body-client.ts);
 * this module only interprets them, so it stays unit-testable. It is a
 * geometric estimate, not an anatomical pose model: ears and fine tail
 * carriage cannot be read reliably from an outline.
 */
export type PostureFeatures = {
  /** Detection box height / width. */
  aspect: number;
  /** Foreground share of the box, 0..1. */
  fill: number;
  /** Silhouette width in the top / middle / base band, as a share of box width. */
  topWidth: number;
  midWidth: number;
  baseWidth: number;
  centroidX: number;
  centroidY: number;
  /** Head-band centroid minus whole-body centroid, -1..1. */
  headOffsetX: number;
  /** Empty columns between the legs in the bottom band, 0..1. */
  legGap: number;
  /** Side protrusion in the tail region beyond the body core, share of width. */
  tailReach: number;
  /** Vertical position of that protrusion, 0 top .. 1 bottom. */
  tailY: number;
  /** How cleanly the silhouette separated from the background, 0..1. */
  maskQuality: number;
  /** Box-centre movement since the previous sampled frame, if video. */
  movement?: number;
};
export type Posture = "sediaci" | "stojaci" | "ležiaci" | "neurčený";
export function estimatePosture(
  features: PostureFeatures | null | undefined,
  context = "unknown",
  breed = "",
) {
  const evidence: string[] = [];
  const finish = (
    posture: Posture,
    title: string,
    detail: string,
    confidence: "nízka" | "stredná",
    alternative: string,
  ) => ({ posture, title, detail, confidence, alternative, evidence });
  if (!features || features.maskQuality < 0.35 || features.fill < 0.12 || features.fill > 0.92)
    return finish(
      "neurčený",
      "Postoj sa z obrysu nepodarilo určiť",
      "Silueta psa sa od pozadia neoddelila dostatočne čisto, takže automatický odhad postoja by bol hádaním.",
      "nízka",
      "Pomôže ostrejší záber celého tela proti jednoliatemu pozadiu, prípadne označte viditeľné znaky nižšie.",
    );
  const f = features;
  // Weights calibrated 2026-12-26 on 21 visually checked Wikimedia Commons
  // photos (CC0/CC BY/public domain; docs/dog-voice-validation.md). In that
  // sample a tall box separated sitting dogs best, leg gaps were unreliable
  // on grass (legs merge with the background cluster), and lying dogs had a
  // wide, low-fill silhouette. Small sample: treat as calibration, not proof.
  const scores: Record<Exclude<Posture, "neurčený">, number> = {
    sediaci:
      (f.aspect >= 1.35 ? 3 : f.aspect >= 1.15 ? 1 : 0) +
      (f.baseWidth > f.topWidth * 1.25 ? 1 : 0) +
      (f.legGap < 0.12 ? 1 : 0),
    stojaci:
      (f.legGap >= 0.18 ? 2 : f.legGap >= 0.08 ? 1 : 0) +
      (f.aspect >= 0.6 && f.aspect <= 1.25 ? 1 : 0) +
      (f.midWidth >= 0.55 ? 1 : 0) +
      (f.centroidY <= 0.55 ? 1 : 0),
    ležiaci:
      (f.aspect <= 0.85 ? 2 : f.aspect <= 1.05 ? 1 : 0) +
      (f.fill <= 0.45 ? 1 : 0) +
      (f.baseWidth >= 0.75 ? 1 : 0) +
      (f.legGap < 0.12 ? 1 : 0),
  };
  const ranked = (Object.entries(scores) as [Exclude<Posture, "neurčený">, number][]).sort(
    (a, b) => b[1] - a[1],
  );
  const [posture, score] = ranked[0];
  evidence.push(
    `Obrys: pomer výšky a šírky ${f.aspect.toFixed(2)}, šírka hore/v strede/dole ` +
      `${Math.round(f.topWidth * 100)}/${Math.round(f.midWidth * 100)}/${Math.round(f.baseWidth * 100)} % rámika, ` +
      `medzery medzi nohami ${Math.round(f.legGap * 100)} %.`,
  );
  if (Math.abs(f.headOffsetX) >= 0.14)
    evidence.push(
      "Hlava je v obryse výrazne posunutá do strany – pes sa pravdepodobne pozerá alebo otáča bokom.",
    );
  else if (Math.abs(f.headOffsetX) <= 0.06)
    evidence.push("Hlava je približne v osi tela, bez výrazného otočenia do strany.");
  if (Math.abs(f.centroidX - 0.5) >= 0.09)
    evidence.push(
      "Ťažisko siluety je posunuté do strany, váha tela teda nie je rozložená rovnomerne.",
    );
  if (f.tailReach >= 0.12)
    evidence.push(
      f.tailY <= 0.45
        ? "V oblasti chvosta obrys vyčnieva vysoko – môže ísť o vysoko nesený chvost, ale aj o inú časť tela či pozadie."
        : f.tailY >= 0.7
          ? "V oblasti chvosta obrys vyčnieva nízko pri zemi – môže ísť o nízko nesený chvost, ale aj o nohu či pozadie."
          : "V oblasti chvosta obrys vyčnieva do strany; presné nesenie chvosta z obrysu neurčíme.",
    );
  if (f.movement !== undefined)
    evidence.push(
      f.movement < 0.01
        ? "Postoj sa počas analyzovaného úseku takmer nemení."
        : f.movement > 0.06
          ? "Poloha psa sa počas úseku výrazne mení; môže sa hýbať aj kamera."
          : "Poloha psa sa počas úseku mierne mení.",
    );
  evidence.push("Uši a jemné nesenie chvosta sa z obrysu spoľahlivo nečítajú.");
  evidence.push(...breedCautions(breed));
  if (score < 3 || score - ranked[1][1] < 1)
    return finish(
      "neurčený",
      "Postoj psa je z obrysu nejednoznačný",
      "Namiešané znaky sediaceho, stojaceho a ležiaceho postoja sa prekrývajú, napríklad pri pohľade spredu alebo čiastočnom prekrytí.",
      "nízka",
      "Iný uhol záberu celého tela alebo video s pohybom by postoj rozlíšili lepšie.",
    );
  const confidence = score >= 5 && f.maskQuality >= 0.6 ? "stredná" : "nízka";
  const intents: Record<Exclude<Posture, "neurčený">, Record<string, [string, string]>> = {
    sediaci: {
      attention: [
        "Sediaci pes pravdepodobne pokojne sleduje alebo čaká",
        "Sediaci postoj s hlavou v osi tela býva pri pozornom sledovaní človeka alebo očakávaní ďalšieho diania.",
      ],
      alert: [
        "Sediaci pes pozorne sleduje podnet",
        "Sedenie pri reakcii na podnet naznačuje sústredené pozorovanie skôr než okamžitú akciu.",
      ],
      play: [
        "Sediaci pes pri hre môže čakať na ďalší krok",
        "Pri hre sedenie často znamená prestávku alebo očakávanie hračky či partnera.",
      ],
      distance: [
        "Sediaci pes si môže držať odstup",
        "Ak pes sedí a zároveň sa odvracia alebo cúva, môže žiadať priestor; samotné sedenie to nepotvrdzuje.",
      ],
      alone: [
        "Sediaci pes pri odlúčení môže čakať",
        "Sedenie samo osebe nepotvrdzuje stres z odlúčenia; rozhoduje trvanie, nepokoj a ďalšie prejavy.",
      ],
      unknown: [
        "Sediaci pes pravdepodobne pokojne pozoruje alebo čaká",
        "Zo sediaceho postoja bez ďalšieho kontextu najpravdepodobnejšie vychádza pokojné pozorovanie alebo čakanie.",
      ],
    },
    stojaci: {
      attention: [
        "Stojaci pes je pripravený reagovať",
        "Stojaci postoj pri kontakte znamená pripravenosť priblížiť sa, nasledovať alebo reagovať na človeka.",
      ],
      alert: [
        "Stojaci pes pravdepodobne hodnotí podnet",
        "Stojaci, nehybný postoj pri podnete býva hodnotením situácie; napätie tela rozhoduje medzi zvedavosťou a neistotou.",
      ],
      play: [
        "Stojaci pes pri hre je pripravený pokračovať",
        "Stojaci postoj pri hre naznačuje pripravenosť na pohyb; hracia úklona by pozvanie do hry potvrdila.",
      ],
      distance: [
        "Stojaci pes si môže strážiť priestor",
        "Ak stojí stuhnuto alebo s váhou dopredu, môže žiadať odstup; doprajte mu priestor.",
      ],
      alone: [
        "Stojaci pes pri odlúčení môže byť nepokojný",
        "Dlhé státie pri odlúčení môže sprevádzať nepokoj, ale aj bežné pozorovanie okolia.",
      ],
      unknown: [
        "Stojaci pes je ostražitý alebo pripravený reagovať",
        "Stojaci postoj bez kontextu najčastejšie znamená ostražitosť alebo pripravenosť na ďalší pohyb.",
      ],
    },
    ležiaci: {
      attention: [
        "Ležiaci pes pravdepodobne odpočíva pri človeku",
        "Ležanie pri kontakte býva odpočinkom; sledujte, či môže dobrovoľne odísť.",
      ],
      alert: [
        "Ležiaci pes sleduje podnet z pokoja",
        "Ležanie pri podnete naznačuje, že pes situáciu zatiaľ nerieši akciou.",
      ],
      play: [
        "Ležiaci pes pri hre môže mať prestávku",
        "Pri hre ležanie často znamená prestávku alebo žiadosť o oddych.",
      ],
      distance: [
        "Ležiaci pes si môže žiadať pokoj",
        "Ak sa pri priblížení odvracia alebo vstáva, rešpektujte jeho odstup.",
      ],
      alone: [
        "Ležiaci pes pri odlúčení pravdepodobne odpočíva",
        "Ležanie pri odlúčení je zlučiteľné s odpočinkom; stres by ukázali iné prejavy a trvanie.",
      ],
      unknown: [
        "Ležiaci pes pravdepodobne odpočíva",
        "Z ležiaceho postoja bez ďalšieho kontextu najpravdepodobnejšie vychádza odpočinok.",
      ],
    },
  };
  const [title, detail] = intents[posture][context] ?? intents[posture].unknown;
  return finish(
    posture,
    title,
    detail,
    confidence,
    "Obrys nerozlíši napätie, uši ani presné nesenie chvosta; iný výklad môže podporiť pohyb na videu, kontext a viditeľné signály označené nižšie.",
  );
}

export const sceneNames: Record<SceneClass, string> = {
  "sports ball": "Lopta",
  frisbee: "Lietajúci disk",
  bowl: "Miska",
  bench: "Lavička",
  chair: "Stolička",
  backpack: "Batoh",
  person: "Človek",
  horse: "Kôň",
  cat: "Mačka",
  sheep: "Ovca",
  cow: "Krava",
  bird: "Vták",
  bicycle: "Bicykel",
  car: "Auto",
  motorcycle: "Motocykel",
  truck: "Nákladné vozidlo",
  bus: "Autobus",
  "large-animal": "Možné väčšie zviera",
};

type SceneFrame = {
  at?: number;
  dogs: readonly { box: Box }[];
  scene?: readonly SceneObject[] | null;
};

/** Observations of surroundings and time-aligned sound. Uses image-plane
 * geometry only, never actual distance, speaker identity or motive. */
export function summarizeSurroundings(
  frames: readonly SceneFrame[],
  events: readonly VocalEvent[] = [],
  clipOffset = 0,
) {
  const measured = frames.filter((frame) => Array.isArray(frame.scene));
  const evidence: string[] = [];
  if (!measured.length)
    return {
      title: "Okolie zatiaľ neoverené",
      detail: "Detektor okolia nie je dostupný. Z toho nevyplýva, že je pes v zábere sám.",
      evidence,
    };
  const timeRange = (items: readonly SceneFrame[]) => {
    const first = items[0]?.at,
      last = items.at(-1)?.at;
    return frames.length > 1 && first !== undefined && last !== undefined
      ? ` (${first.toFixed(1)}–${last.toFixed(1)} s)`
      : "";
  };
  const near = (a: Box, b: Box) => {
    const dx = Math.max(0, a.x - b.x - b.w, b.x - a.x - a.w);
    const dy = Math.max(0, a.y - b.y - b.h, b.y - a.y - a.h);
    return Math.hypot(dx, dy) <= 0.08;
  };
  const actors = (Object.keys(sceneNames) as SceneClass[]).flatMap((kind) => {
    // Weak livestock labels can indicate another animal, not its species.
    // Do not surface this weaker class from just one photo or frame.
    if (kind === "large-animal" && frames.length === 1) return [];
    const threshold = kind === "large-animal" ? 0.4 : frames.length === 1 ? 0.65 : 0.55;
    const hits = measured.filter((frame) =>
      frame.scene?.some((item) => item.kind === kind && item.score >= threshold),
    );
    if (hits.length < (frames.length === 1 ? 1 : 2)) return [];
    const together = hits.filter((frame) => frame.dogs.length > 0);
    const adjacent = together.filter((frame) =>
      frame.dogs.some((dog) =>
        frame.scene?.some(
          (item) => item.kind === kind && item.score >= threshold && near(dog.box, item.box),
        ),
      ),
    );
    evidence.push(
      `${sceneNames[kind]}: ${hits.length} z ${measured.length} snímok s vyhodnoteným okolím${timeRange(hits)}.`,
    );
    if (together.length)
      evidence.push(
        `Pes a ${sceneNames[kind].toLowerCase()} spolu v obraze: ${together.length} snímok${timeRange(together)}.`,
      );
    if (adjacent.length >= 2 || (frames.length === 1 && adjacent.length === 1))
      evidence.push(
        `Ich rámce sú v obraze blízko na ${adjacent.length} snímkach; skutočnú vzdialenosť ani dotyk to nepotvrdzuje.`,
      );
    return [{ kind, together }];
  });
  const dogFrames = frames.filter((frame) => frame.dogs.length > 0);
  if (frames.length > 1 && dogFrames.length) {
    const last = dogFrames.at(-1);
    const trailing = frames.slice(frames.indexOf(last!) + 1);
    if (
      last?.at !== undefined &&
      trailing.length >= 2 &&
      trailing.every((frame) => !frame.dogs.length)
    )
      evidence.push(
        `Po približne ${last.at.toFixed(1)} s pes v ďalších snímkach nebol zachytený; mohol sa vzdialiť, byť zakrytý alebo sa pohla kamera.`,
      );
  }
  for (const event of events) {
    const coincident = actors.filter((actor) =>
      actor.together.some(
        (frame) =>
          frame.at !== undefined &&
          frame.at >= clipOffset + event.start - 0.25 &&
          frame.at <= clipOffset + event.end + 0.25,
      ),
    );
    if (coincident.length) {
      evidence.push(
        `Pri zvuku okolo ${(clipOffset + event.start).toFixed(1)} s je v spoločnom obraze aj ${coincident.map((actor) => sceneNames[actor.kind].toLowerCase()).join(", ")}. Zdroj zvuku ani súvislosť s podnetom nie sú potvrdené.`,
      );
    }
  }
  const coPresent = actors.filter((actor) => actor.together.length);
  return {
    title: coPresent.length ? "Pes a ďalšie podnety v zábere" : "Pozorovanie okolia psa",
    detail: coPresent.length
      ? `Spoločné pozorovania pri viditeľnom psovi: ${coPresent.map((actor) => sceneNames[actor.kind].toLowerCase()).join(", ")}. Reakcia na tento podnet je možná, ale z jedného záznamu nemožno potvrdiť strach, agresiu ani hru.`
      : "Ďalší aktéri v spoločnom zábere neboli spoľahlivo potvrdení. Môžu byť mimo obrazu alebo zakrytí.",
    evidence,
  };
}

type BodySceneSample = {
  at?: number;
  cut?: boolean;
  dogs: readonly {
    trackId?: number;
    box: { x: number; y: number; w: number; h: number };
    anatomy?: {
      points: readonly { id: number; x?: number; y?: number }[];
      posture: "sit" | "stand" | "lie" | null;
    };
    keypoints?: Partial<Record<QuadrupedKeypoint, Keypoint>>;
  }[];
};

// Report only uninterrupted runs on one track. Never carry a posture over a missing frame.
function sustainedObservations(frames: readonly BodySceneSample[]) {
  const best = new Map<string, { first: number; last: number; count: number }>();
  const live = new Map<string, { first: number; last: number; count: number }>();
  let previous: number | undefined;
  let previousAt = -Infinity;
  for (const { dogs, at, cut } of frames) {
    const dog = dogs.length === 1 ? dogs[0] : undefined;
    if (!dog?.trackId || !dog.anatomy || at === undefined || !Number.isFinite(at)) {
      live.clear();
      previous = undefined;
      continue;
    }
    if (cut || previous !== dog.trackId || at <= previousAt || at - previousAt > 0.55) live.clear();
    previous = dog.trackId;
    previousAt = at;
    const { posture, points } = dog.anatomy;
    const current = new Set<string>();
    if (posture) current.add({ lie: "Ľah", stand: "Stoj", sit: "Sed" }[posture]);
    const nose = points.find((p) => p.id === 2);
    const neck = points.find((p) => p.id === 3);
    const eyes = points.filter((p) => p.id === 0 || p.id === 1);
    if (eyes.length && nose) {
      current.add(eyes.length === 2 ? "Viditeľné obe oči a nos" : "Viditeľné oko a nos");
      const b = dog.box;
      if (
        nose.x !== undefined &&
        nose.y !== undefined &&
        neck?.x !== undefined &&
        nose.x >= b.x &&
        nose.x <= b.x + b.w &&
        nose.y >= b.y &&
        nose.y <= b.y + b.h &&
        b.w > 0 &&
        Math.abs(nose.x - neck.x) > 0.18 * b.w
      ) {
        current.add(
          nose.x > neck.x ? "Hlava smeruje v obraze doprava" : "Hlava smeruje v obraze doľava",
        );
      }
    }
    for (const key of live.keys()) if (!current.has(key)) live.delete(key);
    for (const key of current) {
      const prior = live.get(key);
      const run = { first: prior?.first ?? at, last: at, count: (prior?.count ?? 0) + 1 };
      live.set(key, run);
      const old = best.get(key);
      if (run.count >= 2 && (!old || at - run.first > old.last - old.first)) best.set(key, run);
    }
  }
  return [...best]
    .sort((a, b) => a[1].first - b[1].first)
    .map(([label, run]) => {
      const time = (t: number) => t.toFixed(2).replace(".", ",");
      return `${time(run.first)} – ${time(run.last)} s · ${label} (počet vzoriek ${run.count}).`;
    });
}

export function summarizeBodyScene(frames: readonly BodySceneSample[], context: string) {
  const withDogs = frames.filter((frame) => frame.dogs.length > 0);
  const multiFrames = frames.filter((frame) => frame.dogs.length >= 2);
  // One extra box in a sequence can be a crop duplicate. Do not turn
  // a transient detection into a claimed social interaction.
  const together = multiFrames.length >= (frames.length === 1 ? 1 : 2)
    ? multiFrames.length : 0;
  const evidence: string[] = [];
  if (!withDogs.length)
    return {
      title: "Psa sa nepodarilo spoľahlivo nájsť",
      detail:
        "Z obrazu nemožno vyvodiť zámer. Skúste ostrejší záber, na ktorom je vidieť celé telo.",
      evidence,
      confidence: "nízka" as const,
      alternative:
        "Z anatomických bodov nemožno priamo určiť držanie uší, pohyb celého chvosta ani napätie svalov; význam dopĺňajú viditeľné signály a kontext.",
    };
  evidence.push(`Pes v ${withDogs.length} z ${frames.length} analyzovaných snímok.`);
  if (multiFrames.length && !together)
    evidence.push("Druhý rámik sa objavil iba na jednej snímke; ďalší pes nebol potvrdený.");
  const sustained = multiFrames.length ? [] : sustainedObservations(frames);
  evidence.push(...sustained);
  const keypointFrame = withDogs.find((frame) => frame.dogs[0]?.keypoints);
  const keypoints = keypointFrame?.dogs[0]?.keypoints
    ? interpretKeypoints(keypointFrame.dogs[0].keypoints)
    : null;
  if (keypoints?.usable) {
    evidence.push(...keypoints.evidence);
    if (keypoints.playBow && !together)
      return {
        title: "Možná výzva na hru",
        detail:
          "Anatomické body ukazujú hraciu úklonu. Sledujte reakciu druhého psa alebo človeka, prestávky a dobrovoľné pokračovanie.",
        evidence,
        confidence: "stredná" as const,
        alternative:
          "Úklona môže byť aj naťahovaním; bez následného pohybu a reakcie zámer nepotvrdzuje.",
      };
  }
  if (together) {
    const multi = frames.filter((frame) => frame.dogs.length >= 2);
    const first = multi[0]?.at;
    const last = multi.at(-1)?.at;
    evidence.push(
      `Najmenej dva psy v ${together} snímkach` +
        (first !== undefined && last !== undefined
          ? `, prvý raz okolo ${first.toFixed(1)} s a naposledy okolo ${last.toFixed(1)} s`
          : "") +
        "; detektor nepozná ich totožnosť ani to, ktorý pes šteká.",
    );
  }
  if (frames.length > 1) {
    const single = frames.filter((frame) => frame.dogs.length === 1);
    const shifts: number[] = [];
    for (let i = 1; i < frames.length; i++) {
      if (frames[i - 1].dogs.length !== 1 || frames[i].dogs.length !== 1) continue;
      const a = frames[i - 1].dogs[0].box,
        b = frames[i].dogs[0].box;
      shifts.push(Math.hypot(a.x + a.w / 2 - b.x - b.w / 2, a.y + a.h / 2 - b.y - b.h / 2));
    }
    if (
      single.length >= 4 &&
      shifts.length >= 3 &&
      shifts.filter((d) => d > 0.035).length >= shifts.length / 2
    )
      evidence.push("Poloha psa voči obrazu sa opakovane mení. Môže sa hýbať aj kamera.");
  }
  // A posture observation is distinct from an interpretation of intent.
  const singleView = frames.length === 1 && withDogs[0]?.dogs.length === 1;
  const observed = singleView ? withDogs[0].dogs[0].anatomy : undefined;
  if (observed?.posture) {
    const labels = { sit: "sed", stand: "stoj", lie: "ľah" } as const;
    evidence.push(
      `Odhad postoja: ${labels[observed.posture]}; lokalizované body ${observed.points.length} zo 17.`,
    );
    if (context === "unknown")
      return {
        title: `Odhad postoja: ${labels[observed.posture]}`,
        detail:
          "Tento postoj vychádza z viditeľných anatomických bodov. Sám osebe nepreukazuje emóciu ani konkrétny zámer psa.",
        evidence,
        confidence: "nízka" as const,
        alternative:
          "Rovnaký postoj môže mať viac príčin; obraz ich zatiaľ nerozlišuje.",
      };
  }
  if (context === "play" && together)
    return {
      title: "Možná interakcia pri hre",
      detail:
        "Opis uvádza hru a v obraze sa našlo viac psov. Možnou komunikáciou je pozvanie pokračovať v hre, ale aj žiadosť o prestávku; rozhodujú hracia úklona, uvoľnenosť a dobrovoľné striedanie.",
      evidence,
      confidence: "nízka" as const,
      alternative:
        "Z anatomických bodov nemožno priamo určiť držanie uší, pohyb celého chvosta ani napätie svalov; význam dopĺňajú viditeľné signály a kontext.",
    };
  if (context === "play")
    return {
      title: "Možná komunikácia pri hre",
      detail:
        "Uvedená situácia je hra. Pes sa môže snažiť nadviazať alebo udržať kontakt; bez viditeľnej hracej úklony a uvoľneného pohybu to nemožno potvrdiť.",
      evidence,
      confidence: "nízka" as const,
      alternative:
        "Z anatomických bodov nemožno priamo určiť držanie uší, pohyb celého chvosta ani napätie svalov; význam dopĺňajú viditeľné signály a kontext.",
    };
  if (context === "alert")
    return {
      title: "Možná reakcia na vonkajší podnet",
      detail:
        "Opis naznačuje, že pes niečo zaregistroval. Zmena orientácie, postoja a napätia tela by pomohla rozlíšiť zvedavosť od neistoty.",
      evidence,
      confidence: "nízka" as const,
      alternative:
        "Z anatomických bodov nemožno priamo určiť držanie uší, pohyb celého chvosta ani napätie svalov; význam dopĺňajú viditeľné signály a kontext.",
    };
  if (context === "alone")
    return {
      title: "Možná reakcia na odlúčenie",
      detail:
        "Opis uvádza odlúčenie. Z jedného záberu nemožno potvrdiť stres; význam má opakované hľadanie človeka, nepokoj, odpočinok aj trvanie správania.",
      evidence,
      confidence: "nízka" as const,
      alternative:
        "Z anatomických bodov nemožno priamo určiť držanie uší, pohyb celého chvosta ani napätie svalov; význam dopĺňajú viditeľné signály a kontext.",
    };
  if (context === "distance")
    return {
      title: "Možná potreba priestoru",
      detail:
        "Opis naznačuje nepohodu alebo odstup. Overte odvracanie hlavy, stuhnutie a snahu vzdialiť sa; samy rámiky zámer nepotvrdzujú.",
      evidence,
      confidence: "nízka" as const,
      alternative:
        "Z anatomických bodov nemožno priamo určiť držanie uší, pohyb celého chvosta ani napätie svalov; význam dopĺňajú viditeľné signály a kontext.",
    };
  if (context === "attention")
    return {
      title: "Možné vyhľadávanie kontaktu",
      detail:
        "Opis naznačuje kontakt s človekom. Sledujte dobrovoľné priblíženie, uvoľnený postoj a možnosť odísť.",
      evidence,
      confidence: "nízka" as const,
      alternative:
        "Z anatomických bodov nemožno priamo určiť držanie uší, pohyb celého chvosta ani napätie svalov; význam dopĺňajú viditeľné signály a kontext.",
    };
  if (together)
    return {
      title: "Sociálna situácia medzi psami",
      detail:
        "V zábere je viac psov. Z ich polohy nemožno rozlíšiť hru od napätia; posúďte uvoľnený pohyb, prestávky a reakcie oboch.",
      evidence,
      confidence: "nízka" as const,
      alternative:
        "Z anatomických bodov nemožno priamo určiť držanie uší, pohyb celého chvosta ani napätie svalov; význam dopĺňajú viditeľné signály a kontext.",
    };
  if (sustained.length && context === "unknown") {
    const measured = withDogs.map((f) => f.dogs[0].anatomy);
    const missingPaws = measured.every(
      (a) => !a?.points.some((p) => [7, 10, 13, 16].includes(p.id)),
    );
    const posture = measured.some((a) => a?.posture);
    return {
      title: posture ? "Pozorovania v čase" : "Poloha hlavy v zábere",
      detail: posture
        ? "Časy označujú opakované merania. Medzery medzi nimi sa nevyhodnocujú."
        : missingPaws
          ? "Vidno časť hlavy, ale nepodarilo sa zachytiť labky. Na určenie postoja skúste záber zboku od hlavy po labky."
          : "Body na hlave sú viditeľné, ale zvyšok tela nestačí na určenie postoja.",
      evidence,
      confidence: "nízka" as const,
      alternative:
        "Z polohy hlavy nevieme určiť, na čo sa pes pozerá. Smer v obraze ovplyvňuje aj kamera.",
    };
  }
  return {
    title: "Zámer psa zatiaľ neurčený",
    detail:
      "Rozpoznaný postoj a anatomické body sú uvedené pri snímke. Ani presný postoj sám nepreukazuje, čo pes komunikuje. Dostupné viditeľné znaky konkrétny zámer zatiaľ nepotvrdzujú.",
    evidence,
    confidence: "nízka" as const,
    alternative:
      "Z anatomických bodov nemožno priamo určiť držanie uší, pohyb celého chvosta ani napätie svalov; význam dopĺňajú viditeľné signály a kontext.",
  };
}

/** Combine measured calls with context and explicitly supplied body cues.
 * Image bounding boxes alone do not contribute a behavioural claim.
 */
export function combineDogCommunication(
  events: readonly VocalEvent[],
  context: Context,
  cues: readonly BodySignal[],
  visualAvailable: boolean,
) {
  const has = (cue: BodySignal) => cues.includes(cue);
  const known = (kind: VocalEvent["vocal"]) => events.some((event) => event.vocal === kind);
  const evidence = [
    events.length
      ? "Rozpoznané zvukové úseky: " + events.length
      : "Bez spoľahlivo rozpoznaného psieho zvuku.",
    visualAvailable
      ? "Pes rozpoznaný v obraze; presný postoj vyžaduje ďalšie údaje."
      : "Bez vyhodnoteného obrazu.",
    ...(cues.length ? [`Viditeľné znaky označil používateľ: ${cues.length}.`] : []),
  ];
  if (has("avoid") || has("stiff") || has("tucked"))
    return {
      title: "Možný nepokoj alebo žiadosť o odstup",
      detail:
        "Označené znaky tela upozorňujú na nepohodu alebo napätie. Aj počas hry je dôležité rešpektovať prestávky a možnosť odísť.",
      evidence,
    };
  if (has("bow") && (has("loose") || has("reciprocal")))
    return {
      title: "Možné pozvanie na hru",
      detail:
        "Označená hracia úklona a uvoľnenosť či striedanie rolí podporujú hru. Štekot alebo vrčanie môžu byť súčasťou hry; samotný zvuk nestačí.",
      evidence,
    };
  if (events.length && context === "play")
    return {
      title: "Možná komunikácia pri hre",
      detail:
        "Opis uvádza hru. Skontrolujte, či je telo pružné, psy sa striedajú a dobrovoľne pokračujú; bez týchto znakov nemožno odlíšiť hru od napätia.",
      evidence,
    };
  if (events.length && context === "alert")
    return {
      title: "Možná reakcia na podnet",
      detail:
        "Zvuk a uvedený kontext môžu ukazovať, že pes niečo zaregistroval. Reč tela pomôže odlíšiť zvedavosť od nepohody.",
      evidence,
    };
  if (events.length && context === "alone")
    return {
      title: "Možné vyhľadávanie kontaktu",
      detail:
        "Opis uvádza odlúčenie. Všímajte si, či pes hľadá kontakt, chodí nepokojne alebo sa vie upokojiť. Samotný zvuk nepotvrdzuje separačnú úzkosť.",
      evidence,
    };
  if (events.length && (context === "distance" || known("growl")))
    return {
      title: "Možná potreba priestoru",
      detail:
        "Vrčanie môže sprevádzať hru, nepohodu alebo žiadosť o odstup. Bez ďalších znakov voľte rešpektujúci odstup a nevyvodzujte agresiu.",
      evidence,
    };
  if (events.length && (context === "attention" || known("whimper")))
    return {
      title: "Možné očakávanie alebo vyhľadávanie kontaktu",
      detail:
        "Kňučanie a iné volania môžu súvisieť s očakávaním, sociálnym kontaktom alebo nepohodou. Rozhoduje situácia pred zvukom a po ňom.",
      evidence,
    };
  return {
    title: events.length
      ? "Psí zvuk rozpoznaný, zámer neurčený"
      : "Nedostatok podkladov na interpretáciu",
    detail:
      "Z dostupného záznamu nemožno dôveryhodne určiť, čo pes komunikuje. Chýbajú dostatočné vizuálne alebo zvukové dôkazy.",
    evidence,
  };
}
