import { test } from "node:test";
import assert from "node:assert/strict";
import { createExperiment } from "../src/experiment.mjs";
import { createSources } from "../src/generate.mjs";
import {
  buildStressSplit,
  runLeakageStressSweep,
  runStressTestPoint,
} from "../src/stress.mjs";

test("buildStressSplit matches exact unseen (0%) and overlap (100%) boundaries and nests leaked sources", () => {
  const sources = createSources({ pixelSeed: 1, labelRound: 0 });
  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const rUnseen = exp.run("unseen");
  const r80 = exp.run("overlap80");
  const r0 = exp.run("overlap0");

  const s0 = buildStressSplit(sources, { leakFractionPct: 0, overlapPercent: 80 });
  assert.equal(s0.leakedCount, 0);
  assert.deepEqual(
    s0.train.map((e) => e.sourceId),
    rUnseen.train.map((e) => e.sourceId),
  );

  const s100_80 = buildStressSplit(sources, { leakFractionPct: 100, overlapPercent: 80 });
  assert.equal(s100_80.leakedCount, 64);
  assert.deepEqual(
    s100_80.train.map((e) => e.sourceId),
    r80.train.map((e) => e.sourceId),
  );
  assert.deepEqual(
    s100_80.train.map((e) => e.rect.x),
    r80.train.map((e) => e.rect.x),
  );

  const s100_0 = buildStressSplit(sources, { leakFractionPct: 100, overlapPercent: 0 });
  assert.deepEqual(
    s100_0.train.map((e) => e.rect.x),
    r0.train.map((e) => e.rect.x),
  );

  // Strict nesting: 5% ⊂ 10% ⊂ 50% ⊂ 100%
  const sets = [5, 10, 50, 100].map(
    (pct) => new Set(buildStressSplit(sources, { leakFractionPct: pct, overlapPercent: 80 }).leakedSourceIds),
  );
  for (let i = 0; i < sets.length - 1; i++) {
    for (const id of sets[i]) {
      assert.ok(sets[i + 1].has(id), `source ${id} must remain leaked when leakFraction increases`);
    }
    assert.ok(sets[i + 1].size > sets[i].size);
  }
});

test("label noise mutates only a copy of training labels, never sources or locked test labels", () => {
  const sources = createSources({ pixelSeed: 2, labelRound: 0 });
  const origTestLabels = sources.slice(0, 64).map((s) => s.label);
  const origTrainLabels = sources.slice(64, 128).map((s) => s.label);

  const noisy = buildStressSplit(sources, {
    leakFractionPct: 50,
    overlapPercent: 40,
    labelNoisePct: 25,
    numClasses: 2,
  });
  assert.equal(noisy.noiseCount, 32);
  assert.deepEqual(noisy.test.map((e) => e.label), origTestLabels);
  assert.deepEqual(sources.slice(0, 64).map((s) => s.label), origTestLabels);
  assert.deepEqual(sources.slice(64, 128).map((s) => s.label), origTrainLabels);
});

test("stress test point and sweep scale cleanly across synthetic, satellite and real 10-class modes", () => {
  const p5 = runStressTestPoint({
    datasetMode: "synthetic",
    pixelSeed: 1,
    leakFractionPct: 5,
    overlapPercent: 80,
    modelId: "knn1",
  });
  assert.equal(p5.leakedSourceCount, 3);
  const p100 = runStressTestPoint({
    datasetMode: "synthetic",
    pixelSeed: 1,
    leakFractionPct: 100,
    overlapPercent: 80,
    modelId: "knn1",
  });
  assert.equal(p100.accuracyPct, 100);
  assert.ok(p100.inflationPP > p5.inflationPP);

  const sweep = runLeakageStressSweep({
    datasetMode: "synthetic",
    pixelSeed: 1,
    modelId: "knn1",
  });
  const pts80 = sweep.series.find((s) => s.overlapPercent === 80).points;
  assert.equal(pts80[0].accuracyPct, sweep.unseenAccuracyPct);
  assert.equal(pts80[pts80.length - 1].accuracyPct, 100);

  const realPt = runStressTestPoint({
    datasetMode: "satellite-real",
    leakFractionPct: 100,
    overlapPercent: 80,
    modelId: "knn1",
  });
  assert.equal(realPt.numClasses, 10);
  assert.ok(realPt.inflationPP > 30);

  const k5Pt = runStressTestPoint({
    datasetMode: "synthetic",
    pixelSeed: 1,
    leakFractionPct: 100,
    overlapPercent: 80,
    modelId: "knn5",
  });
  assert.equal(k5Pt.sameSourceNeighbourCount, null);
  assert.equal(k5Pt.sameSourceVoteSharePct, 20);
});
