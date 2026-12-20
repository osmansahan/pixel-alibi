// Experiment runner: scoring, label redraws, and the flip-one-label
// intervention (forecast first, then recompute for real).
//
// Every run is computed fresh from the immutable source set. A flip is
// applied to a copy of the training labels inside a single run, so the
// baseline can never be mutated by an intervention and switching
// conditions can never carry a flip across.

import { createSources, generateLabels, SOURCE_COUNT, validateSeed, validateLabelRound } from "./generate.mjs";
import { buildSplit, conditionById, TRAIN_COUNT } from "./split.mjs";
import { histogram, predictAll } from "./predict.mjs";

export { CONDITIONS, conditionById } from "./split.mjs";

function validateTrainIndex(trainIndex) {
  if (!Number.isInteger(trainIndex) || trainIndex < 0 || trainIndex >= TRAIN_COUNT) {
    throw new RangeError(`trainIndex must be a whole number in 0..${TRAIN_COUNT - 1}`);
  }
  return trainIndex;
}

function attachLabels(sourcesPixels, pixelSeed, labelRound, labelsBySource) {
  if (!Array.isArray(sourcesPixels) || sourcesPixels.length !== SOURCE_COUNT) {
    throw new RangeError(`sourcesPixels must contain exactly ${SOURCE_COUNT} sources`);
  }
  let labels;
  if (labelsBySource != null) {
    if (labelsBySource.length !== SOURCE_COUNT) {
      throw new RangeError(`labelsBySource must have ${SOURCE_COUNT} entries`);
    }
    labels = new Uint8Array(SOURCE_COUNT);
    for (let i = 0; i < SOURCE_COUNT; i++) {
      const v = labelsBySource[i];
      if (v !== 0 && v !== 1) throw new RangeError(`labelsBySource[${i}] must be 0 or 1`);
      labels[i] = v;
    }
  } else {
    labels = generateLabels(pixelSeed, labelRound);
  }
  return Object.freeze(
    sourcesPixels.map((src, i) =>
      Object.freeze({
        ...src,
        sourceId: i,
        label: labels[i],
      }),
    ),
  );
}

function buildExperiment(sources, { pixelSeed, labelRound, datasetId, rebuildWithRound }) {
  const labels = new Uint8Array(sources.map((s) => s.label));

  /**
   * Run one condition from scratch.
   * @param {string} conditionId
   * @param {{flipTrainIndex?: number|null}} [options]
   *   flipTrainIndex flips that training label on a copy, for this run only.
   */
  function run(conditionId, { flipTrainIndex = null } = {}) {
    if (flipTrainIndex !== null) validateTrainIndex(flipTrainIndex);
    const split = buildSplit(sources, conditionId);

    const trainLabels = split.train.map((e) => e.label);
    if (flipTrainIndex !== null) {
      trainLabels[flipTrainIndex] = 1 - trainLabels[flipTrainIndex];
    }

    const trainHists = split.train.map((e) => histogram(e.pixels));
    const queryHists = split.test.map((e) => histogram(e.pixels));
    // Prediction sees histograms + training labels only. Test labels,
    // source ids and rectangles enter only below, after prediction.
    const predicted = predictAll(trainHists, trainLabels, queryHists);

    const neighbours = predicted.map((p) => p.trainIndex);
    const distances = predicted.map((p) => p.distance);
    const predictions = predicted.map((p) => p.prediction);
    const correct = predictions.map((p, i) => p === split.test[i].label);
    const sameSource = neighbours.map(
      (trainIndex, i) => split.train[trainIndex].sourceId === split.test[i].sourceId,
    );

    return Object.freeze({
      pixelSeed,
      labelRound,
      conditionId,
      condition: split.condition,
      flipTrainIndex,
      test: split.test,
      train: split.train,
      trainLabels: Object.freeze([...trainLabels]),
      neighbours: Object.freeze(neighbours),
      distances: Object.freeze(distances),
      predictions: Object.freeze(predictions),
      correct: Object.freeze(correct),
      correctCount: correct.reduce((n, c) => n + (c ? 1 : 0), 0),
      sameSource: Object.freeze(sameSource),
      sameSourceCount: sameSource.reduce((n, c) => n + (c ? 1 : 0), 0),
    });
  }

  /** Forecast: test indices whose chosen neighbour is `trainIndex` (pre-flip result). */
  function forecastAffected(result, trainIndex) {
    validateTrainIndex(trainIndex);
    const affected = [];
    for (let i = 0; i < result.neighbours.length; i++) {
      if (result.neighbours[i] === trainIndex) affected.push(i);
    }
    return affected;
  }

  /**
   * Flip trial: forecast from the baseline run, then a genuinely separate
   * flipped run. `actualChanged` is derived by comparing the two runs'
   * predictions; the forecast is never copied into the result.
   */
  function flipTrial(conditionId, trainIndex) {
    validateTrainIndex(trainIndex);
    const before = run(conditionId);
    const forecast = forecastAffected(before, trainIndex);
    const after = run(conditionId, { flipTrainIndex: trainIndex });
    const actualChanged = [];
    for (let i = 0; i < before.predictions.length; i++) {
      if (before.predictions[i] !== after.predictions[i]) actualChanged.push(i);
    }
    const matches =
      forecast.length === actualChanged.length &&
      forecast.every((v, i) => v === actualChanged[i]);
    return Object.freeze({
      conditionId,
      trainIndex,
      forecast: Object.freeze(forecast),
      actualChanged: Object.freeze(actualChanged),
      matches,
      before,
      after,
    });
  }

  /** New experiment with freshly drawn labels; pixel seed (images) unchanged. */
  function withLabelRound(nextRound) {
    return rebuildWithRound(nextRound);
  }

  return Object.freeze({
    datasetId,
    pixelSeed,
    labelRound,
    sources,
    labelsBySource: labels,
    run,
    forecastAffected,
    flipTrial,
    withLabelRound,
    conditionById,
  });
}

export function createExperiment({ pixelSeed = 1, labelRound = 0, labelsBySource = null } = {}) {
  validateSeed(pixelSeed, "pixelSeed");
  validateLabelRound(labelRound);
  const sources = createSources({ pixelSeed, labelRound, labelsBySource });
  return buildExperiment(sources, {
    pixelSeed,
    labelRound,
    datasetId: "synthetic",
    rebuildWithRound: (nextRound) => createExperiment({ pixelSeed, labelRound: nextRound }),
  });
}

/**
 * Create an experiment over 192 external/real 20x10 sources using the exact
 * same split, histogram 1-NN predictor, flip trial and coin-flip label stream.
 */
export function createExperimentFromPixels({
  sourcesPixels,
  pixelSeed = 1,
  labelRound = 0,
  labelsBySource = null,
  datasetId = "custom",
} = {}) {
  validateSeed(pixelSeed, "pixelSeed");
  validateLabelRound(labelRound);
  const sources = attachLabels(sourcesPixels, pixelSeed, labelRound, labelsBySource);
  return buildExperiment(sources, {
    pixelSeed,
    labelRound,
    datasetId,
    rebuildWithRound: (nextRound) =>
      createExperimentFromPixels({
        sourcesPixels,
        pixelSeed,
        labelRound: nextRound,
        datasetId,
      }),
  });
}
