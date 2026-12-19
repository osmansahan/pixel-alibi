// Deterministic synthetic source generation.
// Pixel values and labels come from independent random streams so that
// redrawing labels can never change the images (and vice versa).

export const SOURCE_COUNT = 192;
export const SOURCE_WIDTH = 20;
export const SOURCE_HEIGHT = 10;
export const PIXEL_VALUES = 64;
export const MAX_SEED = 4294967295;
export const MAX_LABEL_ROUND = 100000;

/** Validate a seed/round. Throws RangeError naming the field. */
export function validateSeed(value, field = "seed") {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new RangeError(`${field} must be a whole number`);
  }
  if (value < 0 || value > MAX_SEED) {
    throw new RangeError(`${field} must be between 0 and ${MAX_SEED}`);
  }
  return value >>> 0;
}

export function validateLabelRound(value) {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new RangeError("labelRound must be a whole number");
  }
  if (value < 0 || value > MAX_LABEL_ROUND) {
    throw new RangeError(`labelRound must be between 0 and ${MAX_LABEL_ROUND}`);
  }
  return value;
}

/** Label stream seed for a pixel seed + label round. Deterministic. */
export function labelSeedFor(pixelSeed, labelRound) {
  validateSeed(pixelSeed, "pixelSeed");
  validateLabelRound(labelRound);
  return (pixelSeed + 100000 + labelRound * 1000003) >>> 0;
}

/** Mulberry32-style stream. Same algorithm as the research prototype. */
export function randomStream(seed) {
  let state = validateSeed(seed) | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 192 source images, each 20x10 pixels with values in 0..63. Labels excluded. */
export function generatePixels(pixelSeed) {
  validateSeed(pixelSeed, "pixelSeed");
  const value = randomStream(pixelSeed);
  const sources = new Array(SOURCE_COUNT);
  for (let s = 0; s < SOURCE_COUNT; s++) {
    const pixels = new Uint8Array(SOURCE_WIDTH * SOURCE_HEIGHT);
    for (let i = 0; i < pixels.length; i++) {
      pixels[i] = Math.floor(value() * PIXEL_VALUES);
    }
    sources[s] = pixels;
  }
  return sources;
}

/** One independent fair coin-flip label (0/1) per source for a label round. */
export function generateLabels(pixelSeed, labelRound = 0) {
  const label = randomStream(labelSeedFor(pixelSeed, labelRound));
  const labels = new Uint8Array(SOURCE_COUNT);
  for (let s = 0; s < SOURCE_COUNT; s++) {
    labels[s] = label() >= 0.5 ? 1 : 0;
  }
  return labels;
}

function copyLabels(labelsBySource) {
  if (labelsBySource == null) return null;
  if (labelsBySource.length !== SOURCE_COUNT) {
    throw new RangeError(`labelsBySource must have ${SOURCE_COUNT} entries`);
  }
  const copy = new Uint8Array(SOURCE_COUNT);
  for (let i = 0; i < SOURCE_COUNT; i++) {
    const v = labelsBySource[i];
    if (v !== 0 && v !== 1) {
      throw new RangeError(`labelsBySource[${i}] must be 0 or 1`);
    }
    copy[i] = v;
  }
  return copy;
}

/**
 * Full source set: pixels plus one label per source.
 * `labelsBySource` is an internal override used by tests to prove that
 * predictions never read test labels; normal callers omit it.
 */
export function createSources({ pixelSeed = 1, labelRound = 0, labelsBySource = null } = {}) {
  validateSeed(pixelSeed, "pixelSeed");
  validateLabelRound(labelRound);
  const pixels = generatePixels(pixelSeed);
  const labels = copyLabels(labelsBySource) ?? generateLabels(pixelSeed, labelRound);
  return Object.freeze(
    pixels.map((px, sourceId) =>
      Object.freeze({ sourceId, pixels: px, label: labels[sourceId] }),
    ),
  );
}
