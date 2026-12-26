import { rejectUntrustedAdminMutationOrigin } from "./admin-mutation-origin.ts";
import { createD1RateLimitStore, deriveRateLimitKey, enforceRateLimit } from "./rate-limit.ts";
import { readCanonicalBreedOptions } from "./breed-options.ts";
import { parsePublicFeedback } from "./dog-voice-feedback.ts";

export type FeedbackBindings = { DB?: D1Database; PII_HASH_KEY?: string };
const limitBytes = 16_384;
const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
function reply(result: object, status = 200) {
  return Response.json(result, { status, headers });
}
async function boundedJson(request: Request) {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0,
    text = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limitBytes) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return JSON.parse(text);
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}
async function hashCode(code: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code));
  return Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, "0")).join("");
}
export async function handleDogVoiceFeedback(request: Request, bindings: FeedbackBindings) {
  const rejected = rejectUntrustedAdminMutationOrigin(request, { requireExplicitOrigin: true });
  if (rejected) return rejected;
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))
    return reply({ error: "Neplatný formát." }, 415);
  const body = await boundedJson(request);
  if (!body || typeof body !== "object") return reply({ error: "Neplatné údaje." }, 400);
  const { DB: db, PII_HASH_KEY: key } = bindings;
  const ip = request.headers.get("cf-connecting-ip")?.trim();
  if (!db || !key || !ip) return reply({ error: "Príspevky sú momentálne nedostupné." }, 503);
  try {
    const store = createD1RateLimitStore(db);
    const bucket = await deriveRateLimitKey("dog-voice-feedback", ip, key);
    const rate = await enforceRateLimit(store, bucket, 12, 3600);
    if (!rate.allowed) return reply({ error: "Priveľa požiadaviek, skúste neskôr." }, 429);
    if (body.action === "delete") {
      if (typeof body.code !== "string" || !/^[a-f0-9]{64}$/.test(body.code))
        return reply({ error: "Neplatný kód na vymazanie." }, 400);
      await db
        .prepare("DELETE FROM dog_voice_feedback WHERE deletion_hash = ?")
        .bind(await hashCode(body.code))
        .run();
      return reply({ ok: true });
    }
    if (body.action !== "submit" || body.consent !== true)
      return reply({ error: "Odoslanie je dobrovoľné a vyžaduje súhlas." }, 400);
    const payload = parsePublicFeedback(body.record);
    if (!payload) return reply({ error: "Neplatný záznam." }, 400);
    if (payload.profile.breedId && payload.profile.breedId !== "mixed") {
      const options = await readCanonicalBreedOptions(db);
      if (
        !options.available ||
        !options.options.some((b) => String(b.id) === payload.profile.breedId)
      ) {
        return reply({ error: "Vybrané plemeno sa nepodarilo overiť. Môžete ho preskočiť." }, 400);
      }
    }
    const global = await enforceRateLimit(store, "dog-voice-feedback-global", 1000, 86400);
    if (!global.allowed) return reply({ error: "Príspevky sú momentálne pozastavené." }, 429);
    const deletionCode = Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) =>
      x.toString(16).padStart(2, "0"),
    ).join("");
    await db
      .prepare(
        "INSERT INTO dog_voice_feedback (id, deletion_hash, payload_json, created_at) VALUES (?, ?, ?, ?)",
      )
      .bind(
        crypto.randomUUID(),
        await hashCode(deletionCode),
        JSON.stringify(payload),
        new Date().toISOString(),
      )
      .run();
    return reply({ ok: true, deletionCode }, 201);
  } catch {
    return reply(
      { error: "Príspevok sa nepodarilo spracovať. Analýzu môžete používať ďalej." },
      503,
    );
  }
}
