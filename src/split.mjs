// Train/test split construction.
//
// Fixed layout for every condition (192 sources):
//   sources   0..63  -> test windows (left 10x10 crop, locked)
//   sources  64..127 -> base training windows (left crop, always fixed)
//   sources   0..63  -> second training crop per test source, horizontally
//                       shifted by the condition offset (the "paired" half)
//   sources 128..191 -> replacement sources for the Unseen control
//
// Only the paired half changes between conditions. The 64 test images and
// their labels are identical in all six conditions.

import { SOURCE_WIDTH, SOURCE_HEIGHT } from "./generate.mjs";

export const TEST_COUNT = 64;
export const TRAIN_COUNT = 128;
export const CROP_SIZE = 10;

export const CONDITIONS = Object.freeze([
  Object.freeze({ id: "overlap80", label: "80% overlap", shortLabel: "80%", offset: 2, overlapPercent: 80 }),
  Object.freeze({ id: "overlap60", label: "60% overlap", shortLabel: "60%", offset: 4, overlapPercent: 60 }),
  Object.freeze({ id: "overlap40", label: "40% overlap", shortLabel: "40%", offset: 6, overlapPercent: 40 }),
  Object.freeze({ id: "overlap20", label: "20% overlap", shortLabel: "20%", offset: 8, overlapPercent: 20 }),
  Object.freeze({ id: "overlap0", label: "Same source, 0% overlap", shortLabel: "0%", offset: 10, overlapPercent: 0 }),
  Object.freeze({ id: "unseen", label: "Unseen source images", shortLabel: "Unseen", offset: null, overlapPercent: null }),
]);

export function conditionById(id) {
  const found = CONDITIONS.find((c) => c.id === id);
  if (!found) {
    throw new RangeError(`conditionId must be one of: ${CONDITIONS.map((c) => c.id).join(", ")}`);
  }
  return found;
}

/** Copy the pixels of one rectangular window out of a 20x10 source. */
export function extractCrop(sourcePixels, rect) {
  if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > SOURCE_WIDTH || rect.y + rect.h > SOURCE_HEIGHT) {
    throw new RangeError("rect must fit inside the 20x10 source image");
  }
  const out = new Uint8Array(rect.w * rect.h);
  for (let row = 0; row < rect.h; row++) {
    const start = (rect.y + row) * SOURCE_WIDTH + rect.x;
    out.set(sourcePixels.subarray(start, start + rect.w), row * rect.w);
  }
  return out;
}

/** Copy the RGB bytes (3 bytes/px) of one rectangular window out of a 20x10 source. */
export function extractRgbCrop(sourceRgb, rect) {
  if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > SOURCE_WIDTH || rect.y + rect.h > SOURCE_HEIGHT) {
    throw new RangeError("rect must fit inside the 20x10 source image");
  }
  const out = new Uint8Array(rect.w * rect.h * 3);
  for (let row = 0; row < rect.h; row++) {
    const start = ((rect.y + row) * SOURCE_WIDTH + rect.x) * 3;
    out.set(sourceRgb.subarray(start, start + rect.w * 3), row * rect.w * 3);
  }
  return out;
}

function entry(index, source, rect, role) {
  const out = {
    index,
    sourceId: source.sourceId,
    rect: Object.freeze({ ...rect }),
    pixels: extractCrop(source.pixels, rect),
    label: source.label,
    role,
  };
  if (source.rgb) out.rgb = extractRgbCrop(source.rgb, rect);
  if (source.filename) out.filename = source.filename;
  if (source.className) out.className = source.className;
  if (source.regionLabel) out.regionLabel = source.regionLabel;
  return Object.freeze(out);
}

/**
 * Build the split for one condition.
 * Train order is fixed: [base 0..63 (sources 64..127), paired/replacement 64..127].
 */
export function buildSplit(sources, conditionId) {
  const condition = conditionById(conditionId);
  const testRect = { x: 0, y: 0, w: CROP_SIZE, h: CROP_SIZE };

  const test = [];
  for (let i = 0; i < TEST_COUNT; i++) {
    test.push(entry(i, sources[i], testRect, "test"));
  }

  const train = [];
  for (let i = 0; i < 64; i++) {
    train.push(entry(i, sources[64 + i], testRect, "base"));
  }
  if (condition.id === "unseen") {
    for (let i = 0; i < 64; i++) {
      train.push(entry(64 + i, sources[128 + i], testRect, "unseen"));
    }
  } else {
    for (let i = 0; i < 64; i++) {
      train.push(
        entry(64 + i, sources[i], { x: condition.offset, y: 0, w: CROP_SIZE, h: CROP_SIZE }, "paired"),
      );
    }
  }

  return Object.freeze({
    condition,
    test: Object.freeze(test),
    train: Object.freeze(train),
  });
}

/** Source-id sets and their intersection, for fairness/separation checks. */
export function sourceSets(split) {
  const testIds = new Set(split.test.map((e) => e.sourceId));
  const trainIds = new Set(split.train.map((e) => e.sourceId));
  const intersection = [...testIds].filter((id) => trainIds.has(id)).sort((a, b) => a - b);
  return { testIds, trainIds, intersection };
}
