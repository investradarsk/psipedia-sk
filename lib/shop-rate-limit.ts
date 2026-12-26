/**
 * Fixed-window rate limit for public shop endpoints (checkout quote,
 * coupon check, share preview). In-memory per isolate: a first line of
 * defence; a shared store (KV/Durable Object) replaces it at launch.
 */
export const SHOP_RATE_LIMITS = {
  checkoutQuote: { limit: 30, windowMs: 60_000 },
  couponCheck: { limit: 20, windowMs: 60_000 },
  sharePreview: { limit: 60, windowMs: 60_000 },
} as const;
export type ShopRateLimitKind = keyof typeof SHOP_RATE_LIMITS;

export class FixedWindowRateLimiter {
  private buckets = new Map<string, { count: number; resetAt: number }>();
  check(
    kind: ShopRateLimitKind,
    key: string,
    now = Date.now(),
  ): { allowed: boolean; retryAfterMs: number } {
    const { limit, windowMs } = SHOP_RATE_LIMITS[kind];
    const id = `${kind}:${key}`;
    const bucket = this.buckets.get(id);
    if (!bucket || bucket.resetAt <= now) {
      this.buckets.set(id, { count: 1, resetAt: now + windowMs });
      return { allowed: true, retryAfterMs: 0 };
    }
    if (bucket.count >= limit) return { allowed: false, retryAfterMs: bucket.resetAt - now };
    bucket.count += 1;
    return { allowed: true, retryAfterMs: 0 };
  }
}
