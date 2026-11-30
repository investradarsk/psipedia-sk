import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { notionPageBelongsToDataSource } from "../lib/notion-sync-page-ownership.ts";
import { reconcileProfileFields, trustedProfileBaselineFromHashes } from "../lib/notion-profile-field-reconciliation.ts";

import {
  decideBidirectionalChange,
  differingAgendaSnapshotFields,
  matchCanonicalIdentity,
  stableAgendaSnapshotJson,
  stableSnapshotJson,
} from "../lib/notion-bidirectional-reconciliation.ts";
import {
  notionDataSourceMatchesCanonicalSchema,
  resolveNotionCanonicalTarget,
} from "../lib/notion-canonical-target.ts";
import {
  adoptionStatusFromNotion,
  adoptionPayload,
  agendaEditableFields,
  NOTION_MAIN_IMAGE_FIELDS,
  needsAdminMainImageBackfill,
  eventStatusFromNotion,
  assertGeminiEventNotionPublicationAllowed,
  helpStatusFromNotion,
  helpCaseMayEnterCanonicalSync,
  GEMINI_HELP_REVIEW_PROPERTY,
  GEMINI_HELP_REJECTION_PROPERTY,
  lostFoundStatusFromNotion,
  organizationStatusFromNotion,
  readyForCreate,
} from "../lib/notion-events-help-adapters.ts";
import { mergeNotionEventPriority, notionEventPriorityAEnabled } from "../lib/notion-event-priority.ts";
import { loadNotionBulkAdoptions, loadNotionBulkHelpCases } from "../lib/notion-bulk-sources.ts";
import { sameHelpFieldValue } from "../lib/notion-help-field-events.ts";
import { auditHelpSyncMappings, classifyHelpSyncCanonical, isHelpSyncCategoryOutOfDomain } from "../lib/notion-help-domain-boundary.ts";
import { gemini22PriorityEnabled, mergeGeminiHelpPriority, mergeGeminiDirectoryPriority } from "../lib/notion-gemini-22-priority.ts";
import { externalWorkerCategorySupported } from "../scripts/gemini-notion-category.mjs";
import {
  mergeNotionSeo,
  notionSeoPropertyNames,
  notionSeoPropertySchema,
  notionSeoSchemaExtensionFields,
  notionSeoSchemaExtensionIsDefault,
  notionSeoSourceProperties,
} from "../lib/notion-seo-contract.ts";

import {
  EVENT_NOTION_FOCUS_KEYWORD,
  withoutEventFocusKeyword,
  extendEventFocusKeywordBaseline,
  ignoreUnverifiedEmptyNotionEventKeyword,
} from "../lib/notion-event-focus-keyword.ts";

const definition = {
  key: "lost-found",
  label: "Stratené / nájdené",
  targetTitle: "Stratené a nájdené",
  titleProperty: "Názov",
  createIfMissing: true,
  createSchema: {
    "Názov": { title: {} },
    "Psipedia ID": { rich_text: {} },
    "URL Psipedia": { url: {} },
  },
};

function schema(title = "Názov") {
  return {
    [title]: { id: "title", type: "title", title: {} },
    "Psipedia ID": { id: "id", type: "rich_text", rich_text: {} },
    "URL Psipedia": { id: "url", type: "url", url: {} },
  };
}

class TargetDb {
  constructor() {
    this.target = null;
  }
  prepare(sql) {
    const statement = {
      args: [],
      bind(...args) {
        statement.args = args;
        return statement;
      },
      first: async () => {
        if (sql.includes("sqlite_master")) return { ok: 1 };
        if (sql.includes("FROM notion_agenda_targets")) return this.target;
        return null;
      },
      run: async () => {
        if (sql.includes("INSERT INTO notion_agenda_targets")) {
          this.target = {
            agenda: statement.args[0],
            database_id: statement.args[1],
            data_source_id: statement.args[2],
          };
        }
        return { meta: { changes: 1 } };
      },
    };
    return statement;
  }
}

function response(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("an empty Notion image cannot erase the uploaded Admin image in any Events/Help agenda", () => {
  const fields = {
    events: "Hlavný obrázok URL",
    organizations: "Hlavný obrázok URL",
    adoptions: "Hlavný obrázok URL",
    "help-cases": "Obrázok",
    "lost-found": "Hlavný obrázok",
  };
  assert.deepEqual(NOTION_MAIN_IMAGE_FIELDS, fields);
  for (const [agenda, field] of Object.entries(fields)) {
    const admin = { [field]: "https://psipedia.sk/media/posted.webp" };
    assert.equal(needsAdminMainImageBackfill(agenda, { [field]: "" }, admin), true);
    assert.equal(needsAdminMainImageBackfill(agenda, { [field]: null }, admin), true);
    assert.equal(needsAdminMainImageBackfill(agenda,
      { [field]: "https://example.org/replacement.webp" }, admin), false);
    assert.equal(needsAdminMainImageBackfill(agenda, { [field]: "" }, { [field]: "" }), false);
  }
});


test("a single Notion adoption field edit preserves D1-only public contacts and profile options", () => {
  const photoStyle = { mode: "crop", zoom: 1.2, x: 0.3, y: 0.7 };
  const existing = {
    status: "ACTIVE",
    breedName: "Labrador", breedId: 9,
    organizationId: null, organizationSlug: null,
    mainImage: "/media/adoption.jpg",
    thumbnailImageDisplay: photoStyle,
    detailImageDisplay: photoStyle,
    gallery: ["/media/adoption-other.jpg"],
    suitableForChildren: "YES", suitableForDogs: "NO",
    suitableForCats: "CONDITIONAL", suitableForOtherAnimals: "UNKNOWN",
    apartmentSuitable: false, beginnerSuitable: true,
    needsExperiencedOwner: true, vaccinationStatus: "UP_TO_DATE",
    chipped: true, neutered: false,
    adoptionRequirements: "Zabezpečená záhrada",
    contactEmail: "adopcia@example.sk", contactPhone: "+421900000000",
    contactUrl: "https://example.sk/adopcia",
    lastVerifiedAt: "2026-11-22T10:00:00Z",
  };
  const notion = {
    "Meno": "Luna", "Slug": "luna", "Stav": "Publikované",
    "Plemeno": "Labrador", "Organizácia": "Útulok",
    "Popis": "Upravený text z Notionu",
    "Hlavný obrázok URL": "https://psipedia.sk/media/adoption.jpg",
  };
  const payload = adoptionPayload(notion, existing, null);
  assert.equal(payload.description, "Upravený text z Notionu");
  for (const field of [
    "gallery", "thumbnailImageDisplay", "detailImageDisplay",
    "suitableForChildren", "suitableForDogs", "suitableForCats", "suitableForOtherAnimals",
    "apartmentSuitable", "beginnerSuitable", "needsExperiencedOwner",
    "vaccinationStatus", "chipped", "neutered", "adoptionRequirements",
    "contactEmail", "contactPhone", "contactUrl", "lastVerifiedAt",
  ]) assert.deepEqual(payload[field], existing[field], field + " must survive an unrelated Notion edit");
});

test("adoptions mirror existing Notion contact, care and compatibility fields without dropping optional numbers", async () => {
  const row = {
    id: 401, name: "Luna", slug: "luna", status: "ACTIVE",
    suitable_for_children: "YES", suitable_for_dogs: "NO",
    suitable_for_cats: "CONDITIONAL", suitable_for_other_animals: "UNKNOWN",
    vaccination_status: "UP_TO_DATE", adoption_requirements: "Bezpečný domov",
    contact_email: "utulok@example.sk", contact_phone: "+421900111222",
    contact_url: "https://example.sk/adopcia",
    approximate_age_months: null, weight: null,
  };
  const db={prepare(sql){
    assert.match(sql,/suitable_for_children/);
    assert.match(sql,/contact_email,contact_phone,contact_url/);
    return {async all(){return {results:[row]}}};
  }};
  const [source]=await loadNotionBulkAdoptions(db);
  const fields={
    "Vhodný k deťom": "YES", "Vhodný k psom": "NO",
    "Vhodný k mačkám": "CONDITIONAL", "Vhodný k iným zvieratám": "UNKNOWN",
    "Očkovanie": "UP_TO_DATE", "Podmienky adopcie": "Bezpečný domov",
    "Kontaktný e-mail": "utulok@example.sk", "Kontaktný telefón": "+421900111222",
    "Kontaktný odkaz": "https://example.sk/adopcia",
  };
  for(const [name,value] of Object.entries(fields)){
    assert.equal(source.properties[name],value,name);
    assert.ok(agendaEditableFields.adoptions.includes(name),name+" must be handled as a field event");
  }
  assert.equal(source.properties["Vek mesiace"],null);
  assert.equal(source.properties["Hmotnosť"],null);
});

test("Notion adoption change updates only authorized fields while retaining unrelated canonical data",()=>{
  const existing={
    status:"ACTIVE",contactEmail:"povodne@example.sk",contactPhone:"0900123456",
    contactUrl:"https://example.sk/povodne",adoptionRequirements:"Stará podmienka",
    suitableForChildren:"UNKNOWN",suitableForDogs:"UNKNOWN",suitableForCats:"UNKNOWN",
    suitableForOtherAnimals:"UNKNOWN",vaccinationStatus:"UNKNOWN",
    mainImage:"/media/old.webp",gallery:["/media/extra.webp"],
    lastVerifiedAt:"2026-11-20T09:00:00.000Z",
  };
  const changed={
    "Meno":"Luna","Slug":"luna","Stav":"Publikované",
    "Kontaktný e-mail":"novy@example.sk","Vhodný k psom":"YES",
    "Podmienky adopcie":"Záhrada nie je podmienkou",
  };
  const payload=adoptionPayload(changed,existing,null);
  assert.equal(payload.contactEmail,"novy@example.sk");
  assert.equal(payload.suitableForDogs,"YES");
  assert.equal(payload.adoptionRequirements,"Záhrada nie je podmienkou");
  assert.equal(payload.contactPhone,existing.contactPhone);
  assert.equal(payload.contactUrl,existing.contactUrl);
  assert.equal(payload.suitableForChildren,existing.suitableForChildren);
  assert.equal(payload.vaccinationStatus,existing.vaccinationStatus);
  assert.deepEqual(payload.gallery,existing.gallery);
  assert.equal(payload.lastVerifiedAt,existing.lastVerifiedAt);
});

test("lost/found inbound Notion edits compare date instants, not timezone display strings",()=>{
  assert.equal(sameHelpFieldValue("lost-found", "Naposledy videný",
    "2026-11-22T16:00:00.000Z", "2026-11-22T17:00:00+01:00"), true);
  assert.equal(sameHelpFieldValue("lost-found", "Naposledy videný",
    "2026-11-22T16:00:00Z", "2026-11-22T18:00:00+01:00"), false);
  assert.equal(sameHelpFieldValue("lost-found", "Popis", "Upravený opis", "Iný opis"), false);
  assert.equal(sameHelpFieldValue("adoptions", "Popis", "Rovnaký opis", "Rovnaký opis"), true);
});

test("unchanged snapshot stays unchanged", () => {
  assert.equal(decideBidirectionalChange({
    baselineHash: "a",
    notionHash: "a",
    psipediaHash: "a",
  }).decision, "UNCHANGED");
});

test("Notion-only change pulls from Notion", () => {
  assert.equal(decideBidirectionalChange({
    baselineHash: "a",
    notionHash: "b",
    psipediaHash: "a",
  }).decision, "PULL_NOTION");
});

test("Psipedia-only change pushes to Notion", () => {
  assert.equal(decideBidirectionalChange({
    baselineHash: "a",
    notionHash: "a",
    psipediaHash: "b",
  }).decision, "PUSH_PSIPEDIA");
});

test("simultaneous change fails closed as CONFLICT", () => {
  const state = decideBidirectionalChange({
    baselineHash: "a",
    notionHash: "b",
    psipediaHash: "c",
  });
  assert.equal(state.decision, "CONFLICT");
  assert.equal(state.notionChanged, true);
  assert.equal(state.psipediaChanged, true);
});

test("equal current snapshots can safely rebaseline after optional schema growth", () => {
  const state = decideBidirectionalChange({
    baselineHash: "legacy-shape",
    notionHash: "expanded-shape",
    psipediaHash: "expanded-shape",
  });
  assert.equal(state.decision, "UNCHANGED");
  assert.equal(state.notionChanged, true);
  assert.equal(state.psipediaChanged, true);
});

test("identity bootstraps primarily by Psipedia ID", () => {
  const result = matchCanonicalIdentity("12", "https://psipedia.sk/x/12", [
    { id: "p1", psipediaId: "12", url: "https://psipedia.sk/other" },
  ]);
  assert.equal(result.kind, "MATCH");
  assert.equal(result.matchedBy, "id");
});

test("identity falls back to canonical URL when ID is missing", () => {
  const result = matchCanonicalIdentity("12", "https://psipedia.sk/x/12/", [
    { id: "p1", psipediaId: "", url: "https://psipedia.sk/x/12" },
  ]);
  assert.equal(result.kind, "MATCH");
  assert.equal(result.matchedBy, "url");
});

test("URL recovery cannot attach a page claiming a different canonical ID", () => {
  const result = matchCanonicalIdentity("12", "https://psipedia.sk/x/12", [
    { id: "other-profile", psipediaId: "99", url: "https://psipedia.sk/x/12/" },
  ]);
  assert.deepEqual(result, {
    kind: "CONFLICT",
    pageIds: ["other-profile"],
    reason: "IDENTITY_MISMATCH",
  });
});

test("duplicate Psipedia ID is a conflict", () => {
  const result = matchCanonicalIdentity("12", "https://psipedia.sk/x/12", [
    { id: "p1", psipediaId: "12", url: "https://psipedia.sk/x/12" },
    { id: "p2", psipediaId: "12", url: "https://psipedia.sk/x/other" },
  ]);
  assert.deepEqual(result, {
    kind: "CONFLICT",
    pageIds: ["p1", "p2"],
    reason: "DUPLICATE_ID",
  });
});

test("duplicate canonical URL is a conflict", () => {
  const result = matchCanonicalIdentity("12", "https://psipedia.sk/x/12", [
    { id: "p1", psipediaId: "", url: "https://psipedia.sk/x/12" },
    { id: "p2", psipediaId: "", url: "https://psipedia.sk/x/12/" },
  ]);
  assert.equal(result.kind, "CONFLICT");
  assert.equal(result.reason, "DUPLICATE_URL");
});

test("ID and URL pointing at different pages is a conflict", () => {
  const result = matchCanonicalIdentity("12", "https://psipedia.sk/x/12", [
    { id: "p1", psipediaId: "12", url: "https://psipedia.sk/x/other" },
    { id: "p2", psipediaId: "", url: "https://psipedia.sk/x/12" },
  ]);
  assert.equal(result.kind, "CONFLICT");
  assert.equal(result.reason, "IDENTITY_MISMATCH");
});

test("same title is irrelevant to canonical identity", () => {
  const result = matchCanonicalIdentity("2", "https://psipedia.sk/x/2", [
    { id: "p1", psipediaId: "1", url: "https://psipedia.sk/x/1" },
  ]);
  assert.equal(result.kind, "NONE");
});

test("stable snapshot normalizes key order and line endings", () => {
  assert.equal(
    stableSnapshotJson({ z: "a\r\nb", a: " x " }),
    stableSnapshotJson({ a: "x", z: "a\nb" }),
  );
});

test("Lost/Found baseline treats equivalent timezone-aware instants as equal", () => {
  assert.equal(
    stableAgendaSnapshotJson("lost-found", {
      "Naposledy videný": "2026-09-25T17:27:00+02:00",
      "Meno psa": "sdfsdf",
    }),
    stableAgendaSnapshotJson("lost-found", {
      "Naposledy videný": "2026-09-25T15:27:00.000Z",
      "Meno psa": "sdfsdf",
    }),
  );
});

test("Lost/Found baseline still detects a genuinely different instant", () => {
  const fields = differingAgendaSnapshotFields(
    "lost-found",
    { "Naposledy videný": "2026-09-25T17:27:00+02:00", "Mesto": "trnava" },
    { "Naposledy videný": "2026-09-25T15:28:00.000Z", "Mesto": "trnava" },
  );
  assert.deepEqual(fields, ["Naposledy videný"]);
});

test("existing agenda hash semantics are unchanged outside Lost/Found", () => {
  const local = { "Naposledy videný": "2026-09-25T17:27:00+02:00" };
  const utc = { "Naposledy videný": "2026-09-25T15:27:00.000Z" };
  assert.notEqual(
    stableAgendaSnapshotJson("events", local),
    stableAgendaSnapshotJson("events", utc),
  );
});

test("default Notion data source with only Name is not canonical", () => {
  assert.equal(notionDataSourceMatchesCanonicalSchema({
    properties: { Name: { type: "title", title: {} } },
  }, definition), false);
});

test("canonical Psipedia data source requires title, Psipedia ID and URL", () => {
  assert.equal(notionDataSourceMatchesCanonicalSchema({
    properties: schema("Názov"),
  }, definition), true);
});

test("schema-aware resolver ignores default Name data source", async () => {
  const db = new TargetDb();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const pathname = new URL(String(url)).pathname;
    if (pathname.endsWith("/search")) {
      return response({
        results: [
          { id: "default-ds", object: "data_source", title: [{ plain_text: "Stratené a nájdené" }] },
          { id: "canonical-ds", object: "data_source", title: [{ plain_text: "Stratené a nájdené" }] },
        ],
      });
    }
    if (pathname.endsWith("/data_sources/default-ds")) {
      return response({ id: "default-ds", parent: { database_id: "db1" }, properties: { Name: { type: "title", title: {} } } });
    }
    if (pathname.endsWith("/data_sources/canonical-ds")) {
      return response({ id: "canonical-ds", parent: { database_id: "db1" }, properties: schema() });
    }
    throw new Error(`unexpected fetch ${pathname} ${init?.method ?? "GET"}`);
  };
  try {
    const target = await resolveNotionCanonicalTarget({
      database: db,
      bindings: { NOTION_API_TOKEN: "test" },
      definition,
      allowCreate: false,
      persist: false,
    });
    assert.equal(target.dataSourceId, "canonical-ds");
    assert.deepEqual(target.duplicateDataSourceIds, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("two canonical databases with same title select one and report the other, never delete", async () => {
  const db = new TargetDb();
  const originalFetch = globalThis.fetch;
  let deleteCalls = 0;
  globalThis.fetch = async (url, init) => {
    const pathname = new URL(String(url)).pathname;
    const method = init?.method ?? "GET";
    if (method === "DELETE") deleteCalls += 1;
    if (pathname.endsWith("/search")) {
      return response({
        results: [
          { id: "canonical-a", object: "data_source", title: [{ plain_text: "Stratené a nájdené" }] },
          { id: "canonical-b", object: "data_source", title: [{ plain_text: "Stratené a nájdené" }] },
        ],
      });
    }
    if (pathname.endsWith("/data_sources/canonical-a")) {
      return response({ id: "canonical-a", created_time: "2026-10-02T20:31:00.000Z", parent: { database_id: "db-a" }, properties: schema() });
    }
    if (pathname.endsWith("/data_sources/canonical-b")) {
      return response({ id: "canonical-b", created_time: "2026-10-02T20:32:00.000Z", parent: { database_id: "db-b" }, properties: schema() });
    }
    if (pathname.includes("/data_sources/canonical-") && pathname.endsWith("/query")) {
      return response({
        results: [{
          properties: {
            "Psipedia ID": { rich_text: [{ plain_text: "1" }] },
            "URL Psipedia": { url: "https://psipedia.sk/pomoc-psom/stratene-psy/test" },
          },
        }],
      });
    }
    throw new Error(`unexpected fetch ${pathname} ${method}`);
  };
  try {
    const target = await resolveNotionCanonicalTarget({
      database: db,
      bindings: { NOTION_API_TOKEN: "test" },
      definition,
      allowCreate: false,
      persist: false,
    });
    assert.equal(target.dataSourceId, "canonical-a");
    assert.deepEqual(target.duplicateDataSourceIds, ["canonical-b"]);
    assert.equal(deleteCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("create provisions exactly one initial data source and repeated execute is idempotent during search lag", async () => {
  const db = new TargetDb();
  const originalFetch = globalThis.fetch;
  let databaseCreates = 0;
  let dataSourceCreates = 0;
  let databaseCreateBody = null;
  globalThis.fetch = async (url, init) => {
    const pathname = new URL(String(url)).pathname;
    const method = init?.method ?? "GET";
    if (pathname.endsWith("/search")) {
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (body.filter?.value === "page") {
        return response({
          results: [{ id: "hub-page", object: "page", title: [{ plain_text: "Psipedia — Editorial Hub" }] }],
        });
      }
      // Simulate Notion Search API indexing lag forever.
      return response({ results: [] });
    }
    if (pathname.endsWith("/databases") && method === "POST") {
      databaseCreates += 1;
      databaseCreateBody = JSON.parse(String(init?.body ?? "{}"));
      return response({
        id: "new-db",
        data_sources: [{ id: "new-canonical-ds", name: "Stratené a nájdené" }],
      });
    }
    if (pathname.endsWith("/databases/new-db") && method === "GET") {
      return response({
        id: "new-db",
        data_sources: [{ id: "new-canonical-ds", name: "Stratené a nájdené" }],
      });
    }
    if (pathname.endsWith("/data_sources") && method === "POST") {
      dataSourceCreates += 1;
      throw new Error("resolver must not create a second data source");
    }
    if (pathname.endsWith("/data_sources/new-canonical-ds") && method === "GET") {
      return response({
        id: "new-canonical-ds",
        parent: { database_id: "new-db" },
        properties: schema(),
      });
    }
    throw new Error(`unexpected fetch ${pathname} ${method}`);
  };

  try {
    const first = await resolveNotionCanonicalTarget({
      database: db,
      bindings: { NOTION_API_TOKEN: "test" },
      definition,
      allowCreate: true,
      persist: true,
    });
    const second = await resolveNotionCanonicalTarget({
      database: db,
      bindings: { NOTION_API_TOKEN: "test" },
      definition,
      allowCreate: true,
      persist: true,
    });
    assert.equal(first.dataSourceId, "new-canonical-ds");
    assert.equal(second.dataSourceId, "new-canonical-ds");
    assert.equal(databaseCreates, 1);
    assert.equal(dataSourceCreates, 0);
    assert.deepEqual(databaseCreateBody?.initial_data_source?.properties, definition.createSchema);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("renderer-backed Notion SEO contract is limited to events and generic help", () => {
  const eventFields = Object.values(notionSeoPropertyNames.events);
  const helpFields = Object.values(notionSeoPropertyNames["help-cases"]);

  assert.deepEqual(eventFields, [
    "SEO title", "Meta description", "SEO kľúčové slovo", "Canonical URL", "Noindex",
    "OG title", "OG popis", "OG obrázok",
  ]);
  assert.deepEqual(helpFields, [
    "SEO title", "SEO popis", "Canonical URL", "Noindex",
    "OG title", "OG popis", "OG obrázok",
  ]);

  for (const field of eventFields) assert.equal(agendaEditableFields.events.includes(field), true);
  for (const field of helpFields) assert.equal(agendaEditableFields["help-cases"].includes(field), true);

  const unsupported = new Set([
    ...agendaEditableFields.organizations,
    ...agendaEditableFields.adoptions,
    ...agendaEditableFields["lost-found"],
  ]);
  for (const field of new Set([...eventFields, ...helpFields])) assert.equal(unsupported.has(field), false);
  assert.equal(eventFields.includes("Alt text obrázka"), false);
  assert.equal(helpFields.includes("Alt text obrázka"), false);
});

test("new Podujatia SEO keyword preserves verified historical baseline without erasing Admin data", () => {
  assert.equal(EVENT_NOTION_FOCUS_KEYWORD, "SEO kľúčové slovo");
  const before = { "SEO title": "Pôvodný titul", "Vstupné": "Zdarma" };
  const after = { ...before, [EVENT_NOTION_FOCUS_KEYWORD]: "" };
  assert.deepEqual(withoutEventFocusKeyword(after), before);
  assert.deepEqual(extendEventFocusKeywordBaseline(before), after);
  assert.equal(extendEventFocusKeywordBaseline({
    ...before, [EVENT_NOTION_FOCUS_KEYWORD]: "overená fráza",
  })[EVENT_NOTION_FOCUS_KEYWORD], "overená fráza");
  assert.equal(ignoreUnverifiedEmptyNotionEventKeyword(
    { [EVENT_NOTION_FOCUS_KEYWORD]: "" },
    { [EVENT_NOTION_FOCUS_KEYWORD]: "platná fráza" },
  )[EVENT_NOTION_FOCUS_KEYWORD], "platná fráza");
  assert.equal(ignoreUnverifiedEmptyNotionEventKeyword(
    { [EVENT_NOTION_FOCUS_KEYWORD]: "nová fráza" },
    { [EVENT_NOTION_FOCUS_KEYWORD]: "platná fráza" },
  )[EVENT_NOTION_FOCUS_KEYWORD], "nová fráza");
});

test("Notion SEO schema uses optional text/url/checkbox properties and defaults Noindex false", () => {
  const schema = notionSeoPropertySchema("events");
  assert.deepEqual(schema["SEO title"], { rich_text: {} });
  assert.deepEqual(schema["Meta description"], { rich_text: {} });
  assert.deepEqual(schema["SEO kľúčové slovo"], { rich_text: {} });
  assert.deepEqual(schema["Canonical URL"], { url: {} });
  assert.deepEqual(schema.Noindex, { checkbox: {} });
  assert.deepEqual(schema["OG obrázok"], { url: {} });

  const source = notionSeoSourceProperties("events", { focusKeyword: "psie preteky" }, "");
  assert.equal(source.Noindex, false);
  assert.equal(source["SEO kľúčové slovo"], "psie preteky");

  assert.deepEqual(notionSeoSchemaExtensionFields("events"), [
    "Canonical URL", "Noindex", "OG title", "OG popis", "OG obrázok",
  ]);
  assert.deepEqual(notionSeoSchemaExtensionFields("help-cases"), [
    "SEO title", "SEO popis", "Canonical URL", "Noindex",
    "OG title", "OG popis", "OG obrázok",
  ]);
  assert.equal(notionSeoSchemaExtensionIsDefault("events", {
    "Canonical URL": "",
    Noindex: false,
    "OG title": "",
    "OG popis": "",
    "OG obrázok": "",
  }), true);
  assert.equal(notionSeoSchemaExtensionIsDefault("events", {
    "Canonical URL": "",
    Noindex: false,
    "OG title": "Ručný override",
    "OG popis": "",
    "OG obrázok": "",
  }), false);
});

test("empty Notion SEO values clear the override to fallback while absent fields preserve canonical values", () => {
  const existing = {
    title: "Pôvodný title",
    description: "Pôvodný popis",
    canonicalUrl: "https://psipedia.sk/podujatia/povodny",
    noindex: true,
    ogTitle: "Pôvodný OG",
    ogDescription: "Pôvodný OG popis",
    ogImage: "/images/povodny.webp",
    focusKeyword: "pôvodná fráza",
  };

  const merged = mergeNotionSeo("events", {
    "SEO title": "",
    "SEO kľúčové slovo": "",
    Noindex: false,
    "OG popis": "",
  }, existing);

  assert.equal(merged.title, "");
  assert.equal(merged.noindex, false);
  assert.equal(merged.ogDescription, "");
  assert.equal(merged.description, existing.description);
  assert.equal(merged.canonicalUrl, existing.canonicalUrl);
  assert.equal(merged.ogTitle, existing.ogTitle);
  assert.equal(merged.ogImage, existing.ogImage);
  assert.equal(merged.focusKeyword, "pôvodná fráza");
  assert.equal(mergeNotionSeo("events", { "SEO kľúčové slovo": "nová fráza" }, existing).focusKeyword, "nová fráza");
});

test("bulk backfill extends only existing safe Notion schemas and does not require D1 schema work", async () => {
  const source = await readFile(new URL("../lib/notion-bulk-backfill.ts", import.meta.url), "utf8");
  assert.match(source, /extendSchema: notionSeoPropertySchema\("events"\)/);
  assert.match(source, /extendSchema: notionSeoPropertySchema\("help-cases"\)/);
  assert.match(source, /method: "PATCH"[\s\S]*JSON\.stringify\(\{ properties \}\)/);
  assert.doesNotMatch(source, /extendSchema: notionSeoPropertySchema\("organizations"\)/);
  assert.doesNotMatch(source, /extendSchema: notionSeoPropertySchema\("adoptions"\)/);
  assert.doesNotMatch(source, /extendSchema: notionSeoPropertySchema\("lost-found"\)/);
});

test("bidirectional sync seeds only untouched newly-added SEO fields from canonical Psipedia", async () => {
  const source = await readFile(new URL("../lib/notion-events-help-sync.ts", import.meta.url), "utf8");
  assert.match(source, /notionSeoSchemaExtensionIsDefault/);
  assert.match(source, /mapping\.content_hash === legacyCanonicalHash/);
  assert.match(source, /mapping\.content_hash === legacyNotionHash/);
  assert.match(source, /summary\.pushedToNotion \+= 1/);
});

test("status mapping preserves agenda-specific lifecycle semantics", () => {
  assert.equal(eventStatusFromNotion("Publikované"), "published");
  assert.equal(eventStatusFromNotion("Ready"), "draft");
  assert.equal(organizationStatusFromNotion("Publikované"), "PUBLISHED");
  assert.equal(organizationStatusFromNotion("Archív"), "ARCHIVED");
  assert.equal(adoptionStatusFromNotion("Rezervované"), "RESERVED");
  assert.equal(adoptionStatusFromNotion("Archív", "ADOPTED"), "ADOPTED");
  assert.equal(helpStatusFromNotion("published"), "published");
  assert.equal(lostFoundStatusFromNotion("RESOLVED"), "RESOLVED");
  assert.equal(lostFoundStatusFromNotion("REJECTED"), "REJECTED");
});

test("create-from-Notion gate keeps event/org/adoption Ready and validates help/lost identity fields", () => {
  assert.equal(readyForCreate("events", { Stav: "Ready" }), true);
  assert.equal(readyForCreate("events", { Stav: "Publikované" }), false);
  assert.equal(readyForCreate("organizations", { Stav: "Ready" }), true);
  assert.equal(readyForCreate("adoptions", { Stav: "Ready" }), true);
  assert.equal(readyForCreate("help-cases", { Názov: "X", Slug: "x", Kategória: "zbierky" }), true);
  assert.equal(readyForCreate("lost-found", { Názov: "X", Slug: "x", Typ: "LOST" }), false);
  assert.equal(readyForCreate("lost-found", { Názov: "X", Slug: "x", Typ: "LOST", "Psipedia stav": "DRAFT" }), false);
  assert.equal(readyForCreate("lost-found", { Názov: "X", Slug: "x", Typ: "LOST", "Psipedia stav": "ARCHIVED" }), false);
  assert.equal(readyForCreate("lost-found", { Názov: "X", Slug: "x", Typ: "LOST", "Psipedia stav": "PENDING" }), true);
});

test("migration is additive and persists agenda mapping plus target identity", async () => {
  const sql = await readFile(new URL("../drizzle/0108_notion_events_help_bidirectional_sync.sql", import.meta.url), "utf8");
  assert.match(sql, /ALTER TABLE event_notion_sync ADD COLUMN psipedia_updated_at TEXT/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS notion_agenda_sync/);
  assert.match(sql, /UNIQUE \(agenda, entity_id\)/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS notion_agenda_targets/);
  assert.doesNotMatch(sql, /\bDROP\b|\bDELETE\b/i);
});

test("domain adapters use existing canonical write APIs instead of direct table mutation", async () => {
  const source = await readFile(new URL("../lib/notion-events-help-adapters.ts", import.meta.url), "utf8");
  for (const expected of [
    "createManagedEvent",
    "updateManagedEvent",
    "createOrganizationFromAdmin",
    "updateOrganizationFromAdmin",
    "createOrganizationLocationFromAdmin",
    "updateOrganizationLocationFromAdmin",
    "createAdoptionFromAdmin",
    "updateAdoptionFromAdmin",
    "createManagedHelpCase",
    "updateManagedHelpCase",
    "createAdminDogReport",
    "updateAdminDogReport",
  ]) {
    assert.match(source, new RegExp(expected));
  }
  assert.doesNotMatch(source, /DELETE FROM/);
});

test("organization Notion snapshot prefers canonical public SITE and falls back deterministically", async () => {
  const source = await readFile(new URL("../lib/notion-bulk-sources.ts", import.meta.url), "utf8");
  assert.match(source, /FROM organization_locations l WHERE l\.organization_id=o\.id/);
  assert.match(source, /ORDER BY CASE WHEN l\.role='SITE' THEN 0 ELSE 1 END,/);
  assert.match(source, /l\.is_primary DESC,l\.sort_order ASC,l\.id ASC/);
  assert.match(source, /geo\.geo_public_visibility='EXACT_PUBLIC'/);
  assert.doesNotMatch(source, /FROM organization_locations ORDER BY id ASC/);
});

test("worker reuses hourly scheduler and suppresses legacy event sync when bidirectional sync is enabled", async () => {
  const source = await readFile(new URL("../worker/index.ts", import.meta.url), "utf8");
  assert.match(source, /runNotionEventsHelpSyncSweep/);
  assert.match(source, /NOTION_EVENTS_HELP_BIDIRECTIONAL_SYNC_ENABLED/);
  assert.match(source, /notionEventsHelpEnabled[\s\S]*runNotionEventSyncSweep/);
  assert.equal((source.match(/const ADMIN_PUSH_CRON/g) ?? []).length, 1);
});

test("sync endpoint requires explicit confirmation for write modes", async () => {
  const source = await readFile(new URL("../app/api/admin/notion-events-help-sync/route.ts", import.meta.url), "utf8");
  assert.match(source, /NOTION_EVENTS_HELP_BOOTSTRAP/);
  assert.match(source, /NOTION_EVENTS_HELP_SYNC/);
  assert.match(source, /requireAdminMutation/);
});

test("Directory sync implementation is not rewritten by this workstream", async () => {
  const directory = await readFile(new URL("../lib/notion-directory-sync.ts", import.meta.url), "utf8");
  assert.match(directory, /directory_notion_sync/);
  assert.match(directory, /content_hash/);
  assert.match(directory, /notion_last_edited_time/);
  assert.match(directory, /psipedia_updated_at/);
});

test("P0 publication gate: Gemini draft cannot become published through Notion",async()=>{
  const observed=[];
  const db={prepare(sql) {
    observed.push(sql);
    return {bind(id) {
      assert.equal(id,77);
      return {first:async()=>({id:42})};
    }};
  }};
  await assert.rejects(
    ()=>assertGeminiEventNotionPublicationAllowed(db,77,"draft","Publikované"),
    /GEMINI_EVENT_NOTION_PUBLICATION_BLOCKED/,
  );
  assert.equal(observed.length,1);
  // Non-publishing Notion updates preserve legacy semantics without extra query.
  await assertGeminiEventNotionPublicationAllowed(db,77,"draft","Koncept");
  // Once manually published, normal bidirectional sync resumes.
  await assertGeminiEventNotionPublicationAllowed(db,77,"published","Publikované");
  assert.equal(observed.length,1);
  const nonGemini={prepare:()=>({bind:()=>({first:async()=>null})})};
  await assertGeminiEventNotionPublicationAllowed(nonGemini,77,"draft","Publikované");
});


test("Help Gemini moderation gate: only reviewed concepts import; manual legacy flow retained", () => {
  assert.equal(GEMINI_HELP_REVIEW_PROPERTY, "Gemini kontrola");
  assert.equal(GEMINI_HELP_REJECTION_PROPERTY, "Dôvod odmietnutia");
  const evidence = "Obsah\n\nDôkazy:\nhttps://source.example/dog";
  for (const state of ["", "Na kontrolu", "Odmietnuté"]) {
    assert.equal(helpCaseMayEnterCanonicalSync(state, evidence), false, state);
  }
  assert.equal(helpCaseMayEnterCanonicalSync("Schválené", evidence), true);
  assert.equal(helpCaseMayEnterCanonicalSync(undefined, evidence), false,
    "pre-schema worker concept with evidence must be held back");
  assert.equal(helpCaseMayEnterCanonicalSync(undefined, "Manuálne vytvorený záznam"), true,
    "pre-existing manual Notion records must remain eligible");
  assert.equal(helpCaseMayEnterCanonicalSync("Odmietnuté", "Manuálne vytvorený záznam"), false);
  assert.equal(helpCaseMayEnterCanonicalSync("Nepodporované", evidence), false);
  assert.equal(readyForCreate("help-cases", { Názov: "X", Slug: "x", Kategória: "zbierky" }), true,
    "base canonical required-fields contract remains unchanged");
});

test("Events Notion A: nonempty editorial updates win without clearing canonical fields", () => {
  const canonical = {
    "Názov": "Výstava", "Slug": "stable-event-url", "Stav": "Publikované",
    "Typ podujatia": "Iné", "Perex": "Pôvodný krátky popis",
    "Popis": "Pôvodný text", "Praktické info": "Pôvodné informácie",
    "Web": "https://psipedia.sk/", "Registrácia": "https://registracia.example/",
    "Miesto": "Agrokomplex", "Mesto": "Nitra", "Kraj": "Nitriansky kraj",
    "Adresa": "Výstavná 4", "Zrušené": true, "Noindex": true,
  };
  const notion = {
    "Názov": "Výstava aktualizovaná", "Slug": "bad-new-url", "Stav": "Nápad",
    "Typ podujatia": "Výstava", "Perex": "Lepší popis z Notionu",
    "Popis": "Upravený popis", "Praktické info": "  ", "Web": "",
    "Registrácia": null, "Miesto": "Výstavisko Agrokomplex Nitra",
    "Mesto": "Nitra", "Kraj": "", "Adresa": "", "Zrušené": false,
    "Noindex": false,
  };
  const result = mergeNotionEventPriority({ canonical, notion, confirmedGooglePlace: false });
  assert.equal(result["Názov"], "Výstava aktualizovaná");
  assert.equal(result["Typ podujatia"], "Výstava");
  assert.equal(result["Perex"], "Lepší popis z Notionu");
  assert.equal(result["Popis"], "Upravený popis");
  assert.equal(result["Praktické info"], "Pôvodné informácie");
  assert.equal(result["Registrácia"], canonical["Registrácia"]);
  assert.equal(result["Web"], canonical["Web"]);
  assert.equal(result["Adresa"], "Výstavná 4");
  assert.equal(result["Kraj"], "Nitriansky kraj");
  assert.equal(result["Miesto"], "Výstavisko Agrokomplex Nitra");
  assert.equal(result["Stav"], "Publikované");
  assert.equal(result["Slug"], "stable-event-url");
  assert.equal(result["Zrušené"], false); // Explicit checkbox false is not empty.
  assert.equal(result["Noindex"], false);
  assert.equal(canonical["Popis"], "Pôvodný text");
  assert.equal(notion["Popis"], "Upravený popis");
});

test("Events Notion A: confirmed Google locks ALL location fields, not editorial fields", () => {
  const canonical = {
    "Adresa": "Google-confirmed address", "Miesto": "Google-confirmed venue",
    "Mesto": "Vysoké Tatry", "Kraj": "Prešovský kraj",
    "Popis": "Pôvodný popis", "Perex": "Pôvodný perex",
  };
  const notion = {
    "Adresa": "Different", "Miesto": "Different",
    "Mesto": "Bratislava", "Kraj": "Bratislavský kraj",
    "Popis": "Kvalitnejší popis", "Perex": "",
  };
  const merged = mergeNotionEventPriority({ canonical, notion, confirmedGooglePlace: true });
  for (const field of ["Adresa", "Miesto", "Mesto", "Kraj"]) {
    assert.equal(merged[field], canonical[field]);
  }
  assert.equal(merged["Popis"], "Kvalitnejší popis");
  assert.equal(merged["Perex"], "Pôvodný perex");
  const unconfirmed = mergeNotionEventPriority({ canonical, notion, confirmedGooglePlace: false });
  assert.equal(unconfirmed["Adresa"], "Different");
});

test("Events Notion A: missing values never erase values; 0 and false remain explicit", () => {
  const canonical = { "Popis": "Saved", "Čas začiatku": "09:00", "Nulový údaj": 10, "Zrušené": true };
  const notion = { "Popis": null, "Čas začiatku": "\t\n", "Nulový údaj": 0, "Zrušené": false, "Cudzie pole": "ignored" };
  const merged = mergeNotionEventPriority({ canonical, notion, confirmedGooglePlace: false });
  assert.deepEqual(merged, { "Popis": "Saved", "Čas začiatku": "09:00", "Nulový údaj": 0, "Zrušené": false });
});

test("Events Notion A remains disabled without explicit separate production gate", () => {
  assert.equal(notionEventPriorityAEnabled(undefined), false);
  assert.equal(notionEventPriorityAEnabled("false"), false);
  assert.equal(notionEventPriorityAEnabled(" true "), true);
  assert.equal(notionEventPriorityAEnabled("1"), true);
});

test("Gemini 22 priority A is disabled until separately enabled", () => {
  assert.equal(gemini22PriorityEnabled(undefined), false);
  assert.equal(gemini22PriorityEnabled("false"), false);
  assert.equal(gemini22PriorityEnabled(" true "), true);
});

test("Gemini 22 Help priority preserves publication, identity, review and privacy", () => {
  for (const agenda of ["organizations", "adoptions", "help-cases", "lost-found"]) {
    const canonical = {
      "Názov": "Original", "Popis": "Short", "Slug": "stable-id",
      "Stav": "Publikované", "Psipedia stav": "Publikované",
      "Mesto": "Vysoké Tatry", "Okres": "Poprad", "Kraj": "Prešovský kraj",
      "Latitude": 49.2, "Longitude": 20.3, "Presnosť lokality": "APPROXIMATE",
      "Verejný kontakt": "Private admin-approved", "Organizácia": "Pôvodná organizácia",
      "Vyriešené": true, "Urgentné": true, "Typ": "LOST", "Kategória": "docasna-opatera",
      "Perex": "Already full",
    };
    const notion = {
      "Názov": "Repaired by Notion", "Popis": "Updated detailed information",
      "Slug": "unsafe-new-url", "Stav": "Nápad", "Psipedia stav": "Koncept",
      "Mesto": "Bratislava", "Okres": "Bratislava", "Kraj": "Bratislavský kraj",
      "Latitude": 0, "Longitude": 0, "Presnosť lokality": "EXACT",
      "Verejný kontakt": "Do not publish", "Organizácia": "Changed",
      "Vyriešené": false, "Urgentné": false, "Typ": "FOUND", "Kategória": "zbierky",
      "Perex": "",
    };
    const merged = mergeGeminiHelpPriority({ agenda, canonical, notion, confirmedGooglePlace: true });
    assert.equal(merged["Názov"], "Repaired by Notion", agenda);
    assert.equal(merged["Popis"], "Updated detailed information", agenda);
    assert.equal(merged["Perex"], "Already full", agenda);
    assert.equal(merged["Slug"], "stable-id", agenda);
    assert.equal(merged["Stav"], "Publikované", agenda);
    assert.equal(merged["Psipedia stav"], "Publikované", agenda);
    assert.equal(merged["Mesto"], "Vysoké Tatry", agenda);
    assert.equal(merged["Kraj"], "Prešovský kraj", agenda);
    assert.equal(merged["Latitude"], 49.2, agenda);
    assert.equal(merged["Longitude"], 20.3, agenda);
    assert.equal(merged["Verejný kontakt"], "Private admin-approved", agenda);
    assert.equal(merged["Vyriešené"], true, agenda);
    assert.equal(merged["Urgentné"], true, agenda);
    if (agenda === "adoptions") assert.equal(merged["Organizácia"], "Pôvodná organizácia");
    if (agenda === "help-cases") assert.equal(merged["Kategória"], "docasna-opatera");
    if (agenda === "lost-found") assert.equal(merged["Typ"], "LOST");
  }
});

test("Gemini 22 Help: unconfirmed locations can receive nonempty Notion updates", () => {
  const canonical = { "Mesto": "Nitra", "Kraj": "Nitriansky kraj", "Popis": "Old", "Perex": "saved" };
  const notion = { "Mesto": "Trnava", "Kraj": "", "Popis": "Edited", "Perex": null };
  const merged = mergeGeminiHelpPriority({
    agenda: "organizations", canonical, notion, confirmedGooglePlace: false,
  });
  assert.deepEqual(merged, { "Mesto": "Trnava", "Kraj": "Nitriansky kraj", "Popis": "Edited", "Perex": "saved" });
});

test("Gemini 22: all 10 Directory, 6 Events and 6 Help category routes retain existing mappings", () => {
  const categoryGroups = [
    ["directory", ["veterinari","treneri","kynologicke-kluby","chovatelske-kluby",
      "chovatelske-stanice","salony-a-sluzby","hotely-a-opatrovanie",
      "vencenie","fyzioterapia","dalsie-sluzby"]],
    ["events", ["vystavy","preteky","seminare","treningy","stretnutia","dalsie"]],
    ["help", ["docasna-opatera","zbierky","dobrovolnictvo","utulky","adopcia","stratene-a-najdene"]],
  ];
  let total = 0;
  for (const [section, slugs] of categoryGroups) {
    for (const slug of slugs) {
      assert.equal(externalWorkerCategorySupported(section + "." + slug), true, section + "." + slug);
      total += 1;
    }
  }
  assert.equal(total, 22);
});

test("Gemini Directory A: fill only nonempty Notion editorial fields; never demote Google location", () => {
  const current = {
    slug:"id", category:"veterinari", status:"published", name:"Original",
    excerpt:"Original excerpt", description:"Old description",
    services:["chirurgia"], city:"Nitra", region:"Nitriansky kraj",
    address:"Výstavná 4", confirmedServiceLocation:true, verified:true,
    seo:{title:"Old SEO",description:"Existing SEO",noindex:true},
  };
  const notion = {
    slug:"new-url", category:"salony-a-sluzby", status:"draft", name:"New name",
    excerpt:"", description:"Better description",
    services:[], city:"Bratislava", region:"Bratislavský kraj",
    address:"Different address", confirmedServiceLocation:false, verified:false,
    seo:{title:"New SEO",description:"",noindex:false},
  };
  const merged = mergeGeminiDirectoryPriority({
    canonical: current, notion, confirmedGooglePlace: true,
  });
  assert.equal(merged.slug,"id");
  assert.equal(merged.category,"veterinari");
  assert.equal(merged.status,"published");
  assert.equal(merged.name,"New name");
  assert.equal(merged.excerpt,"Original excerpt");
  assert.equal(merged.description,"Better description");
  assert.deepEqual(merged.services,["chirurgia"]);
  assert.equal(merged.city,"Nitra");
  assert.equal(merged.address,"Výstavná 4");
  assert.equal(merged.confirmedServiceLocation,true);
  assert.equal(merged.verified,true);
  assert.equal(merged.seo.title,"New SEO");
  assert.equal(merged.seo.description,"Existing SEO");
  assert.equal(merged.seo.noindex,true);
});


/** Real SQLite + D1-shaped read-only adapter for the production category SQL.
 * No external Notion/Cloudflare calls and no writes performed by the sync code. */
function helpBoundaryFixture() {
  const db = new DatabaseSync(":memory:");
  const columns = [
    "id", "slug", "title", "category", "status", "excerpt", "description",
    "organization", "dog_name", "breed", "age_note", "city", "region",
    "location_note", "reported_date", "deadline_date", "action_label",
    "action_url", "contact_note", "goal_amount", "raised_amount",
    "image_url", "urgent", "resolved", "created_at", "updated_at",
    "published_at", "seo_json", "created_by",
  ];
  db.exec(`CREATE TABLE help_cases (
    ${columns.map((column) => column === "id" ? "id INTEGER PRIMARY KEY" : `"${column}" TEXT`).join(", ")}
  )`);
  db.exec(`CREATE TABLE notion_agenda_sync (
    agenda TEXT NOT NULL, entity_id INTEGER NOT NULL, notion_page_id TEXT NOT NULL,
    PRIMARY KEY (agenda, entity_id)
  )`);
  for (const [id, category] of [
    [136, "adopcia"], [138, "adopcia"], [140, "adopcia"],
    [141, "utulky"], [142, "stratene-a-najdene"],
    [200, "docasna-opatera"], [201, "zbierky"],
    [202, "dobrovolnictvo"], [203, "urgentne-pripady"],
  ]) {
    db.prepare("INSERT INTO help_cases(id,slug,title,category,status) VALUES(?,?,?,?,?)")
      .run(id, "item-" + id, "Case " + id, category, "draft");
  }
  for (const id of [136, 138, 140, 141, 142, 200, 201, 999]) {
    db.prepare("INSERT INTO notion_agenda_sync(agenda,entity_id,notion_page_id) VALUES(?,?,?)")
      .run("help-cases", id, "page-" + id);
  }
  let attemptedWrites = 0;
  const database = {
    prepare(sql) {
      if (!/^\s*(SELECT|PRAGMA)\b/i.test(sql)) {
        attemptedWrites += 1;
        throw new Error("Unexpected mutation in read-only domain boundary");
      }
      const statement = db.prepare(sql);
      const executor = (params) => ({
        all: async () => ({ results: statement.all(...params) }),
        first: async () => statement.get(...params) ?? null,
      });
      return {
        ...executor([]),
        bind: (...params) => executor(params),
      };
    },
  };
  return {
    db, database,
    attemptedWrites: () => attemptedWrites,
    mappings: () => db.prepare(
      "SELECT agenda,entity_id,notion_page_id FROM notion_agenda_sync ORDER BY entity_id"
    ).all(),
  };
}

test("Help domain boundary: real SQL loader only returns Admin-owned generic Help records", async () => {
  const h = helpBoundaryFixture();
  try {
    const sources = await loadNotionBulkHelpCases(h.database);
    assert.deepEqual(sources.map((row) => Number(row.id)), [200, 201, 202, 203]);
    h.db.prepare("INSERT INTO help_cases(id,slug,title,category,status,created_by) VALUES(?,?,?,?,?,?)")
      .run(204,"gemini-offline","Direct Gemini","zbierky","draft","gemini-direct+8@psipedia.sk");
    assert.deepEqual((await loadNotionBulkHelpCases(h.database)).map(row=>Number(row.id)),[200,201,202,203]);
    assert.equal(isHelpSyncCategoryOutOfDomain("adopcia"), true);
    assert.equal(isHelpSyncCategoryOutOfDomain("utulky"), true);
    assert.equal(isHelpSyncCategoryOutOfDomain("stratene-a-najdene"), true);
    assert.equal(isHelpSyncCategoryOutOfDomain("zbierky"), false);
    assert.equal(h.attemptedWrites(), 0);
  } finally {
    h.db.close();
  }
});

test("Help mapping audit distinguishes OUT_OF_DOMAIN from MISSING_CANONICAL without touching historical identities", async () => {
  const h = helpBoundaryFixture();
  try {
    const before = h.mappings();
    const first = await auditHelpSyncMappings(h.database);
    const again = await auditHelpSyncMappings(h.database);
    assert.deepEqual(again, first, "repeat sweeps must be read-only and idempotent");
    assert.deepEqual({ outOfDomain: first.outOfDomain, missingCanonical: first.missingCanonical }, {
      outOfDomain: 5, missingCanonical: 1,
    });
    assert.deepEqual(first.issues.map((item) => [item.entityId, item.reason]), [
      [136, "OUT_OF_DOMAIN"], [138, "OUT_OF_DOMAIN"], [140, "OUT_OF_DOMAIN"],
      [141, "OUT_OF_DOMAIN"], [142, "OUT_OF_DOMAIN"], [999, "MISSING_CANONICAL"],
    ]);
    assert.equal(await classifyHelpSyncCanonical(h.database, 136), "OUT_OF_DOMAIN");
    assert.equal(await classifyHelpSyncCanonical(h.database, 200), "IN_DOMAIN");
    assert.equal(await classifyHelpSyncCanonical(h.database, 999), "MISSING_CANONICAL");
    assert.deepEqual(h.mappings(), before, "no deletion or remapping of historical rows");
    assert.equal(h.attemptedWrites(), 0);
  } finally {
    h.db.close();
  }
});

test("Help sweep fail-closed integration contracts preserve Gemini private review and emit aggregate diagnostics", async () => {
  const sync = await readFile(new URL("../lib/notion-events-help-sync.ts", import.meta.url), "utf8");
  const adapter = await readFile(new URL("../lib/notion-events-help-adapters.ts", import.meta.url), "utf8");
  assert.match(sync, /const audit = await auditHelpSyncMappings\(input\.database\)/);
  assert.match(sync, /summary\.conflicts \+= audit\.missingCanonical/);
  assert.match(sync, /if \(mappedPageIds\.has\(page\.id\)\) continue/);
  assert.match(sync, /isHelpSyncCategoryOutOfDomain\(clean\(pageProperty\(page, "Kategória"\)\)\)/);
  assert.match(sync, /event: "notion_help_domain_boundary"/);
  assert.match(sync, /summary\.domainBoundary\.mappedNotionOutOfDomain \+= 1/);
  assert.match(sync, /reason: "OUT_OF_DOMAIN"/);
  assert.match(sync, /trustedGeminiSourceIsPrivateDraft/);
  assert.match(adapter, /if \(domain === "OUT_OF_DOMAIN"\) throw new Error\("OUT_OF_DOMAIN"\)/);
  assert.match(adapter, /isHelpSyncCategoryOutOfDomain\(s\(values\["Kategória"\]\)\)/);
  assert.match(adapter, /if \(domain === "MISSING_CANONICAL"\) throw new Error\("MISSING_CANONICAL"\)/);
});

test("all Events and Help agendas share the verified Notion page ownership guard", async () => {
  const page = {
    id: "11111111-1111-4111-8111-111111111111",
    parent: { type: "data_source_id", data_source_id: "76d9ccde-5816-422c-bcfe-863ab69db080" },
  };
  const ds = "76d9ccde-5816-422c-bcfe-863ab69db080";
  assert.equal(notionPageBelongsToDataSource(page, ds), true);
  assert.equal(notionPageBelongsToDataSource({
    ...page, parent: { ...page.parent, data_source_id: ds.replaceAll("-", "") },
  }, ds), true);
  assert.equal(notionPageBelongsToDataSource(page, "3ed793fc-1d18-819c-bb39-000b753d0002"), false);
  assert.equal(notionPageBelongsToDataSource({ ...page, archived: true }, ds), false);
  assert.equal(notionPageBelongsToDataSource({ ...page, in_trash: true }, ds), false);
  assert.equal(notionPageBelongsToDataSource({
    ...page, parent: { type: "database_id", data_source_id: ds },
  }, ds), false);
  assert.equal(notionPageBelongsToDataSource({ id: page.id }, ds), false);
  assert.equal(notionPageBelongsToDataSource(page, "invalid-id"), false);

  const source = await readFile(new URL("../lib/notion-events-help-sync.ts", import.meta.url), "utf8");
  assert.match(source, /const writablePages = pages\.filter\(\(page\) =>[\s\S]*?notionPageBelongsToDataSource\(page, target\.dataSourceId!\)/);
  assert.match(source, /const identities = writablePages\.map\(identityPage\)/);
  assert.match(source, /const pagesById = new Map\(writablePages\.map/);
  assert.match(source, /for \(const page of writablePages\) \{/);
  assert.match(source, /notionPageBelongsToDataSource\(page,target\.dataSourceId!\)/);
  for (const agenda of ["events", "organizations", "adoptions", "help-cases", "lost-found"]) {
    assert.ok(agendaEditableFields[agenda], agenda);
  }
});

test("mapped Events/Help writeback evidence rejects wrong page ID, missing echo and stale content", async () => {
  const { requireNotionWritebackEvidence } = await import("../lib/notion-sync-writeback-evidence.ts");
  const good = { id: "notion-1", properties: { title: { type: "title" } } };
  const hashPage = async (page) => page.properties?.title ? "hash-good" : "hash-other";
  await requireNotionWritebackEvidence(good, "notion-1", "hash-good", hashPage);
  for (const [page, id, hash] of [
    [good, "notion-2", "hash-good"],
    [good, "notion-1", "hash-other"],
    [{ id: "notion-1" }, "notion-1", "hash-good"],
    [undefined, "notion-1", "hash-good"],
    [good, "", "hash-good"],
    [good, "notion-1", ""],
  ]) {
    await assert.rejects(
      requireNotionWritebackEvidence(page, id, hash, hashPage),
      /NOTION_EDITORIAL_WRITEBACK_ECHO_MISMATCH/,
    );
  }
});

test("every mapped Events/Help PATCH acknowledges only a verified editorial echo", async () => {
  const source = await readFile(new URL("../lib/notion-events-help-sync.ts", import.meta.url), "utf8");
  const start = source.indexOf("async function syncAgenda(");
  const end = source.indexOf("\nexport async function runNotionEventsHelpSyncSweep", start);
  const sweep = source.slice(start, end > start ? end : undefined);
  const calls = [...sweep.matchAll(/const written = await writeSourceToNotion\(\{[\s\S]*?\}\);/g)];
  // Eight mapped writebacks include the already-verified modern three-way path.
  assert.equal(calls.length, 8);
  for (const [index, match] of calls.entries()) {
    const next = sweep.slice(match.index + match[0].length,
      match.index + match[0].length + 1250);
    if (index === 1) {
      assert.match(next, /written\.id !== page\.id/);
      assert.match(next, /!written\.properties/);
      assert.match(next, /NOTION_EDITORIAL_WRITEBACK_ECHO_MISMATCH/);
    } else {
      assert.match(next, /await requireVerifiedMappedNotionWriteback\(\{/,
        "missing echo guard after mapped writeback " + index);
      assert.ok(next.indexOf("await requireVerifiedMappedNotionWriteback({") <
        next.indexOf("await saveMapping({"),
        "mapping must never advance before Notion proves writeback " + index);
    }
  }
});

test("all five Events/Help agendas fail closed on publication, privacy and concurrent edits", () => {
  const cases = [
    { agenda: "events", status: "Stav", sensitive: "Adresa", editable: "Popis" },
    { agenda: "organizations", status: "Stav", sensitive: "Adresa", editable: "Popis" },
    { agenda: "adoptions", status: "Stav", sensitive: "Organizácia", editable: "Popis" },
    { agenda: "help-cases", status: "Psipedia stav", sensitive: "Kontakt", editable: "Popis" },
    { agenda: "lost-found", status: "Psipedia stav", sensitive: "Latitude", editable: "Popis" },
  ];
  const commonProtected = [
    "Slug", "Stav", "Psipedia stav", "Kategória", "Typ", "Typ podujatia",
    "Organizácia", "Vyriešené", "Urgentné", "Latitude", "Longitude",
    "Presnosť lokality", "Verejný kontakt", "Zdroj", "Zdroj URL", "Zdroj dát",
    "Zrušené", "Kontakt",
  ];
  for (const c of cases) {
    const protectedFields = new Set(commonProtected);
    if (c.agenda === "lost-found") {
      protectedFields.add("Miesto");
      protectedFields.add("Naposledy videný");
    }
    if (c.agenda === "events" || c.agenda === "organizations") {
      for (const field of ["Adresa", "Miesto", "Mesto", "Okres", "Kraj"]) protectedFields.add(field);
    }
    const baseline = {
      [c.status]: "draft", [c.sensitive]: "confirmed", [c.editable]: "Original",
      Slug: "canonical",
    };
    const reconcile = (notion, canonical) => reconcileProfileFields({
      baseline, notion: { ...baseline, ...notion },
      psipedia: { ...baseline, ...canonical }, protectedFields,
    });
    const published = reconcile({ [c.status]: "published" }, {});
    assert.equal(published.kind, "CONFLICT", c.agenda + " publication");
    assert.ok(published.conflicts.some(x => x.reason === "PROTECTED_FIELD"), c.agenda);
    const privateEdit = reconcile({ [c.sensitive]: "changed" }, {});
    assert.equal(privateEdit.kind, "CONFLICT", c.agenda + " privacy");
    const canonicalOnly = reconcile({}, { [c.status]: "published" });
    assert.equal(canonicalOnly.kind, "MERGE", c.agenda + " Admin publication");
    assert.equal(canonicalOnly.merged[c.status], "published");
    const contradictory = reconcile({ [c.editable]: "Notion" }, { [c.editable]: "Admin" });
    assert.equal(contradictory.kind, "CONFLICT", c.agenda + " concurrent");
    const safe = reconcile({ [c.editable]: "Notion" }, {});
    assert.equal(safe.kind, "MERGE", c.agenda + " allowed content");
    assert.equal(safe.merged[c.editable], "Notion");
    const unknown = trustedProfileBaselineFromHashes({
      recorded: null, notion: { ...baseline, [c.editable]: "Notion" },
      psipedia: { ...baseline, [c.editable]: "Admin" },
      mappingHash: "common", notionHash: "notion-edit", psipediaHash: "admin-edit",
    });
    assert.equal(unknown, null, c.agenda + " missing baseline");
    assert.equal(reconcileProfileFields({
      baseline: unknown, notion: { ...baseline, [c.editable]: "Notion" },
      psipedia: { ...baseline, [c.editable]: "Admin" }, protectedFields,
    }).kind, "CONFLICT");
  }
});

test("Events/Help review never implies automatic conflict repair or identity reassignment", async () => {
  const sync = await readFile(new URL("../lib/notion-events-help-sync.ts", import.meta.url), "utf8");
  const page = await readFile(new URL("../components/admin-notion-data-quality-audit.tsx", import.meta.url), "utf8");
  assert.match(sync, /LOSSLESS_FIELD_REVIEW_REQUIRED/);
  assert.match(sync, /appendNotionReview/);
  assert.match(page, /Ako bezpečne vyriešiť konflikt Notion/);
  assert.match(page, /Nepoužívaj hromadné prepísanie/);
  assert.match(page, /Potvrdené Google miesto/);
  assert.doesNotMatch(page, /method:\s*["'](?:PATCH|PUT|DELETE)["']/);
});
