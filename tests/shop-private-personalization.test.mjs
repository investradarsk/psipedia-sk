import { test } from "node:test";
import assert from "node:assert/strict";
import {
  validProofDimensions,
  proofNames,
  proofTextGeometry,
  defaultProofTemplate,
  proofKey,
} from "../lib/shop-private-personalization.ts";
test("valid print proof geometry fits original bounds and preview ratio", () => {
  const t = defaultProofTemplate("design.png", "data:test", 3000, 4000);
  assert.equal(t.width, 3000);
  assert.equal(t.height, 4000);
  const full = proofTextGeometry(3000, 4000, t);
  const preview = proofTextGeometry(300, 400, t);
  assert.equal(full.x, preview.x * 10);
  assert.equal(full.y, preview.y * 10);
  assert.equal(full.size, preview.size * 10);
  assert.equal(full.maxWidth, preview.maxWidth * 10);
  const edge = proofTextGeometry(3000, 4000, { x: 90, y: 82, size: 9 });
  assert.ok(edge.maxWidth <= 600);
});
test("reject oversized dimensions and invalid inputs; exact supplier identity", () => {
  assert.equal(validProofDimensions(3000, 4000), true);
  assert.equal(validProofDimensions(7000, 7000), false);
  assert.equal(validProofDimensions(100, 3000), false);
  assert.equal(validProofDimensions(Infinity, 1000), false);
  assert.notEqual(proofKey("Printify", "1"), proofKey("Printful", "1"));
  assert.equal(proofNames(" Martin ", " Neo "), "Martin & Neo");
  assert.equal(proofNames("", "Neo"), "Neo");
});
test("three original low-resolution proof motifs are exact product IDs and preview-only", async () => {
  const { ORIGINAL_PROOF_PREVIEWS } = await import("../lib/shop-private-proof-originals.ts");
  assert.deepEqual(
    Object.keys(ORIGINAL_PROOF_PREVIEWS).sort(),
    [
      "Printify:6b2afe945a5657212004a080",
      "Printify:6b2bd735921053571b084f54",
      "Printify:6b2bd8c499c9a8facf0b6441",
    ].sort(),
  );
  for (const proof of Object.values(ORIGINAL_PROOF_PREVIEWS)) {
    assert.equal(proof.previewOnly, true);
    assert.ok(proof.width <= 450 && proof.height <= 540);
    assert.match(proof.image, /^data:image\/png;base64,/);
  }
});
