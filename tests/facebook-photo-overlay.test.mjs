import test from "node:test";
import assert from "node:assert/strict";
import {
  photoOverlayColor,
  photoOverlayPaint,
  photoOverlayStart,
} from "../components/facebook-photo-overlay.ts";

test("older graphic projects keep the original green, geometry and intensity", () => {
  const paint = photoOverlayPaint(1350, 70);
  assert.equal(paint.y, 364.5);
  assert.equal(paint.height, 985.5);
  assert.deepEqual(paint.fillLinearGradientColorStops, [
    0,
    "rgba(2,35,26,0)",
    0.5,
    "rgba(2,35,26,0.35)",
    1,
    "rgba(2,35,26,0.7)",
  ]);
});

test("color, start and opacity are independent across canvas sizes", () => {
  for (const height of [608, 1080, 1350, 1920]) {
    const paint = photoOverlayPaint(height, 33, "#a03020", 60);
    assert.equal(paint.y, height * 0.6);
    assert.equal(paint.height, height - paint.y);
    assert.equal(paint.fillLinearGradientEndPoint.y, paint.height);
    assert.equal(paint.fillLinearGradientColorStops.at(-1), "rgba(160,48,32,0.33)");
  }
  assert.equal(photoOverlayColor("rgba(0,0,0,1)"), "#02231a");
  assert.equal(photoOverlayStart(NaN), 27);
  assert.equal(photoOverlayStart(-20), 0);
  assert.equal(photoOverlayStart(100), 95);
});
