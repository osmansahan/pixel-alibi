// Pure view-model helpers for the interface: no DOM access here, so every
// rule the jury sees can be unit-tested in Node. src/app.mjs renders these.

import { intersectionPixels } from "./geometry.mjs";
import { MAX_SEED, MAX_LABEL_ROUND } from "./generate.mjs";
import { CONDITIONS, TEST_COUNT, TRAIN_COUNT } from "./split.mjs";
import { histogram, squaredDistance } from "./predict.mjs";
export { classifyAttribution, ATTRIBUTION_CLASSES } from "./audit.mjs";

export const GRID_VIEWS = Object.freeze(["accuracy", "attribution"]);
export const LAB_MODES = Object.freeze(["synthetic", "satellite", "custom"]);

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

/** Canvas layout coordinates for the source-image diagram (400 x 248 px). */
export function sourceStripLayout(sameSourceChosen) {
  return sameSourceChosen ? SAME_SOURCE_LAYOUT : DIFFERENT_SOURCE_LAYOUT;
}

/** Human-readable notice when an active flip is cleared by another action. */
export function formatClearedFlipNotice(trainIndex, reason) {
  if (!Number.isInteger(trainIndex) || trainIndex < 0 || trainIndex >= TRAIN_COUNT || !reason) {
    return null;
  }
  return `Previous flip on train #${trainIndex + 1} was cleared after ${reason}.`;
}

/**
 * Validate a seed typed by the user.
 * @returns {ok:true, value} or {ok:false, field:'seed', message}
 */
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

/** "64 / 64" style counter text, numerator and denominator always shown. */
export function formatCount(n, d) {
  return `${n} / ${d}`;
}

/** Percentage text with at most two decimals, e.g. "80.88%". */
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

/** Affected predictions shown to the user, in 1-based tile numbers as well as 0-based ids. */
export function affectedDisplay(zeroBasedIndices) {
  return Object.freeze({
    zeroBased: Object.freeze([...zeroBasedIndices]),
    oneBased: Object.freeze(zeroBasedIndices.map((i) => i + 1)),
    count: zeroBasedIndices.length,
  });
}

/**
 * Validate a training row typed by the user. The interface shows rows as
 * 1..128; `index` is the 0-based training order used by the experiment.
 * @returns {ok:true, value, index} or {ok:false, field:'trainRow', message}
 */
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

/**
 * First training row (0-based) that no test prediction chose as its nearest
 * neighbour, or null if every row is chosen at least once. With 64 tests and
 * 128 training rows at least 64 rows are always unused.
 */
export function pickUnusedTrainRow(result) {
  const used = new Set(result.neighbours);
  for (let i = 0; i < result.train.length; i++) {
    if (!used.has(i)) return i;
  }
  return null;
}

/**
 * Parse a location.search string into a validated partial experiment state.
 * Unknown or invalid parameters are ignored (never thrown), so a hand-edited
 * or truncated link still opens a working experiment.
 * `round` is 1-based like the on-screen label; `labelRound` returned is 0-based.
 * @returns frozen object with any of: seed, labelRound, conditionId, test, flipTrainIndex
 */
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

  return Object.freeze(out);
}

/**
 * Canonical query string for an experiment state. Defaults (synthetic mode,
 * seed 1, round 1, overlap80, tile 1, no flip, accuracy view) are omitted so
 * the bare URL stays clean.
 */
export function buildQuery({
  mode = "synthetic",
  pixelSeed = 1,
  labelRound = 0,
  conditionId = "overlap80",
  selectedTest = 0,
  flipTrainIndex = null,
  view = "accuracy",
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
  const query = params.toString();
  return query ? `?${query}` : "";
}

/**
 * Dynamic, scientifically accurate hero headline derived strictly from the
 * running experiment result (never hardcoded).
 */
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

/** 64-bin colour histogram comparison model for the inspector chart. */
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

/**
 * Pure geometry for the 100-seed counterfactual audit chart.
 * Plots overlap80..overlap0 left-to-right across the main band and separates
 * `unseen` to the right of a vertical divider line.
 */
export function auditChartLayout(width = 720, height = 300) {
  const pad = Object.freeze({ left: 54, right: 24, top: 28, bottom: 52 });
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

/**
 * Pure geometry for the 1,000-round label randomization distribution chart.
 * Maps discrete correct counts 0..total across the horizontal axis.
 */
export function randomizationChartLayout(width = 720, height = 220, total = 64) {
  const pad = Object.freeze({ left: 48, right: 24, top: 30, bottom: 42 });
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

/**
 * View model for the anonymous Model A (80% overlap) vs Model B (Unseen)
 * blind challenge — strictly derived from live baseline runs.
 */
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

/**
 * Return the next test index whose prediction changed under same-source
 * exclusion (wrapping around), or null if no predictions changed.
 */
export function nextChangedTestIndex(audit, currentIndex = -1) {
  if (!audit || !Array.isArray(audit.rows) || audit.changedCount === 0) return null;
  const total = audit.rows.length;
  for (let step = 1; step <= total; step++) {
    const idx = (Math.max(-1, currentIndex) + step) % total;
    if (audit.rows[idx].changed) return idx;
  }
  return null;
}

/**
 * Return the first test index whose chosen neighbour comes from the same
 * source and (when audit is provided) changed prediction under same-source
 * exclusion. Falls back to the first same-source neighbour, then 0.
 */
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
