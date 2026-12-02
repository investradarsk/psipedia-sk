import { env } from "cloudflare:workers";
import {getAdminApiUser,unauthorizedAdminResponse} from "@/lib/admin-auth";
import {isMediaTarget,mediaTargets,rolesForTarget} from "@/lib/admin-media-targets";
import {canonicalBreedIdsForRead} from "@/lib/breed-canonical";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"cache-control":"private, no-store"}});
const tables={
 directory:["directory_profiles","name","category","city"],
 breeds:["managed_breeds","name","''","official_fci_name"],
 events:["managed_events","title","''","city"],
 adoptions:["adoption_dogs","name","''","city"],
 "lost-found":["lost_found_dog_reports","COALESCE(NULLIF(dog_name,''),'Hlásenie #'||id)","''","city"],
 organizations:["help_organizations","name","''","city"],
 help:["help_cases","title","category","city"],
 eshops:["managed_eshops","name","''","website_url"],
 articles:["managed_articles","title","''","category"],
} as const;
export async function GET(request:Request){
 if(!await getAdminApiUser())return unauthorizedAdminResponse();
 const p=new URL(request.url).searchParams,target=p.get("target"),q=(p.get("q")||"").trim().slice(0,100);
 if(!isMediaTarget(target))return reply({error:"Neplatná agenda."},400);
 if(q.length<2&&!/^\d$/.test(q))return reply({items:[]});
 const db=(env as unknown as {DB?:D1Database}).DB;if(!db)return reply({error:"Databáza nie je dostupná."},503);
 const [table,title,category,detail]=tables[target];
 const conditions=["NOT EXISTS (SELECT 1 FROM admin_record_tombstones t WHERE t.kind=? AND t.record_id="+table+".id)"];
 const args:(number|string)[]=[target];
 if(target==="help")conditions.push("category NOT IN ('adopcia','utulky','stratene-a-najdene')");
 if(target==="breeds")conditions.push("id IN ("+canonicalBreedIdsForRead(env)+")");
 const id=/^#?([1-9]\d*)$/.exec(q);
 if(id&&Number.isSafeInteger(Number(id[1]))){conditions.push("id=?");args.push(Number(id[1]));}
 else{conditions.push("instr(lower(COALESCE("+title+",'')),lower(?))>0");args.push(q);}
 try{
  const result=await db.prepare("SELECT id,"+title+" AS title,"+category+" AS category,"+detail+" AS detail FROM "+table+" WHERE "+conditions.join(" AND ")+" ORDER BY title COLLATE NOCASE,id LIMIT 30").bind(...args).all<{id:number;title:string;category:string;detail:string}>();
  if(!result.success)throw Error("Search incomplete");
  return reply({items:result.results.filter(row=>Number.isSafeInteger(row.id)&&row.id>0).map(row=>({id:row.id,title:row.title||"Bez názvu",detail:row.detail||"",path:mediaTargets[target].prefix+row.id,roles:rolesForTarget(target,row.category,1)}))});
 }catch{ return reply({error:"Záznamy sa nepodarilo načítať."},503);}
}
