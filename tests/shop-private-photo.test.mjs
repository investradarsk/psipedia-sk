import test from "node:test";
import assert from "node:assert/strict";
import {
  customerPhotoCrop,
  customerPhotoQuality,
  customerPhotoArtboard,
  panCustomerPhoto,
} from "../lib/shop-private-photo.ts";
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

test("working PNG preserves crop resolution, caps memory and rejects too-small images", () => {
  assert.deepEqual(customerPhotoQuality(800.8), {
    pixels: 800,
    exportPixels: 800,
    canExport: true,
    centimetersAt300Dpi: 6.7,
  });
  assert.equal(customerPhotoQuality(599.99).canExport, false);
  assert.equal(customerPhotoQuality(600).canExport, true);
  assert.equal(customerPhotoQuality(7000).exportPixels, 2400);
  assert.equal(customerPhotoQuality(NaN).canExport, false);
  assert.equal(customerPhotoQuality(-1).canExport, false);
  const a = customerPhotoArtboard(800);
  assert.equal(a.width, 990);
  assert.equal(a.height, 1155);
  assert.ok(Math.abs(388 * a.scale - 800) < 1e-8);
  assert.deepEqual(customerPhotoArtboard(388), { width: 480, height: 560, scale: 1 });
});

test("drag moves the crop in the direction of the displayed photograph and clamps edges", () => {
  const crop = { zoom: 2, x: 50, y: 50 };
  assert.deepEqual(panCustomerPhoto(800, 800, crop, 40, -20, 200), { zoom: 2, x: 30, y: 60 });
  assert.deepEqual(panCustomerPhoto(800, 800, crop, 1000, -1000, 200), { zoom: 2, x: 0, y: 100 });
  assert.deepEqual(panCustomerPhoto(800, 800, { ...crop, zoom: 1 }, 20, 20, 200), {
    zoom: 1,
    x: 50,
    y: 50,
  });
  assert.equal(panCustomerPhoto(800, 800, crop, 10, 10, 0), crop);
});
