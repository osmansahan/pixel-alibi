// Counterfactual leakage audit: for each locked test query, compare three
// independent evaluations on the same clean baseline:
//   1. Original baseline (all 128 training rows).
//   2. Per-query same-source exclusion (drop the training row matching test.sourceId).
//   3. Per-query placebo exclusion (drop a deterministic different-source row).
//
// Secrecy invariant: `predictExcluding` accepts only query histogram, training
// histograms, training labels and an excluded index — never test labels.
// Original training indices and lowest-index tie-breaking are always preserved.

import { generateLabels, MAX_LABEL_ROUND } from "./generate.mjs";
import { histogram, squaredDistance } from "./predict.mjs";
import { CONDITIONS, TEST_COUNT } from "./split.mjs";

export const AUDIT_PROTOCOL_VERSION = 1;
export const ATTRIBUTION_CLASSES = Object.freeze([
  "dependent",
  "retained",
  "other-correct",
  "incorrect",
]);

/**
 * Classify one test prediction under counterfactual same-source exclusion.
 * - dependent:     same-source neighbour, prediction changes when excluded.
 * - retained:      same-source neighbour, prediction unchanged when excluded.
 * - other-correct: different-source neighbour, original prediction is correct.
 * - incorrect:     different-source neighbour, original prediction is wrong.
 */
export function classifyAttribution(row, sameSource) {
  if (sameSource && row.changed) return "dependent";
  if (sameSource && !row.changed) return "retained";
  if (row.originalCorrect) return "other-correct";
  return "incorrect";
}

/**
 * Deterministic different-source placebo index for the fixed 64-test / 128-train
 * layout (training rows 64..127 hold paired test sources 0..63 or unseen sources
 * 128..191, so shifting by +1 mod 64 always selects a different source image).
 */
export function placeboIndexFor(testIndex) {
  if (!Number.isInteger(testIndex) || testIndex < 0 || testIndex >= TEST_COUNT) {
    throw new RangeError(`testIndex must be a whole number in 0..${TEST_COUNT - 1}`);
  }
  return 64 + ((testIndex + 1) % 64);
}

/**
 * Nearest training histogram excluding at most one original index.
 * Ties always resolve to the lowest original training index.
 * No test label enters this function.
 */
export function predictExcluding(queryHist, trainHists, trainLabels, excludedIndex) {
  if (!Array.isArray(trainHists) || trainHists.length === 0) {
    throw new RangeError("trainHists must be a non-empty array");
  }
  if (trainHists.length !== trainLabels.length) {
    throw new RangeError("trainHists and trainLabels must have the same length");
  }
  if (
    excludedIndex !== null &&
    excludedIndex !== -1 &&
    (!Number.isInteger(excludedIndex) || excludedIndex < 0 || excludedIndex >= trainHists.length)
  ) {
    throw new RangeError(`excludedIndex must be null, -1, or a whole number in 0..${trainHists.length - 1}`);
  }

  let best = Infinity;
  let bestIndex = -1;
  for (let k = 0; k < trainHists.length; k++) {
    if (k === excludedIndex) continue;
    const d = squaredDistance(queryHist, trainHists[k]);
    if (d < best) {
      best = d;
      bestIndex = k;
    }
  }
  if (bestIndex === -1) {
    throw new RangeError("No remaining training candidates after exclusion");
  }
  return Object.freeze({
    trainIndex: bestIndex,
    distance: best,
    prediction: trainLabels[bestIndex],
  });
}

/**
 * Run the counterfactual leakage audit on a clean baseline experiment result.
 * Does not mutate `result` or any of its arrays.
 */
export function runLeakageAudit(result) {
  if (!result || typeof result !== "object") {
    throw new TypeError("result must be an experiment run object");
  }
  if (result.flipTrainIndex !== null) {
    throw new RangeError("Audit requires a clean baseline (flipTrainIndex must be null)");
  }

  const trainHists = result.train.map((row) => histogram(row.pixels));
  const attributionCounts = {
    dependent: 0,
    retained: 0,
    "other-correct": 0,
    incorrect: 0,
  };

  let excludedCorrect = 0;
  let placeboCorrect = 0;
  let changedCount = 0;
  let placeboChangedCount = 0;

  const rows = result.test.map((test, i) => {
    const query = histogram(test.pixels);
    const sameIndex = result.train.findIndex((row) => row.sourceId === test.sourceId);
    const placeboIndex = placeboIndexFor(i);

    if (result.train[placeboIndex].sourceId === test.sourceId) {
      throw new Error(`Placebo index ${placeboIndex} matched test sourceId ${test.sourceId}`);
    }

    const excluded = predictExcluding(query, trainHists, result.trainLabels, sameIndex);
    const placebo = predictExcluding(query, trainHists, result.trainLabels, placeboIndex);

    const sameSource = result.sameSource[i];
    const originalCorrect = result.correct[i];
    const excludedIsCorrect = excluded.prediction === test.label;
    const placeboIsCorrect = placebo.prediction === test.label;
    const changed = result.predictions[i] !== excluded.prediction;
    const placeboChanged = result.predictions[i] !== placebo.prediction;
    const attribution = classifyAttribution({ changed, originalCorrect }, sameSource);

    if (excludedIsCorrect) excludedCorrect += 1;
    if (placeboIsCorrect) placeboCorrect += 1;
    if (changed) changedCount += 1;
    if (placeboChanged) placeboChangedCount += 1;
    attributionCounts[attribution] += 1;

    return Object.freeze({
      testIndex: i,
      sameSource,
      originalNeighbour: result.neighbours[i],
      originalDistance: result.distances[i],
      originalPrediction: result.predictions[i],
      originalCorrect,
      excludedIndex: sameIndex === -1 ? null : sameIndex,
      excludedNeighbour: excluded.trainIndex,
      excludedDistance: excluded.distance,
      excludedPrediction: excluded.prediction,
      excludedCorrect: excludedIsCorrect,
      placeboIndex,
      placeboNeighbour: placebo.trainIndex,
      placeboDistance: placebo.distance,
      placeboPrediction: placebo.prediction,
      placeboCorrect: placeboIsCorrect,
      changed,
      placeboChanged,
      attribution,
    });
  });

  const total = rows.length;
  const baselineCorrect = result.correctCount;
  const accuracyDropPP =
    total === 0 ? 0 : Math.round(((baselineCorrect - excludedCorrect) / total) * 10000) / 100;

  return Object.freeze({
    protocolVersion: AUDIT_PROTOCOL_VERSION,
    conditionId: result.conditionId,
    pixelSeed: result.pixelSeed,
    labelRound: result.labelRound,
    total,
    baselineCorrect,
    excludedCorrect,
    placeboCorrect,
    changedCount,
    placeboChangedCount,
    accuracyDropPP,
    attributionCounts: Object.freeze(attributionCounts),
    rows: Object.freeze(rows),
  });
}

function roundPct(n, d) {
  if (d === 0) return 0;
  return Math.round((n / d) * 10000) / 100;
}

/**
 * Aggregate per-(seed, condition) audit rows ordered by CONDITIONS.
 */
export function summarizeAuditBatch(seedRows) {
  const byCondition = new Map(CONDITIONS.map((c) => [c.id, []]));
  for (const row of seedRows) {
    const bucket = byCondition.get(row.conditionId);
    if (bucket) bucket.push(row);
  }

  return Object.freeze(
    CONDITIONS.map((c) => {
      const bucket = byCondition.get(c.id);
      let totalPredictions = 0;
      let baselineCorrect = 0;
      let excludedCorrect = 0;
      let placeboCorrect = 0;
      let changedCount = 0;
      const baseVals = [];
      const exclVals = [];
      const placVals = [];

      for (const r of bucket) {
        totalPredictions += r.total;
        baselineCorrect += r.baselineCorrect;
        excludedCorrect += r.excludedCorrect;
        placeboCorrect += r.placeboCorrect;
        changedCount += r.changedCount;
        baseVals.push(r.baselineCorrect);
        exclVals.push(r.excludedCorrect);
        placVals.push(r.placeboCorrect);
      }

      const baselinePct = roundPct(baselineCorrect, totalPredictions);
      const excludedPct = roundPct(excludedCorrect, totalPredictions);
      const placeboPct = roundPct(placeboCorrect, totalPredictions);
      const dropPP =
        totalPredictions === 0
          ? 0
          : Math.round(((baselineCorrect - excludedCorrect) / totalPredictions) * 10000) / 100;

      return Object.freeze({
        conditionId: c.id,
        label: c.label,
        shortLabel: c.shortLabel,
        overlapPercent: c.overlapPercent,
        seedCount: bucket.length,
        totalPredictions,
        baselineCorrect,
        excludedCorrect,
        placeboCorrect,
        changedCount,
        baselinePct,
        excludedPct,
        placeboPct,
        dropPP,
        baselineMin: baseVals.length ? Math.min(...baseVals) : 0,
        baselineMax: baseVals.length ? Math.max(...baseVals) : 0,
        excludedMin: exclVals.length ? Math.min(...exclVals) : 0,
        excludedMax: exclVals.length ? Math.max(...exclVals) : 0,
        placeboMin: placVals.length ? Math.min(...placVals) : 0,
        placeboMax: placVals.length ? Math.max(...placVals) : 0,
      });
    }),
  );
}

/**
 * Format per-(seed, condition) audit rows as RFC-4180 CSV.
 */
export function formatAuditCsv(seedRows) {
  const header =
    "seed,condition,total,baseline_correct,excluded_correct,placebo_correct,changed_count,baseline_accuracy,excluded_accuracy,placebo_accuracy";
  const lines = [header];
  for (const r of seedRows) {
    const baseAcc = r.total ? (r.baselineCorrect / r.total).toFixed(6) : "0.000000";
    const exclAcc = r.total ? (r.excludedCorrect / r.total).toFixed(6) : "0.000000";
    const placAcc = r.total ? (r.placeboCorrect / r.total).toFixed(6) : "0.000000";
    lines.push(
      [
        r.seed,
        r.conditionId,
        r.total,
        r.baselineCorrect,
        r.excludedCorrect,
        r.placeboCorrect,
        r.changedCount,
        baseAcc,
        exclAcc,
        placAcc,
      ].join(","),
    );
  }
  return lines.join("\n") + "\n";
}

/**
 * Run `rounds` independent coin-flip label draws on the fixed images and
 * neighbour choices of a clean baseline and its same-source exclusion audit.
 * Since pixels and neighbours do not depend on labels, each round only needs
 * a fresh label stream — allowing 1,000 rounds in a few tens of milliseconds.
 */
export function runLabelRandomization(result, audit, { rounds = 1000, startRound = 0 } = {}) {
  if (!result || typeof result !== "object") {
    throw new TypeError("result must be an experiment run object");
  }
  if (result.flipTrainIndex !== null) {
    throw new RangeError("Label randomization requires a clean baseline (flipTrainIndex must be null)");
  }
  if (!audit || typeof audit !== "object" || audit.conditionId !== result.conditionId) {
    throw new RangeError("audit must match the supplied baseline result");
  }
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 5000) {
    throw new RangeError("rounds must be a whole number in 1..5000");
  }
  if (!Number.isInteger(startRound) || startRound < 0 || startRound + rounds > MAX_LABEL_ROUND + 1) {
    throw new RangeError(`startRound..startRound+rounds-1 must stay within 0..${MAX_LABEL_ROUND}`);
  }

  const total = result.test.length;
  const testSrc = result.test.map((t) => t.sourceId);
  const origTrainSrc = result.neighbours.map((n) => result.train[n].sourceId);
  const exclTrainSrc = audit.rows.map((r) => result.train[r.excludedNeighbour].sourceId);

  const origHistogram = new Uint32Array(total + 1);
  const exclHistogram = new Uint32Array(total + 1);
  let origSum = 0;
  let exclSum = 0;
  let origMin = total;
  let origMax = 0;
  let exclMin = total;
  let exclMax = 0;

  for (let r = startRound; r < startRound + rounds; r++) {
    const labels = generateLabels(result.pixelSeed, r);
    let oc = 0;
    let ec = 0;
    for (let i = 0; i < total; i++) {
      const tl = labels[testSrc[i]];
      if (labels[origTrainSrc[i]] === tl) oc += 1;
      if (labels[exclTrainSrc[i]] === tl) ec += 1;
    }
    origHistogram[oc] += 1;
    exclHistogram[ec] += 1;
    origSum += oc;
    exclSum += ec;
    if (oc < origMin) origMin = oc;
    if (oc > origMax) origMax = oc;
    if (ec < exclMin) exclMin = ec;
    if (ec > exclMax) exclMax = ec;
  }

  return Object.freeze({
    rounds,
    startRound,
    pixelSeed: result.pixelSeed,
    conditionId: result.conditionId,
    total,
    origHistogram,
    exclHistogram,
    origMeanPct: roundPct(origSum, rounds * total),
    exclMeanPct: roundPct(exclSum, rounds * total),
    origMin,
    origMax,
    exclMin,
    exclMax,
    origPerfectCount: origHistogram[total],
    exclPerfectCount: exclHistogram[total],
  });
}
