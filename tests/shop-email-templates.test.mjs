import test from "node:test";
import assert from "node:assert/strict";
import {
  SHOP_EMAIL_SAMPLE,
  SHOP_EMAIL_TEMPLATES,
  formatEmailEur,
  renderShopEmailPreview,
  sampleOrderTotalCents,
} from "../lib/shop-email-templates.ts";

test("templates cover confirmation, shipped and return", () => {
  assert.deepEqual(
    SHOP_EMAIL_TEMPLATES.map((t) => t.id),
    ["order-confirmation", "order-shipped", "order-return"],
  );
});

test("preview uses sample data and Slovak totals", () => {
  const confirmation = renderShopEmailPreview(SHOP_EMAIL_TEMPLATES[0], SHOP_EMAIL_SAMPLE);
  assert.match(confirmation.subject, /UKAZKA-0001/);
  assert.match(confirmation.body, /Jana Ukážková/);
  assert.match(confirmation.body, /Tričko „Jazvečík“/);
  assert.equal(sampleOrderTotalCents(SHOP_EMAIL_SAMPLE), 4479);
  assert.match(confirmation.body, /Celkom: 44,79 €/);
  assert.equal(formatEmailEur(499), "4,99 €");
});

test("every template keeps seller placeholders, invents no seller data", () => {
  for (const template of SHOP_EMAIL_TEMPLATES) {
    const preview = renderShopEmailPreview(template, SHOP_EMAIL_SAMPLE);
    assert.match(preview.body, /\[DOPLNIŤ: obchodné meno a sídlo\]/);
    assert.doesNotMatch(preview.body, /IČO: \d/);
  }
});

test("shipped template carries tracking, return template carries deadline placeholder", () => {
  const shipped = renderShopEmailPreview(SHOP_EMAIL_TEMPLATES[1], SHOP_EMAIL_SAMPLE);
  assert.match(shipped.body, /Sledovanie zásielky:/);
  const returned = renderShopEmailPreview(SHOP_EMAIL_TEMPLATES[2], SHOP_EMAIL_SAMPLE);
  assert.match(returned.body, /Lehota a podmienky vrátenia: \[DOPLNIŤ/);
});
