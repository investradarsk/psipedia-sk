import {
  isPublicShopGateOpen,
  readPublicShopCatalog,
  readPublicShopShippingSettings,
} from "@/lib/shop-public-server";
import { priceServerCheckout } from "@/lib/shop-server-checkout";
import { FixedWindowRateLimiter } from "@/lib/shop-rate-limit";

export const dynamic = "force-dynamic";
const limiter = new FixedWindowRateLimiter();

/**
 * Server-authoritative checkout quote. 404 while the gate is closed.
 * Client-sent prices/totals are ignored; only slug/variant/quantity,
 * coupon code and shipping method id are read.
 */
export async function POST(request: Request) {
  if (!isPublicShopGateOpen()) return new Response(null, { status: 404 });
  const key = request.headers.get("cf-connecting-ip") ?? "unknown";
  const rate = limiter.check("checkoutQuote", key);
  if (!rate.allowed)
    return Response.json(
      { error: "Príliš veľa požiadaviek." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rate.retryAfterMs / 1000)) } },
    );
  const raw = await request.text();
  if (raw.length > 20000)
    return Response.json({ error: "Požiadavka je príliš veľká." }, { status: 413 });
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
  } catch {
    return Response.json({ error: "Neplatná požiadavka." }, { status: 400 });
  }
  const [catalog, shippingSettings] = await Promise.all([
    readPublicShopCatalog(),
    readPublicShopShippingSettings(),
  ]);
  if (catalog.state !== "ready" || !shippingSettings)
    return Response.json({ error: "Katalóg je dočasne nedostupný." }, { status: 503 });
  const items = Array.isArray(body.items)
    ? body.items.map((item) => {
        const row = (item ?? {}) as Record<string, unknown>;
        return {
          slug: String(row.slug ?? ""),
          variant: String(row.variant ?? ""),
          quantity: typeof row.quantity === "number" ? row.quantity : Number.NaN,
        };
      })
    : [];
  const result = priceServerCheckout({
    catalogue: catalog.products,
    items,
    couponCode: typeof body.couponCode === "string" ? body.couponCode : undefined,
    shippingSettings,
    country: body.country === "CZ" ? "CZ" : "SK",
    shippingMethodId: String(body.shippingMethodId ?? ""),
  });
  if (!result.ok) return Response.json({ errors: result.errors }, { status: 422 });
  return Response.json({ quote: result.quote }, { headers: { "Cache-Control": "no-store" } });
}
