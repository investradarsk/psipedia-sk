import { adminProfileDuplicateResponse } from "@/lib/admin-profile-duplicate-guard";
import { getAdminApiUser, unauthorizedAdminResponse, requireAdminMutation } from "@/lib/admin-auth";
import { createManagedBreed, listManagedBreedSummaries, type ManagedBreedInput } from "@/lib/breed-store";
export const dynamic="force-dynamic";
export async function GET(){const user=await getAdminApiUser();return user?Response.json({breeds:await listManagedBreedSummaries()}):unauthorizedAdminResponse();}
export async function POST(request:Request){const auth = await requireAdminMutation(request, { strictProvenance: true });
  if (auth.response || !auth.user) return auth.response ?? unauthorizedAdminResponse();
  const user = auth.user;try{
    const payload=await request.json() as ManagedBreedInput;
    const duplicate=await adminProfileDuplicateResponse("breeds",payload);if(duplicate)return duplicate;
    const breed=await createManagedBreed(payload,user.email);
    await (await import("@/lib/notion-profile-v4-hooks")).syncV4AfterCreation("breeds",breed?.id);
    return Response.json({breed},{status:201});
  }catch(error){return Response.json({error:error instanceof Error?error.message:"Plemeno sa nepodarilo uložiť."},{status:400});}}
