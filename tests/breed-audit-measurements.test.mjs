import test from "node:test";
import assert from "node:assert/strict";
import { auditBreedRows } from "../lib/breed-audit.ts";

test("breed audit does not require units already specified by an FCI field", () => {
  const issues = auditBreedRows([
    {
      id: 1,
      slug: "audit-fixture",
      name: "Audit fixture",
      status: "published",
      fci_number: "122",
      import_key: "",
      seo_json: null,
      image_url: "/images/example.webp",
      fci_group: 8,
      fci_section_number: "1",
      fci_section: "Retrievery",
      size: "",
      height: "56–57",
      weight: "",
      lifespan: "",
      fci_measurements_json: JSON.stringify({
        vyska_pes_cm: "56–57 (ideálna)",
        vyska_suka_cm: "57–56",
        hmotnost_pes_kg: "30–35",
      }),
    },
  ]);

  const codes = issues.map((issue) => issue.code);
  assert.ok(codes.includes("height:missing-unit"));
  assert.ok(codes.includes("fci-vyska_suka_cm:reversed-range"));
  assert.ok(!codes.some((code) => code.startsWith("fci-") && code.endsWith(":missing-unit")));
});
