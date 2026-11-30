import { env } from "cloudflare:workers";
import { requireAdminMutation } from "@/lib/admin-auth";
import { requireGeminiAdminD1 } from "@/lib/gemini-automation-admin-db";
import { requireGeminiRunning, GeminiGlobalControlError } from "@/lib/gemini-global-control";
import { getGeminiCatalogItem } from "@/lib/gemini-automation-catalog";
import { dispatchPendingExternalGemini, enqueueExternalGemini, externalAgentEnabled, ExternalAgentError } from "@/lib/gemini-external-agent";

export const dynamic = "force-dynamic";
const NO_STORE = { "cache-control": "no-store" };

/** Admin-only, one category per explicit manual request. No scheduler hookup. */
export async function POST(request: Request) {
  const auth = await requireAdminMutation(request);
  if (auth.response) return auth.response;
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return Response.json({ error: "Vyžaduje sa application/json." }, { status: 415, headers: NO_STORE });
  }
  try {
    const body: unknown = await request.json().catch(() => null);
    const key = body && typeof body === "object" && !Array.isArray(body)
      ? (body as {stable_key?:unknown}).stable_key : null;
    const catalog = typeof key === "string" ? getGeminiCatalogItem(key) : null;
    if (!catalog) throw new ExternalAgentError("CATEGORY");
    const database = requireGeminiAdminD1() as D1Database;
    await requireGeminiRunning(database);
    if (!externalAgentEnabled(env)) throw new ExternalAgentError("DISABLED");
    const queued = await enqueueExternalGemini({ db: database, env, stableKey: key as string });
    const started = await dispatchPendingExternalGemini({ db: database, env });
    return Response.json({ ...queued, started: started.dispatched === 1 && started.jobId === queued.jobId },
      { status: 202, headers: NO_STORE });
  } catch (error) {
    if (error instanceof GeminiGlobalControlError ||
        (error instanceof Error && error.message.includes("GEMINI_GLOBAL_STOP"))) {
      return Response.json({ error: "Hlavný STOP je aktívny alebo kontrola nie je dostupná.", code: "GEMINI_GLOBAL_STOP" },
        { status: error instanceof GeminiGlobalControlError && error.code === "UNAVAILABLE" ? 503 : 409, headers: NO_STORE });
    }
    if (error instanceof ExternalAgentError) {
      const messages = {
        DISABLED: "Externý Gemini pracovník nie je zapnutý.",
        CONFIG: "Chýba bezpečná konfigurácia GitHub Actions alebo callbacku.",
        CATEGORY: "Neznáma podkategória.",
        SETTING: "Najprv ulož nastavenia podkategórie.",
        LIMIT: "Maximálny počet konceptov musí byť väčší než nula.",
        BUSY: "Poradovník Gemini je naplnený alebo sa práve mení. Skús požiadavku zopakovať po aktualizácii stránky.",
        DISPATCH: "Spustenie na GitHube nie je potvrdené. Pred opakovaním over úlohu v histórii.",
      };
      return Response.json({ error: messages[error.code], code: "EXTERNAL_" + error.code }, {
        status: error.code === "CATEGORY" ? 400 : 409, headers: NO_STORE,
      });
    }
    return Response.json({ error: "Gemini nie je dostupné. Over databázové nastavenia." }, {
      status: 503, headers: NO_STORE,
    });
  }
}
