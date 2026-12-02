import catalog from "@/docs/notion-profile-field-catalog-v4.json";
import mapping from "@/docs/notion-profile-v4-step-4-mapping.json";
import snapshot from "@/docs/notion-profile-sync-v4-step-3-schema-snapshot.json";
import { createIdentityRegistry } from "@/lib/notion-profile-v4-identity.mjs";
import { createV4Runtime } from "@/lib/notion-profile-v4-ports.mjs";
import { notionRequest, type NotionSyncBindings } from "@/lib/notion-sync-shared";
import { catalogEditorItems } from "@/lib/service-catalog-admin-editor-view";
import { listBuiltinCatalogOverrides } from "@/lib/service-catalog-builtin-overrides";
import { listAdminCatalogOptions } from "@/lib/service-catalog-admin-store";
import { defaultHelpActionLabel } from "@/lib/help";
import { writeAdminProfileFields, createAdminProfileFromNotion } from "@/lib/notion-profile-v4-admin-write";

export type V4Bindings = NotionSyncBindings & { DB?: D1Database; NOTION_PROFILE_V4_ENABLED?: string };
export function runtime(bindings:V4Bindings) {
 if(bindings.NOTION_PROFILE_V4_ENABLED!=="true"||!bindings.DB||!bindings.NOTION_API_TOKEN)throw Error("V4_DISABLED_OR_UNCONFIGURED");
 const db=bindings.DB;
 return createV4Runtime({
  db,identityRegistry:createIdentityRegistry(db),
  request:(path:string,method="GET",body?:unknown)=>notionRequest(bindings,path,{method,...(body===undefined?{}:{body:JSON.stringify(body)})},{retryTransient:false}),
  catalog,mapping,snapshot,defaultHelpActionLabel,
  createAdminProfile:(agenda:string,pageId:string,updates:Parameters<typeof writeAdminProfileFields>[3],expectedId?:number)=>createAdminProfileFromNotion(db,agenda,pageId,updates,expectedId),
  writeAdminFields:(agenda:string,id:number,updates:Parameters<typeof writeAdminProfileFields>[3],mark?:Parameters<typeof writeAdminProfileFields>[4])=>writeAdminProfileFields(db,agenda,id,updates,mark),
  loadDefinitions:async()=>{
   return catalogEditorItems(await listAdminCatalogOptions(db),await listBuiltinCatalogOverrides(db)).filter(d=>d.valueKind==="tri_state").map(d=>({...d,status:d.source==="built_in"?"ACTIVE":d.status}));
  },
 });
}
