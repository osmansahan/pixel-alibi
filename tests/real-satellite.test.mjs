import { test } from "node:test";
import assert from "node:assert/strict";
import { loadRealSatelliteSources, quantizeRgbTo64, REAL_SATELLITE_META } from "../src/real-satellite-data.mjs";
import { createRealSatelliteExperiment, runRealSatelliteBenchmark } from "../src/real-satellite.mjs";
import { runLeakageAudit } from "../src/audit.mjs";
import { CONDITIONS } from "../src/split.mjs";

test("bundled EuroSAT dataset has 192 unique class-balanced Sentinel-2 patches", () => {
  const sources = loadRealSatelliteSources();
  assert.equal(sources.length, REAL_SATELLITE_META.sourceCount);
  assert.equal(sources.length, 192);
  assert.equal(new Set(sources.map((s) => s.filename)).size, 192);

  // Verify test (0..63), base train (64..127) and unseen (128..191) all cover all 10 classes.
  for (const [start, end] of [[0, 64], [64, 128], [128, 192]]) {
    const counts = new Map();
    for (let i = start; i < end; i++) {
      counts.set(sources[i].classId, (counts.get(sources[i].classId) ?? 0) + 1);
    }
    assert.equal(counts.size, 10, `slice ${start}..${end} must include all 10 EuroSAT classes`);
    for (const c of counts.values()) {
      assert.ok(c >= 5 && c <= 7, `slice ${start}..${end} class count ${c} must stay balanced`);
    }
  }

  for (const s of sources) {
    assert.equal(s.rgb.length, 600);
    assert.equal(s.pixels.length, 200);
    assert.deepEqual([...s.pixels], [...quantizeRgbTo64(s.rgb)]);
  }
});

test("quantizeRgbTo64 maps extremes and boundary channels deterministically into 0..63", () => {
  const rgb = new Uint8Array([
    0, 0, 0,       // dark, R>=G (1), B>=G (1) -> (0<<2)|3 = 3
    255, 255, 255, // bright, R>=G (1), B>=G (1) -> (15<<2)|3 = 63
    10, 200, 10,   // pure green-ish -> R<G (0), B<G (0)
  ]);
  const out = quantizeRgbTo64(rgb);
  assert.equal(out[0], 3);
  assert.equal(out[1], 63);
  assert.equal(out[2] & 0b11, 0);
  assert.throws(() => quantizeRgbTo64(new Uint8Array([1, 2])), /multiple of 3/);
});

test("Real Satellite 1,000-round benchmark matches verified EuroSAT Sentinel-2 results", () => {
  const bench = runRealSatelliteBenchmark({ labelSeed: 1, rounds: 1000 });
  const expected = {
    overlap80: [50, 88.95, 50.18, 88.95],
    overlap60: [34, 76.4, 50.02, 76.4],
    overlap40: [27, 71.02, 50.05, 71.02],
    overlap20: [17, 63.11, 49.95, 63.11],
    overlap0: [14, 60.95, 50.03, 60.95],
    unseen: [0, 49.95, 49.95, 49.92],
  };
  for (const row of bench.rows) {
    assert.deepEqual(
      [row.sameSourceCount, row.baselinePct, row.excludedPct, row.placeboPct],
      expected[row.conditionId],
      `${row.conditionId} real satellite benchmark mismatch`,
    );
  }
});

test("Real Satellite Lab preserves test-answer secrecy, flip equality and audit conservation laws", () => {
  const base = createRealSatelliteExperiment({ labelSeed: 1, labelRound: 0 });
  const mutatedLabels = Uint8Array.from(base.labelsBySource);
  for (let i = 0; i < 64; i++) mutatedLabels[i] = 1 - mutatedLabels[i];
  const mutated = createRealSatelliteExperiment({ labelSeed: 1, labelRound: 0, labelsBySource: mutatedLabels });

  const uA = base.run("unseen");
  const uB = mutated.run("unseen");
  assert.deepEqual([...uB.neighbours], [...uA.neighbours]);
  assert.deepEqual([...uB.predictions], [...uA.predictions]);
  assert.equal(uB.correctCount, 64 - uA.correctCount);

  for (const condition of CONDITIONS) {
    const res = base.run(condition.id);
    const audit = runLeakageAudit(res);
    assert.equal(res.test[0].rgb.length, 300);
    assert.ok(res.test[0].filename.endsWith(".tif"));
    assert.equal(
      audit.attributionCounts.dependent +
        audit.attributionCounts.retained +
        audit.attributionCounts["other-correct"] +
        audit.attributionCounts.incorrect,
      64,
    );
    assert.equal(audit.baselineCorrect - audit.excludedCorrect, audit.changedCount);

    const trial = base.flipTrial(condition.id, res.neighbours[0]);
    assert.ok(trial.matches, `${condition.id}: flip forecast must equal recomputed change`);
  }
});
