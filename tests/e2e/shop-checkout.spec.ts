import { expect, test } from "@playwright/test";

/**
 * E-shop E2E prepared for launch. While PSIPEDIA_PUBLIC_SHOP is closed the
 * shop answers 404; set E2E_SHOP_OPEN=1 against a gated preview to run the
 * full guest-checkout flow. No real payment is ever submitted.
 */
const shopOpen = process.env.E2E_SHOP_OPEN === "1";

test.describe("Psipedia e-shop", () => {
  test("gate closed: shop and checkout quote are 404", async ({ page, request }) => {
    test.skip(shopOpen, "gate open preview");
    const response = await page.goto("/obchod");
    expect(response?.status()).toBe(404);
    const quote = await request.post("/api/obchod/checkout-quote", { data: { items: [] } });
    expect(quote.status()).toBe(404);
  });

  test("guest checkout, invalid coupon and unavailable variant", async ({ page }) => {
    test.skip(!shopOpen, "needs gated preview with PSIPEDIA_PUBLIC_SHOP=1");
    await page.goto("/obchod");
    await expect(page.getByRole("heading", { name: /obchod/i })).toBeVisible();
    // Invalid coupon must be rejected server-side, never silently discounted.
    const badCoupon = await page.request.post("/api/obchod/checkout-quote", {
      data: {
        items: [
          { slug: "printify-000000000000000000000000", variant: "M", quantity: 1, priceCents: 1 },
        ],
        couponCode: "NEPLATNY",
        country: "SK",
        shippingMethodId: "sk-kurier",
      },
    });
    expect([404, 422]).toContain(badCoupon.status());
    await page.goto("/obchod/pokladna");
    await expect(page.getByLabel(/súhlasím s obchodnými podmienkami/i)).toBeVisible();
  });

  test("mobile viewport has no horizontal overflow", async ({ page }) => {
    test.skip(!shopOpen, "needs gated preview");
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/obchod");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
  });

  test("analytics does not fire before cookie consent", async ({ page }) => {
    const analytics: string[] = [];
    page.on("request", (request) => {
      if (/google-analytics|googletagmanager/.test(request.url())) analytics.push(request.url());
    });
    await page.goto("/");
    await page.waitForTimeout(1000);
    expect(analytics).toEqual([]);
  });
});
