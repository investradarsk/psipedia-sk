import assert from "node:assert/strict";
import test from "node:test";
import config from "../next.config.ts";

test("Trnava shelter duplicate redirects once to the profile with adoptions", async () => {
  const redirects = await config.redirects();
  const source = "/organizacie/zdruzenie-na-ochranu-zvierat";
  const destination = "/organizacie/pomoc-zdruzenie-na-ochranu-zvierat-trnava";
  assert.deepEqual(
    redirects.filter((rule) => rule.source === source),
    [{ source, destination, permanent: true }],
  );
  assert.ok(!redirects.some((rule) => rule.source === destination));
});
