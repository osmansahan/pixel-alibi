import { test } from "node:test";
import assert from "node:assert/strict";
import { createExperiment } from "../src/experiment.mjs";
import { CONDITIONS } from "../src/split.mjs";
import { generateLabels } from "../src/generate.mjs";

// Reference values from the original 100-seed research run (experiment.json),
// reproduced here as regression anchors for seeds 1..3.
const REFERENCE_HITS = {
  1: [64, 64, 50, 44, 42, 35],
  2: [64, 64, 55, 36, 32, 38],
  3: [64, 64, 55, 35, 29, 37],
};
const REFERENCE_PAIRED = {
  1: [64, 63, 38, 10, 1, 0],
  2: [64, 63, 45, 9, 1, 0],
  3: [64, 64, 39, 8, 1, 0],
};

test("reproduces the research run for seeds 1..3 in all six conditions", () => {
  for (const seed of [1, 2, 3]) {
    const exp = createExperiment({ pixelSeed: seed, labelRound: 0 });
    CONDITIONS.forEach((condition, i) => {
      const result = exp.run(condition.id);
      assert.equal(result.correctCount, REFERENCE_HITS[seed][i], `seed ${seed} ${condition.id} correct`);
      assert.equal(result.sameSourceCount, REFERENCE_PAIRED[seed][i], `seed ${seed} ${condition.id} same-source`);
    });
  }
});

test("every condition has 64 tests, 128 train rows and identical test images + answers", () => {
  const exp = createExperiment({ pixelSeed: 7, labelRound: 0 });
  const baseline = exp.run("overlap80");
  for (const condition of CONDITIONS) {
    const result = exp.run(condition.id);
    assert.equal(result.test.length, 64);
    assert.equal(result.train.length, 128);
    result.test.forEach((entry, i) => {
      assert.deepEqual([...entry.pixels], [...baseline.test[i].pixels], `${condition.id} test ${i} pixels`);
      assert.equal(entry.label, baseline.test[i].label, `${condition.id} test ${i} label`);
      assert.equal(entry.sourceId, baseline.test[i].sourceId);
    });
  }
});

test("unseen source images has an empty train/test source intersection", () => {
  const exp = createExperiment({ pixelSeed: 5, labelRound: 0 });
  const unseen = exp.run("unseen");
  const testIds = new Set(unseen.test.map((e) => e.sourceId));
  for (const row of unseen.train) {
    assert.ok(!testIds.has(row.sourceId), `train row ${row.index} leaks a test source`);
  }
  // And every overlap condition deliberately reuses each test source once.
  const overlap = exp.run("overlap40");
  const paired = overlap.train.slice(64);
  assert.deepEqual(
    paired.map((e) => e.sourceId),
    overlap.test.map((e) => e.sourceId),
  );
});

test("test-answer secrecy in the unseen condition: answers cannot move predictions", () => {
  // In the unseen condition no train row comes from a test source, so
  // flipping only test-source labels changes answers and nothing else.
  const pixelSeed = 11;
  const base = createExperiment({ pixelSeed, labelRound: 0 });
  const mutatedLabels = Uint8Array.from(base.labelsBySource);
  for (let i = 0; i < 64; i++) mutatedLabels[i] = 1 - mutatedLabels[i];
  const mutated = createExperiment({ pixelSeed, labelRound: 0, labelsBySource: mutatedLabels });

  const a = base.run("unseen");
  const b = mutated.run("unseen");
  assert.deepEqual([...b.neighbours], [...a.neighbours]);
  assert.deepEqual([...b.distances], [...a.distances]);
  assert.deepEqual([...b.predictions], [...a.predictions]);
  assert.equal(b.correctCount, 64 - a.correctCount);
});

test("redrawing labels keeps neighbour choices and distances identical", () => {
  const exp0 = createExperiment({ pixelSeed: 13, labelRound: 0 });
  const exp1 = exp0.withLabelRound(1);
  for (const condition of CONDITIONS) {
    const a = exp0.run(condition.id);
    const b = exp1.run(condition.id);
    assert.deepEqual([...b.neighbours], [...a.neighbours], `${condition.id} neighbours`);
    assert.deepEqual([...b.distances], [...a.distances], `${condition.id} distances`);
  }
});

test("known flip examples from the verified research run (seed 1)", () => {
  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });

  const r80 = exp.run("overlap80");
  assert.equal(r80.neighbours[0], 64, "test 0 must choose train row 64 at 80% overlap");
  const trial80 = exp.flipTrial("overlap80", 64);
  assert.deepEqual([...trial80.forecast], [0]);
  assert.deepEqual([...trial80.actualChanged], [0]);
  assert.ok(trial80.matches);

  const trial40 = exp.flipTrial("overlap40", 0);
  assert.deepEqual([...trial40.forecast], [0, 27, 57]);
  assert.deepEqual([...trial40.actualChanged], [0, 27, 57]);
  assert.ok(trial40.matches);

  const trialUnseen = exp.flipTrial("unseen", 0);
  assert.deepEqual([...trialUnseen.forecast], [0, 27]);
  assert.deepEqual([...trialUnseen.actualChanged], [0, 27]);
  assert.ok(trialUnseen.matches);
});

test("forecast equals recomputed change for rows affecting zero, one and many predictions", () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const exp = createExperiment({ pixelSeed: seed, labelRound: 0 });
    for (const condition of CONDITIONS) {
      const baseline = exp.run(condition.id);
      // Candidate rows: one unused row (0 affected), the row test 0 chose,
      // the most-used row, and a paired row.
      const counts = new Map();
      for (const n of baseline.neighbours) counts.set(n, (counts.get(n) ?? 0) + 1);
      const unused = baseline.train.find((_, i) => !counts.has(i))?.index ?? null;
      const mostUsed = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
      const candidates = new Set([baseline.neighbours[0], mostUsed, 64 + 3]);
      if (unused !== null) candidates.add(unused);
      for (const trainIndex of candidates) {
        const trial = exp.flipTrial(condition.id, trainIndex);
        assert.ok(trial.matches, `seed ${seed} ${condition.id} train ${trainIndex}`);
        assert.deepEqual([...trial.actualChanged], [...trial.forecast]);
      }
    }
  }
});

test("a flip affects the flipped row's predictions and nothing else", () => {
  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const trial = exp.flipTrial("overlap40", 0);
  for (let i = 0; i < 64; i++) {
    if (trial.forecast.includes(i)) {
      assert.notEqual(trial.after.predictions[i], trial.before.predictions[i]);
    } else {
      assert.equal(trial.after.predictions[i], trial.before.predictions[i]);
    }
    assert.equal(trial.after.neighbours[i], trial.before.neighbours[i], "neighbours must not move");
    assert.equal(trial.after.distances[i], trial.before.distances[i]);
  }
});

test("no state leaks across conditions or back to the baseline", () => {
  const pixelSeed = 17;
  const exp = createExperiment({ pixelSeed, labelRound: 0 });
  const labelsBefore = [...exp.labelsBySource];

  const aFirst = exp.run("overlap80");
  exp.flipTrial("overlap80", aFirst.neighbours[0]);
  const bBase = exp.run("overlap40");
  const bFlipped = exp.run("overlap40", { flipTrainIndex: bBase.neighbours[0] });
  assert.notDeepEqual([...bFlipped.predictions], [...bBase.predictions]);

  const aAgain = exp.run("overlap80");
  assert.deepEqual([...aAgain.predictions], [...aFirst.predictions]);
  assert.deepEqual([...aAgain.neighbours], [...aFirst.neighbours]);
  assert.equal(aAgain.flipTrainIndex, null);
  assert.deepEqual([...exp.labelsBySource], labelsBefore, "source labels must never be mutated");
  assert.deepEqual([...aFirst.trainLabels], [...exp.run("overlap80").trainLabels]);
});

test("flipped training label is the exact complement and test answers are untouched", () => {
  const exp = createExperiment({ pixelSeed: 19, labelRound: 0 });
  const before = exp.run("overlap60");
  const after = exp.run("overlap60", { flipTrainIndex: 70 });
  assert.equal(after.trainLabels[70], 1 - before.trainLabels[70]);
  after.trainLabels.forEach((v, i) => {
    if (i !== 70) assert.equal(v, before.trainLabels[i]);
  });
  assert.deepEqual(after.test.map((e) => e.label), before.test.map((e) => e.label));
});

test("run rejects bad condition ids and train indices by field", () => {
  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  assert.throws(() => exp.run("nope"), /conditionId/);
  assert.throws(() => exp.run("overlap80", { flipTrainIndex: 128 }), /trainIndex/);
  assert.throws(() => exp.run("overlap80", { flipTrainIndex: -1 }), /trainIndex/);
  assert.throws(() => exp.run("overlap80", { flipTrainIndex: 1.5 }), /trainIndex/);
});

test("label override used by the secrecy test matches generateLabels at round 0", () => {
  const exp = createExperiment({ pixelSeed: 23, labelRound: 0 });
  assert.deepEqual([...exp.labelsBySource], [...generateLabels(23, 0)]);
});
