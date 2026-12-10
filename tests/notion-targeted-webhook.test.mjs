import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import ts from "typescript";
import { runInNewContext } from "node:vm";
import { enqueueNotionWebhook, runNotionWebhookInboxSweep } from "../lib/notion-webhook-inbox.ts";
import {
  verifyNotionWebhook, metadataOnlyChange, sameSource, notionWebhookBotAuthors, UUID, EVENT_TYPES,
} from "../lib/notion-webhook-contract.ts";
import {
  sameNotionProperty, selectiveNotionProperties,
} from "../lib/notion-selective-property-patch.ts";

const text = value => ({ rich_text: value ? [{ type: "text", text: { content: value } }] : [] });
const remoteText = value => ({ rich_text: value ? [{ type: "text", plain_text: value }] : [] });

test("Notion HMAC signs the exact raw body, rejects altered bytes and missing signatures", async () => {
  const body = '{"type":"page.properties_updated","entity":{"id":"00000000-0000-0000-0000-000000000001","type":"page"}}';
  const secret = "secret_example_test_only";
  const signed = "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
  assert.equal(await verifyNotionWebhook(body, signed, secret), true);
  assert.equal(await verifyNotionWebhook(body + " ", signed, secret), false);
  assert.equal(await verifyNotionWebhook(body, signed, "wrong"), false);
  assert.equal(await verifyNotionWebhook(body, null, secret), false);
  assert.equal(await verifyNotionWebhook(body, "sha256=abc", secret), false);
});

test("metadata only echoes are ignored even for Notion opaque property IDs", () => {
  const page = { properties: {
    "Sync stav": { id: "abCD", select: { name: "Synchronizované" } },
    "Telefón": { id: "pqRS", phone_number: "0900" },
    "Posledný sync": { id: "last", date: { start: "2026-10-25" } },
  } };
  assert.equal(metadataOnlyChange({
    type: "page.properties_updated", data: { updated_properties: ["abCD", "last"] },
  }, page), true);
  assert.equal(metadataOnlyChange({
    type: "page.properties_updated", data: { updated_properties: ["pqRS"] },
  }, page), false);
  assert.equal(metadataOnlyChange({
    type: "page.properties_updated", data: { updated_properties: ["unknown"] },
  }, page), false);
  assert.equal(metadataOnlyChange({ type: "page.content_updated" }, page), false);
  assert.equal(metadataOnlyChange({ type: "page.properties_updated",
    data: { updated_properties: ["Dátum publikácie"] } }, page), false);
  assert.equal(sameSource("ABCD-1234", "abcd1234"), true);
  assert.equal(sameSource(undefined, "abcd1234"), false);
});

test("minimal PATCH contains the one changed phone, not other unchanged fields", () => {
  const remote = {
    "Názov": remoteText("Vet ABC"),
    "Telefón": { phone_number: "0900" },
    "Web": { url: "https://example.sk" },
    "Sync stav": { select: { name: "Synchronizované" } },
    "Sync hash": remoteText("oldhash"),
    "Posledný sync": { date: { start: "2026-10-24" } },
  };
  const desired = {
    "Názov": text("Vet ABC"), "Telefón": { phone_number: "0999" },
    "Web": { url: "https://example.sk" },
    "Sync stav": { select: { name: "Synchronizované" } },
    "Sync hash": text("newhash"),
    "Posledný sync": { date: { start: "2026-10-25" } },
  };
  const patch = selectiveNotionProperties(remote, desired);
  assert.deepEqual(Object.keys(patch).sort(), ["Telefón", "Sync hash", "Posledný sync"].sort());
  assert.equal(sameNotionProperty(remote["Názov"], desired["Názov"]), true);
});

test("no-op saves and metadata clock alone cause no Notion write", () => {
  const remote = { "Intro": remoteText("A"), "Posledný sync": { date: { start: "2026-10-24" } } };
  const desired = { "Intro": text("A"), "Posledný sync": { date: { start: "2026-10-25" } } };
  assert.equal(selectiveNotionProperties(remote, desired), null);
});

test("explicit empty value is a real change, omitted API property is not deletion", () => {
  assert.equal(sameNotionProperty(remoteText("ABC"), text("")), false);
  assert.deepEqual(selectiveNotionProperties({ "Intro": remoteText("ABC") }, { "Intro": text("") }), {
    "Intro": text(""),
  });
  assert.throws(
    () => selectiveNotionProperties({}, { "Intro": text("") }),
    /NOTION_PROPERTY_MISSING_IN_RESPONSE/,
  );
  assert.throws(() => selectiveNotionProperties({
    "Intro": { rich_text: Array.from({ length: 25 }, () => ({ plain_text: "x" })) },
  }, { "Intro": text("new") }), /NOTION_LONG_PROPERTY_REQUIRES_COMPLETE_READ/);
  assert.equal(sameNotionProperty({ multi_select: [{ name: "B" }, { name: "A" }] }, {
    multi_select: [{ name: "A" }, { name: "B" }],
  }), true);
});


test("Facebook Notion webhook targets one owned page and keeps full-sweep fallback", async () => {
  const code = await readFile(new URL("../lib/notion-facebook-images-sync.ts", import.meta.url), "utf8");
  assert.match(code, /targetPageId\?:string/);
  assert.match(code, /if\(targetPageId!==undefined\) \{/);
  assert.match(code, /FACEBOOK_TARGET_PAGE_INVALID/);
  assert.match(code, /FACEBOOK_TARGET_PAGE_OWNER_MISMATCH/);
  assert.match(code, /page\.archived \|\| page\.in_trash/);
  assert.match(code, /"\/pages\/"\+encodeURIComponent\(targetPageId\)/);
  assert.match(code, /if\(!targetPageId&&policy\.enabled\)/);
  assert.match(code, /if\(!targetPageId&&!policy\.enabled\)/);
  assert.match(code, /if\(current&&\(current\.status==="published"/);
  assert.match(code, /AND status IN \('draft','scheduled'\)/);
  // No new path grants owner publication consent or bypasses existing approval.
  const dispatched = await readFile(new URL("../lib/notion-webhook-dispatch.ts", import.meta.url), "utf8");
  assert.doesNotMatch(dispatched, /direct_publish_consent\s*=/);
});

test("durable Notion receipts deduplicate by event ID and store no values", async () => {
  const statements = [];
  const db = { prepare: sql => ({
    bind: (...args) => ({
      run: async () => { statements.push({sql, args}); return {success:true}; },
    }),
  }) };
  const event = { id: "aaaa1111-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    type: "page.properties_updated",
    entity: { id: "11111111-2222-4333-8444-555555555555", type: "page" },
    data: {updated_properties: ["Phone", "abc123"]},
  };
  await enqueueNotionWebhook(db, event, JSON.stringify(event));
  await enqueueNotionWebhook(db, event, JSON.stringify(event));
  assert.equal(statements.length, 2);
  assert.ok(statements.every(s => s.sql.includes("ON CONFLICT(event_key) DO NOTHING")));
  assert.equal(statements[0].args[0], statements[1].args[0]);
  assert.equal(statements[0].args[0], event.id);
  assert.deepEqual(JSON.parse(statements[0].args[3]), {version:2,properties:["Phone","abc123"],completeProperties:true,id:event.id});
  assert.equal(JSON.stringify(statements).includes("0900"), false);
});

test("inbox retries transient processing failures without silently dropping the event", async () => {
  const writes = [];
  let claimed = false;
  const db = { prepare: sql => ({
    bind: (...args) => ({
      first: async () => {
        if (!sql.includes("RETURNING event_key")) throw new Error("unexpected claim");
        if (claimed) return null;
        claimed = true;
        return { event_key: "evt", page_id: "11111111-2222-4333-8444-555555555555",
          event_type: "page.content_updated", changed_properties_json: "[]", attempts: 1 };
      },
      run: async () => { writes.push({sql, args}); },
    }),
  }) };
  const result = await runNotionWebhookInboxSweep({
    database: db, now: 1_800_000_000_000, process: async () => {
      throw new Error("simulated upstream outage");
    },
  });
  assert.deepEqual(result, {claimed: 1, done: 0, review: 0, retried: 1});
  assert.ok(writes.some(w => w.sql.includes("status='PENDING'")));
  assert.ok(writes.every(w => !w.sql.startsWith("UPDATE notion_webhook_inbox SET status='DONE'")));
  assert.ok(writes.every(w => !JSON.stringify(w).includes("simulated upstream outage")));
});

test("real SQLite inbox claims, processes and deduplicates signed page change", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(await readFile(new URL("../drizzle/0145_notion_webhook_inbox.sql", import.meta.url), "utf8"));
    // Minimal Cloudflare D1 adapter backed by real SQLite, not a mocked SQL response.
    const database = {
      prepare(sql) {
        const stmt = db.prepare(sql);
        return {
          bind(...params) {
            return {
              first: async () => stmt.get(...params) ?? null,
              run: async () => { const result=stmt.run(...params); return {success:true,meta:{changes:Number(result.changes)}}; },
            };
          },
        };
      },
    };
    const event = { id: "aaaa1111-bbbb-4ccc-8ddd-eeeeeeeeeeee",
      type: "page.properties_updated",
      entity: { id: "11111111-2222-4333-8444-555555555555", type: "page" },
      data: { updated_properties: ["phone-id"] },
    };
    await enqueueNotionWebhook(database, event, JSON.stringify(event));
    await enqueueNotionWebhook(database, event, JSON.stringify(event));
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM notion_webhook_inbox").get().n, 1);
    const processed = [];
    const summary = await runNotionWebhookInboxSweep({
      database, now: 1_800_000_000_000,
      process: async (e) => { processed.push(e); return "processed"; },
    });
    assert.deepEqual(summary, { claimed: 1, done: 1, review: 0, retried: 0 });
    assert.equal(processed.length, 1);
    assert.equal(processed[0].entity.id, event.entity.id);
    assert.equal(db.prepare("SELECT status FROM notion_webhook_inbox").get().status, "DONE");
    const again = await runNotionWebhookInboxSweep({
      database, now: 1_800_000_000_000,
      process: async () => { throw Error("duplicate delivery must not run"); },
    });
    assert.equal(again.claimed, 0);
  } finally { db.close(); }
});


test("remote deletion receipt survives staged migration and remains review-only", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(await readFile(new URL("../drizzle/0145_notion_webhook_inbox.sql", import.meta.url), "utf8"));
    const database = { prepare(sql) {
      const stmt = db.prepare(sql);
      return { bind(...args) { return {
        first: async () => stmt.get(...args) ?? null,
        run: async () => { const result=stmt.run(...args); return {success:true,meta:{changes:Number(result.changes)}}; },
      }; } };
    } };
    const event = {id:"aaaa1111-bbbb-4ccc-8ddd-eeeeeeeeeeee",type:"page.deleted",
      entity:{id:"11111111-2222-4333-8444-555555555555",type:"page"}};
    const old={...event,id:"bbbb1111-bbbb-4ccc-8ddd-eeeeeeeeeeee",type:"page.created"};
    await enqueueNotionWebhook(database,old,JSON.stringify(old));
    await assert.rejects(()=>enqueueNotionWebhook(database,event,JSON.stringify(event)));
    db.exec(await readFile(new URL("../docs/proposals/notion-v3-webhook-deletion-UNNUMBERED_PROPOSAL.sql",import.meta.url),"utf8"));
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM notion_webhook_inbox").get().n,1);
    await enqueueNotionWebhook(database,event,JSON.stringify(event));
    await enqueueNotionWebhook(database,event,JSON.stringify(event));
    const summary=await runNotionWebhookInboxSweep({database,now:1_800_000_000_000,
      process:async e=>e.type==="page.deleted"?"remote-deleted":"processed"});
    assert.equal(summary.review,1);
    const row=db.prepare("SELECT status,last_error_code FROM notion_webhook_inbox WHERE event_type='page.deleted'").get();
    assert.equal(row.status,"REVIEW");
    assert.equal(row.last_error_code,"NOTION_REMOTE_DELETED");
    assert.equal(db.prepare("PRAGMA quick_check").get().quick_check,"ok");
  } finally { db.close(); }
});



// The production incident left valid D1 mappings with pending identity receipts.
// Both scheduled and targeted paths must retry acknowledgement without new inserts.


test("internal V4 outbound jobs reuse existing inbox, pause while disabled, and retry current source",async()=>{
 const {enqueueAdminProfilePush}=await import("../lib/notion-webhook-inbox.ts");
 const sqlite=new DatabaseSync(":memory:");
 try{
  sqlite.exec(await readFile(new URL("../drizzle/0145_notion_webhook_inbox.sql",import.meta.url),"utf8"));
  const database={prepare(sql){const stmt=sqlite.prepare(sql);return {bind(...args){return {first:async()=>stmt.get(...args)??null,run:async()=>({success:true,meta:stmt.run(...args)})};}};}};
  await enqueueAdminProfilePush(database,{agenda:"events",id:12,create:true});
  await enqueueAdminProfilePush(database,{agenda:"events",id:12,create:true});
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM notion_webhook_inbox").get().n,1);
  const now=1_800_000_000_000;
  const skip=await runNotionWebhookInboxSweep({database,now,process:async()=>{throw Error("external callback must not receive V4 internal job");}});
  assert.equal(skip.claimed,0);assert.equal(sqlite.prepare("SELECT attempts FROM notion_webhook_inbox").get().attempts,0);
  let name="old",calls=[];
  const processAdminPush=async (job,receipt)=>{assert.deepEqual(job,{agenda:"events",id:12,create:true});calls.push(name);if(calls.length===1){assert.equal(receipt.started,false);await receipt.mark(true);throw Error("TEMPORARY");}assert.equal(receipt.started,true);return "processed";};
  const process=async()=>{throw Error("wrong dispatch");};
  const first=await runNotionWebhookInboxSweep({database,now,process,processAdminPush});
  assert.equal(first.retried,1);name="new";
  const replay=await runNotionWebhookInboxSweep({database,now:now+120_000,process,processAdminPush});
  assert.equal(replay.done,1);assert.deepEqual(calls,["old","new"]);
  assert.equal(sqlite.prepare("SELECT status FROM notion_webhook_inbox").get().status,"DONE");
 }finally{sqlite.close();}
});

const WEBHOOK_SELF_BOT = "01234567-89ab-4cde-8fed-0123456789ab";
const WEBHOOK_OTHER_BOT = "76543210-89ab-4cde-8fed-0123456789ab";
const WEBHOOK_TEST_PAGE = "10101010-2222-4333-8444-555555555555";
const webhookBot = (id = WEBHOOK_SELF_BOT) => ({ id, type: "bot" });
const webhookEvent = (authors, properties, type = "page.properties_updated") => ({
  type, authors, entity: { id: WEBHOOK_TEST_PAGE, type: "page" },
  data: { updated_properties: properties },
});

test("signed inbox keeps minimal complete bot authors, never truncates an ambiguous event into an echo", async () => {
  const sqlite = new DatabaseSync(":memory:");
  try {
    sqlite.exec(await readFile(new URL("../drizzle/0145_notion_webhook_inbox.sql", import.meta.url), "utf8"));
    const database = {
      prepare(sql) {
        const statement = sqlite.prepare(sql);
        return { bind(...args) {
          return {
            first: async () => statement.get(...args) ?? null,
            run: async () => ({ success: true, meta: { changes: Number(statement.run(...args).changes) } }),
          };
        } };
      },
    };
    const fixtures = [
      { authors: [{ ...webhookBot(WEBHOOK_SELF_BOT.toUpperCase()), name: "Do not persist", bot: { owner: "Private" } }], want: [webhookBot()] },
      { authors: [webhookBot(), { id: WEBHOOK_OTHER_BOT, type: "person" }] },
      { authors: [webhookBot(), null] },
      { authors: [webhookBot(), { type: "bot", id: "invalid" }] },
      { authors: [webhookBot(), webhookBot(WEBHOOK_OTHER_BOT)], want: [webhookBot(), webhookBot(WEBHOOK_OTHER_BOT)] },
      { authors: Array.from({ length: 33 }, () => webhookBot()) },
      { authors: [webhookBot()], properties: Array.from({ length: 101 }, () => "service-id") },
      { authors: [webhookBot()], properties: ["service-id", null] },
      { authors: [webhookBot()], type: "page.created" },
    ];
    for (const [index, fixture] of fixtures.entries()) {
      const event = {
        ...webhookEvent(fixture.authors, fixture.properties ?? ["service-id"], fixture.type),
        id: "aaaa1111-bbbb-4ccc-8ddd-" + String(index).padStart(12, "0"),
      };
      await enqueueNotionWebhook(database, event, JSON.stringify(event));
      const { changed_properties_json: raw } = sqlite.prepare(
        "SELECT changed_properties_json FROM notion_webhook_inbox WHERE event_key=?",
      ).get(event.id);
      assert.equal(raw.includes("Do not persist") || raw.includes("Private"), false);
      assert.deepEqual(JSON.parse(raw).authors, fixture.want);
      assert.equal(JSON.parse(raw).completeProperties, index >= 6 ? undefined : true);
    }
    const seen = new Map();
    const process = async event => { seen.set(event.id, { authors: event.authors, complete: event.completeProperties }); return "processed"; };
    await runNotionWebhookInboxSweep({ database, process, limit: 8 });
    await runNotionWebhookInboxSweep({ database, process, limit: 8 });
    assert.equal(seen.size, fixtures.length);
    for (const [index, fixture] of fixtures.entries()) {
      assert.equal(JSON.stringify(seen.get("aaaa1111-bbbb-4ccc-8ddd-" + String(index).padStart(12, "0")).authors), JSON.stringify(fixture.want));
      assert.equal(seen.get("aaaa1111-bbbb-4ccc-8ddd-" + String(index).padStart(12, "0")).complete, index >= 6 ? undefined : true);
    }
  } finally { sqlite.close(); }
});

async function loadChoiceEchoDispatch() {
  const file = await readFile(new URL("../lib/notion-webhook-dispatch.ts", import.meta.url), "utf8");
  const mapping = JSON.parse(await readFile(new URL("../docs/notion-profile-v4-step-4-mapping.json", import.meta.url), "utf8"));
  const catalog = mapping.canonicalMappings.filter(
    field => field.agenda === "directory" && field.adminFieldId.startsWith("directory.serviceChoice."),
  );
  const field = catalog.find(field => field.notionPropertyId.includes("%"));
  assert.ok(field, "fixture needs a canonical encoded Notion property ID");
  const source = field.dataSourceId;
  const articleSource = WEBHOOK_OTHER_BOT;
  const state = {
    page: { id: WEBHOOK_TEST_PAGE, parent: { data_source_id: source }, profileId: "1914" },
    me: { object: "user", type: "bot", id: WEBHOOK_SELF_BOT },
    link: { agenda: "directory", profile_id: 1914, notion_page_id: WEBHOOK_TEST_PAGE },
    ownReads: 0, pulls: 0, publication: 0, articles: 0, deletions: 0,
    adminChoice: null,
  };
  const ctx = {
    exports: {}, console,
    require(specifier) {
      switch (specifier) {
        case "@/docs/notion-profile-v4-step-4-mapping.json": return mapping;
        case "@/lib/notion-profile-v4-sync.mjs": return {};
        case "@/lib/notion-profile-v4-identity.mjs": return {
          createIdentityRegistry: () => ({ byPage: async () => state.link }),
        };
        case "@/lib/admin-record-lifecycle": return {
          notionPageIsTombstoned: async () => false,
          notionRemoteDeletionNeedsReview: async () => { state.deletions++; return true; },
        };
        case "@/lib/notion-webhook-contract": return {
          metadataOnlyChange, notionWebhookBotAuthors, UUID, sameSource, EVENT_TYPES,
        };
        case "@/lib/article-full-snapshot-queue": return { fullArticleSnapshotMode: () => false, enqueueArticleNotionSnapshot: async () => { throw Error("Unexpected article snapshot enqueue"); } };
        case "@/lib/notion-article-sync": return {
          runNotionArticleSyncSweep: async () => {
            state.articles++;
            return { enabled: true, failed: 0, scanned: 1, notionScanned: 1 };
          },
        };
        case "@/lib/notion-facebook-images-sync": return { NOTION_FACEBOOK_IMAGES_SOURCE_ID: "unused" };
        case "@/lib/notion-sync-shared": return {
          notionRequest: async (_bindings, path) => {
            if (path === "/users/me") {
              state.ownReads++;
              if (state.me instanceof Error) throw state.me;
              return state.me;
            }
            assert.equal(path, "/pages/" + WEBHOOK_TEST_PAGE);
            return state.page;
          },
          notionRichTextProperty: page => page.profileId,
          sha256Text: async token => "synthetic-fingerprint:" + token,
        };
        case "@/lib/notion-sync-page-ownership": return { notionPageBelongsToDataSource: () => true };
        case "@/lib/notion-profile-v4-runtime": return {
          runtime: () => ({
            hasSource: id => id === source,
            pullNotion: async (_page, _event, _mark, choiceProperties) => {
              state.choiceProperties = choiceProperties;
              state.pulls++;
              if (state.deferPull) return { deferred: true };
              // The old echoed snapshot would restore this already cleared choice.
              state.adminChoice = "yes";
              return { updated: 1 };
            },
          }),
        };
        case "@/lib/notion-profile-v4-publication": return {
          receiveV4PublicationRequest: async () => { state.publication++; },
        };
        default: throw new Error("Unstubbed import " + specifier);
      }
    },
  };
  runInNewContext(ts.transpileModule(file, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText, ctx);
  const bindings = {
    DB: {}, NOTION_API_TOKEN: "synthetic-token", NOTION_PROFILE_V4_ENABLED: "true",
    NOTION_WEBHOOK_INBOX_ENABLED: "true", NOTION_ARTICLES_DATA_SOURCE_ID: articleSource,
  };
  return { state, bindings, articleSource, field, dispatch: ctx.exports.dispatchNotionPageChange,
    hasChoiceProperties: ctx.exports.hasOnlyCanonicalDirectoryChoiceProperties };
}

test("V4 ignores only a linked Directory service echo from the authenticated bot, preserving a newer clear", async () => {
  const { state, bindings, field, dispatch } = await loadChoiceEchoDispatch();
  for (const spelling of [field.notionPropertyId, decodeURIComponent(field.notionPropertyId)]) {
    assert.equal(await dispatch(webhookEvent([webhookBot()], [spelling]), bindings), "ignored");
  }
  assert.equal(state.adminChoice, null);
  assert.equal(state.pulls, 0);
  assert.equal(state.publication, 0);
  assert.equal(state.ownReads, 1, "cache settled authenticated bot identity");
  state.me = { object: "user", type: "bot", id: WEBHOOK_OTHER_BOT };
  assert.equal(
    await dispatch(webhookEvent([webhookBot()], [field.notionPropertyId]), { ...bindings, NOTION_API_TOKEN: "rotated" }),
    "processed",
  );
  assert.equal(state.ownReads, 2, "token rotation must not reuse a different bot identity");
  assert.equal(state.pulls, 1);
  assert.equal(state.publication, 1);
});

test("V4 service echo guard preserves mixed, missing, old, unlinked, non-choice and publication inputs", async () => {
  const { state, bindings, articleSource, field, dispatch } = await loadChoiceEchoDispatch();
  const id = field.notionPropertyId;
  for (const event of [
    webhookEvent(undefined, [id]),
    webhookEvent([], [id]),
    webhookEvent([webhookBot(), null], [id]),
    webhookEvent([webhookBot(), { id: WEBHOOK_OTHER_BOT, type: "person" }], [id]),
    webhookEvent([webhookBot(), webhookBot(WEBHOOK_OTHER_BOT)], [id]),
    webhookEvent([webhookBot(WEBHOOK_OTHER_BOT)], [id]),
    webhookEvent([webhookBot()], [id, "Naplánovať publikovanie"]),
    webhookEvent([webhookBot()], [id, "%"]),
    webhookEvent([webhookBot()], []),
    webhookEvent([webhookBot()], Array.from({length: 101}, () => id)),
    webhookEvent([webhookBot()], [id], "page.created"),
  ]) {
    assert.equal(await dispatch(event, bindings), "processed");
  }
  assert.equal(state.pulls, 11);
  assert.equal(state.publication, 11);
  state.link = null;
  assert.equal(await dispatch(webhookEvent([webhookBot()], [id]), bindings), "processed");
  state.link = { agenda: "directory", profile_id: 1914, notion_page_id: WEBHOOK_TEST_PAGE };
  state.page.profileId = "";
  assert.equal(await dispatch(webhookEvent([webhookBot()], [id]), bindings), "processed");
  state.page.profileId = "1914";
  for (const me of [new Error("unavailable"), { object: "user", type: "person", id: WEBHOOK_SELF_BOT },
    { object: "user", type: "bot", id: "invalid" }, null]) {
    state.me = me;
    assert.equal(await dispatch(webhookEvent([webhookBot()], [id]), { ...bindings, NOTION_API_TOKEN: "new-token" }), "processed");
  }
  assert.equal(await dispatch(webhookEvent([webhookBot()], [id], "page.deleted"), bindings), "remote-deleted");
  assert.equal(state.deletions, 1);
  const before = state.ownReads;
  state.page.parent.data_source_id = articleSource;
  assert.equal(await dispatch(webhookEvent([webhookBot()], [id]), bindings), "processed");
  assert.equal(state.articles, 1);
  assert.equal(state.ownReads, before, "legacy branches must not look up the V4 bot");
});

test("signed Directory choice receipts diagnose authors without retaining raw author data", async () => {
  const full = { ...webhookBot(), name: "DO_NOT_RETAIN_NAME", email: "private@example.test" };
  const person = { type: "person", id: WEBHOOK_OTHER_BOT };
  const fixtures = [
    [undefined, "absent", 0, 0, 0, 0, 0],
    [null, "malformed", 0, 0, 0, 0, 0],
    [[], "empty", 0, 0, 0, 0, 0],
    [[full], "bot-only", 1, 1, 0, 0, 0],
    [[person], "person-only", 1, 0, 1, 0, 0],
    [[full, person], "mixed", 2, 1, 1, 0, 0],
    [[full, { type: "bot", id: "compact-or-other-id" }, { id: WEBHOOK_OTHER_BOT, type: "future" }], "malformed", 3, 1, 0, 1, 1],
    [Array.from({ length: 60 }, () => full), "overflow", 33, 0, 0, 0, 0],
  ];
  const payloads = [];
  const db = { prepare: () => ({ bind: (_key, _page, _type, envelope) => ({
    run: async () => { payloads.push(JSON.parse(envelope)); return { success: true }; },
  }) }) };
  for (const [authors, shape, count, bots, people, invalidId, invalidEntry] of fixtures) {
    const event = webhookEvent(authors, ["seeded-choice-id"]);
    await enqueueNotionWebhook(db, event, JSON.stringify(event), true);
    const diagnostic = payloads.at(-1).choiceAuthorDiagnostic;
    assert.deepEqual(diagnostic, {
      version: 1, shape, count, bots, people, invalidId, invalidEntry,
    });
    const text = JSON.stringify(diagnostic);
    assert.doesNotMatch(text, /private@example|DO_NOT_RETAIN_NAME|compact-or-other-id/);
    assert.equal(text.includes(WEBHOOK_SELF_BOT) || text.includes(WEBHOOK_OTHER_BOT), false);
  }
  const ordinary = webhookEvent([full], ["different-property"]);
  await enqueueNotionWebhook(db, ordinary, JSON.stringify(ordinary));
  assert.equal(payloads.at(-1).choiceAuthorDiagnostic, undefined);
  const created = webhookEvent([full], ["seeded-choice-id"], "page.created");
  await enqueueNotionWebhook(db, created, JSON.stringify(created), true);
  assert.equal(payloads.at(-1).choiceAuthorDiagnostic, undefined);
});

test("author diagnostics are eligible only for a complete seeded choice property list", async () => {
  const { field, hasChoiceProperties } = await loadChoiceEchoDispatch();
  assert.equal(hasChoiceProperties([field.notionPropertyId, decodeURIComponent(field.notionPropertyId)]), true);
  assert.equal(hasChoiceProperties([field.notionPropertyId, "Naplánovať publikovanie"]), false);
  assert.equal(hasChoiceProperties([field.notionPropertyId, "%"]), false);
  assert.equal(hasChoiceProperties([field.notionPropertyId, null]), false);
  assert.equal(hasChoiceProperties(Array.from({ length: 101 }, () => field.notionPropertyId)), false);
  assert.equal(hasChoiceProperties([]), false);
});

test("V4 applies signed complete Directory choice events without narrowing mixed, legacy or malformed receipts", async () => {
  const { state, bindings, field, dispatch } = await loadChoiceEchoDispatch();
  const person = { type: "person", id: WEBHOOK_OTHER_BOT };
  const id = field.notionPropertyId;
  for (const [properties, complete, expected] of [
    [[id], true, [id]], [[id, "scheduled-property"], true, undefined],
    [[id], undefined, undefined], [["%"], true, undefined], [[], true, undefined],
  ]) {
    assert.equal(await dispatch({ ...webhookEvent([person], properties), completeProperties: complete }, bindings), "processed");
    assert.deepEqual(state.choiceProperties, expected);
  }
  assert.equal(state.publication, 5);
  assert.equal(state.ownReads, 0);
});

test("canonical profile writes coalesce only ready jobs, never an in-flight or delayed retry",async()=>{
 const {enqueueAdminProfilePush}=await import("../lib/notion-admin-profile-queue.ts");
 const sqlite=new DatabaseSync(":memory:");
 try{
  sqlite.exec(await readFile(new URL("../drizzle/0145_notion_webhook_inbox.sql",import.meta.url),"utf8"));
  const database={prepare(sql){const stmt=sqlite.prepare(sql);return {bind(...args){return {run:async()=>({success:true,meta:stmt.run(...args)})};}};}};
  const job={agenda:"directory",id:12,create:false};
  const push=()=>enqueueAdminProfilePush(database,job,false,true);
  const count=()=>sqlite.prepare("SELECT COUNT(*) AS n FROM notion_webhook_inbox").get().n;
  await push();await push();assert.equal(count(),1);
  sqlite.exec("UPDATE notion_webhook_inbox SET status='PROCESSING',lease_until=unixepoch()+600");
  await push();await push();assert.equal(count(),2);
  sqlite.exec("UPDATE notion_webhook_inbox SET next_attempt_at=unixepoch()+600 WHERE status='PENDING'");
  await push();assert.equal(count(),3);
  await enqueueAdminProfilePush(database,{agenda:"directory",id:13,create:false},false,true);
  assert.equal(count(),4);
 }finally{sqlite.close();}
});
async function withV4SweepFixture(run) {
  const sqlite = new DatabaseSync(":memory:");
  try {
    sqlite.exec(
      await readFile(new URL("../drizzle/0145_notion_webhook_inbox.sql", import.meta.url), "utf8"),
    );
    const database = {
      prepare(sql) {
        const statement = sqlite.prepare(sql);
        return {
          bind(...args) {
            return {
              first: async () => statement.get(...args) ?? null,
              run: async () => ({
                success: true,
                meta: statement.run(...args),
              }),
            };
          },
        };
      },
    };
    const now = 1_800_000_000_000;
    const seconds = now / 1000;
    const insert = sqlite.prepare(
      "INSERT INTO notion_webhook_inbox (event_key,page_id,event_type,changed_properties_json,status,attempts,received_at,next_attempt_at,lease_until) VALUES (?,?,'page.properties_updated',?,?,?,?,?,?)",
    );
    function inbound(id, age = id) {
      insert.run("inbound:" + id, "notion:" + id, "[]", "PENDING", 0, seconds - age, seconds, null);
    }
    function outbound(
      id,
      { age = 1, attempts = 0, status = "PENDING", ready = seconds, lease = null } = {},
    ) {
      const key = "v4-admin:fixture:" + id + ":" + attempts;
      const body = JSON.stringify({
        version: 4,
        agenda: "events",
        id,
        create: false,
      });
      insert.run(key, "v4-admin:events:" + id, body, status, attempts, seconds - age, ready, lease);
      return key;
    }
    const seen = [];
    const sweep = (options = {}) =>
      runNotionWebhookInboxSweep({
        database,
        now,
        fairV4Batch: true,
        processAdminPush: async ({ id }) => {
          seen.push("admin:" + id);
          return "processed";
        },
        process: async (event) => {
          seen.push(event.entity.id);
          return "processed";
        },
        ...options,
      });
    await run({ sqlite, inbound, outbound, seen, sweep, seconds, now });
  } finally {
    sqlite.close();
  }
}

test("V4 minute sweep interleaves four fresh Admin saves without starving older Notion work", async () => {
  await withV4SweepFixture(async ({ inbound, outbound, seen, sweep, seconds, sqlite }) => {
    for (let id = 1; id <= 20; id++) inbound(id, 100 - id);
    for (let id = 1; id <= 5; id++) outbound(id, { age: 20 - id });
    outbound(90, { attempts: 2, age: 200 });
    const future = outbound(91, { age: 300, ready: seconds + 60 });
    outbound(92, {
      status: "PROCESSING",
      attempts: 1,
      age: 300,
      lease: seconds + 60,
    });
    const blocked = outbound(92, { age: 290 });
    const result = await sweep({ limit: 50 });
    assert.deepEqual(result, {
      claimed: 16,
      done: 16,
      review: 0,
      retried: 0,
    });
    assert.deepEqual(seen, [
      "admin:1",
      "admin:90",
      "notion:1",
      "notion:2",
      "admin:2",
      "notion:3",
      "notion:4",
      "notion:5",
      "admin:3",
      "notion:6",
      "notion:7",
      "notion:8",
      "admin:4",
      "notion:9",
      "notion:10",
      "notion:11",
    ]);
    const getAttempts = sqlite.prepare(
      "SELECT attempts FROM notion_webhook_inbox WHERE event_key=?",
    );
    assert.equal(getAttempts.get(future).attempts, 0);
    assert.equal(getAttempts.get(blocked).attempts, 0);
  });
});

test("unused preferred slots return to the current queue, and V4-off keeps the old cap", async () => {
  await withV4SweepFixture(async ({ inbound, outbound, seen, sweep, seconds }) => {
    for (let id = 1; id <= 30; id++) inbound(id, 100 - id);
    outbound(1, { ready: seconds + 60 });
    assert.equal((await sweep()).done, 16);
    assert.deepEqual(
      seen,
      Array.from({ length: 16 }, (_, index) => "notion:" + (index + 1)),
    );
    assert.equal((await sweep({ processAdminPush: undefined, limit: 50 })).done, 8);
    assert.equal(seen.at(-1), "notion:24");
  });
});

test("V4 sweep finishes the leased item but leaves the next row pending once claim time is spent", async (t) => {
  await withV4SweepFixture(async ({ inbound, sweep, sqlite, now }) => {
    inbound(1, 200);
    inbound(2, 100);
    let time = now;
    t.mock.method(Date, "now", () => time);
    const result = await sweep({
      now: undefined,
      process: async () => {
        time += 41_000;
        return "processed";
      },
    });
    assert.deepEqual(result, { claimed: 1, done: 1, review: 0, retried: 0 });
    const get = sqlite.prepare(
      "SELECT status,attempts FROM notion_webhook_inbox WHERE event_key=?",
    );
    assert.equal(get.get("inbound:1").status, "DONE");
    assert.equal(get.get("inbound:2").attempts, 0);
  });
});

test("preferred slots preserve the order of eligible jobs for the same profile", async () => {
  await withV4SweepFixture(async ({ inbound, outbound, seen, sweep, sqlite }) => {
    inbound(1, 200);
    const older = outbound(1, { age: 100, attempts: 1 });
    const newer = outbound(1);
    // A different profile may jump ahead, but the newer update must not
    // outrank the already-due job for its own profile.
    outbound(2);
    assert.equal((await sweep({ limit: 3 })).done, 3);
    assert.deepEqual(seen, ["admin:2", "notion:1", "admin:1"]);
    const state = sqlite.prepare("SELECT status FROM notion_webhook_inbox WHERE event_key=?");
    assert.equal(state.get(older).status, "DONE");
    assert.equal(state.get(newer).status, "PENDING");
  });
});

test("V4 dispatcher retries a deferred profile pull before processing publication", async () => {
  const { state, bindings, dispatch } = await loadChoiceEchoDispatch();
  const event = webhookEvent(undefined, ["perex"]);
  state.deferPull = true;
  assert.equal(await dispatch(event, bindings), "deferred");
  assert.equal(state.publication, 0);
  state.deferPull = false;
  assert.equal(await dispatch(event, bindings), "processed");
  assert.equal(state.pulls, 2);
  assert.equal(state.publication, 1);
});

test("article pause holds targeted article dispatch but keeps V4 profiles live", async () => {
  const { state, bindings, articleSource, field, dispatch } = await loadChoiceEchoDispatch();
  const event = webhookEvent([], [field.notionPropertyId]);
  const paused = {...bindings, NOTION_ARTICLE_SYNC_ENABLED: "false"};
  const profilePage = state.page;
  state.page = {...profilePage, parent: {data_source_id: articleSource}};
  assert.equal(await dispatch(event, paused), "article-paused");
  assert.equal(state.articles, 0);
  state.page = profilePage;
  assert.equal(await dispatch(event, paused), "processed");
  assert.equal(state.pulls, 1);
  state.page = {...profilePage, parent: {data_source_id: articleSource}};
  assert.equal(await dispatch(event, {...paused, NOTION_ARTICLE_SYNC_ENABLED: "true"}), "processed");
  assert.equal(state.articles, 1);
});

test("paused article at the retry limit remains pending with its original attempt count and receipt", async () => {
  const sqlite = new DatabaseSync(":memory:");
  try {
    sqlite.exec(await readFile(new URL("../drizzle/0145_notion_webhook_inbox.sql", import.meta.url), "utf8"));
    const database={prepare(sql){const stmt=sqlite.prepare(sql);return {bind(...args){return {first:async()=>stmt.get(...args)??null,run:async()=>({success:true,meta:stmt.run(...args)})};}};}};
    const now = 1_800_000_000_000;
    const event=webhookEvent([], ["field"]);
    await enqueueNotionWebhook(database,event,JSON.stringify(event));
    sqlite.exec("UPDATE notion_webhook_inbox SET attempts=11");
    const {changed_properties_json: original}=sqlite.prepare("SELECT changed_properties_json FROM notion_webhook_inbox").get();
    const held=await runNotionWebhookInboxSweep({database,process:async()=>"article-paused",limit:1,now});
    assert.equal(held.review,0);
    const row=sqlite.prepare("SELECT * FROM notion_webhook_inbox").get();
    assert.equal(row.status,"PENDING");
    assert.equal(row.attempts,11);
    assert.equal(row.last_error_code,"NOTION_ARTICLE_SYNC_PAUSED");
    assert.equal(row.lease_until,null);
    assert.equal(row.changed_properties_json, original);
    assert.equal(row.next_attempt_at,1_800_000_900);
    const resumed=await runNotionWebhookInboxSweep({database,process:async()=>"processed",limit:1,now:1_800_000_900_000});
    assert.equal(resumed.done,1);
  } finally { sqlite.close(); }
});
