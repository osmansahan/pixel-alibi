// Multi-model classifiers and real EuroSAT 10-class land-cover evaluation.
//
// Secrecy by API design: every model receives only training histograms,
// training labels, and query histograms. There is no parameter through which
// a test label can reach prediction code. All classifiers are deterministic
// and zero-dependency.

import { randomStream } from "./generate.mjs";
import { buildSplit, CONDITIONS, conditionById } from "./split.mjs";
import { HISTOGRAM_BINS, histogram, predictAll, squaredDistance } from "./predict.mjs";
import { loadRealSatelliteSources, REAL_SATELLITE_SOURCES_META } from "./real-satellite-data.mjs";

export const MODEL_SPECS = Object.freeze([
  Object.freeze({
    id: "knn1",
    label: "1-NN (reference)",
    shortLabel: "1-NN",
    family: "Instance-based",
    description: "Copies the label of the single closest 64-bin colour histogram (lowest index wins ties).",
  }),
  Object.freeze({
    id: "knn5",
    label: "5-NN (majority vote)",
    shortLabel: "5-NN",
    family: "Instance-based",
    description: "Majority vote across the 5 closest training histograms (lowest class id wins ties).",
  }),
  Object.freeze({
    id: "logreg",
    label: "Logistic Regression",
    shortLabel: "LogReg",
    family: "Linear (L2 softmax)",
    description: "Deterministic L2-regularized multinomial softmax trained on L1-normalized 64-bin histograms.",
  }),
  Object.freeze({
    id: "tree",
    label: "Decision Tree (CART)",
    shortLabel: "Tree",
    family: "Non-linear (Gini)",
    description: "Deterministic Gini-impurity classification tree (max depth 6, min split 3).",
  }),
  Object.freeze({
    id: "random",
    label: "Random Guess",
    shortLabel: "Random",
    family: "Control baseline",
    description: "Uniform deterministic pseudo-random guess inspecting neither pixels nor labels.",
  }),
]);

export const SUPPORTED_MODEL_IDS = Object.freeze(MODEL_SPECS.map((m) => m.id));

export const EUROSAT_CLASS_NAMES = Object.freeze(
  Array.from({ length: 10 }, (_, classId) => {
    const found = REAL_SATELLITE_SOURCES_META.find((m) => m.classId === classId);
    return found ? found.className : `Class ${classId}`;
  }),
);

function roundPct(n, d) {
  if (d === 0) return 0;
  return Math.round((n / d) * 10000) / 100;
}

function normalizeHistograms(hists) {
  return hists.map((h) => {
    let sum = 0;
    for (let i = 0; i < h.length; i++) sum += h[i];
    const inv = sum > 0 ? 1 / sum : 1;
    const out = new Float64Array(h.length);
    for (let i = 0; i < h.length; i++) out[i] = h[i] * inv;
    return out;
  });
}

/**
 * General k-nearest-neighbours predictor (lowest distance, then lowest train
 * index; majority vote breaks ties by lowest class id).
 */
export function predictKnn(trainHists, trainLabels, queryHists, { k = 5, numClasses = 2 } = {}) {
  const effK = Math.max(1, Math.min(k, trainHists.length));
  const preds = new Array(queryHists.length);
  const neighbours = effK === 1 ? new Array(queryHists.length) : null;
  const topKNeighbours = new Array(queryHists.length);
  const votes = new Int32Array(numClasses);
  const ranked = new Array(trainHists.length);

  for (let i = 0; i < queryHists.length; i++) {
    const q = queryHists[i];
    for (let j = 0; j < trainHists.length; j++) {
      ranked[j] = { index: j, dist: squaredDistance(q, trainHists[j]) };
    }
    ranked.sort((a, b) => a.dist - b.dist || a.index - b.index);
    if (neighbours) neighbours[i] = ranked[0].index;

    votes.fill(0);
    const chosen = new Array(effK);
    for (let m = 0; m < effK; m++) {
      const idx = ranked[m].index;
      chosen[m] = idx;
      votes[trainLabels[idx]] += 1;
    }
    topKNeighbours[i] = Object.freeze(chosen);
    let bestClass = 0;
    let bestVotes = votes[0];
    for (let c = 1; c < numClasses; c++) {
      if (votes[c] > bestVotes) {
        bestVotes = votes[c];
        bestClass = c;
      }
    }
    preds[i] = bestClass;
  }

  return Object.freeze({
    predictions: Object.freeze(preds),
    neighbours: neighbours ? Object.freeze(neighbours) : null,
    topKNeighbours: Object.freeze(topKNeighbours),
  });
}

/**
 * Deterministic L2-regularized multinomial logistic regression (gradient
 * descent from zero-initialized weights on normalized histograms).
 */
export function predictSoftmax(
  trainHists,
  trainLabels,
  queryHists,
  { numClasses = 2, steps = 150, lr = 4.0, l2 = 1e-3 } = {},
) {
  const X = normalizeHistograms(trainHists);
  const Q = normalizeHistograms(queryHists);
  const n = X.length;
  const d = X[0].length;
  const W = Array.from({ length: numClasses }, () => new Float64Array(d));
  const b = new Float64Array(numClasses);
  const probs = new Float64Array(numClasses);
  const invN = 1 / n;

  for (let step = 0; step < steps; step++) {
    const gW = Array.from({ length: numClasses }, () => new Float64Array(d));
    const gb = new Float64Array(numClasses);
    for (let i = 0; i < n; i++) {
      const xi = X[i];
      let maxLogit = -Infinity;
      for (let c = 0; c < numClasses; c++) {
        let z = b[c];
        const wc = W[c];
        for (let j = 0; j < d; j++) z += wc[j] * xi[j];
        probs[c] = z;
        if (z > maxLogit) maxLogit = z;
      }
      let sum = 0;
      for (let c = 0; c < numClasses; c++) {
        probs[c] = Math.exp(probs[c] - maxLogit);
        sum += probs[c];
      }
      const yi = trainLabels[i];
      for (let c = 0; c < numClasses; c++) {
        const diff = probs[c] / sum - (c === yi ? 1 : 0);
        gb[c] += diff;
        const gwc = gW[c];
        for (let j = 0; j < d; j++) gwc[j] += diff * xi[j];
      }
    }
    for (let c = 0; c < numClasses; c++) {
      b[c] -= lr * gb[c] * invN;
      const wc = W[c];
      const gwc = gW[c];
      for (let j = 0; j < d; j++) {
        wc[j] -= lr * (gwc[j] * invN + l2 * wc[j]);
      }
    }
  }

  const preds = new Array(Q.length);
  for (let i = 0; i < Q.length; i++) {
    const qi = Q[i];
    let bestClass = 0;
    let bestZ = -Infinity;
    for (let c = 0; c < numClasses; c++) {
      let z = b[c];
      const wc = W[c];
      for (let j = 0; j < d; j++) z += wc[j] * qi[j];
      if (z > bestZ) {
        bestZ = z;
        bestClass = c;
      }
    }
    preds[i] = bestClass;
  }
  return Object.freeze({ predictions: Object.freeze(preds), neighbours: null });
}

/**
 * Deterministic CART Gini decision tree on 64-bin colour histograms.
 * Pre-filters active features where min < max in each node for speed.
 */
export function predictDecisionTree(
  trainHists,
  trainLabels,
  queryHists,
  { numClasses = 2, maxDepth = 6, minSamplesSplit = 3 } = {},
) {
  const nFeat = trainHists[0].length || HISTOGRAM_BINS;

  function majority(indices) {
    const cnt = new Int32Array(numClasses);
    for (let i = 0; i < indices.length; i++) cnt[trainLabels[indices[i]]] += 1;
    let bestC = 0;
    let bestV = cnt[0];
    for (let c = 1; c < numClasses; c++) {
      if (cnt[c] > bestV) {
        bestV = cnt[c];
        bestC = c;
      }
    }
    return bestC;
  }

  function gini(cnt, total) {
    if (total <= 0) return 0;
    let sumSq = 0;
    const inv = 1 / total;
    for (let c = 0; c < numClasses; c++) {
      const p = cnt[c] * inv;
      sumSq += p * p;
    }
    return 1 - sumSq;
  }

  function build(indices, depth) {
    const pred = majority(indices);
    if (depth >= maxDepth || indices.length < minSamplesSplit) {
      return { leaf: true, pred };
    }
    const totalCnt = new Int32Array(numClasses);
    for (let i = 0; i < indices.length; i++) totalCnt[trainLabels[indices[i]]] += 1;
    const parentGini = gini(totalCnt, indices.length);
    if (parentGini <= 1e-12) return { leaf: true, pred };

    let bestGain = 0;
    let bestFeat = -1;
    let bestThr = 0;

    for (let f = 0; f < nFeat; f++) {
      let minVal = Infinity;
      let maxVal = -Infinity;
      for (let i = 0; i < indices.length; i++) {
        const v = trainHists[indices[i]][f];
        if (v < minVal) minVal = v;
        if (v > maxVal) maxVal = v;
      }
      if (minVal === maxVal) continue;

      const sorted = indices.slice().sort((a, b) => trainHists[a][f] - trainHists[b][f] || a - b);
      const leftCnt = new Int32Array(numClasses);
      const rightCnt = new Int32Array(totalCnt);
      for (let k = 0; k < sorted.length - 1; k++) {
        const idx = sorted[k];
        const cls = trainLabels[idx];
        leftCnt[cls] += 1;
        rightCnt[cls] -= 1;
        const v1 = trainHists[idx][f];
        const v2 = trainHists[sorted[k + 1]][f];
        if (v1 === v2) continue;
        const leftN = k + 1;
        const rightN = sorted.length - leftN;
        const weighted = (leftN * gini(leftCnt, leftN) + rightN * gini(rightCnt, rightN)) / sorted.length;
        const gain = parentGini - weighted;
        if (gain > bestGain + 1e-12) {
          bestGain = gain;
          bestFeat = f;
          bestThr = (v1 + v2) / 2;
        }
      }
    }

    if (bestFeat === -1) return { leaf: true, pred };
    const left = [];
    const right = [];
    for (let i = 0; i < indices.length; i++) {
      const idx = indices[i];
      if (trainHists[idx][bestFeat] <= bestThr) left.push(idx);
      else right.push(idx);
    }
    if (left.length === 0 || right.length === 0) return { leaf: true, pred };
    return {
      leaf: false,
      feat: bestFeat,
      thr: bestThr,
      left: build(left, depth + 1),
      right: build(right, depth + 1),
    };
  }

  const root = build(Array.from({ length: trainHists.length }, (_, i) => i), 0);
  const preds = new Array(queryHists.length);
  for (let i = 0; i < queryHists.length; i++) {
    const q = queryHists[i];
    let node = root;
    while (!node.leaf) {
      node = q[node.feat] <= node.thr ? node.left : node.right;
    }
    preds[i] = node.pred;
  }
  return Object.freeze({ predictions: Object.freeze(preds), neighbours: null });
}

function modelMetaFor(modelId) {
  if (modelId === "knn3") return { id: "knn3", label: "3-NN (majority vote)", shortLabel: "3-NN" };
  if (modelId === "knn7") return { id: "knn7", label: "7-NN (majority vote)", shortLabel: "7-NN" };
  const found = MODEL_SPECS.find((m) => m.id === modelId);
  if (!found) {
    throw new RangeError(`Unknown modelId: ${modelId}`);
  }
  return found;
}

/**
 * Predict labels with any supported deterministic model.
 * Strictly receives no test labels.
 */
export function predictWithModel(
  modelId,
  trainHists,
  trainLabels,
  queryHists,
  { numClasses = 2, k = null, seed = 1 } = {},
) {
  if (trainHists.length !== trainLabels.length) {
    throw new RangeError("trainHists and trainLabels must have the same length");
  }
  const meta = modelMetaFor(modelId);
  let out;
  if (modelId === "knn1") {
    const res = predictAll(trainHists, trainLabels, queryHists);
    out = {
      predictions: Object.freeze(res.map((r) => r.prediction)),
      neighbours: Object.freeze(res.map((r) => r.trainIndex)),
    };
  } else if (modelId === "knn3") {
    out = predictKnn(trainHists, trainLabels, queryHists, { k: k ?? 3, numClasses });
  } else if (modelId === "knn5") {
    out = predictKnn(trainHists, trainLabels, queryHists, { k: k ?? 5, numClasses });
  } else if (modelId === "knn7") {
    out = predictKnn(trainHists, trainLabels, queryHists, { k: k ?? 7, numClasses });
  } else if (modelId === "logreg") {
    out = predictSoftmax(trainHists, trainLabels, queryHists, { numClasses });
  } else if (modelId === "tree") {
    out = predictDecisionTree(trainHists, trainLabels, queryHists, { numClasses });
  } else if (modelId === "random") {
    const rng = randomStream((seed + 0x9e3779b9) >>> 0);
    const preds = new Array(queryHists.length);
    for (let i = 0; i < queryHists.length; i++) {
      preds[i] = Math.floor(rng() * numClasses);
    }
    out = { predictions: Object.freeze(preds), neighbours: null };
  }

  return Object.freeze({
    modelId: meta.id,
    label: meta.label,
    shortLabel: meta.shortLabel,
    numClasses,
    predictions: out.predictions,
    neighbours: out.neighbours,
    topKNeighbours: out.topKNeighbours ?? null,
  });
}

function scorePredictions(predictions, testEntries) {
  let correctCount = 0;
  for (let i = 0; i < predictions.length; i++) {
    if (predictions[i] === testEntries[i].label) correctCount += 1;
  }
  return correctCount;
}

/**
 * Evaluate the multi-model suite on one split result (and optionally compare
 * against an Unseen control split to compute leakage inflation).
 */
export function evaluateModelSuite(
  splitResult,
  {
    numClasses = 2,
    seed = 1,
    modelIds = SUPPORTED_MODEL_IDS,
    unseenResult = null,
  } = {},
) {
  const trainHists = splitResult.train.map((e) => histogram(e.pixels));
  const testHists = splitResult.test.map((e) => histogram(e.pixels));
  const trainLabels = splitResult.trainLabels ?? splitResult.train.map((e) => e.label);

  let unseenTrainHists = null;
  let unseenTestHists = null;
  let unseenTrainLabels = null;
  if (unseenResult) {
    unseenTrainHists = unseenResult.train.map((e) => histogram(e.pixels));
    unseenTestHists = unseenResult.test.map((e) => histogram(e.pixels));
    unseenTrainLabels = unseenResult.trainLabels ?? unseenResult.train.map((e) => e.label);
  }

  const total = splitResult.test.length;
  const models = modelIds.map((modelId) => {
    const pred = predictWithModel(modelId, trainHists, trainLabels, testHists, {
      numClasses,
      seed,
    });
    const correctCount = scorePredictions(pred.predictions, splitResult.test);
    const accuracyPct = roundPct(correctCount, total);
    let sameSourceCount = null;
    let sameSourceVoteSharePct = null;
    if (pred.neighbours) {
      let sc = 0;
      for (let i = 0; i < pred.neighbours.length; i++) {
        if (splitResult.train[pred.neighbours[i]].sourceId === splitResult.test[i].sourceId) sc += 1;
      }
      sameSourceCount = sc;
      sameSourceVoteSharePct = roundPct(sc, total);
    } else if (pred.topKNeighbours) {
      let sameVotes = 0;
      let totalVotes = 0;
      for (let i = 0; i < pred.topKNeighbours.length; i++) {
        const testSrc = splitResult.test[i].sourceId;
        const list = pred.topKNeighbours[i];
        for (let m = 0; m < list.length; m++) {
          totalVotes += 1;
          if (splitResult.train[list[m]].sourceId === testSrc) sameVotes += 1;
        }
      }
      sameSourceVoteSharePct = roundPct(sameVotes, totalVotes);
    }

    let unseenCorrectCount = null;
    let unseenAccuracyPct = null;
    let inflationPP = null;
    if (unseenResult) {
      const uPred = predictWithModel(modelId, unseenTrainHists, unseenTrainLabels, unseenTestHists, {
        numClasses,
        seed,
      });
      unseenCorrectCount = scorePredictions(uPred.predictions, unseenResult.test);
      unseenAccuracyPct = roundPct(unseenCorrectCount, unseenResult.test.length);
      inflationPP = Math.round((accuracyPct - unseenAccuracyPct) * 100) / 100;
    }

    return Object.freeze({
      modelId: pred.modelId,
      label: pred.label,
      shortLabel: pred.shortLabel,
      correctCount,
      total,
      accuracyPct,
      sameSourceCount,
      sameSourceVoteSharePct,
      unseenCorrectCount,
      unseenAccuracyPct,
      inflationPP,
      predictions: pred.predictions,
    });
  });

  return Object.freeze({
    conditionId: splitResult.conditionId ?? splitResult.condition.id,
    conditionLabel: splitResult.condition.label,
    total,
    numClasses,
    chancePct: roundPct(1, numClasses),
    models: Object.freeze(models),
  });
}

/**
 * Load the 192 bundled Copernicus Sentinel-2 patches with their authentic
 * 10-class EuroSAT land-cover labels (classId 0..9).
 */
export function loadRealLandCoverSources() {
  const raw = loadRealSatelliteSources();
  return Object.freeze(
    raw.map((src, i) =>
      Object.freeze({
        ...src,
        sourceId: i,
        label: REAL_SATELLITE_SOURCES_META[i].classId,
      }),
    ),
  );
}

/**
 * 3-fold source-rotated real EuroSAT 10-class classification experiment across
 * all 192 Sentinel-2 patches (each patch is evaluated once as test -> 192
 * locked test predictions per condition and model; random baseline = 10%).
 */
export function runRealLandCoverExperiment({
  conditions = CONDITIONS.map((c) => c.id),
  modelIds = SUPPORTED_MODEL_IDS,
  seed = 1,
} = {}) {
  const sources = loadRealLandCoverSources();
  const numClasses = 10;
  const totalPerCondition = 192;

  const uniqueConds = conditions.includes("unseen") ? conditions : [...conditions, "unseen"];
  const rawByCond = new Map();
  const perClassTotals = Array.from({ length: numClasses }, () => ({
    total: 0,
    knn1Overlap80: 0,
    knn1Unseen: 0,
    knn5Overlap80: 0,
    knn5Unseen: 0,
  }));
  // Each of the 192 patches serves as a test item exactly once across the 3 folds.
  for (let i = 0; i < sources.length; i++) {
    perClassTotals[sources[i].label].total += 1;
  }

  for (const condId of uniqueConds) {
    const cond = conditionById(condId);
    const hits = new Map(modelIds.map((id) => [id, 0]));
    let sameSourceKnn1 = 0;

    for (let fold = 0; fold < 3; fold++) {
      const rotated = [
        ...sources.slice(fold * 64, (fold + 1) * 64),
        ...sources.slice(((fold + 1) % 3) * 64, (((fold + 1) % 3) + 1) * 64),
        ...sources.slice(((fold + 2) % 3) * 64, (((fold + 2) % 3) + 1) * 64),
      ];
      const split = buildSplit(rotated, cond.id);
      const trainHists = split.train.map((e) => histogram(e.pixels));
      const testHists = split.test.map((e) => histogram(e.pixels));
      const trainLabels = split.train.map((e) => e.label);

      for (const modelId of modelIds) {
        const pred = predictWithModel(modelId, trainHists, trainLabels, testHists, {
          numClasses,
          seed: seed + fold * 101,
        });
        const c = scorePredictions(pred.predictions, split.test);
        hits.set(modelId, hits.get(modelId) + c);

        if (modelId === "knn1" && pred.neighbours) {
          for (let i = 0; i < pred.neighbours.length; i++) {
            if (split.train[pred.neighbours[i]].sourceId === split.test[i].sourceId) {
              sameSourceKnn1 += 1;
            }
          }
        }
        if (condId === "overlap80" || condId === "unseen") {
          for (let i = 0; i < split.test.length; i++) {
            const cls = split.test[i].label;
            if (pred.predictions[i] === cls) {
              if (modelId === "knn1" && condId === "overlap80") perClassTotals[cls].knn1Overlap80 += 1;
              if (modelId === "knn1" && condId === "unseen") perClassTotals[cls].knn1Unseen += 1;
              if (modelId === "knn5" && condId === "overlap80") perClassTotals[cls].knn5Overlap80 += 1;
              if (modelId === "knn5" && condId === "unseen") perClassTotals[cls].knn5Unseen += 1;
            }
          }
        }
      }
    }

    rawByCond.set(condId, { condition: cond, hits, sameSourceKnn1 });
  }

  const unseenHits = rawByCond.get("unseen").hits;
  const rows = conditions.map((condId) => {
    const entry = rawByCond.get(condId);
    const models = modelIds.map((modelId) => {
      const meta = modelMetaFor(modelId);
      const correctCount = entry.hits.get(modelId);
      const accuracyPct = roundPct(correctCount, totalPerCondition);
      const realLearningPct = roundPct(unseenHits.get(modelId), totalPerCondition);
      const leakageInflationPP = Math.round((accuracyPct - realLearningPct) * 100) / 100;
      return Object.freeze({
        modelId,
        label: meta.label,
        shortLabel: meta.shortLabel,
        correctCount,
        total: totalPerCondition,
        accuracyPct,
        realLearningPct,
        leakageInflationPP,
      });
    });
    return Object.freeze({
      conditionId: entry.condition.id,
      label: entry.condition.label,
      shortLabel: entry.condition.shortLabel,
      overlapPercent: entry.condition.overlapPercent,
      sameSourceKnn1: entry.sameSourceKnn1,
      total: totalPerCondition,
      models: Object.freeze(models),
    });
  });

  // Leaderboard reversal between overlap80 and unseen among learned models.
  const learnedIds = modelIds.filter((id) => id !== "random");
  const row80 = rows.find((r) => r.conditionId === "overlap80");
  const rowUnseen = rows.find((r) => r.conditionId === "unseen");
  let leaderboardReversal = null;
  if (row80 && rowUnseen && learnedIds.length >= 2) {
    const rank80 = row80.models
      .filter((m) => learnedIds.includes(m.modelId))
      .sort((a, b) => b.accuracyPct - a.accuracyPct);
    const rankUnseen = rowUnseen.models
      .filter((m) => learnedIds.includes(m.modelId))
      .sort((a, b) => b.accuracyPct - a.accuracyPct);
    const winner80 = rank80[0];
    const winnerUnseen = rankUnseen[0];
    const winner80OnUnseen = rankUnseen.find((m) => m.modelId === winner80.modelId);
    leaderboardReversal = Object.freeze({
      detected: winner80.modelId !== winnerUnseen.modelId,
      leakyWinner: winner80,
      unseenWinner: winnerUnseen,
      leakyWinnerOnUnseen: winner80OnUnseen,
      rank80: Object.freeze(rank80.map((m) => m.modelId)),
      rankUnseen: Object.freeze(rankUnseen.map((m) => m.modelId)),
    });
  }

  const perClass = EUROSAT_CLASS_NAMES.map((className, classId) => {
    const t = perClassTotals[classId];
    return Object.freeze({
      classId,
      className,
      total: t.total,
      knn1Overlap80Pct: roundPct(t.knn1Overlap80, t.total),
      knn1UnseenPct: roundPct(t.knn1Unseen, t.total),
      knn5Overlap80Pct: roundPct(t.knn5Overlap80, t.total),
      knn5UnseenPct: roundPct(t.knn5Unseen, t.total),
    });
  });

  return Object.freeze({
    dataset: "EuroSAT_RGB (Copernicus Sentinel-2, 10 real land-cover classes)",
    folds: 3,
    totalPerCondition,
    numClasses,
    chancePct: 10,
    modelIds: Object.freeze([...modelIds]),
    rows: Object.freeze(rows),
    perClass: Object.freeze(perClass),
    leaderboardReversal,
  });
}
