import { adminProfileDuplicateResponse } from "@/lib/admin-profile-duplicate-guard";
import { unauthorizedAdminResponse, requireAdminMutation } from "@/lib/admin-auth";
import { OrganizationAdminValidationError } from "@/lib/help-organization-admin-input";
import {
  createOrganizationFromAdmin,
  isOrganizationAdminWriteConflict,
} from "@/lib/help-organization-admin-write";

export const dynamic = "force-dynamic";

function expectsJson(request: Request) {
  return request.headers.get("content-type")?.toLowerCase().includes("application/json") ?? false;
}

export async function POST(request: Request) {
  const auth = await requireAdminMutation(request, { strictProvenance: true });
  if (auth.response || !auth.user) return auth.response ?? unauthorizedAdminResponse();
  const user = auth.user;
  if (!expectsJson(request)) return Response.json({ error: "Očakáva sa JSON požiadavka." }, { status: 415 });
  try {
    const payload=await request.json();
    const duplicate=await adminProfileDuplicateResponse("organizations",payload);if(duplicate)return duplicate;
    const item = await createOrganizationFromAdmin(payload, user.email);
    await (await import("@/lib/notion-profile-v4-hooks")).syncV4AfterCreation("organizations",item?.id);
    return Response.json({ item }, { status: 201 });
  } catch (error) {
    if (error instanceof OrganizationAdminValidationError) {
      return Response.json({ error: error.message }, { status: 400 });
    }
    if (isOrganizationAdminWriteConflict(error)) {
      return Response.json({ error: error instanceof Error ? error.message : "Konflikt organizácie." }, { status: 409 });
    }
    console.error("Organization create failed", error);
    return Response.json({ error: "Organizáciu sa nepodarilo vytvoriť." }, { status: 500 });
  }
}
