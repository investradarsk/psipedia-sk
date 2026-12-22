import { getAdminApiUser, requireAdminMutation, unauthorizedAdminResponse } from "@/lib/admin-auth";
import { readShopDrafts, writeShopDrafts, ShopDraftConflict } from "@/lib/shop-draft-store";

export const dynamic = "force-dynamic";
const privateHeaders = {
  "cache-control": "private, no-store",
  "x-robots-tag": "noindex, nofollow",
};
function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: privateHeaders });
}

export async function GET() {
  if (!(await getAdminApiUser())) return unauthorizedAdminResponse();
  try {
    return reply(await readShopDrafts());
  } catch {
    return reply({ error: "Koncepty sa nepodarilo načítať." }, 500);
  }
}

export async function PUT(request: Request) {
  const auth = await requireAdminMutation(request, { strictProvenance: true });
  if (auth.response || !auth.user) return auth.response ?? unauthorizedAdminResponse();
  try {
    const text = await request.text();
    if (text.length > 200000) return reply({ error: "Katalóg je príliš veľký." }, 413);
    const input = JSON.parse(text);
    return reply(await writeShopDrafts(input.drafts, input.revision));
  } catch (error) {
    if (error instanceof ShopDraftConflict) return reply({ error: error.message }, 409);
    return reply({ error: "Uloženie sa nepodarilo. Skontroluj zadané údaje a pripojenie." }, 400);
  }
}
