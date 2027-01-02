import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { publicAddressValue, publicStreetAddressParts, publicEventAddressHasCity, publicEventLocationLines, publicHelpAddressLabel, publicLocationLabel, publicLocationValue } from "../lib/public-location.ts";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("legacy synthetic locations never present as physical city, district or region", () => {
  assert.equal(publicLocationValue("Online", "city"), "");
  assert.equal(publicLocationValue(" ONLINE ", "region"), "");
  assert.equal(publicLocationValue("Slovensko", "city"), "");
  assert.equal(publicLocationValue("Slovenská republika", "district"), "");
  assert.equal(publicLocationValue("Ráztočno", "city"), "Ráztočno");
  assert.equal(publicLocationValue("Nitriansky kraj", "region"), "Nitriansky kraj");
  assert.equal(
    publicLocationLabel(["Online", "Nitra", "Nitriansky kraj", "Nitra"]),
    "Nitra · Nitriansky kraj",
  );
  assert.equal(publicLocationLabel(["Online", ""]), "");
});

test("all central public location surfaces suppress online placeholders", () => {
  const files = [
    "components/directory-card.tsx",
    "components/directory-club-results.tsx",
    "components/help-card.tsx",
    "components/help-details/help-detail-shell.tsx",
    "components/help-details/help-detail-types.tsx",
    "components/event-card.tsx",
    "components/event-detail.tsx",
    "app/page.tsx",
  ];
  for (const path of files) {
    assert.match(read(path), /publicLocationValue|publicLocationLabel/, path);
  }
  assert.doesNotMatch(read("components/event-card.tsx"), /Online podujatie/);
  assert.doesNotMatch(read("components/event-detail.tsx"), /Online podujatie/);
  const calendar = read("components/event-calendar.tsx");
  const listing = read("components/event-listing-results.tsx");
  const eventCard = read("components/event-card.tsx");
  // Calendar day selection now renders the main listing through EventCard.
  // Verify the delegation and the actual location presentation, not an unused import.
  assert.match(calendar, /<EventListingResults\b/);
  assert.match(listing, /<EventCard\s+event=\{event\}/);
  assert.match(eventCard, /publicLocationValue\(event\.city, "city"\)/);
  assert.doesNotMatch(calendar + listing, /Online podujatie/);
});

test("past events are marked automatically, registration is hidden and future events remain actionable", () => {
  const detail = read("components/event-detail.tsx");
  const events = read("lib/events.ts");
  assert.match(events, /export function eventDateStatus/);
  assert.match(detail, /dateStatus === "past" && !event.cancelled/);
  assert.match(detail, /Podujatie sa už uskutočnilo/);
  assert.match(detail, /data-event-past-notice/);
  assert.match(detail, /const showRegistration\s*=\s*dateStatus !== "past"\s*&&\s*!event\.cancelled\s*&&\s*Boolean\(event\.registrationUrl\)/);
  assert.match(detail, /showRegistration && event.registrationUrl/);
});

test("public filters remove Online region and import placeholders", () => {
  assert.match(read("components/event-listing-results.tsx"), /slovakRegions\s*\.filter/);
  assert.match(read("components/help-browser.tsx"), /slovakRegions\s*\.filter/);
  assert.match(read("components/admin-event-editor.tsx"), /slovakRegions\s*\.filter/);
  assert.match(read("components/admin-help-editor.tsx"), /slovakRegions\s*\.filter/);
  assert.match(read("components/directory-filter-form.tsx"), /publicLocationValue/);
  assert.match(read("lib/directory-store.ts"), /slovensko\|slovenská republika/);
});

test("no homepage category asserts content absence from missing approved images", () => {
  const home = read("app/page.tsx");
  const events = read("lib/event-store.ts");
  const eventSlice = events
    .slice(events.indexOf("export async function getHomepageUpcomingEventsWithImages"))
    .split("\nexport async function ")[0];
  assert.match(eventSlice, /cancelled = 0/);
  assert.doesNotMatch(eventSlice, /HOMEPAGE_REAL_IMAGE_SQL/);
  assert.doesNotMatch(home, /Nové podujatia práve dopĺňame|Momentálne tu nie je otvorená výzva/);
});

test("event detail keeps a complete location without repeating its venue and city", () => {
  assert.deepEqual(publicEventLocationLines({
    venue: "Lesopark Berek",
    address: "Lesopark Berek, Nové Zámky",
    city: "Nové Zámky",
    region: "Nitriansky kraj",
  }), ["Lesopark Berek, Nové Zámky", "Nitriansky kraj"]);
  assert.deepEqual(publicEventLocationLines({
    venue: "Športová hala",
    address: "Hlavná 14, Nové Zámky",
    city: "Zámky",
  }), ["Športová hala", "Hlavná 14, Nové Zámky", "Zámky"]);
  assert.deepEqual(publicEventLocationLines({ venue: "Lesopark Berek", city: "Nové Zámky" }), [
    "Lesopark Berek", "Nové Zámky",
  ]);
  assert.match(read("components/event-detail.tsx"), /const lines = publicEventLocationLines\(event\)/);
});

test("event detail keeps GPS coordinates without repeating the city in the address", () => {
  const address = "Most pri Bratislave (GPS: 48.154485, 17.259921)";
  assert.deepEqual(publicEventLocationLines({
    venue: "CANIS arena", address, city: "Most pri Bratislave", region: "Bratislavský kraj",
  }), ["CANIS arena", address, "Bratislavský kraj"]);
  assert.deepEqual(publicEventLocationLines({
    address: "Hlavná 14, Nové Zámky (gps: 47.99, 18.16)", city: "  nové  zámky ",
  }), ["Hlavná 14, Nové Zámky (gps: 47.99, 18.16)"]);
  assert.deepEqual(publicEventLocationLines({
    address: "Námestie SNP (GPS: 48.15, 17.26)", city: "Bratislava",
  }), ["Námestie SNP (GPS: 48.15, 17.26)", "Bratislava"]);
  assert.deepEqual(publicEventLocationLines({
    address: "Nové Zámky (zóna centra)", city: "Nové Zámky",
  }), ["Nové Zámky (zóna centra)", "Nové Zámky"]);
});

test("help detail keeps a full Piešťany address and region without repeating the city", () => {
  assert.equal(publicHelpAddressLabel("Priemyselná 12a, Piešťany.", "Piešťany", "Trnavský kraj"),
    "Priemyselná 12a, Piešťany. · Trnavský kraj");
  assert.equal(publicHelpAddressLabel("Priemyselná 12a, PIEŠŤANY. ", "Piešťany", "Trnavský kraj"),
    "Priemyselná 12a, PIEŠŤANY. · Trnavský kraj");
  assert.equal(publicHelpAddressLabel(null, "Piešťany", "Trnavský kraj"), "Piešťany · Trnavský kraj");
});

test("help detail requires a complete city component and preserves explicit delivery instructions", () => {
  assert.equal(publicHelpAddressLabel("Hlavná 14, Nové Zámky.", "Zámky", "Nitriansky kraj"),
    "Hlavná 14, Nové Zámky. · Zámky · Nitriansky kraj");
  assert.equal(publicHelpAddressLabel("Priemyselná 12a, Piešťany.", "Banka", "Trnavský kraj"),
    "Priemyselná 12a, Piešťany. · Banka · Trnavský kraj");
  assert.equal(publicHelpAddressLabel("Priemyselná 12a", "Online", "Slovensko"), "Priemyselná 12a");
  const types = read("components/help-details/help-detail-types.tsx");
  assert.match(types, /return publicHelpAddressLabel\(usefulHelpValue\(item\.locationNote\), item\.city, item\.region\)/);
  assert.match(types, /return volunteerDeliveryInstructions\(item\)\s*\? publicLocationLabel\(\[publicLocationValue\(item\.city, "city"\), publicLocationValue\(item\.region, "region"\)\]\)\s*: location\(item\)/);
  assert.match(types, /textFact\("Pokyny na poskytnutie pomoci", volunteerDeliveryInstructions\(item\)\)/);
});

test("event detail and exact map summary distinguish a postal-coded city from a venue or an approximate location", () => {
  const address = "Drevárska 23, 902 01 Pezinok";
  assert.deepEqual(publicEventLocationLines({ address, city: "Pezinok", region: "Bratislavský kraj" }), [
    address, "Bratislavský kraj",
  ]);
  assert.equal(publicEventAddressHasCity("Drevárska 23, 90201 Pezinok", "Pezinok"), true);
  assert.equal(publicEventAddressHasCity("Drevárska 23, 902 01 Pezinok (GPS: 48.29, 17.27)", "Pezinok"), true);
  assert.equal(publicEventAddressHasCity(address, "Pezinok – Grinava"), false);
  assert.equal(publicEventAddressHasCity("Drevárska 23, 902 01 Pezinok – Grinava", "Pezinok"), false);
  assert.deepEqual(publicEventLocationLines({ address, venue: "Pezinok", city: "Pezinok" }), [
    "Pezinok", address,
  ]);
  const map = read("lib/map-query.ts");
  assert.match(map, /candidate\.entityType === "event" \? publicEventAddressHasCity : publicServiceAddressHasCity/);
  assert.match(map, /exact && hasPart\(address, candidate\.city\) \? "" : candidate\.city/);
  assert.match(map, /exact && hasPart\(address, candidate\.district\)\s*&& normalizeDirectorySearchText\(candidate\.district\) === normalizeDirectorySearchText\(candidate\.city\)/);
});


test("unnamed geocoder placeholders are removed without inventing a street",()=>{
  assert.equal(publicAddressValue("Unnamed Road, 953 01 Zlaté Moravce"), "953 01 Zlaté Moravce");
  assert.equal(publicAddressValue(" UNNAMED STREET "), "");
  assert.equal(publicAddressValue("Nepomenovaná cesta, Žitavany"), "Žitavany");
  assert.equal(publicAddressValue("Hlavná 14, 953 01 Zlaté Moravce"), "Hlavná 14, 953 01 Zlaté Moravce");
  assert.equal(publicAddressValue("Unnamed Road Kennel, Žitavany"), "Unnamed Road Kennel, Žitavany");
  assert.equal(publicAddressValue("Hlavná 14 (GPS: 48.1, 18.2)"), "Hlavná 14 (GPS: 48.1, 18.2)");
  assert.deepEqual(publicStreetAddressParts("Unnamed Road, 953 01 Zlaté Moravce"), {streetAddress:undefined,postalCode:"953 01"});
  assert.deepEqual(publicStreetAddressParts("Hlavná 14, 953 01 Zlaté Moravce"), {streetAddress:"Hlavná 14, 953 01 Zlaté Moravce",postalCode:undefined});
  assert.deepEqual(publicEventLocationLines({address:"Unnamed Road, 953 01 Zlaté Moravce",city:"Zlaté Moravce",region:"Nitriansky kraj"}),["953 01 Zlaté Moravce","Nitriansky kraj"]);
  assert.equal(publicHelpAddressLabel("Unnamed Road","Žitavany","Nitriansky kraj"),"Žitavany · Nitriansky kraj");
});
