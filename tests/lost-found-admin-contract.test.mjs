import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  allowedLostFoundTransitions,
  assertLostFoundCreateStatus,
  assertLostFoundDuplicateTarget,
  assertLostFoundStatusTransition,
  canTransitionLostFoundStatus,
} from "../lib/lost-found-lifecycle.js";
import { assertLostFoundDuplicateTypeInvariant } from "../lib/lost-found-duplicate-invariant.ts";

function section(source, start, end) {
  const startIndex = source.indexOf(start);
  assert.notEqual(startIndex, -1, `missing section start: ${start}`);
  const endIndex = source.indexOf(end, startIndex + start.length);
  assert.notEqual(endIndex, -1, `missing section end: ${end}`);
  return source.slice(startIndex, endIndex);
}

test("new admin LOST/FOUND reports have a DRAFT-only create contract", async () => {
  assert.doesNotThrow(() => assertLostFoundCreateStatus(undefined));
  assert.doesNotThrow(() => assertLostFoundCreateStatus("DRAFT"));
  for (const status of ["PENDING", "ACTIVE", "RESOLVED", "EXPIRED", "REJECTED", "ARCHIVED"]) {
    assert.throws(() => assertLostFoundCreateStatus(status), /iba ako DRAFT/);
  }

  const store = await readFile(new URL("../lib/lost-found-dog-store.ts", import.meta.url), "utf8");
  const create = section(store, "export async function createAdminDogReport", "export async function updateAdminDogReport");
  assert.match(create, /input\.status !== undefined && input\.status !== "DRAFT"/);
  assert.match(create, /clean\.type, "DRAFT"/);
  assert.doesNotMatch(create, /publishCase/);
  assert.match(create, /assertNoDuplicateMutation\(input\)/);
});

test("moderation transition map accepts intended transitions and rejects invalid jumps", () => {
  assert.deepEqual(allowedLostFoundTransitions("DRAFT"), ["PENDING", "ACTIVE", "REJECTED", "ARCHIVED"]);
  assert.equal(canTransitionLostFoundStatus("DRAFT", "ACTIVE"), true);
  assert.equal(canTransitionLostFoundStatus("ACTIVE", "RESOLVED"), true);
  assert.equal(canTransitionLostFoundStatus("EXPIRED", "ACTIVE"), true);
  assert.equal(canTransitionLostFoundStatus("ACTIVE", "ACTIVE"), true, "same-state content edits remain allowed");
  assert.equal(canTransitionLostFoundStatus("ACTIVE", "DRAFT"), false);
  assert.equal(canTransitionLostFoundStatus("RESOLVED", "PENDING"), false);
  assert.doesNotThrow(() => assertLostFoundStatusTransition("PENDING", "ACTIVE"));
  assert.throws(() => assertLostFoundStatusTransition("ACTIVE", "DRAFT"), /Nepovolený prechod stavu ACTIVE -> DRAFT/);
});

test("server-side update path is the moderation transition source of truth", async () => {
  const store = await readFile(new URL("../lib/lost-found-dog-store.ts", import.meta.url), "utf8");
  const update = section(store, "export async function updateAdminDogReport", "export async function markAdminDogReportDuplicate");
  assert.match(update, /assertLostFoundStatusTransition\(existing\.status, requestedStatus\)/);
  assert.match(update, /Neplatný cieľový stav hlásenia/);
  assert.match(update, /assertNoDuplicateMutation\(input\)/);

  const editor = await readFile(new URL("../components/admin-lost-found-editor.tsx", import.meta.url), "utf8");
  assert.match(editor, /allowedLostFoundTransitions\(state\.status\)/);
  assert.match(editor, /Nové hlásenie sa vždy vytvorí ako koncept\./);
  assert.match(editor, /status:report\?status:"DRAFT"/, "New reports must be submitted as DRAFT regardless of the user-facing label");
  assert.doesNotMatch(editor, /<select value=\{state\.status\}/);
});

test("duplicate moderation validates target existence and LOST/FOUND type", () => {
  assert.doesNotThrow(() => assertLostFoundDuplicateTarget(12, "LOST", 13, { id: 13, type: "LOST" }));
  assert.throws(() => assertLostFoundDuplicateTarget(12, "LOST", 13, null), /neexistuje/);
  assert.throws(() => assertLostFoundDuplicateTarget(12, "LOST", 13, { id: 13, type: "FOUND" }), /rovnaký typ LOST\/FOUND/);
  assert.throws(() => assertLostFoundDuplicateTarget(12, "LOST", 12, { id: 12, type: "LOST" }), /samého seba/);
});

test("duplicate type invariant rejects outbound child type changes in both directions", () => {
  assert.throws(
    () => assertLostFoundDuplicateTypeInvariant("FOUND", { outboundTargetType: "LOST" }),
    /outbound duplicate väzbu/,
  );
  assert.throws(
    () => assertLostFoundDuplicateTypeInvariant("LOST", { outboundTargetType: "FOUND" }),
    /outbound duplicate väzbu/,
  );
});

test("duplicate type invariant rejects inbound target type changes in both directions", () => {
  assert.throws(
    () => assertLostFoundDuplicateTypeInvariant("FOUND", { inboundDuplicateTypes: ["LOST"] }),
    /inbound duplicate väzbu/,
  );
  assert.throws(
    () => assertLostFoundDuplicateTypeInvariant("LOST", { inboundDuplicateTypes: ["FOUND"] }),
    /inbound duplicate väzbu/,
  );
});

test("duplicate type invariant allows content-only edits and ordinary unlinked type changes", () => {
  assert.doesNotThrow(() => assertLostFoundDuplicateTypeInvariant("LOST", { outboundTargetType: "LOST", inboundDuplicateTypes: ["LOST"] }));
  assert.doesNotThrow(() => assertLostFoundDuplicateTypeInvariant("FOUND", { outboundTargetType: "FOUND", inboundDuplicateTypes: ["FOUND", "FOUND"] }));
  assert.doesNotThrow(() => assertLostFoundDuplicateTypeInvariant("FOUND", {}));
  assert.doesNotThrow(() => assertLostFoundDuplicateTypeInvariant("LOST", {}));
});

test("generic PUT enforces duplicate type invariant on the server before update", async () => {
  const route = await readFile(new URL("../app/api/admin/lost-found/[id]/route.ts", import.meta.url), "utf8");
  assert.match(route, /input\.type !== undefined && input\.type !== existing\.type/);
  assert.match(route, /assertAdminDogReportTypeChangeKeepsDuplicateInvariant\(numericId, input\.type\)/);
  assert.ok(route.indexOf("assertAdminDogReportTypeChangeKeepsDuplicateInvariant(numericId, input.type)") < route.indexOf("const report = await updateAdminDogReport"));

  const invariant = await readFile(new URL("../lib/lost-found-duplicate-invariant.ts", import.meta.url), "utf8");
  assert.match(invariant, /JOIN lost_found_dog_reports target ON target\.id = child\.duplicate_of_id/);
  assert.match(invariant, /WHERE duplicate_of_id = \?/);
});

test("duplicate is an explicit admin operation instead of a generic save side effect", async () => {
  const store = await readFile(new URL("../lib/lost-found-dog-store.ts", import.meta.url), "utf8");
  const duplicate = section(store, "export async function markAdminDogReportDuplicate", "function lifecycleFields");
  assert.match(duplicate, /Kanonické hlásenie pre duplicitu neexistuje/);
  assert.match(duplicate, /Duplicitné hlásenia musia mať rovnaký typ LOST\/FOUND/);
  assert.match(duplicate, /assertLostFoundStatusTransition\(existing\.status, "ARCHIVED"\)/);
  assert.match(duplicate, /status='ARCHIVED'/);

  const update = section(store, "export async function updateAdminDogReport", "export async function markAdminDogReportDuplicate");
  assert.match(update, /assertNoDuplicateMutation\(input\)/);
  assert.match(update, /existing\.duplicateOfId, existing\.duplicateReason/);

  const route = await readFile(new URL("../app/api/admin/lost-found/[id]/duplicate/route.ts", import.meta.url), "utf8");
  assert.match(route, /export async function POST/);
  assert.match(route, /markAdminDogReportDuplicate/);

  const editor = await readFile(new URL("../components/admin-lost-found-editor.tsx", import.meta.url), "utf8");
  assert.match(editor, /Označiť ako duplicitu/);
  assert.match(editor, /\/duplicate/);
});

test("admin list, detail and counts are read-pure and never invoke lifecycle persistence", async () => {
  const store = await readFile(new URL("../lib/lost-found-dog-store.ts", import.meta.url), "utf8");
  const list = section(store, "export async function listAdminDogReports", "export async function getAdminDogReport");
  const detail = section(store, "export async function getAdminDogReport", "export async function getAdminDogReportCounts");
  const counts = section(store, "export async function getAdminDogReportCounts", "async function preparePrivatePii");
  for (const readPath of [list, detail, counts]) {
    assert.doesNotMatch(readPath, /persistLostFoundLifecycle/);
    assert.doesNotMatch(readPath, /UPDATE\s+lost_found_dog_reports/i);
  }

  const maintenance = section(store, "export async function persistLostFoundLifecycle", "function clampPage");
  assert.match(maintenance, /status = 'EXPIRED'/);
  assert.match(maintenance, /status = 'ARCHIVED'/);
  assert.match(store, /Explicit write-side maintenance only/);
});

test("stale lost and found links use the last filtered page in both admin lists", async () => {
  const { listAdminDogReports } = await import("../lib/lost-found-dog-store.ts");
  const env = globalThis.__CLOUDFLARE_WORKERS_ENV__;
  const previous = { DB: env.DB, PII_ENCRYPTION_KEY: env.PII_ENCRYPTION_KEY, PII_HASH_KEY: env.PII_HASH_KEY };
  const ids = [3, 2, 1];
  env.PII_ENCRYPTION_KEY = "test-encryption-key";
  env.PII_HASH_KEY = "test-hash-key";
  env.DB = {
    prepare(sql) {
      if (sql.startsWith("PRAGMA")) return { all: async () => ({ results: [] }) };
      assert.match(sql, /WHERE r\.type = \?/);
      return {
        bind(type, limit, offset) {
          const matches = type === "LOST" ? ids : [];
          return {
            first: async () => ({ count: matches.length }),
            all: async () => ({
              results: matches.slice(offset, offset + limit).map((id) => ({ id, status: "DRAFT" })),
            }),
          };
        },
      };
    },
  };
  try {
    const last = await listAdminDogReports({ type: "LOST", page: 999, pageSize: 2 });
    assert.equal(last.total, 3);
    assert.equal(last.page, 2);
    assert.equal(last.pages, 2);
    assert.deepEqual(last.items.map((item) => item.id), [1]);

    const empty = await listAdminDogReports({ type: "FOUND", page: 999, pageSize: 2 });
    assert.equal(empty.total, 0);
    assert.equal(empty.page, 1);
    assert.equal(empty.pages, 1);
    assert.deepEqual(empty.items, []);
  } finally {
    Object.assign(env, previous);
  }
});

test("lost/found saves changed local instants with UTC offset and omits hidden or unchanged times", async () => {
  const editor = await readFile(new URL("../components/admin-lost-found-editor.tsx", import.meta.url), "utf8");
  const store = await readFile(new URL("../lib/lost-found-dog-store.ts", import.meta.url), "utf8");
  const helper=section(editor,"function editedLocalInstant(","function slugify(");
  const executable=helper.replace("value:string,previous:string|undefined):string|null|undefined","value,previous)");
  const convert=new Function(executable+";return editedLocalInstant;")();
  assert.equal(convert("2026-11-11T01:00","2026-11-11T01:00"),undefined);
  assert.equal(convert("","2026-11-11T01:00"),null);
  assert.equal(convert("2026-11-12T03:00","2026-11-11T01:00"),new Date("2026-11-12T03:00").toISOString());
  assert.match(editor,/lastSeenDateTime:state\.type==="LOST"\?editedLocalInstant\(state\.lastSeenDateTime,report\?lastPersistedStateRef\.current\.lastSeenDateTime:undefined\):undefined/);
  assert.match(store,/lastSeenDateTime: input\.lastSeenDateTime === undefined \? existing\.lastSeenDateTime : input\.lastSeenDateTime/);
  assert.match(editor,/eventDate:report&&state\.eventDate===lastPersistedStateRef\.current\.eventDate\?undefined:state\.eventDate/);
  assert.match(store,/eventDate: input\.eventDate === undefined \? existing\.eventDate : input\.eventDate/);
});
