import test from "node:test";
import assert from "node:assert/strict";
import { buildEventJsonLd } from "../lib/event-schema.ts";

function schema(region, city = "") {
  const event = { title: "Field Trial", eventType: "Preteky", startDate: "2027-04-03",
    region, city, venue: "", address: "", startTime: "", excerpt: "Field Trial SKPS" };
  return JSON.parse(JSON.stringify(buildEventJsonLd(event, "/podujatia/field-trial")))["@graph"][0];
}

test("unannounced event venue does not imply online attendance", () => {
  const pending = schema("");
  assert.equal("location" in pending, false);
  assert.equal("eventAttendanceMode" in pending, false);
});

test("explicit online and physical events retain their attendance mode", () => {
  assert.equal(schema("Online").location["@type"], "VirtualLocation");
  assert.equal(schema("Online").eventAttendanceMode, "https://schema.org/OnlineEventAttendanceMode");
  assert.equal(schema("", "Vlčkovce").location.address.addressLocality, "Vlčkovce");
  assert.equal(schema("Trnavský kraj", "Vlčkovce").eventAttendanceMode, "https://schema.org/OfflineEventAttendanceMode");
});
