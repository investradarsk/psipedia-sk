/**
 * Evidence helpers informed by public research, without redistributing any
 * dataset or model weights.
 *
 * Pose keypoint names follow the 17-point quadruped schema popularised by
 * AP-10K (Yu et al., NeurIPS 2021 Datasets and Benchmarks). The upstream
 * licence statements are inconsistent (CC BY 4.0 in the repository README,
 * non-commercial notes in downstream tooling), so Psipedia deliberately does
 * NOT bundle AP-10K images, annotations or derivative weights. This module
 * only interprets keypoints if a future, separately licensed pose model
 * supplies them.
 *
 * Bark-sequence patterns follow Yin & McCowan (2004): disturbance barks tend
 * to be harsher, lower, longer and more rapidly repeated; isolation/play
 * barks tend to be more tonal and modulated. Morton (1977) motivational-
 * structural rules distinguish low/harsh from high/tonal signals.
 */

export const quadrupedKeypoints = [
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
export type QuadrupedKeypoint = (typeof quadrupedKeypoints)[number];
export type Keypoint = { x: number; y: number; score?: number };

const usable = (point?: Keypoint) =>
  point && Number.isFinite(point.x) && Number.isFinite(point.y) && (point.score ?? 1) >= 0.3
    ? point
    : undefined;
const mid = (a?: Keypoint, b?: Keypoint) =>
  a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : (a ?? b);

/**
 * Interpret quadruped keypoints (normalised image coordinates, y down).
 * Returns geometry only: spine slope, head carriage, leg extension and a
 * play-bow pattern. It never claims an emotion on its own.
 */
export function interpretKeypoints(points: Partial<Record<QuadrupedKeypoint, Keypoint>>) {
  const neck = usable(points.neck);
  const tailRoot = usable(points.tailRoot);
  const nose = usable(points.nose);
  const shoulder = mid(usable(points.leftShoulder), usable(points.rightShoulder));
  const hip = mid(usable(points.leftHip), usable(points.rightHip));
  const frontPaw = mid(usable(points.leftFrontPaw), usable(points.rightFrontPaw));
  const backPaw = mid(usable(points.leftBackPaw), usable(points.rightBackPaw));
  const elbow = mid(usable(points.leftElbow), usable(points.rightElbow));
  const present = quadrupedKeypoints.filter((name) => usable(points[name])).length;
  const evidence: string[] = [];
  if (!neck || !tailRoot || present < 8) {
    return {
      usable: false,
      present,
      playBow: false,
      weightForward: false,
      headLow: false,
      spineSlope: null as number | null,
      evidence: [
        `Anatomických bodov je použiteľných ${present} zo 17; na posúdenie postoja to nestačí.`,
      ],
    };
  }
  const spineSlope = tailRoot.y - neck.y;
  const bodyLength = Math.max(0.05, Math.hypot(tailRoot.x - neck.x, tailRoot.y - neck.y));
  const frontDrop = shoulder && frontPaw ? frontPaw.y - shoulder.y : 0;
  const backDrop = hip && backPaw ? backPaw.y - hip.y : 0;
  const elbowBent = Boolean(
    shoulder && elbow && frontPaw && elbow.y > shoulder.y && frontPaw.y - elbow.y < frontDrop * 0.7,
  );
  // Play bow: front end lowered (elbows bent / shoulders low) while hips stay up.
  const playBow = spineSlope < -0.08 && elbowBent && backDrop > frontDrop;
  const headLow = Boolean(nose && nose.y > neck.y + bodyLength * 0.18);
  const weightForward = Boolean(
    shoulder && hip && Math.abs(shoulder.x - hip.x) > bodyLength * 0.25 && !playBow,
  );
  if (playBow)
    evidence.push(
      "Anatomické body: predná časť tela je znížená s ohnutými lakťami a zadok zostáva hore, čo zodpovedá hracej úklone.",
    );
  if (headLow)
    evidence.push(
      "Hlava je podľa bodov nesená nízko voči krku; môže ísť o čuchanie, neistotu alebo prípravu na pohyb.",
    );
  if (weightForward)
    evidence.push(
      "Ťažisko trupu je posunuté dopredu; spolu s napätím môže znamenať sústredenie alebo žiadosť o odstup.",
    );
  if (!playBow && Math.abs(spineSlope) <= 0.08)
    evidence.push("Chrbtica je podľa bodov približne vodorovná, bez výraznej úklony.");
  evidence.push(`Anatomických bodov použitých: ${present} zo 17 (schéma AP-10K).`);
  return { usable: true, present, playBow, weightForward, headLow, spineSlope, evidence };
}

export type BarkSequenceEvent = {
  start: number;
  end: number;
  vocal?: string;
  acoustic?: { roughness?: number; tonality?: number; dominantHz?: number };
};

/**
 * Classify a whole bark sequence, not a single bark. Rapid, regular, harsh
 * repetition supports an alert/frustration pattern; slower, tonal, irregular
 * barks support contact/play. Scores are shrunk towards 0.5 because the
 * underlying detectors are uncalibrated for meaning.
 */
export function classifyBarkSequence(events: readonly BarkSequenceEvent[]) {
  const barks = events.filter((event) => !event.vocal || event.vocal === "bark");
  if (barks.length < 2) {
    return {
      pattern: "neurčený" as const,
      score: 0.5,
      evidence: ["Na posúdenie série treba aspoň dva šteky; jeden štekot vzor neurčí."],
    };
  }
  const gaps: number[] = [];
  for (let i = 1; i < barks.length; i++) gaps.push(Math.max(0, barks[i].start - barks[i - 1].end));
  const meanGap = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
  const gapVariance =
    gaps.reduce((sum, gap) => sum + (gap - meanGap) ** 2, 0) / Math.max(1, gaps.length);
  const regularity = meanGap > 0 ? Math.max(0, 1 - Math.sqrt(gapVariance) / meanGap) : 1;
  const durations = barks.map((event) => Math.max(0, event.end - event.start));
  const meanDuration = durations.reduce((sum, value) => sum + value, 0) / durations.length;
  const harshShare =
    barks.filter((event) => (event.acoustic?.roughness ?? 0) >= 0.55).length / barks.length;
  const tonalShare =
    barks.filter(
      (event) => (event.acoustic?.tonality ?? 0) >= 0.08 && (event.acoustic?.roughness ?? 1) < 0.55,
    ).length / barks.length;
  const rapid = meanGap <= 1 ? 1 : meanGap <= 2 ? 0.5 : 0;
  const alertScore =
    0.4 * rapid + 0.25 * regularity + 0.25 * harshShare + (meanDuration >= 0.4 ? 0.1 : 0);
  const contactScore =
    0.45 * tonalShare + (meanGap > 2 ? 0.3 : meanGap > 1 ? 0.15 : 0) + 0.25 * (1 - regularity);
  const evidence = [
    `Séria ${barks.length} štekov: priemerná pauza ${meanGap.toFixed(1)} s, pravidelnosť ${Math.round(regularity * 100)} %, drsný charakter ${Math.round(harshShare * 100)} %, tonálny ${Math.round(tonalShare * 100)} %.`,
  ];
  if (alertScore >= 0.55 && alertScore > contactScore + 0.15) {
    evidence.push(
      "Rýchla, pravidelná a drsná séria je podľa Yin & McCowan zlučiteľnejšia s poplachom alebo frustráciou.",
    );
    return { pattern: "poplach/frustrácia" as const, score: shrink(alertScore), evidence };
  }
  if (contactScore >= 0.5 && contactScore > alertScore + 0.15) {
    evidence.push(
      "Pomalšia, tonálnejšia a menej pravidelná séria je zlučiteľnejšia s kontaktom, očakávaním alebo hrou.",
    );
    return { pattern: "kontakt/hra" as const, score: shrink(contactScore), evidence };
  }
  evidence.push("Séria nemá jednoznačný vzor; kontext a reč tela rozhodnú.");
  return { pattern: "zmiešaný" as const, score: 0.5, evidence };
}

/** Shrink an uncalibrated score towards 0.5 and cap it; never present certainty. */
export function shrink(score: number) {
  const bounded = Math.min(1, Math.max(0, score));
  return Math.round((0.5 + (bounded - 0.5) * 0.6) * 100) / 100;
}

/**
 * Calibrate displayed confidence from detector score, amount of independent
 * evidence, conflicts and whether context is known. Returns the Slovak label
 * used across the UI plus a capped numeric value for internal ranking only.
 */
export function calibrateConfidence(input: {
  detectorScore?: number;
  evidenceCount: number;
  conflicts?: number;
  contextKnown: boolean;
}) {
  const detector = shrink(input.detectorScore ?? 0.5);
  const evidenceBoost = Math.min(0.18, Math.max(0, input.evidenceCount - 1) * 0.04);
  const conflictPenalty = Math.min(0.25, (input.conflicts ?? 0) * 0.1);
  const contextBoost = input.contextKnown ? 0.08 : -0.08;
  const value =
    Math.round(
      Math.min(0.78, Math.max(0.2, detector + evidenceBoost + contextBoost - conflictPenalty)) *
        100,
    ) / 100;
  return { value, label: value >= 0.62 ? ("stredná" as const) : ("nízka" as const) };
}

export type FeedbackSummaryRecord = {
  rating?: string;
  context?: string;
  correctedContext?: string;
};

/**
 * Aggregate voluntary user feedback with a Wilson interval, so small samples
 * are not over-read. Agreement is self-reported, not ground truth; a
 * calibration change is only suggested from 30 rated records.
 */
export function summarizeFeedback(records: readonly FeedbackSummaryRecord[]) {
  const rated = records.filter((record) =>
    ["fits", "partial", "wrong"].includes(record.rating ?? ""),
  );
  const fits = rated.filter((record) => record.rating === "fits").length;
  const wrong = rated.filter((record) => record.rating === "wrong").length;
  const corrected = records.filter(
    (record) =>
      record.correctedContext && record.context && record.correctedContext !== record.context,
  ).length;
  const n = rated.length;
  const p = n ? fits / n : 0;
  const z = 1.96;
  const denominator = 1 + (z * z) / Math.max(1, n);
  const centre = n ? (p + (z * z) / (2 * n)) / denominator : 0;
  const margin = n ? (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / denominator : 0;
  return {
    rated: n,
    fits,
    wrong,
    correctedContexts: corrected,
    fitRate: n ? Math.round(p * 100) / 100 : null,
    fitRateInterval: n
      ? {
          low: Math.round(Math.max(0, centre - margin) * 100) / 100,
          high: Math.round(Math.min(1, centre + margin) * 100) / 100,
        }
      : null,
    readyForCalibration: n >= 30,
    note:
      n >= 30
        ? "Vzorka stačí na opatrnú kalibráciu istoty; zhoda používateľov nie je odborná pravda."
        : "Vzorka je malá; interval spoľahlivosti je široký a kalibráciu zatiaľ nemeniť.",
  };
}
