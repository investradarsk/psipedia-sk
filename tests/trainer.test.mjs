import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { drafts } from "../lib/trainer/catalog.ts";
import { change, catalog, daily, saveVersion, hasPublished } from "../lib/trainer/editorial.ts";
import {
  initial,
  pack,
  program,
  plus,
  today,
  warning,
  findPrograms,
} from "../lib/trainer/model.ts";
import { plan, progress, suggestions, ready } from "../lib/trainer/engine.ts";
const start = "2026-12-31";
function neo() {
  return {
    id: crypto.randomUUID(),
    reviewed: 0,
    log: [],
    calendar: {},
    breaks: [],
    profile: {
      ...initial(),
      name: "Neo",
      breed: "Labradorský retriever",
      line: "pracovná",
      start,
      health: "bez obmedzení",
      risk: "bez varovných prejavov",
      goals: ["aport", "privolanie", "miesto", "nosework"],
      minutes: 20,
    },
  };
}
const recall = drafts[0];
function log(d, n, values = {}) {
  const level = progress(d, recall).level;
  d.log.push({
    date: plus(start, n),
    goal: recall.slug,
    exercise: recall.lessons[level].name,
    level,
    hits: 4,
    tries: 5,
    busy: false,
    effort: "primerané",
    mood: "uvoľnený",
    focus: "výborné",
    note: "",
    ...values,
  });
}
test("Each proposed program has independent steps, success conditions, media and sources", () => {
  assert.equal(new Set(drafts.map((p) => p.slug)).size, 52);
  const checks = new Set();
  for (const p of drafts) {
    program.parse(p);
    for (const l of p.lessons) {
      assert(!checks.has(l.success));
      checks.add(l.success);
    }
  }
  assert.equal(checks.size, 156);
  assert.equal(new Set(drafts.map((p) => p.rank)).size, drafts.length);
  assert.match(recall.stop, /šnúr/i);
  assert.match(drafts.find((p) => p.slug === "samota").stop, /panike/);
  assert.match(drafts.find((p) => p.slug === "cistotnost").stop, /vodu/);
  assert.throws(() => program.parse({ ...recall, sources: ["javascript:alert()"] }));
});
test("Slovak problems rank appropriate programs and block high-risk advice", () => {
  assert.equal(findPrograms(drafts, "šteniatko mi hryzie ruky")[0].slug, "hryzenie");
  assert.ok(
    findPrograms(drafts, "pes ma vonku ignoruje")
      .slice(0, 2)
      .some((p) => p.slug === "pozornost"),
  );
  for (const q of [
    "zvracia",
    "kríva",
    "pes vrčí na deti",
    "separačná úzkosť",
    "pes sa bojí auta",
    "nechce jesť",
  ]) {
    assert.ok(warning(q));
    assert.deepEqual(findPrograms(drafts, q), []);
  }
});
test("Expanded catalogue retains age gates and finds distinct working-dog goals", () => {
  assert.equal(findPrograms(drafts, "pamäťový aport")[0].slug, "pamatovy-aport");
  assert.equal(findPrograms(drafts, "brada chin rest")[0].slug, "brada");
  const d = neo();
  d.profile.months = 3;
  d.profile.goals = ["stop-signal", "dotyk", "pistalka", "smery"];
  assert.deepEqual(ready(d.profile, drafts).map((p) => p.slug), ["dotyk"]);
  assert.deepEqual(findPrograms(drafts, "pes sa bojí náhubku"), []);
});
test("Calendar and short sessions respect age and limits", () => {
  assert.equal(today(new Date("2026-12-31T23:01Z")), "2027-01-01");
  for (const days of [7, 14, 30])
    for (const minutes of [1, 5, 10, 15, 20, 30, 47]) {
      let d = neo();
      Object.assign(d.profile, { minutes, days, owner: "mám skúsenosti" });
      const rows = plan(d, drafts);
      assert.equal(rows.length, days);
      assert.equal(rows[1].date, "2027-01-01");
      assert(rows[6].rest);
      for (const r of rows)
        assert(r.slots.reduce((t, s) => t + s.rounds * (s.minutes + 1), -1) <= minutes);
    }
  let d = neo();
  assert.ok(suggestions(d.profile).includes("aport"));
  assert.equal(ready(d.profile, drafts)[0], recall);
  d.profile.months = 3;
  d.profile.goals.push("sport");
  assert(!ready(d.profile, drafts).some((p) => p.slug === "sport"));
  assert.equal(plan(d, drafts)[0].slots.length, 1);
});
test("Two distinct high-quality days advance, bad results simplify and prioritize a repeat", () => {
  const d = neo();
  log(d, 0);
  log(d, 0);
  assert.equal(progress(d, recall).level, 0);
  log(d, 1);
  assert.equal(progress(d, recall).level, 1);
  log(d, 2, { hits: 1 });
  assert.equal(progress(d, recall).level, 0);
  assert.equal(plan(d, drafts)[3].slots[0].item.slug, "privolanie");
  log(d, 3, { busy: true });
  assert(progress(d, recall).lighter);
  log(d, 4, { mood: "unavený" });
  assert.equal(plan(d, drafts)[4].slots.length, 0);
  assert(plan(d, drafts)[5].slots.length);
  log(d, 5, { mood: "bolesť", tries: 0, hits: 0 });
  assert(plan(d, drafts).every((x) => !x.slots.length));
  assert.deepEqual(pack.parse([d]), [d]);
  assert.throws(() => pack.parse([d, d]));
});
test("Blocked profiles never receive a training session", () => {
  for (const patch of [
    { health: "po zákroku alebo obmedzený pohyb" },
    { risk: "panika pri samote" },
    { risk: "agresia alebo stráženie" },
    { problem: "bolí ho labka" },
  ]) {
    const d = neo();
    Object.assign(d.profile, patch);
    assert(plan(d, drafts).every((x) => x.blocked && !x.slots.length));
  }
});
function fixture() {
  const sql = new DatabaseSync(":memory:");
  sql.exec("CREATE TABLE partner_accounts(id TEXT PRIMARY KEY)");
  const ddl = readFileSync("docs/trainer/prepare.sql", "utf8");
  sql.exec(ddl);
  sql.exec(ddl);
  const db = {
    prepare(q) {
      const stmt = sql.prepare(q);
      let params = [];
      return {
        bind(...values) {
          params = values;
          return this;
        },
        first() {
          return stmt.get(...params);
        },
        run() {
          return { meta: stmt.run(...params) };
        },
        all() {
          return { results: stmt.all(...params) };
        },
      };
    },
  };
  return { db, sql };
}
test("D1 publication gate prevents skips, stale writes and editing reviewed copy", async () => {
  const { db, sql } = fixture();
  const save = (revision, action, content = recall, evidence = "") =>
    saveVersion(db, change.parse({ revision, action, content, evidence }), "test");
  assert.equal((await catalog(db)).length, 0);
  assert.equal((await catalog(db, true)).length, 52);
  assert.equal(await hasPublished(db), false);
  assert(!(await save(0, "published")));
  assert(await save(0, "draft"));
  assert(!(await save(0, "draft")));
  assert(!(await save(1, "verified")));
  assert(await save(1, "verified", recall, "Test fixture only, no real approval"));
  assert(!(await save(2, "approved", { ...recall, title: "Edited" })));
  assert(await save(2, "approved"));
  assert.equal((await catalog(db)).length, 0);
  assert(await save(3, "published"));
  assert.equal(await hasPublished(db), true);
  assert.equal((await catalog(db, false, recall.slug))[0].content.title, recall.title);
  assert(await save(4, "draft", { ...recall, title: "Edited" }));
  assert.equal((await catalog(db))[0].content.title, recall.title);
  assert(await save(5, "withdrawn"));
  assert.equal(await hasPublished(db), false);
  assert.equal((await catalog(db)).length, 0);
  sql.close();
});
test("One distinct editorial candidate per Bratislava date, never published automatically", async () => {
  const { db, sql } = fixture();
  for (const t of ["2026-12-30T23:00Z", "2026-12-31T22:59Z", "2026-12-31T23:00Z"])
    await daily(db, new Date(t));
  assert.equal(sql.prepare("SELECT COUNT(DISTINCT fingerprint) n FROM trainer_queue").get().n, 2);
  assert.equal((await catalog(db)).length, 0);
  sql.close();
});
test("An approved change to progression rules changes the personal plan without code changes", () => {
  const d = neo();
  const rule = { ...recall, minAttempts: 1, successPercent: 100, repeatDays: 3 };
  for (const n of [0, 1, 2]) log(d, n, { hits: 1, tries: 1 });
  assert.equal(progress(d, recall).level, 0);
  assert.equal(progress(d, rule).level, 1);
  assert.throws(() => program.parse({ ...rule, repeatDays: 0 }));
});
test("A goal stays mastered through optional high-quality maintenance", () => {
  const d = neo();
  for (let i = 0; i < 7; i++) log(d, i);
  assert(progress(d, recall).done);
  log(d, 7, { focus: "slabé" });
  assert(!progress(d, recall).done);
});
