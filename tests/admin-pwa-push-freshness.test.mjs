import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

// Run the real dispatcher and real SQL, isolating the unrelated attention-feed
// bridge and Cloudflare binding. No production service or push endpoint is used.
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "cloudflare:workers") {
      return { url: "data:text/javascript,export const env={}", shortCircuit: true };
    }
    if (specifier === "@/lib/admin-notifications") {
      return {
        url: "data:text/javascript,export async function enqueueUncoveredAttentionAdminNotifications(){};export async function enqueueAdminNotificationEvent(){throw Error('unexpected enqueue')}",
        shortCircuit: true,
      };
    }
    // The real attention bridge is also exercised below. These domain helpers
    // are not involved in the seeded claim/review rows.
    const mocks = {
      "@/lib/adoption": "export const ADOPTION_STALE_DAYS=30",
      "@/lib/audit-identity":
        "export async function adminAuditActorRef(){throw Error('unexpected actor lookup')}",
      "@/lib/data-automation":
        "export function automationCanonicalAdminHref(){throw Error('unexpected automation lookup')}",
      "@/lib/data-automation-product-model":
        "export function automationProductCategoryForEntity(){throw Error('unexpected category lookup')}",
    };
    if (mocks[specifier]) {
      return {
        url: "data:text/javascript," + encodeURIComponent(mocks[specifier]),
        shortCircuit: true,
      };
    }
    if (specifier.startsWith("@/")) {
      return {
        url: new URL("../" + specifier.slice(2) + ".ts", import.meta.url).href,
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});
const { runAdminPushSweep, registerAdminPushSubscription } = await import("../lib/admin-push.ts");
const { enqueueUncoveredAttentionAdminNotifications } = await import(
  "../lib/admin-notifications.ts"
);
hooks.deregister();

const now = new Date("2026-12-19T22:00:00.000Z");
const before = (minutes) => new Date(now.getTime() - minutes * 60_000).toISOString();
const encode = (buffer) => Buffer.from(buffer).toString("base64url");

async function fixture(t) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  sqlite.exec(read("drizzle/0035_editorial_notification_outbox.sql"));
  sqlite.exec(read("drizzle/0054_admin_pwa_push_foundation.sql"));
  sqlite.exec(read("drizzle/0071_admin_universal_notifications.sql"));
  sqlite.exec(read("drizzle/0116_admin_automation_push.sql"));
  sqlite.exec(
    "CREATE TABLE article_feedback(id INTEGER, article_title TEXT, helpful INTEGER, status TEXT)",
  );
  for (const table of [
    "directory_profiles",
    "help_organizations",
    "managed_events",
    "adoption_dogs",
    "help_cases",
    "lost_found_dog_reports",
  ]) {
    sqlite.exec(`CREATE TABLE ${table}(id INTEGER, status TEXT)`);
  }
  const database = {
    prepare(sql) {
      const prepared = sqlite.prepare(sql);
      return {
        async first() {
          return prepared.get() ?? null;
        },
        async all() {
          return { results: prepared.all() };
        },
        bind(...args) {
          // D1 accepts positional values for ?1/?2. Node 22's SQLite API
          // treats these same numbered placeholders as named parameters.
          const numbered = [...sql.matchAll(/\?(\d+)/g)];
          const bindings = numbered.length
            ? [Object.fromEntries(numbered.map(([name, index]) => [name, args[Number(index) - 1]]))]
            : args;
          return {
            async run() {
              return { meta: { changes: Number(prepared.run(...bindings).changes) } };
            },
            async all() {
              return { results: prepared.all(...bindings) };
            },
            async first() {
              return prepared.get(...bindings) ?? null;
            },
          };
        },
      };
    },
  };
  const vapid = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  const recipient = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ]);
  const subscription = {
    endpoint: "https://push.invalid/test",
    p256dh: encode(await crypto.subtle.exportKey("raw", recipient.publicKey)),
    auth: encode(new Uint8Array(16)),
  };
  const bindings = {
    WEB_PUSH_ENABLED: "true",
    VAPID_SUBJECT: "mailto:test@example.invalid",
    VAPID_PUBLIC_KEY: encode(await crypto.subtle.exportKey("raw", vapid.publicKey)),
    VAPID_PRIVATE_KEY: (await crypto.subtle.exportKey("jwk", vapid.privateKey)).d,
  };
  await registerAdminPushSubscription("admin@example.invalid", subscription, {
    database,
    bindings,
    now: new Date(before(90 * 24 * 60)),
  });
  const calls = [];
  let respond = () => new Response(null, { status: 201 });
  const sweep = (at = now) =>
    runAdminPushSweep({
      database,
      bindings,
      now: at,
      fetchImpl: async (url, init) => {
        assert.equal(url, subscription.endpoint);
        calls.push(Number(init.headers.TTL));
        return respond();
      },
    });
  const addEvent = (id, age) =>
    sqlite
      .prepare(
        `INSERT INTO admin_notification_events
    (id,event_type,source_type,resource_type,resource_ref,actor_type,target_url,title,body,tag,dedupe_key,created_at)
    VALUES (?,'partner_account_registered','PARTNER_ACCOUNT_REGISTRATION','partner_account',?,'PARTNER','/admin','Partner','Registration',?,?,?)`,
      )
      .run(id, String(id), "partner-" + id, "registration-" + id, before(age));
  const addDelivery = (id, status, attempts, lastError = null) =>
    sqlite
      .prepare(
        `INSERT INTO admin_push_event_deliveries
    (event_id,subscription_id,status,attempts,last_error,created_at,updated_at)
    VALUES (?,1,?,?,?,?,?)`,
      )
      .run(id, status, attempts, lastError, before(1), before(1));
  const delivery = (id) =>
    sqlite
      .prepare(
        "SELECT status,attempts,last_error FROM admin_push_event_deliveries WHERE event_id=?",
      )
      .get(id);
  return {
    sqlite,
    database,
    bindings,
    subscription,
    calls,
    sweep,
    addEvent,
    addDelivery,
    delivery,
    setResponse: (fn) => {
      respond = fn;
    },
  };
}

test("old Partner events remain visible in history but never enqueue or retry, even after 30-day receipt cleanup", async (t) => {
  const f = await fixture(t);
  f.addEvent(1, 45 * 24 * 60); // the exact historic replay defect: no delivery receipt
  f.addEvent(2, 60);
  f.addDelivery(2, "failed", 1, "push_503"); // freshly recreated delivery, old original event
  f.addEvent(3, 5);
  f.addEvent(4, 40 * 24 * 60);
  f.addDelivery(4, "sent", 1);
  f.sqlite.exec(
    `UPDATE admin_push_event_deliveries SET updated_at='${before(31 * 24 * 60)}' WHERE event_id=4`,
  );
  f.addEvent(5, 14);
  f.addEvent(6, 15);
  f.addEvent(7, -1); // future timestamps are not yet eligible
  await f.sweep();
  await f.sweep();
  assert.deepEqual(f.calls, [60, 300]);
  assert.equal(f.delivery(1), undefined);
  assert.equal(f.delivery(2).status, "dead");
  assert.equal(f.delivery(2).last_error, "event_expired");
  assert.equal(f.delivery(3).status, "sent");
  assert.equal(f.delivery(3).attempts, 1);
  assert.equal(f.delivery(4).status, "sent");
  assert.equal(f.delivery(6), undefined);
  assert.equal(f.delivery(7), undefined);
  assert.equal(
    f.sqlite.prepare("SELECT COUNT(*) count FROM admin_notification_events").get().count,
    7,
  );
});

test("overlapping cron sweeps claim an event once; explicit 503 is retryable, ambiguous transport failure is not", async (t) => {
  const f = await fixture(t);
  f.addEvent(1, 1);
  await Promise.all([f.sweep(), f.sweep()]);
  assert.equal(f.calls.length, 1);
  assert.equal(f.delivery(1).attempts, 1);
  f.addEvent(2, 1);
  f.setResponse(() => new Response(null, { status: 503 }));
  await f.sweep();
  assert.equal(f.delivery(2).status, "failed");
  f.setResponse(() => new Response(null, { status: 201 }));
  await f.sweep();
  assert.equal(f.delivery(2).status, "sent");
  assert.equal(f.delivery(2).attempts, 2);
  f.addEvent(3, 1);
  f.setResponse(() => {
    throw Error("connection interrupted");
  });
  await f.sweep();
  await f.sweep();
  assert.equal(f.delivery(3).status, "dead");
  assert.equal(f.delivery(3).attempts, 1);
  assert.equal(f.calls.length, 4);
});

test("legacy editorial outbox obeys the original notification age, not delivery creation time", async (t) => {
  const f = await fixture(t);
  for (const [id, age] of [
    [1, 100],
    [2, 5],
  ]) {
    f.sqlite.prepare("INSERT INTO article_feedback VALUES (?, 'Article', 0, 'new')").run(id);
    f.sqlite
      .prepare(
        "INSERT INTO editorial_notifications(id,resource_type,resource_id,notification_type,created_at,updated_at) VALUES (?,'article_feedback',?,'new',?,?)",
      )
      .run(id, id, before(age), before(1));
    f.sqlite
      .prepare(
        "INSERT INTO admin_push_deliveries(notification_id,subscription_id,status,created_at,updated_at) VALUES (?,1,'pending',?,?)",
      )
      .run(id, before(1), before(1));
  }
  await f.sweep();
  const status = (id) =>
    f.sqlite.prepare("SELECT status FROM admin_push_deliveries WHERE notification_id=?").get(id)
      .status;
  assert.equal(status(1), "dead");
  assert.equal(status(2), "sent");
  assert.deepEqual(f.calls, [300]);
});

test("resubscribing does not deliver events from before the device was re-enabled", async (t) => {
  const f = await fixture(t);
  f.sqlite.exec("UPDATE admin_push_subscriptions SET enabled=0");
  f.addEvent(1, 5);
  f.addDelivery(1, "pending", 0);
  await registerAdminPushSubscription("admin@example.invalid", f.subscription, {
    database: f.database,
    bindings: f.bindings,
    now: new Date(before(2)),
  });
  f.addEvent(2, 1);
  await f.sweep();
  assert.deepEqual(f.calls, [300]);
  assert.equal(f.delivery(2).status, "sent");
});

test("the recovery bridge uses the same durable key as live intake, including older aliases", async (t) => {
  const f = await fixture(t);
  f.sqlite.exec(`
    CREATE TABLE moderation_submissions(id TEXT, resource_type TEXT, operation TEXT, status TEXT, submitter_type TEXT, submitter_ref TEXT, created_at TEXT);
    ALTER TABLE adoption_dogs ADD COLUMN name TEXT;
    ALTER TABLE adoption_dogs ADD COLUMN last_verified_at TEXT;
    ALTER TABLE adoption_dogs ADD COLUMN created_at TEXT;
    CREATE TABLE partner_commercial_agreements(id TEXT, agreement_type TEXT, end_at TEXT, status TEXT);
    ALTER TABLE directory_profiles ADD COLUMN name TEXT;
    ALTER TABLE help_organizations ADD COLUMN name TEXT;
    CREATE TABLE profile_reviews(id INTEGER, resource_id TEXT, status TEXT, created_at TEXT);
    CREATE TABLE partner_resources(id TEXT, directory_profile_id INTEGER, help_organization_id INTEGER);
    CREATE TABLE partner_claims(id TEXT, resource_id TEXT, status TEXT, created_at TEXT);
    CREATE TABLE partner_new_profile_metadata(submission_id TEXT);
    CREATE TABLE partner_profile_change_metadata(submission_id TEXT);
    CREATE TABLE partner_event_submission_metadata(submission_id TEXT);
    UPDATE admin_notification_runtime SET rollout_started_at='${before(60)}';
    INSERT INTO partner_resources VALUES ('r',1,NULL);
    INSERT INTO directory_profiles VALUES (1,'published','Test profile');
  `);
  const seed = (id, key) => {
    f.addEvent(id, 1);
    f.sqlite.prepare("UPDATE admin_notification_events SET dedupe_key=? WHERE id=?").run(key, id);
  };
  seed(1, "profile-review/1");
  seed(2, "review/submitted/2");
  seed(3, "partner-claim/one");
  seed(4, "partner/claim/two");
  for (const id of [1, 2, 3])
    f.sqlite
      .prepare("INSERT INTO profile_reviews VALUES (?,'r','PENDING_REVIEW',?)")
      .run(id, before(1));
  for (const id of ["one", "two", "three"])
    f.sqlite.prepare("INSERT INTO partner_claims VALUES (?,'r','PENDING',?)").run(id, before(1));
  await enqueueUncoveredAttentionAdminNotifications(f.database, now);
  await enqueueUncoveredAttentionAdminNotifications(f.database, now);
  const keys = f.sqlite
    .prepare("SELECT dedupe_key FROM admin_notification_events ORDER BY id")
    .all()
    .map((row) => row.dedupe_key);
  assert.deepEqual(keys, [
    "profile-review/1",
    "review/submitted/2",
    "partner-claim/one",
    "partner/claim/two",
    "profile-review/3",
    "partner-claim/three",
  ]);
});
