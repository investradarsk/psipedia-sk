import {withV4AdminSave} from "@/lib/notion-profile-v4-hooks";
import { getAdminEntityReview } from "@/lib/admin-entity-review-store";
import { acknowledgeAdminPublication } from "@/lib/admin-record-lifecycle";
import { env } from "cloudflare:workers";
import { unauthorizedAdminResponse, requireAdminMutation } from "@/lib/admin-auth";
import {
  getManagedBreed,
  prepareCombinedBreedControlledEdit,
  type BreedAdminControlledState,
  updateManagedBreed,
  saveManagedBreedCombined,
  updateManagedBreedInlineIntro,
  BreedUpdateConflictError,
  type ManagedBreedInput,
} from "@/lib/breed-store";
import { mergeManagedBreedEdit } from "@/lib/breed-sync-preservation";
import { breedAdminSparseEdit } from "@/lib/breed-admin-dirty-patch.mjs";
export const dynamic = "force-dynamic";

type RouteProps = { params: Promise<{ id: string }> };
type BreedRouteBindings = { DB?: D1Database };

async function parsedId(params: RouteProps["params"]) {
  const { id } = await params;
  const value = Number.parseInt(id, 10);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

export async function PUT(request: Request, { params }: RouteProps) {
  return withV4AdminSave(request,"breeds",async()=>Number((await params).id),async()=>{
  const auth = await requireAdminMutation(request, { strictProvenance: true });
  if (auth.response || !auth.user) return auth.response ?? unauthorizedAdminResponse();
  const user = auth.user;
  const id = await parsedId(params);
  if (!id) return Response.json({ error: "Neplatné ID plemena." }, { status: 400 });

  try {
    const before = await getManagedBreed(id);
    if (!before) return Response.json({ error: "Plemeno sa nenašlo." }, { status: 404 });

    const { expectedUpdatedAt, changedFieldKeys, reviewOnSave, controlledChanges, expectedControlledRevision, ...patch } = await request.json() as ManagedBreedInput & {
      expectedUpdatedAt?: unknown; changedFieldKeys?: unknown; reviewOnSave?:unknown;controlledChanges?:unknown;expectedControlledRevision?:unknown;
    };
    if (typeof expectedUpdatedAt !== "string" || !expectedUpdatedAt.trim()) {
      return Response.json({ code:"BREED_VERSION_REQUIRED", error:"Chýba verzia plemena. Obnov editor." }, {status:428});
    }
    // Same as the breeder editor: an old full-form snapshot cannot overwrite
    // freshly imported Notion values of untouched fields. Only dirty paths
    // are carried forward against the latest canonical D1 version.
    const sparse = Array.isArray(changedFieldKeys);
    const dirty = sparse ? (changedFieldKeys as string[]) : null;
    const selected = sparse ? breedAdminSparseEdit(patch, dirty) : patch;
    const bindings=env as unknown as BreedRouteBindings;
    if(!bindings.DB)throw Error("Databáza administrácie nie je dostupná.");
    let breed;
    let controlled:BreedAdminControlledState|null=null;
    if(dirty){
      const prepared=await prepareCombinedBreedControlledEdit({database:bindings.DB,
        breedId:id,expectedRevision:expectedControlledRevision,changes:controlledChanges??{},canonicalPatch:selected as Record<string,unknown>});
      const aliases=["fciGroup","fciSectionNumber","size"].filter(field=>Object.hasOwn(prepared.canonicalPatch,field));
      breed=await saveManagedBreedCombined({database:bindings.DB,before,patch:prepared.canonicalPatch as ManagedBreedInput,
        fields:[...new Set([...dirty,...aliases])],actor:user.email,expectedRevision:expectedUpdatedAt,
        reviewOnSave:reviewOnSave===true,controlledStatements:prepared.statements});
      controlled=prepared.controlled;
    }else{
      breed=await updateManagedBreed(id,mergeManagedBreedEdit(before,selected),user.email,expectedUpdatedAt);
      if(!breed)return Response.json({error:"Plemeno sa nenašlo."},{status:404});
    }
    await acknowledgeAdminPublication(bindings.DB,"breeds",id,breed.status);
    return Response.json({breed,review:await getAdminEntityReview("BREED",id),controlled});
  } catch (error) {
    if (error instanceof BreedUpdateConflictError) {
      return Response.json({ code: "BREED_EDIT_CONFLICT", error: error.message }, { status: 409 });
    }
    return Response.json(
      { error: error instanceof Error ? error.message : "Plemeno sa nepodarilo uložiť." },
      { status: 400 },
    );
  }
  });
}

export async function PATCH(request: Request, { params }: RouteProps) {
  return withV4AdminSave(request,"breeds",async()=>Number((await params).id),async()=>{
  const auth = await requireAdminMutation(request, { strictProvenance: true });
  if (auth.response || !auth.user) return auth.response ?? unauthorizedAdminResponse();
  const id = await parsedId(params);
  if (!id) return Response.json({ error: "Neplatné ID plemena." }, { status: 400 });
  if (request.headers.get("origin") !== new URL(request.url).origin ||
      !request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return Response.json({ error: "Neplatný pôvod požiadavky." }, { status: 403 });
  }
  let body: { action?: unknown; intro?: unknown; expectedUpdatedAt?: unknown };
  try { body = await request.json() as typeof body; }
  catch { return Response.json({ error: "Neplatné JSON dáta." }, { status: 400 }); }
  if (!body || Object.keys(body).length !== 3 || body.action !== "set-inline-intro" ||
      typeof body.intro !== "string" || body.intro.trim().length > 1000 ||
      typeof body.expectedUpdatedAt !== "string" || !body.expectedUpdatedAt.trim()) {
    return Response.json({ error: "Meniť možno iba úvod plemena a vyžaduje sa verzia záznamu." }, { status: 400 });
  }
  try {
    const before = await getManagedBreed(id);
    if (!before) return Response.json({ error: "Plemeno sa nenašlo." }, { status: 404 });
    const breed = await updateManagedBreedInlineIntro(id, body.intro, body.expectedUpdatedAt);
    if (!breed) return Response.json({ error: "Plemeno sa nenašlo." }, { status: 404 });
    return Response.json({ breed },
      { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof BreedUpdateConflictError) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    return Response.json({ error: error instanceof Error ? error.message : "Rýchla úprava zlyhala." }, { status: 400 });
  }
  });
}

/** Legacy DELETE must not bypass verified Notion trash + D1 tombstones. */
export async function DELETE(request:Request) {
  const auth=await requireAdminMutation(request, { strictProvenance: true });
  if(auth.response)return auth.response;
  return Response.json({error:"Použi Natrvalo odstrániť v editore: /api/admin/record-lifecycle."},{status:409});
}
