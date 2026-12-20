import { test } from "node:test";
import assert from "node:assert/strict";
import { createExperiment } from "../src/experiment.mjs";
import {
  affectedDisplay,
  buildInspectorModel,
  buildQuery,
  expectedAccuracy,
  formatClearedFlipNotice,
  formatCount,
  formatPercent,
  parseQuery,
  pickUnusedTrainRow,
  SOURCE_CANVAS_HEIGHT,
  SOURCE_CANVAS_WIDTH,
  sourceStripLayout,
  validateSeedInput,
  validateTrainRowInput,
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

test("training-row input validation maps 1..128 onto 0-based indices", () => {
  assert.deepEqual(validateTrainRowInput("1"), { ok: true, value: 1, index: 0 });
  assert.deepEqual(validateTrainRowInput(" 128 "), { ok: true, value: 128, index: 127 });
  assert.equal(validateTrainRowInput("").ok, false);
  assert.equal(validateTrainRowInput("0").ok, false);
  assert.equal(validateTrainRowInput("129").ok, false);
  assert.equal(validateTrainRowInput("-4").ok, false);
  assert.equal(validateTrainRowInput("3.5").ok, false);
  assert.equal(validateTrainRowInput("row 3").ok, false);
  assert.equal(validateTrainRowInput("0").field, "trainRow");
});

test("pickUnusedTrainRow returns a row that no prediction chose", () => {
  for (const [conditionId, seed] of [["overlap80", 1], ["overlap40", 42], ["unseen", 7]]) {
    const exp = createExperiment({ pixelSeed: seed, labelRound: 0 });
    const result = exp.run(conditionId);
    const index = pickUnusedTrainRow(result);
    assert.ok(Number.isInteger(index), `${conditionId}: an unused row must exist`);
    assert.ok(!result.neighbours.includes(index), `${conditionId}: row ${index} must be unused`);
    const trial = exp.flipTrial(conditionId, index);
    assert.deepEqual([...trial.forecast], []);
    assert.deepEqual([...trial.actualChanged], []);
    assert.ok(trial.matches);
  }
  assert.equal(pickUnusedTrainRow({ neighbours: [0, 1], train: [null, null] }), null);
});

test("parseQuery keeps valid parameters and silently ignores bad ones", () => {
  assert.deepEqual({ ...parseQuery("?seed=42&condition=overlap40&test=7&flip=65&round=3") }, {
    seed: 42,
    conditionId: "overlap40",
    test: 6,
    flipTrainIndex: 64,
    labelRound: 2,
  });
  assert.deepEqual({ ...parseQuery("") }, {});
  assert.deepEqual({ ...parseQuery("?seed=-1&condition=nope&test=65&flip=129&round=0") }, {});
  assert.deepEqual({ ...parseQuery("?seed=abc&test=1.5&round=999999") }, {});
  assert.deepEqual({ ...parseQuery("?seed=0&round=100001&test=64&flip=128") }, {
    seed: 0,
    labelRound: 100000,
    test: 63,
    flipTrainIndex: 127,
  });
});

test("buildQuery omits defaults and round-trips through parseQuery", () => {
  assert.equal(buildQuery({}), "");
  assert.equal(buildQuery({ pixelSeed: 1, labelRound: 0, conditionId: "overlap80", selectedTest: 0 }), "");
  const query = buildQuery({ pixelSeed: 42, labelRound: 2, conditionId: "unseen", selectedTest: 6, flipTrainIndex: 64 });
  assert.equal(query, "?seed=42&round=3&condition=unseen&test=7&flip=65");
  assert.deepEqual({ ...parseQuery(query) }, {
    seed: 42,
    labelRound: 2,
    conditionId: "unseen",
    test: 6,
    flipTrainIndex: 64,
  });
});

test("sourceStripLayout keeps strips and labels inside the canvas without overlap", () => {
  const same = sourceStripLayout(true);
  assert.equal(same.mode, "same");
  assert.ok(same.stripX >= 0 && same.stripX + same.stripWidth <= SOURCE_CANVAS_WIDTH);
  assert.ok(same.stripY > same.labelY && same.stripY + same.stripHeight <= SOURCE_CANVAS_HEIGHT);

  const diff = sourceStripLayout(false);
  assert.equal(diff.mode, "different");
  assert.ok(diff.testStripX >= 0 && diff.testStripX + diff.stripWidth <= SOURCE_CANVAS_WIDTH);
  assert.ok(diff.trainStripX >= 0 && diff.trainStripX + diff.stripWidth <= SOURCE_CANVAS_WIDTH);
  assert.ok(diff.testLabelY > 0 && diff.testLabelY < diff.testStripY);
  assert.ok(diff.testStripY + diff.stripHeight < diff.trainLabelY - 11, "train label must clear the test strip");
  assert.ok(diff.trainLabelY < diff.trainStripY);
  assert.ok(diff.trainStripY + diff.stripHeight <= SOURCE_CANVAS_HEIGHT);
});

test("formatClearedFlipNotice formats valid flips and ignores empty state", () => {
  assert.equal(
    formatClearedFlipNotice(0, "switching condition"),
    "Previous flip on train #1 was cleared after switching condition.",
  );
  assert.equal(formatClearedFlipNotice(null, "switching condition"), null);
  assert.equal(formatClearedFlipNotice(128, "switching condition"), null);
  assert.equal(formatClearedFlipNotice(0, ""), null);
});
