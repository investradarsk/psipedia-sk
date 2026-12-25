import { getAdminApiUser, unauthorizedAdminResponse } from "@/lib/admin-auth";
import { env } from "cloudflare:workers";
import { readPrintifyProductMockups, type PrintifyBindings } from "@/lib/printify-catalog";
import { printifyMockupCache } from "@/lib/printify-mockup-cache";
export const dynamic = "force-dynamic";
export async function GET(_request: Request, {params}: {params: Promise<{id:string}>}) {
  if(!await getAdminApiUser())return unauthorizedAdminResponse();
  const {id}=await params;
  if(!/^[a-f0-9]{24}$/i.test(id))return Response.json({status:"not_found"},{status:404,headers:{"Cache-Control":"no-store"}});
  const result=await readPrintifyProductMockups(env as unknown as PrintifyBindings,id,undefined,printifyMockupCache());
  return Response.json(result,{status:result.status==="connected"?200:result.status==="not_found"?404:result.status==="rate_limited"?429:result.status==="unauthorized"?403:503,headers:{"Cache-Control":"private, no-store"}});
}
