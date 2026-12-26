/**
 * Evidence helpers informed by public research, without redistributing any
 * dataset or model weights.
 *
 * Pose keypoint names follow the 17-point AP-10K schema (Yu et al., NeurIPS
 * 2021). See scripts/dog-anatomy/README.md for the independently trained
 * head, source attribution and held-out validation. The helpers below
 * also accept externally supplied geometry as experimental evidence.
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
  // A static 2-D shoulder–hip distance cannot establish weight transfer.
  const weightForward = false;
  if (playBow)
    evidence.push(
      "Anatomické body: predná časť tela je znížená s ohnutými lakťami a zadok zostáva hore, čo zodpovedá hracej úklone.",
    );
  if (headLow)
    evidence.push(
      "Hlava je podľa bodov nesená nízko voči krku; môže ísť o čuchanie, neistotu alebo prípravu na pohyb.",
    );
  if (!playBow && Math.abs(spineSlope) <= 0.08)
    evidence.push("Chrbtica je podľa bodov približne vodorovná, bez výraznej úklony.");
  evidence.push(`Anatomických bodov použitých: ${present} zo 17 (schéma AP-10K).`);
  return { usable: true, present, playBow, weightForward, headLow, spineSlope, evidence };
}

/** Calibrated on 60 CC0/CC BY FSD50K bark clips (docs/dog-voice-validation.md):
 * median roughness 0.31 and tonality 0.012, so the old 0.55/0.08 cut-offs
 * were unreachable for real barks. Shared by sequence and single-event logic. */
export const HARSH_ROUGHNESS = 0.35;
export const TONAL_TONALITY = 0.02;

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
  const barks = events
    .filter(
      (event) =>
        event.vocal === "bark" &&
        Number.isFinite(event.start) &&
        Number.isFinite(event.end) &&
        event.end > event.start,
    )
    .sort((a, b) => a.start - b.start);
  const unknown = (evidence: string[]) => ({ pattern: "neurčený" as const, score: 0.5, evidence });
  if (barks.length < 2) {
    return unknown(["Na posúdenie série treba viac potvrdených štekov; jeden štekot vzor neurčí."]);
  }
  const gaps: number[] = [];
  for (let i = 1; i < barks.length; i++) gaps.push(Math.max(0, barks[i].start - barks[i - 1].end));
  const meanGap = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
  const gapVariance = gaps.reduce((sum, gap) => sum + (gap - meanGap) ** 2, 0) / gaps.length;
  const regularity =
    gaps.length >= 2 && meanGap > 0 ? Math.max(0, 1 - Math.sqrt(gapVariance) / meanGap) : null;
  const meanDuration =
    barks.reduce((sum, event) => sum + event.end - event.start, 0) / barks.length;
  // Missing descriptors are not evidence of smooth, tonal or harsh sound.
  const measured = barks.filter(
    (event) =>
      Number.isFinite(event.acoustic?.roughness) &&
      Number.isFinite(event.acoustic?.tonality) &&
      event.acoustic!.roughness! >= 0 &&
      event.acoustic!.roughness! <= 1 &&
      event.acoustic!.tonality! >= 0 &&
      event.acoustic!.tonality! <= 1,
  );
  const evidence = [
    `Séria ${barks.length} štekov: priemerná pauza ${meanGap.toFixed(1)} s` +
      (regularity === null
        ? "; pravidelnosť zatiaľ neurčená."
        : `; pravidelnosť ${Math.round(regularity * 100)} %.`),
    `Akustické črty dostupné pri ${measured.length} z ${barks.length} štekov.`,
  ];
  if (regularity === null || measured.length < 3 || measured.length / barks.length < 0.75) {
    return unknown([
      ...evidence,
      "Na odhad vzoru nestačí počet pauz alebo dostupné akustické črty.",
    ]);
  }
  const harshShare =
    measured.filter((event) => event.acoustic!.roughness! >= HARSH_ROUGHNESS).length /
    measured.length;
  const tonalShare =
    measured.filter(
      (event) =>
        event.acoustic!.tonality! >= TONAL_TONALITY && event.acoustic!.roughness! < HARSH_ROUGHNESS,
    ).length / measured.length;
  evidence.push(
    `Z meraných štekov: drsnejší charakter ${Math.round(harshShare * 100)} %, tonálnejší ${Math.round(tonalShare * 100)} %.`,
  );
  const rapid = meanGap <= 1 ? 1 : meanGap <= 2 ? 0.5 : 0;
  // Escalation: gaps shortening and/or roughness rising across the sequence
  // supports rising arousal; de-escalation supports the opposite. Compare
  // first and second halves so one outlier bark cannot drive the claim.
  if (gaps.length >= 3) {
    const half = Math.floor(gaps.length / 2);
    const earlyGap = gaps.slice(0, half).reduce((a, b) => a + b, 0) / half;
    const lateGap = gaps.slice(-half).reduce((a, b) => a + b, 0) / half;
    if (lateGap < earlyGap * 0.6)
      evidence.push(
        "Pauzy medzi štekmi sa skracujú, čo podporuje rastúce vzrušenie alebo frustráciu.",
      );
    else if (lateGap > earlyGap * 1.7)
      evidence.push(
        "Pauzy medzi štekmi sa predlžujú, čo podporuje upokojovanie alebo čakanie na odozvu.",
      );
  }
  if (measured.length >= 4) {
    const half = Math.floor(measured.length / 2);
    const rough = (list: typeof measured) =>
      list.reduce((sum, event) => sum + event.acoustic!.roughness!, 0) / list.length;
    const delta = rough(measured.slice(-half)) - rough(measured.slice(0, half));
    if (delta >= 0.15)
      evidence.push("Šteky sú ku koncu série drsnejšie, čo podporuje eskaláciu vzrušenia.");
    else if (delta <= -0.15)
      evidence.push("Šteky sú ku koncu série menej drsné, čo podporuje upokojovanie.");
  }
  const alertScore =
    0.4 * rapid + 0.25 * regularity + 0.25 * harshShare + (meanDuration >= 0.4 ? 0.1 : 0);
  const contactScore =
    0.45 * tonalShare + (meanGap > 2 ? 0.3 : meanGap > 1 ? 0.15 : 0) + 0.25 * (1 - regularity);
  if (
    harshShare >= 0.5 &&
    rapid > 0 &&
    regularity >= 0.5 &&
    alertScore >= 0.55 &&
    alertScore > contactScore + 0.15
  ) {
    evidence.push(
      "Namerané vlastnosti pripomínajú vzory spájané s poplachom alebo frustráciou; konkrétny zámer nepotvrdzujú.",
    );
    return { pattern: "poplach/frustrácia" as const, score: shrink(alertScore), evidence };
  }
  if (tonalShare >= 0.5 && meanGap > 1 && contactScore >= 0.5 && contactScore > alertScore + 0.15) {
    evidence.push(
      "Pomalšia, tonálnejšia séria pripomína vzory spájané s kontaktom alebo hrou; konkrétny zámer nepotvrdzuje.",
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
 * Calibrate displayed confidence from detector score, number of independent
 * evidence channels, conflicts and whether context is known. Returns the Slovak label
 * used across the UI plus a capped numeric value for internal ranking only.
 */
export function calibrateConfidence(input: {
  detectorScore?: number;
  evidenceCount: number;
  conflicts?: number;
  contextKnown: boolean;
}) {
  const detector = shrink(input.detectorScore ?? 0.5);
  const evidenceBoost = Math.min(0.08, Math.max(0, Math.min(3, input.evidenceCount) - 1) * 0.04);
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

/**
 * Vocal repertoire evidence beyond barking. Growl context specificity:
 * Faragó et al. (2010, Animal Behaviour; 2017, Royal Society Open Science,
 * open access) – play growls differ acoustically from agonistic growls,
 * but single growls are often misjudged, so context stays decisive.
 * Whine/howl/yip functions follow Cohen & Fox (1976) and Yeon (2007)
 * repertoire reviews; howling as long-distance contact also Lehoczky
 * et al. (2023). These are evidence notes, never a literal translation.
 */
export function vocalRepertoireEvidence(
  vocal: string,
  context: string,
  durationSeconds = 0,
): string[] {
  if (vocal === "growl")
    return [
      context === "play"
        ? "Vrčanie pri hre je bežné a podľa Faragóa a kol. sa akusticky líši od obranného; rozhoduje uvoľnené telo, prestávky a dobrovoľné pokračovanie."
        : "Vrčanie môže byť žiadosť o priestor aj súčasť hry (Faragó a kol. 2010/2017); jednotlivé vrčanie ľudia často posúdia zle, preto sledujte napätie tela a možnosť psa odísť.",
    ];
  if (vocal === "whimper")
    return [
      "Kňučanie je vysoký tonálny signál kontaktu a žiadosti; vyskytuje sa pri očakávaní, odlúčení, frustrácii aj nepohode, preto samo neurčí príčinu.",
    ];
  if (vocal === "howl")
    return [
      durationSeconds >= 2
        ? "Dlhšie tonálne vytie zodpovedá diaľkovému kontaktu alebo odpovedi na iný zvuk; u domácich psov ho často spúšťa odlúčenie či siréna."
        : "Krátke vytie môže byť odpoveď na zvuk alebo vyhľadávanie kontaktu; bez kontextu sa význam neurčí.",
    ];
  if (vocal === "yip")
    return [
      "Krátky vysoký zvuk môže znamenať prekvapenie, vzrušenie aj náhlu nepohodu; pri opakovaní alebo náhlej zmene správania zvážte veterinára.",
    ];
  return [];
}

/**
 * Displacement/appeasement cluster. Open-access work (Animal Cognition
 * 2023, CC BY 4.0; attachment-framework study 2026, CC BY 4.0) shows
 * lip/nose licking, blinking, head turning, paw lifting and yawning are
 * not linear stress meters: single cues prove little, a cluster in a
 * conflict context supports a non-aggressive/uncertain reading.
 */
const displacementCues = ["lip", "pawLift", "headTurn", "earsBack"] as const;
export function displacementCluster(signals: readonly string[]) {
  const present = displacementCues.filter((cue) => signals.includes(cue));
  if (present.length < 2)
    return {
      cluster: false,
      count: present.length,
      evidence:
        present.length === 1
          ? ["Jeden upokojovací signál sám osebe stres ani zámer nedokazuje."]
          : [],
    };
  return {
    cluster: true,
    count: present.length,
    evidence: [
      `Súčasne vidno ${present.length} upokojovacie/presmerovacie signály; ich zhluk v konflikte podporuje neistotu alebo snahu situáciu upokojiť, nie je to však lineárny meter stresu.`,
    ],
  };
}

/**
 * Registry of further public sources assessed for this feature, with the
 * exact use boundary. Nothing here is bundled unless stated.
 */
export const publicSourceRegistry = [
  {
    name: "FSD50K (Fonseca et al. 2020)",
    licence: "dataset CC BY 4.0; per-clip CC0/CC BY/CC BY-NC/Sampling+",
    use: "future validation only with per-clip licence filter (CC0/CC BY); NC clips excluded",
  },
  {
    name: "Oxford-IIIT Pet (Parkhi et al. 2012)",
    licence: "CC BY-SA 4.0, image copyright stays with owners",
    use: "candidate segmentation/breed validation with attribution and ShareAlike on redistributed data; not bundled",
  },
  {
    name: "rtmlib / RTMPose animal (Tau-J)",
    licence: "code Apache-2.0; model weights licensed separately upstream",
    use: "candidate pose runtime only after weight licence verification; not bundled",
  },
  {
    name: "SuperAnimal-Quadruped-80K (Ye et al. 2024)",
    licence: "modified MIT, academic non-commercial only",
    use: "excluded from production",
  },
  {
    name: "ESC-50",
    licence: "CC BY-NC 3.0",
    use: "excluded from production",
  },
  {
    name: "Faragó et al. 2017 growls; Animal Cognition 2023 displacement; 2026 attachment stress study",
    licence: "open access CC BY 4.0 articles",
    use: "evidence wording above, with citation in docs",
  },
] as const;
