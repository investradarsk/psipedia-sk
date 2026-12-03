import {withV4AdminSave} from "@/lib/notion-profile-v4-hooks";
import { env } from "cloudflare:workers";
import { getAdminApiUser, requireAdminMutation, unauthorizedAdminResponse } from "@/lib/admin-auth";
import {
  getBreederRelationSelection, listBreederRelationOptions,
  saveBreederRelationSelectionWithRevision, validateBreederRelations,
} from "@/lib/breeder-profile-relations";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string }> };
async function idOf(params: Props["params"]) {
  const id = Number((await params).id);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export async function GET(_request: Request, { params }: Props) {
  const user = await getAdminApiUser();
  if (!user) return unauthorizedAdminResponse();
  const id = await idOf(params);
  if (!id) return Response.json({ error: "Neplatné ID." }, { status: 400 });
  const database = (env as { DB?: D1Database }).DB;
  if (!database) return Response.json({ error: "Databáza nie je pripojená." }, { status: 503 });
  try {
    const selected = await getBreederRelationSelection(database, id);
    if (!selected) return Response.json({ error: "Chovateľská stanica alebo klub sa nenašiel." }, { status: 404 });
    const options = await listBreederRelationOptions(database);
    return Response.json({ selected, ...options }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ error: "Prepojenia sa nepodarilo načítať." }, { status: 500 });
  }
}
export async function PUT(request: Request, { params }: Props) {
  return withV4AdminSave(request,"directory",async()=>Number((await params).id),async()=>{
  const auth = await requireAdminMutation(request, { strictProvenance: true });
  if (auth.response || !auth.user) return auth.response ?? unauthorizedAdminResponse();
  const id = await idOf(params);
  if (!id) return Response.json({ error: "Neplatné ID." }, { status: 400 });
  const database = (env as { DB?: D1Database }).DB;
  if (!database) return Response.json({ error: "Databáza nie je pripojená." }, { status: 503 });
  try {
    const body = await request.json() as { expectedUpdatedAt?: unknown };
    const selected = validateBreederRelations(body);
    const expected = body.expectedUpdatedAt;
    if (expected !== undefined && (typeof expected !== "string" || !expected.trim())) {
      return Response.json({ error: "Neplatná verzia profilu." }, { status: 400 });
    }
    const saved = await saveBreederRelationSelectionWithRevision(database, id, selected, auth.user.email,
      typeof expected === "string" ? { expectedRevision: expected } : undefined);
    return Response.json(saved, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof Error && error.message === "DIRECTORY_RELATION_CAS_CONFLICT") {
      return Response.json({ error: "Profil sa od otvorenia zmenil. Obnov stránku a skontroluj prepojenia." }, { status: 409 });
    }
    return Response.json({
      error: error instanceof Error ? error.message : "Prepojenia sa nepodarilo uložiť.",
    }, { status: 400 });
  }
  });
}
