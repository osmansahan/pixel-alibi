// Colour-histogram nearest-neighbour prediction.
//
// Secrecy by API design: `predictAll` receives only training histograms,
// training labels, and query histograms. There is no parameter through
// which a test label could reach the prediction code. Test labels are
// used afterwards, in experiment.mjs, solely for scoring.

export const HISTOGRAM_BINS = 64;

/** 64-bin count histogram of a crop's pixel values. Counts sum to pixels.length. */
export function histogram(pixels, bins = HISTOGRAM_BINS) {
  const hist = new Uint8Array(bins);
  for (let i = 0; i < pixels.length; i++) {
    const v = pixels[i];
    if (!Number.isInteger(v) || v < 0 || v >= bins) {
      throw new RangeError(`pixel value at index ${i} must be a whole number in 0..${bins - 1}`);
    }
    hist[v] += 1;
  }
  return hist;
}

/** Squared Euclidean distance between two histograms. */
export function squaredDistance(a, b) {
  if (a.length !== b.length) throw new RangeError("histograms must have the same length");
  let d = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = a[i] - b[i];
    d += diff * diff;
  }
  return d;
}

/**
 * Second, independent route to the same value:
 * ||a-b||^2 = ||a||^2 + ||b||^2 - 2(a.b). Exact for these small integers.
 * Used by tests to cross-check the direct computation.
 */
export function squaredDistanceViaDot(a, b) {
  if (a.length !== b.length) throw new RangeError("histograms must have the same length");
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return normA + normB - 2 * dot;
}

/** Nearest training row: smallest distance, lowest index on ties. */
export function nearestNeighbour(queryHist, trainHists) {
  if (!trainHists.length) throw new RangeError("trainHists must not be empty");
  let best = Infinity;
  let bestIndex = -1;
  for (let k = 0; k < trainHists.length; k++) {
    const d = squaredDistance(queryHist, trainHists[k]);
    if (d < best) {
      best = d;
      bestIndex = k;
    }
  }
  return { trainIndex: bestIndex, distance: best };
}

/**
 * Predict labels for query histograms.
 * @returns frozen array of {trainIndex, distance, prediction}
 */
export function predictAll(trainHists, trainLabels, queryHists) {
  if (trainHists.length !== trainLabels.length) {
    throw new RangeError("trainHists and trainLabels must have the same length");
  }
  const out = new Array(queryHists.length);
  for (let i = 0; i < queryHists.length; i++) {
    const { trainIndex, distance } = nearestNeighbour(queryHists[i], trainHists);
    out[i] = Object.freeze({ trainIndex, distance, prediction: trainLabels[trainIndex] });
  }
  return Object.freeze(out);
}
