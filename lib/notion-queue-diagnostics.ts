type QueueState = "PENDING" | "PROCESSING" | "REVIEW";
type Mapping = {agenda:string;entity_id:number};
export type NotionQueueIssue = {
  source:"webhook"|"article"|"profile"; agenda:string|null; entityId:number|null;
  editorHref:string|null; mappingState:"UNIQUE"|"MISSING"|"AMBIGUOUS"|"UNKNOWN"; state:QueueState; reason:string; attempts:number|null;
  updatedAt:string|null; nextAttemptAt:string|null;
};
export type NotionQueueDiagnostics = {
  inbox:{pending:number;processing:number;review:number;deleted:number;expired:number;exhausted?:number}|null;
  articles:{pending:number;processing:number;expired:number}|null;
  issues:NotionQueueIssue[]; truncated:boolean; mappingAvailable:boolean;
};
const iso=(n:unknown)=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=0&&n<253402300799
  ?new Date(n*1000).toISOString():null;
const timestamp=(s:unknown)=>typeof s==="string"&&Number.isFinite(Date.parse(s))?s:null;
const safeCode=(s:unknown)=>typeof s==="string"&&/^[A-Z][A-Z0-9_]{1,100}$/.test(s)?s:"UNCLASSIFIED";
const safeId=(n:unknown):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>0;
const count=(n:unknown)=>{if(typeof n!=="number"||!Number.isSafeInteger(n)||n<0)throw Error("INVALID_COUNT");return n;};
const editors=(agenda:string,id:number)=>agenda==="articles"?"/admin/clanky/"+id:null;
const mappingSpecs = [
  ["article_notion_sync", "SELECT 'articles' AS agenda, article_id AS entity_id, notion_page_id AS page_id FROM article_notion_sync"],
  ["notion_profile_v4_identity_links", "SELECT agenda, profile_id AS entity_id, notion_page_id AS page_id FROM notion_profile_v4_identity_links"],
] as const;

function outboundProfile(key: string): Mapping | null {
  const match = /^v4-admin:(directory|breeds|events|adoptions|lost-found|organizations|other-help|eshops):([1-9][0-9]*)$/.exec(key);
  if (!match || !safeId(Number(match[2]))) return null;
  return { agenda: match[1], entity_id: Number(match[2]) };
}

function pageKey(value: string) {
  return value.replace(/^v4-publication:/, "").replaceAll("-", "").toLowerCase();
}

/** No remote calls, raw values, payloads or Notion IDs leave this function.
 * Each evidence source fails independently rather than implying a zero queue.
 */
export async function readNotionQueueDiagnostics(db:D1Database,now=Date.now()):Promise<NotionQueueDiagnostics>{
  const result:NotionQueueDiagnostics={inbox:null,articles:null,issues:[],truncated:false,mappingAvailable:false};
  const seconds=Math.floor(now/1000),stamp=new Date(now).toISOString();
  let mappingSql:string|null=null;
  let mappingPieces:string[]=[];
  try{
    const tables=await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all<{name:string}>();
    if(!tables.success)throw Error("SCHEMA_UNAVAILABLE");
    const names=new Set(tables.results.map(row=>row.name));
    const pieces = mappingSpecs.filter(([table]) => names.has(table)).map(([, query]) => query);
    mappingPieces=pieces;
    if(pieces.length){mappingSql=pieces.join(" UNION ALL ");result.mappingAvailable=pieces.length===mappingSpecs.length;}
  }catch{/* counts can still be available */}
  try{
    const counts=await db.prepare("SELECT COUNT(CASE WHEN status='PENDING' THEN 1 END) AS pending,"+
      "COUNT(CASE WHEN status='PROCESSING' THEN 1 END) AS processing,"+
      "COUNT(CASE WHEN status='REVIEW' THEN 1 END) AS review,"+
      "COUNT(CASE WHEN status='REVIEW' AND attempts>=12 AND last_error_code IN ('DISPATCH_FAILED','RECONCILIATION_DEFERRED','NOTION_SYNC_DISABLED','NOTION_SYNC_NOT_CONFIGURED') THEN 1 END) AS exhausted,"+
      "COUNT(CASE WHEN status='REVIEW' AND (event_type='page.deleted' OR last_error_code='NOTION_REMOTE_DELETED') AND outcome IN ('remote-deleted','review-required') THEN 1 END) AS deleted,"+
      "COUNT(CASE WHEN status='PROCESSING' AND lease_until<=? THEN 1 END) AS expired FROM notion_webhook_inbox").bind(seconds)
      .first<Record<string,unknown>>();
    if(!counts)throw Error("INBOX_UNAVAILABLE");
    const totals={pending:count(counts.pending),processing:count(counts.processing),review:count(counts.review),deleted:count(counts.deleted),expired:count(counts.expired),exhausted:count(counts.exhausted)};
    const rows=await db.prepare("SELECT page_id,event_type,status,attempts,updated_at,next_attempt_at,lease_until,outcome,last_error_code "+
      "FROM notion_webhook_inbox WHERE status IN ('PENDING','PROCESSING','REVIEW') "+
      "ORDER BY CASE WHEN status='PROCESSING' AND lease_until<=? THEN 0 " +
      "WHEN status='PENDING' THEN 1 WHEN status='PROCESSING' THEN 2 " +
      "WHEN event_type='page.deleted' OR last_error_code='NOTION_REMOTE_DELETED' THEN 3 " +
      "ELSE 4 END, updated_at DESC, event_key LIMIT 51").bind(seconds)
      .all<{page_id:string;event_type:string;status:QueueState;attempts:number;updated_at:number;next_attempt_at:number;lease_until:number|null;outcome:string|null;last_error_code:string|null}>();
    if(!rows.success)throw Error("INBOX_UNAVAILABLE");
    const visible=rows.results.slice(0,50);
    // One bounded mapping query for all visible rows; never return remote IDs.
    const ids=[...new Set(visible.map(row=>pageKey(row.page_id)))];
    const byPage=new Map<string,Mapping[]>();
    if(mappingSql&&ids.length){
      try{
        const mapped=await db.prepare("WITH mapped AS ("+mappingSql+") SELECT DISTINCT agenda,entity_id,lower(replace(page_id,'-','')) AS page_key FROM mapped WHERE lower(replace(page_id,'-','')) IN ("+ids.map(()=>"?").join(",")+")").bind(...ids).all<Mapping&{page_key:string}>();
        if(!mapped.success)throw Error("MAPPING_UNAVAILABLE");
        for(const m of mapped.results){
          const list=byPage.get(m.page_key)??[];list.push(m);byPage.set(m.page_key,list);
        }
      }catch{
        result.mappingAvailable=false;
        // A missing legacy column/table must not erase every usable mapping.
        // Partial matches are hints only, never proof of global uniqueness.
        byPage.clear();
        for(const piece of mappingPieces){
          try{
            const partial=await db.prepare("WITH mapped AS ("+piece+") SELECT DISTINCT agenda,entity_id,lower(replace(page_id,'-','')) AS page_key FROM mapped WHERE lower(replace(page_id,'-','')) IN ("+ids.map(()=>"?").join(",")+")").bind(...ids).all<Mapping&{page_key:string}>();
            if(!partial.success)continue;
            for(const m of partial.results){
              const list=byPage.get(m.page_key)??[];
              if(!list.some(x=>x.agenda===m.agenda&&x.entity_id===m.entity_id))list.push(m);
              byPage.set(m.page_key,list);
            }
          }catch{/* This mapping source alone is unavailable. */}
        }
      }
    }
    for(const row of visible){
      const profile = outboundProfile(row.page_id);
      const mapped = profile ? [profile] : byPage.get(pageKey(row.page_id)) ?? [];
      const m=mapped.length===1&&safeId(mapped[0].entity_id)?mapped[0]:null;
      // A queued Admin job identifies a local record, not a confirmed Notion pairing.
      const mappingState = mapped.length > 1 ? "AMBIGUOUS" :
        !profile && result.mappingAvailable && m ? "UNIQUE" : "UNKNOWN";
      const deleted=row.status==="REVIEW"&&(row.outcome==="remote-deleted"||row.event_type==="page.deleted"&&row.outcome==="review-required");
      const reason=deleted?"NOTION_REMOTE_DELETED":row.status==="PROCESSING"&&row.lease_until!==null&&row.lease_until<=seconds?"LEASE_EXPIRED":
        row.status==="REVIEW"&&row.attempts>=12&&["DISPATCH_FAILED","RECONCILIATION_DEFERRED","NOTION_SYNC_DISABLED","NOTION_SYNC_NOT_CONFIGURED"].includes(row.last_error_code??"")?"RETRY_EXHAUSTED":
        row.last_error_code?safeCode(row.last_error_code):row.status==="PENDING"?"AWAITING_CONFIRMATION":row.status==="PROCESSING"?"PROCESSING":"NEEDS_REVIEW";
      result.issues.push({source:profile ? "profile" : "webhook",agenda:m?.agenda === "other-help" ? "help-cases" : m?.agenda??null,entityId:m?.entity_id??null,editorHref:m?editors(m.agenda,m.entity_id):null,mappingState,
        state:row.status,reason,attempts:safeId(row.attempts)||row.attempts===0?row.attempts:null,updatedAt:iso(row.updated_at),nextAttemptAt:row.status==="PENDING"?iso(row.next_attempt_at):null});
    }
    result.inbox=totals;
    result.truncated=rows.results.length>50;
  }catch{/* unavailable is not empty */}
  try{
    const totals=await db.prepare("SELECT COUNT(CASE WHEN lease_until IS NULL THEN 1 END) AS pending,"+
      "COUNT(CASE WHEN lease_until>? THEN 1 END) AS processing,COUNT(CASE WHEN lease_until<=? THEN 1 END) AS expired FROM article_notion_editorial_outbox").bind(stamp,stamp).first<Record<string,unknown>>();
    if(!totals)throw Error("ARTICLE_OUTBOX_UNAVAILABLE");
    const counts={pending:count(totals.pending),processing:count(totals.processing),expired:count(totals.expired)};
    const rows=await db.prepare("SELECT article_id,lease_until,updated_at FROM article_notion_editorial_outbox ORDER BY updated_at ASC LIMIT 51").all<{article_id:number;lease_until:string|null;updated_at:string}>();
    if(!rows.success)throw Error("ARTICLE_OUTBOX_UNAVAILABLE");
    for(const row of rows.results.slice(0,50)){
      if(!safeId(row.article_id))continue;
      const expired=row.lease_until!==null&&row.lease_until<=stamp;
      result.issues.push({source:"article",agenda:"articles",entityId:row.article_id,editorHref:editors("articles",row.article_id),mappingState:"UNKNOWN",state:row.lease_until&&!expired?"PROCESSING":"PENDING",reason:expired?"LEASE_EXPIRED":row.lease_until?"PROCESSING":"AWAITING_CONFIRMATION",attempts:null,updatedAt:timestamp(row.updated_at),nextAttemptAt:null});
    }
    result.articles=counts;
    result.truncated ||= rows.results.length>50;
  }catch{/* unavailable is not empty */}
  return result;
}
