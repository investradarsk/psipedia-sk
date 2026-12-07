import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("Facebook publish notifications open the existing Admin page", () => {
  const publisher = read("lib/facebook-image-publisher.ts");
  for (const eventType of ["facebook_image_published", "facebook_image_failed"]) {
    const event = publisher.split(`eventType:"${eventType}"`)[1]?.split("dedupeKey:")[0];
    assert.ok(event, `Missing notification for ${eventType}`);
    assert.match(event, /targetUrl:"\/admin\/facebook-obrazky"/);
  }
  assert.doesNotMatch(publisher, /targetUrl:"\/admin\/facebook-images"/);
  assert.match(read("app/admin/facebook-obrazky/page.tsx"), /function FacebookImagesPage/);
});

test("old Facebook notifications redirect to the current Admin page", () => {
  assert.match(read("app/admin/facebook-images/page.tsx"), /redirect\("\/admin\/facebook-obrazky"\)/);
});
