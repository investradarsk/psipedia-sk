import { getAdminApiUser, unauthorizedAdminResponse } from "@/lib/admin-auth";
import { env } from "cloudflare:workers";
import { readPrintfulTemplatePhotoArea } from "@/lib/shop-printful-photo-area";
import type { PrintfulBindings } from "@/lib/printful-catalog";
export const dynamic = "force-dynamic";
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getAdminApiUser())) return unauthorizedAdminResponse();
  const { id } = await params;
  const variant = new URL(request.url).searchParams.get("variant") ?? "";
  const result = await readPrintfulTemplatePhotoArea(
    env as unknown as PrintfulBindings,
    id,
    /^\d+$/.test(variant) ? Number(variant) : 0,
  );
  return Response.json(result, {
    status:
      result.status === "connected"
        ? 200
        : result.status === "not_found"
          ? 404
          : result.status === "unauthorized"
            ? 403
            : result.status === "unverified"
              ? 422
              : result.status === "rate_limited"
                ? 429
                : 503,
    headers: { "Cache-Control": "private, no-store" },
  });
}
