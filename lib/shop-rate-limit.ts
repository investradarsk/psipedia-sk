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

export const SHOP_RATE_LIMIT_MAX_BUCKETS = 10_000;
export class FixedWindowRateLimiter {
  private buckets = new Map<string, { count: number; resetAt: number }>();
  private maxBuckets: number;
  constructor(maxBuckets = SHOP_RATE_LIMIT_MAX_BUCKETS) {
    this.maxBuckets = maxBuckets;
  }
  check(
    kind: ShopRateLimitKind,
    key: string,
    now = Date.now(),
  ): { allowed: boolean; retryAfterMs: number } {
    const { limit, windowMs } = SHOP_RATE_LIMITS[kind];
    // Bound memory in a long-lived isolate: keys are caller-controlled
    // (client IP), so cap the key length and the number of buckets.
    // Expired buckets go first; beyond that the oldest bucket is evicted,
    // which at worst restarts one fixed window early.
    const id = `${kind}:${key.slice(0, 128)}`;
    if (!this.buckets.has(id) && this.buckets.size >= this.maxBuckets) {
      for (const [bucketId, bucket] of this.buckets)
        if (bucket.resetAt <= now) this.buckets.delete(bucketId);
      while (this.buckets.size >= this.maxBuckets) {
        const oldest = this.buckets.keys().next().value;
        if (oldest === undefined) break;
        this.buckets.delete(oldest);
      }
    }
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
