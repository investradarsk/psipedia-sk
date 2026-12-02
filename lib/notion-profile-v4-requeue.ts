import {roots} from "@/lib/notion-profile-v4-d1.mjs";
import {createIdentityRegistry} from "@/lib/notion-profile-v4-identity.mjs";
import {enqueueAdminProfilePush} from "@/lib/notion-webhook-inbox";
import type {V4Bindings} from "@/lib/notion-profile-v4-runtime";
/** Explicit Admin retry, independent of Notion availability. Only the existing
 * inbox is written; source values are read later by the usual worker. */
export async function checkV4RetryTarget(bindings:V4Bindings,kind:string,id:number){
 const db=bindings.DB;
 if(bindings.NOTION_PROFILE_V4_ENABLED!=="true"||!db)throw Error("V4_DISABLED");
 const agenda=kind==="help"?"other-help":kind;
 if(!Object.hasOwn(roots,agenda)||!Number.isSafeInteger(id)||id<1)throw Error("INVALID_RECORD_ID");
 const table=(roots as Record<string,string>)[agenda];
 if(await db.prepare("SELECT 1 FROM admin_record_tombstones WHERE kind=? AND record_id=?").bind(kind,id).first())throw Error("RECORD_REMOVAL_IN_PROGRESS");
 const existing=await db.prepare("SELECT * FROM "+table+" WHERE id=?").bind(id).first<Record<string,unknown>>();
 if(!existing||agenda==="other-help"&&["adopcia","utulky","stratene-a-najdene"].includes(String(existing.category)))throw Error("RECORD_NOT_FOUND");
 return {db,agenda};
}
export async function requeueV4AdminProfile(bindings:V4Bindings,kind:string,id:number){
 const {db,agenda}=await checkV4RetryTarget(bindings,kind,id);
 const link=await createIdentityRegistry(db).byProfile(agenda,id);
 await enqueueAdminProfilePush(db,{agenda,id,create:!link},true);
 return {queued:true};
}
