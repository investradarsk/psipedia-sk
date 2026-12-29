import { getAdminApiUser, unauthorizedAdminResponse } from "@/lib/admin-auth";
import { env } from "cloudflare:workers";
import { readPrintifyPhotoArea } from "@/lib/shop-printify-photo-area";
import type { PrintifyBindings } from "@/lib/printify-catalog";
export const dynamic = "force-dynamic";
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getAdminApiUser())) return unauthorizedAdminResponse();
  const { id } = await params;
  const variant = new URL(request.url).searchParams.get("variant") ?? "";
  const result = await readPrintifyPhotoArea(
    env as unknown as PrintifyBindings,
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
