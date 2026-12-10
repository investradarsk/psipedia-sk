import { runArticleFullSnapshot, type FullArticleBindings } from "./notion-article-full-snapshot-runtime.ts";
import type { ArticleSnapshotJob } from "./article-full-snapshot.ts";

export type ArticleSnapshotQueueBindings=FullArticleBindings&{
  NOTION_ARTICLE_EDITORIAL_MODE?:string;
  NOTION_ARTICLE_SYNC_ENABLED?:string;
};
type JobRow={id:number;direction:"admin"|"notion";article_id:number|null;notion_page_id:string|null;attempts:number;lease_token:string};
export function fullArticleSnapshotMode(bindings:ArticleSnapshotQueueBindings){
  return bindings.NOTION_ARTICLE_EDITORIAL_MODE==="full-snapshot";
}
async function ready(db:D1Database,bindings:ArticleSnapshotQueueBindings){
  if(!fullArticleSnapshotMode(bindings)||bindings.NOTION_MIGRATION_PAUSED==="true"||
    !["true","1"].includes(bindings.NOTION_ARTICLE_SYNC_ENABLED??""))return false;
  const row=await db.prepare("SELECT enabled FROM article_full_snapshot_control WHERE id=1").first<{enabled:number}>();
  return row?.enabled===1;
}
export async function enqueueArticleNotionSnapshot(db:D1Database,bindings:ArticleSnapshotQueueBindings,pageId:string,eventId?:string){
  if(!await ready(db,bindings))return false;
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(pageId))throw Error("ARTICLE_SNAPSHOT_PAGE_ID_INVALID");
  const mapping=await db.prepare("SELECT article_id FROM article_notion_sync WHERE notion_page_id=?").bind(pageId).first<{article_id:number}>();
  const identity=mapping?"a:"+mapping.article_id:"n:"+pageId;
  await db.prepare("INSERT OR IGNORE INTO article_full_snapshot_jobs(direction,identity_key,article_id,notion_page_id,event_key,available_at) VALUES('notion',?,?,?,?,unixepoch())")
    .bind(identity,mapping?.article_id??null,pageId,eventId?"notion:"+eventId:null).run();
  return true;
}
export async function drainArticleSnapshotQueue(db:D1Database,bindings:ArticleSnapshotQueueBindings){
  const summary={enabled:await ready(db,bindings),scanned:0,created:0,updated:0,unchanged:0,failed:0};
  if(!summary.enabled)return summary;
  // A single lease serializes both directions, including initial identity
  // creation. Lease duration exceeds the scheduled Worker execution limit.
  await db.prepare("UPDATE article_full_snapshot_jobs SET state='pending',lease_token=NULL,lease_until=NULL,available_at=unixepoch() WHERE state='running' AND lease_until<=unixepoch()").run();
  const started=Date.now();
  for(let i=0;i<5&&Date.now()-started<40_000;i++){
    const token=crypto.randomUUID();
    const row=await db.prepare(
      "UPDATE article_full_snapshot_jobs SET state='running',attempts=attempts+1,lease_token=?,lease_until=unixepoch()+1800 "+
      "WHERE id=(SELECT j.id FROM article_full_snapshot_jobs j WHERE j.state='pending' AND j.available_at<=unixepoch() "+
      "AND NOT EXISTS(SELECT 1 FROM article_full_snapshot_jobs earlier WHERE earlier.identity_key=j.identity_key AND earlier.id<j.id AND earlier.state!='done') "+
      "ORDER BY j.id LIMIT 1) AND NOT EXISTS(SELECT 1 FROM article_full_snapshot_jobs WHERE state='running') "+
      "RETURNING id,direction,article_id,notion_page_id,attempts,lease_token"
    ).bind(token).first<JobRow>();
    if(!row)break;
    summary.scanned++;
    try{
      const job:ArticleSnapshotJob=row.direction==="admin"
        ? {source:"admin",articleId:row.article_id!}
        : {source:"notion",notionPageId:row.notion_page_id!};
      // Fresh source read on every retry, never a stored stale field payload.
      await runArticleFullSnapshot(db,bindings,job);
      const result=await db.prepare("UPDATE article_full_snapshot_jobs SET state='done',completed_at=unixepoch(),lease_token=NULL,lease_until=NULL,last_error=NULL WHERE id=? AND lease_token=? AND state='running'").bind(row.id,token).run();
      if(result.meta?.changes!==1)throw Error("ARTICLE_SNAPSHOT_QUEUE_LEASE_LOST");
      summary.updated++;
    }catch(error){
      summary.failed++;
      const message=error instanceof Error?error.message:"";
      const code=/^ARTICLE_[A-Z0-9_]+$/.test(message)?message:"ARTICLE_SNAPSHOT_TRANSFER_FAILED";
      const delay=Math.min(3600,30*2**Math.min(row.attempts,7));
      await db.prepare("UPDATE article_full_snapshot_jobs SET state='pending',lease_token=NULL,lease_until=NULL,available_at=unixepoch()+?,last_error=? WHERE id=? AND lease_token=? AND state='running'").bind(delay,code,row.id,token).run();
      console.error("article_full_snapshot_retry",{jobId:row.id,direction:row.direction,attempts:row.attempts,code});
    }
  }
  return summary;
}

/** A save receipt describes the actual durable job, not a legacy field writer.
 * This is operational metadata only: no comparison of article contents. */
export async function articleSnapshotQueueReceipt(db:D1Database,bindings:ArticleSnapshotQueueBindings,articleId:number):Promise<{status:"synced"|"deferred"|"failed"|"skipped";code?:string}>{
  try {
    if(!await ready(db,bindings))return {status:"skipped",code:"ARTICLE_SNAPSHOT_PAUSED"};
    const row=await db.prepare("SELECT state,last_error FROM article_full_snapshot_jobs WHERE direction='admin' AND article_id=? ORDER BY id DESC LIMIT 1").bind(articleId).first<{state:string;last_error:string|null}>();
    if(!row)return {status:"failed",code:"ARTICLE_SNAPSHOT_JOB_MISSING"};
    if(row.state==="done")return {status:"synced"};
    return {status:"deferred",code:row.last_error?"ARTICLE_SNAPSHOT_RETRY_PENDING":"ARTICLE_SNAPSHOT_QUEUED"};
  }catch{return {status:"failed",code:"ARTICLE_SNAPSHOT_QUEUE_UNAVAILABLE"};}
}
export async function enqueueArticleAdminSnapshot(db:D1Database,bindings:ArticleSnapshotQueueBindings,articleId:number){
  if(!await ready(db,bindings))return false;
  if(!Number.isSafeInteger(articleId)||articleId<1)throw Error("ARTICLE_SNAPSHOT_ARTICLE_ID_INVALID");
  await db.prepare("INSERT INTO article_full_snapshot_jobs(direction,identity_key,article_id,available_at) SELECT 'admin',?,id,unixepoch() FROM managed_articles WHERE id=? AND NOT EXISTS(SELECT 1 FROM article_full_snapshot_jobs WHERE direction='admin' AND article_id=? AND state='pending')").bind("a:"+articleId,articleId,articleId).run();
  return true;
}
