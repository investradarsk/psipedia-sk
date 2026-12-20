export const DEFAULT_PHOTO_OVERLAY_COLOR = "#02231a";
export const DEFAULT_PHOTO_OVERLAY_START = 27;
export const MAX_PHOTO_OVERLAY_START = 95;

export function photoOverlayColor(value?: string) {
  return typeof value === "string" && /^#[\da-f]{6}$/i.test(value)
    ? value
    : DEFAULT_PHOTO_OVERLAY_COLOR;
}

export function photoOverlayStart(value?: number) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.min(MAX_PHOTO_OVERLAY_START, value))
    : DEFAULT_PHOTO_OVERLAY_START;
}

export function photoOverlayPaint(
  height: number,
  intensity: number,
  color?: string,
  start?: number,
) {
  const y = (height * photoOverlayStart(start)) / 100;
  const span = height - y;
  const hex = photoOverlayColor(color);
  const rgb = [1, 3, 5]
    .map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16))
    .join(",");
  const alpha = Math.max(0, Math.min(100, intensity)) / 100;
  const rgba = (opacity: number) => `rgba(${rgb},${opacity})`;

  return {
    y,
    height: span,
    fillLinearGradientStartPoint: { x: 0, y: 0 },
    fillLinearGradientEndPoint: { x: 0, y: span },
    fillLinearGradientColorStops: [0, rgba(0), 0.5, rgba(alpha * 0.5), 1, rgba(alpha)],
  };
}
