import { env } from "cloudflare:workers";
import { catalog, hasPublished } from "./editorial";
export function database() {
  return (env as unknown as { DB: D1Database }).DB;
}
export async function published(slug?: string) {
  try {
    return (await catalog(database(), false, slug)).map((x) => x.content);
  } catch {
    console.error("trainer_catalog_unavailable");
    return [];
  }
}
export async function trainerAvailable() {
  try {
    return await hasPublished(database());
  } catch {
    return false;
  }
}
export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}
export async function body(request: Request, limit = 500000) {
  if (
    !request.headers.get("content-type")?.toLowerCase().startsWith("application/json") ||
    !request.body
  )
    return null;
  const reader = request.body.getReader(),
    decoder = new TextDecoder();
  let size = 0,
    text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode()) as unknown;
  } catch {
    return null;
  }
}
