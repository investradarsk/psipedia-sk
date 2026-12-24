import test from "node:test";
import assert from "node:assert/strict";
import { customerPhotoCrop } from "../lib/shop-private-photo.ts";
test("photo crop covers square and remains bounded at every zoom and pan", () => {
  assert.deepEqual(customerPhotoCrop(1600, 800, 1, 50, 50), { size: 800, left: 400, top: 0 });
  assert.deepEqual(customerPhotoCrop(800, 1600, 2, 100, 100), { size: 400, left: 400, top: 1200 });
  for (const w of [128, 1920, 4000])
    for (const h of [128, 1080, 3000])
      for (const z of [-5, 1, 2, 3, 100]) {
        const bounds = customerPhotoCrop(w, h, z, 999, -20);
        assert.ok(
          bounds.left >= 0 &&
            bounds.top >= 0 &&
            bounds.left + bounds.size <= w + 1e-8 &&
            bounds.top + bounds.size <= h + 1e-8,
        );
      }
});
