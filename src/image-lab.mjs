// Pure client-side single-image slicer for "Your Own Image" mode.
// Slices any user-supplied RGBA photo into a 12x16 grid of 192 non-overlapping
// regions, area-averages each to 20x10 RGB, and quantizes with the exact
// same zero-corpus-fitting 64-bin quantizer used by Real Satellite Lab.
//
// Scientific caveat: regions cropped from ONE photograph share global colour,
// illumination and scene context — they are NOT 192 independent sources like
// the bundled EuroSAT Sentinel-2 patches.

import { quantizeRgbTo64 } from "./real-satellite-data.mjs";

export const SINGLE_IMAGE_COLS = 12;
export const SINGLE_IMAGE_ROWS = 16;
export const SINGLE_IMAGE_SOURCE_COUNT = SINGLE_IMAGE_COLS * SINGLE_IMAGE_ROWS; // 192

/**
 * Slice an RGBA image buffer (width x height x 4) into 192 regional 20x10 strips.
 * Grid cells are interleaved with stride 73 (coprime to 192) so test (0..63),
 * base train (64..127), and unseen (128..191) cover the whole image extent.
 */
export function sliceSingleImageIntoSources(rgba, width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 80 || height < 40) {
    throw new RangeError("Image must be at least 80×40 pixels.");
  }
  if (!rgba || rgba.length < width * height * 4) {
    throw new RangeError("RGBA pixel buffer is smaller than width * height * 4.");
  }

  const cells = [];
  for (let row = 0; row < SINGLE_IMAGE_ROWS; row++) {
    const cy0 = Math.floor((row * height) / SINGLE_IMAGE_ROWS);
    const cy1 = Math.max(cy0 + 1, Math.floor(((row + 1) * height) / SINGLE_IMAGE_ROWS));
    for (let col = 0; col < SINGLE_IMAGE_COLS; col++) {
      const cx0 = Math.floor((col * width) / SINGLE_IMAGE_COLS);
      const cx1 = Math.max(cx0 + 1, Math.floor(((col + 1) * width) / SINGLE_IMAGE_COLS));

      // Upsampling an odd-width cell must not copy its middle pixel into both crops.
      const midpoint = cx0 + Math.floor((cx1 - cx0) / 2);
      const rgb = new Uint8Array(20 * 10 * 3);
      for (let dy = 0; dy < 10; dy++) {
        const y0 = cy0 + Math.floor((dy * (cy1 - cy0)) / 10);
        const y1 = Math.max(y0 + 1, cy0 + Math.floor(((dy + 1) * (cy1 - cy0)) / 10));
        for (let dx = 0; dx < 20; dx++) {
          const end = dx < 10 ? midpoint : cx1;
          const x0 = Math.min(end - 1, cx0 + Math.floor((dx * (cx1 - cx0)) / 20));
          const x1 = Math.max(x0 + 1, cx0 + Math.floor(((dx + 1) * (cx1 - cx0)) / 20));
          let sr = 0, sg = 0, sb = 0, count = 0;
          for (let y = Math.min(height - 1, y0); y < Math.min(height, y1); y++) {
            for (let x = Math.min(width - 1, x0); x < Math.min(width, x1); x++) {
              const p = (y * width + x) * 4;
              sr += rgba[p];
              sg += rgba[p + 1];
              sb += rgba[p + 2];
              count += 1;
            }
          }
          const o = (dy * 20 + dx) * 3;
          rgb[o] = Math.round(sr / count);
          rgb[o + 1] = Math.round(sg / count);
          rgb[o + 2] = Math.round(sb / count);
        }
      }

      cells.push({
        regionLabel: `grid (${row + 1}, ${col + 1})`,
        rgb,
        pixels: quantizeRgbTo64(rgb),
      });
    }
  }

  // Deterministic permutation (gcd(73, 192) = 1) spreads spatial cells evenly across splits.
  const out = new Array(SINGLE_IMAGE_SOURCE_COUNT);
  for (let s = 0; s < SINGLE_IMAGE_SOURCE_COUNT; s++) {
    const cell = cells[(s * 73) % SINGLE_IMAGE_SOURCE_COUNT];
    out[s] = Object.freeze({
      sourceId: s,
      regionLabel: cell.regionLabel,
      rgb: cell.rgb,
      pixels: cell.pixels,
    });
  }
  return Object.freeze(out);
}
