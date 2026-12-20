// Controlled two-axis Leakage Stress Test:
//   Axis 1: leakFractionPct (0..100%) — how many of the 64 test sources leak
//           into the training set (nested deterministic order: 5% ⊂ 10% ⊂ ... ⊂ 100%).
//   Axis 2: overlapPercent (0, 20, 40, 60, 80%) — pixel overlap of leaked crops.
//   Controls: labelNoisePct (0..40%, training copy only!), model/k, dataset mode.
//
// Secrecy invariant: test labels are never mutated and never passed to models.

import { createSources, generateLabels, randomStream } from "./generate.mjs";
import { CROP_SIZE, extractCrop, TEST_COUNT } from "./split.mjs";
import { histogram } from "./predict.mjs";
import { loadRealSatelliteSources } from "./real-satellite-data.mjs";
import { loadRealLandCoverSources, predictWithModel } from "./models.mjs";

const OVERLAP_TO_OFFSET = Object.freeze({
  80: 2,
  60: 4,
  40: 6,
  20: 8,
  0: 10,
});

export const STRESS_OVERLAP_OPTIONS = Object.freeze([80, 60, 40, 20, 0]);
export const STRESS_MODEL_OPTIONS = Object.freeze([
  Object.freeze({ id: "knn1", label: "1-NN" }),
  Object.freeze({ id: "knn3", label: "3-NN" }),
  Object.freeze({ id: "knn5", label: "5-NN" }),
  Object.freeze({ id: "knn7", label: "7-NN" }),
  Object.freeze({ id: "logreg", label: "Logistic Regression" }),
  Object.freeze({ id: "tree", label: "Decision Tree" }),
  Object.freeze({ id: "random", label: "Random Guess" }),
]);

// Fixed Fisher-Yates permutation of 0..63 so higher leak fractions strictly
// contain every source leaked at lower fractions.
export const LEAK_ORDER = Object.freeze((() => {
  const arr = Array.from({ length: TEST_COUNT }, (_, i) => i);
  const rng = randomStream(0x51a7e057);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
})());

function round2(v) {
  return Math.round(v * 100) / 100;
}

function resolveOffset(overlapPercent) {
  if (!Object.prototype.hasOwnProperty.call(OVERLAP_TO_OFFSET, overlapPercent)) {
    throw new RangeError(`overlapPercent must be one of: ${STRESS_OVERLAP_OPTIONS.join(", ")}`);
  }
  return OVERLAP_TO_OFFSET[overlapPercent];
}

function loadSourcesForMode(datasetMode, pixelSeed, labelRound) {
  if (datasetMode === "synthetic") {
    return {
      sources: createSources({ pixelSeed, labelRound }),
      numClasses: 2,
    };
  }
  if (datasetMode === "satellite") {
    const raw = loadRealSatelliteSources();
    const labels = generateLabels(pixelSeed, labelRound);
    return {
      sources: Object.freeze(
        raw.map((src, i) => Object.freeze({ ...src, sourceId: i, label: labels[i] })),
      ),
      numClasses: 2,
    };
  }
  if (datasetMode === "satellite-real") {
    return {
      sources: loadRealLandCoverSources(),
      numClasses: 10,
    };
  }
  throw new RangeError(`Unknown datasetMode: ${datasetMode}`);
}

/**
 * Build a controlled train/test split with `leakFractionPct` of the 64 test
 * sources injected into training at `overlapPercent`, plus optional training-only
 * label noise. Test entries and source objects are never mutated.
 */
export function buildStressSplit(
  sources,
  {
    leakFractionPct = 100,
    overlapPercent = 80,
    labelNoisePct = 0,
    numClasses = 2,
    noiseSeed = 99,
  } = {},
) {
  if (typeof leakFractionPct !== "number" || leakFractionPct < 0 || leakFractionPct > 100) {
    throw new RangeError("leakFractionPct must be in 0..100");
  }
  if (typeof labelNoisePct !== "number" || labelNoisePct < 0 || labelNoisePct > 40) {
    throw new RangeError("labelNoisePct must be in 0..40");
  }
  const offset = resolveOffset(overlapPercent);
  const leakedCount = Math.round((leakFractionPct / 100) * TEST_COUNT);
  const leakedIndices = new Set(LEAK_ORDER.slice(0, leakedCount));
  const testRect = Object.freeze({ x: 0, y: 0, w: CROP_SIZE, h: CROP_SIZE });
  const shiftedRect = Object.freeze({ x: offset, y: 0, w: CROP_SIZE, h: CROP_SIZE });

  const test = new Array(TEST_COUNT);
  for (let i = 0; i < TEST_COUNT; i++) {
    const src = sources[i];
    test[i] = Object.freeze({
      index: i,
      sourceId: src.sourceId,
      rect: testRect,
      pixels: extractCrop(src.pixels, testRect),
      label: src.label,
      role: "test",
    });
  }

  const train = new Array(128);
  for (let i = 0; i < 64; i++) {
    const src = sources[64 + i];
    train[i] = Object.freeze({
      index: i,
      sourceId: src.sourceId,
      rect: testRect,
      pixels: extractCrop(src.pixels, testRect),
      label: src.label,
      role: "base",
    });
  }
  for (let i = 0; i < 64; i++) {
    const isLeaked = leakedIndices.has(i);
    const src = isLeaked ? sources[i] : sources[128 + i];
    const rect = isLeaked ? shiftedRect : testRect;
    train[64 + i] = Object.freeze({
      index: 64 + i,
      sourceId: src.sourceId,
      rect,
      pixels: extractCrop(src.pixels, rect),
      label: src.label,
      role: isLeaked ? "paired" : "unseen",
    });
  }

  // Corrupt training labels on a copy only; locked test labels remain untouched.
  const trainLabels = train.map((e) => e.label);
  const noiseCount = Math.round((labelNoisePct / 100) * trainLabels.length);
  if (noiseCount > 0) {
    const rng = randomStream(noiseSeed);
    const order = Array.from({ length: trainLabels.length }, (_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = order[i];
      order[i] = order[j];
      order[j] = tmp;
    }
    for (let n = 0; n < noiseCount; n++) {
      const idx = order[n];
      if (numClasses === 2) {
        trainLabels[idx] = 1 - trainLabels[idx];
      } else {
        const shift = 1 + Math.floor(rng() * (numClasses - 1));
        trainLabels[idx] = (trainLabels[idx] + shift) % numClasses;
      }
    }
  }

  return Object.freeze({
    test: Object.freeze(test),
    train: Object.freeze(train),
    trainLabels: Object.freeze(trainLabels),
    leakedCount,
    leakedSourceIds: Object.freeze([...leakedIndices].sort((a, b) => a - b)),
    noiseCount,
    leakFractionPct,
    overlapPercent,
    labelNoisePct,
  });
}

function evaluateSplit(split, modelId, numClasses, seed) {
  const trainHists = split.train.map((e) => histogram(e.pixels));
  const testHists = split.test.map((e) => histogram(e.pixels));
  const pred = predictWithModel(modelId, trainHists, split.trainLabels, testHists, {
    numClasses,
    seed,
  });
  let correctCount = 0;
  for (let i = 0; i < split.test.length; i++) {
    if (pred.predictions[i] === split.test[i].label) correctCount += 1;
  }
  let sameSourceNeighbourCount = null;
  let sameSourceVoteSharePct = null;
  if (pred.neighbours) {
    let sc = 0;
    for (let i = 0; i < pred.neighbours.length; i++) {
      if (split.train[pred.neighbours[i]].sourceId === split.test[i].sourceId) sc += 1;
    }
    sameSourceNeighbourCount = sc;
    sameSourceVoteSharePct = round2((sc / split.test.length) * 100);
  } else if (pred.topKNeighbours) {
    let sameVotes = 0;
    let totalVotes = 0;
    for (let i = 0; i < pred.topKNeighbours.length; i++) {
      const testSrc = split.test[i].sourceId;
      const list = pred.topKNeighbours[i];
      for (let m = 0; m < list.length; m++) {
        totalVotes += 1;
        if (split.train[list[m]].sourceId === testSrc) sameVotes += 1;
      }
    }
    sameSourceVoteSharePct = round2((sameVotes / totalVotes) * 100);
  }
  return {
    correctCount,
    total: split.test.length,
    accuracyPct: round2((correctCount / split.test.length) * 100),
    sameSourceNeighbourCount,
    sameSourceVoteSharePct,
  };
}

/**
 * Evaluate a single controlled stress-test configuration alongside its matched
 * 0%-leak (Unseen) control with identical noise and model settings.
 */
export function runStressTestPoint({
  datasetMode = "satellite",
  pixelSeed = 1,
  labelRound = 0,
  leakFractionPct = 100,
  overlapPercent = 80,
  labelNoisePct = 0,
  modelId = "knn1",
  noiseSeed = 99,
} = {}) {
  const { sources, numClasses } = loadSourcesForMode(datasetMode, pixelSeed, labelRound);
  const split = buildStressSplit(sources, {
    leakFractionPct,
    overlapPercent,
    labelNoisePct,
    numClasses,
    noiseSeed,
  });
  const unseenSplit =
    split.leakedCount === 0
      ? split
      : buildStressSplit(sources, {
          leakFractionPct: 0,
          overlapPercent,
          labelNoisePct,
          numClasses,
          noiseSeed,
        });

  const active = evaluateSplit(split, modelId, numClasses, pixelSeed + labelRound * 17);
  const unseen =
    split.leakedCount === 0
      ? active
      : evaluateSplit(unseenSplit, modelId, numClasses, pixelSeed + labelRound * 17);

  return Object.freeze({
    datasetMode,
    modelId,
    numClasses,
    leakFractionPct,
    overlapPercent,
    labelNoisePct,
    leakedSourceCount: split.leakedCount,
    noiseCount: split.noiseCount,
    correctCount: active.correctCount,
    total: active.total,
    accuracyPct: active.accuracyPct,
    sameSourceNeighbourCount: active.sameSourceNeighbourCount,
    sameSourceVoteSharePct: active.sameSourceVoteSharePct,
    unseenAccuracyPct: unseen.accuracyPct,
    inflationPP: round2(active.accuracyPct - unseen.accuracyPct),
  });
}

/**
 * Sweep leakage fraction (0..100%) across multiple overlap curves so the UI
 * can plot both independent leakage axes side by side.
 */
export function runLeakageStressSweep({
  datasetMode = "satellite",
  pixelSeed = 1,
  labelRound = 0,
  labelNoisePct = 0,
  modelId = "knn1",
  leakFractions = [0, 5, 10, 20, 35, 50, 75, 100],
  overlaps = [80, 40, 0],
  noiseSeed = 99,
} = {}) {
  const { sources, numClasses } = loadSourcesForMode(datasetMode, pixelSeed, labelRound);
  const modelSeed = pixelSeed + labelRound * 17;
  const unseenSplit = buildStressSplit(sources, {
    leakFractionPct: 0,
    overlapPercent: overlaps[0],
    labelNoisePct,
    numClasses,
    noiseSeed,
  });
  const unseenEval = evaluateSplit(unseenSplit, modelId, numClasses, modelSeed);

  const series = overlaps.map((overlapPercent) => {
    const points = leakFractions.map((leakFractionPct) => {
      if (leakFractionPct === 0) {
        return Object.freeze({
          leakFractionPct: 0,
          leakedSourceCount: 0,
          accuracyPct: unseenEval.accuracyPct,
          sameSourceNeighbourCount: unseenEval.sameSourceNeighbourCount,
        });
      }
      const split = buildStressSplit(sources, {
        leakFractionPct,
        overlapPercent,
        labelNoisePct,
        numClasses,
        noiseSeed,
      });
      const ev = evaluateSplit(split, modelId, numClasses, modelSeed);
      return Object.freeze({
        leakFractionPct,
        leakedSourceCount: split.leakedCount,
        accuracyPct: ev.accuracyPct,
        sameSourceNeighbourCount: ev.sameSourceNeighbourCount,
      });
    });
    return Object.freeze({
      overlapPercent,
      points: Object.freeze(points),
    });
  });

  return Object.freeze({
    datasetMode,
    numClasses,
    modelId,
    labelNoisePct,
    unseenAccuracyPct: unseenEval.accuracyPct,
    leakFractions: Object.freeze([...leakFractions]),
    overlaps: Object.freeze([...overlaps]),
    series: Object.freeze(series),
  });
}
