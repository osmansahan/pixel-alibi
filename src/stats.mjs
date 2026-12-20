// Statistical diagnostics for Pixel Alibi:
//   1. Exact closed-form expectation (0.5 + 0.5q) vs live convergence over
//      fresh coin-flip label draws.
//   2. Source-level bootstrap 95% confidence intervals (resampling image
//      sources with replacement) plus disjoint cohort cross-checks.
//
// Keep the distinction explicit: label randomization varies labels on fixed
// images, while source-level bootstrap varies which images are sampled.

import { generateLabels, randomStream } from "./generate.mjs";

const DEFAULT_CONVERGENCE_CHECKPOINTS = Object.freeze([
  1, 2, 5, 10, 25, 50, 100, 200, 400, 600, 800, 1000,
]);

function round2(value) {
  return Math.round(value * 100) / 100;
}

function round4(value) {
  return Math.round(value * 10000) / 10000;
}

function percentileSummary(values) {
  const sorted = Float64Array.from(values).sort();
  const n = sorted.length;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += sorted[i];
  const lowIdx = Math.floor(0.025 * (n - 1));
  const highIdx = Math.ceil(0.975 * (n - 1));
  const midIdx = Math.floor(n / 2);
  const median = n % 2 === 1 ? sorted[midIdx] : (sorted[midIdx - 1] + sorted[midIdx]) / 2;
  return Object.freeze({
    mean: round2(sum / n),
    median: round2(median),
    ciLow: round2(sorted[lowIdx]),
    ciHigh: round2(sorted[highIdx]),
  });
}

function summarizeCohort(label, indices, origCorrect, exclCorrect, sameSrc) {
  const total = indices.length;
  let bHit = 0;
  let eHit = 0;
  let ss = 0;
  for (let i = 0; i < total; i++) {
    const idx = indices[i];
    bHit += origCorrect[idx];
    eHit += exclCorrect[idx];
    ss += sameSrc[idx];
  }
  const baselinePct = round2((bHit / total) * 100);
  const excludedPct = round2((eHit / total) * 100);
  return Object.freeze({
    label,
    total,
    baselineCorrect: bHit,
    excludedCorrect: eHit,
    sameSourceCount: ss,
    baselinePct,
    excludedPct,
    dropPP: round2(baselinePct - excludedPct),
  });
}

function buildHistogram(values, targetBins = 24) {
  let minVal = Infinity;
  let maxVal = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }
  if (minVal === maxVal) {
    return Object.freeze({
      min: round2(minVal),
      max: round2(maxVal),
      maxCount: values.length,
      bins: Object.freeze([
        Object.freeze({ low: round2(minVal), high: round2(maxVal), count: values.length }),
      ]),
    });
  }
  const span = maxVal - minVal;
  const binWidth = span / targetBins;
  const counts = new Int32Array(targetBins);
  for (let i = 0; i < values.length; i++) {
    const raw = Math.floor((values[i] - minVal) / binWidth);
    const idx = Math.max(0, Math.min(targetBins - 1, raw));
    counts[idx] += 1;
  }
  let maxCount = 0;
  const bins = new Array(targetBins);
  for (let b = 0; b < targetBins; b++) {
    if (counts[b] > maxCount) maxCount = counts[b];
    bins[b] = Object.freeze({
      low: round2(minVal + b * binWidth),
      high: round2(minVal + (b + 1) * binWidth),
      count: counts[b],
    });
  }
  return Object.freeze({
    min: round2(minVal),
    max: round2(maxVal),
    maxCount,
    bins: Object.freeze(bins),
  });
}

/**
 * Compare exact closed-form theory E[Acc] = 0.5 + 0.5*q (where q is the
 * same-source neighbour fraction) against running cumulative means across
 * fresh independent coin-flip label draws.
 */
export function computeTheoryConvergence(
  result,
  audit,
  { maxRounds = 1000, startRound = 0, checkpoints = DEFAULT_CONVERGENCE_CHECKPOINTS } = {},
) {
  if (!result || result.flipTrainIndex !== null) {
    throw new RangeError("computeTheoryConvergence requires a clean baseline run (flipTrainIndex === null)");
  }
  if (!Number.isInteger(maxRounds) || maxRounds < 1 || maxRounds > 10000) {
    throw new RangeError("maxRounds must be a whole number in 1..10000");
  }
  if (!Number.isInteger(startRound) || startRound < 0) {
    throw new RangeError("startRound must be a non-negative whole number");
  }

  const total = result.test.length;
  const q = result.sameSourceCount / total;
  const theoreticalBaselinePct = round4((0.5 + 0.5 * q) * 100);
  const theoreticalExcludedPct = 50;

  const testSrc = result.test.map((t) => t.sourceId);
  const origSrc = result.neighbours.map((k) => result.train[k].sourceId);
  const exclSrc = audit.rows.map((r) => result.train[r.excludedNeighbour].sourceId);

  const wanted = new Set(checkpoints.filter((c) => Number.isInteger(c) && c >= 1 && c <= maxRounds));
  wanted.add(maxRounds);
  const sortedRounds = [...wanted].sort((a, b) => a - b);

  let origHits = 0;
  let exclHits = 0;
  let cpIdx = 0;
  const points = [];

  for (let r = 0; r < maxRounds; r++) {
    const labels = generateLabels(result.pixelSeed, startRound + r);
    for (let i = 0; i < total; i++) {
      const y = labels[testSrc[i]];
      if (labels[origSrc[i]] === y) origHits += 1;
      if (labels[exclSrc[i]] === y) exclHits += 1;
    }
    const roundNum = r + 1;
    if (roundNum === sortedRounds[cpIdx]) {
      const denom = roundNum * total;
      points.push(
        Object.freeze({
          round: roundNum,
          baselinePct: round4((origHits / denom) * 100),
          excludedPct: round4((exclHits / denom) * 100),
        }),
      );
      cpIdx += 1;
    }
  }

  const finalPoint = points[points.length - 1];
  const measuredBaselinePct = round2(finalPoint.baselinePct);
  const measuredExcludedPct = round2(finalPoint.excludedPct);
  const gapBaselinePP = round4(finalPoint.baselinePct - theoreticalBaselinePct);
  const gapExcludedPP = round4(finalPoint.excludedPct - theoreticalExcludedPct);

  return Object.freeze({
    sameSourceCount: result.sameSourceCount,
    total,
    q: round4(q),
    maxRounds,
    startRound,
    theoreticalBaselinePct,
    theoreticalExcludedPct,
    measuredBaselinePct,
    measuredExcludedPct,
    gapBaselinePP,
    gapExcludedPP,
    points: Object.freeze(points),
    formulaScope: "Holds strictly for label-independent 1-NN on balanced coin-flip labels.",
  });
}

/**
 * Deterministic source-level bootstrap (resampling the N locked test sources
 * with replacement) plus two independent disjoint-cohort cross-checks.
 */
export function runSourceBootstrap(
  result,
  audit,
  { replicates = 1000, seed = 2026 } = {},
) {
  if (!result || result.flipTrainIndex !== null) {
    throw new RangeError("runSourceBootstrap requires a clean baseline run (flipTrainIndex === null)");
  }
  if (!Number.isInteger(replicates) || replicates < 100 || replicates > 5000) {
    throw new RangeError("replicates must be a whole number in 100..5000");
  }

  const total = result.test.length;
  const origCorrect = new Uint8Array(total);
  const exclCorrect = new Uint8Array(total);
  const placCorrect = new Uint8Array(total);
  const sameSrc = new Uint8Array(total);

  for (let i = 0; i < total; i++) {
    const row = audit.rows[i];
    origCorrect[i] = row.originalCorrect ? 1 : 0;
    exclCorrect[i] = row.excludedCorrect ? 1 : 0;
    placCorrect[i] = row.placeboCorrect ? 1 : 0;
    sameSrc[i] = result.train[result.neighbours[i]].sourceId === result.test[i].sourceId ? 1 : 0;
  }

  const rng = randomStream(seed);
  const bootBase = new Float64Array(replicates);
  const bootExcl = new Float64Array(replicates);
  const bootPlac = new Float64Array(replicates);
  const bootDrop = new Float64Array(replicates);
  const bootSameRate = new Float64Array(replicates);
  const bootExpDrop = new Float64Array(replicates);

  for (let b = 0; b < replicates; b++) {
    let oSum = 0;
    let eSum = 0;
    let pSum = 0;
    let sSum = 0;
    for (let j = 0; j < total; j++) {
      const idx = Math.floor(rng() * total);
      oSum += origCorrect[idx];
      eSum += exclCorrect[idx];
      pSum += placCorrect[idx];
      sSum += sameSrc[idx];
    }
    const bPct = (oSum / total) * 100;
    const ePct = (eSum / total) * 100;
    const pPct = (pSum / total) * 100;
    const sPct = (sSum / total) * 100;
    bootBase[b] = bPct;
    bootExcl[b] = ePct;
    bootPlac[b] = pPct;
    bootDrop[b] = bPct - ePct;
    bootSameRate[b] = sPct;
    bootExpDrop[b] = 0.5 * sPct;
  }

  const evenIdx = [];
  const oddIdx = [];
  const firstHalf = [];
  const secondHalf = [];
  const mid = Math.floor(total / 2);
  for (let i = 0; i < total; i++) {
    if (i % 2 === 0) evenIdx.push(i);
    else oddIdx.push(i);
    if (i < mid) firstHalf.push(i);
    else secondHalf.push(i);
  }

  const cohorts = Object.freeze([
    summarizeCohort(`Even indices (${evenIdx.length})`, evenIdx, origCorrect, exclCorrect, sameSrc),
    summarizeCohort(`Odd indices (${oddIdx.length})`, oddIdx, origCorrect, exclCorrect, sameSrc),
    summarizeCohort(`Sources #1–${mid} (${firstHalf.length})`, firstHalf, origCorrect, exclCorrect, sameSrc),
    summarizeCohort(`Sources #${mid + 1}–${total} (${secondHalf.length})`, secondHalf, origCorrect, exclCorrect, sameSrc),
  ]);

  return Object.freeze({
    replicates,
    seed,
    total,
    baselinePct: percentileSummary(bootBase),
    excludedPct: percentileSummary(bootExcl),
    placeboPct: percentileSummary(bootPlac),
    dropPP: percentileSummary(bootDrop),
    sameSourceRatePct: percentileSummary(bootSameRate),
    expectedDropPP: percentileSummary(bootExpDrop),
    dropHistogram: buildHistogram(bootDrop, 24),
    cohorts,
    distinctionNote:
      "Source-level bootstrap resamples image sources with replacement (capturing image-selection variance). " +
      "By contrast, 1,000-round label randomization keeps the exact same images and redraws coin-flip labels (capturing label-noise variance).",
  });
}
