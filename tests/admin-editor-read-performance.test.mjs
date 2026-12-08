import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const paths = {
  directory: "app/admin/adresar/[id]/page.tsx",
  event: "app/admin/podujatia/[id]/page.tsx",
  help: "app/admin/pomoc/[id]/page.tsx",
  organization: "app/admin/organizacie/[id]/page.tsx",
  adoption: "app/admin/adopcie/[id]/page.tsx",
  article: "app/admin/clanky/[id]/page.tsx",
};

test("directory and event editors stream before supplementary D1 reads", () => {
  const checks = [
    ["directory", "getManagedDirectoryProfileById(id)", "DirectoryDuplicateWarning", "DirectoryServiceValues"],
    ["event", "getManagedEventById(numericId)", "EventDuplicateWarning", "EventReviewAction"],
  ];
  for (const [name, canonicalRead, duplicate, optional] of checks) {
    const file = read(paths[name]);
    const authorizedAt = file.indexOf("await requireAdminPageUser(");
    const readAt = file.indexOf("await " + canonicalRead);
    const shellAt = file.indexOf("<AdminShell");
    assert.ok(authorizedAt >= 0 && readAt > authorizedAt && shellAt > readAt,
      name + " must authorize before reading the canonical record");
    assert.match(file, /if \(!(?:canonicalProfile|profile|event)\) notFound\(\)/);
    assert.ok(file.includes(duplicate) && file.includes(optional));
    assert.match(file, /<Suspense fallback=/, name + " renders auxiliary data behind a streaming boundary");
    assert.doesNotMatch(file, /await Promise\.all\(\[\s*getManaged(?:DirectoryProfileById|EventById)/,
      name + " must not block the form on optional lookups");
    assert.doesNotMatch(file, /listCanonicalAutomationUpdateSuggestions/,
      name + " must not materialize automation proposals before rendering");
  }
});

test("adoption and Help canonical reads remain authenticated while review and owner panels are auxiliary", () => {
  const adoption = read(paths.adoption);
  const help = read(paths.help);
  const panel = read("components/admin-partner-review-status.tsx");
  for (const [name, file] of [["adoption", adoption], ["help", help]]) {
    const authorizedAt = file.indexOf("await requireAdminPageUser(");
    const coreAt = file.indexOf(name === "adoption" ? "getAdoptionById(numericId)" : "getManagedHelpCaseById(numericId)");
    assert.ok(authorizedAt >= 0 && coreAt > authorizedAt, name + " must authorize before canonical read");
    assert.ok(file.indexOf("if (!item) notFound()") > coreAt, name + " must fail closed on missing canonical record");
    assert.match(file, /AdminPartnerReviewStatus/, name + " uses the shared owner-aware reviewed control");
  }
  assert.match(adoption, /await Promise\.all\(\[/);
  assert.match(adoption, /getCanonicalDraftDuplicateWarning\("ADOPTION", numericId\)/);
  assert.match(help, /getCanonicalDraftDuplicateWarning\(entityType, item\.id\)/);
  assert.match(panel, /getAdminEntityReview/);
  assert.match(panel, /getAdminReviewPartnerOwner/);
});

test("organization editor uses required identity and location only; side panels are isolated", () => {
  const page = read(paths.organization);
  const editor = read("components/admin-organization-editor.tsx");
  const suggestions = read("components/admin-organization-suggestions.tsx");
  const coreStart = page.indexOf("const [organizationResult, locationsResult] = await Promise.allSettled([");
  const coreEnd = page.indexOf("]);", coreStart);
  assert.ok(coreStart > page.indexOf("await requireAdminPageUser("), "authorize before canonical reads");
  const core = page.slice(coreStart, coreEnd);
  assert.match(core, /getOrganizationPublicationAdminById\(organizationId\)/);
  assert.match(core, /listOrganizationLocationsAdmin\(organizationId\)/);
  assert.doesNotMatch(core, /Fundraising|Duplicate|Review|Automation|Suggestion/);
  assert.match(page, /resolveOrganizationEditorReads\(organizationResult, locationsResult\)/);
  assert.match(page, /if \(!resolved\) notFound\(\)/);
  assert.match(page, /<Suspense fallback=/);
  assert.match(page, /OrganizationFundraisingPanel/);
  assert.match(page, /OrganizationReviewAction/);
  assert.match(page, /OrganizationDuplicateWarning/);
  assert.match(page, /automationSuggestionsPromise=\{suggestionsPromise\}/);
  assert.match(editor, /<AdminOrganizationSuggestions promise=\{automationSuggestionsPromise\}/);
  assert.match(suggestions, /const \{ suggestions, failed \} = use\(promise\)/);
  assert.match(page, /Fundraising sa nepodarilo načítať/);
});

test("automation reviews load independently with authorization, no-store and abort on route change", () => {
  const route = read("app/api/admin/automation-update-suggestions/route.ts");
  const client = read("components/admin-automation-update-suggestions.tsx");
  const event = read("components/admin-event-editor.tsx");
  const directory = read("components/admin-directory-editor.tsx");
  assert.match(route, /await getAdminApiUser\(\)/);
  assert.match(route, /entityType !== "DIRECTORY" && entityType !== "EVENT"/);
  assert.match(route, /Number\.isSafeInteger\(canonicalEntityId\)/);
  assert.match(route, /Cache-Control": "private, no-store"/);
  assert.match(client, /AbortController/);
  assert.match(client, /controller\.abort\(\)/);
  assert.match(client, /credentials: "same-origin"/);
  assert.match(event, /source=\{event \? \{ entityType: "EVENT", canonicalEntityId: event\.id \}/);
  assert.match(directory, /source=\{profile \? \{ entityType: "DIRECTORY", canonicalEntityId: profile\.id \}/);
});

test("breed editor retains draft state across switched sections and isolates FCI settings", () => {
  const editor = read("components/admin-breed-editor.tsx");
  // The approved 60-field editor replaced the old deferred accordion
  // with one persistent canonical form, section navigation and a settings drawer.
  assert.match(editor, /const \[form,setCanonicalForm\]=useState\(/);
  assert.match(editor, /const \[dirty,setDirty\]=useState\(false\)/);
  assert.match(editor, /formEditRevisionRef\.current \+= 1; setDirty\(true\); setCanonicalForm\(update\)/);
  assert.match(editor, /sectionMode="switch"/);
  assert.match(editor, /activeSectionId=\{activeBreedSection\}/);
  assert.match(editor, /onSectionChange=\{setActiveBreedSection\}/);
  assert.match(editor, /<form id="breed-canonical-editor-form"/);
  assert.match(editor, /<AdminEditorSection id="breed-overview"/);
  assert.match(editor, /<AdminEditorSection id="breed-health"/);
  assert.match(editor, /<AdminLexicalTextField/);
  // FCI settings are an independent section in the current eight-section editor.
  assert.match(editor, /<AdminEditorSection id="breed-fci"/);
  assert.match(editor, /\{fciSections\.map\(section=><details className=\{styles\.fciGroup\}/);
  // Preserve unsaved changes and rejected fields even after a successful partial save.
  assert.match(editor, /if \(\s*!rejectedDirtyFields\.length\s*&&\s*formEditRevisionRef\.current\s*===\s*submittedRevision\s*\) setDirty\(false\)/);
});

test("FOSTER/HELP_ITEM warnings depend on loaded Help category, not an unrelated partner status", () => {
  const source = read(paths.help);
  const loaded = source.indexOf("const item = await getManagedHelpCaseById(numericId)");
  const checked = source.indexOf("if (!item) notFound()");
  const category = source.indexOf('item.category === "docasna-opatera"');
  const warning = source.indexOf("getCanonicalDraftDuplicateWarning(entityType, item.id)");
  assert.ok(loaded >= 0 && checked > loaded && category > checked && warning > category);
  assert.match(source,/AdminPartnerReviewStatus/);
});

test("adoption's selected breed remains dependent on the canonical item's breed ID", () => {
  const source = read(paths.adoption);
  const loaded = source.indexOf("if (!item) notFound()");
  const selected = source.indexOf("const selectedBreed = item.breedId");
  const breeds = source.indexOf("listAdoptionAdminBreedOptions(undefined, selectedBreed, item.breedId)");
  assert.ok(loaded >= 0 && selected > loaded && breeds > selected);
});

test("article editor's breed picker transfers only scalar relation and banner metadata", () => {
  const store = read("lib/breed-store.ts");
  const page = read(paths.article);
  const editor = read("components/admin-article-editor.tsx");
  const begin = store.indexOf("export async function listAdminArticleBreedOptions(");
  const end = store.indexOf("export async function listPublishedBreedIndex()", begin);
  assert.ok(begin > 0 && end > begin);
  const definition = store.slice(begin, end);
  assert.match(definition, /SELECT id,name,fci_number AS fciNumber,slug,fci_group AS fciGroup,image_url AS image,status FROM managed_breeds ORDER BY fci_group,name LIMIT \?/);
  assert.doesNotMatch(definition, /sports_json|editorial_json|fci_standard_json|breed_article_relations|breed_directory_relations/);
  assert.match(page, /listAdminArticleBreedOptions\(500\)/);
  assert.doesNotMatch(page, /listManagedBreedSummaries/);
  assert.match(editor, /breedOptions\?: AdminArticleBreedOption\[\]/);
  assert.match(editor, /className=\{editorStyles\.breedName\}>\{item\.name\}/);
  assert.match(editor, /item\.fciNumber \? <small>FCI \{item\.fciNumber\}<\/small>/);
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("CREATE TABLE managed_breeds (id INTEGER PRIMARY KEY,name TEXT,fci_number INTEGER,fci_group INTEGER, editorial_json TEXT, slug TEXT, image_url TEXT, status TEXT)");
    const insert = db.prepare("INSERT INTO managed_breeds VALUES(?,?,?,?,?,?,?,?)");
    insert.run(10,"Biely švajčiarsky ovčiak",347,1,"{".repeat(12000),"biely-svajciarsky-ovciak","/images/ovciak.webp","published");
    insert.run(11,"Burgoský stavač",null,7,"{".repeat(12000),"burgosky-stavac","","draft");
    insert.run(12,"Beagle",161,6,"{".repeat(12000),"beagle","/images/beagle.webp","published");
    const rows = db.prepare("SELECT id,name,fci_number AS fciNumber,slug,fci_group AS fciGroup,image_url AS image,status FROM managed_breeds ORDER BY fci_group,name LIMIT ?").all(500);
    assert.deepEqual(rows.map(row => ({...row})), [
      {id:10,name:"Biely švajčiarsky ovčiak",fciNumber:347,slug:"biely-svajciarsky-ovciak",fciGroup:1,image:"/images/ovciak.webp",status:"published"},
      {id:12,name:"Beagle",fciNumber:161,slug:"beagle",fciGroup:6,image:"/images/beagle.webp",status:"published"},
      {id:11,name:"Burgoský stavač",fciNumber:null,slug:"burgosky-stavac",fciGroup:7,image:"",status:"draft"},
    ]);
    assert.ok(rows.every(row => Object.keys(row).length === 7));
  } finally { db.close(); }
});


test("directory editor navigates to newly created profile without document reload", () => {
  const editor = read("components/admin-directory-editor.tsx");
  assert.doesNotMatch(editor, /useRouter\(\)/);
  assert.match(editor, /if \(!profile\) setCreatedProfileHref\(`\/admin\/adresar\/\$\{data\.profile\.id\}\?vytvorene=1`\)/);
  assert.match(editor, /createdProfileLinkRef\.current\?\.click\(\)/);
  assert.doesNotMatch(editor, /window\.location\.(?:assign|replace|reload)/);
});
