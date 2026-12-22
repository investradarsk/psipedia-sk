import { getAdminApiUser, requireAdminMutation, unauthorizedAdminResponse } from "@/lib/admin-auth";
import { ComparisonImportConflict, configuredComparisonSources, getComparisonAdminStatus, importComparisonXml, readComparisonXml } from "@/lib/product-comparison-store";

export const dynamic="force-dynamic";
const response=(body:unknown,status=200)=>Response.json(body,{status,headers:{"cache-control":"private, no-store"}});
export async function GET(){
  if(!await getAdminApiUser())return unauthorizedAdminResponse();
  return response(await getComparisonAdminStatus());
}
export async function POST(request:Request){
  const auth=await requireAdminMutation(request,{strictProvenance:true});
  if(auth.response)return auth.response;
  if(!auth.user)return unauthorizedAdminResponse();
  const contentType=(request.headers.get("content-type")||"").split(";")[0].trim().toLowerCase();
  if(!["application/xml","text/xml"].includes(contentType))return response({error:"Očakáva sa UTF-8 XML."},415);
  const sourceId=request.headers.get("x-comparison-source")||"";
  const fetchedAt=request.headers.get("x-comparison-feed-fetched-at")||"";
  if(!sourceId||sourceId.length>80||fetchedAt.length>50)return response({error:"Vyberte zdroj a čas prevzatia XML."},400);
  if(!configuredComparisonSources().some(source=>source.id===sourceId))return response({error:"Zdroj nie je povolený."},403);
  try{
    const result=await importComparisonXml(sourceId,fetchedAt,await readComparisonXml(request));
    return response(result,201);
  }catch(error){
    if(error instanceof ComparisonImportConflict)return response({error:error.message},409);
    // Don't log XML or raw merchant URLs (feed data can be confidential).
    return response({error:error instanceof Error?error.message:"Import sa nepodaril."},400);
  }
}
