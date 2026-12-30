import { PUBLIC_CART_MAX_ITEMS, PUBLIC_CART_MAX_QUANTITY } from "@/lib/shop-public-cart";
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
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    !Array.isArray(body.items) ||
    !body.items.length ||
    body.items.length > PUBLIC_CART_MAX_ITEMS ||
    body.items.some(
      (row) =>
        !row ||
        typeof row !== "object" ||
        typeof row.slug !== "string" ||
        row.slug.length > 80 ||
        typeof row.variant !== "string" ||
        row.variant.length > 100 ||
        !Number.isSafeInteger(row.quantity) ||
        row.quantity < 1 ||
        row.quantity > PUBLIC_CART_MAX_QUANTITY,
    ) ||
    (body.country !== "SK" && body.country !== "CZ") ||
    typeof body.shippingMethodId !== "string" ||
    !body.shippingMethodId.trim() ||
    body.shippingMethodId.length > 64 ||
    (body.couponCode !== undefined &&
      (typeof body.couponCode !== "string" || body.couponCode.length > 32))
  )
    return Response.json({ error: "Neplatná požiadavka." }, { status: 422 });
  try {
    const [catalog, shippingSettings] = await Promise.all([
      readPublicShopCatalog(),
      readPublicShopShippingSettings(),
    ]);
    if (catalog.state !== "ready" || !shippingSettings)
      return Response.json({ error: "Katalóg je dočasne nedostupný." }, { status: 503 });
    const items = body.items.map(({ slug, variant, quantity }) => ({ slug, variant, quantity }));
    const result = priceServerCheckout({
      catalogue: catalog.products,
      items,
      couponCode: body.couponCode,
      shippingSettings,
      country: body.country,
      shippingMethodId: body.shippingMethodId,
    });
    if (!result.ok) return Response.json({ errors: result.errors }, { status: 422 });
    return Response.json({ quote: result.quote }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Overenie ceny je dočasne nedostupné." }, { status: 503 });
  }
}
