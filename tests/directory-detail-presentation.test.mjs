import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  formatDirectoryUpdatedAt,
  getDirectoryDetailPresentation,
  directoryLegacyPublicFactSources,
  directoryLegacyEditableFactKeys,
  directoryLegacyOpeningHoursSource,
  getDirectoryQuickFacts,
  publicDirectoryDetailUrl,
  usefulDirectoryDetailValue,
} from "../lib/directory-detail-presentation.ts";
import { buildDirectoryProfileJsonLd } from "../lib/directory-profile-schema.ts";
import { DIRECTORY_FIELD_EVENT_CATEGORIES } from "../lib/notion-directory-field-event-scope.ts";

function profile(overrides = {}) {
  return {
    id: 7,
    slug: "testovacia-sluzba",
    name: "Testovacia služba",
    category: "treneri",
    excerpt: "Krátky opis služby.",
    description: "Prvý odsek.\n\nDruhý odsek.",
    services: ["Individuálny výcvik"],
    qualifications: ["Certifikovaný tréner"],
    city: "Nitra",
    district: "Nitra",
    region: "Nitriansky kraj",
    address: "Testovacia 1",
    priceNote: "Cena dohodou",
    websiteUrl: "https://canonical.example.org",
    imageUrl: null,
    verified: true,
    featured: false,
    updatedAt: "2026-09-14T06:00:00Z",
    importData: null,
    seo: {},
    ...overrides,
  };
}

test("legacy contact aliases are normalized into presentation-only contacts", () => {
  const presentation = getDirectoryDetailPresentation(
    profile({
      importData: {
        Telefon: "+421 900 123 456",
        Email: "prvy@example.org; neplatny; druhy@example.org",
        Webstránka: "example.org",
        Facebook: "Neuvedené",
        Instagram: "https://instagram.com/example",
      },
    }),
  );

  assert.deepEqual(presentation.phone, { value: "+421 900 123 456", href: "tel:+421900123456" });
  assert.deepEqual(presentation.emails, [
    { value: "prvy@example.org", href: "mailto:prvy@example.org" },
    { value: "neplatny", href: null },
    { value: "druhy@example.org", href: "mailto:druhy@example.org" },
  ]);
  assert.equal(presentation.websiteUrl, "https://example.org/");
  assert.equal(presentation.facebookUrl, null);
  assert.equal(presentation.instagramUrl, "https://instagram.com/example");
  assert.equal(presentation.verified, true);
});


test("public directory keeps alternative telephone numbers separate", () => {
  const values = "+421 900 123 456 / +421 901 234 567";
  const detail = getDirectoryDetailPresentation(profile({ importData: { Telefón: values } }));
  assert.deepEqual(detail.phone, { value: "+421 900 123 456", href: "tel:+421900123456" });
  assert.deepEqual(detail.phones, [
    { value: "+421 900 123 456", href: "tel:+421900123456" },
    { value: "+421 901 234 567", href: "tel:+421901234567" },
  ]);
  assert.deepEqual(getDirectoryQuickFacts(detail, "Profil").find((x) => x.label === "Telefón")?.links, [
    { label: "+421 900 123 456", href: "tel:+421900123456" },
    { label: "+421 901 234 567", href: "tel:+421901234567" },
  ]);
});

test("phone labels stay visible and a local area prefix is not treated as an alternative number", () => {
  const detail = getDirectoryDetailPresentation(profile({
    importData: { Telefón: "Len SMS; 02/1234 5678\n+421 900 123 456" },
  }));
  assert.deepEqual(detail.phones, [
    { value: "Len SMS", href: null },
    { value: "02/1234 5678", href: "tel:0212345678" },
    { value: "+421 900 123 456", href: "tel:+421900123456" },
  ]);
  assert.equal(detail.phone?.href, "tel:0212345678");
  assert.equal(getDirectoryQuickFacts(detail, "Profil").find((x) => x.label === "Telefón")?.value,
    "Len SMS; 02/1234 5678; +421 900 123 456");
});

test("public directory shows all five plain-text contacts in every one of ten categories", () => {
  assert.equal(DIRECTORY_FIELD_EVENT_CATEGORIES.length, 10);
  for (const category of DIRECTORY_FIELD_EVENT_CATEGORIES) {
    const presentation = getDirectoryDetailPresentation(
      profile({
        category,
        websiteUrl: "Test",
        importData: {
          Telefón: "Test",
          "E-mail": "Test",
          Web: "Test",
          Facebook: "Test",
          Instagram: "Test",
        },
      }),
    );
    assert.deepEqual(presentation.phone, { value: "Test", href: null }, category);
    assert.deepEqual(presentation.emails, [{ value: "Test", href: null }], category);
    assert.equal(presentation.websiteText, "Test", category);
    assert.equal(presentation.facebookText, "Test", category);
    assert.equal(presentation.instagramText, "Test", category);
    assert.equal(presentation.websiteUrl, null, category);
    assert.equal(presentation.facebookUrl, null, category);
    assert.equal(presentation.instagramUrl, null, category);

    const quickFacts = getDirectoryQuickFacts(presentation, "Testovací profil");
    const byLabel = Object.fromEntries(quickFacts.map((item) => [item.label, item]));
    for (const label of ["Telefón", "E-mail", "Web", "Facebook", "Instagram"]) {
      assert.equal(byLabel[label]?.value, "Test", category + ": " + label);
      assert.equal(byLabel[label]?.links, undefined, category + ": " + label);
    }
  }
  // The detail component must use plain text rather than an anchor for
  // unrecognized values. React text content is escaped by the renderer.
  const component = fs.readFileSync(
    new URL("../components/directory-profile-detail.tsx", import.meta.url),
    "utf8",
  );
  for (const name of ["websiteText", "facebookText", "instagramText"])
    assert.match(component, new RegExp(`:\\s*\\(?\\s*presentation\\.${name}\\s*\\)?`), name);
});

test("valid public contacts remain clickable; mixed e-mails are still all shown", () => {
  const presentation = getDirectoryDetailPresentation(
    profile({
      importData: {
        Telefón: "+421 900 123 456",
        "E-mail": "info@example.org; iba-text",
        Web: "example.org",
        Facebook: "https://facebook.com/example",
        Instagram: "https://instagram.com/example",
      },
    }),
  );
  assert.equal(presentation.phone.href, "tel:+421900123456");
  assert.deepEqual(presentation.emails, [
    { value: "info@example.org", href: "mailto:info@example.org" },
    { value: "iba-text", href: null },
  ]);
  assert.equal(presentation.websiteUrl, "https://example.org/");
  assert.equal(presentation.facebookUrl, "https://facebook.com/example");
  assert.equal(presentation.instagramUrl, "https://instagram.com/example");
  const quickFacts = getDirectoryQuickFacts(presentation, "Testovací profil");
  assert.equal(
    quickFacts.find((fact) => fact.label === "E-mail").value,
    "info@example.org; iba-text",
  );
  assert.equal(
    quickFacts.find((fact) => fact.label === "Web").links[0].href,
    "https://example.org/",
  );
});

test("free-form breeder contacts survive public rendering but never create unsafe links", () => {
  const presentation = getDirectoryDetailPresentation(
    profile({
      category: "chovatelske-stanice",
      importData: {
        "E-mail": "blaljdljflajsdlfa",
        Telefón: "zavolaj neskôr",
        Web: "javascript:alert(1)",
        Facebook: "nie je známe",
        Instagram: "https://instagram.com/example",
      },
    }),
  );
  assert.deepEqual(presentation.emails, [{ value: "blaljdljflajsdlfa", href: null }]);
  assert.deepEqual(presentation.phone, { value: "zavolaj neskôr", href: null });
  assert.equal(presentation.websiteText, "javascript:alert(1)");
  assert.equal(presentation.websiteUrl, null);
  assert.equal(presentation.facebookText, "nie je známe");
  assert.equal(presentation.facebookUrl, null);
  assert.equal(presentation.instagramUrl, "https://instagram.com/example");
  const facts = getDirectoryQuickFacts(presentation);
  assert.equal(
    facts.some((f) => f.links?.some((l) => l.href.startsWith("javascript:"))),
    false,
  );
});

test("category-specific legacy facts and coverage aliases are normalized without exposing importData", () => {
  const presentation = getDirectoryDetailPresentation(
    profile({
      importData: {
        "Individuálny výcvik": "Áno",
        "Skupinový výcvik": "Neoverené",
        "Behaviorálne poradenstvo": "Na objednávku",
        "Oblasť pôsobenia": "Nitra a okolie",
      },
    }),
  );

  assert.deepEqual(presentation.facts, [
    { label: "Individuálny výcvik", value: "Áno" },
    { label: "Behaviorálne poradenstvo", value: "Na objednávku" },
  ]);
  assert.equal(presentation.health, null);
  assert.equal(presentation.coverage, "Nitra a okolie");
  assert.equal("importData" in presentation, false);
});

test("veterinary Health variant exposes only populated existing veterinary fields", () => {
  const presentation = getDirectoryDetailPresentation(
    profile({
      category: "veterinari",
      publicEmergencyChoice: "yes",
      importData: {
        Špecializácie: "Interná medicína, chirurgia",
        Pohotovosť: "Áno",
        Hospitalizácia: "Áno",
        RTG: "Digitálne RTG",
        USG: "Áno",
        Laboratórium: "Nezistené",
      },
    }),
  );

  assert.deepEqual(presentation.health, {
    variant: "veterinari",
    eyebrow: "Zdravie a starostlivosť",
    title: "Veterinárna starostlivosť a vybavenie",
    facts: [
      { label: "Špecializácie", value: "Interná medicína, chirurgia" },
      { label: "Pohotovosť", value: "Áno" },
      { label: "Hospitalizácia", value: "Áno" },
      { label: "RTG", value: "Digitálne RTG" },
      { label: "USG", value: "Áno" },
    ],
  });
});

test("public emergency detail uses the explicit catalog choice and qualifies conflicting legacy facts", () => {
  const cases = [
    { choice: "yes", historical: "Nie", value: "Áno", reference: "Nie" },
    { choice: "no", historical: "Áno", value: "Nie", reference: "Áno" },
    { choice: "unknown", historical: "Áno", value: "Neznáme", reference: "Áno" },
    { choice: null, historical: "Áno", value: "Nezadané", reference: "Áno" },
    { choice: undefined, historical: "Áno", value: "Údaj filtra nie je dostupný", reference: "Áno" },
    { choice: "yes", historical: "Áno", value: "Áno", reference: undefined },
    { choice: "yes", historical: "Pohotovosť po telefonickom dohovore do polnoci", value: "Áno", reference: "Pohotovosť po telefonickom dohovore do polnoci" },
    { choice: "yes", historical: undefined, value: "Áno", reference: undefined },
    { choice: "no", historical: undefined, value: "Nie", reference: undefined },
    { choice: "unknown", historical: undefined, value: "Neznáme", reference: undefined },
  ];
  for (const {choice, historical, value, reference} of cases) {
    const source = historical === undefined ? {} : { Pohotovosť: historical };
    const detail = getDirectoryDetailPresentation(profile({
      category: "veterinari", publicEmergencyChoice: choice, importData: source,
    }));
    assert.equal(detail.health.facts.find(fact => fact.label === "Pohotovosť").value, value);
    assert.equal(detail.health.facts.find(fact => fact.label === "Starší údaj o pohotovosti (overte telefonicky)")?.value, reference);
    assert.deepEqual(source, historical === undefined ? {} : { Pohotovosť: historical });
  }
});

test("veterinary Health variant is omitted when no useful health data exists", () => {
  const presentation = getDirectoryDetailPresentation(
    profile({
      category: "veterinari",
      importData: {
        Pohotovosť: "Neuvedené",
        Hospitalizácia: "Neoverené",
      },
    }),
  );

  assert.deepEqual(presentation.facts, []);
  assert.equal(presentation.health, null);
});

test("physiotherapy uses Services V3 and one qualifications text, never legacy therapy facts", () => {
  const qualifications = ["Lucia Rybárová, CertCAAPR", "Tatiana Vozárová, DiS."];
  const presentation = getDirectoryDetailPresentation(
    profile({
      category: "fyzioterapia",
      services: ["Hydroterapia", "Laserterapia"],
      qualifications,
      importData: {
        Hydroterapia: "Nie",
        Laserterapia: "Áno",
        "Manuálne techniky": "Mäkké a mobilizačné techniky",
        "Pooperačná rehabilitácia": "Áno",
        "Neurologickí pacienti": "Áno",
        "Odborník / certifikácia": "Starý údaj",
      },
    }),
  );
  assert.deepEqual(presentation.facts, []);
  assert.equal(presentation.health, null);
  assert.deepEqual(presentation.services, ["Hydroterapia", "Laserterapia"]);
  assert.deepEqual(presentation.qualifications, qualifications);
  assert.equal(presentation.excerpt, "Krátky opis služby.");
});

test("physiotherapy public profile always shows perex and expertise as plain text", () => {
  const detail = fs.readFileSync(
    new URL("../components/directory-profile-detail.tsx", import.meta.url),
    "utf8",
  );
  const admin = fs.readFileSync(
    new URL("../components/admin-directory-editor.tsx", import.meta.url),
    "utf8",
  );
  assert.match(
    detail,
    /showExcerpt=\{\s*!isDuplicatedDirectoryDescription\(presentation\.excerpt, presentation\.description\)\s*\}/,
    "A distinct short description remains visible; identical copy appears only under O službe",
  );
  assert.match(detail, /title=\{\s*isPhysiotherapy\s*\? "Odbornosť a skúsenosti"/);
  assert.ok(detail.includes('<DetailParagraphs value={visibleQualifications.join("\\n")} />'));
  assert.ok(detail.includes('key: "physio-price"'));
  assert.ok(admin.includes('category === "fyzioterapia" ? "Odbornosť a skúsenosti"'));
  const partner = fs.readFileSync(
    new URL("../components/partner-profile-edit-form.tsx", import.meta.url),
    "utf8",
  );
  assert.ok(admin.includes('category !== "fyzioterapia" && (serviceFilterCategories'));
  assert.ok(partner.includes('directoryCategory !== "fyzioterapia"'));
});

test("description and URL fallback preserve behavior while text-only address does not fabricate navigation", () => {
  const presentation = getDirectoryDetailPresentation(
    profile({ description: "", importData: { Web: "N/A" } }),
  );
  assert.deepEqual(
    presentation.descriptionParagraphs,
    [],
    "An empty long description must not duplicate the short description",
  );
  assert.equal(presentation.excerpt, "Krátky opis služby.");
  assert.equal(presentation.websiteUrl, null);
  assert.equal(presentation.navigationUrl, null);
  assert.equal(usefulDirectoryDetailValue("Nie je uvedené"), null);
  assert.equal(publicDirectoryDetailUrl("example.sk/kontakt"), "https://example.sk/kontakt");
});

test("breeder public facts keep real breeder metadata but never duplicate canonical breed links", () => {
  const p = getDirectoryDetailPresentation(
    profile({
      category: "chovatelske-stanice",
      importData: {
        Plemeno: "Starý text plemena",
        Plemená: "Ďalší text plemena",
        "FCI skupina": "10 – Chrty",
        Chovateľ: "Peter Mikle",
        Klub: "Klub chovateľov chrtov",
        "Aktívny chov": "Vrh 2026 doložený",
        "Aktuálne vrhy": "Vrh E – dostupnosť nepotvrdená",
        "Plánované vrhy": "Nie je potvrdené",
        Pokrytie: "Nitra a okolie",
      },
    }),
  );
  const factMap = Object.fromEntries(p.facts.map((fact) => [fact.label, fact.value]));
  assert.equal(factMap.Chovateľ, "Peter Mikle");
  assert.equal(factMap["FCI skupina"], "10 – Chrty");
  assert.equal(factMap.Klub, "Klub chovateľov chrtov");
  assert.equal(factMap["Aktívny chov"], "Vrh 2026 doložený");
  assert.equal(factMap["Aktuálne vrhy"], "Vrh E – dostupnosť nepotvrdená");
  assert.equal(factMap["Plánované vrhy"], "Nie je potvrdené");
  for (const field of ["Plemeno", "Plemená"])
    assert.equal(factMap[field], undefined, "Only clickable breed relation should show");
});

test("trainers do not expose legacy breed links but retain organization prose", () => {
  const presentation = getDirectoryDetailPresentation(
    profile({
      category: "treneri",
      importData: {
        Plemeno: "Labradorský retriever",
        Organizácia: "Fixture klub",
        "Zastrešujúca organizácia": "Neoverené",
      },
    }),
  );

  assert.equal(presentation.facts.some((fact) => fact.label === "Plemeno"), false);
  assert.ok(
    presentation.facts.some(
      (fact) => fact.label === "Organizácia" && fact.value === "Fixture klub",
    ),
  );
  assert.equal(
    presentation.facts.some((fact) => fact.label === "Zastrešujúca organizácia"),
    false,
  );
});

test("editorial public address wins independently of technical confirmation with structured fallback only when empty", () => {
  const editorial = getDirectoryDetailPresentation(
    profile({
      address: "Hlavná 123, 949 01 Nitra",
      city: "Zlaté Moravce",
      district: "Zlaté Moravce",
      region: "Nitriansky kraj",
      postalCode: "953 01",
      street: "Hviezdoslavova",
      houseNumber: "88",
      addressFormat: "STREET",
      serviceAddressConfirmation: "CONFIRMED_SERVICE_LOCATION",
      formattedServiceAddress: "Hviezdoslavova 88\n953 01 Zlaté Moravce",
    }),
  );
  assert.equal(editorial.address, "Hlavná 123, 949 01 Nitra");
  assert.equal(editorial.navigationUrl, null);

  const structuredFallback = getDirectoryDetailPresentation(
    profile({
      address: "",
      formattedServiceAddress: "Hviezdoslavova 88\n953 01 Zlaté Moravce",
    }),
  );
  assert.equal(structuredFallback.address, "Hviezdoslavova 88, 953 01 Zlaté Moravce");

  const unconfirmed = getDirectoryDetailPresentation(
    profile({
      address: "Legacy 12",
      postalCode: "",
      street: "",
      houseNumber: "",
      addressFormat: "",
      serviceAddressConfirmation: "LEGACY_UNCONFIRMED",
    }),
  );
  assert.equal(unconfirmed.address, "Legacy 12");
  assert.equal(unconfirmed.navigationUrl, null);
});

test("DIRECTORY-AI-PROFILE-SURFACE-1 formats a neutral public updated date", () => {
  assert.equal(formatDirectoryUpdatedAt("2026-10-04T08:30:00Z"), "Aktualizované 4. 10. 2026");
  assert.equal(formatDirectoryUpdatedAt(""), null);
  assert.equal(formatDirectoryUpdatedAt("not-a-date"), null);
});

test("public directory contact metadata is not duplicated or styled as an alert", () => {
  const component = fs.readFileSync(
    new URL("../components/directory-profile-detail.tsx", import.meta.url),
    "utf8",
  );
  assert.ok(component.includes('noteTone="neutral"'));
  assert.ok(component.includes("<time dateTime={presentation.updatedAt}>{updatedAt}</time>"));
  assert.ok(!component.includes("Aktualizované <time"));
});

test("DIRECTORY-AI-PROFILE-SURFACE-1 veterinary quick facts contain only populated public values", () => {
  const presentation = getDirectoryDetailPresentation(
    profile({
      category: "veterinari",
      services: ["Pohotovosť", "Chirurgia"],
      qualifications: ["Interná medicína"],
      importData: {
        Telefón: "+421 900 111 222",
        "E-mail": "kontakt@veterina.example",
        Web: "https://veterina.example",
        Facebook: "https://facebook.com/veterina.example",
        Instagram: "Neuvedené",
        _psipedia_quality_phone_status: "NOT_FOUND",
        _psipedia_quality_phone_checked_at: "2026-10-01T08:00:00Z",
      },
      updatedAt: "2026-10-04T08:30:00Z",
    }),
  );
  const facts = getDirectoryQuickFacts(presentation, "Veterinárne pracovisko");
  const byLabel = Object.fromEntries(facts.map((fact) => [fact.label, fact]));

  assert.equal(byLabel["Typ profilu"].value, "Veterinárne pracovisko");
  assert.equal(byLabel["Mesto / obec"].value, "Nitra");
  assert.equal(byLabel.Okres.value, "Nitra");
  assert.equal(byLabel.Kraj.value, "Nitriansky kraj");
  assert.equal(byLabel.Služby.value, "Pohotovosť, Chirurgia");
  assert.equal(byLabel["Zameranie / kvalifikácie"].value, "Interná medicína");
  assert.deepEqual(byLabel.Telefón.links, [
    { label: "+421 900 111 222", href: "tel:+421900111222" },
  ]);
  assert.deepEqual(byLabel["E-mail"].links, [
    { label: "kontakt@veterina.example", href: "mailto:kontakt@veterina.example" },
  ]);
  assert.deepEqual(byLabel.Web.links, [
    { label: "Oficiálny web", href: "https://veterina.example/" },
  ]);
  assert.equal(byLabel.Instagram, undefined);
  assert.equal(byLabel["Posledná aktualizácia"].value, "Aktualizované 4. 10. 2026");
  assert.equal(
    facts.some((fact) => /quality|intern/i.test(fact.label)),
    false,
  );
});

test("DIRECTORY-AI-PROFILE-SURFACE-1 omits empty quick-fact rows", () => {
  const presentation = getDirectoryDetailPresentation(
    profile({
      city: "",
      district: "",
      region: "",
      services: [],
      qualifications: [],
      websiteUrl: null,
      importData: {
        Telefón: "Neuvedené",
        "E-mail": "Nezistené",
        Facebook: "N/A",
      },
      updatedAt: "invalid",
    }),
  );

  assert.deepEqual(getDirectoryQuickFacts(presentation, "Tréner / psia škola"), [
    { label: "Typ profilu", value: "Tréner / psia škola" },
  ]);
});

test("DIRECTORY-AI-PROFILE-SURFACE-1 breeder quick facts use canonical breed relations, not text parsing", () => {
  const presentation = getDirectoryDetailPresentation(
    profile({
      category: "chovatelske-stanice",
      name: "Moonlight Dogs",
      description: "Rodinná chovateľská stanica so zameraním na pracovnú líniu.",
      services: [],
      qualifications: ["Pracovná línia"],
      importData: {
        Plemeno: "Legacy textové plemeno",
        Facebook: "https://facebook.com/moonlightdogs",
      },
    }),
  );
  const relations = [
    {
      id: 11,
      slug: "labradorsky-retriever",
      name: "Labradorský retriever",
      href: "/plemena/labradorsky-retriever",
      imageUrl: null,
      fciGroup: 8,
    },
  ];
  const facts = getDirectoryQuickFacts(presentation, "Chovateľská stanica", relations);
  const breeds = facts.find((fact) => fact.label === "Plemená");

  assert.deepEqual(breeds?.links, [
    {
      label: "Labradorský retriever",
      href: "/plemena/labradorsky-retriever",
    },
  ]);
  assert.equal(JSON.stringify(facts).includes("Legacy textové plemeno"), false);
  assert.equal(
    facts.find((fact) => fact.label === "Zameranie / kvalifikácie")?.value,
    "Pracovná línia",
  );
});

test("DIRECTORY-AI-PROFILE-SURFACE-1 club fixture exposes type, location and public focus", () => {
  const presentation = getDirectoryDetailPresentation(
    profile({
      category: "kynologicke-kluby",
      name: "Kynologický klub Nitra",
      services: ["Agility", "Poslušnosť"],
      qualifications: [],
      importData: { Telefón: "+421 905 222 333" },
    }),
  );
  const facts = getDirectoryQuickFacts(presentation, "Kynologický klub");
  const labels = facts.map((fact) => fact.label);

  assert.ok(labels.includes("Typ profilu"));
  assert.ok(labels.includes("Mesto / obec"));
  assert.ok(labels.includes("Služby"));
  assert.ok(labels.includes("Telefón"));
});

test("DIRECTORY-AI-PROFILE-SURFACE-1 JSON-LD preserves canonical graph and adds truthful visible fields", () => {
  const fixtures = [
    { category: "veterinari", expectedType: "VeterinaryCare" },
    { category: "chovatelske-stanice", expectedType: "LocalBusiness" },
    { category: "kynologicke-kluby", expectedType: "Organization" },
  ];

  for (const fixture of fixtures) {
    const sourceProfile = profile({
      category: fixture.category,
      address: "Testovacia 1",
      websiteUrl: "https://canonical.example.org",
      importData: {
        Telefón: "+421 900 123 456",
        "E-mail": "profil@example.org",
        Facebook: "https://facebook.com/profil.example",
      },
      updatedAt: "2026-10-04T08:30:00Z",
    });
    const presentation = getDirectoryDetailPresentation(sourceProfile);
    const relatedBreeds = [
      {
        id: 11,
        slug: "labradorsky-retriever",
        name: "Labradorský retriever",
        href: "/plemena/labradorsky-retriever",
        imageUrl: null,
        fciGroup: 8,
      },
    ];
    const canonical = `https://psipedia.sk/adresar/${fixture.category}/testovacia-sluzba`;
    const schema = buildDirectoryProfileJsonLd({
      profile: sourceProfile,
      presentation,
      canonical,
      relatedBreeds,
    });
    const entity = schema["@graph"].find((item) => item["@type"] === fixture.expectedType);
    const webPage = schema["@graph"].find((item) => item["@type"] === "WebPage");
    const breadcrumbs = schema["@graph"].find((item) => item["@type"] === "BreadcrumbList");

    assert.ok(entity);
    assert.equal(entity["@id"], `${canonical}#profile`);
    assert.deepEqual(entity.mainEntityOfPage, { "@id": canonical });
    assert.equal(entity.address["@type"], "PostalAddress");
    assert.deepEqual(entity.knowsAbout, ["Labradorský retriever"]);
    assert.ok(entity.sameAs.includes("https://canonical.example.org/"));
    assert.ok(entity.sameAs.includes("https://facebook.com/profil.example"));
    assert.equal(webPage["@id"], canonical);
    assert.equal(webPage.dateModified, "2026-10-04T08:30:00Z");
    assert.deepEqual(webPage.mainEntity, { "@id": `${canonical}#profile` });
    assert.deepEqual(webPage.breadcrumb, { "@id": `${canonical}#breadcrumb` });
    assert.equal(breadcrumbs["@id"], `${canonical}#breadcrumb`);
  }
});

test("DIRECTORY-AI-PROFILE-SURFACE-1 redesigned detail retains semantic public facts without an Overené badge", () => {
  const component = fs.readFileSync(
    new URL("../components/directory-profile-detail.tsx", import.meta.url),
    "utf8",
  );
  assert.match(component, /Adresa a kontakt/);
  assert.match(component, /<DetailContactsCard/);
  assert.match(component, /<time dateTime=\{presentation\.updatedAt\}>/);
  assert.doesNotMatch(component, />Overené</);
});

test("presentation exposes real opening hours only when imported; it never guesses a timetable", () => {
  const veterinary = getDirectoryDetailPresentation(
    profile({
      category: "veterinari",
      importData: { "Ordinačné hodiny": "Po–Pi 9:00–17:00" },
    }),
  );
  assert.equal(veterinary.openingHours, "Po–Pi 9:00–17:00");

  const salon = getDirectoryDetailPresentation(
    profile({
      category: "salony-a-sluzby",
      importData: { "Otváracie hodiny": "Ut–So podľa objednávky" },
    }),
  );
  assert.equal(salon.openingHours, "Ut–So podľa objednávky");

  const unknown = getDirectoryDetailPresentation(
    profile({
      category: "veterinari",
      importData: { "Ordinačné hodiny": "Neoverené" },
    }),
  );
  assert.equal(unknown.openingHours, null);
  assert.equal(getDirectoryDetailPresentation(profile({ importData: {} })).openingHours, null);
});

test("organization and focus are public facts in all service categories without duplicated legacy aliases", () => {
  const categories = [
    "veterinari",
    "treneri",
    "kynologicke-kluby",
    "chovatelske-kluby",
    "chovatelske-stanice",
    "salony-a-sluzby",
    "hotely-a-opatrovanie",
    "vencenie",
    "fyzioterapia",
    "dalsie-sluzby",
  ];
  for (const category of categories) {
    const detail = getDirectoryDetailPresentation(
      profile({
        category,
        importData: {
          Organizácia: "ZŠK SR",
          Zameranie: "Športová kynológia",
          "Zastrešujúca organizácia": "Pôvodný import",
        },
      }),
    );
    assert.deepEqual(
      detail.facts.filter((fact) =>
        ["Organizácia", "Zameranie", "Zastrešujúca organizácia"].includes(fact.label),
      ),
      [
        { label: "Organizácia", value: "ZŠK SR" },
        { label: "Zameranie", value: "Športová kynológia" },
      ],
      category,
    );
    if (category === "veterinari")
      assert.equal(detail.health, null, "Organization alone is not veterinary equipment");
  }

  const legacy = getDirectoryDetailPresentation(
    profile({
      category: "kynologicke-kluby",
      importData: { "Zastrešujúca organizácia": "ZŠK SR" },
    }),
  );
  assert.deepEqual(
    legacy.facts.filter((fact) => fact.label === "Organizácia"),
    [{ label: "Organizácia", value: "ZŠK SR" }],
  );

  const cleared = getDirectoryDetailPresentation(
    profile({
      category: "kynologicke-kluby",
      importData: { Organizácia: "", "Zastrešujúca organizácia": "Pôvodný import" },
    }),
  );
  assert.equal(
    cleared.facts.some((fact) => fact.label === "Organizácia"),
    false,
    "An explicit clear must not restore stale imported values",
  );
});

test("Admin provenance uses the exact same legacy facts as the public detail", () => {
  const source = profile({
    category: "chovatelske-stanice",
    importData: {
      Plemeno: "Cane Corso",
      Klub: "Klub Cane Corso a Dogo Canario",
      "FCI skupina": 2,
      "Zastrešujúca organizácia": "Klubová asociácia",
      Zameranie: "Chov psov",
      "Aktívny chov": "Neoverené",
      "Údaj mimo verejného detailu": "Nikdy nezobrazovať",
    },
  });
  const sources = directoryLegacyPublicFactSources(source);
  const { facts } = getDirectoryDetailPresentation(source);
  assert.deepEqual(
    sources.map(({ label, value }) => ({ label, value })),
    facts,
  );
  assert.deepEqual(
    sources.filter((fact) => ["Plemeno", "Klub", "Organizácia"].includes(fact.label)),
    [
      { label: "Klub", value: "Klub Cane Corso a Dogo Canario", sourceKey: "Klub" },
      { label: "Organizácia", value: "Klubová asociácia", sourceKey: "Zastrešujúca organizácia" },
    ],
  );
  assert.equal(
    sources.some((fact) => fact.label === "Plemeno" || fact.label === "Plemená"),
    false,
    "Breeder breed is displayed only via canonical linked breed ID",
  );
  assert.equal(
    sources.some((fact) => fact.label === "Aktívny chov"),
    false,
  );
  assert.equal(
    sources.some((fact) => fact.label === "Údaj mimo verejného detailu"),
    false,
  );
});

test("Admin exposes the exact public opening-hours source, including old aliases", () => {
  const source = profile({
    importData: {
      "Otváracia doba": "Pondelok: 8:00–16:00",
      "Pracovná doba": "Utorok: 9:00–17:00",
    },
  });
  assert.deepEqual(directoryLegacyOpeningHoursSource(source), {
    sourceKey: "Otváracia doba",
    value: "Pondelok: 8:00–16:00",
  });
  assert.equal(getDirectoryDetailPresentation(source).openingHours, "Pondelok: 8:00–16:00");
  assert.equal(directoryLegacyOpeningHoursSource(profile()), null);
});

test("visible legacy public fact fields are directly editable in their own category", () => {
  const breeder = profile({
    category: "chovatelske-stanice",
    importData: { Klub: "Klub Cane Corso", Plemeno: "Cane Corso", "Otváracia doba": "Po–Pi" },
  });
  const breederFields = directoryLegacyEditableFactKeys(breeder);
  for (const field of [
    "Klub",
    "FCI skupina",
    "Chovateľ",
    "Aktívny chov",
    "Aktuálne vrhy",
    "Plánované vrhy",
  ])
    assert.ok(breederFields.includes(field), field);
  for (const field of ["Plemeno", "Plemená"]) {
    assert.ok(
      !breederFields.includes(field),
      "Breeder uses a canonical relation, not free text: " + field,
    );
  }
  assert.ok(!breederFields.includes("Otváracia doba"), "hours have their own editor");
  assert.ok(!breederFields.includes("Organizácia"), "organization has its own field");
  assert.ok(!breederFields.includes("Zameranie"), "focus has its own field");
  const vet = profile({
    category: "veterinari",
    importData: {
      Pohotovosť: "Áno",
      "Kontakt interný": "not public",
      Plemeno: "Labrador",
      Klub: "Klub",
    },
  });
  const vetFields = directoryLegacyEditableFactKeys(vet);
  assert.ok(vetFields.includes("Pohotovosť"));
  assert.ok(vetFields.includes("Plemeno"), "global public relation facts stay editable");
  assert.ok(
    !vetFields.includes("Klub"),
    "a breeder-only legacy value must not clutter veterinary editing",
  );
  assert.ok(!vetFields.includes("Kontakt interný"));
  assert.ok(!vetFields.includes("Telefón"), "contacts are edited in their dedicated tab");
});


test("directory presentation keeps actual locality and postal code without a fabricated road",()=>{
 const sourceProfile=profile({category:"kynologicke-kluby",address:"Unnamed Road, 953 01 Zlaté Moravce",city:"Žitavany",district:"Zlaté Moravce",region:"Nitriansky kraj"});
 const presentation=getDirectoryDetailPresentation(sourceProfile);
 assert.equal(presentation.address,"953 01 Zlaté Moravce");
 assert.equal(presentation.city,"Žitavany");
 assert.equal(sourceProfile.address,"Unnamed Road, 953 01 Zlaté Moravce");
 const schema=buildDirectoryProfileJsonLd({profile:sourceProfile,presentation,canonical:"https://psipedia.sk/adresar/kynologicke-kluby/testovacia-sluzba",relatedBreeds:[]});
 const entity=schema["@graph"].find(item=>item["@type"]==="Organization");
 assert.equal(entity.address.streetAddress,undefined);
 assert.equal(entity.address.postalCode,"953 01");
 assert.doesNotMatch(JSON.stringify(schema),/Unnamed Road/);
});
