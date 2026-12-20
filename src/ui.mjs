// Pure view-model helpers for the interface: no DOM access here, so every
// rule the jury sees can be unit-tested in Node. src/app.mjs renders these.

import { intersectionPixels } from "./geometry.mjs";
import { MAX_SEED, MAX_LABEL_ROUND } from "./generate.mjs";
import { CONDITIONS, TEST_COUNT, TRAIN_COUNT } from "./split.mjs";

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

  return Object.freeze(out);
}

/**
 * Canonical query string for an experiment state. Defaults (seed 1, round 1,
 * overlap80, tile 1, no flip) are omitted so the bare URL stays clean.
 */
export function buildQuery({
  pixelSeed = 1,
  labelRound = 0,
  conditionId = "overlap80",
  selectedTest = 0,
  flipTrainIndex = null,
} = {}) {
  const params = new URLSearchParams();
  if (pixelSeed !== 1) params.set("seed", String(pixelSeed));
  if (labelRound !== 0) params.set("round", String(labelRound + 1));
  if (conditionId !== "overlap80") params.set("condition", conditionId);
  if (selectedTest !== 0) params.set("test", String(selectedTest + 1));
  if (flipTrainIndex !== null && flipTrainIndex !== undefined) {
    params.set("flip", String(flipTrainIndex + 1));
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}
