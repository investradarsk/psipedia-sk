# Psipedia Admin – Printify merchant catalogue

The private route `/admin/eshop` reads the Printify merchant catalogue on the server after the existing Admin authentication check. There are no public storefront routes, database changes, product mutations, webhooks, orders, production or Stripe calls.

## Setup

1. In the Psipedia Printify account, generate a separate personal access token in the account's Connections settings. Select **shops.read** and **products.read** only. The token must not be sent over chat, email, GitHub, browser console, or placed in source code.
2. In the production Worker **psipedia-sk**, add a Cloudflare Worker secret named `PRINTIFY_API_TOKEN`. Enter the token into the secret field directly and store it as a secret, not a plaintext variable.
3. If more than one Printify shop is accessible, set the Worker variable `PRINTIFY_SHOP_ID` to the verified shop ID listed in Admin. An explicitly configured ID must belong to the authenticated merchant.
4. Optionally add `PRINTIFY_PRICE_CURRENCY` (EUR/USD/GBP/CZK/PLN) **only after verifying the configured merchant catalogue currency**. Until then, Printify's integer price and cost values are marked as currency unverified. This binding describes the **catalogue amounts**, not the account's billing currency. Do not change USD to EUR merely because of a billing preference.
5. Refresh `/admin/eshop` and confirm Connected status, exact shop and products. Variant availability, enabled status and images come from Printify; the app does not infer inventory or public publication status from missing fields.

The token remains in the Worker secret binding. The integration uses a fixed first-party API origin with redirects disabled, bounded pagination and a timeout; up to 250 products are supported in this initial private preview. It never follows returned pagination URLs or displays raw provider error bodies or token values. Invalid or incomplete results show a status instead of fabricated products. Prices do not include shipping or tax validation; this is not a checkout.

See [Printify API Reference](https://developers.printify.com/) for the current access scopes, GET shops and products APIs, and token rotation. Revoke the token in Printify and delete the Worker secret if this integration is no longer needed. For the future ordering flow, design explicit final SKU and valid personalization payload generation, cost/delivery checks, approved merchant billing and payment/fulfillment safeguards separately.

## Informational EUR estimate

When the verified catalogue currency is USD, the authenticated Admin page attempts a public GET to the [ECB daily XML reference rates](https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml), without the Printify token or any user credentials. EUR figures divide the original USD amount by USD per EUR; original amounts remain visible. Missing, malformed, future or older-than-seven-day rates are not used; a seven-day limit accommodates weekends and TARGET closing days. The source date and reference rate are shown. The [ECB reference rates](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html) are informational, so these numbers must not be used for checkout, settlement, taxes or supplier billing. No customer prices, order or supplier settings change.
