import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { env } from "cloudflare:workers";
import { POST } from "../app/api/analytics/pageview/route.ts";
import { POST as POST_ACTION } from "../app/api/analytics/action/route.ts";

const url = "https://psipedia.sk/api/analytics/pageview";
const browser = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36";

function request(body = { path: "/" }, overrides = {}) {
  return new Request(url, {
    method: "POST",
    headers: {
      origin: "https://psipedia.sk",
      "content-type": "application/json",
      "sec-fetch-site": "same-origin",
      "user-agent": browser,
      ...overrides,
    },
    body: JSON.stringify(body),
  });
}

test("analytics feature is opt-in to deploy and does no writes while disabled", async () => {
  env.SITE_ANALYTICS_ENABLED = "false";
  assert.equal((await POST(request())).status, 204);
});

test("only a public page path and an optional fixed channel are admissible, never personal metadata", async () => {
  env.SITE_ANALYTICS_ENABLED = "true";
  for (const body of [
    { path: "/admin" },
    { path: "/api/articles/read" },
    { path: "/?email=private" },
    { path: "/", visitorToken: randomUUID() },
    { path: "/", source: "facebook" },
    { path: "/", entryChannel: "https://example.test/secret?private=value" },
    { path: "/", entryChannel: null },
    { path: "/", entryChannel: "Facebook" },
    { path: "/", device: "mobile" },
    { path: "/", referrer: "https://other.site/secret" },
    { path: "/", ip: "198.51.100.1" },
    { path: "/", sessionToken: "abc" },
    {},
  ]) {
    assert.equal((await POST(request(body))).status, 400, JSON.stringify(body));
  }
});

test("cross-origin requests and crawlers are rejected without storing visitor data", async () => {
  env.SITE_ANALYTICS_ENABLED = "true";
  const foreign = await POST(request({ path: "/" }, { origin: "https://evil.example" }));
  assert.equal(foreign.status, 403);
  assert.equal(foreign.headers.get("cache-control"), "private, no-store");
  assert.equal((await POST(request({ path: "/" }, { "user-agent": "Googlebot/2.1" }))).status, 204);
});

test("internal traffic cookie prevents first-party pageview writes", async () => {
  env.SITE_ANALYTICS_ENABLED = "true";
  for (const cookie of [
    "psipedia_internal=1",
    "other=ok; psipedia_internal=1; another=2",
  ]) {
    const response = await POST(request({ path: "/novinky" }, { cookie }));
    assert.equal(response.status, 204);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }
  // An unset or disabled exclusion still reaches the writer (no test D1 configured).
  assert.equal((await POST(request({ path: "/novinky" }, { cookie: "psipedia_internal=0" }))).status, 503);
});

test("valid pathname reaches aggregate writer; missing D1 returns an unavailable state", async () => {
  env.SITE_ANALYTICS_ENABLED = "true";
  assert.equal((await POST(request({ path: "/" }))).status, 503);
  assert.equal((await POST(request({ path: "/plemena/labradorsky-retriever" }))).status, 503);
});

test("sitewide analytics excludes user identity and raw source metadata from storage", async () => {
  const api = await readFile(
    new URL("../app/api/analytics/pageview/route.ts", import.meta.url), "utf8",
  );
  const writer = await readFile(
    new URL("../lib/site-analytics.ts", import.meta.url), "utf8",
  );
  const tracker = await readFile(
    new URL("../components/site-analytics-tracker.tsx", import.meta.url), "utf8",
  );

  assert.match(api, /recordSitePageView\(\{ path, database: bindings\.DB, now \}\)/);
  assert.doesNotMatch(api, /cf-connecting-ip|deriveRateLimitKey|PROFILE_VISIT_TOKEN|PII_HASH_KEY/);
  assert.doesNotMatch(writer, /deriveRateLimitKey|localStorage|session_hash|visitor_hash|INSERT INTO security_rate_limits/);
  assert.doesNotMatch(tracker, /localStorage|sessionStorage|visitorToken|sessionToken/);
  assert.match(tracker, /JSON\.stringify\(\{ path: pathname \}\)/);
});

test("entry channel feature is opt-in and its failure never rolls back the base counters", async () => {
  const previous = { data: env.DB, enabled: env.SITE_ANALYTICS_ATTRIBUTION_ENABLED };
  let baseWrites = 0;
  let channelWrites = 0;
  let stored;
  env.DB = {
    prepare(sql) {
      return {
        bind(...args) {
          this.args = args;
          return this;
        },
        async run() {
          assert.match(sql, /INSERT INTO site_analytics_entry_channels_hourly/);
          channelWrites++;
          stored = this.args;
          throw new Error("not migrated yet");
        },
      };
    },
    async batch(statements) {
      baseWrites++;
      assert.equal(statements.length, 2);
    },
  };
  try {
    env.SITE_ANALYTICS_ENABLED = "true";
    env.SITE_ANALYTICS_ATTRIBUTION_ENABLED = "false";
    assert.equal((await POST(request({ path: "/", entryChannel: "facebook" }))).status, 204);
    assert.equal(channelWrites, 0);
    env.SITE_ANALYTICS_ATTRIBUTION_ENABLED = "true";
    assert.equal((await POST(request({ path: "/", entryChannel: "facebook" }))).status, 204);
    assert.equal(channelWrites, 1);
    assert.deepEqual(stored.slice(1), ["/", "facebook"]);
    assert.equal((await POST(request({ path: "/" }))).status, 204);
    assert.equal(channelWrites, 1);
    assert.equal(baseWrites, 3);
  } finally {
    if (previous.data === undefined) delete env.DB;
    else env.DB = previous.data;
    if (previous.enabled === undefined) delete env.SITE_ANALYTICS_ATTRIBUTION_ENABLED;
    else env.SITE_ANALYTICS_ATTRIBUTION_ENABLED = previous.enabled;
  }
});

test("click API is independently opt-in and accepts neither target URLs nor unrelated data", async () => {
  const previous = { data: env.DB, enabled: env.SITE_ANALYTICS_ACTIONS_ENABLED };
  const path = "/podujatia/psi-den";
  const valid = { path, action: "event-registration" };
  let saved;
  let writes = 0;
  env.DB = {
    prepare(sql) {
      assert.match(sql, /INSERT INTO site_analytics_actions_hourly/);
      return {
        bind(...args) { saved = args; return this; },
        async run() { writes++; },
      };
    },
  };
  try {
    env.SITE_ANALYTICS_ENABLED = "true";
    env.SITE_ANALYTICS_ACTIONS_ENABLED = "false";
    assert.equal((await POST_ACTION(request(valid))).status, 204);
    assert.equal(writes, 0);
    env.SITE_ANALYTICS_ACTIONS_ENABLED = "true";
    assert.equal((await POST_ACTION(request(valid, { origin: "https://unrelated.test" }))).status, 403);
    assert.equal((await POST_ACTION(request(valid, { cookie: "psipedia_internal=1" }))).status, 204);
    assert.equal((await POST_ACTION(request(valid, { "user-agent": "Googlebot/2.1" }))).status, 204);
    assert.equal((await POST_ACTION(request({ ...valid, target: "https://other.example/secret" }))).status, 400);
    assert.equal((await POST_ACTION(request({ ...valid, action: "actual-purchase" }))).status, 400);
    assert.equal((await POST_ACTION(request({ ...valid, path: "/" }))).status, 400);
    assert.equal((await POST_ACTION(request({ ...valid, path: "/admin" }))).status, 400);
    assert.equal(writes, 0);
    assert.equal((await POST_ACTION(request(valid))).status, 204);
    assert.equal(writes, 1);
    assert.equal(saved.length, 3);
    assert.deepEqual(saved.slice(1), [path, "event-registration"]);
  } finally {
    if (previous.data === undefined) delete env.DB;
    else env.DB = previous.data;
    if (previous.enabled === undefined) delete env.SITE_ANALYTICS_ACTIONS_ENABLED;
    else env.SITE_ANALYTICS_ACTIONS_ENABLED = previous.enabled;
  }
});
