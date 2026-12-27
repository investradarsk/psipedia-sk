/**
 * Psí hlas v5 — intent-understanding foundation.
 *
 * This module is deliberately model-agnostic: it consumes observations
 * (landmarks, tracked objects, vocal events, user-marked signals) from any
 * detector whose quality and licence have been verified, and turns them
 * into ranked, honest intent estimates. It does not bundle or claim a
 * trained anatomy/object/audio model. Captions are candidate
 * interpretations, never a literal translation, and the engine abstains
 * when the evidence cannot separate the candidates.
 */

import { isCalibrationLicence } from "./dog-voice-validation.ts";

export type Point = { x: number; y: number; score?: number };
export type Box = { x: number; y: number; w: number; h: number };

/** Current production schema (17 points) plus the v5 extension targets.
 * Extended points may only be produced by a model whose weights licence
 * and per-point accuracy have been verified (see docs/dog-voice-v5.md). */
export const baseLandmarks = [
  "leftEye",
  "rightEye",
  "nose",
  "neck",
  "tailRoot",
  "leftShoulder",
  "leftElbow",
  "leftFrontPaw",
  "rightShoulder",
  "rightElbow",
  "rightFrontPaw",
  "leftHip",
  "leftKnee",
  "leftBackPaw",
  "rightHip",
  "rightKnee",
  "rightBackPaw",
] as const;
export const extendedLandmarks = [
  "leftEarBase",
  "leftEarTip",
  "rightEarBase",
  "rightEarTip",
  "tailMid",
  "tailTip",
  "jaw",
  "leftMouthCorner",
  "rightMouthCorner",
  "withers",
  "chest",
  "belly",
] as const;
export type LandmarkName = (typeof baseLandmarks)[number] | (typeof extendedLandmarks)[number];
export type Landmarks = Partial<Record<LandmarkName, Point>>;

export const objectKinds = [
  "ball",
  "toy",
  "stick",
  "bowl",
  "food",
  "treat",
  "door",
  "gate",
  "leash",
  "person",
  "animal",
  "bed",
  "sofa",
  "car",
  "fence",
  "barrier",
] as const;
export type ObjectKind = (typeof objectKinds)[number];
export type TrackedObject = { id: string; kind: ObjectKind; box: Box; score?: number };

export type ObservationFrame = {
  at: number;
  dog?: {
    box: Box;
    posture?: "sit" | "stand" | "lie" | null;
    landmarks?: Landmarks;
    /** User-marked or detector-labelled cues, e.g. whaleEye, lip, stiff. */
    signals?: readonly string[];
    gazeTarget?: string;
  };
  objects?: readonly TrackedObject[];
};

export type VocalEventLike = { start: number; end: number; vocal: string; score?: number };

const usable = (point?: Point) =>
  point && Number.isFinite(point.x) && Number.isFinite(point.y) && (point.score ?? 1) >= 0.3
    ? point
    : undefined;
const centre = (box: Box) => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const mean = (values: readonly number[]) =>
  values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
const round3 = (value: number | null) => (value === null ? null : Math.round(value * 1000) / 1000);

/** Which v5 anatomy channels the supplied landmarks can actually support. */
export function anatomyAvailability(frames: readonly ObservationFrame[]) {
  const present = new Set<LandmarkName>();
  for (const frame of frames)
    for (const name of [...baseLandmarks, ...extendedLandmarks])
      if (usable(frame.dog?.landmarks?.[name])) present.add(name);
  const has = (...names: LandmarkName[]) => names.every((name) => present.has(name));
  return {
    presentPoints: present.size,
    totalPoints: baseLandmarks.length + extendedLandmarks.length,
    channels: {
      eyes: has("leftEye", "rightEye"),
      ears: has("leftEarTip", "rightEarTip"),
      muzzle: has("nose", "jaw"),
      head: has("nose", "neck"),
      tail: has("tailRoot", "tailTip"),
      paws: has("leftFrontPaw", "rightFrontPaw"),
      body: has("neck", "tailRoot"),
    },
  };
}

/**
 * Temporal anatomy measurements from a landmark timeline. Every metric is
 * null when its points were not observed; nothing is inferred from a
 * silhouette. Thresholds in the evidence strings are provisional and
 * unvalidated — they describe geometry, not emotion.
 */
export function analyzeAnatomyTimeline(frames: readonly ObservationFrame[]) {
  const sorted = [...frames].sort((a, b) => a.at - b.at);
  const withDog = sorted.filter((frame) => frame.dog);
  const availability = anatomyAvailability(sorted);
  const evidence: string[] = [];
  const unavailable: string[] = [];
  const pointSeries = (name: LandmarkName) =>
    sorted.flatMap((frame) => {
      const point = usable(frame.dog?.landmarks?.[name]);
      return point ? [{ at: frame.at, point }] : [];
    });

  // Tail: height vs spine, lateral amplitude, speed, direction reversals.
  const tailTips = pointSeries("tailTip");
  const tailRoots = pointSeries("tailRoot");
  let tail: {
    height: number | null;
    amplitude: number | null;
    speed: number | null;
    reversals: number;
    bias: number | null;
  } | null = null;
  if (tailTips.length >= 2 && tailRoots.length) {
    const root = mean(tailRoots.map((entry) => entry.point.y))!;
    const xs = tailTips.map((entry) => entry.point.x);
    let path = 0;
    let reversals = 0;
    let lastDirection = 0;
    for (let i = 1; i < tailTips.length; i++) {
      const dx = tailTips[i].point.x - tailTips[i - 1].point.x;
      const dy = tailTips[i].point.y - tailTips[i - 1].point.y;
      path += Math.hypot(dx, dy);
      const direction = Math.sign(dx);
      if (direction && lastDirection && direction !== lastDirection) reversals++;
      if (direction) lastDirection = direction;
    }
    const span = Math.max(0.001, tailTips.at(-1)!.at - tailTips[0].at);
    tail = {
      height: round3(root - mean(tailTips.map((entry) => entry.point.y))!),
      amplitude: round3(Math.max(...xs) - Math.min(...xs)),
      speed: round3(path / span),
      reversals,
      bias: round3(mean(xs)! - mean(tailRoots.map((entry) => entry.point.x))!),
    };
    evidence.push(
      `Chvost: výška špičky voči koreňu ${tail.height}, bočná amplitúda ${tail.amplitude}, ` +
        `rýchlosť ${tail.speed}/s, zmien smeru ${reversals}. Samotný pohyb chvosta priateľskosť nedokazuje.`,
    );
  } else unavailable.push("chvost (chýba špička chvosta z overeného modelu)");

  // Head: tilt from the eye line, turn from nose offset, nod from nose y.
  const tilts: number[] = [];
  const turns: number[] = [];
  for (const frame of withDog) {
    const lm = frame.dog?.landmarks;
    const left = usable(lm?.leftEye);
    const right = usable(lm?.rightEye);
    const nose = usable(lm?.nose);
    const neck = usable(lm?.neck);
    if (left && right) tilts.push(Math.atan2(right.y - left.y, right.x - left.x));
    if (nose && neck) turns.push(nose.x - neck.x);
  }
  const head =
    tilts.length || turns.length
      ? {
          tiltRad: round3(mean(tilts.map(Math.abs))),
          turn: round3(mean(turns)),
          turnChanges:
            turns.length > 1
              ? turns.filter((value, i) => i > 0 && Math.sign(value) !== Math.sign(turns[i - 1]))
                  .length
              : 0,
        }
      : null;
  if (head) evidence.push(`Hlava: priemerný náklon ${head.tiltRad} rad, otočenie ${head.turn}.`);
  else unavailable.push("hlava");

  // Ears: asymmetry and backward shift need ear tips; never guess from outline.
  const earGaps: number[] = [];
  for (const frame of withDog) {
    const lm = frame.dog?.landmarks;
    const left = usable(lm?.leftEarTip);
    const right = usable(lm?.rightEarTip);
    if (left && right) earGaps.push(Math.abs(left.y - right.y));
  }
  const ears = earGaps.length ? { asymmetry: round3(mean(earGaps)) } : null;
  if (!ears) unavailable.push("uši (chýbajú špičky uší)");

  // Muzzle opening needs a jaw point; lip licking stays a marked signal.
  const openings: number[] = [];
  for (const frame of withDog) {
    const lm = frame.dog?.landmarks;
    const nose = usable(lm?.nose);
    const jaw = usable(lm?.jaw);
    if (nose && jaw) openings.push(distance(nose, jaw));
  }
  const muzzle = openings.length ? { opening: round3(mean(openings)) } : null;
  if (!muzzle) unavailable.push("papuľa (chýba bod sánky)");

  // Paws: stepping/lifting from front-paw height variance over time.
  const pawSeries = [...pointSeries("leftFrontPaw"), ...pointSeries("rightFrontPaw")];
  const pawHeights = pawSeries.map((entry) => entry.point.y);
  const paws =
    pawHeights.length >= 4
      ? { heightRange: round3(Math.max(...pawHeights) - Math.min(...pawHeights)) }
      : null;
  if (paws && (paws.heightRange ?? 0) > 0.05)
    evidence.push("Predné labky sa opakovane dvíhajú alebo prešľapujú.");

  // Body: movement variance as a stiffness proxy only, plus marked cues.
  const centres = withDog.map((frame) => centre(frame.dog!.box));
  const movement =
    centres.length > 1
      ? mean(centres.slice(1).map((point, i) => distance(point, centres[i])))
      : null;
  const signals = [...new Set(withDog.flatMap((frame) => frame.dog?.signals ?? []))];
  const gazeTargets = withDog.flatMap((frame) =>
    frame.dog?.gazeTarget ? [frame.dog.gazeTarget] : [],
  );
  const gazeAlternations = gazeTargets.filter(
    (target, i) => i > 0 && target !== gazeTargets[i - 1],
  ).length;
  if (gazeAlternations >= 2)
    evidence.push(`Pohľad sa striedavo presúva medzi cieľmi (${gazeAlternations} zmien).`);

  return {
    frames: sorted.length,
    dogFrames: withDog.length,
    dogCoverage: sorted.length ? round3(withDog.length / sorted.length) : null,
    availability,
    tail,
    head,
    ears,
    muzzle,
    paws,
    bodyMovement: round3(movement),
    signals,
    gazeAlternations,
    evidence,
    unavailable,
  };
}

export type Interaction = {
  kind: ObjectKind;
  objectId: string;
  approach: boolean;
  retreat: boolean;
  minDistance: number;
  noseContact: boolean;
  carried: boolean;
  dropped: boolean;
  gazeAlternationWithPerson: boolean;
  barrierBetween: boolean;
  repeatedVisits: number;
  evidence: string[];
};

function segmentIntersectsBox(a: Point, b: Point, box: Box) {
  const steps = 24;
  for (let i = 0; i <= steps; i++) {
    const x = a.x + ((b.x - a.x) * i) / steps;
    const y = a.y + ((b.y - a.y) * i) / steps;
    if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) return true;
  }
  return false;
}

/** Derive dog–object interactions from tracked boxes over time. */
export function analyzeInteractions(frames: readonly ObservationFrame[]): Interaction[] {
  const sorted = [...frames].sort((a, b) => a.at - b.at);
  const tracks = new Map<string, { kind: ObjectKind; samples: { at: number; box: Box }[] }>();
  for (const frame of sorted)
    for (const object of frame.objects ?? []) {
      const track = tracks.get(object.id) ?? { kind: object.kind, samples: [] };
      track.samples.push({ at: frame.at, box: object.box });
      tracks.set(object.id, track);
    }
  const dogAt = (at: number) => sorted.find((frame) => frame.at === at)?.dog;
  const interactions: Interaction[] = [];
  for (const [objectId, track] of tracks) {
    const distances: number[] = [];
    let noseContact = false;
    let carriedFrames = 0;
    let visits = 0;
    let wasNear = false;
    for (const sample of track.samples) {
      const dog = dogAt(sample.at);
      if (!dog) continue;
      const gap = distance(centre(dog.box), centre(sample.box));
      distances.push(gap);
      const near = gap < 0.22;
      if (near && !wasNear) visits++;
      wasNear = near;
      const nose = usable(dog.landmarks?.nose);
      if (nose && distance(nose, centre(sample.box)) < 0.08) {
        noseContact = true;
        carriedFrames++;
      }
    }
    if (!distances.length) continue;
    const first = distances[0];
    const last = distances.at(-1)!;
    const minDistance = Math.min(...distances);
    const gazeSequence = sorted.flatMap((frame) =>
      frame.dog?.gazeTarget ? [frame.dog.gazeTarget] : [],
    );
    const gazeAlternationWithPerson =
      gazeSequence.includes(objectId) &&
      gazeSequence.some((target) => target.startsWith("person")) &&
      gazeSequence.filter((target, i) => i > 0 && target !== gazeSequence[i - 1]).length >= 2;
    const barriers = sorted.flatMap((frame) =>
      (frame.objects ?? []).filter(
        (object) => object.kind === "fence" || object.kind === "barrier",
      ),
    );
    const barrierBetween = sorted.some((frame) => {
      if (!frame.dog) return false;
      const target = (frame.objects ?? []).find((object) => object.id === objectId);
      if (!target) return false;
      return barriers.some((barrier) =>
        segmentIntersectsBox(centre(frame.dog!.box), centre(target.box), barrier.box),
      );
    });
    const evidence: string[] = [];
    if (last < first - 0.08) evidence.push(`Pes sa k predmetu (${track.kind}) približuje.`);
    if (last > first + 0.08) evidence.push(`Pes sa od predmetu (${track.kind}) vzďaľuje.`);
    if (noseContact) evidence.push(`Papuľa psa sa dotkla predmetu (${track.kind}).`);
    if (gazeAlternationWithPerson) evidence.push("Pes striedavo pozerá na predmet a na človeka.");
    if (barrierBetween) evidence.push("Medzi psom a cieľom je plot alebo prekážka.");
    interactions.push({
      kind: track.kind,
      objectId,
      approach: last < first - 0.08,
      retreat: last > first + 0.08,
      minDistance: round3(minDistance)!,
      noseContact,
      carried: carriedFrames >= 2,
      dropped: carriedFrames >= 1 && last > minDistance + 0.1,
      gazeAlternationWithPerson,
      barrierBetween,
      repeatedVisits: visits,
      evidence,
    });
  }
  return interactions;
}

export type TimelineEvent = { at: number; type: string; detail: string };

/** Chronological event story: noticed → approach → contact → retreat → sound. */
export function buildEventTimeline(
  frames: readonly ObservationFrame[],
  vocalEvents: readonly VocalEventLike[] = [],
): TimelineEvent[] {
  const sorted = [...frames].sort((a, b) => a.at - b.at);
  const events: TimelineEvent[] = [];
  let previousPosture: string | null | undefined;
  let previousGaze: string | undefined;
  for (const frame of sorted) {
    const dog = frame.dog;
    if (!dog) continue;
    if (dog.gazeTarget && dog.gazeTarget !== previousGaze) {
      events.push({
        at: frame.at,
        type: "noticed",
        detail: `Pes upriamil pohľad na cieľ: ${dog.gazeTarget}.`,
      });
      previousGaze = dog.gazeTarget;
    }
    if (dog.posture && previousPosture && dog.posture !== previousPosture)
      events.push({
        at: frame.at,
        type: "posture-change",
        detail: `Postoj sa zmenil: ${previousPosture} → ${dog.posture}.`,
      });
    if (dog.posture) previousPosture = dog.posture;
    const nose = usable(dog.landmarks?.nose);
    if (nose)
      for (const object of frame.objects ?? [])
        if (distance(nose, centre(object.box)) < 0.08)
          events.push({
            at: frame.at,
            type: "nose-contact",
            detail: `Dotyk papuľou: ${object.kind} (očuchávanie/olizovanie treba potvrdiť obrazom).`,
          });
  }
  for (const interaction of analyzeInteractions(sorted)) {
    if (interaction.approach)
      events.push({
        at: sorted[0]?.at ?? 0,
        type: "approach",
        detail: `Približovanie k: ${interaction.kind}.`,
      });
    if (interaction.retreat)
      events.push({
        at: sorted.at(-1)?.at ?? 0,
        type: "retreat",
        detail: `Ustúpenie od: ${interaction.kind}.`,
      });
  }
  for (const vocal of vocalEvents)
    events.push({
      at: vocal.start,
      type: "vocal",
      detail:
        `Zvuk: ${vocal.vocal} (${vocal.start.toFixed(1)}–${vocal.end.toFixed(1)} s). ` +
        "Ktorý pes zvuk vydal, z audia samotného neurčujeme.",
    });
  return events.sort((a, b) => a.at - b.at);
}

/** ~40 candidate intent categories. Weights are expert-rule priors to be
 * replaced/calibrated by labelled data; they are not measured accuracy. */
export const intentCatalogue = [
  ["throw-again", "Hoď mi ju ešte raz!", { toyDropped: 3, gazePersonToy: 3, playBow: 2, bark: 1 }],
  [
    "want-food",
    "Nedáš mi niečo dobré?",
    { gazePersonBowl: 3, bowlNear: 2, whimper: 1, pawLift: 1 },
  ],
  ["want-out", "Chcel by som ísť von.", { doorVisits: 3, whimper: 2, gazePersonDoor: 2 }],
  ["play-invite", "Poď sa so mnou hrať!", { playBow: 3, looseBody: 2, bark: 1, toyNear: 1 }],
  ["need-space", "Prosím, nechaj mi priestor.", { retreat: 2, stiff: 2, growl: 2, whaleEye: 1 }],
  [
    "curious",
    "Čo je to? Chcem si ťa obzrieť.",
    { approach: 2, sniff: 2, looseBody: 1, headTilt: 1 },
  ],
  ["alert-intruder", "Pozor, niekto je tu!", { barkSeries: 3, fence: 2, stiff: 1, gazeTarget: 1 }],
  ["stay-close", "Zostaň chvíľu pri mne.", { leanPerson: 3, looseBody: 1, gazePerson: 1 }],
  ["greeting", "Ahoj! Som rád, že si tu.", { approachPerson: 2, looseBody: 2, tailWag: 1 }],
  ["want-attention", "Všimni si ma, prosím.", { pawLift: 2, whimper: 2, gazePerson: 2, bark: 1 }],
  ["want-walk", "Ideme na prechádzku?", { leashNear: 3, doorVisits: 2, excitement: 1 }],
  ["want-toy", "Chcem tú hračku.", { gazeToy: 2, toyNear: 2, whimper: 1 }],
  ["keep-away", "Chyť ma, ak to dokážeš!", { toyCarried: 2, retreatPlay: 2, looseBody: 1 }],
  ["give-toy", "Tu máš, vezmi si to.", { toyDropped: 2, approachPerson: 2, gazePersonToy: 1 }],
  ["hungry", "Som hladný.", { bowlNear: 2, doorVisits: 0, whimper: 2, gazePersonBowl: 2 }],
  ["thirsty", "Potrebujem vodu.", { bowlNear: 3, lipLick: 1, panting: 1 }],
  ["need-toilet", "Potrebujem ísť von za potrebou.", { doorVisits: 3, pacing: 2, whimper: 1 }],
  ["anxious-alone", "Nechcem tu byť sám.", { alone: 2, howl: 2, pacing: 2, whimper: 1 }],
  ["frightened", "Bojím sa, ustupujem.", { retreat: 2, tuckedTail: 2, earsBack: 2, crouch: 1 }],
  [
    "uncertain",
    "Nie som si istý, čo si o tom myslieť.",
    { pawLift: 1, lipLick: 1, headTurn: 1, earsBack: 1 },
  ],
  ["frustrated", "Chcem to, ale nemôžem sa k tomu dostať.", { fence: 2, barkSeries: 2, pacing: 1 }],
  ["guarding", "Toto je moje, neber mi to.", { stiff: 2, growl: 2, resourceNear: 3 }],
  ["pain-discomfort", "Niečo mi nie je príjemné.", { yip: 2, retreat: 1, lipLick: 1, crouch: 1 }],
  ["tired-rest", "Chcem si oddýchnuť.", { lie: 2, bedNear: 2, sigh: 2 }],
  ["want-bed", "Idem na svoje miesto.", { bedNear: 3, approach: 1, lie: 1 }],
  ["want-car-ride", "Ideme autom?", { carNear: 3, excitement: 1, gazePerson: 1 }],
  ["heard-something", "Niečo som počul.", { earsForward: 2, headTurn: 1, freeze: 2 }],
  ["smelled-something", "Niečo tu vonia zaujímavo.", { sniff: 3, noseGround: 2 }],
  [
    "follow-me",
    "Poď za mnou, niečo ti ukážem.",
    { gazePerson: 2, approach: 1, retreatPlay: 1, bark: 1 },
  ],
  ["wait-expectation", "Čakám, čo bude ďalej.", { sit: 2, gazePerson: 2, still: 1 }],
  ["please-stop", "Prosím, prestaň.", { headTurn: 2, lipLick: 1, retreat: 2, whaleEye: 1 }],
  ["appeasement", "Nechcem konflikt.", { crouch: 1, earsBack: 1, lipLick: 1, tailLowWag: 1 }],
  ["excited", "Toto je super, poďme na to!", { excitement: 3, bark: 1, tailWag: 1, looseBody: 1 }],
  ["bored", "Nudím sa, vymysli niečo.", { pacing: 1, sigh: 1, gazePerson: 1, toyNear: 1 }],
  ["seeking-comfort", "Potrebujem upokojiť.", { leanPerson: 2, whimper: 1, earsBack: 1 }],
  ["social-check", "Si v poriadku?", { approachPerson: 1, sniff: 1, gazePerson: 2 }],
  ["play-with-dog", "Poď sa hrať so mnou!", { playBow: 2, animalNear: 2, looseBody: 2 }],
  ["avoid-dog", "Tomuto psovi sa chcem vyhnúť.", { retreat: 2, animalNear: 2, headTurn: 1 }],
  ["territorial", "Toto je moje územie.", { fence: 2, barkSeries: 2, stiff: 2, tailHigh: 1 }],
  ["contact-call", "Kde ste? Ozvite sa.", { howl: 3, alone: 1, gazeTarget: 0 }],
] as const;
export type IntentId = (typeof intentCatalogue)[number][0];

/** Derive the feature bag the intent rules consume. */
export function intentFeatures(input: {
  signals?: readonly string[];
  interactions?: readonly Interaction[];
  vocalEvents?: readonly VocalEventLike[];
  context?: string;
  anatomy?: ReturnType<typeof analyzeAnatomyTimeline>;
  extra?: readonly string[];
}) {
  const features = new Set<string>(input.extra ?? []);
  const signals = new Set(input.signals ?? input.anatomy?.signals ?? []);
  const signalMap: Record<string, string> = {
    bow: "playBow",
    loose: "looseBody",
    stiff: "stiff",
    avoid: "retreat",
    tucked: "tuckedTail",
    earsBack: "earsBack",
    lip: "lipLick",
    whaleEye: "whaleEye",
    pawLift: "pawLift",
    headTurn: "headTurn",
    tailLoose: "tailWag",
    tailStiff: "tailHigh",
    weightBack: "crouch",
  };
  for (const signal of signals) if (signalMap[signal]) features.add(signalMap[signal]);
  for (const interaction of input.interactions ?? []) {
    if (interaction.approach) features.add("approach");
    if (interaction.retreat) features.add("retreat");
    if (interaction.noseContact) features.add("sniff");
    if (interaction.barrierBetween) features.add("fence");
    if (interaction.repeatedVisits >= 2 && interaction.kind === "door") features.add("doorVisits");
    if (["ball", "toy", "stick"].includes(interaction.kind)) {
      features.add("toyNear");
      if (interaction.carried) features.add("toyCarried");
      if (interaction.dropped) features.add("toyDropped");
      if (interaction.gazeAlternationWithPerson) features.add("gazePersonToy");
    }
    if (interaction.kind === "bowl" || interaction.kind === "food") {
      features.add("bowlNear");
      if (interaction.gazeAlternationWithPerson) features.add("gazePersonBowl");
    }
    if (interaction.kind === "door" && interaction.gazeAlternationWithPerson)
      features.add("gazePersonDoor");
    if (interaction.kind === "person") {
      features.add("gazePerson");
      if (interaction.approach) features.add("approachPerson");
      if (interaction.minDistance < 0.12) features.add("leanPerson");
    }
    if (interaction.kind === "animal") features.add("animalNear");
    if (interaction.kind === "leash") features.add("leashNear");
    if (interaction.kind === "bed" || interaction.kind === "sofa") features.add("bedNear");
    if (interaction.kind === "car") features.add("carNear");
    if (["bowl", "food", "treat", "toy", "ball"].includes(interaction.kind))
      features.add("resourceNear");
  }
  const vocals = input.vocalEvents ?? [];
  for (const vocal of vocals) features.add(vocal.vocal);
  if (vocals.filter((vocal) => vocal.vocal === "bark").length >= 3) features.add("barkSeries");
  if (input.context === "alone") features.add("alone");
  if (input.context === "play") features.add("looseBody");
  if ((input.anatomy?.head?.tiltRad ?? 0) > 0.25) features.add("headTilt");
  if ((input.anatomy?.tail?.height ?? 0) > 0.08) features.add("tailHigh");
  if ((input.anatomy?.tail?.reversals ?? 0) >= 3) features.add("tailWag");
  return features;
}

/**
 * Rank intent candidates. Answers only with at least two supporting
 * features, a clear margin over the runner-up, and no strong conflict
 * (play vs need-space). Otherwise abstains and returns the candidates.
 */
export function inferIntents(input: {
  features: ReadonlySet<string> | readonly string[];
  profilePrior?: Partial<Record<string, number>>;
}) {
  const features = new Set(input.features);
  const conflicts: string[] = [];
  if (features.has("playBow") && (features.has("stiff") || features.has("growl")))
    conflicts.push("Hracia úklona a napätie/vrčanie si odporujú; zámer treba overiť priebehom.");
  const ranked = intentCatalogue
    .map(([id, caption, weights]) => {
      const prior = input.profilePrior?.[id] ?? 0;
      let score = Number.isFinite(prior) ? Math.max(-0.75, Math.min(0.75, prior)) : 0;
      const support: string[] = [];
      for (const [feature, weight] of Object.entries(weights))
        if (features.has(feature) && weight > 0) {
          score += weight;
          support.push(feature);
        }
      return { id, caption, score, support };
    })
    .filter((candidate) => candidate.support.length > 0)
    .sort((a, b) => b.score - a.score);
  const top = ranked[0];
  const runnerUp = ranked[1];
  const margin = top ? top.score - (runnerUp?.score ?? 0) : 0;
  const answered = Boolean(
    top && top.support.length >= 2 && top.score >= 4 && margin >= 2 && conflicts.length === 0,
  );
  return {
    answered,
    caption: answered ? top!.caption : null,
    intent: answered ? top!.id : null,
    confidence:
      answered && top!.score >= 7 && margin >= 3 ? ("stredná" as const) : ("nízka" as const),
    candidates: ranked.slice(0, 5),
    alternative: runnerUp
      ? `Ďalšia možnosť: „${runnerUp.caption}“ (${runnerUp.support.join(", ")}).`
      : "Iná možnosť sa z pozorovaní zatiaľ nečrtá.",
    conflicts,
    note: answered
      ? "Titulok je kandidát na interpretáciu z pozorovaného správania, nie doslovný preklad."
      : "Dôkazy zatiaľ nestačia na konkrétny titulok; systém sa zdržiava odpovede.",
  };
}

/** Individual dog profile. Local-only, consent-gated, no media stored. */
export type DogProfile = {
  name: string;
  consent: boolean;
  observations: number;
  baseline: Record<string, { n: number; mean: number; m2: number }>;
  intentFeedback: Record<string, { confirmed: number; corrected: number }>;
};
export function createDogProfile(name: string, consent: boolean): DogProfile | null {
  if (!consent || !name.trim()) return null;
  return {
    name: name.trim().slice(0, 60),
    consent,
    observations: 0,
    baseline: {},
    intentFeedback: {},
  };
}
export function updateDogProfile(
  profile: DogProfile,
  observation: {
    metrics?: Record<string, number>;
    intent?: string;
    feedback?: "confirmed" | "corrected";
  },
) {
  if (!profile.consent) return profile;
  const next: DogProfile = {
    ...profile,
    observations: profile.observations + 1,
    baseline: { ...profile.baseline },
    intentFeedback: { ...profile.intentFeedback },
  };
  for (const [key, value] of Object.entries(observation.metrics ?? {})) {
    if (!Number.isFinite(value)) continue;
    const stat = { ...(next.baseline[key] ?? { n: 0, mean: 0, m2: 0 }) };
    stat.n++;
    const delta = value - stat.mean;
    stat.mean += delta / stat.n;
    stat.m2 += delta * (value - stat.mean);
    next.baseline[key] = stat;
  }
  if (observation.intent && observation.feedback) {
    const entry = {
      ...(next.intentFeedback[observation.intent] ?? { confirmed: 0, corrected: 0 }),
    };
    entry[observation.feedback]++;
    next.intentFeedback[observation.intent] = entry;
  }
  return next;
}
/** Deviation of a metric from this dog's own baseline (z-like, capped). */
export function profileDeviation(profile: DogProfile, key: string, value: number) {
  const stat = profile.baseline[key];
  if (!stat || stat.n < 5) return null;
  const sd = Math.sqrt(stat.m2 / Math.max(1, stat.n - 1));
  if (!sd) return null;
  return round3(Math.max(-4, Math.min(4, (value - stat.mean) / sd)));
}
/** Bounded per-intent prior from owner feedback; never overrides evidence. */
export function profileIntentPrior(profile: DogProfile) {
  const prior: Record<string, number> = {};
  for (const [intent, entry] of Object.entries(profile.intentFeedback)) {
    const total = entry.confirmed + entry.corrected;
    if (total >= 3) prior[intent] = round3(((entry.confirmed - entry.corrected) / total) * 0.75)!;
  }
  return prior;
}

/** v5 audio dataset target (Martin's plan) and licence-gated progress. */
export const audioDatasetTargets = {
  bark: 5000,
  growl: 2000,
  whimper: 2000,
  howl: 1000,
  murmurSigh: 1000,
  breathingPanting: 1000,
  humanAmbient: 5000,
  otherAnimals: 3000,
} as const;
export function audioDatasetProgress(
  clips: readonly { label: keyof typeof audioDatasetTargets; licence: string }[],
) {
  const usable = clips.filter((clip) => isCalibrationLicence(clip.licence));
  const perLabel = Object.fromEntries(
    Object.entries(audioDatasetTargets).map(([label, target]) => {
      const count = usable.filter((clip) => clip.label === label).length;
      return [label, { count, target, share: round3(count / target) }];
    }),
  );
  const totalTarget = Object.values(audioDatasetTargets).reduce((sum, value) => sum + value, 0);
  return {
    usable: usable.length,
    rejectedByLicence: clips.length - usable.length,
    totalTarget,
    share: round3(usable.length / totalTarget),
    perLabel,
  };
}

/** Candidate audio models. Licence/status verified 2026-12-27 where stated;
 * none is adopted without the benchmark in docs/dog-voice-v5.md. */
export const audioModelCandidates = [
  {
    name: "YAMNet (Google)",
    licence: "Apache-2.0 (code and weights)",
    status: "current production classifier; benchmark on the v5 test split",
    risk: "AudioSet classes are broad; scores uncalibrated across classes",
  },
  {
    name: "Wav2Vec2 base (Meta fairseq)",
    licence: "Apache-2.0 checkpoint / MIT fairseq code",
    status: "candidate feature extractor; needs a trained dog-sound head",
    risk: "pretrained on human speech; large for browser use",
  },
  {
    name: "BarkNet-Edge (BarkLM)",
    licence: "MIT repository",
    status: "candidate architecture only",
    risk: "reported accuracy is on synthetic data (77 clips); not evidence on real dogs",
  },
  {
    name: "Psipedia vlastný model",
    licence: "own code; training data CC0/CC BY only",
    status: "train on the 20k target dataset once collected",
    risk: "needs the dataset and dog-disjoint evaluation first",
  },
] as const;

/** Deterministic group-disjoint split (by dog/uploader) to prevent leakage. */
export function splitByGroup<T extends { group: string }>(items: readonly T[], testShare = 0.2) {
  const groups = [...new Set(items.map((item) => item.group))].sort();
  const testGroups = new Set(
    groups.filter((_, index) => index % Math.max(2, Math.round(1 / testShare)) === 0),
  );
  return {
    train: items.filter((item) => !testGroups.has(item.group)),
    test: items.filter((item) => testGroups.has(item.group)),
    testGroups: [...testGroups],
  };
}

/** Macro F1, false positives on negatives, answer rate, interpretation hit rate. */
export function qualityMetrics(
  records: readonly { expected: string; predicted: string }[],
  abstainLabel = "neurčený",
) {
  const classes = [...new Set(records.map((record) => record.expected))];
  const f1s = classes.map((name) => {
    const tp = records.filter((r) => r.expected === name && r.predicted === name).length;
    const fp = records.filter((r) => r.expected !== name && r.predicted === name).length;
    const fn = records.filter((r) => r.expected === name && r.predicted !== name).length;
    return tp ? (2 * tp) / (2 * tp + fp + fn) : 0;
  });
  const negatives = records.filter((record) => record.expected === "negative");
  const answered = records.filter((record) => record.predicted !== abstainLabel);
  return {
    total: records.length,
    macroF1: f1s.length ? round3(mean(f1s)) : null,
    falsePositiveRate: negatives.length
      ? round3(negatives.filter((r) => r.predicted !== abstainLabel && r.predicted !== "negative").length / negatives.length)
      : null,
    answerRate: records.length ? round3(answered.length / records.length) : null,
    accuracyOnAnswered: answered.length
      ? round3(answered.filter((r) => r.predicted === r.expected).length / answered.length)
      : null,
  };
}

export const qualityTargets = {
  visibleDogRecall: 0.95,
  occludedDogRecall: 0.85,
  muzzleLocalisation: 0.85,
  postureAccuracy: 0.85,
  audioMacroF1: 0.85,
  falsePositiveRateMax: 0.05,
  interpretationAccuracy: 0.8,
} as const;

/** Compare measured values with v5 targets; null means not measured yet. */
export function evaluateQualityGates(
  measured: Partial<Record<keyof typeof qualityTargets, number | null>>,
) {
  return Object.fromEntries(
    Object.entries(qualityTargets).map(([key, target]) => {
      const candidate = measured[key as keyof typeof qualityTargets];
      const value = typeof candidate === "number" && Number.isFinite(candidate) && candidate >= 0 && candidate <= 1 ? candidate : null;
      const passed =
        value === null ? null : key === "falsePositiveRateMax" ? value <= target : value >= target;
      return [key, { target, measured: value, passed }];
    }),
  );
}
