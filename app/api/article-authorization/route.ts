import { authorizationHeaders, validAuthorizationToken, readArticleAuthorization, respondToArticleAuthorization } from "@/lib/article-authorization";

export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) => Response.json(data, {status,headers:authorizationHeaders});
export async function POST(request: Request) {
  // JSON only, exact same-origin browser request. No token in URL, logs or cookies.
  if (request.headers.get("origin") !== new URL(request.url).origin ||
      request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
    return reply({error:"Neplatná požiadavka."},403);
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > 32000) return reply({error:"Príliš dlhá požiadavka."},413);
  let body: {token?:unknown; action?:unknown; feedback?:unknown};
  try {
    // Limit streamed requests even if Content-Length is absent.
    const reader = request.body?.getReader();
    if (!reader) return reply({error:"Neplatná požiadavka."},400);
    const decoder = new TextDecoder();
    let raw = "", bytes = 0;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > 32000) { await reader.cancel(); return reply({error:"Príliš dlhá požiadavka."},413); }
      raw += decoder.decode(chunk.value,{stream:true});
    }
    body = JSON.parse(raw + decoder.decode());
    if (!body || typeof body !== "object") throw new Error();
  } catch { return reply({error:"Neplatná požiadavka."},400); }
  if (!validAuthorizationToken(body.token)) return reply({error:"Odkaz už nie je platný."},404);
  try {
    if (body.action === "read") {
      const review = await readArticleAuthorization(body.token);
      return review ? reply(review) : reply({error:"Odkaz už nie je platný alebo sa článok zmenil. Požiadajte redakciu o nový odkaz."},404);
    }
    if (body.action !== "approved" && body.action !== "changes_requested") return reply({error:"Neplatná voľba."},400);
    const feedback = typeof body.feedback === "string" ? body.feedback.trim() : "";
    if (feedback.length > 5000 || (body.action === "changes_requested" && !feedback)) return reply({error:"Doplňte pripomienky (najviac 5 000 znakov)."},400);
    return await respondToArticleAuthorization(body.token,body.action,feedback)
      ? reply({ok:true,status:body.action})
      : reply({error:"Odkaz už nie je aktívny alebo sa článok zmenil."},409);
  } catch { return reply({error:"Autorizácia momentálne nie je dostupná."},503); }
}
