import { test } from "node:test";
import assert from "node:assert/strict";
import { createExperiment } from "../src/experiment.mjs";
import { createRealSatelliteExperiment } from "../src/real-satellite.mjs";
import { runLeakageAudit } from "../src/audit.mjs";
import { computeTheoryConvergence, runSourceBootstrap } from "../src/stats.mjs";

test("computeTheoryConvergence matches exact closed-form theory on Sentinel-2 0% overlap and synthetic 80%", () => {
  const satExp = createRealSatelliteExperiment({ labelSeed: 1, labelRound: 0 });
  const satRes0 = satExp.run("overlap0");
  const satAudit0 = runLeakageAudit(satRes0);
  const conv0 = computeTheoryConvergence(satRes0, satAudit0, { maxRounds: 1000 });

  assert.equal(conv0.sameSourceCount, 14);
  assert.equal(conv0.theoreticalBaselinePct, 60.9375);
  assert.equal(conv0.theoreticalExcludedPct, 50);
  assert.ok(Math.abs(conv0.gapBaselinePP) < 0.5, `gapBaselinePP=${conv0.gapBaselinePP}`);
  assert.ok(Math.abs(conv0.gapExcludedPP) < 1.0, `gapExcludedPP=${conv0.gapExcludedPP}`);
  assert.equal(conv0.points[conv0.points.length - 1].round, 1000);
  for (let i = 1; i < conv0.points.length; i++) {
    assert.ok(conv0.points[i].round > conv0.points[i - 1].round);
  }

  const synthExp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const synthRes80 = synthExp.run("overlap80");
  const conv80 = computeTheoryConvergence(synthRes80, runLeakageAudit(synthRes80), { maxRounds: 1000 });
  assert.equal(conv80.theoreticalBaselinePct, 100);
  assert.equal(conv80.measuredBaselinePct, 100);
  assert.equal(conv80.gapBaselinePP, 0);
  assert.match(conv80.formulaScope, /1-NN/);

  assert.throws(
    () => computeTheoryConvergence(synthExp.run("overlap80", { flipTrainIndex: 0 }), runLeakageAudit(synthRes80)),
    /clean baseline/,
  );
});

test("runSourceBootstrap is deterministic, respects CI ordering, and sums disjoint cohorts exactly", () => {
  const synthExp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const res80 = synthExp.run("overlap80");
  const aud80 = runLeakageAudit(res80);
  const b1 = runSourceBootstrap(res80, aud80, { replicates: 1000, seed: 2026 });
  const b2 = runSourceBootstrap(res80, aud80, { replicates: 1000, seed: 2026 });
  assert.deepEqual(b1.dropPP, b2.dropPP);
  assert.ok(b1.dropPP.ciLow <= b1.dropPP.mean && b1.dropPP.mean <= b1.dropPP.ciHigh);
  assert.ok(b1.dropPP.ciLow > 25, `synthetic 80% drop CI low=${b1.dropPP.ciLow}`);
  assert.equal(b1.cohorts[0].total + b1.cohorts[1].total, 64);
  assert.equal(b1.cohorts[2].total + b1.cohorts[3].total, 64);
  assert.equal(b1.cohorts[0].baselineCorrect + b1.cohorts[1].baselineCorrect, res80.correctCount);
  assert.equal(b1.cohorts[2].sameSourceCount + b1.cohorts[3].sameSourceCount, res80.sameSourceCount);
  assert.match(b1.distinctionNote, /resamples image sources/);

  const resUnseen = synthExp.run("unseen");
  const bUnseen = runSourceBootstrap(resUnseen, runLeakageAudit(resUnseen), { replicates: 1000, seed: 2026 });
  assert.equal(bUnseen.dropPP.ciLow, 0);
  assert.equal(bUnseen.dropPP.ciHigh, 0);

  const satExp = createRealSatelliteExperiment({ labelSeed: 1, labelRound: 0 });
  const satRes0 = satExp.run("overlap0");
  const bSat0 = runSourceBootstrap(satRes0, runLeakageAudit(satRes0), { replicates: 1000, seed: 2026 });
  assert.ok(bSat0.expectedDropPP.ciLow > 4, `expected drop CI low=${bSat0.expectedDropPP.ciLow}`);
  assert.ok(bSat0.dropHistogram.bins.length >= 1);
  assert.throws(() => runSourceBootstrap(res80, aud80, { replicates: 10 }), /replicates/);
});
