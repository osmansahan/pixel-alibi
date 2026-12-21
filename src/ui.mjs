// Pure view-model helpers for the interface: no DOM access here, so every
// rule the jury sees can be unit-tested in Node. src/app.mjs renders these.

import { intersectionPixels } from "./geometry.mjs";
import { MAX_SEED, MAX_LABEL_ROUND } from "./generate.mjs";
import { CONDITIONS, TEST_COUNT, TRAIN_COUNT } from "./split.mjs";
import { histogram, squaredDistance } from "./predict.mjs";
export { classifyAttribution, ATTRIBUTION_CLASSES } from "./audit.mjs";

export const GRID_VIEWS = Object.freeze(["accuracy", "attribution"]);
export const LAB_MODES = Object.freeze(["synthetic", "satellite", "custom"]);
export const WORKSPACE_STAGES = Object.freeze(["explore", "investigate", "repair", "all"]);
export const APP_STAGES = Object.freeze(["experiment", "evidence", "audit", "methodology", "investigate"]);
export const EVIDENCE_STUDIES = Object.freeze(["random-labels", "zero-overlap", "leaderboard", "sensitivity"]);

export function normalizeStage(stage) {
  if (stage === "explore" || stage === "all" || stage === "experiment") return "experiment";
  if (stage === "repair" || stage === "audit") return "audit";
  if (stage === "evidence") return "evidence";
  if (stage === "methodology") return "methodology";
  if (stage === "investigate") return "investigate";
  return "experiment";
}

function pluralCount(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function hasDisjointSources(baselineResult, audit) {
  if (Array.isArray(audit.rows) && audit.rows.length > 0) {
    if (audit.rows.every((row) => row.excludedIndex === null)) return true;
    if (audit.rows.some((row) => row.excludedIndex !== null && row.excludedIndex !== undefined)) {
      return false;
    }
  }
  if (baselineResult.conditionId === "unseen" || audit.conditionId === "unseen") {
    return true;
  }
  if (Array.isArray(baselineResult.train) && Array.isArray(baselineResult.test)) {
    const trainSources = new Set(baselineResult.train.map((row) => row.sourceId));
    return !baselineResult.test.some((row) => trainSources.has(row.sourceId));
  }
  return false;
}

function countNeighbourChanges(baselineResult, audit, predictionChangedCount) {
  if (Array.isArray(audit.rows)) {
    let count = 0;
    for (const row of audit.rows) {
      if (row.originalNeighbour !== row.excludedNeighbour) count += 1;
    }
    return count;
  }
  if (Number.isInteger(audit.neighbourChangedCount)) {
    return audit.neighbourChangedCount;
  }
  if (Number.isInteger(baselineResult.sameSourceCount)) {
    return Math.max(baselineResult.sameSourceCount, predictionChangedCount);
  }
  return predictionChangedCount;
}

export function describeExclusionOutcome(baselineResult, audit) {
  if (!baselineResult || !audit) return "";
  const total =
    Number.isInteger(audit.total) && audit.total > 0
      ? audit.total
      : Array.isArray(audit.rows) && audit.rows.length > 0
        ? audit.rows.length
        : 64;
  const predictionChangedCount = Number.isInteger(audit.changedCount) ? audit.changedCount : 0;
  const neighbourChangedCount = countNeighbourChanges(baselineResult, audit, predictionChangedCount);
  const sourcesDisjoint = hasDisjointSources(baselineResult, audit);
  const diffCorrect = audit.excludedCorrect - audit.baselineCorrect;
  const basePct = formatPercent(audit.baselineCorrect, total);
  const exclPct = formatPercent(audit.excludedCorrect, total);

  if (sourcesDisjoint && neighbourChangedCount === 0 && predictionChangedCount === 0 && diffCorrect === 0) {
    return `Training and test sources are disjoint — 0 nearest neighbours and 0 predictions changed. Accuracy stayed at ${basePct}.`;
  }

  if (neighbourChangedCount === 0 && predictionChangedCount === 0 && diffCorrect === 0) {
    return `No nearest neighbour changed after exclusion, so all predictions remained the same. Accuracy stayed at ${basePct}.`;
  }

  if (predictionChangedCount === 0 && diffCorrect === 0) {
    return `${pluralCount(neighbourChangedCount, "nearest neighbour")} changed, but all predicted labels remained the same. Accuracy stayed at ${basePct}.`;
  }

  const observation = `${pluralCount(neighbourChangedCount, "nearest neighbour")} changed, resulting in ${pluralCount(predictionChangedCount, "different prediction")}.`;

  if (diffCorrect === 0) {
    return `${observation} Accuracy stayed equal at ${basePct} (${audit.baselineCorrect} / ${total}).`;
  }

  const absPP = (Math.round((Math.abs(diffCorrect) / total) * 10000) / 100).toFixed(2);
  const direction = diffCorrect < 0 ? "dropped" : "rose";
  const signedPP = diffCorrect < 0 ? `−${absPP}` : `+${absPP}`;
  const baselineDistance = Math.abs(2 * audit.baselineCorrect - total);
  const excludedDistance = Math.abs(2 * audit.excludedCorrect - total);

  let chanceClause;
  if (excludedDistance === 0) {
    chanceClause = "reaching the 50% chance level";
  } else if (excludedDistance < baselineDistance) {
    chanceClause = "moving closer to the 50% chance level";
  } else if (excludedDistance > baselineDistance) {
    chanceClause = "moving further from the 50% chance level in this round";
  } else {
    chanceClause = "remaining equally distant from the 50% chance level";
  }

  return `${observation} Accuracy ${direction} from ${basePct} to ${exclPct} (${signedPP} pp), ${chanceClause}.`;
}

export const GUIDED_TOUR_STEPS = Object.freeze([
  Object.freeze({
    id: "flow",
    title: "1/4 · Watch the leak happen",
    stage: "explore",
    mode: "synthetic",
    conditionId: "overlap80",
    view: "attribution",
    summary: "At 80% overlap, coin-flip labels hit 100%. Click 'Remove Leakage' in the flow diagram to watch all 64 connections reroute and accuracy collapse.",
    shortSummary: "Click 'Remove Leakage' to watch 64 links reroute and accuracy collapse.",
  }),
  Object.freeze({
    id: "satellite0",
    title: "2/4 · Zero pixel overlap still leaks on real imagery",
    stage: "explore",
    mode: "satellite",
    conditionId: "overlap0",
    view: "attribution",
    summary: "On 192 real Sentinel-2 patches at 0% overlap, theory predicts 60.94% and 1,000 rounds measure 60.95% — collapsing to ~50% only after same-source exclusion.",
    shortSummary: "At 0% overlap on Sentinel-2, theory (60.94%) matches 1,000 rounds (60.95%).",
  }),
  Object.freeze({
    id: "real-class",
    title: "3/4 · Real 10-class leaderboard reversal",
    stage: "explore",
    mode: "satellite",
    conditionId: "overlap80",
    view: "attribution",
    summary: "Scroll to Multi-Model & EuroSAT 10-Class and run the 3-fold test: 1-NN wins at 80% overlap (86.46%) yet drops to last among the four learned classifiers on Unseen source images (32.81%, above only the 9.38% random-guess floor).",
    shortSummary: "1-NN leads at 80% overlap (86.46%), but 5-NN leads on Unseen images (38.54%).",
  }),
  Object.freeze({
    id: "repair",
    title: "4/4 · Repair the split & verify Evidence V3",
    stage: "repair",
    mode: "satellite",
    conditionId: "overlap0",
    view: "attribution",
    summary: "Use exact minimal-movement Leakage Repair (up to 2,000 rows), check source-level bootstrap 95% CIs, and export offline-replayable V3 evidence.",
    shortSummary: "Repair leaking splits and verify offline V3 evidence.",
  }),
]);

export const DETECTIVE_STEPS = Object.freeze([
  Object.freeze({ id: "inspect", label: "Inspect train & test crops" }),
  Object.freeze({ id: "sources", label: "Check shared source IDs" }),
  Object.freeze({ id: "flip", label: "Flip a training label" }),
  Object.freeze({ id: "exclude", label: "Run same-source exclusion" }),
  Object.freeze({ id: "repair", label: "Repair a leaky split" }),
  Object.freeze({ id: "reevaluate", label: "Re-evaluate your trust decision" }),
]);

export const ATTRIBUTION_META = Object.freeze({
  dependent: Object.freeze({
    id: "dependent",
    label: "Dependent on same source",
    shortLabel: "Dependent",
    badge: "Δ",
    color: "#7c3aed",
    description: "Chose a crop from the test tile's own source, and the prediction changed when that source was excluded.",
  }),
  retained: Object.freeze({
    id: "retained",
    label: "Same-source, retained by chance",
    shortLabel: "Retained",
    badge: "=",
    color: "#1d4ed8",
    description: "Chose a crop from the test tile's own source, and the replacement neighbour happened to carry the same label.",
  }),
  "other-correct": Object.freeze({
    id: "other-correct",
    label: "Different-source, correct",
    shortLabel: "Other correct",
    badge: "✓",
    color: "#047857",
    description: "Chose a crop from a different source and guessed the coin-flip label correctly.",
  }),
  incorrect: Object.freeze({
    id: "incorrect",
    label: "Wrong prediction",
    shortLabel: "Incorrect",
    badge: "✗",
    color: "#b91c1c",
    description: "Chose a crop from a different source and guessed the coin-flip label incorrectly.",
  }),
});

export const GUIDED_PRESETS = Object.freeze([
  Object.freeze({
    id: "leak80",
    label: "1. 100% leak (80%)",
    pixelSeed: 1,
    labelRound: 0,
    conditionId: "overlap80",
    selectedTest: 0,
    flipTrainIndex: null,
    view: "attribution",
  }),
  Object.freeze({
    id: "ripple40",
    label: "2. 3-tile ripple (40%, flip #1)",
    pixelSeed: 1,
    labelRound: 0,
    conditionId: "overlap40",
    selectedTest: 0,
    flipTrainIndex: 0,
    view: "accuracy",
  }),
  Object.freeze({
    id: "unused",
    label: "3. Zero-effect unused row",
    pixelSeed: 1,
    labelRound: 0,
    conditionId: "overlap40",
    selectedTest: 0,
    flipUnused: true,
    view: "accuracy",
  }),
  Object.freeze({
    id: "collapse",
    label: "4. Full collapse (Unseen)",
    pixelSeed: 1,
    labelRound: 0,
    conditionId: "unseen",
    selectedTest: 0,
    flipTrainIndex: null,
    view: "accuracy",
  }),
]);

export const SOURCE_CANVAS_WIDTH = 400;
export const SOURCE_CANVAS_HEIGHT = 248;

const SAME_SOURCE_LAYOUT = Object.freeze({
  mode: "same",
  scale: 18,
  stripX: 20,
  stripY: 34,
  stripWidth: 360,
  stripHeight: 180,
  labelX: 20,
  labelY: 24,
});

const DIFFERENT_SOURCE_LAYOUT = Object.freeze({
  mode: "different",
  scale: 10,
  testLabelX: 100,
  testLabelY: 16,
  testStripX: 100,
  testStripY: 22,
  trainLabelX: 100,
  trainLabelY: 139,
  trainStripX: 100,
  trainStripY: 145,
  stripWidth: 200,
  stripHeight: 100,
});

export function sourceStripLayout(sameSourceChosen) {
  return sameSourceChosen ? SAME_SOURCE_LAYOUT : DIFFERENT_SOURCE_LAYOUT;
}

export function formatClearedFlipNotice(trainIndex, reason) {
  if (!Number.isInteger(trainIndex) || trainIndex < 0 || trainIndex >= TRAIN_COUNT || !reason) {
    return null;
  }
  return `Previous flip on train #${trainIndex + 1} was cleared after ${reason}.`;
}

export function validateSeedInput(text) {
  const trimmed = String(text ?? "").trim();
  if (trimmed === "") return { ok: false, field: "seed", message: "Seed is empty. Enter a whole number from 0 to 4,294,967,295." };
  if (!/^-?\d+$/.test(trimmed)) {
    return { ok: false, field: "seed", message: "Seed must be a whole number (no decimals, commas or letters)." };
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_SEED) {
    return { ok: false, field: "seed", message: `Seed is out of range. Use a whole number from 0 to ${MAX_SEED.toLocaleString("en-US")}.` };
  }
  return { ok: true, value };
}

export function formatCount(n, d) {
  return `${n} / ${d}`;
}

export function formatPercent(n, d) {
  if (d === 0) return "—";
  const pct = Math.round(((n / d) * 100) * 100) / 100;
  return `${pct}%`;
}

/**
 * Expected accuracy when neighbour choice is label-independent and labels
 * are fair coin flips: 0.5 + 0.5*q, where q is the same-source rate.
 */
export function expectedAccuracy(sameSourceCount, total = 64) {
  const q = sameSourceCount / total;
  return 0.5 + 0.5 * q;
}

/**
 * View model for one selected test prediction, separating three things
 * that are easy to confuse:
 *  - the train row the experiment *designed* for this test row (64 + testIndex),
 *  - the train row the model *actually chose* (nearest neighbour),
 *  - the pixels they share (0 when the chosen row came from another source).
 */
export function buildInspectorModel(result, testIndex) {
  if (!Number.isInteger(testIndex) || testIndex < 0 || testIndex >= result.test.length) {
    throw new RangeError(`testIndex must be a whole number in 0..${result.test.length - 1}`);
  }
  const testEntry = result.test[testIndex];
  const chosenIndex = result.neighbours[testIndex];
  const chosenEntry = result.train[chosenIndex];
  const designedIndex = result.conditionId === "unseen" ? null : 64 + testIndex;
  const designedEntry = designedIndex === null ? null : result.train[designedIndex];

  const sharedWithChosen =
    chosenEntry.sourceId === testEntry.sourceId
      ? intersectionPixels(testEntry.rect, chosenEntry.rect)
      : 0;
  const sharedWithDesigned =
    designedEntry && designedEntry.sourceId === testEntry.sourceId
      ? intersectionPixels(testEntry.rect, designedEntry.rect)
      : 0;

  return Object.freeze({
    testIndex,
    testEntry,
    testLabel: testEntry.label,
    chosenIndex,
    chosenEntry,
    chosenLabel: result.trainLabels[chosenIndex],
    chosenLabelFlipped: result.flipTrainIndex === chosenIndex,
    prediction: result.predictions[testIndex],
    correct: result.correct[testIndex],
    distance: result.distances[testIndex],
    sameSourceChosen: chosenEntry.sourceId === testEntry.sourceId,
    sharedPixelsWithChosen: sharedWithChosen,
    designedIndex,
    designedEntry,
    designedIsChosen: designedIndex === chosenIndex,
    sharedPixelsWithDesigned: designedEntry ? sharedWithDesigned : null,
  });
}

/**
 * View model for one selected test prediction after counterfactual
 * same-source exclusion on the clean baseline.
 */
export function buildExcludedInspectorView(baselineResult, auditRow, testIndex) {
  if (!Number.isInteger(testIndex) || testIndex < 0 || testIndex >= baselineResult.test.length) {
    throw new RangeError(`testIndex must be a whole number in 0..${baselineResult.test.length - 1}`);
  }
  const testEntry = baselineResult.test[testIndex];
  const chosenIndex = auditRow.excludedNeighbour;
  const chosenEntry = baselineResult.train[chosenIndex];
  const removedIndex = auditRow.excludedIndex;
  const removedEntry = removedIndex === null ? null : baselineResult.train[removedIndex];
  const sameSourceChosen = chosenEntry.sourceId === testEntry.sourceId;
  const sharedPixelsWithChosen = sameSourceChosen
    ? intersectionPixels(testEntry.rect, chosenEntry.rect)
    : 0;

  return Object.freeze({
    testIndex,
    testEntry,
    testLabel: testEntry.label,
    chosenIndex,
    chosenEntry,
    chosenLabel: baselineResult.trainLabels[chosenIndex],
    chosenLabelFlipped: false,
    prediction: auditRow.excludedPrediction,
    correct: auditRow.excludedCorrect,
    distance: auditRow.excludedDistance,
    sameSourceChosen,
    sharedPixelsWithChosen,
    removedIndex,
    removedEntry,
    originalNeighbour: auditRow.originalNeighbour,
    originalPrediction: auditRow.originalPrediction,
    changed: auditRow.changed,
    unchangedNeighbour: chosenIndex === auditRow.originalNeighbour,
  });
}

export function affectedDisplay(zeroBasedIndices) {
  return Object.freeze({
    zeroBased: Object.freeze([...zeroBasedIndices]),
    oneBased: Object.freeze(zeroBasedIndices.map((i) => i + 1)),
    count: zeroBasedIndices.length,
  });
}

export function validateTrainRowInput(text) {
  const trimmed = String(text ?? "").trim();
  if (trimmed === "") {
    return { ok: false, field: "trainRow", message: "Training row is empty. Enter a whole number from 1 to 128." };
  }
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, field: "trainRow", message: "Training row must be a whole number from 1 to 128." };
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < 1 || value > TRAIN_COUNT) {
    return { ok: false, field: "trainRow", message: `Training row is out of range. Enter a whole number from 1 to ${TRAIN_COUNT}.` };
  }
  return { ok: true, value, index: value - 1 };
}

export function pickUnusedTrainRow(result) {
  const used = new Set(result.neighbours);
  for (let i = 0; i < result.train.length; i++) {
    if (!used.has(i)) return i;
  }
  return null;
}

export function getActiveIntervention({ flowExcluded = false, flipTrainIndex = null } = {}) {
  if (flowExcluded) return "excluded";
  if (flipTrainIndex !== null && flipTrainIndex !== undefined) return "flipped";
  return "baseline";
}

export function evidenceFilename({
  datasetMode = "synthetic",
  pixelSeed = 1,
  labelRound = 0,
  conditionId = "overlap80",
  intervention = "baseline",
  flippedTrainIndex = null,
} = {}) {
  const base = `pixel-alibi-v3-${datasetMode}-seed${pixelSeed}-round${labelRound + 1}-${conditionId}`;
  if (intervention === "excluded") return `${base}-excluded.json`;
  if (intervention === "flipped" && flippedTrainIndex !== null && flippedTrainIndex !== undefined) {
    return `${base}-flip${flippedTrainIndex + 1}.json`;
  }
  return `${base}.json`;
}

/** Parse query params safely (invalid values ignored; URL `round` is 1-based, returned `labelRound` is 0-based). */
export function parseQuery(search) {
  const params = new URLSearchParams(String(search ?? ""));
  const out = {};

  const seedText = params.get("seed");
  if (seedText !== null) {
    const checked = validateSeedInput(seedText);
    if (checked.ok) out.seed = checked.value;
  }

  const roundText = params.get("round");
  if (roundText !== null && /^\d+$/.test(roundText.trim())) {
    const round = Number(roundText.trim());
    if (Number.isSafeInteger(round) && round >= 1 && round <= MAX_LABEL_ROUND + 1) {
      out.labelRound = round - 1;
    }
  }

  const condition = params.get("condition");
  if (condition !== null && CONDITIONS.some((c) => c.id === condition)) {
    out.conditionId = condition;
  }

  const testText = params.get("test");
  if (testText !== null && /^\d+$/.test(testText.trim())) {
    const test = Number(testText.trim());
    if (test >= 1 && test <= TEST_COUNT) out.test = test - 1;
  }

  const flipText = params.get("flip");
  if (flipText !== null && /^\d+$/.test(flipText.trim())) {
    const flip = Number(flipText.trim());
    if (flip >= 1 && flip <= TRAIN_COUNT) out.flipTrainIndex = flip - 1;
  }

  const viewText = params.get("view");
  if (viewText === "attribution") {
    out.view = "attribution";
  }

  const modeText = params.get("mode");
  if (modeText === "satellite") {
    out.mode = "satellite";
  }

  const stageText = params.get("stage");
  if (stageText !== null && (WORKSPACE_STAGES.includes(stageText) || APP_STAGES.includes(stageText))) {
    out.stage = stageText;
  }

  const studyText = params.get("study");
  if (studyText !== null && (studyText === "none" || EVIDENCE_STUDIES.includes(studyText))) {
    out.study = studyText;
  }

  const excludeText = params.get("exclude");
  if (excludeText === "1") {
    out.flowExcluded = true;
  }

  const flowText = params.get("flow");
  if (flowText === "focus" || flowText === "overview") {
    out.flowViewMode = flowText;
  }

  return Object.freeze(out);
}

export function buildQuery({
  mode = "synthetic",
  pixelSeed = 1,
  labelRound = 0,
  conditionId = "overlap80",
  selectedTest = 0,
  flipTrainIndex = null,
  view = "accuracy",
  stage = "explore",
  study = null,
  flowExcluded = false,
  flowViewMode = null,
} = {}) {
  const params = new URLSearchParams();
  if (mode === "satellite") params.set("mode", "satellite");
  if (pixelSeed !== 1) params.set("seed", String(pixelSeed));
  if (labelRound !== 0) params.set("round", String(labelRound + 1));
  if (conditionId !== "overlap80") params.set("condition", conditionId);
  if (selectedTest !== 0) params.set("test", String(selectedTest + 1));
  if (flipTrainIndex !== null && flipTrainIndex !== undefined) {
    params.set("flip", String(flipTrainIndex + 1));
  }
  if (view === "attribution") params.set("view", "attribution");
  const isKnownStage = stage && (WORKSPACE_STAGES.includes(stage) || APP_STAGES.includes(stage));
  const hasExplicitFlow = flowViewMode === "focus" || flowViewMode === "overview";
  if (isKnownStage && stage !== "explore") {
    const keepExplicitExperiment =
      stage === "experiment" &&
      (view === "attribution" ||
        selectedTest !== 0 ||
        flipTrainIndex !== null ||
        flowExcluded ||
        hasExplicitFlow);
    if (stage !== "experiment" || keepExplicitExperiment) {
      params.set("stage", stage);
    }
  }
  if (stage === "evidence" && study && (study === "none" || EVIDENCE_STUDIES.includes(study))) {
    params.set("study", study);
  }
  if (flowExcluded) {
    params.set("exclude", "1");
  }
  if (hasExplicitFlow) {
    params.set("flow", flowViewMode);
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

export function heroCopyForRun(result, audit = null, { mode = "synthetic" } = {}) {
  const pct = formatPercent(result.correctCount, result.test.length);
  if (result.flipTrainIndex !== null) {
    return Object.freeze({
      scoreLine: `${pct} accuracy (1 flip applied).`,
      questionLine: `Only predictions copying train #${result.flipTrainIndex + 1} moved.`,
    });
  }
  const sourceNoun =
    mode === "satellite"
      ? "Real Sentinel-2 imagery"
      : mode === "custom"
        ? "Your uploaded image"
        : "Completely random labels";
  let questionLine;
  if (result.conditionId === "unseen") {
    questionLine = "No shared sources — back to chance.";
  } else if (result.conditionId === "overlap0" && mode !== "synthetic" && result.sameSourceCount >= 8) {
    questionLine = "Zero pixel overlap — yet real landscapes still leak.";
  } else if (result.sameSourceCount >= 50) {
    questionLine = "Can you find the leak?";
  } else if (result.sameSourceCount > 0) {
    questionLine =
      mode === "satellite"
        ? `${sourceNoun}, coin-flip labels. Can you find the leak?`
        : "Partial overlap still leaks — see how much.";
  } else {
    questionLine = "No overlapping pixels — accuracy collapses to chance.";
  }
  return Object.freeze({
    scoreLine: `${pct} accuracy.`,
    questionLine,
    excludedNote: audit
      ? `${formatPercent(audit.excludedCorrect, audit.total)} after same-source exclusion`
      : null,
  });
}

export function histogramChartModel(testPixels, trainPixels) {
  const testHist = histogram(testPixels);
  const trainHist = histogram(trainPixels);
  let maxBin = 1;
  for (let i = 0; i < testHist.length; i++) {
    if (testHist[i] > maxBin) maxBin = testHist[i];
    if (trainHist[i] > maxBin) maxBin = trainHist[i];
  }
  return Object.freeze({
    bins: testHist.length,
    testHist,
    trainHist,
    maxBin,
    distance: squaredDistance(testHist, trainHist),
  });
}

export function auditChartLayout(width = 720, height = 300) {
  const compact = width < 520;
  const pad = Object.freeze({ left: 50, right: 20, top: compact ? 52 : 32, bottom: 56 });
  const plotLeft = pad.left;
  const plotRight = width - pad.right;
  const plotTop = pad.top;
  const plotBottom = height - pad.bottom;
  const plotWidth = plotRight - plotLeft;
  const plotHeight = plotBottom - plotTop;

  const overlapConditionIds = Object.freeze([
    "overlap80",
    "overlap60",
    "overlap40",
    "overlap20",
    "overlap0",
  ]);
  const overlapStart = plotLeft + plotWidth * 0.05;
  const overlapEnd = plotLeft + plotWidth * 0.74;
  const dividerX = plotLeft + plotWidth * 0.81;
  const unseenX = plotLeft + plotWidth * 0.91;

  function xForCondition(conditionId) {
    if (conditionId === "unseen") return unseenX;
    const idx = overlapConditionIds.indexOf(conditionId);
    if (idx === -1) throw new RangeError(`Unknown conditionId for chart: ${conditionId}`);
    if (overlapConditionIds.length === 1) return overlapStart;
    return overlapStart + (idx / (overlapConditionIds.length - 1)) * (overlapEnd - overlapStart);
  }

  function yForPct(pct) {
    const clamped = Math.max(0, Math.min(100, pct));
    const minY = 30;
    const maxY = 100;
    const norm = Math.max(0, Math.min(1, (clamped - minY) / (maxY - minY)));
    return plotBottom - norm * plotHeight;
  }

  return Object.freeze({
    width,
    height,
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
    plotWidth,
    plotHeight,
    dividerX,
    unseenX,
    overlapConditionIds,
    unseenConditionId: "unseen",
    xForCondition,
    yForPct,
  });
}

export function randomizationChartLayout(width = 720, height = 220, total = 64) {
  const compact = width < 520;
  const pad = Object.freeze({ left: 48, right: 20, top: compact ? 52 : 32, bottom: 48 });
  const plotLeft = pad.left;
  const plotRight = width - pad.right;
  const plotTop = pad.top;
  const plotBottom = height - pad.bottom;
  const plotWidth = plotRight - plotLeft;
  const plotHeight = plotBottom - plotTop;
  const slotWidth = plotWidth / (total + 1);

  return Object.freeze({
    width,
    height,
    total,
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
    plotWidth,
    plotHeight,
    slotWidth,
    xForCount(count) {
      const clamped = Math.max(0, Math.min(total, count));
      return plotLeft + clamped * slotWidth + slotWidth / 2;
    },
    yForFreq(freq, maxFreq) {
      const denom = Math.max(1, maxFreq);
      const clamped = Math.max(0, Math.min(denom, freq));
      return plotBottom - (clamped / denom) * plotHeight;
    },
  });
}

export function buildBlindChallengeModel(overlap80Result, unseenResult) {
  const aPct = formatPercent(overlap80Result.correctCount, overlap80Result.test.length);
  const bPct = formatPercent(unseenResult.correctCount, unseenResult.test.length);
  const aSame = overlap80Result.sameSourceCount;
  const bSame = unseenResult.sameSourceCount;
  const total = overlap80Result.test.length;

  return Object.freeze({
    modelA: Object.freeze({
      accuracy: aPct,
      correctCount: overlap80Result.correctCount,
      sameSourceCount: aSame,
      total,
      trainCount: overlap80Result.train.length,
    }),
    modelB: Object.freeze({
      accuracy: bPct,
      correctCount: unseenResult.correctCount,
      sameSourceCount: bSame,
      total,
      trainCount: unseenResult.train.length,
    }),
    revealForChoice(choice) {
      const summary =
        `Model A trained on crops sharing 80% of each test image (${aSame}/${total} same-source neighbours), so it scored ${aPct} on coin-flip labels. ` +
        `Model B was evaluated on completely unseen sources (${bSame}/${total} same-source neighbours), exposing random-label chance at ${bPct}.`;
      if (choice === "A") {
        return `Trap! High accuracy fooled you — ${summary}`;
      }
      if (choice === "B") {
        return `Good instinct — lower accuracy is more honest here. ${summary}`;
      }
      return `Best scientific instinct: neither score proves real skill until you inspect the split. ${summary}`;
    },
  });
}

export function nextChangedTestIndex(audit, currentIndex = -1) {
  if (!audit || !Array.isArray(audit.rows) || audit.changedCount === 0) return null;
  const total = audit.rows.length;
  for (let step = 1; step <= total; step++) {
    const idx = (Math.max(-1, currentIndex) + step) % total;
    if (audit.rows[idx].changed) return idx;
  }
  return null;
}

export function firstLeakingTestIndex(result, audit = null) {
  if (!result || !Array.isArray(result.test)) return 0;
  if (audit && Array.isArray(audit.rows)) {
    for (let i = 0; i < result.test.length; i++) {
      const chosen = result.train[result.neighbours[i]];
      if (chosen && chosen.sourceId === result.test[i].sourceId && audit.rows[i] && audit.rows[i].changed) {
        return i;
      }
    }
  }
  for (let i = 0; i < result.test.length; i++) {
    const chosen = result.train[result.neighbours[i]];
    if (chosen && chosen.sourceId === result.test[i].sourceId) {
      return i;
    }
  }
  return 0;
}

export function buildDetectiveChallengeModel({
  highResult,
  subtleResult,
  cleanResult,
  mode = "synthetic",
} = {}) {
  const total = highResult.test.length;
  const pack = (tag, res) =>
    Object.freeze({
      tag,
      conditionId: res.conditionId,
      conditionLabel: res.condition.label,
      accuracy: formatPercent(res.correctCount, total),
      correctCount: res.correctCount,
      sameSourceCount: res.sameSourceCount,
      total,
    });
  const modelA = pack("A", highResult);
  const modelB = pack("B", subtleResult);
  const modelC = pack("C", cleanResult);
  const subtleHint =
    mode === "satellite"
      ? `same-source crops at 0% pixel overlap (${modelB.sameSourceCount}/${total} same-source neighbours)`
      : `partial 40% crop overlap (${modelB.sameSourceCount}/${total} same-source neighbours)`;

  const revealBase =
    `Model A trained on 80% overlapping crops (${modelA.sameSourceCount}/${total} same-source neighbours) → ${modelA.accuracy}. ` +
    `Model B hid a subtler leak via ${subtleHint} → ${modelB.accuracy}. ` +
    `Model C used completely unseen sources (${modelC.sameSourceCount}/${total} same-source neighbours) → ${modelC.accuracy}.`;

  return Object.freeze({
    modelA,
    modelB,
    modelC,
    steps: DETECTIVE_STEPS,
    initialFeedback(choice) {
      if (choice === "A") return `Trap! Highest score (${modelA.accuracy}) came from heavy overlap. Follow the checklist below to expose it. ${revealBase}`;
      if (choice === "B") return `Subtle trap! Even Model B (${modelB.accuracy}) leaked source information. Use the checklist below to trace why. ${revealBase}`;
      if (choice === "C") return `Strong instinct — Model C (${modelC.accuracy}) is the only honest split. Verify it with the checklist below. ${revealBase}`;
      return `Best scientific instinct: never trust a headline score before auditing the split. ${revealBase}`;
    },
    verdictForFinalChoice(finalChoice, completedSteps = []) {
      const done = Array.isArray(completedSteps) ? completedSteps.length : 0;
      const evidenceNote = ` (${done}/${DETECTIVE_STEPS.length} investigative checks completed).`;
      if (finalChoice === "C") {
        return `Verified verdict: Model C is the only model evaluated on disjoint sources (${modelC.accuracy}, 0/${total} same-source leaks)${evidenceNote}`;
      }
      if (finalChoice === "neither") {
        return `Sound verdict: with coin-flip labels none of these models prove predictive skill, and only Model C's evaluation is leak-free (${modelC.accuracy})${evidenceNote}`;
      }
      return `Warning: Model ${finalChoice} still contains source-reuse leakage (${finalChoice === "A" ? modelA.sameSourceCount : modelB.sameSourceCount}/${total} same-source neighbours). Choose Model C or 'Neither' for a valid evaluation${evidenceNote}`;
    },
  });
}

export function flowNodeLayout(width = 720, height = 360) {
  const compact = width < 520;
  const trainX = compact ? 92 : 146;
  const testX = compact ? width - 78 : width - 118;
  const topY = compact ? 44 : 38;
  const bottomY = height - 30;
  const gap = 16;
  const span = bottomY - topY - gap;
  const halfSpan = span / 2;

  const trainNodes = new Array(TRAIN_COUNT);
  for (let k = 0; k < 64; k++) {
    trainNodes[k] = Object.freeze({
      index: k,
      x: trainX,
      y: topY + (k / 63) * halfSpan,
      group: "base",
    });
  }
  for (let k = 0; k < 64; k++) {
    trainNodes[64 + k] = Object.freeze({
      index: 64 + k,
      x: trainX,
      y: topY + halfSpan + gap + (k / 63) * halfSpan,
      group: "paired",
    });
  }

  const testNodes = new Array(TEST_COUNT);
  for (let i = 0; i < TEST_COUNT; i++) {
    testNodes[i] = Object.freeze({
      index: i,
      x: testX,
      y: topY + (i / 63) * (bottomY - topY),
    });
  }

  return Object.freeze({
    width,
    height,
    trainX,
    testX,
    topY,
    bottomY,
    splitY: topY + halfSpan + gap / 2,
    trainNodes: Object.freeze(trainNodes),
    testNodes: Object.freeze(testNodes),
  });
}

export function flowHitTestTestTile(x, y, width = 720, height = 360) {
  const layout = flowNodeLayout(width, height);
  const gap = layout.testX - layout.trainX;
  const minX = Math.max(layout.trainX + gap * 0.65, layout.testX - (width < 520 ? 28 : 48));
  if (x < minX || x > layout.width) return -1;
  let bestIdx = -1;
  let bestDist = 14;
  for (let i = 0; i < layout.testNodes.length; i++) {
    const d = Math.abs(y - layout.testNodes[i].y);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}
