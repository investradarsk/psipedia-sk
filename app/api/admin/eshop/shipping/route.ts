import { getAdminApiUser, unauthorizedAdminResponse } from "@/lib/admin-auth";
import { env } from "cloudflare:workers";
import { readPrintifyCatalogue, type PrintifyBindings } from "@/lib/printify-catalog";
import { readPrivateSupplierShipping } from "@/lib/private-supplier-shipping";
export const dynamic = "force-dynamic";
export async function GET() {
  if(!await getAdminApiUser())return unauthorizedAdminResponse();
  try {
    const catalogue=await readPrintifyCatalogue(env as unknown as PrintifyBindings);
    return Response.json(await readPrivateSupplierShipping(catalogue),{headers:{"Cache-Control":"no-store"}});
  }catch{return Response.json({error:"Dodávateľské náklady na dopravu sa nepodarilo overiť."},{status:503,headers:{"Cache-Control":"no-store"}});}
}
