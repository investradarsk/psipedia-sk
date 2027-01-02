import type { GraphicSettings } from "./facebook-konva-canvas";
import { photoOverlayColor } from "./facebook-photo-overlay.ts";

export const COMMUNITY_CREAM = "#F6F1E7";
export const COMMUNITY_RED = "#BB231D";
export const COMMUNITY_GREEN = "#10251A";

/** The built-in 4:5 community-post preset; leave the photo and draft title intact. */
export function communityGraphicPreset(current: GraphicSettings): GraphicSettings {
  return {
    ...current,
    template: "community",
    format: "portrait",
    headlineX: 50,
    headlineY: 3,
    headlineWidth: 980,
    fontSize: 66,
    fontFamily: "Arial",
    fontStyle: "bold",
    textAlign: "center",
    lineHeight: 1.16,
    headlineAppearance: { background: "none", spacing: 0.4, lineHeight: 1.16 },
    headlineDecoration: "",
    headlineHidden: false,
    headlineLocked: false,
    textColor: COMMUNITY_CREAM,
    emphasis: "",
    emphasisColor: COMMUNITY_RED,
    photoFit: "cover",
    overlay: 84,
    overlayColor: COMMUNITY_GREEN,
    overlayStart: undefined,
    showBrand: true,
    logoStyle: "text",
    logoX: 50,
    logoY: 99,
    logoScale: 100,
    logoOpacity: 100,
    logoLocked: false,
    extraTexts: [],
    shapes: [],
    layerOrder: ["headline", "logo"],
  };
}

/** A clear centre for the photo and a dark top / bottom for text contrast. */
export function communityOverlayPaint(height: number, intensity: number, color?: string) {
  const hex = photoOverlayColor(color ?? COMMUNITY_GREEN);
  const rgb = [1, 3, 5]
    .map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16))
    .join(",");
  const alpha = Math.max(0, Math.min(95, Number.isFinite(intensity) ? intensity : 84)) / 100;
  const rgba = (opacity: number) => `rgba(${rgb},${opacity})`;
  return {
    height,
    fillLinearGradientStartPoint: { x: 0, y: 0 },
    fillLinearGradientEndPoint: { x: 0, y: height },
    fillLinearGradientColorStops: [
      0,
      rgba(alpha),
      0.21,
      rgba(alpha * 0.82),
      0.44,
      rgba(0),
      0.76,
      rgba(0),
      1,
      rgba(alpha * 0.74),
    ],
  };
}
