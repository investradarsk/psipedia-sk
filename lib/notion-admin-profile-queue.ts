export type AdminProfilePush = {agenda:string;id:number;create:boolean};
export type AdminCreateReceipt={started:boolean;mark:(started:boolean)=>Promise<void>};
export const ADMIN_PUSH_PREFIX="v4-admin:";
export async function enqueueAdminProfilePush(database:D1Database,job:AdminProfilePush,manualRetry=false,coalesceReadyUpdate=false){
 if(!/^(directory|breeds|events|adoptions|lost-found|organizations|other-help|eshops)$/.test(job.agenda)||!Number.isSafeInteger(job.id)||job.id<1)throw Error("V4_INVALID_OUTBOUND_JOB");
 // Internal jobs share the existing lease/backoff engine, never impersonate
 // an external signed webhook. The reserved key prefix cannot originate there.
 if(coalesceReadyUpdate&&!job.create){
  // A ready, unclaimed job will read the latest complete committed profile.
  // Never coalesce into an in-flight job: it may already have read D1.
  const page=ADMIN_PUSH_PREFIX+job.agenda+":"+job.id;
  const saved=await database.prepare("INSERT INTO notion_webhook_inbox (event_key,page_id,event_type,changed_properties_json) SELECT ?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM notion_webhook_inbox WHERE page_id=? AND status='PENDING' AND next_attempt_at<=unixepoch())")
   .bind(ADMIN_PUSH_PREFIX+crypto.randomUUID(),page,"page.properties_updated",JSON.stringify({version:4,agenda:job.agenda,id:job.id,create:false}),page).run();
  if((saved as {success?:boolean}).success===false)throw Error("V4_OUTBOUND_ENQUEUE_FAILED");
  return;
 }
 const saved=await database.prepare("INSERT INTO notion_webhook_inbox (event_key,page_id,event_type,changed_properties_json) VALUES (?,?,?,?) ON CONFLICT(event_key) "+(manualRetry&&job.create?"DO UPDATE SET status='PENDING', attempts=0, next_attempt_at=unixepoch(), lease_until=NULL, outcome=NULL, last_error_code=NULL, updated_at=unixepoch() WHERE notion_webhook_inbox.status IN ('REVIEW','DONE')":"DO NOTHING"))
  .bind(job.create?ADMIN_PUSH_PREFIX+"create:"+job.agenda+":"+job.id:ADMIN_PUSH_PREFIX+crypto.randomUUID(),ADMIN_PUSH_PREFIX+job.agenda+":"+job.id,"page.properties_updated",JSON.stringify({version:4,agenda:job.agenda,id:job.id,create:job.create})).run();
 if((saved as {success?:boolean}).success===false)throw Error("V4_OUTBOUND_ENQUEUE_FAILED");
}
