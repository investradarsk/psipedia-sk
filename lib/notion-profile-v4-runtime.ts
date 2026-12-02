import catalog from "@/docs/notion-profile-field-catalog-v4.json";
import mapping from "@/docs/notion-profile-v4-step-4-mapping.json";
import snapshot from "@/docs/notion-profile-sync-v4-step-3-schema-snapshot.json";
import { createV4Runtime } from "@/lib/notion-profile-v4-ports.mjs";
import { notionRequest, type NotionSyncBindings } from "@/lib/notion-sync-shared";
import { attributeCatalog } from "@/lib/service-catalog-contract";
import { resolveBuiltInServiceDefinitions, loadResolvedBuiltinServiceOverrides } from "@/lib/service-catalog-resolved";
import { listAdminCatalogOptions } from "@/lib/service-catalog-admin-store";
import { defaultHelpActionLabel } from "@/lib/help";

export type V4Bindings = NotionSyncBindings & { DB?: D1Database; NOTION_PROFILE_V4_ENABLED?: string };
export function runtime(bindings:V4Bindings) {
 if(bindings.NOTION_PROFILE_V4_ENABLED!=="true"||!bindings.DB||!bindings.NOTION_API_TOKEN)throw Error("V4_DISABLED_OR_UNCONFIGURED");
 const db=bindings.DB;
 return createV4Runtime({
  db,
  request:(path:string,method="GET",body?:unknown)=>notionRequest(bindings,path,{method,...(body===undefined?{}:{body:JSON.stringify(body)})},{retryTransient:false}),
  catalog,mapping,snapshot,defaultHelpActionLabel,
  loadDefinitions:async()=>{
   const builtins=resolveBuiltInServiceDefinitions(await loadResolvedBuiltinServiceOverrides(db)).map(d=>({...d,status:"ACTIVE"}));
   const attributes=attributeCatalog.filter(d=>d.valueKind==="tri_state").map(d=>({...d,status:"ACTIVE"}));
   return [...builtins,...attributes,...await listAdminCatalogOptions(db)];
  },
 });
}
