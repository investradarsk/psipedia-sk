// Local quadratic interpolation in logit space. Keep the existing peak for
// borders, tied maxima, flat neighbourhoods and invalid predictions.
export function refinePeak(heat: Float32Array, start: number, size: number, peak: number) {
  const x = peak % size,
    y = Math.floor(peak / size);
  const index = start + peak;
  function shift(stride: number) {
    const left = heat[index - stride],
      middle = heat[index],
      right = heat[index + stride];
    if (!(middle > left && middle > right)) return 0;
    const curvature = 2 * middle - left - right;
    const delta = (right - left) / (2 * curvature);
    return curvature > 1e-5 && Number.isFinite(delta) && Math.abs(delta) < 0.5 ? delta : 0;
  }
  return {
    x: x + 0.5 + (x > 0 && x < size - 1 ? shift(1) : 0),
    y: y + 0.5 + (y > 0 && y < size - 1 ? shift(size) : 0),
  };
}
