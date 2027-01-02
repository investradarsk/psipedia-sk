import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  COMMUNITY_CREAM,
  COMMUNITY_RED,
  communityGraphicPreset,
  communityOverlayPaint,
} from "../components/facebook-community-template.ts";

const read = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8");

test("community preset keeps the title and photo crop and applies the reference layout", () => {
  const prior = {
    template: "gradient",
    title: "Pridajte do komentára fotku vášho psa",
    zoom: 130,
    photoX: -11,
    photoY: 15,
    extraTexts: [{ id: "text:example" }],
    shapes: [{ id: "shape:example" }],
  };
  const preset = communityGraphicPreset(prior);
  assert.equal(preset.title, prior.title);
  assert.equal(preset.zoom, 130);
  assert.equal(preset.photoX, -11);
  assert.equal(preset.photoY, 15);
  assert.equal(preset.template, "community");
  assert.equal(preset.format, "portrait");
  assert.equal(preset.textAlign, "center");
  assert.equal(preset.textColor, COMMUNITY_CREAM);
  assert.equal(preset.emphasisColor, COMMUNITY_RED);
  assert.equal(preset.fontStyle, "bold");
  assert.equal(preset.logoStyle, "text");
  assert.equal(preset.logoX, 50);
  assert.ok(preset.logoY >= 95);
  assert.equal(preset.photoFit, "cover");
  assert.deepEqual(preset.extraTexts, []);
  assert.equal(prior.extraTexts.length, 1);
});

test("community gradient protects top and bottom while preserving a clear photo centre", () => {
  for (const h of [608, 1080, 1350, 1920]) {
    const paint = communityOverlayPaint(h, 84);
    assert.equal(paint.height, h);
    assert.equal(paint.fillLinearGradientEndPoint.y, h);
    const stops = paint.fillLinearGradientColorStops;
    assert.equal(stops[1], "rgba(16,37,26,0.84)");
    assert.equal(stops[5], "rgba(16,37,26,0)");
    assert.equal(stops[7], "rgba(16,37,26,0)");
    assert.ok(!stops[9].endsWith(",0)"));
  }
  assert.equal(communityOverlayPaint(1350, 0).fillLinearGradientColorStops[1], "rgba(16,37,26,0)");
});

test("built-in community preset is offered in the existing editor and allowed in saved projects", () => {
  const editor = read("components/admin-facebook-graphic-editor.tsx");
  const stage = read("components/facebook-konva-canvas.tsx");
  const storage = read("components/facebook-studio-storage.ts");
  assert.match(editor, /Komunitná výzva/);
  assert.match(editor, /changeSettings\(communityGraphicPreset\(settings\)\)/);
  assert.match(stage, /communityOverlayPaint\(h, settings.overlay, settings.overlayColor\)/);
  assert.match(stage, /text:"psipedia.sk"/);
  assert.match(stage, /toLocaleUpperCase\("sk"\)/);
  assert.match(storage, /"community"/);
  assert.match(stage, /stage.toCanvas\(\{pixelRatio:1\}\)/);
});
