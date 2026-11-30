/** Existing D1 queue and history read model. Dispatch lives in gemini-external-agent. */
export type GeminiQueueStatus="QUEUED"|"RUNNING"|"SUCCESS"|"FAILED";
export type GeminiQueuedJob={
  id:number;stable_key:string;status:GeminiQueueStatus;run_id:number|null;
  error_code:string|null;created_at:string;claimed_at:string|null;completed_at:string|null;
};
export async function listGeminiManualBackgroundJobs(db:D1Database,limit=30):Promise<GeminiQueuedJob[]> {
  const bounded=Number.isSafeInteger(limit)?Math.max(1,Math.min(50,limit)):30;
  const query=await db.prepare(
    "SELECT id,stable_key,status,run_id,error_code,created_at,claimed_at,completed_at "+
    "FROM gemini_manual_background_jobs ORDER BY id DESC LIMIT ?"
  ).bind(bounded).all<GeminiQueuedJob>();
  return query.results??[];
}

