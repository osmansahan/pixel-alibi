import { test } from "node:test";
import assert from "node:assert/strict";
import { createExperiment } from "../src/experiment.mjs";
import {
  affectedDisplay,
  buildInspectorModel,
  expectedAccuracy,
  formatCount,
  formatPercent,
  validateSeedInput,
} from "../src/ui.mjs";

test("seed input validation covers empty, negative, fractional and overflowing text", () => {
  assert.equal(validateSeedInput("").ok, false);
  assert.equal(validateSeedInput("   ").field, "seed");
  assert.equal(validateSeedInput("-3").ok, false);
  assert.equal(validateSeedInput("1.5").ok, false);
  assert.equal(validateSeedInput("12,000").ok, false);
  assert.equal(validateSeedInput("abc").ok, false);
  assert.equal(validateSeedInput("4294967296").ok, false);
  assert.deepEqual(validateSeedInput(" 42 "), { ok: true, value: 42 });
  assert.deepEqual(validateSeedInput("0"), { ok: true, value: 0 });
});

test("inspector separates the designed pair from the chosen neighbour (seed 1, 40%)", () => {
  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const result = exp.run("overlap40");
  const model = buildInspectorModel(result, 0);
  assert.equal(model.designedIndex, 64);
  assert.equal(model.chosenIndex, 0);
  assert.equal(model.designedIsChosen, false);
  assert.equal(model.sharedPixelsWithDesigned, 40);
  assert.equal(model.sharedPixelsWithChosen, 0, "chosen row is a different source: zero shared pixels");
  assert.equal(model.sameSourceChosen, false);
});

test("inspector at 80% overlap: designed pair is chosen and shares 80 pixels", () => {
  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const result = exp.run("overlap80");
  const model = buildInspectorModel(result, 0);
  assert.equal(model.designedIndex, 64);
  assert.equal(model.chosenIndex, 64);
  assert.equal(model.designedIsChosen, true);
  assert.equal(model.sharedPixelsWithChosen, 80);
  assert.equal(model.sameSourceChosen, true);
  assert.equal(model.correct, true);
});

test("inspector in the unseen condition has no designed pair", () => {
  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const model = buildInspectorModel(exp.run("unseen"), 0);
  assert.equal(model.designedIndex, null);
  assert.equal(model.sharedPixelsWithDesigned, null);
  assert.equal(model.sharedPixelsWithChosen, 0);
});

test("inspector rejects out-of-range test indices", () => {
  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const result = exp.run("overlap80");
  assert.throws(() => buildInspectorModel(result, 64), /testIndex/);
  assert.throws(() => buildInspectorModel(result, -1), /testIndex/);
});

test("expected accuracy follows 0.5 + 0.5q", () => {
  assert.equal(expectedAccuracy(64), 1);
  assert.equal(expectedAccuracy(0), 0.5);
  assert.ok(Math.abs(expectedAccuracy(32) - 0.75) < 1e-12);
});

test("count and percent formatting keep numerator and denominator visible", () => {
  assert.equal(formatCount(50, 64), "50 / 64");
  assert.equal(formatPercent(50, 64), "78.13%");
  assert.equal(formatPercent(64, 64), "100%");
  assert.equal(formatPercent(0, 64), "0%");
});

test("affected display converts to 1-based tile numbers", () => {
  const display = affectedDisplay([0, 27, 57]);
  assert.deepEqual([...display.oneBased], [1, 28, 58]);
  assert.equal(display.count, 3);
  assert.equal(affectedDisplay([]).count, 0);
});
