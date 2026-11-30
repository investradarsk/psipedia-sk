import { getGeminiCatalogItem } from "./gemini-automation-catalog.ts";
import { geminiDirectFields, type Field, type Fields } from "./gemini-direct-context.ts";
import { geminiDirectActor, geminiDirectSources, type GeminiDirectAgenda } from "./gemini-direct-origin.ts";
import { createManagedDirectoryProfile, type ManagedDirectoryProfileInput } from "./directory-store";
import { createManagedEvent, type ManagedEventInput } from "./event-store";
import { eventTypeFromPortalSlug } from "./events";
import { createOrganizationFromAdmin } from "./help-organization-admin-write";
import { createOrganizationLocationFromAdmin } from "./organization-location-admin-write";
import { createAdoptionFromAdmin } from "./adoption-admin-write";
import type { ManagedAdoptionInput } from "./adoption";
import { createAdminDogReport, type ManagedDogReportInput } from "./lost-found-dog-store";
import { createManagedHelpCase, type ManagedHelpCaseInput } from "./help-store";
import { approvedDirectoryFactSqlSlot, planDirectory0170FactSqlMirror, planDirectory0170FilterSqlMirror } from "./directory-0170-editorial-sql-mirror";
import { planDirectory0173EditorialSqlMirror } from "./directory-0173-editorial-sql-mirror";
import { planDirectoryExtraSqlTextMirror } from "./directory-extra-sql-mirror";
import { getDirectoryFilterDefinition, normalizeDirectoryFilterValue, type ServiceFilterCategory } from "./directory-filter-contract";
import { saveAdminServiceChoice } from "./service-catalog-admin-store";
import { listBreederRelationOptions, saveBreederRelationSelection } from "./breeder-profile-relations";

export function geminiDirectAgenda(stableKey: string): GeminiDirectAgenda {
  const item = getGeminiCatalogItem(stableKey);
  if (!item) throw Error("GEMINI_CATEGORY_UNKNOWN");
  if (item.section === "directory" || item.section === "events") return item.section;
  if (item.subcategory === "utulky") return "organizations";
  if (item.subcategory === "adopcia") return "adoptions";
  if (item.subcategory === "stratene-a-najdene") return "lost-found";
  return "help-cases";
}

export async function countGeminiDirectDrafts(db: Pick<D1Database,"prepare">, agenda: GeminiDirectAgenda, jobId: number) {
  const source = geminiDirectSources[agenda];
  const row = await db.prepare("SELECT COUNT(*) AS count FROM " + source.table +
    " WHERE " + source.creator + "=?").bind(geminiDirectActor(jobId)).first<{count:number}>();
  return Number(row?.count ?? 0);
}

const object = (value: unknown): Record<string,unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string,unknown> : {};
function cleanValue(value: unknown, field: Field): unknown {
  if (value === undefined || value === null || value === "") return undefined;
  if (field.type === "object") return cleanFields(object(value),field.properties ?? {});
  if (field.type === "string[]") {
    if (!Array.isArray(value)) return undefined;
    return value.map(item=>cleanValue(item,field.items ?? {type:"string"})).filter(item=>item!==undefined);
  }
  if (typeof value !== field.type || (typeof value === "number" && !Number.isFinite(value))) return undefined;
  if (field.options && !field.options.includes(String(value))) return undefined;
  return typeof value === "string" ? value.trim() : value;
}
function cleanFields(value: Record<string,unknown>, schema: Fields) {
  return Object.fromEntries(Object.entries(schema).flatMap(([key,field])=>{
    const clean = cleanValue(value[key],field);
    return clean === undefined ? [] : [[key,clean]];
  }));
}
const text = (value: unknown) => typeof value === "string" ? value : "";
const names = (value: unknown) => Array.isArray(value) ? value.filter((v):v is string=>typeof v==="string") : [];
function draftSlug(value: string) {
  // Technical uniqueness, never an identity/deduplication gate.
  const base = value.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase()
    .replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,65).replace(/-$/,"") || "koncept";
  return base + "-" + crypto.randomUUID().slice(0,12).replace("-","");
}

async function saveDirectoryContent(db: D1Database, profile: {id:number;updatedAt:string}, category: ServiceFilterCategory, input: Record<string,unknown>, actor: string) {
  const warnings: string[] = [];
  const identity = {kind:"id" as const,profileId:profile.id,updatedAt:profile.updatedAt,actor};
  const guard = {profileId:profile.id,category,updatedAt:profile.updatedAt,actor};
  const metadata = object(input.pilotMetadataFields);
  const statements: Array<{sql:string;bindings:readonly (string|number)[]}> = [];
  for (const [field,raw] of Object.entries(metadata)) {
    const value = text(raw);
    if (!value) continue;
    if (field === "Ordinačné hodiny") statements.push(...planDirectory0173EditorialSqlMirror({identity,openingHoursText:value}));
    else if (approvedDirectoryFactSqlSlot(category,field)) statements.push(...planDirectory0170FactSqlMirror({...guard,field,value}).slice(1));
    else statements.push(...planDirectoryExtraSqlTextMirror({identity,fieldKey:field,value}));
  }
  const filters: Record<string,string> = {};
  for (const [key,value] of Object.entries(object(input.filterValues))) {
    const def = getDirectoryFilterDefinition(key);
    if (def && normalizeDirectoryFilterValue(def,text(value)).status === "known") filters[key] = text(value);
  }
  if (Object.keys(filters).length) statements.push(...planDirectory0170FilterSqlMirror({...guard,values:filters}).slice(1));
  if (statements.length) {
    try { await db.batch(statements.map(s=>db.prepare(s.sql).bind(...s.bindings))); }
    catch { warnings.push("DIRECTORY_CONTENT_NOT_SAVED"); }
  }
  for (const [optionId,choice] of Object.entries(object(input.serviceChoices))) {
    if (choice !== "yes" && choice !== "no") continue;
    try { await saveAdminServiceChoice(db,{profileId:profile.id,optionId,choice,expectedVersion:0},actor); }
    catch { warnings.push("SERVICE_CHOICE_NOT_SAVED:" + optionId); }
  }
  if (names(input.breedNames).length || names(input.clubNames).length) {
    try {
      const options = await listBreederRelationOptions(db);
      const resolve = (requested:string[], available:readonly {id:number;name:string;status?:string}[]) =>
        [...new Set(requested.flatMap(name=>{
          const matches = available.filter(option=>option.name.trim().toLocaleLowerCase("sk")===name.trim().toLocaleLowerCase("sk"));
          return matches.length===1 ? [matches[0].id] : [];
        }))];
      const breedIds = resolve(names(input.breedNames),options.breeds.filter(option=>option.status==="published"));
      const clubIds = resolve(names(input.clubNames),options.clubs);
      if (breedIds.length < names(input.breedNames).length || clubIds.length < names(input.clubNames).length)
        warnings.push("RELATION_NAME_UNRESOLVED");
      if (breedIds.length || clubIds.length) await saveBreederRelationSelection(db,profile.id,{breedIds,clubIds},actor);
    } catch { warnings.push("BREEDER_RELATIONS_NOT_SAVED"); }
  }
  return warnings;
}

/** Only creates a new canonical record. Existing native validation remains;
 * missing optional content is not a new validation gate. */
export async function createGeminiDirectDraft(db: D1Database, stableKey: string, jobId: number, raw: unknown) {
  const item = getGeminiCatalogItem(stableKey);
  if (!item) throw Error("GEMINI_CATEGORY_UNKNOWN");
  const agenda = geminiDirectAgenda(stableKey);
  const actor = geminiDirectActor(jobId);
  const input = cleanFields(object(raw),await geminiDirectFields(db,stableKey));
  const slug = draftSlug(text(input.name ?? input.title ?? input.dogName ?? input.city));
  let id: number | undefined;
  let warnings: string[] = [];
  if (agenda === "directory") {
    const profile = await createManagedDirectoryProfile({
      ...input, slug, category:item.subcategory, status:"draft",
    } as ManagedDirectoryProfileInput,actor,db);
    id = profile.id;
    warnings = await saveDirectoryContent(db,profile,item.subcategory as ServiceFilterCategory,input,actor);
  } else if (agenda === "events") {
    const event = await createManagedEvent({
      ...input, slug, eventType:eventTypeFromPortalSlug(item.subcategory) ?? "", status:"draft",
    } as ManagedEventInput,actor,db);
    id = event.id;
  } else if (agenda === "organizations") {
    const {address,city,district,region,...fields} = input;
    const organization = await createOrganizationFromAdmin({
      legalName:"",shortDescription:"",description:"",type:"OTHER",...fields,slug,
    },actor,db);
    id = organization?.id;
    if (id && [address,city,district,region].some(Boolean)) {
      try { await createOrganizationLocationFromAdmin(id,{role:"UNSPECIFIED",address,city,district,region,isPrimary:true},db); }
      catch { warnings.push("ORGANIZATION_LOCATION_NOT_SAVED"); }
    }
  } else if (agenda === "adoptions") {
    if (input.birthDate) delete input.approximateAgeMonths;
    const adoption = await createAdoptionFromAdmin({...input,slug,status:"DRAFT"} as ManagedAdoptionInput,actor,db);
    id = adoption?.id;
  } else if (agenda === "lost-found") {
    const report = await createAdminDogReport({...input,slug,status:"DRAFT"} as ManagedDogReportInput,actor);
    id = report?.id;
  } else {
    const help = await createManagedHelpCase({...input,slug,category:item.subcategory,status:"draft"} as ManagedHelpCaseInput,actor);
    id = help.id;
  }
  if (!Number.isSafeInteger(id) || Number(id)<1) throw Error("GEMINI_DRAFT_CREATE_FAILED");
  return {status:"created",agenda,id,warnings};
}
