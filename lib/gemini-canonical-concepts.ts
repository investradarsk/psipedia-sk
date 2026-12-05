import { getGeminiCatalogItem, geminiAutomationCatalog } from "./gemini-automation-catalog.ts";
import { eventTypeFromPortalSlug } from "./events.ts";
import { GEMINI_DIRECT_ACTOR_PATTERN, type GeminiDirectAgenda } from "./gemini-direct-origin.ts";

export type GeminiConceptRow = {
  id: number;
  agenda: GeminiDirectAgenda;
  stableKey: string;
  name: string;
  city: string;
  status: string;
  updatedAt: string;
  editorUrl: string;
};
type SqlRow = {
  id: number; agenda: GeminiDirectAgenda; category: string;
  name: string | null; city: string | null; status: string; updated_at: string;
};
const sections = {
  directory:"adresar",events:"podujatia",organizations:"organizacie",
  adoptions:"adopcie","lost-found":"stratene-najdene","help-cases":"pomoc",
} as const;

// Historical D1-confirmed attribution is retained; remote-only records do not
// enter this list. No remote page IDs or Notion credentials are returned.
function origin(agenda: GeminiDirectAgenda, creator: string) {
  const historicalType = agenda==="directory" ? "DIRECTORY" : agenda==="events" ? "EVENT" : null;
  return "(COALESCE("+creator+",'') LIKE '"+GEMINI_DIRECT_ACTOR_PATTERN+"'"+
    " OR EXISTS(SELECT 1 FROM gemini_notion_created_pages g WHERE g.import_agenda='"+agenda+"' AND g.canonical_entity_id=p.id AND g.imported_at IS NOT NULL)"+
    " OR EXISTS(SELECT 1 FROM gemini_import_review_notes g WHERE g.import_agenda='"+agenda+"' AND g.canonical_entity_id=p.id)"+
    (historicalType ? " OR EXISTS(SELECT 1 FROM gemini_automation_concepts g WHERE g.canonical_entity_type='"+historicalType+"' AND g.canonical_entity_id=p.id)" : "")+")";
}
const sources = [
  ["directory","directory_profiles","p.category","p.name","p.city","p.created_by"],
  ["events","managed_events","p.event_type","p.title","p.city","p.created_by"],
  ["organizations","help_organizations","'utulky'","p.name",
    "COALESCE(NULLIF((SELECT l.city FROM organization_locations l WHERE l.organization_id=p.id ORDER BY l.is_primary DESC,l.sort_order,l.id LIMIT 1),''),p.city)","p.created_by"],
  ["adoptions","adoption_dogs","'adopcia'","p.name","p.city","p.created_by"],
  ["lost-found","lost_found_dog_reports","'stratene-a-najdene'",
    "COALESCE(NULLIF(p.dog_name,''),CASE WHEN p.type='FOUND' THEN 'Nájdený pes' ELSE 'Stratený pes' END)","p.city",
    "(SELECT d.created_by FROM lost_found_dog_private_details d WHERE d.report_id=p.id)"],
  ["help-cases","help_cases","p.category","p.title","p.city","p.created_by"],
] as const;
const eventKeys = new Map(geminiAutomationCatalog.filter(i=>i.section==="events").map(i=>[eventTypeFromPortalSlug(i.subcategory),i.stableKey]));
function stableKey(row: Pick<SqlRow,"agenda"|"category">) {
  return row.agenda==="events" ? eventKeys.get(row.category as ReturnType<typeof eventTypeFromPortalSlug>) :
    (row.agenda==="directory"?"directory.":"help.")+row.category;
}

function sourceQueries(onlyDrafts = false, key?: string) {
  const item = key ? getGeminiCatalogItem(key) : null;
  // Single category reads touch only the relevant agenda and use its native key.
  const match = item?.section === "directory" ? "directory" : item?.section === "events" ? "events" :
    item?.subcategory === "utulky" ? "organizations" : item?.subcategory === "adopcia" ? "adoptions" :
    item?.subcategory === "stratene-a-najdene" ? "lost-found" : item ? "help-cases" : null;
  return sources.filter(([agenda])=>!match||agenda===match).map(([agenda,table,category,name,city,creator])=>
    "SELECT p.id,'"+agenda+"' AS agenda,"+category+" AS category,"+
    (onlyDrafts ? "NULL AS name,NULL AS city," : name+" AS name,"+city+" AS city,")+
    "p.status,p.updated_at FROM "+table+" p WHERE "+origin(agenda,creator)+
    (agenda==="help-cases"?" AND p.category IN ('docasna-opatera','zbierky','dobrovolnictvo')":"")+
    (onlyDrafts?" AND lower(p.status)='draft'":"")+
    (item && (agenda==="directory"||agenda==="help-cases"||agenda==="events") ? " AND "+category+"=?" : "")
  );
}

export async function listGeminiCanonicalConcepts(db: Pick<D1Database,"prepare">, key?: string): Promise<GeminiConceptRow[]> {
  if (key && !getGeminiCatalogItem(key)) throw Error("GEMINI_CATEGORY_UNKNOWN");
  const item = key ? getGeminiCatalogItem(key) : null;
  const value = item?.section==="events" ? eventTypeFromPortalSlug(item.subcategory) :
    item?.section==="directory" || (item?.section==="help" && ["docasna-opatera","zbierky","dobrovolnictvo"].includes(item.subcategory)) ? item.subcategory : null;
  // D1 has a lower compound SELECT budget than desktop SQLite. Query each
  // canonical agenda separately, then restore the original global ordering.
  const groups = await Promise.all(sourceQueries(false,key).map(async sql=>{
    const query = db.prepare(sql);
    const result = await (value ? query.bind(value) : query).all<SqlRow>();
    if (!result.success) throw Error("GEMINI_CANONICAL_CONCEPT_READ_FAILED");
    return result.results ?? [];
  }));
  const rows = groups.flat().sort((a,b)=>
    a.updated_at === b.updated_at ? b.id-a.id : a.updated_at < b.updated_at ? 1 : -1);
  return rows.flatMap(row=>{
    const categoryKey=stableKey(row);
    if (!categoryKey || !getGeminiCatalogItem(categoryKey) || (key && categoryKey!==key)) return [];
    return [{
      id:row.id,agenda:row.agenda,stableKey:categoryKey,name:row.name ?? "",city:row.city ?? "",
      status:row.status.toUpperCase(),updatedAt:row.updated_at,editorUrl:"/admin/"+sections[row.agenda]+"/"+row.id,
    }];
  });
}
export async function countGeminiCanonicalConcepts(db: Pick<D1Database,"prepare">): Promise<number> {
  const groups = await Promise.all(sourceQueries(true).map(async sql=>{
    const result = await db.prepare("SELECT agenda,category,COUNT(*) AS count FROM ("+sql+") GROUP BY agenda,category")
      .all<Pick<SqlRow,"agenda"|"category"> & {count:number}>();
    if (!result.success) throw Error("GEMINI_CANONICAL_CONCEPT_COUNT_FAILED");
    return result.results ?? [];
  }));
  return groups.flat().reduce((total,row)=>{
    const key=stableKey(row);
    return total+(key && getGeminiCatalogItem(key) ? Number(row.count) : 0);
  },0);
}
