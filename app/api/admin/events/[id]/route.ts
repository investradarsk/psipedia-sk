import {withV4AdminSave} from "@/lib/notion-profile-v4-hooks";
import { adminMediaIdentity } from "@/lib/admin-media-library";
import { getAdminEntityReview, setAdminEntityReviewed } from "@/lib/admin-entity-review-store";
import { acknowledgeAdminPublication } from "@/lib/admin-record-lifecycle";
import { env } from "cloudflare:workers";
import { getAdminApiUser, unauthorizedAdminResponse, requireAdminMutation } from "@/lib/admin-auth";
import { deleteManagedEvent, EventWriteConflictError, getManagedEventById, isEventSlugConflict, quickEditManagedEvent, updateManagedEvent, type ManagedEventInput, type ManagedEventQuickEditInput } from "@/lib/event-store";
import { eventPreserveUneditedAdminFields, EVENT_NOTION_PATHS, type EventNotionField } from "@/lib/notion-event-field-contract";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string }> };
type UploadBindings = { BUCKET?: R2Bucket; DB?: D1Database };

async function numericId(params: Props["params"]) {
  const value = Number.parseInt((await params).id, 10);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function errorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : "Nastala neočakávaná chyba.";
  if (error instanceof EventWriteConflictError) {
    return Response.json({ error: error.message, code: "EVENT_VERSION_CONFLICT" }, { status: 409 });
  }
  const conflict = isEventSlugConflict(error);
  return Response.json({ error: conflict ? "Túto adresu už používa iné podujatie." : message }, { status: conflict ? 409 : 400 });
}

export async function GET(_request: Request, { params }: Props) {
  const user = await getAdminApiUser();
  if (!user) return unauthorizedAdminResponse();
  const id = await numericId(params);
  if (!id) return Response.json({ error: "Neplatné ID podujatia." }, { status: 400 });
  const event = await getManagedEventById(id);
  return event ? Response.json({ event }) : Response.json({ error: "Podujatie sa nenašlo." }, { status: 404 });
}

export async function PUT(request: Request, { params }: Props) {
  return withV4AdminSave(request,"events",async()=>Number((await params).id),async()=>{
  const auth = await requireAdminMutation(request, { strictProvenance: true });
  if (auth.response || !auth.user) return auth.response ?? unauthorizedAdminResponse();
  const user = auth.user;
  const id = await numericId(params);
  if (!id) return Response.json({ error: "Neplatné ID podujatia." }, { status: 400 });
  try {
    const before = await getManagedEventById(id);
    if (!before) return Response.json({ error: "Podujatie sa nenašlo." }, { status: 404 });
    const raw = await request.json() as ManagedEventInput & {
      expectedUpdatedAt?: unknown; eventEditorialChangedFields?: unknown; reviewOnSave?:unknown;
    };
    // The version comes from the editor's initial D1 snapshot. A fresh read
    // alone is not sufficient: another writer can commit between SELECT/UPDATE.
    if (typeof raw?.expectedUpdatedAt !== "string" || !raw.expectedUpdatedAt.trim()) {
      return Response.json({
        error: "Chýba verzia podujatia. Obnov editor pred uložením.",
        code: "EVENT_VERSION_REQUIRED",
      }, { status: 428 });
    }
    if (raw.expectedUpdatedAt !== before.updatedAt) throw new EventWriteConflictError();
    const edited = Array.isArray(raw.eventEditorialChangedFields)
      ? raw.eventEditorialChangedFields.filter((path):path is EventNotionField =>
          typeof path==="string" && EVENT_NOTION_PATHS.includes(path as EventNotionField))
      : null;
    // Preserve fresh Notion edits to fields untouched by this Admin form.
    const safe=edited===null?raw:eventPreserveUneditedAdminFields(
      raw as Record<string,unknown>,before as unknown as Record<string,unknown>,edited,
    ) as ManagedEventInput;
    // Notes are private and absent from DogEvent. Never overwrite a newer Notion
    // note unless the Admin editor explicitly changed that field.
    if (edited !== null && !edited.includes("internalNotes")) delete safe.internalNotes;
    // Bad optional contacts cannot cancel unrelated edits. They are omitted
    // from publication and returned as warnings, never used as unsafe links.
    const fieldWarnings: string[] = [];
    const sanitizedFields = new Set<EventNotionField>();
    for (const key of ["websiteUrl", "registrationUrl"] as const) {
      const value = safe[key];
      if (typeof value !== "string" || !value.trim()) continue;
      let valid = false;
      try {
        const url = new URL(value);
        valid = url.protocol === "https:" || url.protocol === "http:";
      } catch { /* Isolate the optional invalid URL. */ }
      if (valid) continue;
      safe[key] = null;
      sanitizedFields.add(key);
      fieldWarnings.push("Neplatný nepovinný odkaz bol vynechaný: " + key);
    }
    if (safe.contactEmail &&
        (safe.contactEmail.length > 254 ||
         !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(safe.contactEmail))) {
      safe.contactEmail = null;
      sanitizedFields.add("contactEmail");
      fieldWarnings.push("Neplatný nepovinný e-mail bol vynechaný");
    }
    const event = await updateManagedEvent(id, safe, user.email, before);
    if (!event) return Response.json({ error: "Podujatie sa nenašlo." }, { status: 404 });
    // The D1 write has committed. Remote Notion mirroring and auxiliary
    // acknowledgements are separate outcomes, never a failed Admin save.
    if (before.imageKey && !adminMediaIdentity(before.imageKey) && before.imageKey !== event.imageKey) {
      const bucket = (env as unknown as UploadBindings).BUCKET;
      if (bucket) await bucket.delete(before.imageKey).catch((error) => {
        console.error("event_previous_image_cleanup_failed", id, error);
        fieldWarnings.push("Starý obrázok sa nepodarilo odstrániť z úložiska.");
      });
    }
    if(raw.reviewOnSave===true)await setAdminEntityReviewed("EVENT",id,true,user.email);
    await acknowledgeAdminPublication((env as unknown as {DB?:D1Database}).DB,"events",id,event.status)
      .catch((error) => {
        console.error("event_publication_acknowledgement_failed", id, error);
        fieldWarnings.push("Interné potvrdenie stavu publikovania sa nepodarilo dokončiť.");
      });
    return Response.json({ event, savedToD1: true, fieldWarnings, review:await getAdminEntityReview("EVENT",id) });
  } catch (error) { return errorResponse(error); }
  });
}

export async function PATCH(request: Request, { params }: Props) {
  return withV4AdminSave(request,"events",async()=>Number((await params).id),async()=>{
  const auth = await requireAdminMutation(request, { strictProvenance: true });
  if (auth.response || !auth.user) return auth.response ?? unauthorizedAdminResponse();
  const user = auth.user;
  const id = await numericId(params);
  if (!id) return Response.json({ error: "Neplatné ID podujatia." }, { status: 400 });
  if (request.headers.get("origin") !== new URL(request.url).origin || !request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: "Neplatný pôvod požiadavky." }, { status: 403 });
  }
  try {
    const event = await quickEditManagedEvent(id, await request.json() as ManagedEventQuickEditInput, user.email);
    return Response.json({ event });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Rýchla úprava zlyhala." }, { status: 409 });
  }
  });
}

/** Legacy DELETE must not bypass verified Notion trash + D1 tombstones. */
export async function DELETE(request:Request) {
  const auth=await requireAdminMutation(request, { strictProvenance: true });
  if(auth.response)return auth.response;
  return Response.json({error:"Použi Natrvalo odstrániť v editore: /api/admin/record-lifecycle."},{status:409});
}
