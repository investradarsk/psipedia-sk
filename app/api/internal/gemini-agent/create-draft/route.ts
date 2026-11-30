import { env } from "cloudflare:workers";
import { requireGeminiAdminD1 } from "@/lib/gemini-automation-admin-db";
import { externalAgentEnabled } from "@/lib/gemini-external-agent";
import { countGeminiDirectDrafts, createGeminiDirectDraft, geminiDirectAgenda } from "@/lib/gemini-direct-write";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

/** Same signed-body authentication and global switch as the existing worker. */
export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json"))
    return Response.json({ok:false},{status:415,headers});
  const bindings = env as unknown as Parameters<typeof externalAgentEnabled>[0];
  const secret = bindings.GEMINI_AGENT_CALLBACK_SECRET;
  if (!secret || !externalAgentEnabled(bindings)) return Response.json({ok:false},{status:503,headers});
  const body = await request.text();
  const signature = request.headers.get("x-psipedia-signature") ?? "";
  if (body.length > 200000 || !/^sha256=[a-f0-9]{64}$/.test(signature))
    return Response.json({ok:false},{status:401,headers});
  const key = await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),
    {name:"HMAC",hash:"SHA-256"},false,["verify"]);
  const digest = Uint8Array.from(signature.slice(7).match(/.{2}/g) ?? [],v=>parseInt(v,16));
  if (!await crypto.subtle.verify("HMAC",key,digest,new TextEncoder().encode(body)))
    return Response.json({ok:false},{status:401,headers});
  let input;
  try { input=JSON.parse(body); } catch { return Response.json({ok:false},{status:400,headers}); }
  if (!input || !Number.isSafeInteger(input.job_id) || input.job_id<1 ||
      typeof input.stable_key!=="string" || !input.fields || typeof input.fields!=="object" || Array.isArray(input.fields))
    return Response.json({ok:false},{status:400,headers});
  try {
    const db = requireGeminiAdminD1();
    // Existing admitted job and configured run cap, not an editorial or duplicate gate.
    const job=await db.prepare("SELECT s.max_new_concepts FROM gemini_manual_background_jobs j "+
      "JOIN gemini_automation_settings s ON s.id=j.setting_id WHERE j.id=? AND j.stable_key=? "+
      "AND j.status='RUNNING' AND j.error_code LIKE 'EXT_%' AND j.worker_started_at IS NOT NULL "+
      "AND EXISTS(SELECT 1 FROM gemini_global_control WHERE id=1 AND state='RUNNING')")
      .bind(input.job_id,input.stable_key).first<{max_new_concepts:number}>();
    if (!job) return Response.json({ok:false},{status:409,headers});
    const agenda=geminiDirectAgenda(input.stable_key);
    if (await countGeminiDirectDrafts(db,agenda,input.job_id)>=Math.min(5,job.max_new_concepts))
      return Response.json({ok:false},{status:409,headers});
    const result=await createGeminiDirectDraft(db,input.stable_key,input.job_id,input.fields);
    return Response.json(result,{status:201,headers});
  } catch {
    // Do not retry an uncertain create or log raw candidate content.
    return Response.json({ok:false},{status:503,headers});
  }
}
