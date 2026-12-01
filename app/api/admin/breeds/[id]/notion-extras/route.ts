import {env} from "cloudflare:workers";
import {getAdminApiUser,requireAdminMutation,unauthorizedAdminResponse} from "@/lib/admin-auth";
import {getManagedBreed} from "@/lib/breed-store";
import {BREED_EXTRA_FIELDS,readBreedExtraFields,saveBreedExtraFields,extraNotionPatch} from "@/lib/notion-breed-extras";

export const dynamic="force-dynamic";
type Props={params:Promise<{id:string}>};
type Bindings={DB?:D1Database};
const json=(data:unknown,status=200)=>Response.json(data,{
  status,headers:{"Cache-Control":"no-store"},
});
async function context(args:Props){
  const id=Number((await args.params).id);
  if(!Number.isSafeInteger(id)||id<1)throw new Error("INVALID_BREED_ID");
  const bindings=env as unknown as Bindings;
  if(!bindings.DB)throw new Error("DATABASE_UNAVAILABLE");
  const breed=await getManagedBreed(id);
  if(!breed)throw new Error("BREED_NOT_FOUND");
  return {id,bindings};
}
export async function GET(_request:Request,args:Props){
  if(!(await getAdminApiUser()))return unauthorizedAdminResponse();
  try{
    const ctx=await context(args);
    const values=await readBreedExtraFields(ctx.bindings.DB!,ctx.id);
    return json({fields:BREED_EXTRA_FIELDS.map(field=>({
      id:field.id,label:field.notion,type:field.type,
      value:values[field.id]??(field.type==="checkbox"?false:""),
    }))});
  }catch(e){return json({error:e instanceof Error?e.message:"READ_ERROR"},503);}
}
export async function PUT(request:Request,args:Props){
  const auth=await requireAdminMutation(request,{strictProvenance:true});
  if(auth.response||!auth.user)return auth.response??unauthorizedAdminResponse();
  let body:unknown;
  try{body=await request.json();}catch{return json({error:"INVALID_JSON"},400);}
  if(!body||typeof body!=="object"||Array.isArray(body))return json({error:"INVALID_INPUT"},400);
  const {field,value}=body as Record<string,unknown>;
  if(typeof field!=="string"||!BREED_EXTRA_FIELDS.some(entry=>entry.id===field))
    return json({error:"FIELD_NOT_ALLOWED"},400);
  try{
    const ctx=await context(args);
    extraNotionPatch(field,value); // existing field-type validation only
    await saveBreedExtraFields(ctx.bindings.DB!,ctx.id,{[field]:value});
    return json({ok:true,field,value});
  }catch(e){
    const code=e instanceof Error?e.message:"WRITE_ERROR";
    return json({error:/^BREED_[A-Z0-9_]+$/.test(code)?code:"WRITE_ERROR"},409);
  }
}
