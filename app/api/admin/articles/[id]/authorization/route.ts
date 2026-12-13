import { getAdminApiUser, requireAdminMutation, unauthorizedAdminResponse } from "@/lib/admin-auth";
import { authorizationHeaders, createArticleAuthorization, listArticleAuthorizations, revokeArticleAuthorization } from "@/lib/article-authorization";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{id: string}> };
const reply = (data: unknown, status = 200) => Response.json(data, {status, headers: authorizationHeaders});
async function articleId(params: Props["params"]) {
  const {id} = await params;
  return /^\d+$/.test(id) && Number.isSafeInteger(Number(id)) && Number(id)>0 ? Number(id) : null;
}
export async function GET(_request: Request, {params}: Props) {
  if (!await getAdminApiUser()) return unauthorizedAdminResponse();
  const id = await articleId(params);
  if (!id) return reply({error:"Neplatné ID článku."},400);
  try {
    const reviews = await listArticleAuthorizations(id);
    return reviews ? reply({reviews}) : reply({error:"Článok sa nenašiel."},404);
  } catch { return reply({error:"Autorizácie momentálne nie sú dostupné."},503); }
}
export async function POST(request: Request, {params}: Props) {
  const auth = await requireAdminMutation(request,{strictProvenance:true});
  if (auth.response || !auth.user) return auth.response ?? unauthorizedAdminResponse();
  const id = await articleId(params);
  if (!id) return reply({error:"Neplatné ID článku."},400);
  try {
    const body = await request.json() as {action?: unknown; reviewId?: unknown};
    if (body.action === "create") {
      const review = await createArticleAuthorization(id);
      return review ? reply(review,201) : reply({error:"Odkaz možno vytvoriť iba pre aktuálny uložený koncept."},409);
    }
    if (body.action === "revoke" && typeof body.reviewId === "number" && Number.isSafeInteger(body.reviewId)) {
      return await revokeArticleAuthorization(id,body.reviewId) ? reply({ok:true}) : reply({error:"Odkaz už nie je aktívny."},409);
    }
    return reply({error:"Neplatná požiadavka."},400);
  } catch { return reply({error:"Autorizáciu sa nepodarilo spracovať."},503); }
}
