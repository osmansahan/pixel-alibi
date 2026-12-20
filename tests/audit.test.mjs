import { test } from "node:test";
import assert from "node:assert/strict";
import { createExperiment } from "../src/experiment.mjs";
import { CONDITIONS } from "../src/split.mjs";
import { histogram, nearestNeighbour } from "../src/predict.mjs";
import {
  formatAuditCsv,
  placeboIndexFor,
  predictExcluding,
  runLabelRandomization,
  runLeakageAudit,
  summarizeAuditBatch,
} from "../src/audit.mjs";

test("80 percent overlap reference audit (seed 1)", () => {
  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const result = exp.run("overlap80");
  const audit = runLeakageAudit(result);

  assert.equal(audit.baselineCorrect, 64);
  assert.equal(audit.excludedCorrect, 35);
  assert.equal(audit.placeboCorrect, 64);
  assert.equal(audit.changedCount, 29);
  assert.equal(audit.placeboChangedCount, 0);
  assert.equal(audit.accuracyDropPP, 45.31);
  assert.deepEqual(
    { ...audit.attributionCounts },
    { dependent: 29, retained: 35, "other-correct": 0, incorrect: 0 },
  );
});

test("unseen exclusion changes nothing", () => {
  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const result = exp.run("unseen");
  const audit = runLeakageAudit(result);

  assert.equal(audit.baselineCorrect, audit.excludedCorrect);
  assert.equal(audit.changedCount, 0);
  assert.equal(audit.accuracyDropPP, 0);
  for (const row of audit.rows) {
    assert.equal(row.excludedIndex, null);
    assert.equal(row.excludedNeighbour, row.originalNeighbour);
    assert.equal(row.changed, false);
  }
});

test("excluded source is never selected and placebo is always disjoint", () => {
  for (const seed of [1, 2, 3]) {
    const exp = createExperiment({ pixelSeed: seed, labelRound: 0 });
    for (const condition of CONDITIONS) {
      const result = exp.run(condition.id);
      const audit = runLeakageAudit(result);
      for (let i = 0; i < audit.rows.length; i++) {
        const row = audit.rows[i];
        const testSourceId = result.test[i].sourceId;
        if (row.excludedIndex !== null) {
          assert.notEqual(row.excludedNeighbour, row.excludedIndex);
          assert.notEqual(result.train[row.excludedNeighbour].sourceId, testSourceId);
        }
        assert.equal(row.placeboIndex, placeboIndexFor(i));
        assert.notEqual(result.train[row.placeboIndex].sourceId, testSourceId);
        assert.notEqual(row.placeboNeighbour, row.placeboIndex);
      }
    }
  }
});

test("predictExcluding agrees with an independent filtered nearest-neighbour search", () => {
  for (const seed of [1, 2, 3]) {
    const exp = createExperiment({ pixelSeed: seed, labelRound: 0 });
    for (const condition of CONDITIONS) {
      const result = exp.run(condition.id);
      const audit = runLeakageAudit(result);
      const trainHists = result.train.map((row) => histogram(row.pixels));

      const bruteForce = (queryHist, excludedIndex) => {
        const indices = trainHists.map((_, k) => k).filter((k) => k !== excludedIndex);
        const remaining = indices.map((k) => trainHists[k]);
        const nearest = nearestNeighbour(queryHist, remaining);
        const origIdx = indices[nearest.trainIndex];
        return { trainIndex: origIdx, distance: nearest.distance, prediction: result.trainLabels[origIdx] };
      };

      for (let i = 0; i < result.test.length; i++) {
        const q = histogram(result.test[i].pixels);
        const row = audit.rows[i];
        const exclBf = bruteForce(q, row.excludedIndex ?? -1);
        assert.equal(row.excludedNeighbour, exclBf.trainIndex);
        assert.equal(row.excludedDistance, exclBf.distance);
        assert.equal(row.excludedPrediction, exclBf.prediction);

        const placBf = bruteForce(q, row.placeboIndex);
        assert.equal(row.placeboNeighbour, placBf.trainIndex);
        assert.equal(row.placeboDistance, placBf.distance);
        assert.equal(row.placeboPrediction, placBf.prediction);
      }
    }
  }
});

test("predictExcluding preserves lowest original training index on ties", () => {
  const query = new Uint8Array([10, 0, 0, 0]);
  const h0 = new Uint8Array([10, 0, 0, 0]); // closest, will be excluded
  const h1 = new Uint8Array([9, 1, 0, 0]);  // distance 2 (ties with h3)
  const h2 = new Uint8Array([0, 10, 0, 0]); // far
  const h3 = new Uint8Array([9, 0, 1, 0]);  // distance 2 (higher index)
  const labels = [1, 0, 1, 1];

  const out = predictExcluding(query, [h0, h1, h2, h3], labels, 0);
  assert.equal(out.trainIndex, 1);
  assert.equal(out.distance, 2);
  assert.equal(out.prediction, 0);
});

test("test-answer secrecy in unseen: flipping test labels cannot move audit neighbours or predictions", () => {
  const pixelSeed = 11;
  const base = createExperiment({ pixelSeed, labelRound: 0 });
  const mutatedLabels = Uint8Array.from(base.labelsBySource);
  for (let i = 0; i < 64; i++) mutatedLabels[i] = 1 - mutatedLabels[i];
  const mutated = createExperiment({ pixelSeed, labelRound: 0, labelsBySource: mutatedLabels });

  const a = runLeakageAudit(base.run("unseen"));
  const b = runLeakageAudit(mutated.run("unseen"));
  for (let i = 0; i < 64; i++) {
    assert.equal(b.rows[i].excludedNeighbour, a.rows[i].excludedNeighbour);
    assert.equal(b.rows[i].excludedDistance, a.rows[i].excludedDistance);
    assert.equal(b.rows[i].excludedPrediction, a.rows[i].excludedPrediction);
    assert.equal(b.rows[i].placeboNeighbour, a.rows[i].placeboNeighbour);
    assert.equal(b.rows[i].placeboDistance, a.rows[i].placeboDistance);
    assert.equal(b.rows[i].placeboPrediction, a.rows[i].placeboPrediction);
  }
  assert.equal(b.excludedCorrect, 64 - a.excludedCorrect);
  assert.equal(b.placeboCorrect, 64 - a.placeboCorrect);
});

test("runLeakageAudit rejects flipped runs and does not mutate baseline data", () => {
  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const flipped = exp.run("overlap40", { flipTrainIndex: 0 });
  assert.throws(() => runLeakageAudit(flipped), /clean baseline/);

  const baseline = exp.run("overlap40");
  const snapNeighbours = [...baseline.neighbours];
  const snapPredictions = [...baseline.predictions];
  const snapTrainLabels = [...baseline.trainLabels];
  const audit = runLeakageAudit(baseline);
  assert.equal(audit.total, 64);
  assert.deepEqual([...baseline.neighbours], snapNeighbours);
  assert.deepEqual([...baseline.predictions], snapPredictions);
  assert.deepEqual([...baseline.trainLabels], snapTrainLabels);
});

test("conservation laws hold across seeds 1..5 and all six conditions", () => {
  for (let seed = 1; seed <= 5; seed++) {
    const exp = createExperiment({ pixelSeed: seed, labelRound: 0 });
    for (const condition of CONDITIONS) {
      const result = exp.run(condition.id);
      const audit = runLeakageAudit(result);
      const c = audit.attributionCounts;

      assert.equal(
        c.dependent + c.retained + c["other-correct"] + c.incorrect,
        64,
        `seed ${seed} ${condition.id}: attribution counts sum to 64`,
      );
      assert.equal(
        c.dependent + c.retained,
        result.sameSourceCount,
        `seed ${seed} ${condition.id}: same-source classes match sameSourceCount`,
      );
      // Every same-source prediction is correct in baseline, so flipping it
      // via exclusion drops correctness by 1; non-same-source rows do not have
      // their chosen neighbour removed.
      assert.equal(
        audit.baselineCorrect - audit.excludedCorrect,
        audit.changedCount,
        `seed ${seed} ${condition.id}: baseline - excluded equals changedCount`,
      );
      assert.equal(
        c.dependent,
        audit.changedCount,
        `seed ${seed} ${condition.id}: dependent count equals changedCount`,
      );
    }
  }
});

test("summarizeAuditBatch and formatAuditCsv aggregate and serialize accurately", () => {
  const sample = [];
  for (const seed of [1, 2]) {
    const exp = createExperiment({ pixelSeed: seed, labelRound: 0 });
    for (const condition of CONDITIONS) {
      const audit = runLeakageAudit(exp.run(condition.id));
      sample.push({
        seed,
        conditionId: condition.id,
        total: audit.total,
        baselineCorrect: audit.baselineCorrect,
        excludedCorrect: audit.excludedCorrect,
        placeboCorrect: audit.placeboCorrect,
        changedCount: audit.changedCount,
      });
    }
  }
  const summary = summarizeAuditBatch(sample);
  assert.equal(summary.length, 6);
  const s80 = summary[0];
  assert.equal(s80.conditionId, "overlap80");
  assert.equal(s80.seedCount, 2);
  assert.equal(s80.totalPredictions, 128);
  assert.equal(s80.baselineCorrect, 128);
  assert.equal(s80.placeboCorrect, 128);

  const csv = formatAuditCsv(sample);
  const lines = csv.trim().split("\n");
  assert.equal(
    lines[0],
    "seed,condition,total,baseline_correct,excluded_correct,placebo_correct,changed_count,baseline_accuracy,excluded_accuracy,placebo_accuracy",
  );
  assert.equal(lines.length, 13);
  assert.ok(lines[1].startsWith("1,overlap80,64,64,35,64,29,1.000000,0.546875,1.000000"));
});

test("100-seed counterfactual audit reproduces all six reference rows", () => {
  const rows = [];
  for (let seed = 1; seed <= 100; seed++) {
    const exp = createExperiment({ pixelSeed: seed, labelRound: 0 });
    for (const condition of CONDITIONS) {
      const audit = runLeakageAudit(exp.run(condition.id));
      rows.push({
        seed,
        conditionId: condition.id,
        total: audit.total,
        baselineCorrect: audit.baselineCorrect,
        excludedCorrect: audit.excludedCorrect,
        placeboCorrect: audit.placeboCorrect,
        changedCount: audit.changedCount,
      });
    }
  }
  const summary = summarizeAuditBatch(rows);
  const expected = {
    overlap80: [6400, 3236, 6400, 3164],
    overlap60: [6375, 3218, 6375, 3157],
    overlap40: [5176, 3160, 5181, 2016],
    overlap20: [3538, 3155, 3546, 383],
    overlap0: [3216, 3187, 3213, 29],
    unseen: [3158, 3158, 3155, 0],
  };
  for (const s of summary) {
    assert.deepEqual(
      [s.baselineCorrect, s.excludedCorrect, s.placeboCorrect, s.changedCount],
      expected[s.conditionId],
      `${s.conditionId} 100-seed reference mismatch`,
    );
  }
});

test("runLabelRandomization matches full scratch recomputation across all six conditions", () => {
  const seed = 1;
  const rounds = 8;
  const baseExp = createExperiment({ pixelSeed: seed, labelRound: 0 });
  for (const condition of CONDITIONS) {
    const baseRes = baseExp.run(condition.id);
    const baseAudit = runLeakageAudit(baseRes);
    const fast = runLabelRandomization(baseRes, baseAudit, { rounds, startRound: 0 });

    const origHist = new Uint32Array(65);
    const exclHist = new Uint32Array(65);
    let origMin = 64, origMax = 0, exclMin = 64, exclMax = 0;
    let origSum = 0, exclSum = 0;
    for (let r = 0; r < rounds; r++) {
      const exp = createExperiment({ pixelSeed: seed, labelRound: r });
      const res = exp.run(condition.id);
      const aud = runLeakageAudit(res);
      origHist[aud.baselineCorrect] += 1;
      exclHist[aud.excludedCorrect] += 1;
      origSum += aud.baselineCorrect;
      exclSum += aud.excludedCorrect;
      if (aud.baselineCorrect < origMin) origMin = aud.baselineCorrect;
      if (aud.baselineCorrect > origMax) origMax = aud.baselineCorrect;
      if (aud.excludedCorrect < exclMin) exclMin = aud.excludedCorrect;
      if (aud.excludedCorrect > exclMax) exclMax = aud.excludedCorrect;
    }

    assert.deepEqual([...fast.origHistogram], [...origHist], `${condition.id} origHistogram`);
    assert.deepEqual([...fast.exclHistogram], [...exclHist], `${condition.id} exclHistogram`);
    assert.equal(fast.origMin, origMin);
    assert.equal(fast.origMax, origMax);
    assert.equal(fast.exclMin, exclMin);
    assert.equal(fast.exclMax, exclMax);
    assert.equal(fast.origMeanPct, Math.round((origSum / (rounds * 64)) * 10000) / 100);
    assert.equal(fast.exclMeanPct, Math.round((exclSum / (rounds * 64)) * 10000) / 100);
  }
});

test("runLabelRandomization 1,000-round test on seed 1 overlap80", () => {
  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const r80 = exp.run("overlap80");
  const a80 = runLeakageAudit(r80);
  const rand = runLabelRandomization(r80, a80, { rounds: 1000 });

  assert.equal(rand.rounds, 1000);
  assert.equal(rand.origPerfectCount, 1000);
  assert.equal(rand.origMeanPct, 100);
  assert.equal(rand.exclPerfectCount, 0);
  assert.ok(rand.exclMeanPct >= 45 && rand.exclMeanPct <= 55, `unexpected exclMeanPct: ${rand.exclMeanPct}`);
  const origSum = rand.origHistogram.reduce((a, b) => a + b, 0);
  const exclSum = rand.exclHistogram.reduce((a, b) => a + b, 0);
  assert.equal(origSum, 1000);
  assert.equal(exclSum, 1000);
});

test("runLabelRandomization rejects invalid rounds, startRound and flipped runs", () => {
  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const r80 = exp.run("overlap80");
  const a80 = runLeakageAudit(r80);
  const flipped = exp.run("overlap80", { flipTrainIndex: 0 });

  assert.throws(() => runLabelRandomization(flipped, a80), /clean baseline/);
  assert.throws(() => runLabelRandomization(r80, a80, { rounds: 0 }), /rounds/);
  assert.throws(() => runLabelRandomization(r80, a80, { rounds: -1 }), /rounds/);
  assert.throws(() => runLabelRandomization(r80, a80, { rounds: 10000 }), /rounds/);
  assert.throws(() => runLabelRandomization(r80, a80, { rounds: 5, startRound: 100000 }), /startRound/);
});
