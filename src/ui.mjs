// Pure view-model helpers for the interface: no DOM access here, so every
// rule the jury sees can be unit-tested in Node. src/app.mjs renders these.

import { intersectionPixels } from "./geometry.mjs";
import { MAX_SEED } from "./generate.mjs";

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
