import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./dog-voice-detail.test.mjs";
import "./dog-voice-face.test.mjs";
import "./dog-voice-face-motion.test.mjs";
import "./dog-voice-transition.test.mjs";
import "./dog-voice-models.test.mjs";
import {
  vocalFromScores,
  mergeVocalWindows,
  buildSubtitleFile,
  roiAround,
  rms,
  waveform,
  interpretation,
  contextFromNote,
  playfulCaption,
  acousticFeatures,
  breedCautions,
  contextIsComplete,
  interpretVocalEvent,
} from "../lib/dog-voice-lab.ts";

test("reject non-canine sounds and weak candidate", () => {
  assert.equal(
    vocalFromScores([
      { categoryName: "Speech", score: 0.99 },
      { categoryName: "Bark", score: 0.1 },
    ]).vocal,
    null,
  );
  assert.equal(
    vocalFromScores([
      { categoryName: "Dog", score: 0.89 },
      { categoryName: "Bark", score: 0.78 },
    ]).vocal,
    "bark",
  );
  assert.equal(vocalFromScores([{ categoryName: "Whimper (dog)", score: 0.48 }]).vocal, "whimper");
});
test("merge contiguous matching windows, reject silence and preserve gaps", () => {
  const w = (start, end, vocal, energy = 0.1) => ({ start, end, vocal, score: 0.7, energy });
  const events = mergeVocalWindows([
    w(0, 1, "bark"),
    w(1, 2, "bark"),
    w(2, 3, "bark", 0),
    w(3, 4, "growl"),
  ]);
  assert.deepEqual(events, [
    { start: 0, end: 2, vocal: "bark", score: 0.7, energy: 0.1 },
    { start: 3, end: 4, vocal: "growl", score: 0.7, energy: 0.1 },
  ]);
  assert.match(
    buildSubtitleFile(events, "unknown"),
    /00:00:00,000 --> 00:00:02,000\n\[Interpretácia Psipedia · istota nízka\]/,
  );
  assert.match(interpretation("bark", "unknown"), /nedá spoľahlivo určiť/);
});
test("waveform is derived from actual PCM and ROI stays bounded", () => {
  assert.equal(rms(new Float32Array([1, -1])), 1);
  assert.deepEqual(waveform(new Float32Array([0, 0, 1, 1]), 2), [0, 1]);
  for (const [x, y] of [
    [0, 0],
    [1, 1],
    [0.5, 0.5],
  ]) {
    const b = roiAround(x, y);
    assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 1 && b.y + b.h <= 1);
  }
});
test("protected admin route; inference local; acknowledged model and no invented confidence", () => {
  const page = readFileSync("app/admin/nastroje/psi-hlas/page.tsx", "utf8");
  const component = readFileSync("components/admin-dog-voice-lab.tsx", "utf8");
  const inference = readFileSync("lib/dog-voice-analysis-client.ts", "utf8");
  assert.match(page, /requireAdminPageUser\("\/admin\/nastroje\/psi-hlas"\)/);
  assert.match(inference, /AudioClassifier\.createFromOptions/);
  const detector = readFileSync("lib/dog-voice-detector-client.ts", "utf8");
  assert.match(detector, /ObjectDetector\.createFromOptions/);
  assert.match(detector, /createCocoDetector/);
  assert.match(detector, /setBackend\("wasm"\)/);
  assert.doesNotMatch(detector, /https:\/\//);
  assert.doesNotMatch(inference, /fetch\(|https:\/\//);
  assert.match(component, /INTERPRETÁCIA PSIPEDIA/);
  assert.match(component, /Nie je to istota zámeru/);
});

test("lab response has a dedicated local-only network policy and native document link", () => {
  const worker = readFileSync("worker/index.ts", "utf8");
  const tools = readFileSync("app/admin/nastroje/page.tsx", "utf8");
  assert.match(worker, /url\.pathname === "\/admin\/nastroje\/psi-hlas"/);
  assert.match(worker, /connect-src 'self'; font-src 'self' data:; worker-src 'self' blob:/);
  assert.match(tools, /<a className=\{styles\.toolLink\} href="\/admin\/nastroje\/psi-hlas">/);
});
test("exported labels are branded Psipedia, model names only in methodology", () => {
  const render = readFileSync("lib/dog-voice-export-client.ts", "utf8");
  assert.match(render, /PSIPEDIA\.SK/);
  assert.doesNotMatch(render, /YAMNet|EfficientDet/);
});

test("Slovak context notes guide interpretation without falsely guessing intent", () => {
  assert.equal(contextFromNote("Neo štekal, keď zazvonil zvonček a prišla návšteva."), "alert");
  assert.equal(contextFromNote("Hral som sa s ním s loptičkou."), "play");
  assert.equal(contextFromNote("Ostal sám doma."), "alone");
  assert.equal(contextFromNote("Návšteva sa s ním hrala."), "unknown");
  assert.equal(contextFromNote("Nebola to hra."), "unknown");
  assert.equal(playfulCaption("bark", "alert"), "Počuj, niečo sa deje!");
});

import {
  buildFeedbackRecord,
  emptyFeedback,
  parsePublicFeedback,
  publicFeedbackPayload,
} from "../lib/dog-voice-feedback.ts";

test("public beta is unlisted and receives local-only CSP, preserving admin auth", () => {
  const page = readFileSync("app/autorizacia/psi-hlas/page.tsx", "utf8");
  const worker = readFileSync("worker/index.ts", "utf8");
  assert.match(page, /index: false/);
  assert.doesNotMatch(page, /requireAdminPageUser/);
  assert.match(worker, /url\.pathname === "\/autorizacia\/psi-hlas"/);
  assert.match(worker, /X-Robots-Tag.*noindex/);
  assert.match(worker, /isReviewAuthorRoute/);
  assert.doesNotMatch(readFileSync("app/sitemap.ts", "utf8"), /psi-hlas/);
});

test("optional records allow empty feedback, preserve real metrics, and share only known labels", () => {
  const record = buildFeedbackRecord({
    profile: {
      ...emptyFeedback,
      correction: "private",
      breed: "Neo",
      before: "private",
      breedId: "42",
      rating: "partial",
    },
    situation: "private",
    context: "alert",
    duration: 5,
    events: [{ start: 1, end: 2, score: 0.8, vocal: "bark" }],
    frames: 20,
    dogFrames: 12,
    muzzleFrames: 0,
  });
  assert.equal(record.profile.correction, "private");
  const publicRecord = publicFeedbackPayload(record);
  assert.doesNotMatch(JSON.stringify(publicRecord), /private|Neo/);
  const stored = parsePublicFeedback({
    ...publicRecord,
    secret: "ignored",
    profile: { ...publicRecord.profile, notes: "ignored" },
  });
  assert.equal(stored.profile.breedId, "42");
  assert.equal(stored.profile.rating, "partial");
  assert.equal(stored.profile.notes, undefined);
  assert.equal(stored.events[0].score, 0.8);
  assert.equal(stored.secret, undefined);
  assert.equal(parsePublicFeedback({ ...publicRecord, duration: 31 }), null);
  assert.equal(parsePublicFeedback({ ...publicRecord, muzzleFrames: 99 }), null);
  const silent = parsePublicFeedback(
    publicFeedbackPayload(
      buildFeedbackRecord({
        profile: emptyFeedback,
        situation: "",
        context: "unknown",
        duration: 3,
        events: [],
        frames: 12,
        dogFrames: 4,
        muzzleFrames: 0,
      }),
    ),
  );
  assert.ok(silent);
  assert.equal(silent.profile.rating, "");
  assert.equal(silent.events.length, 0);
});

test("feedback API requires explicit consent, bounded requests, rate limit and admin auth; deletion secret not exported", () => {
  const api = readFileSync("lib/dog-voice-feedback-server.ts", "utf8");
  const admin = readFileSync("app/api/admin/dog-voice-feedback/route.ts", "utf8");
  assert.match(api, /requireExplicitOrigin: true/);
  assert.match(api, /body.consent !== true/);
  assert.match(api, /parsePublicFeedback/);
  assert.match(api, /enforceRateLimit/);
  assert.match(api, /DELETE FROM dog_voice_feedback WHERE deletion_hash/);
  assert.match(admin, /getAdminApiUser/);
  assert.match(admin, /SELECT id, created_at, payload_json FROM dog_voice_feedback/);
  assert.doesNotMatch(admin, /deletion_hash/);
});

import { DatabaseSync } from "node:sqlite";
import { handleDogVoiceFeedback } from "../lib/dog-voice-feedback-server.ts";

test("isolated SQL: consent, insert, no raw text, verified deletion, abuse guards", async () => {
  const sql = new DatabaseSync(":memory:");
  sql.exec(readFileSync("drizzle/0196_dog_voice_feedback.sql", "utf8"));
  sql.exec(
    "CREATE TABLE security_rate_limits(bucket_key TEXT PRIMARY KEY, window_started_at TEXT NOT NULL, count INTEGER NOT NULL, expires_at TEXT NOT NULL)",
  );
  const db = {
    prepare(query) {
      const statement = sql.prepare(query);
      return {
        bind(...args) {
          return {
            async first() {
              return statement.get(...repeatNamed(args, query)) ?? null;
            },
            async run() {
              return statement.run(...repeatNamed(args, query));
            },
            async all() {
              return { results: statement.all(...repeatNamed(args, query)) };
            },
          };
        },
      };
    },
  };
  // D1 binds SQLite's numbered placeholders; node:sqlite expects a named-parameter object for ?NNN.
  function repeatNamed(args, query) {
    return /\?\d/.test(query) ? [Object.fromEntries(args.map((a, i) => ["?" + (i + 1), a]))] : args;
  }
  const bindings = { DB: db, PII_HASH_KEY: Buffer.alloc(32, 7).toString("base64url") };
  function request(body, origin = "https://psipedia.sk", ip = "192.0.2.1") {
    return new Request("https://psipedia.sk/api/public/dog-voice-feedback", {
      method: "POST",
      headers: { "content-type": "application/json", origin: origin, "cf-connecting-ip": ip },
      body: JSON.stringify(body),
    });
  }
  const record = publicFeedbackPayload(
    buildFeedbackRecord({
      profile: { ...emptyFeedback, rating: "partial" },
      situation: "private",
      context: "unknown",
      duration: 5,
      events: [],
      frames: 20,
      dogFrames: 4,
      muzzleFrames: 0,
    }),
  );
  const submit = {
    action: "submit",
    consent: true,
    record: {
      ...record,
      rawVideo: "ignored",
      profile: { ...record.profile, correction: "ignored" },
    },
  };
  assert.equal(
    (await handleDogVoiceFeedback(request({ ...submit, consent: false }), bindings)).status,
    400,
  );
  assert.equal(
    (await handleDogVoiceFeedback(request(submit, "https://external.test"), bindings)).status,
    403,
  );
  const successful = await handleDogVoiceFeedback(request(submit), bindings);
  assert.equal(successful.status, 201);
  const { deletionCode } = await successful.json();
  assert.match(deletionCode, /^[a-f0-9]{64}$/);
  const stored = sql.prepare("SELECT deletion_hash,payload_json FROM dog_voice_feedback").get();
  assert.notEqual(stored.deletion_hash, deletionCode);
  assert.equal(JSON.parse(stored.payload_json).profile.rating, "partial");
  assert.doesNotMatch(stored.payload_json, /ignored|private/);
  const removed = await handleDogVoiceFeedback(
    request({ action: "delete", code: deletionCode }),
    bindings,
  );
  assert.equal(removed.status, 200);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM dog_voice_feedback").get().n, 0);
  assert.equal(
    (
      await handleDogVoiceFeedback(
        request({ action: "submit", consent: true, record: "a".repeat(17000) }),
        bindings,
      )
    ).status,
    400,
  );
  assert.equal((await handleDogVoiceFeedback(request(submit), {})).status, 503);
  for (let i = 0; i < 12; i++)
    assert.equal(
      (
        await handleDogVoiceFeedback(
          request({ ...submit, consent: false }, undefined, "192.0.2.2"),
          bindings,
        )
      ).status,
      400,
    );
  assert.equal(
    (await handleDogVoiceFeedback(request(submit, undefined, "192.0.2.2"), bindings)).status,
    429,
  );
  sql.close();
});

test("0196 is an isolated pinned manual migration; generic backlog remains forbidden", async () => {
  const { createHash } = await import("node:crypto");
  const sql = readFileSync("drizzle/0196_dog_voice_feedback.sql");
  const script = readFileSync("scripts/production-d1-dog-feedback-0196.mjs", "utf8");
  const workflow = readFileSync(".github/workflows/production-d1-dog-feedback-0196.yml", "utf8");
  assert.ok(script.includes(createHash("sha256").update(sql).digest("hex")));
  assert.match(script, /GITHUB_EVENT_NAME === "workflow_dispatch"/);
  assert.match(workflow, /environment: production/);
  assert.match(workflow, /group: production-d1-migration/);
  assert.match(
    readFileSync("scripts/production-d1-migrate.mjs", "utf8"),
    /0196_dog_voice_feedback\.sql/,
  );
});

test("unavailable dog detector is distinct from a genuinely negative detection", () => {
  const local = buildFeedbackRecord({
    profile: emptyFeedback,
    situation: "",
    context: "unknown",
    duration: 5,
    events: [],
    frames: 20,
    dogFrames: 0,
    muzzleFrames: 8,
    dogDetectionAvailable: false,
  });
  assert.equal(parsePublicFeedback(publicFeedbackPayload(local)).dogDetectionAvailable, false);
  assert.equal(
    parsePublicFeedback({ ...publicFeedbackPayload(local), dogDetectionAvailable: true })
      .dogDetectionAvailable,
    true,
  );
  const old = publicFeedbackPayload(local);
  delete old.dogDetectionAvailable;
  assert.equal(parsePublicFeedback(old).dogDetectionAvailable, null);
  const analysis = readFileSync("lib/dog-voice-analysis-client.ts", "utf8");
  assert.match(analysis, /dogDetectionAvailable = false/);
  assert.match(analysis, /return \{ frames, dogDetectionAvailable \}/);
});

test("movie-container decode fallback uses real local audio, user activation, cleanup and retry", () => {
  const analysis = readFileSync("lib/dog-voice-analysis-client.ts", "utf8");
  const component = readFileSync("components/admin-dog-voice-lab.tsx", "utf8");
  assert.match(analysis, /createMediaElementSource\(clip\)/);
  assert.match(analysis, /createScriptProcessor/);
  assert.match(analysis, /context.resume\(\), clip.play\(\)/);
  assert.match(analysis, /URL.revokeObjectURL\(url\)/);
  assert.match(analysis, /decoded = await capturePlaybackAudio/);
  assert.match(component, /Skúsiť zvuk pri prehrávaní/);
  assert.doesNotMatch(analysis, /fetch\(|https:\/\//);
});

import {
  selectClipWindow,
  needsStreamingAudio,
  CLIP_LIMIT_BYTES,
  DIRECT_AUDIO_DECODE_LIMIT,
} from "../lib/dog-voice-lab.ts";
test("large source files stream and long videos use a bounded chosen window", () => {
  assert.equal(CLIP_LIMIT_BYTES, 500 * 1024 * 1024);
  assert.deepEqual(selectClipWindow(6), { start: 0, duration: 6 });
  assert.deepEqual(selectClipWindow(120), { start: 0, duration: 30 });
  assert.deepEqual(selectClipWindow(120, 50, 12), { start: 50, duration: 12 });
  assert.deepEqual(selectClipWindow(120, 200, 90), { start: 119, duration: 1 });
  assert.deepEqual(selectClipWindow(Infinity), { start: 0, duration: 0 });
  assert.equal(needsStreamingAudio(DIRECT_AUDIO_DECODE_LIMIT + 1, 0, 6, 6), true);
  assert.equal(needsStreamingAudio(100, 0, 30, 120), true);
  assert.equal(needsStreamingAudio(100, 10, 6, 120), true);
  assert.equal(needsStreamingAudio(100, 0, 6, 6), false);
  assert.match(
    readFileSync("lib/dog-voice-analysis-client.ts", "utf8"),
    /forcePlayback \|\| mobileWebKit\(\) \|\| streaming/,
  );
  assert.match(
    readFileSync("lib/dog-voice-export-client.ts", "utf8"),
    /clip.currentTime >= start \+ duration/,
  );
});

test("body language combines observed signals conservatively", async () => {
  const { interpretBody } = await import("../lib/dog-voice-body.ts");
  assert.equal(interpretBody([]).title, "Nedostatok podkladov");
  assert.equal(interpretBody(["bow"]).title, "Postoj pripomína hraciu úklonu");
  assert.equal(interpretBody(["bow", "loose"]).title, "Možná výzva na hru");
  assert.equal(interpretBody(["bow", "loose", "avoid"]).title, "Zmiešané signály");
  assert.equal(interpretBody(["earsBack"]).title, "Signály vyžadujú kontext");
});

test("body scene distinguishes automatic geometry from inferred interaction", async () => {
  const { summarizeBodyScene } = await import("../lib/dog-voice-body.ts");
  const dog = { box: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } };
  assert.match(summarizeBodyScene([], "play").title, /nepodarilo/);
  assert.match(summarizeBodyScene([{ dogs: [dog] }], "unknown").title, /neurčený/);
  assert.match(summarizeBodyScene([{ dogs: [dog, dog] }], "play").title, /Možná interakcia/);
  assert.match(summarizeBodyScene([{ dogs: [dog, dog] }], "unknown").detail, /nemožno rozlíšiť/);
  const component = readFileSync("components/admin-dog-voice-lab.tsx", "utf8");
  assert.match(component, /run\(false, corrected, true\)/);
  assert.match(component, /if \(!visualOnly\)/);
  assert.match(component, /sharedFile=\{isAudio \? null : file\}/);
});

test("audio-only files are accepted without pretending to contain an image", async () => {
  const { dogVoiceMediaKind } = await import("../lib/dog-voice-lab.ts");
  assert.equal(dogVoiceMediaKind({ name: "bark.m4a", type: "audio/mp4" }), "audio");
  assert.equal(dogVoiceMediaKind({ name: "sound.wav", type: "" }), "audio");
  assert.equal(dogVoiceMediaKind({ name: "dog.mp4", type: "video/mp4" }), "video");
  assert.equal(dogVoiceMediaKind({ name: "image.jpg", type: "image/jpeg" }), null);
  const component = readFileSync("components/admin-dog-voice-lab.tsx", "utf8");
  assert.match(component, /if \(audioOnly \|\| isAudio \|\| !\(el instanceof HTMLVideoElement\)\)/);
  assert.match(component, /sharedReady=\{done && !isAudio\}/);
});

test("quiet audio gain preserves silence and requires corroborated dog evidence", async () => {
  const { prepareDogAudioWindow, chooseDogAudioResult, vocalFromScores } = await import(
    "../lib/dog-voice-lab.ts"
  );
  assert.equal(prepareDogAudioWindow(new Float32Array(400)).boosted, null);
  const quiet = Float32Array.from({ length: 15600 }, (_, i) => 0.001 * Math.sin(i / 9));
  const gain = prepareDogAudioWindow(quiet);
  assert.ok(gain.boosted);
  assert.ok(Math.max(...gain.boosted) <= 0.88);
  assert.equal(
    chooseDogAudioResult(
      [{ categoryName: "Speech", score: 0.98 }],
      [{ categoryName: "Growling", score: 0.22 }],
    ).vocal,
    null,
  );
  assert.equal(
    vocalFromScores([
      { categoryName: "Dog", score: 0.64 },
      { categoryName: "Growling", score: 0.19 },
    ]).vocal,
    "growl",
  );
  assert.equal(
    chooseDogAudioResult(
      [{ categoryName: "Dog", score: 0.11 }],
      [{ categoryName: "Whimper (dog)", score: 0.54 }],
    ).vocal,
    "whimper",
  );
});

test("joint interpretation keeps sound, provided context and observed cues distinct", async () => {
  const { combineDogCommunication } = await import("../lib/dog-voice-body.ts");
  const calls = [{ start: 0, end: 1, vocal: "growl", score: 0.8 }];
  assert.match(combineDogCommunication(calls, "play", ["bow", "loose"], true).title, /hra|hru/);
  assert.match(combineDogCommunication(calls, "play", ["stiff"], true).title, /odstup/);
  const audio = combineDogCommunication(calls, "unknown", [], false);
  assert.ok(audio.evidence.includes("Bez vyhodnoteného obrazu."));
  assert.match(audio.detail, /môže/);
});

test("acoustic descriptors distinguish tonal and broadband PCM without claiming pitch identity", () => {
  const sine = Float32Array.from({ length: 16000 }, (_, i) =>
    Math.sin((2 * Math.PI * 440 * i) / 16000),
  );
  let seed = 42;
  const noise = Float32Array.from({ length: 16000 }, () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x80000000 - 1;
  });
  const tonal = acousticFeatures(sine, 16000);
  const harsh = acousticFeatures(noise, 16000);
  assert.ok(Math.abs(tonal.dominantHz - 440) < 5);
  assert.ok(tonal.tonality > harsh.tonality);
  assert.ok(harsh.roughness > tonal.roughness);
  assert.ok(harsh.zeroCrossingRate > tonal.zeroCrossingRate);
});

test("context sufficiency, two-output evidence, alternative and breed cautions", () => {
  assert.equal(contextIsComplete("unknown", "Pes štekal pri dverách na návštevu"), false);
  assert.equal(contextIsComplete("alert", "krátke"), false);
  assert.equal(contextIsComplete("alert", "Zazvonil zvonček a prišla návšteva"), true);
  const events = [
    {
      start: 1,
      end: 2,
      vocal: "bark",
      score: 0.8,
      acoustic: {
        dominantHz: 300,
        spectralCentroidHz: 700,
        tonality: 0.01,
        roughness: 0.8,
        zeroCrossingRate: 0.08,
        crestFactor: 3,
      },
    },
    {
      start: 2.4,
      end: 3.4,
      vocal: "bark",
      score: 0.8,
      acoustic: {
        dominantHz: 600,
        spectralCentroidHz: 1200,
        tonality: 0.12,
        roughness: 0.2,
        zeroCrossingRate: 0.02,
        crestFactor: 3,
      },
    },
  ];
  const result = interpretVocalEvent(events[0], "alert", {
    breed: "mops",
    events,
    dogLabel: "Pes 2",
  });
  assert.equal(result.caption, "Počuj, niečo sa deje!");
  assert.equal(result.confidence, "stredná");
  assert.match(result.alternative, /frustráciu/);
  assert.match(result.evidence.join(" "), /Yin & McCowan/);
  assert.match(result.evidence.join(" "), /krátkom ňufáku/);
  assert.match(result.evidence.join(" "), /Pes 2.*neurčuje/);
  assert.match(buildSubtitleFile(events, "alert", ["Pes 1", "Pes 2"]), /Pes 2 · istota/);
  assert.match(breedCautions("špic").join(" "), /stočený/);
  assert.match(breedCautions("kokeršpaniel").join(" "), /Klopené uši/);
  const unknown = interpretVocalEvent(events[0], "unknown", { events });
  assert.match(unknown.caption, /Štekot: možná/);
  assert.equal(unknown.confidence, "nízka");
});

test("body output is per-dog ready with confidence, alternative and morphology cautions", async () => {
  const { interpretBody, summarizeBodyScene } = await import("../lib/dog-voice-body.ts");
  const tense = interpretBody(["tailStiff", "stiff", "piloerection"], "špic");
  assert.match(tense.title, /nepokoj/);
  assert.equal(tense.confidence, "stredná");
  assert.match(tense.alternative, /vzrušenie/);
  assert.match(tense.evidence.join(" "), /stočený/);
  const dog = { box: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } };
  const scene = summarizeBodyScene(
    [
      { at: 1, dogs: [dog, dog] },
      { at: 2.5, dogs: [dog, dog] },
    ],
    "play",
  );
  assert.match(scene.evidence.join(" "), /prvý raz okolo 1\.0 s.*naposledy okolo 2\.5 s/);
  assert.match(scene.evidence.join(" "), /ktorý pes šteká/);
  assert.equal(scene.confidence, "nízka");
  const component = readFileSync("components/admin-dog-voice-lab.tsx", "utf8");
  const body = readFileSync("components/dog-voice-body.tsx", "utf8");
  assert.match(component, /1\. Čo pes asi hovorí/);
  assert.match(component, /2\. Čo hovorí reč tela/);
  assert.doesNotMatch(component, /disabled=\{[^}]*!contextComplete/);
  assert.match(body, /signalsByDog/);
  assert.match(body, /nepovinné/);
});

test("unknown context still provides a class-specific low-confidence interpretation", () => {
  for (const [vocal, expected] of [
    ["bark", /Štekot/],
    ["growl", /Vrčanie/],
    ["whimper", /Kňučanie/],
    ["howl", /Vytie/],
    ["dog", /Psí zvuk/],
    ["yip", /Krátke/],
  ]) {
    const result = interpretVocalEvent({ start: 0, end: 1, vocal, score: 0.7 }, "unknown");
    assert.match(result.caption, expected);
    assert.equal(result.confidence, "nízka");
    assert.match(result.alternative, /Doplňte/);
  }
});

test("subtitle captions distinguish vocal classes and repeated calls without external inference", async () => {
  const { interpretVocalEvent, buildSubtitleFile } = await import("../lib/dog-voice-lab.ts");
  const events = [
    { start: 0, end: 0.4, vocal: "bark", score: 0.8 },
    { start: 0.6, end: 1, vocal: "bark", score: 0.8 },
    { start: 1.4, end: 2, vocal: "whimper", score: 0.8 },
    { start: 2.5, end: 3, vocal: "growl", score: 0.8 },
  ];
  const captions = events.map((event) => interpretVocalEvent(event, "alert", { events }).caption);
  assert.equal(new Set(captions).size, 4);
  const srt = buildSubtitleFile(events, "alert");
  for (const caption of captions) assert.ok(srt.includes(caption));
  assert.match(srt, /00:00:00,600 --> 00:00:01,000/);
});

import {
  classifyBarkSequence,
  calibrateConfidence,
  interpretKeypoints,
  summarizeFeedback,
} from "../lib/dog-voice-evidence.ts";

test("bark sequence: rapid harsh regular vs slow tonal irregular", () => {
  const harsh = [0, 0.8, 1.6, 2.4].map((start) => ({
    start,
    end: start + 0.5,
    vocal: "bark",
    acoustic: { roughness: 0.9, tonality: 0.01 },
  }));
  assert.equal(classifyBarkSequence(harsh).pattern, "poplach/frustrácia");
  const tonal = [0, 3, 7.5].map((start) => ({
    start,
    end: start + 0.3,
    vocal: "bark",
    acoustic: { roughness: 0.2, tonality: 0.2 },
  }));
  assert.equal(classifyBarkSequence(tonal).pattern, "kontakt/hra");
  assert.equal(classifyBarkSequence(harsh.slice(0, 1)).pattern, "neurčený");
  assert.ok(classifyBarkSequence(harsh).score <= 0.8);
});

test("keypoints: play bow geometry, insufficient points refused", () => {
  const bow = interpretKeypoints({
    nose: { x: 0.15, y: 0.62 },
    leftEye: { x: 0.2, y: 0.55 },
    rightEye: { x: 0.24, y: 0.55 },
    neck: { x: 0.3, y: 0.58 },
    tailRoot: { x: 0.78, y: 0.34 },
    leftShoulder: { x: 0.34, y: 0.62 },
    rightShoulder: { x: 0.38, y: 0.62 },
    leftElbow: { x: 0.34, y: 0.78 },
    rightElbow: { x: 0.38, y: 0.78 },
    leftFrontPaw: { x: 0.3, y: 0.86 },
    rightFrontPaw: { x: 0.42, y: 0.86 },
    leftHip: { x: 0.72, y: 0.4 },
    rightHip: { x: 0.76, y: 0.4 },
    leftKnee: { x: 0.74, y: 0.62 },
    rightKnee: { x: 0.78, y: 0.62 },
    leftBackPaw: { x: 0.72, y: 0.88 },
    rightBackPaw: { x: 0.8, y: 0.88 },
  });
  assert.equal(bow.usable, true);
  assert.equal(bow.playBow, true);
  assert.equal(interpretKeypoints({ nose: { x: 0.5, y: 0.5 } }).usable, false);
});

test("confidence calibration is capped and feedback needs 30 ratings", () => {
  const high = calibrateConfidence({
    detectorScore: 1,
    evidenceCount: 12,
    conflicts: 0,
    contextKnown: true,
  });
  assert.ok(high.value <= 0.78);
  assert.equal(high.label, "stredná");
  assert.equal(
    calibrateConfidence({ detectorScore: 0.9, evidenceCount: 1, conflicts: 2, contextKnown: false })
      .label,
    "nízka",
  );
  const small = summarizeFeedback([{ rating: "fits" }, { rating: "wrong" }]);
  assert.equal(small.readyForCalibration, false);
  assert.ok(small.fitRateInterval.high - small.fitRateInterval.low > 0.5);
  const big = summarizeFeedback(
    Array.from({ length: 40 }, (_, i) => ({
      rating: i < 30 ? "fits" : "partial",
      context: "play",
      correctedContext: i < 5 ? "alert" : "play",
    })),
  );
  assert.equal(big.readyForCalibration, true);
  assert.equal(big.correctedContexts, 5);
});

import {
  displacementCluster,
  publicSourceRegistry,
  vocalRepertoireEvidence,
} from "../lib/dog-voice-evidence.ts";

test("vocal repertoire and displacement cluster evidence", () => {
  assert.match(vocalRepertoireEvidence("growl", "play")[0], /hre/);
  assert.match(vocalRepertoireEvidence("growl", "distance")[0], /priestor/);
  assert.match(vocalRepertoireEvidence("howl", "alone", 3)[0], /diaľkovému kontaktu/);
  assert.deepEqual(vocalRepertoireEvidence("bark", "alert"), []);
  assert.equal(displacementCluster(["lip"]).cluster, false);
  const cluster = displacementCluster(["lip", "pawLift", "headTurn"]);
  assert.equal(cluster.cluster, true);
  assert.match(cluster.evidence[0], /lineárny meter stresu/);
  assert.ok(publicSourceRegistry.some((source) => source.name.startsWith("FSD50K")));
  assert.ok(
    publicSourceRegistry.every((source) => source.licence.length > 3 && source.use.length > 3),
  );
});

test("visible anatomical posture is identified without asserting intent", async () => {
  const { summarizeBodyScene } = await import("../lib/dog-voice-body.ts");
  const dog = {
    box: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 },
    anatomy: { posture: "sit", points: [{ id: 2 }] },
  };
  const result = summarizeBodyScene([{ at: 0, dogs: [dog] }], "unknown");
  assert.equal(result.title, "Odhad postoja: sed");
  assert.match(result.detail, /nepreukazuje emóciu/);
  assert.equal(result.confidence, "nízka");
});

import {
  deterministicSample,
  isCalibrationLicence,
  validationMetrics,
} from "../lib/dog-voice-validation.ts";

test("calibration sample accepts only CC0, public domain and CC BY", () => {
  for (const ok of [
    "CC0",
    "Public domain",
    "CC BY 4.0",
    "http://creativecommons.org/publicdomain/zero/1.0/",
    "http://creativecommons.org/licenses/by/3.0/",
  ])
    assert.equal(isCalibrationLicence(ok), true, ok);
  for (const no of [
    "CC BY-SA 4.0",
    "CC BY-NC 3.0",
    "CC BY-ND 4.0",
    "http://creativecommons.org/licenses/by-nc/3.0/",
    "http://creativecommons.org/licenses/sampling+/1.0/",
  ])
    assert.equal(isCalibrationLicence(no), false, no);
});

test("validation metrics report per-class errors and abstention", () => {
  const metrics = validationMetrics([
    { expected: "bark", predicted: "bark" },
    { expected: "bark", predicted: "neurčený" },
    { expected: "growl", predicted: "bark" },
    { expected: "growl", predicted: "growl" },
  ]);
  assert.equal(metrics.total, 4);
  assert.equal(metrics.coverage, 0.75);
  assert.equal(metrics.accuracy, 0.5);
  assert.equal(metrics.perClass.bark.precision, 0.5);
  assert.equal(metrics.perClass.bark.recall, 0.5);
  assert.equal(metrics.perClass.bark.abstained, 1);
  assert.equal(metrics.confusion.growl.bark, 1);
  assert.ok(metrics.accuracyInterval.low < 0.5 && metrics.accuracyInterval.high > 0.5);
  const sample = deterministicSample(
    Array.from({ length: 100 }, (_, i) => ({ id: String(i) })),
    10,
  );
  assert.deepEqual(
    sample.map((item) => item.id),
    ["0", "10", "20", "30", "40", "50", "60", "70", "80", "90"],
  );
});

test("band-limited fallback retains original calls and rejects weak filtered signals", async () => {
  const { bandLimitDogAudio, recoverBandLimitedDogAudio } = await import("../lib/dog-voice-lab.ts");
  const signal = (hz) =>
    Float32Array.from({ length: 16000 }, (_, i) => Math.sin((2 * Math.PI * hz * i) / 16000));
  assert.ok(rms(bandLimitDogAudio(signal(500))) > 0.6);
  assert.ok(rms(bandLimitDogAudio(signal(6000))) < 0.12);
  assert.equal(rms(bandLimitDogAudio(new Float32Array(400))), 0);
  const none = { vocal: null, score: 0 };
  const existing = { vocal: "growl", score: 0.7 };
  assert.deepEqual(
    recoverBandLimitedDogAudio(existing, [{ categoryName: "Bark", score: 0.9 }], []),
    existing,
  );
  assert.deepEqual(
    recoverBandLimitedDogAudio(none, [{ categoryName: "Bark", score: 0.12 }], []),
    none,
  );
  assert.equal(
    recoverBandLimitedDogAudio(none, [{ categoryName: "Bark", score: 0.7 }], []).vocal,
    "bark",
  );
});

test("two barks with missing acoustic features do not imply regular, harsh or alert intent", () => {
  const barks = [
    { start: 0, end: 0.2, vocal: "bark" },
    { start: 0.6, end: 0.8, vocal: "bark" },
  ];
  const result = classifyBarkSequence(barks);
  assert.equal(result.pattern, "neurčený");
  assert.equal(result.score, 0.5);
  assert.match(result.evidence.join(" "), /pravidelnosť zatiaľ neurčená/);
  assert.doesNotMatch(result.evidence.join(" "), /drsnejší charakter|poplach|frustráci/);
  assert.equal(
    classifyBarkSequence([...barks, { start: 1.2, end: 1.4, vocal: "bark" }]).pattern,
    "neurčený",
  );
});

test("repeated tonal or missing-feature calls cannot masquerade as harsh barks", () => {
  const calls = [0, 0.6, 1.2, 1.8].map((start) => ({
    start,
    end: start + 0.2,
    vocal: "bark",
    acoustic: { roughness: 0.1, tonality: 0.8 },
  }));
  assert.notEqual(classifyBarkSequence(calls).pattern, "poplach/frustrácia");
  assert.equal(
    classifyBarkSequence(
      calls.map((event, i) => (i > 0 ? { ...event, acoustic: undefined } : event)),
    ).pattern,
    "neurčený",
  );
});

test("unassigned sounds remain low confidence regardless of extra explanatory notes", () => {
  const event = {
    start: 0,
    end: 0.2,
    vocal: "bark",
    score: 0.9,
    acoustic: {
      dominantHz: 200,
      roughness: 0.8,
      tonality: 0.01,
      spectralCentroidHz: 700,
      zeroCrossingRate: 0.08,
      crestFactor: 3,
    },
  };
  const events = [
    event,
    { ...event, start: 0.6, end: 0.8, acoustic: { ...event.acoustic, dominantHz: 900 } },
  ];
  const output = interpretVocalEvent(event, "alert", {
    events,
    breed: "mops",
    bodySummary: "Pes viditeľný.",
  });
  assert.equal(output.confidence, "nízka");
  assert.match(output.evidence.join(" "), /Pôvod zvuku nie je priradený/);
  assert.match(buildSubtitleFile(events, "alert"), /istota nízka/);
});

test("shifted generic recovery requires borderline original evidence and never invents a subtype", async () => {
  const { recoverShiftedGenericDogAudio } = await import("../lib/dog-voice-lab.ts");
  const none = { vocal: null, score: 0 };
  const borderline = [
    { categoryName: "Dog", score: 0.33 },
    { categoryName: "Pig", score: 0.41 },
  ];
  const shifted = [
    { categoryName: "Dog", score: 0.41 },
    { categoryName: "Growling", score: 0.14 },
  ];
  assert.deepEqual(recoverShiftedGenericDogAudio(none, borderline, shifted), {
    vocal: "dog",
    score: 0.41,
  });
  assert.equal(
    recoverShiftedGenericDogAudio(none, [{ categoryName: "Dog", score: 0.03 }], shifted).vocal,
    null,
  );
  assert.equal(
    recoverShiftedGenericDogAudio(none, borderline, [{ categoryName: "Bark", score: 0.7 }]).vocal,
    null,
  );
  const known = { vocal: "whimper", score: 0.8 };
  assert.deepEqual(recoverShiftedGenericDogAudio(known, borderline, shifted), known);
});

test("dog runtime startup is bounded; late model gets disposed", async () => {
  const { withDogRuntimeDeadline } = await import("../lib/dog-voice-detector-client.ts");
  let settle;
  let released = 0;
  const waiting = new Promise((resolve) => {
    settle = resolve;
  });
  await assert.rejects(
    withDogRuntimeDeadline(waiting, 5, () => {
      released++;
    }),
    /timed out/,
  );
  settle("model");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(released, 1);
  assert.equal(await withDogRuntimeDeadline(Promise.resolve("ready"), 100), "ready");
  const detector = readFileSync("lib/dog-voice-detector-client.ts", "utf8");
  assert.match(detector, /WASM_HAS_MULTITHREAD_SUPPORT", false/);
  assert.match(detector, /removeBackend\("wasm"\)/);
});

test("scene analysis links horse/person and audio observations without claiming cause or identity", async () => {
  const { summarizeSurroundings } = await import("../lib/dog-voice-body.ts");
  const dog = { box: { x: 0.1, y: 0.3, w: 0.2, h: 0.3 } };
  const horse = { kind: "horse", box: { x: 0.3, y: 0.1, w: 0.5, h: 0.6 }, score: 0.8 };
  const person = { kind: "person", box: { x: 0.1, y: 0.6, w: 0.4, h: 0.4 }, score: 0.85 };
  const frames = [
    { at: 0, dogs: [dog], scene: [horse, person] },
    { at: 0.5, dogs: [dog], scene: [horse, person] },
    { at: 1, dogs: [], scene: [horse] },
    { at: 1.5, dogs: [], scene: [] },
  ];
  const result = summarizeSurroundings(frames, [
    { start: 0.2, end: 0.6, vocal: "dog", score: 0.41 },
  ]);
  assert.match(result.detail, /kôň.*človek|človek.*kôň/i);
  assert.match(result.evidence.join(" "), /zdroj zvuku ani súvislosť.*nie sú potvrdené/i);
  assert.match(result.evidence.join(" "), /mohla.*kamera|pohla kamera/i);
  assert.match(summarizeSurroundings([{ at: 0, dogs: [dog], scene: null }]).title, /neoverené/);
  assert.doesNotMatch(
    summarizeSurroundings([{ at: 0, dogs: [dog], scene: [{ ...horse, score: 0.3 }] }]).detail,
    /kôň/,
  );
});

test("repeated weak livestock signals are described only as a possible larger animal", async () => {
  const { summarizeSurroundings } = await import("../lib/dog-voice-body.ts");
  const dog = { box: { x: 0.1, y: 0.3, w: 0.2, h: 0.3 } };
  const animal = { kind: "large-animal", box: { x: 0.3, y: 0.1, w: 0.5, h: 0.6 }, score: 0.43 };
  const items = [
    { at: 0, dogs: [dog], scene: [animal] },
    { at: 0.5, dogs: [dog], scene: [animal] },
  ];
  const result = summarizeSurroundings(items);
  assert.match(result.detail, /možné väčšie zviera/);
  assert.doesNotMatch(result.detail, /kôň|krava|ovca/);
  assert.doesNotMatch(summarizeSurroundings(items.slice(0, 1)).detail, /možné väčšie zviera/);
});

test("single-event acoustics use the FSD50K-calibrated thresholds", () => {
  // Roughness 0.4 / tonality 0.03 are typical real barks (medians 0.31/0.012);
  // the old 0.55/0.08 cut-offs classified them as neither harsh nor tonal.
  const harsh = {
    start: 0,
    end: 0.25,
    vocal: "bark",
    score: 0.9,
    acoustic: {
      dominantHz: 300,
      roughness: 0.4,
      tonality: 0.005,
      spectralCentroidHz: 900,
      zeroCrossingRate: 0.05,
      crestFactor: 3,
    },
  };
  const higher = {
    ...harsh,
    start: 2,
    end: 2.25,
    acoustic: { ...harsh.acoustic, dominantHz: 700 },
  };
  const out = interpretVocalEvent(harsh, "unknown", { events: [harsh, higher] });
  assert.match(out.caption, /odstup/);
  assert.match(out.evidence.join(" "), /drsnejší/);
  const tonal = {
    ...harsh,
    acoustic: { ...harsh.acoustic, dominantHz: 800, roughness: 0.2, tonality: 0.03 },
  };
  const lower = { ...harsh, start: 2, end: 2.25, acoustic: { ...harsh.acoustic, dominantHz: 400 } };
  assert.match(
    interpretVocalEvent(tonal, "unknown", { events: [tonal, lower] }).caption,
    /kontakt/,
  );
});

test("bark sequence reports escalation when gaps shorten and roughness rises", () => {
  const starts = [0, 2, 3.6, 4.6, 5.2, 5.6];
  const calls = starts.map((start, i) => ({
    start,
    end: start + 0.2,
    vocal: "bark",
    acoustic: { roughness: 0.2 + i * 0.08, tonality: 0.005 },
  }));
  const evidence = classifyBarkSequence(calls).evidence.join(" ");
  assert.match(evidence, /Pauzy medzi štekmi sa skracujú/);
  assert.match(evidence, /ku koncu série drsnejšie/);
});

test("duplicate body cues are one observation, not medium confidence", async () => {
  const { interpretBody } = await import("../lib/dog-voice-body.ts");
  assert.equal(interpretBody(["stiff", "stiff", "stiff"]).confidence, "nízka");
  assert.equal(interpretBody(["stiff", "tucked", "piloerection"]).confidence, "stredná");
  // Play cues conflicting with concern cues keep confidence low.
  assert.equal(
    interpretBody(["bow", "loose", "stiff", "tucked", "piloerection"]).confidence,
    "nízka",
  );
});

import {
  alignMuzzle,
  closestBodyFrame,
  describeMoment,
  interpretMoment,
  silentInvitation,
} from "../lib/dog-voice-timeline.ts";
import { captionEnd } from "../lib/dog-voice-lab.ts";

const momentSound = { start: 0.1, end: 0.35, vocal: "bark", score: 0.8 };
function singlePose(at, posture = "sit") {
  return {
    at,
    dogs: [
      {
        box: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
        anatomy: {
          posture,
          points: [
            { id: 0, x: 0.6, y: 0.3 },
            { id: 2, x: 0.72, y: 0.35 },
            { id: 3, x: 0.4, y: 0.38 },
          ],
        },
      },
    ],
  };
}
test("source offsets align a clipped sound, and frames expire in gaps", () => {
  const frames = [singlePose(0, "lie"), singlePose(12), singlePose(12.5)];
  const result = interpretMoment(momentSound, "unknown", {
    events: [momentSound],
    frames,
    offset: 12,
  });
  assert.match(result.body, /Sed.*doprava/);
  assert.doesNotMatch(result.body, /Ľah/);
  assert.equal(closestBodyFrame(frames, 13), undefined);
  assert.match(describeMoment(frames, 12.9, 13).detail, /nepodarilo/);
  assert.match(describeMoment([singlePose(0), singlePose(0.5, "lie")], 0, 0.5).detail, /líšia/);
});
test("manual cues affect only their sound and export, without increasing confidence", () => {
  const options = { events: [momentSound], frames: [singlePose(0)], offset: 0 };
  const marked = interpretMoment(momentSound, "unknown", {
    ...options,
    signals: ["earsBack", "lip"],
  });
  assert.match(marked.caption, /priestoru/);
  assert.equal(marked.confidence, "nízka");
  assert.notEqual(interpretMoment(momentSound, "unknown", options).caption, marked.caption);
  assert.ok(
    buildSubtitleFile(options.events, "unknown", [], [marked], 3).includes(
      marked.caption + "\n" + marked.body,
    ),
  );
  assert.match(
    interpretMoment(momentSound, "play", { ...options, signals: ["bow", "loose", "stiff"] })
      .caption,
    /Zmiešané/,
  );
});
test("multiple dogs suppress posture attribution and tentative play captions", () => {
  const frame = singlePose(0);
  frame.dogs.push(frame.dogs[0]);
  const result = interpretMoment(momentSound, "play", {
    events: [momentSound],
    frames: [frame],
    offset: 0,
    signals: ["bow", "loose"],
  });
  assert.match(result.caption, /neistý/);
  assert.doesNotMatch(result.body, /Sed/);
});
test("a tracked patch on background is removed or anchored to visible facial points", () => {
  const sample = singlePose(0);
  const frame = {
    at: 0,
    automaticRegion: true,
    motion: 0.5,
    muzzle: { x: 0, y: 0.9, w: 0.1, h: 0.1 },
  };
  const aligned = alignMuzzle(frame, sample);
  assert.ok(aligned.muzzle.x < 0.72 && aligned.muzzle.x + aligned.muzzle.w > 0.72);
  assert.equal(aligned.motion, null);
  assert.equal(alignMuzzle(frame).muzzle, null);
  assert.equal(alignMuzzle({ ...frame, automaticRegion: false }, sample).muzzle, frame.muzzle);
  sample.dogs.push(sample.dogs[0]);
  assert.equal(alignMuzzle(frame, sample).muzzle, null);
});
test("subtitle dwell is bounded by the next sound and clip end, leaving measured times intact", () => {
  const events = [momentSound, { ...momentSound, start: 1, end: 1.2 }];
  assert.equal(captionEnd(events, 0, 3), 1);
  assert.equal(captionEnd(events, 1, 1.4), 1.4);
  assert.equal(captionEnd(events, 1, 5), 2.8);
  assert.equal(momentSound.end, 0.35);
});
test("a bow caption requires repeated geometry at the bark and yields to conflicting evidence", () => {
  function low(at) {
    const sample = singlePose(at, null);
    sample.dogs[0].anatomy.points = [
      [2, 0.7],
      [3, 0.65],
      [4, 0.3],
      [5, 0.65],
      [6, 0.8],
      [7, 0.9],
      [11, 0.3],
      [13, 0.9],
    ].map(([id, y]) => ({ id, x: 0.5, y, score: 0.9 }));
    return sample;
  }
  const options = { events: [momentSound], offset: 0, frames: [low(0), low(0.5)] };
  assert.match(interpretMoment(momentSound, "unknown", options).caption, /pozývam/);
  assert.doesNotMatch(
    interpretMoment(momentSound, "unknown", { ...options, frames: [low(0)] }).caption,
    /pozývam/,
  );
  assert.doesNotMatch(
    interpretMoment(momentSound, "unknown", { ...options, signals: ["avoid"] }).caption,
    /pozývam/,
  );
});
test("local bark runs yield different captions, and a break prevents carry-over", () => {
  const events = [0, 0.6, 1.2, 8].map((start) => ({
    ...momentSound,
    start,
    end: start + 0.25,
    acoustic: { roughness: 0.5, tonality: 0.005 },
  }));
  const read = (event) =>
    interpretMoment(event, "unknown", { events, frames: [], offset: 0 }).caption;
  assert.match(read(events[0]), /Pozor/);
  assert.notEqual(read(events[0]), read(events[1]));
  assert.equal(read(events[3]), "Hej, čo sa deje?");
  assert.notEqual(read(events[3]), read(events[1]));
  assert.match(
    interpretMoment(events[3], "unknown", { events, frames: [], offset: 0 }).evidence[0],
    /Štekot/,
  );
});
test("missing head landmarks are not a vote for or against a direction", () => {
  const samples = [singlePose(0), singlePose(0.25), singlePose(0.5)];
  samples[1].dogs[0].anatomy.points = [];
  assert.match(describeMoment(samples, 0, 0.5).detail, /doprava/);
  samples[2].dogs[0].anatomy.points[1].x = 0.15;
  assert.doesNotMatch(describeMoment(samples, 0, 0.5).detail, /doprava|doľava/);
});

import {
  trackDogs,
  changedScene,
  poseChange,
  pairTrend,
  eventContext,
  muzzleOverlap,
  patchDifference,
} from "../lib/dog-communication-motion.ts";
import {
  competingSounds,
  audioTrace,
  periodicHz,
  acousticSummary,
} from "../lib/dog-communication-sound.ts";
import { openObservations, importObservation } from "../scripts/dog-observations.mjs";

const trackSample = (at, ...xs) => ({
  at,
  dogs: xs.map((x) => ({ box: { x, y: 0.3, w: 0.2, h: 0.3 } })),
});
test("local tracks survive detection reordering but stop at gaps and hard cuts", () => {
  const frames = trackDogs([
    trackSample(0, 0.1, 0.7),
    trackSample(0.5, 0.68, 0.12),
    trackSample(1),
    trackSample(1.5, 0.12),
    { ...trackSample(2, 0.12), cut: true },
  ]);
  assert.deepEqual(
    frames.map((f) => f.dogs.map((d) => d.trackId)),
    [[1, 2], [2, 1], [], [3], [4]],
  );
  assert.ok(changedScene(new Uint8ClampedArray(16), new Uint8ClampedArray(16).fill(230)));
});
test("ambiguous crossings never reuse one track for two dogs", () => {
  const f = trackDogs([trackSample(0, 0.2), trackSample(0.5, 0.18, 0.23)]);
  assert.deepEqual(
    f[1].dogs.map((d) => d.trackId),
    [2, 3],
  );
});
test("shared pan and zoom leave relative separation and paw displacement unchanged", () => {
  const samples = trackDogs([
    trackSample(0, 0.1, 0.55),
    trackSample(0.4, 0.1, 0.55),
    trackSample(0.8, 0.1, 0.55),
  ]);
  samples.forEach((f, i) =>
    f.dogs.forEach(({ box }) => {
      box.x = box.x * (1 + i * 0.1) + i * 0.02;
      box.h *= 1 + i * 0.1;
      box.w *= 1 + i * 0.1;
    }),
  );
  assert.equal(pairTrend(samples), null);
  assert.ok(
    pairTrend(
      trackDogs([
        trackSample(0, 0.1, 0.7),
        trackSample(0.5, 0.16, 0.64),
        trackSample(1, 0.22, 0.58),
      ]),
    ),
  );
  const pose = (scale, pan) => ({
    trackId: 1,
    anatomy: {
      points: [
        [2, 0.6, 0.35],
        [3, 0.5, 0.5],
        [4, 0.2, 0.4],
        [7, 0.6, 0.8],
      ].map(([id, x, y]) => ({ id, x: x * scale + pan, y: y * scale + pan })),
    },
  });
  assert.deepEqual(poseChange(pose(1, 0), pose(0.6, 0.2)), {
    angle: 0,
    paws: [0, null, null, null],
  });
  assert.equal(poseChange(pose(1, 0), { ...pose(1, 0), trackId: 2 }), null);
});
test("pre, during and post phases are disjoint and respect selection offset", () => {
  const frames = [trackSample(7, 0.1), trackSample(8), trackSample(8.5, 0.2), trackSample(9, 0.3)];
  const parts = eventContext(frames, { start: 1, end: 1.5 }, 7);
  assert.match(parts[0], /1\/1/);
  assert.match(parts[1], /nezachytený/);
  assert.match(parts[2], /2\/2/);
});
test("nose comparison requires the entire measurement interval inside the event", () => {
  const f = [{ at: 4.5, deltaStart: 4, noseDelta: 10 }];
  assert.equal(muzzleOverlap(f, 4.2, 5), null);
  assert.equal(muzzleOverlap(f, 4, 5).change, 10);
  assert.equal(patchDifference(new Uint8ClampedArray(16), new Uint8ClampedArray(16).fill(35)), 0);
});
test("period estimation rejects silence, respects pitch on test tones and tracks attenuation", () => {
  assert.equal(periodicHz(new Float32Array(800)), null);
  for (const hz of [90, 110, 220, 440, 650, 900, 1100]) {
    const samples = Float32Array.from(
      { length: 1600 },
      (_, i) => Math.sin((2 * Math.PI * hz * i) / 16000) * (i < 800 ? 0.8 : 0.08),
    );
    const trace = audioTrace(samples);
    assert.ok(trace.every((p) => Math.abs(p.hz - hz) / hz < 0.03));
    assert.ok(Math.abs(trace[0].db - trace[1].db - 20) <= 1);
  }
});
test("co-occurring speech and animal signals prevent single-source captions", () => {
  const mix = competingSounds([
    { categoryName: "Speech", score: 0.7 },
    { categoryName: "Meow", score: 0.8 },
  ]);
  assert.deepEqual(mix, ["ľudský hlas", "iné zviera"]);
  const event = { start: 0, end: 1, vocal: "bark", score: 0.9 };
  const summary = acousticSummary(
    event,
    [{ start: 0, end: 1, background: mix }],
    Array.from({ length: 4 }, () => ({ at: 0.1, db: -6, hz: 220 })),
  );
  assert.equal(summary.periodicHz, null);
  const result = interpretMoment(event, "play", {
    events: [event],
    frames: [],
    offset: 0,
    signals: ["bow", "loose"],
    interference: mix,
  });
  assert.match(result.caption, /zmiešanej/);
  assert.equal(result.confidence, "nízka");
});
test("extended local clip is opt-in and does not change public consent contract", () => {
  assert.equal(selectClipWindow(200, 20, 90).duration, 30);
  assert.equal(selectClipWindow(200, 20, 90, 60).duration, 60);
  assert.equal(needsStreamingAudio(5000, 0, 45, 45), true);
  assert.equal(selectClipWindow(63, 40, 60, 60).duration, 23);
});
test("versioned offline review rejects invalid timestamps atomically and separates user from experts", () => {
  const db = openObservations(":memory:");
  try {
    const record = {
      duration: 3,
      context: "unknown",
      observation: {
        schema: "psipedia.observation/2",
        pipeline: "local-17-v2",
        training: false,
        review: "unverified",
        offset: 0,
        machine: { visual: [], sounds: [{ start: 1, end: 4, vocal: "bark" }] },
        user: { dogCount: 1, momentCues: { 0: ["lip"] }, bodyCues: [] },
      },
    };
    assert.throws(() => importObservation(db, record), /outside observation/);
    assert.equal(db.prepare("select count(*) n from observation_v2").get().n, 0);
    record.observation.machine.sounds[0].end = 2;
    importObservation(db, record);
    const status = () => db.prepare("SELECT status FROM quality_v2 WHERE id=1").get().status;
    const add = db.prepare(
      "INSERT INTO annotation_v2(measurement,provenance,reviewer,label,revision) VALUES(1,'reviewer',?,?,?)",
    );
    add.run("a", "lip", 1);
    assert.equal(status(), "pending");
    add.run("b", "unknown", 1);
    assert.equal(status(), "disagreement");
    add.run("b", "lip", 2);
    assert.equal(status(), "agreement");
    db.exec("DELETE FROM observation_v2");
    assert.equal(db.prepare("SELECT count(*) n FROM annotation_v2").get().n, 0);
  } finally {
    db.close();
  }
});

test("partial head evidence survives abstention without inferring gaze or limbs", async () => {
  const { summarizeBodyScene } = await import("../lib/dog-voice-body.ts");
  const frames = [4, 4.5, 5].map((at) => singlePose(at, null));
  for (const f of frames) f.dogs[0].trackId = 1;
  const scene = summarizeBodyScene(frames, "unknown");
  assert.match(scene.detail, /labky/);
  assert.match(scene.evidence.join(" "), /4,00 – 5,00 s · Hlava smeruje v obraze doprava/);
  assert.doesNotMatch(scene.evidence.join(" "), /Sed|Ľah|Stoj/);
  frames[1].dogs[0].trackId = 2;
  assert.doesNotMatch(summarizeBodyScene(frames, "unknown").evidence.join(" "), /Hlava smeruje/);
});

test("posture intervals never bridge an absent dog, a cut, missing posture or a second dog", async () => {
  const { summarizeBodyScene } = await import("../lib/dog-voice-body.ts");
  const frame = (at) => {
    const f = singlePose(at);
    f.dogs[0].trackId = 1;
    return f;
  };
  const labels = (frames) => summarizeBodyScene(frames, "unknown").evidence.join(" ");
  assert.match(labels([frame(0), frame(0.5)]), /0,00 – 0,50 s · Sed/);
  const unknown = frame(0.2);
  unknown.dogs[0].anatomy.posture = null;
  assert.doesNotMatch(labels([frame(0), unknown, frame(0.5)]), /· Sed/);
  assert.doesNotMatch(labels([frame(0), { at: 0.2, dogs: [] }, frame(0.5)]), /· Sed/);
  assert.doesNotMatch(labels([frame(0), { ...frame(0.5), cut: true }]), /· Sed/);
  assert.doesNotMatch(labels([frame(0), frame(1)]), /· Sed/);
  assert.doesNotMatch(
    labels([frame(0), frame(0.5), { dogs: [frame(1).dogs[0], frame(1).dogs[0]] }]),
    /· Sed/,
  );
});

function requestFrames(kind, offset = 0) {
  return [0, 0.25, 0.5].map((at) => {
    const f = singlePose(offset + at);
    f.dogs[0].trackId = 1;
    f.scene = kind ? [{ kind, score: 0.85, box: { x: 0.69, y: 0.35, w: 0.06, h: 0.08 } }] : [];
    return f;
  });
}
function ask(situation, frames = requestFrames(), options = {}, event = momentSound) {
  return interpretMoment(event, contextFromNote(situation), {
    frames,
    situation,
    offset: 0,
    events: [event],
    ...options,
  });
}

test("ball request without any prompt needs a repeated nearby ball, play posture and bark", () => {
  const frames = requestFrames("sports ball", 10);
  for (const f of frames) {
    f.dogs[0].anatomy = {
      posture: null,
      points: [
        [0, 0.6],
        [2, 0.7],
        [3, 0.65],
        [4, 0.3],
        [5, 0.65],
        [6, 0.8],
        [7, 0.9],
        [11, 0.3],
        [13, 0.9],
      ].map(([id, y]) => ({ id, y, x: 0.5, score: 0.9 })),
    };
    f.scene[0].box = { x: 0.49, y: 0.69, w: 0.05, h: 0.05 };
  }
  const result = ask("", frames, { offset: 10 });
  assert.equal(silentInvitation(frames).caption, "Zahráme sa s loptičkou?");
  assert.equal(silentInvitation(frames.slice(0, 1)), undefined);
  assert.equal(
    silentInvitation([...frames, { at: 11, dogs: [frames[0].dogs[0], frames[0].dogs[0]] }]),
    undefined,
  );
  assert.equal(result.caption, "Hoď mi loptičku!");
  assert.match(result.meaning, /loptu/);
  assert.equal(result.confidence, "nízka");
  assert.match(buildSubtitleFile([momentSound], "unknown", [], [result]), /Hoď mi loptičku!/);
  for (const f of frames) f.scene[0].box.x = 0;
  assert.equal(ask("", frames, { offset: 10 }).specific, undefined);
  assert.equal(ask("", requestFrames("sports ball")).caption, "Zahráme sa s loptičkou?");
  const standing = requestFrames("sports ball");
  for (const f of standing) f.dogs[0].anatomy.posture = "stand";
  assert.equal(ask("", standing).specific, undefined);
});
test("a bowl is not proof of food and details from the owner remain labelled", () => {
  const bowl = requestFrames("bowl");
  assert.equal(ask("", bowl).caption, "Pozrieš sa mi do misky?");
  assert.equal(ask("Pripravujem granule.", bowl).caption, "Dáš mi granule?");
  assert.equal(ask("Držím v ruke pamlsok.").caption, "Dáš mi pamlsok?");
  assert.match(ask("Držím v ruke pamlsok.").meaning, /opise/);
  assert.equal(ask("Neo mi priniesol loptičku.").caption, "Hoď mi loptičku!");
  assert.equal(ask("Pripravujem granule.", []).specific, undefined);
  assert.equal(ask("Pripravujem granule.", requestFrames("sports ball")).specific, undefined);
});
test("outdoor routine, discomfort and competing explanations stay separate", () => {
  const whine = { ...momentSound, vocal: "whimper" };
  assert.equal(ask("Stojí pri dverách.").specific, undefined);
  assert.equal(ask("Pri dverách čaká na prechádzku.").caption, "Pôjdeme von?");
  assert.match(
    ask("Pri dverách si vždy pýta ísť von cikať.", requestFrames(), {}, whine).caption,
    /vycikať/,
  );
  assert.doesNotMatch(ask("", requestFrames(), {}, whine).caption, /cikať|príjemne/);
  const tense = ask("", requestFrames(), { signals: ["tucked", "stiff"] }, whine);
  assert.match(tense.caption, /príjemne/);
  assert.match(tense.alternative, /nepotvrdzuje/);
  assert.equal(
    ask("Pri dverách si vždy pýta ísť von cikať, zazvonil zvonček.").specific,
    undefined,
  );
});
test("no concrete request on conflict, weak audio, lost identity, later events or negation", () => {
  const note = "Neo mi priniesol loptičku.";
  for (const opts of [
    { signals: ["stiff"] },
    { interference: ["reč"] },
    { reportedDogs: 2 },
    { globalCaution: true },
  ]) {
    assert.equal(ask(note, requestFrames(), opts).specific, undefined);
  }
  assert.equal(ask(note, requestFrames(), {}, { ...momentSound, score: 0.1 }).specific, undefined);
  assert.equal(
    ask(note, requestFrames(undefined, 12), {}, { ...momentSound, start: 12.1, end: 12.35 })
      .specific,
    undefined,
  );
  const cut = requestFrames();
  cut[1].cut = true;
  assert.equal(ask(note, cut).specific, undefined);
  assert.equal(contextFromNote("Neo mi nepriniesol loptičku."), "unknown");
  assert.equal(ask("Neo mi nepriniesol loptičku.").specific, undefined);
  assert.equal(ask("Neo mi priniesol loptičku a stuhol.").specific, undefined);
  const series = [0, 0.6, 1.2].map((start) => ({
    ...momentSound,
    start,
    end: start + 0.25,
    acoustic: { roughness: 0.5, tonality: 0.005 },
  }));
  assert.equal(ask(note, requestFrames(), { events: series }, series[0]).specific, undefined);
});

import { mergeCanineCandidates, needsOccludedRescue, tilePlan, reconcileCanineAnatomy } from "../lib/dog-voice-detector.ts";

test("occluded rescue: weak hit needs corroboration from another view", () => {
  const box = { x: 0.4, y: 0.3, w: 0.3, h: 0.4 };
  assert.equal(mergeCanineCandidates([{ box, score: 0.38, view: 1 }]).length, 0);
  const merged = mergeCanineCandidates([
    { box, score: 0.38, view: 1 },
    { box: { ...box, x: 0.41 }, score: 0.34, view: 2 },
  ]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].score, 0.38);
});

test("occluded rescue triggers without a confident full-frame dog, any aspect", () => {
  assert.equal(needsOccludedRescue([]), true);
  assert.equal(needsOccludedRescue([{ box: { x: 0, y: 0, w: 0.2, h: 0.2 }, score: 0.5 }]), true);
  assert.equal(needsOccludedRescue([{ box: { x: 0, y: 0, w: 0.2, h: 0.2 }, score: 0.9 }]), false);
  for (const [w, h] of [
    [854, 480],
    [480, 854],
    [640, 640],
  ]) {
    const tiles = tilePlan(w, h, false);
    assert.ok(tiles.length >= 3);
    for (const [x, y, tw, th] of tiles) assert.ok(x + tw <= 1.001 && y + th <= 1.001);
  }
});

import { anatomyAvailability, inferIntents, createDogProfile, updateDogProfile, profileIntentPrior, evaluateQualityGates, qualityMetrics, splitByGroup } from "../lib/dog-voice-v5.ts";

test("v5 requires independent observed signals; conflict or a single signal abstains", () => {
  assert.equal(inferIntents({features: ["bark"]}).answered, false);
  assert.equal(inferIntents({features: ["playBow", "growl", "toyNear"]}).answered, false);
  assert.equal(inferIntents({features: ["toyDropped", "gazePersonToy", "playBow"]}).intent, "throw-again");
  assert.equal(inferIntents({features: ["bark"], profilePrior: {"throw-again": 100}}).answered, false);
});

test("v5 does not claim unavailable anatomical channels or profile consent", () => {
  assert.equal(anatomyAvailability([{at: 0, dog: {box: {x: 0,y: 0,w: 1,h: 1}, landmarks: {nose: {x: 0.5,y: 0.5,score: 0.8}}}}]).channels.muzzle, false);
  assert.equal(createDogProfile("Neo", false), null);
  let profile = createDogProfile("Neo", true);
  for (let i=0; i<10; i++) profile=updateDogProfile(profile,{intent:"throw-again",feedback:"confirmed"});
  assert.equal(profileIntentPrior(profile)["throw-again"], 0.75);
});

test("v5 quality gates require real measurements and group-disjoint splits", () => {
  assert.equal(evaluateQualityGates({visibleDogRecall: null, postureAccuracy: NaN, audioMacroF1: 1.5}).visibleDogRecall.passed, null);
  assert.equal(evaluateQualityGates({postureAccuracy: NaN}).postureAccuracy.passed, null);
  assert.equal(evaluateQualityGates({audioMacroF1: 1.5}).audioMacroF1.passed, null);
  assert.equal(qualityMetrics([{expected:"negative",predicted:"negative"},{expected:"negative",predicted:"bark"}]).falsePositiveRate, 0.5);
  const split=splitByGroup([{group:"A"},{group:"A"},{group:"B"},{group:"C"}]);
  assert.ok(split.train.every(item=>!split.testGroups.includes(item.group)));
});

test("real crop-rescue regression: one dog with two overlapping head/body boxes", () => {
  const anatomy = (points) => ({posture: null, points: points.map(([id,x,y]) => ({id,x,y,score: 0.8}))});
  // Rounded normalized geometry measured from two displayed overlays of one dog.
  const body = {box:{x:.003,y:.405,w:.539,h:.182},score:.88,
    anatomy:anatomy([[1,.365,.501],[2,.488,.513],[3,.242,.501]])};
  const crop = {box:{x:.305,y:.404,w:.233,h:.276},score:.48,
    anatomy:anatomy([[1,.375,.505],[2,.505,.495],[3,.318,.537]])};
  assert.deepEqual(reconcileCanineAnatomy([body,crop],512/910),[body]);
  assert.deepEqual(reconcileCanineAnatomy([crop,body],512/910),[body]);
  const distinct = {...crop,anatomy:anatomy([[1,.375,.505],[2,.65,.56],[3,.318,.537]])};
  assert.deepEqual(reconcileCanineAnatomy([body,distinct],512/910),[body,distinct]);
  const missing = {...crop,anatomy:anatomy([[2,.505,.495]])};
  assert.deepEqual(reconcileCanineAnatomy([body,missing],512/910),[body,missing]);
  const noOverlap = {...crop,box:{x:.7,y:.4,w:.25,h:.28}};
  assert.deepEqual(reconcileCanineAnatomy([body,noOverlap],512/910),[body,noOverlap]);
  assert.deepEqual(reconcileCanineAnatomy([body,crop],0),[body,crop]);
});

import { mergeSceneCandidates, projectSceneCandidate } from "../lib/dog-voice-detector.ts";
test("scene rescue maps cropped actors, requires corroboration, and preserves full-frame actors", () => {
  const horse = {kind:"horse",box:{x:.2,y:.2,w:.4,h:.4},score:.8};
  const crop = projectSceneCandidate(horse,[.25,0,.5,1],1);
  assert.ok(Math.abs(crop.box.x - .35) < 1e-8);
  assert.equal(crop.box.w,.2);
  assert.deepEqual(mergeSceneCandidates([crop]),[]);
  const second = {...crop,view:2,score:.7};
  assert.deepEqual(mergeSceneCandidates([crop,second]),[{kind:"horse",box:crop.box,score:.8}]);
  assert.deepEqual(mergeSceneCandidates([crop,{...second,view:1}]),[]);
  assert.deepEqual(mergeSceneCandidates([crop,{...second,box:{x:.8,y:.8,w:.1,h:.1}}]),[]);
  assert.equal(mergeSceneCandidates([{...crop,view:0}]).length,1);
  assert.equal(mergeSceneCandidates([crop,{...second,kind:"cow"}])[0].kind,"large-animal");
  assert.equal(mergeSceneCandidates([crop,{...second,kind:"large-animal",score:.45}])[0].kind,"large-animal");
  assert.deepEqual(mergeSceneCandidates([{...crop,kind:"horse",score:.4,view:0}]),[]);
});

test("single extra candidate in a video does not imply a social situation", async () => {
  const { summarizeBodyScene } = await import("../lib/dog-voice-body.ts");
  const frames = [singlePose(0), singlePose(.5), singlePose(1), singlePose(1.5)];
  frames[2].dogs.push({...frames[2].dogs[0]});
  const summary = summarizeBodyScene(frames,"unknown");
  assert.doesNotMatch(summary.title,/Sociálna situácia/);
  assert.match(summary.evidence.join(" "),/ďalší pes nebol potvrdený/);
  const moment = describeMoment(frames,.9,1.1);
  assert.equal(moment.multiple,true);
  assert.match(moment.detail,/Nejednoznačná druhá detekcia/);
  frames[3].dogs.push({...frames[3].dogs[0]});
  assert.match(summarizeBodyScene(frames,"unknown").title,/Sociálna situácia/);
});

import { buildAutomaticReport, automaticMoment, initialVoiceEvent } from "../lib/dog-voice-automatic.ts";
test("automatic report counts actually measured body regions and covers silent intervals", () => {
  const frames = [0,.5,1,1.5,2,2.5,3].map(at => ({
    at, dogs:[{trackId:1,score:.8,box:{x:.1,y:.1,w:.5,h:.6},
      anatomy:{posture:"sit",points:[{id:2,x:.3,y:.3,score:.8},{id:3,x:.2,y:.4,score:.8}]}}],
    scene:[],
  }));
  const report=buildAutomaticReport({mode:"video",frames,events:[],offset:0,duration:4,audioAvailable:true});
  assert.equal(report.dogSamples,7);
  assert.equal(report.tracks[0].coverage.find(r=>r.label==="Hlava a krk").count,7);
  assert.equal(report.tracks[0].coverage.find(r=>r.label==="Uši").count,0);
  assert.equal(report.tracks[0].coverage.find(r=>r.label==="Chvost").count,0);
  assert.equal(report.segments.length,2);
  assert.ok(report.segments.every(s=>s.sounds.length===0));
  const event={start:.1,end:.5,vocal:"dog",score:.5};
  const base={events:[event],frames,offset:0};
  assert.deepEqual(automaticMoment(event,base),automaticMoment(event,{
    ...base,situation:"Hra",context:"play",reportedDogs:8,signals:["bow","loose"],dogLabel:"Pes 5"
  }));
  const source=readFileSync("components/admin-dog-voice-lab.tsx","utf8");
  assert.doesNotMatch(source,/2\. Kontext situácie/);
  assert.match(source,/automaticMoment\(event,/);
});

import { visualCaptionAt, buildAutomaticSubtitleFile } from "../lib/dog-voice-automatic.ts";
test("silent visual captions require stable observations and never overlap sound cues", () => {
  const frames = [0,.5,1,1.5,2].map(at => ({
    ...singlePose(at,"sit"),
    dogs:singlePose(at,"sit").dogs.map(d=>({...d,trackId:1})),
  }));
  assert.match(visualCaptionAt(frames,.5), /Sed/);
  assert.equal(visualCaptionAt([frames[0]],0),null);
  const event={start:.5,end:1,vocal:"bark",score:.8};
  const moment=automaticMoment(event,{events:[event],frames,offset:0});
  assert.match(buildAutomaticSubtitleFile([],[],frames,0,2),/Pozorovanie reči tela/);
  const output=buildAutomaticSubtitleFile([event],[moment],frames,0,2);
  assert.match(output,/Interpretácia Psipedia/);
});



import { measureDetailedAcoustics } from "../lib/dog-voice-acoustics.ts";

const acousticFixture = (duration, calls, scale = .4, background = 0) =>
  Float32Array.from({length:Math.round(16000*duration)}, (_,i)=>{
    const at=i/16000;
    let x=background*Math.sin(2*Math.PI*73*at);
    for(const [start,end,from,to] of calls)if(at>=start&&at<end){
      const t=at-start, span=end-start;
      // Linear chirp with short fades to approximate an amplitude attack/release.
      const envelope=Math.min(1,t/.005,(end-at)/.005);
      x+=scale*envelope*Math.sin(2*Math.PI*(from*t+(to-from)*t*t/(2*span)));
    }
    return x;
  });
const acousticEvent = (start,end,score=.9,vocal="bark")=>({start,end,vocal,score});
const runDetailed = (pcm, events, windows=events) =>
  measureDetailedAcoustics(pcm,events,windows,audioTrace(pcm));

test("detailed original PCM separates three short impulses inside one merged bark event",()=>{
  const pcm=acousticFixture(3,[[.25,.48,350,350],[.68,1.08,300,400],[1.35,1.6,350,350]]);
  const result=runDetailed(pcm,[acousticEvent(0,2)]);
  const d=result.details[0];
  assert.equal(d.pulses.length,3);
  assert.ok(Math.abs(d.pulses[0].start-.25)<=.02);
  assert.ok(Math.abs(d.pulses[2].end-1.6)<=.02);
  assert.ok(Math.abs(d.pauses[0]-.2)<=.02);
  assert.ok(Math.abs(d.pauses[1]-.27)<=.02);
  assert.ok(d.pitch.median>330&&d.pitch.median<370);
  assert.ok(d.pitchCurves.some(c=>c.trend==="stúpajúci"&&c.to>c.from));
  assert.ok(d.centroid.median>300&&d.centroid.median<500);
  assert.equal(result.sequences.length,1);
  assert.ok(result.sequences[0].ratePerMinute>80);
});
test("detailed relative levels follow a gain change without changing pulse timings",()=>{
  const calls=[[.2,.5,440,440],[.8,1.2,440,440]];
  const loud=runDetailed(acousticFixture(2,calls,.4),[acousticEvent(0,1.5)]).details[0];
  const quiet=runDetailed(acousticFixture(2,calls,.04),[acousticEvent(0,1.5)]).details[0];
  assert.deepEqual(loud.pulses,quiet.pulses);
  assert.ok(Math.abs(loud.level.median-quiet.level.median-20)<.2);
  assert.ok(Math.abs(loud.pitch.median-quiet.pitch.median)<3);
});
test("very quiet but separated periodic impulse still affords frequency measurement",()=>{
  const pcm=acousticFixture(2,[[.2,.7,440,440]],.0003);
  const d=runDetailed(pcm,[acousticEvent(0,1)]).details[0];
  assert.equal(d.pulses.length,1);
  assert.ok(d.level.median< -65);
  assert.ok(Math.abs(d.pitch.median-440)<5);
  assert.ok(d.warnings.some(w=>w.includes("Tichý")));
});
test("mixed clip-clop with a weak canine score suppresses dog pitch and pulse attribution",()=>{
  assert.deepEqual(competingSounds([{categoryName:"Clip-clop",score:.8}]),["iné zviera"]);
  const pcm=acousticFixture(2,[[.3,.8,220,220]]);
  const event=acousticEvent(0,1,.4,"growl");
  const d=runDetailed(pcm,[event],[{...event,background:["iné zviera"]}]).details[0];
  assert.deepEqual(d.pulses,[]);
  assert.equal(d.pitch,null);
  assert.ok(d.warnings.some(w=>w.includes("oddeliť hlas psa")));
  assert.ok(d.warnings.some(w=>w.includes("Slabšie")));
  assert.ok(d.dominant!==null); // measurements of the whole recording still exist
});
test("silence, sustained low-contrast sound and digital overload abstain from impulse count",()=>{
  const ev=[acousticEvent(0,1)];
  for(const pcm of [new Float32Array(16000),acousticFixture(1,[[0,1,440,440]]),
    Float32Array.from(acousticFixture(2,[[.2,.8,440,440]],3),x=>Math.max(-1,Math.min(1,x)))]){
    const d=runDetailed(pcm,ev).details[0];
    assert.deepEqual(d.pulses,[]);
    assert.equal(d.pitch,null);
    assert.ok(d.warnings.length);
  }
  assert.equal(runDetailed(new Float32Array(16000),[]).details.length,0);
});
test("rhythm does not bridge an uncertain event, mixed speakers, or long interval",()=>{
  const events=[acousticEvent(0,1),acousticEvent(1,2,.4,"dog"),acousticEvent(2,3)];
  const pcm=acousticFixture(4,[[.2,.5,350,350],[1.2,1.5,350,350],[2.2,2.5,350,350]]);
  const result=runDetailed(pcm,events);
  assert.equal(result.details[0].pulses.length,1);
  assert.equal(result.details[1].pulses.length,0);
  assert.equal(result.details[2].pulses.length,1);
  assert.deepEqual(result.sequences,[]);
});
test("detailed acoustics stays local and is exposed by the analysis entry point",()=>{
  const analysis=readFileSync("lib/dog-voice-analysis-client.ts","utf8");
  const component=readFileSync("components/admin-dog-voice-lab.tsx","utf8");
  assert.match(analysis,/measureDetailedAcoustics\(audio, mergeVocalWindows\(windows\), windows, trace\)/);
  assert.match(component,/Detailný akustický rozbor/);
  assert.match(component,/sounds\.detail\.details\.map/);
});

test("visual ambiguity keeps the acoustic subtitle without assigning it to a dog", () => {
  const event = { start: .1, end: .45, vocal: "bark", score: .82,
    acoustic: { dominantHz: 500, roughness: .8, tonality: .1 } };
  const options = { events: [event], offset: 12, frames: [] };
  const preview = automaticMoment(event, options);
  const dog = { trackId: 1, score: .8, box: { x: .1, y: .1, w: .4, h: .6 } };
  const other = { ...dog, trackId: 2 };
  const pair = { at: 12.2, dogs: [dog, other] };
  for (const frames of [
    [pair], [pair, { ...pair, at: 12.4 }],
    [{ at: 12.2, dogs: [dog] }, { at: 12.4, dogs: [other] }],
  ]) {
    const final = automaticMoment(event, { ...options, frames });
    assert.equal(final.caption, preview.caption);
    assert.equal(final.confidence, "nízka");
    assert.match(final.body, /neistý|prerušilo/);
    assert.ok(!final.specific);
    const srt = buildAutomaticSubtitleFile([event], [final], frames, 12, 1);
    assert.ok(srt.includes(preview.caption) && srt.includes(final.body));
    const noisy = automaticMoment(event, { ...options, frames, interference: ["hudba"] });
    assert.match(noisy.caption, /zmiešanej/);
  }
  const generic = { ...event, vocal: "dog" };
  assert.match(automaticMoment(generic, { ...options, events: [generic], frames: [pair] }).caption, /neistý/);
});

test("preview and replay prefer a clear sound after a generic or mixed opening", () => {
  const generic = { start: 0, end: .4, vocal: "dog", score: .9 };
  const mixed = { ...generic, vocal: "bark", start: 1, end: 1.4 };
  const clear = { ...mixed, start: 2, end: 2.4 };
  const windows = [{ ...mixed, background: ["hudba"] }];
  assert.equal(initialVoiceEvent([generic, mixed, clear], windows), clear);
  assert.equal(initialVoiceEvent([generic, mixed], windows), generic);
  assert.equal(initialVoiceEvent([], []), undefined);
});

import { gunzipSync as unpackForest } from "node:zlib";
import { motionSegment, motionVector, motionScores } from "../lib/dog-voice-motion.ts";
test("motion scores match Python on a synthetic PRS clip with missing wrist and paw",()=>{
  const [frames,hands,activity,interaction]=JSON.parse(readFileSync("tests/motion-reference.json","utf8"));
  const segment=motionSegment(frames,12);
  assert.equal(segment.length,5);
  for(const [name,reference,wrists] of [
    ["behavior",activity,undefined],
    ["interaction",interaction,hands.map(pair=>pair.map(p=>p??[NaN,NaN]))],
  ]){
    const model=JSON.parse(unpackForest(readFileSync("public/models/dog-lab/motion/"+name+"-v3.bin")));
    const vector=motionVector(segment,wrists);
    assert.equal(vector.length,wrists?367:280);
    const scores=motionScores(model,vector);
    assert.equal(scores.length,Object.keys(reference).length);
    for(const {label,score} of scores) assert.ok(Math.abs(score-reference[label])<1e-10);
  }
  for(const changed of [{cut:true},{dogs:[]},{dogs:[...frames[1].dogs,...frames[1].dogs]},
      {dogs:[{...frames[1].dogs[0],trackId:2}]},{dogs:[{...frames[1].dogs[0],anatomy:null}]}]){
    assert.deepEqual(motionSegment(frames.map((f,i)=>i===2?{...f,...changed}:f),12),[]);
  }
  assert.deepEqual(motionSegment([frames[0],{at:12.25,dogs:[]},...frames.slice(1)],12),[]);
});

import { motionSegments } from "../lib/dog-voice-motion.ts";
test("automatic motion covers late calls but never bridges a cut or a missing dog",()=>{
  const [sample]=JSON.parse(readFileSync("tests/motion-reference.json","utf8"));
  const frames=Array.from({length:18},(_,i)=>({...sample[0],at:8+i/2,cut:i===11}));
  const segments=motionSegments(frames,8);
  assert.deepEqual(segments.map(s=>[s[0].at,s.at(-1).at]),[[8,10],[10,13],[13.5,16.5]]);
  frames[14].dogs=[];
  assert.equal(motionSegments(frames,8).length,2);
});
test("automatic play captions need sound, a matching track, time and a nearby ball or bow",()=>{
  const [sample]=JSON.parse(readFileSync("tests/motion-reference.json","utf8"));
  const frames=sample.map(f=>({...f,scene:[
    {kind:"person",score:.91},
    {kind:"sports ball",score:.9,box:{x:.16,y:.16,w:.55,h:.55}},
  ]}));
  const window={start:12,end:14,track:1,activity:"walking_run",contact:"playing_together"};
  const event={start:.65,end:1.1,vocal:"bark",score:.88};
  const base={frames,offset:12,events:[event],windows:[window]};
  const result=automaticMoment(event,base);
  assert.equal(result.caption,"Hodíš mi loptičku?");
  assert.match(result.body,/Spoločná hra/);
  assert.ok(buildAutomaticSubtitleFile([event],[result],frames,12,2).includes(result.caption));
  for(const changed of [
    {windows:[{...window,track:2}]},{windows:[{...window,start:1,end:3}]},
    {windows:[{...window,start:13}]},{windows:[{...window,activity:"eating_drinking"}]},
    {interference:["hudba"]},{frames:frames.map(f=>({...f,scene:[]}))},
    {frames:frames.map((f,i)=>i===2?{...f,cut:true}:f)},
    {frames:frames.map((f,i)=>i===2?{...f,dogs:[...f.dogs,...f.dogs]}:f)},
    {events:[event,{...event,vocal:"growl",start:1.2,end:1.4}]},
  ]) assert.notEqual(automaticMoment(event,{...base,...changed}).caption,result.caption);
  const growl={...event,vocal:"growl"};
  assert.equal(automaticMoment(growl,{...base,events:[growl]}).caption,
    automaticMoment(growl,{...base,events:[growl],windows:[]}).caption);
});

import { speechMoment, automaticCues } from "../lib/dog-voice-automatic.ts";
test("playful subtitles retain the diagnostic and survive export", () => {
  for (const vocal of ["dog","bark","growl","whimper","yip","howl"]) {
    const event={vocal,start:0,end:.3,score:.25};
    const raw=automaticMoment(event,{events:[event],frames:[],offset:0});
    const line=speechMoment(event,raw,false);
    assert.ok(line.playful && line.meaning.includes(raw.caption));
    assert.ok(!line.caption.includes(":"));
    assert.ok(buildAutomaticSubtitleFile([event],[line],[],0,1).includes(line.caption));
    assert.equal(speechMoment(event,raw,true).caption,"Haló?");
  }
});
test("visual transcript respects clip offset and real gaps",()=>{
  const frames=[10,10.5,11].map(at=>singlePose(at,"sit"));
  for (const f of frames) f.dogs[0].trackId=1;
  assert.equal(automaticCues([],[],frames,10,1)[0].caption,"Tu si posedím.");
  assert.deepEqual(automaticCues([],[],frames,0,1),[]);
});
test("silent footage with tracking alone gets a labelled line, never an inferred intention",()=>{
  const frames=[10,10.5,11].map(at=>({at,dogs:[{trackId:1,score:.8}]}));
  const read=(track)=>automaticCues([],[],frames,10,1,[{start:10,end:11,track,activity:"walking_run"}]);
  assert.equal(read(1)[0].caption,"Už idem!");
  assert.equal(read(2)[0].caption,"Tu som!");
  assert.match(read(2)[0].label,/Hravý/);
  frames[1].cut=true;
  assert.equal(read(1)[0].start,.5);
  frames[1].dogs=[];
  assert.deepEqual(read(1),[]);
});

import { audioPhrase, phrases } from "../lib/dog-voice-phrases.ts";
import { retryShortBark } from "../lib/dog-voice-esc.ts";

test("caption variants stay short and distinct inside 25 evidence groups", () => {
  const all = Object.values(phrases).flat();
  assert.equal(Object.keys(phrases).length, 25);
  assert.equal(new Set(all).size, 500);
  assert.ok(all.every(line => line.length <= 52));
});

test("audio-only bark survives empty video frames, replay and SRT at a nonzero offset", () => {
  const e = {start:1,end:2.5,vocal:"bark",score:.8,energy:.1};
  const pulses = [1,1.3,1.6].map(start => ({start,end:start+.12}));
  const read = frames => {
    const raw = automaticMoment(e,{events:[e],frames,offset:12});
    return speechMoment(e, raw, false, {index:0,pulses});
  };
  const frames = [{at:13,dogs:[]},{at:14,dogs:[]}];
  const preview = read([]);
  const final = read(frames);
  assert.ok(phrases.rapid.includes(final.caption));
  assert.equal(preview.caption, final.caption);
  assert.equal(read(frames).caption, final.caption);
  assert.ok(buildAutomaticSubtitleFile([e],[final],frames,12,4).includes(final.caption));
  assert.equal(automaticCues([e],[final],frames,12,4)[0].start,1);
  assert.equal(buildAutomaticSubtitleFile([],[],frames,12,4),"");
});

test("rhythm and relative level respect weak evidence, long gaps and mixed sources", () => {
  const e = {start:2,end:4,vocal:"bark",score:.8,energy:.1};
  const earlier = {...e,start:0,end:1,energy:.025};
  const pulses = [2,2.7,3.4].map(start => ({start,end:start+.12}));
  assert.equal(audioPhrase(e,earlier),"louder");
  assert.equal(audioPhrase(e,{...earlier,energy:.4}),"softer");
  assert.equal(audioPhrase({...e,start:6,end:6.5},earlier),"bark");
  assert.equal(audioPhrase(e,undefined,pulses),"spaced");
  assert.equal(audioPhrase({...e,score:.25},earlier,pulses),"bark");
  const mixed = automaticMoment(e,{events:[e],frames:[],offset:0,interference:["hudba"]});
  assert.equal(speechMoment(e,mixed,true,{index:0,pulses}).caption,"Haló?");
});

test("short bark retry needs two canine labels and strong local confirmation", () => {
  const weak = [{categoryName:"Bark",score:.17},{categoryName:"Dog",score:.13}];
  const strong = weak.map(s=>({...s,score:.7}));
  const noise = {categoryName:"Speech",score:.8};
  const samples = Float32Array.from({length:7800},(_,i)=>.1*Math.sin(i/8));
  const check = input => {
    assert.equal(input.length,15600);
    return strong;
  };
  assert.equal(retryShortBark(weak,samples,check)?.vocal,"bark");
  assert.equal(retryShortBark(weak,samples,()=>weak),null);
  assert.equal(retryShortBark(weak,samples,()=>[...strong,noise]),null);
  assert.equal(retryShortBark([weak[0]],samples,check),null);
  assert.equal(retryShortBark([...weak,noise],samples,check),null);
  assert.equal(retryShortBark(weak,new Float32Array(7800),check),null);
  assert.equal(retryShortBark(weak,samples,()=>[strong[1]]),null);
});

import {recall, rhythm, sceneAt} from "../lib/dog-voice-memory.ts";
import {example, readExamples, matchExample} from "../lib/dog-voice-personal.ts";

test("AV5 measures individual strikes without changing the original detection",()=>{
  const pcm=acousticFixture(3,[[.2,.5,350,350],[.7,1,440,440],[1.2,1.5,540,540]]);
  const events=[acousticEvent(0,2)];
  const {details}=runDetailed(pcm,events);
  const peaks=details[0].strikes;
  assert.equal(peaks.length,3);
  assert.ok(peaks.every(p=>Number.isFinite(p.db) && p.dominant>0));
  assert.ok(peaks[0].hz<peaks[2].hz);
  assert.match(recall(events,details,[],0,0).line,/vyššie/);
  assert.equal(details.length,1);
});

test("rhythm distinguishes the nine controlled patterns and abstains on boundaries",()=>{
  for(const [i,t] of [[0,[0,.7,1.25,1.7]],[1,[0,.55,1.1,1.65]],[2,[0,.45,1,1.7]]]){
    for(const slope of [-3,0,3]){
      const beats=t.map((start,j)=>({start,end:start+.1,db:-26+slope*j,boundary:false}));
      assert.equal(rhythm(beats)?.id,i*3+1+slope/3);
      assert.equal(rhythm(beats.slice(1)),undefined);
      beats[1].boundary=true;
      assert.equal(rhythm(beats),undefined);
    }
  }
});

test("history respects time, background, track changes and clip offset",()=>{
  const ev=[0,7,12,14].map((t,i)=>acousticEvent(t,t+.3,.9,i===3?"growl":"bark"));
  const d=ev.map(()=>({mix:[],strikes:[]}));
  const read=frames=>recall(ev,d,frames,10,3);
  assert.deepEqual(read([]).counts,[1,2,3]);
  assert.match(read([]).line,/grrr/);
  assert.equal(read([{at:23,dogs:[],cut:true}]).line,undefined);
  assert.equal(read([{at:22,dogs:[{trackId:1}]},{at:24,dogs:[{trackId:2}]}]).line,undefined);
  d[2].mix=["hudba"];
  assert.deepEqual(read([]).counts,[0,0,0]);
});

test("repeated objects, separate tracks and uncertain speaker",()=>{
  const frames=[0,.5,1,1.5].map(at=>({at,dogs:[{trackId:3,score:.8}],
    scene:at>=1?[{kind:"bowl",score:.8}]:[]}));
  assert.deepEqual(sceneAt(frames,1,1.6).appeared,["bowl"]);
  frames[2].dogs.push({trackId:4,score:.7});
  frames[3].dogs.push({trackId:4,score:.8});
  const result=sceneAt(frames,1,1.6);
  assert.equal(result.ambiguous,true);
  assert.deepEqual(result.visible,[3,4]);
  assert.equal(result.track,undefined);
});

test("personal neighbours exclude the current recording, duplicates and other dogs",()=>{
  const e={...acousticEvent(1,2),acoustic:{roughness:.2,tonality:.04,dominantHz:400}};
  const v=example(e,2,false);
  assert.equal(example(e,2,true),undefined);
  const all=["a","b","c","c"].map(clip=>({clip,dog:"Neo",vector:v,kind:"bark",label:0}));
  assert.equal(matchExample(all,"Neo","a","bark",v),undefined);
  assert.equal(matchExample(all,"Darcy","d","bark",v),undefined);
  assert.equal(matchExample(all,"Neo","d","bark",v).n,3);
  assert.equal(matchExample(all,"Neo","d","bark",v.map(x=>x+5)),undefined);
  assert.deepEqual(readExamples("[null,{}]"),[]);
  assert.deepEqual(readExamples(JSON.stringify(all)),all);
});

import {signatureFromSpectrum,voiceMatch} from "../lib/dog-voice-personal.ts";
import {liveContext} from "../lib/dog-voice-live-context.ts";
import {trainingQuery,trainingStats} from "../lib/dog-voice-training.ts";
import {mouthPatch} from "../lib/dog-voice-contour.ts";
import {compareSpectrum} from "../lib/dog-voice-comparison.ts";
import {canineSpectrum as av6Spectrum} from "../lib/dog-voice-spectrum.ts";
import {canineEvidence as av6Original} from "../lib/dog-voice-esc.ts";

test("AV6 compares both networks on identical windows and preserves the baseline",()=>{
  const pcm=Float32Array.from({length:15600},(_,i)=>Math.sin(i*.18)*.12);
  const x=compareSpectrum(av6Spectrum(pcm));
  assert.equal(x.original,av6Original(pcm));
  assert.ok(x.candidate>=0 && x.candidate<=1);
  assert.equal(compareSpectrum(null),undefined);
});

test("voice profiles require two enrolled dogs, exclude the source and reject ties",()=>{
  const a=signatureFromSpectrum(Array.from({length:48},(_,i)=>i%2?.1:i));
  const b=signatureFromSpectrum(Array.from({length:48},(_,i)=>i%2?.1:48-i));
  const examples=(dog,signature)=>[1,2,3].map(i=>({dog,clip:dog+i,kind:"bark",signature,label:1,vector:[1,2,3,4,5]}));
  const neo=examples("Neo",a),darcy=examples("Darcy",b);
  assert.equal(voiceMatch(neo,"new","bark",a),undefined);
  assert.equal(voiceMatch([...neo,...darcy],"new","bark",a),"Neo");
  assert.equal(voiceMatch([...neo,...darcy],"new","bark",b),"Darcy");
  assert.equal(voiceMatch([...neo,...darcy],"Neo1","bark",a),undefined);
  assert.equal(voiceMatch([...neo,...examples("Darcy",a)],"new","bark",a),undefined);
  assert.equal(voiceMatch([...neo,...darcy],"new","growl",a),undefined);
  assert.equal(readExamples(JSON.stringify([{...neo[0],signature:[1]}])).length,0);
});

test("live caption uses a nearby ball only with two recent clean views",()=>{
  const dog={score:.8,box:{x:.1,y:.2,w:.4,h:.5}};
  const ball={kind:"sports ball",score:.8,box:{x:.5,y:.6,w:.1,h:.1}};
  const views=[1,1.8].map(at=>({at,dogs:[dog],scene:[ball]}));
  const e=acousticEvent(2,2.4);
  assert.match(liveContext(views,e,false).line,/loptička/);
  assert.equal(liveContext(views,e,true),undefined);
  assert.equal(liveContext(views,acousticEvent(3,4),false),undefined);
  assert.equal(liveContext(views,acousticEvent(2,2.4,.8,"growl"),false),undefined);
  assert.equal(liveContext([views[0],{...views[1],dogs:[dog,dog]}],e,false),undefined);
  assert.equal(liveContext([views[0],{...views[1],scene:[]}],e,false),undefined);
  assert.equal(liveContext(views.map(v=>({...v,scene:[{...ball,box:{...ball.box,x:.92}}]})),e,false),undefined);
});

test("three vocal events form a phrase only without intervening noise",()=>{
  const ev=["bark","growl","bark"].map((kind,i)=>acousticEvent(i,i+.6,.9,kind));
  const ds=ev.map(()=>({mix:[],strikes:[]}));
  assert.equal(recall(ev,ds,[],0,2).line,"Hav! Grrr… hav!");
  ds[1].mix=["hudba"];
  assert.equal(recall(ev,ds,[],0,2).line,undefined);
});

test("warm lower contour candidate rejects a solid coloured frame",()=>{
  const data=new Uint8ClampedArray(32*32*4);
  for(let y=16;y<28;y++)for(let x=10;x<22;x++)data.set([182,82,100,255],4*(y*32+x));
  assert.equal(mouthPatch(data,32),true);
  for(let i=0;i<32*32;i++)data.set([182,82,100,255],4*i);
  assert.equal(mouthPatch(data,32),false);
});

test("admin training compares explicitly versioned submissions, never counts missing ratings",()=>{
  const db=new DatabaseSync(":memory:");
  db.exec("CREATE TABLE dog_voice_feedback(payload_json TEXT)");
  const write=db.prepare("INSERT INTO dog_voice_feedback VALUES (?)");
  for(const rating of ["wrong","partial","fits","unknown",""]){
    write.run(JSON.stringify({release:"AV6",events:[{vocal:"bark"}],profile:{rating,correctedContext:"play"}}));
  }
  write.run(JSON.stringify({profile:{rating:"fits"}}));
  write.run("invalid");
  write.run(JSON.stringify({release:"AV7",profile:{rating:"wrong"}}));
  write.run(JSON.stringify({release:"AV8",profile:{rating:"partial"}}));
  const [av8,av7,av6,old]=trainingStats(db.prepare(trainingQuery).all());
  assert.equal(av8.partial,1);
  assert.equal(av7.wrong,1);
  assert.equal(av6.rated,3);
  assert.equal(av6.share,33);
  assert.deepEqual(av6.issues,[["Štekot · hra",2]]);
  assert.equal(old.rated,1);
  db.close();
});

import {situation} from "../lib/dog-voice-context.ts";
import {checkExamples} from "../lib/dog-voice-personal.ts";
test("AV8 ties nearby observations to a continuous track with source offset and preserves audio-only fallback",()=>{
  const bark={start:1,end:1.5,vocal:"bark",score:.8};
  const growl={...bark,vocal:"growl"};
  const frames=Array.from({length:6},(_,i)=>({at:10+i*.5,dogs:[{trackId:1,score:.8,box:{x:.2,y:.2,w:.6,h:.6},
    anatomy:{points:[{id:2,x:.4,y:.4,score:.9}]}}],scene:[{kind:"sports ball",score:.7,box:{x:.4,y:.4,w:.1,h:.1}}]}));
  const bow={track:1,kind:"bow",title:"Úklon",start:.5,end:1};
  const pause={track:1,kind:"pause",title:"Zastavenie",start:1,end:2};
  const ears={track:1,kind:"ears",title:"Uši",start:1.1,end:1.4};
  const turn={track:1,kind:"turn",title:"Hlava",start:1.6,end:2};
  const run=(signals,fs=frames,events=[bark],blocked=false)=>situation(events[0],events,fs,signals,10,blocked);
  assert.match(run([bow]).caption,/loptičkou/);
  assert.match(run([pause],frames,[growl]).caption,/priestor/);
  assert.equal(run([turn,ears]).priority,1);
  assert.deepEqual(run([turn,ears,bow]).evidence,["Pred zvukom · Úklon","Pri zvuku · Uši","Po zvuku · Hlava"]);
  assert.equal(run([bow],frames,[bark,growl]).caption,undefined);
  assert.equal(run([bow],[],[bark]).caption,undefined);
  assert.equal(run([bow],frames,[bark],true).caption,undefined);
  assert.equal(run([{...bow,track:2}]).caption,undefined);
  for(const patch of [{cut:true},{dogs:[]},{dogs:[...frames[0].dogs,...frames[0].dogs]},{dogs:[{trackId:3,score:1}]}]){
    assert.equal(run([bow],frames.map((f,i)=>i===2?{...f,...patch}:f)).caption,undefined);
  }
  assert.equal(run([bow],frames.map(f=>({...f,scene:[]}))).caption,undefined);
});
test("AV8 profile validation leaves the tested clip out across all dogs and counts abstention",()=>{
  const row=(dog,clip,label=0)=>({dog,clip,label,kind:"bark",vector:[1,2,3,4,5]});
  const base=[row("Neo","a"),row("Neo","b"),row("Neo","c"),row("Neo","c")];
  assert.deepEqual(checkExamples(base,"Neo","bark"),{correct:0,wrong:0,unknown:3});
  const all=[...base,row("Neo","d"),row("Darcy","a",1),row("Darcy","x",1),row("Darcy","y",1)];
  assert.deepEqual(checkExamples(all,"Neo","bark"),{correct:4,wrong:0,unknown:0});
  assert.deepEqual(checkExamples(all,"Neo","bark",true),{correct:0,wrong:3,unknown:1});
});
import {compareContext} from "../lib/dog-voice-comparison.ts";
test("AV8 ranks activity and environment independently only on complete finite spectra",()=>{
  assert.equal(compareContext(null),undefined);
  assert.equal(compareContext([1]),undefined);
  assert.equal(compareContext(Array(48).fill(NaN)),undefined);
  const x=compareContext(Array(48).fill(0));
  assert.ok(x.activity && x.environment);
  assert.equal("caption" in x,false);
});

import {checkSoftCall} from "../lib/dog-voice-soft.ts";
test("Soft call retry needs matching dominant labels and a strong shifted classification",()=>{
 const unknown={vocal:null,score:0};
 const generic={vocal:"dog",score:.66};
 const scores=(name,s,d=.66)=>[{categoryName:"Dog",score:d},{categoryName:name,score:s}];
 for(const [name,vocal] of [["Growling","growl"],["Whimper (dog)","whimper"]]){
   const first=scores(name,.13),strong=scores(name,.43);
   const other=name==="Growling"?"Whimper (dog)":"Growling";
   assert.deepEqual(checkSoftCall(generic,first,()=>strong),{vocal,score:.43});
   assert.deepEqual(checkSoftCall(unknown,scores(name,.13,.22),()=>strong),{vocal,score:.43});
   for(const retry of [[],scores(other,.65),scores(name,.24),scores(name,.65,.1),
     [...strong,{categoryName:"Music",score:.45}]])
     assert.equal(checkSoftCall(generic,first,()=>retry),generic);
   for(const raw of [[],scores(name,NaN),scores(name,.11,.08),[...first,{categoryName:"Bark",score:.1}],
      [...first,{categoryName:"Speech",score:.4}],[...first,{categoryName:other,score:.12}]])
     assert.equal(checkSoftCall(generic,raw,()=>assert.fail("unnecessary inference")),generic);
   const bark={vocal:"bark",score:.51};
   assert.equal(checkSoftCall(bark,first,()=>assert.fail()),bark);
 }
});
test("Whimper contact requires a prior call, repeated human presence and a turn without warning",()=>{
 const call={vocal:"whimper",score:.7,start:1,end:1.6};
 const earlier={...call,start:.25,end:.7};
 const turn={kind:"turn",track:1,start:1.1,end:1.5,title:"Hlava"};
 const frames=[0,.5,1,1.5,2].map(at=>({at,dogs:[{trackId:1,score:.8}],scene:[{kind:"person",score:.8}]}));
 const run=(events,signals=[turn],fs=frames)=>situation(call,events,fs,signals,0,false).caption;
 assert.equal(run([earlier,call]),"Počuješ ma?");
 assert.equal(run([call]),undefined);
 assert.equal(run([earlier,call],[]),undefined);
 assert.equal(run([earlier,call],[turn],frames.map(f=>({...f,scene:[]}))),undefined);
 assert.equal(run([earlier,call,{...call,vocal:"growl"}]),undefined);
});
import {supportedWhimper} from "../lib/dog-voice-soft.ts";
test("Unconfirmed whimpers stay audible but cannot supply a contact interpretation",()=>{
 const window={start:0,end:.5,vocal:"whimper",score:.7,energy:.1,uncertainWhimper:true};
 const [event]=mergeVocalWindows([window]);
 assert.equal(event.uncertainWhimper,true);
 assert.equal(mergeVocalWindows([window,{...window,start:.5,end:1,uncertainWhimper:false}])[0].uncertainWhimper,undefined);
 const scores=[{categoryName:"Whimper (dog)",score:.56}];
 assert.equal(supportedWhimper(scores),true);
 assert.equal(supportedWhimper([...scores,{categoryName:"Speech",score:.5}]),false);
 assert.equal(supportedWhimper([]),false);
 const first=[{categoryName:"Dog",score:.62},{categoryName:"Growling",score:.06}];
 const second=()=>[{categoryName:"Growling",score:.62},{categoryName:"Dog",score:.45}];
 assert.equal(checkSoftCall({vocal:"dog",score:.62},first,second).vocal,"growl");
 assert.equal(checkSoftCall({vocal:null,score:0},first,second).vocal,null);
});

import {groupVotes,inspectSounds,rankSound} from "../lib/dog-voice-av9.ts";
import {av9 as soundWeights} from "../lib/dog-voice-av9-weights.ts";
test("AV9 model has the deployed frontend dimensions and rejects unusable input",async()=>{
 assert.deepEqual(soundWeights.names,["growl","whine","pant","other"]);
 assert.equal(soundWeights.weights.length,4);
 assert.equal(soundWeights.bias.length,4);
 assert.ok(soundWeights.weights.every(row=>row.length===48 && row.every(Number.isFinite)));
 assert.equal(rankSound(null),undefined);
 assert.equal(rankSound([0]),undefined);
 assert.equal(rankSound(Array(48).fill(NaN)),undefined);
 const a=new AbortController();
 assert.deepEqual(await inspectSounds(new Float32Array(23400),[],a.signal),{segments:[],measured:0,total:2});
 a.abort();
 await assert.rejects(inspectSounds(new Float32Array(15600),[],a.signal),{name:"AbortError"});
});
test("AV9 shadow comparison preserves missed intervals and rejects noise and isolated peaks",()=>{
 const g={id:0,margin:1.5},p={id:2,margin:.8};
 const votes=[g,g,undefined,p,p,{id:2,margin:.2},g];
 const windows=[{start:0,end:.48,vocal:"dog"},{start:2,end:2.5,vocal:null}];
 const segments=groupVotes(votes,windows);
 assert.equal(segments.length,2);
 assert.deepEqual(segments[0],{start:0,end:1.4625,label:"Vrčanie",count:2,primary:["Psí zvuk"]});
 assert.deepEqual(segments[1].primary,[]);
 assert.equal(windows[1].vocal,null);
 assert.equal(groupVotes(votes,[{start:0,end:3,background:["hudba"]}]).length,0);
 assert.equal(groupVotes([{id:3,margin:2},{id:3,margin:2}],[]).length,0);
});

test("AV9 growl margin rejects ambiguous pairs and cannot bridge a weak observation",()=>{
 const strong={id:0,margin:1.25},weak={id:0,margin:1.24};
 assert.equal(groupVotes([strong,strong],[]).length,1);
 assert.equal(groupVotes([weak,weak],[]).length,0);
 assert.equal(groupVotes([strong,weak,strong],[]).length,0);
 const pant={id:2,margin:.5};
 assert.equal(groupVotes([pant,pant],[])[0].label,"Dychčanie");
});
