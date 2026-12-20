import { test } from "node:test";
import assert from "node:assert/strict";
import { createExperiment } from "../src/experiment.mjs";
import { createRealSatelliteExperiment } from "../src/real-satellite.mjs";
import { histogram, predictAll } from "../src/predict.mjs";
import {
  EUROSAT_CLASS_NAMES,
  evaluateModelSuite,
  predictWithModel,
  runRealLandCoverExperiment,
  SUPPORTED_MODEL_IDS,
} from "../src/models.mjs";

test("knn1 in src/models.mjs matches predictAll bit-for-bit", () => {
  for (const exp of [
    createExperiment({ pixelSeed: 1, labelRound: 0 }),
    createRealSatelliteExperiment({ labelSeed: 1, labelRound: 0 }),
  ]) {
    for (const cond of ["overlap80", "overlap0", "unseen"]) {
      const res = exp.run(cond);
      const trH = res.train.map((e) => histogram(e.pixels));
      const teH = res.test.map((e) => histogram(e.pixels));
      const direct = predictAll(trH, res.trainLabels, teH);
      const viaSuite = predictWithModel("knn1", trH, res.trainLabels, teH, { numClasses: 2 });
      assert.deepEqual([...viaSuite.predictions], direct.map((r) => r.prediction));
      assert.deepEqual([...viaSuite.neighbours], direct.map((r) => r.trainIndex));
    }
  }
});

test("all five classifiers are deterministic and strictly blind to test labels", () => {
  const exp = createExperiment({ pixelSeed: 3, labelRound: 0 });
  const rA = exp.run("overlap40");
  // Flip every test source label (indices 0..63) — training labels copied into rB stay identical.
  const suiteA = evaluateModelSuite(rA, { numClasses: 2, seed: 7 });
  const rInvertedTest = {
    ...rA,
    test: rA.test.map((e) => ({ ...e, label: 1 - e.label })),
  };
  const suiteB = evaluateModelSuite(rInvertedTest, { numClasses: 2, seed: 7 });
  assert.equal(suiteA.models.length, SUPPORTED_MODEL_IDS.length);
  for (let i = 0; i < SUPPORTED_MODEL_IDS.length; i++) {
    assert.deepEqual(
      [...suiteA.models[i].predictions],
      [...suiteB.models[i].predictions],
      `${SUPPORTED_MODEL_IDS[i]} must not read test labels`,
    );
  }
});

test("3-fold 192-patch EuroSAT 10-class experiment shows genuine learning, leakage inflation and leaderboard reversal", () => {
  assert.equal(EUROSAT_CLASS_NAMES.length, 10);
  const t0 = performance.now();
  const res = runRealLandCoverExperiment();
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 8000, `Expected fast execution (<8s), got ${elapsed.toFixed(1)} ms`);
  assert.equal(res.totalPerCondition, 192);
  assert.equal(res.rows.length, 6);

  const row80 = res.rows.find((r) => r.conditionId === "overlap80");
  const row0 = res.rows.find((r) => r.conditionId === "overlap0");
  const rowUnseen = res.rows.find((r) => r.conditionId === "unseen");
  const byId = (row) => Object.fromEntries(row.models.map((m) => [m.modelId, m]));

  for (const id of ["knn1", "knn5", "logreg", "tree"]) {
    assert.ok(byId(rowUnseen)[id].accuracyPct >= 30, `${id} unseen should clearly beat 10% chance`);
    assert.ok(byId(row0)[id].leakageInflationPP >= 9, `${id} at 0% overlap should show real-world leakage inflation`);
    assert.ok(byId(row80)[id].leakageInflationPP >= 12, `${id} at 80% overlap should show strong leakage inflation`);
  }

  // Leaderboard reversal: 1-NN wins at 80% overlap, yet trails on genuinely unseen patches!
  assert.equal(res.leaderboardReversal.detected, true);
  assert.equal(res.leaderboardReversal.leakyWinner.modelId, "knn1");
  assert.notEqual(res.leaderboardReversal.unseenWinner.modelId, "knn1");
  assert.ok(res.perClass.every((c) => c.total > 0));
});

test("evaluateModelSuite reports honest kNN vote share and subset EuroSAT calls keep class totals", () => {
  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const suite = evaluateModelSuite(exp.run("overlap80"), { numClasses: 2, seed: 1 });
  const k1 = suite.models.find((m) => m.modelId === "knn1");
  const k5 = suite.models.find((m) => m.modelId === "knn5");
  assert.equal(k1.sameSourceCount, 64);
  assert.equal(k1.sameSourceVoteSharePct, 100);
  assert.equal(k5.sameSourceCount, null);
  assert.equal(k5.sameSourceVoteSharePct, 20);

  const sub = runRealLandCoverExperiment({
    conditions: ["overlap0", "unseen"],
    modelIds: ["knn5", "logreg"],
  });
  const totalClassPatches = sub.perClass.reduce((sum, c) => sum + c.total, 0);
  assert.equal(totalClassPatches, 192);
  assert.ok(sub.perClass.every((c) => c.total > 0));
});
