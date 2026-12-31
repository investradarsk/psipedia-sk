import type { Context, VocalEvent } from "./dog-voice-lab";

export { summarizeFeedback } from "./dog-voice-evidence.ts";

export const feedbackRatings = ["fits", "partial", "wrong", "unknown"] as const;
export const feedbackContexts = [
  "unknown",
  "play",
  "alert",
  "attention",
  "distance",
  "alone",
] as const;
export const feedbackAges = ["puppy", "young", "adult", "senior"] as const;
export const feedbackTemperaments = ["calm", "active", "sensitive", "reactive", "unknown"] as const;
export const feedbackRoles = [
  "owner",
  "observer",
  "trainer",
  "behaviorist",
  "vet",
  "other",
] as const;
const vocals = ["bark", "growl", "howl", "whimper", "yip", "dog"] as const;
type Option<T extends readonly string[]> = T[number] | "";
export type FeedbackProfile = {
  breed: string;
  breedId: string;
  age: Option<typeof feedbackAges>;
  temperament: Option<typeof feedbackTemperaments>;
  before: string;
  after: string;
  role: Option<typeof feedbackRoles>;
  rating: Option<typeof feedbackRatings>;
  correctedContext: Option<typeof feedbackContexts>;
  correction: string;
};
export const emptyFeedback: FeedbackProfile = {
  breed: "",
  breedId: "",
  age: "",
  temperament: "",
  before: "",
  after: "",
  role: "",
  rating: "",
  correctedContext: "",
  correction: "",
};

const select = <T extends readonly string[]>(values: T, value: unknown): Option<T> =>
  typeof value === "string" && values.includes(value) ? (value as T[number]) : "";
const note = (value: unknown, limit: number) =>
  typeof value === "string" ? value.trim().slice(0, limit) : "";

export function buildFeedbackRecord(input: {
  profile: FeedbackProfile;
  situation: string;
  context: Context;
  events: VocalEvent[];
  duration: number;
  frames: number;
  dogFrames: number;
  dogDetectionAvailable?: boolean | null;
  muzzleFrames: number;
}) {
  const { profile, situation, context, events, duration, frames, dogFrames, muzzleFrames } = input;
  return {
    version: 1 as const,
    profile: { ...profile },
    situation: note(situation, 500),
    context,
    duration,
    events: events.map(({ start, end, vocal, score }) => ({ start, end, vocal, score })),
    frames,
    dogFrames,
    dogDetectionAvailable: input.dogDetectionAvailable ?? null,
    muzzleFrames,
  };
}

/** Only fixed labels and bounded numeric observations go to the server.
 * Free text, filenames, original video, audio and image frames stay local. */
export function publicFeedbackPayload(record: ReturnType<typeof buildFeedbackRecord>) {
  const { profile } = record;
  return {
    version: record.version,
    release: "AV8",
    context: record.context,
    duration: record.duration,
    frames: record.frames,
    dogFrames: record.dogFrames,
    dogDetectionAvailable: record.dogDetectionAvailable,
    muzzleFrames: record.muzzleFrames,
    events: record.events,
    profile: {
      breedId: profile.breedId,
      age: profile.age,
      temperament: profile.temperament,
      role: profile.role,
      rating: profile.rating,
      correctedContext: profile.correctedContext,
    },
  };
}

export function parsePublicFeedback(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  if (r.version !== 1 || !r.profile || typeof r.profile !== "object" || Array.isArray(r.profile))
    return null;
  const p = r.profile as Record<string, unknown>;
  const context = select(feedbackContexts, r.context);
  const number = (v: unknown, max: number) =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? v : null;
  const duration = number(r.duration, 30);
  const frames = number(r.frames, 121);
  const dogFrames = number(r.dogFrames, 121);
  const muzzleFrames = number(r.muzzleFrames, 121);
  if (
    !context ||
    duration === null ||
    duration <= 0 ||
    frames === null ||
    dogFrames === null ||
    muzzleFrames === null ||
    ![frames, dogFrames, muzzleFrames].every(Number.isInteger) ||
    dogFrames > frames ||
    muzzleFrames > frames ||
    !Array.isArray(r.events) ||
    r.events.length > 64
  )
    return null;
  const events: VocalEvent[] = [];
  for (const raw of r.events) {
    if (!raw || typeof raw !== "object") return null;
    const start = number(raw.start, duration);
    const end = number(raw.end, duration + 0.001);
    const score = number(raw.score, 1);
    const vocal = select(vocals, raw.vocal);
    if (start === null || end === null || end <= start || score === null || !vocal) return null;
    events.push({ start, end, score, vocal });
  }
  return {
    version: 1,
    ...(r.release==="AV6" || r.release==="AV7" || r.release==="AV8"?{release:r.release}:{}),
    duration,
    frames,
    dogFrames,
    dogDetectionAvailable:
      typeof r.dogDetectionAvailable === "boolean" ? r.dogDetectionAvailable : null,
    muzzleFrames,
    context,
    events,
    profile: {
      breedId:
        typeof p.breedId === "string" && /^(?:mixed|[1-9][0-9]{0,8})$/.test(p.breedId)
          ? p.breedId
          : "",
      age: select(feedbackAges, p.age),
      temperament: select(feedbackTemperaments, p.temperament),
      role: select(feedbackRoles, p.role),
      rating: select(feedbackRatings, p.rating),
      correctedContext: select(feedbackContexts, p.correctedContext),
    },
  };
}
