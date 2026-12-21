import { test } from "node:test";
import assert from "node:assert/strict";
import { createExperiment } from "../src/experiment.mjs";
import { createRealSatelliteExperiment } from "../src/real-satellite.mjs";
import {
  affectedDisplay,
  APP_STAGES,
  ATTRIBUTION_META,
  auditChartLayout,
  buildBlindChallengeModel,
  buildDetectiveChallengeModel,
  buildExcludedInspectorView,
  buildInspectorModel,
  buildQuery,
  classifyAttribution,
  describeExclusionOutcome,
  DETECTIVE_STEPS,
  EVIDENCE_STUDIES,
  evidenceFilename,
  expectedAccuracy,
  firstLeakingTestIndex,
  flowHitTestTestTile,
  flowNodeLayout,
  formatClearedFlipNotice,
  formatCount,
  formatPercent,
  getActiveIntervention,
  GUIDED_PRESETS,
  GUIDED_TOUR_STEPS,
  heroCopyForRun,
  histogramChartModel,
  nextChangedTestIndex,
  normalizeStage,
  parseQuery,
  pickUnusedTrainRow,
  randomizationChartLayout,
  SOURCE_CANVAS_HEIGHT,
  SOURCE_CANVAS_WIDTH,
  sourceStripLayout,
  validateSeedInput,
  validateTrainRowInput,
  WORKSPACE_STAGES,
} from "../src/ui.mjs";
import { runLeakageAudit } from "../src/audit.mjs";
import { squaredDistance } from "../src/predict.mjs";
import { CONDITIONS } from "../src/split.mjs";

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

test("classifyAttribution and ATTRIBUTION_META cover all four classes", () => {
  assert.equal(classifyAttribution({ changed: true, originalCorrect: true }, true), "dependent");
  assert.equal(classifyAttribution({ changed: false, originalCorrect: true }, true), "retained");
  assert.equal(classifyAttribution({ changed: false, originalCorrect: true }, false), "other-correct");
  assert.equal(classifyAttribution({ changed: false, originalCorrect: false }, false), "incorrect");
  for (const key of ["dependent", "retained", "other-correct", "incorrect"]) {
    assert.ok(ATTRIBUTION_META[key].badge.length > 0);
    assert.ok(ATTRIBUTION_META[key].color.startsWith("#"));
    assert.ok(ATTRIBUTION_META[key].label.length > 0);
  }
  assert.equal(GUIDED_PRESETS.length, 4);
});

test("heroCopyForRun reflects baseline, partial, unseen and flipped states honestly", () => {
  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const r80 = exp.run("overlap80");
  const a80 = runLeakageAudit(r80);
  const h80 = heroCopyForRun(r80, a80);
  assert.equal(h80.scoreLine, "100% accuracy.");
  assert.equal(h80.questionLine, "Can you find the leak?");
  assert.equal(h80.excludedNote, "54.69% after same-source exclusion");

  const r40 = exp.run("overlap40");
  assert.equal(heroCopyForRun(r40).questionLine, "Partial overlap still leaks — see how much.");

  const rUnseen = exp.run("unseen");
  assert.equal(heroCopyForRun(rUnseen).questionLine, "No shared sources — back to chance.");

  const rFlip = exp.run("overlap40", { flipTrainIndex: 0 });
  const hFlip = heroCopyForRun(rFlip);
  assert.match(hFlip.scoreLine, /1 flip applied/);
  assert.equal(hFlip.questionLine, "Only predictions copying train #1 moved.");
});

test("histogramChartModel computes 64-bin histograms matching squaredDistance", () => {
  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const r = exp.run("overlap40");
  const model = histogramChartModel(r.test[0].pixels, r.train[r.neighbours[0]].pixels);
  assert.equal(model.bins, 64);
  assert.equal(model.distance, r.distances[0]);
  assert.equal(model.distance, squaredDistance(model.testHist, model.trainHist));
  assert.ok(model.maxBin >= 1);
});

test("auditChartLayout stays inside canvas bounds and isolates unseen past the divider", () => {
  const layout = auditChartLayout(720, 300);
  const xs = layout.overlapConditionIds.map((id) => layout.xForCondition(id));
  for (let i = 1; i < xs.length; i++) {
    assert.ok(xs[i] > xs[i - 1], "overlap conditions progress left to right");
  }
  assert.ok(xs[0] >= layout.plotLeft && xs[xs.length - 1] < layout.dividerX);
  assert.ok(layout.xForCondition("unseen") > layout.dividerX);
  assert.ok(layout.xForCondition("unseen") <= layout.plotRight);
  assert.equal(layout.yForPct(100), layout.plotTop);
  assert.equal(layout.yForPct(30), layout.plotBottom);
  assert.ok(layout.yForPct(50) > layout.plotTop && layout.yForPct(50) < layout.plotBottom);
  assert.throws(() => layout.xForCondition("nope"), /conditionId/);
});

test("nextChangedTestIndex cycles through changed predictions and returns null when none changed", () => {
  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const a80 = runLeakageAudit(exp.run("overlap80"));
  const first = nextChangedTestIndex(a80, -1);
  assert.ok(Number.isInteger(first) && a80.rows[first].changed);
  const second = nextChangedTestIndex(a80, first);
  assert.ok(Number.isInteger(second) && a80.rows[second].changed && second !== first);
  const lastChanged = [...a80.rows].reverse().find((r) => r.changed).testIndex;
  assert.equal(nextChangedTestIndex(a80, lastChanged), first, "wraps back to the first changed tile");

  const aUnseen = runLeakageAudit(exp.run("unseen"));
  assert.equal(nextChangedTestIndex(aUnseen, 0), null);
});

test("parseQuery and buildQuery round-trip view=attribution while omitting default accuracy", () => {
  assert.equal(buildQuery({ view: "accuracy" }), "");
  assert.equal(buildQuery({ view: "attribution" }), "?view=attribution");
  assert.deepEqual({ ...parseQuery("?seed=3&view=attribution") }, { seed: 3, view: "attribution" });
  assert.deepEqual({ ...parseQuery("?seed=3&view=invalid") }, { seed: 3 });
});

test("randomizationChartLayout keeps all coordinates strictly within canvas bounds", () => {
  const layout = randomizationChartLayout(720, 220, 64);
  assert.ok(layout.xForCount(0) >= layout.plotLeft);
  assert.ok(layout.xForCount(64) <= layout.plotRight);
  assert.ok(layout.xForCount(32) > layout.xForCount(0) && layout.xForCount(32) < layout.xForCount(64));
  assert.equal(layout.yForFreq(0, 100), layout.plotBottom);
  assert.equal(layout.yForFreq(100, 100), layout.plotTop);
  assert.ok(layout.yForFreq(50, 100) > layout.plotTop && layout.yForFreq(50, 100) < layout.plotBottom);
});

test("buildBlindChallengeModel derives live scores and honest reveal copy for each choice", () => {
  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const model = buildBlindChallengeModel(exp.run("overlap80"), exp.run("unseen"));
  assert.equal(model.modelA.accuracy, "100%");
  assert.equal(model.modelA.sameSourceCount, 64);
  assert.equal(model.modelB.accuracy, "54.69%");
  assert.equal(model.modelB.sameSourceCount, 0);
  assert.match(model.revealForChoice("A"), /Trap!/);
  assert.match(model.revealForChoice("B"), /Good instinct/);
  assert.match(model.revealForChoice("neither"), /Best scientific instinct/);
});

test("mode=satellite round-trips through URL query helpers and customizes heroCopyForRun", () => {
  assert.equal(buildQuery({ mode: "synthetic" }), "");
  assert.equal(buildQuery({ mode: "custom" }), "");
  assert.equal(buildQuery({ mode: "satellite", conditionId: "overlap0" }), "?mode=satellite&condition=overlap0");
  assert.deepEqual({ ...parseQuery("?mode=satellite&seed=2") }, { mode: "satellite", seed: 2 });
  assert.deepEqual({ ...parseQuery("?mode=bogus&seed=2") }, { seed: 2 });

  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const r40 = exp.run("overlap40");
  assert.match(heroCopyForRun(r40, null, { mode: "satellite" }).questionLine, /Real Sentinel-2 imagery/);
  const r0Fake = { ...r40, conditionId: "overlap0", sameSourceCount: 14 };
  assert.match(heroCopyForRun(r0Fake, null, { mode: "satellite" }).questionLine, /Zero pixel overlap/);
});

test("firstLeakingTestIndex jumps straight to a changed same-source 0%-overlap Sentinel-2 tile", () => {
  const satExp = createRealSatelliteExperiment({ labelSeed: 1, labelRound: 0 });
  const res0 = satExp.run("overlap0");
  const audit0 = runLeakageAudit(res0);
  const idx = firstLeakingTestIndex(res0, audit0);
  assert.equal(idx, 0);
  const insp = buildInspectorModel(res0, idx);
  assert.equal(insp.sameSourceChosen, true);
  assert.equal(insp.sharedPixelsWithChosen, 0);
  assert.equal(audit0.rows[idx].changed, true);

  const unseen = satExp.run("unseen");
  assert.equal(firstLeakingTestIndex(unseen, runLeakageAudit(unseen)), 0);
});

test("v4 workspace stages, guided tour, 3-model detective challenge and flow layout work cleanly", () => {
  assert.deepEqual([...WORKSPACE_STAGES], ["explore", "investigate", "repair", "all"]);
  assert.equal(GUIDED_TOUR_STEPS.length, 4);
  assert.equal(buildQuery({ stage: "explore" }), "");
  assert.equal(buildQuery({ stage: "repair", mode: "satellite" }), "?mode=satellite&stage=repair");
  assert.deepEqual({ ...parseQuery("?stage=investigate&mode=satellite") }, { mode: "satellite", stage: "investigate" });
  assert.deepEqual({ ...parseQuery("?stage=bogus") }, {});

  const satExp = createRealSatelliteExperiment({ labelSeed: 1, labelRound: 0 });
  const det = buildDetectiveChallengeModel({
    highResult: satExp.run("overlap80"),
    subtleResult: satExp.run("overlap0"),
    cleanResult: satExp.run("unseen"),
    mode: "satellite",
  });
  assert.equal(det.steps.length, DETECTIVE_STEPS.length);
  assert.match(det.initialFeedback("A"), /Trap!/);
  assert.match(det.initialFeedback("B"), /Subtle trap!/);
  assert.match(det.initialFeedback("C"), /Strong instinct/);
  assert.match(det.verdictForFinalChoice("C", ["inspect", "sources"]), /2\/6/);
  assert.match(det.verdictForFinalChoice("A", ["inspect"]), /Warning/);

  const layout = flowNodeLayout(720, 360);
  assert.equal(layout.trainNodes.length, 128);
  assert.equal(layout.testNodes.length, 64);
  assert.ok(layout.trainX >= 140, `trainX=${layout.trainX} must clear left-column labels`);
  assert.ok(layout.width - layout.testX >= 110, "right margin must fit tile callout");
  const t10 = layout.testNodes[10];
  assert.equal(flowHitTestTestTile(t10.x, t10.y, 720, 360), 10);
  assert.equal(flowHitTestTestTile(20, t10.y, 720, 360), -1);

  // Compact mobile layouts reserve room for wrapped legends and stay inside bounds.
  const mobileFlow = flowNodeLayout(360, 380);
  assert.ok(mobileFlow.trainX >= 80 && mobileFlow.testX <= 290);
  assert.equal(flowHitTestTestTile(mobileFlow.testNodes[5].x, mobileFlow.testNodes[5].y, 360, 380), 5);
  const mobileAudit = auditChartLayout(360, 320);
  assert.ok(mobileAudit.plotTop >= 48);
  assert.ok(mobileAudit.xForCondition("unseen") <= mobileAudit.plotRight);
  const mobileRand = randomizationChartLayout(360, 255, 64);
  assert.ok(mobileRand.plotTop >= 48);
  assert.ok(mobileRand.xForCount(64) <= mobileRand.plotRight);
});

test("flowHitTestTestTile rejects training-side clicks on narrow 280px and 360px canvases", () => {
  for (const [w, h] of [[280, 330], [360, 380], [720, 360]]) {
    const layout = flowNodeLayout(w, h);
    const t5 = layout.testNodes[5];
    assert.equal(flowHitTestTestTile(t5.x, t5.y, w, h), 5, `w=${w}: test node must hit`);
    assert.equal(flowHitTestTestTile(layout.trainNodes[5].x, t5.y, w, h), -1, `w=${w}: train node must NOT hit`);
    assert.equal(flowHitTestTestTile(86, t5.y, w, h), -1, `w=${w}: x=86 must NOT hit`);
    assert.equal(flowHitTestTestTile((layout.trainX + layout.testX) / 2, t5.y, w, h), -1, `w=${w}: midpoint must NOT hit`);
  }
});

test("semantic stages, evidence study query params and reload preservation round-trip cleanly", () => {
  assert.deepEqual([...APP_STAGES], ["experiment", "evidence", "audit", "methodology", "investigate"]);
  assert.deepEqual([...EVIDENCE_STUDIES], ["random-labels", "zero-overlap", "leaderboard", "sensitivity"]);
  assert.equal(normalizeStage("explore"), "experiment");
  assert.equal(normalizeStage("all"), "experiment");
  assert.equal(normalizeStage("repair"), "audit");
  assert.equal(normalizeStage("evidence"), "evidence");
  assert.equal(normalizeStage("methodology"), "methodology");
  assert.equal(normalizeStage("investigate"), "investigate");
  assert.equal(normalizeStage("unknown"), "experiment");

  assert.equal(buildQuery({ stage: "experiment" }), "");
  assert.equal(
    buildQuery({ mode: "satellite", conditionId: "overlap0", view: "attribution", stage: "experiment" }),
    "?mode=satellite&condition=overlap0&view=attribution&stage=experiment",
  );
  assert.equal(
    buildQuery({ stage: "evidence", study: "zero-overlap" }),
    "?stage=evidence&study=zero-overlap",
  );
  assert.deepEqual(
    { ...parseQuery("?stage=evidence&study=leaderboard") },
    { stage: "evidence", study: "leaderboard" },
  );
  assert.deepEqual({ ...parseQuery("?stage=audit&study=invalid") }, { stage: "audit" });
  assert.deepEqual({ ...parseQuery("?stage=methodology") }, { stage: "methodology" });
  assert.deepEqual({ ...parseQuery("?stage=repair") }, { stage: "repair" });
});

function makeOutcomeRows(total, nbChanged, { disjoint = false } = {}) {
  return Array.from({ length: total }, (_, i) => ({
    excludedIndex: disjoint ? null : 64 + i,
    originalNeighbour: i,
    excludedNeighbour: i < nbChanged ? 100 + i : i,
  }));
}

test("describeExclusionOutcome accurately interprets distance to the 50% chance level across all accuracy transitions", () => {
  // 1. Drop closer to 50%
  assert.equal(
    describeExclusionOutcome(
      { sameSourceCount: 64 },
      { total: 64, baselineCorrect: 64, excludedCorrect: 35, changedCount: 29, rows: makeOutcomeRows(64, 64) },
    ),
    "64 nearest neighbours changed, resulting in 29 different predictions. Accuracy dropped from 100% to 54.69% (−45.31 pp), moving closer to the 50% chance level.",
  );

  // 2. Drop further from 50%
  const dropFurther = describeExclusionOutcome(
    { sameSourceCount: 14 },
    { total: 64, baselineCorrect: 35, excludedCorrect: 26, changedCount: 9, rows: makeOutcomeRows(64, 14) },
  );
  assert.equal(
    dropFurther,
    "14 nearest neighbours changed, resulting in 9 different predictions. Accuracy dropped from 54.69% to 40.63% (−14.06 pp), moving further from the 50% chance level in this round.",
  );
  assert.doesNotMatch(dropFurther, /closer to/i);

  assert.equal(
    describeExclusionOutcome(
      { sameSourceCount: 14 },
      { total: 64, baselineCorrect: 32, excludedCorrect: 27, changedCount: 5, rows: makeOutcomeRows(64, 14) },
    ),
    "14 nearest neighbours changed, resulting in 5 different predictions. Accuracy dropped from 50% to 42.19% (−7.81 pp), moving further from the 50% chance level in this round.",
  );

  // 3. Rise closer to 50%
  assert.equal(
    describeExclusionOutcome(
      { sameSourceCount: 12 },
      { total: 100, baselineCorrect: 40, excludedCorrect: 48, changedCount: 8, rows: makeOutcomeRows(100, 12) },
    ),
    "12 nearest neighbours changed, resulting in 8 different predictions. Accuracy rose from 40% to 48% (+8.00 pp), moving closer to the 50% chance level.",
  );

  // 4. Rise further from 50%
  assert.equal(
    describeExclusionOutcome(
      { sameSourceCount: 10 },
      { total: 64, baselineCorrect: 32, excludedCorrect: 38, changedCount: 6, rows: makeOutcomeRows(64, 10) },
    ),
    "10 nearest neighbours changed, resulting in 6 different predictions. Accuracy rose from 50% to 59.38% (+9.38 pp), moving further from the 50% chance level in this round.",
  );

  // 5. Symmetric equal distance across 50%
  assert.equal(
    describeExclusionOutcome(
      { sameSourceCount: 14 },
      { total: 64, baselineCorrect: 36, excludedCorrect: 28, changedCount: 8, rows: makeOutcomeRows(64, 14) },
    ),
    "14 nearest neighbours changed, resulting in 8 different predictions. Accuracy dropped from 56.25% to 43.75% (−12.50 pp), remaining equally distant from the 50% chance level.",
  );
  assert.equal(
    describeExclusionOutcome(
      { sameSourceCount: 8 },
      { total: 64, baselineCorrect: 30, excludedCorrect: 34, changedCount: 6, rows: makeOutcomeRows(64, 8) },
    ),
    "8 nearest neighbours changed, resulting in 6 different predictions. Accuracy rose from 46.88% to 53.13% (+6.25 pp), remaining equally distant from the 50% chance level.",
  );

  // 6. Exact 50% landing
  assert.equal(
    describeExclusionOutcome(
      { sameSourceCount: 14 },
      { total: 64, baselineCorrect: 40, excludedCorrect: 32, changedCount: 8, rows: makeOutcomeRows(64, 14) },
    ),
    "14 nearest neighbours changed, resulting in 8 different predictions. Accuracy dropped from 62.5% to 50% (−12.50 pp), reaching the 50% chance level.",
  );
  assert.equal(
    describeExclusionOutcome(
      { sameSourceCount: 10 },
      { total: 64, baselineCorrect: 26, excludedCorrect: 32, changedCount: 6, rows: makeOutcomeRows(64, 10) },
    ),
    "10 nearest neighbours changed, resulting in 6 different predictions. Accuracy rose from 40.63% to 50% (+9.38 pp), reaching the 50% chance level.",
  );
});

test("describeExclusionOutcome separates neighbour changes, prediction changes, non-disjoint zero-change, and disjoint sources", () => {
  assert.equal(describeExclusionOutcome(null, {}), "");
  assert.equal(describeExclusionOutcome({}, null), "");

  // Neighbour changes, 0 predictions change (singular + plural)
  assert.equal(
    describeExclusionOutcome(
      { sameSourceCount: 1 },
      { total: 64, baselineCorrect: 32, excludedCorrect: 32, changedCount: 0, rows: makeOutcomeRows(64, 1) },
    ),
    "1 nearest neighbour changed, but all predicted labels remained the same. Accuracy stayed at 50%.",
  );
  assert.equal(
    describeExclusionOutcome(
      { sameSourceCount: 3 },
      { total: 64, baselineCorrect: 36, excludedCorrect: 36, changedCount: 0, rows: makeOutcomeRows(64, 3) },
    ),
    "3 nearest neighbours changed, but all predicted labels remained the same. Accuracy stayed at 56.25%.",
  );

  // Singular neighbour + singular prediction change
  assert.match(
    describeExclusionOutcome(
      { sameSourceCount: 1 },
      { total: 64, baselineCorrect: 35, excludedCorrect: 34, changedCount: 1, rows: makeOutcomeRows(64, 1) },
    ),
    /^1 nearest neighbour changed, resulting in 1 different prediction\./,
  );

  // Predictions change, accuracy stays equal
  assert.equal(
    describeExclusionOutcome(
      { sameSourceCount: 10 },
      { total: 64, baselineCorrect: 40, excludedCorrect: 40, changedCount: 4, rows: makeOutcomeRows(64, 10) },
    ),
    "10 nearest neighbours changed, resulting in 4 different predictions. Accuracy stayed equal at 62.5% (40 / 64).",
  );

  // No neighbour changes on non-disjoint split
  const nonDisjointZero = describeExclusionOutcome(
    { sameSourceCount: 0 },
    { total: 64, baselineCorrect: 33, excludedCorrect: 33, changedCount: 0, rows: makeOutcomeRows(64, 0) },
  );
  assert.equal(
    nonDisjointZero,
    "No nearest neighbour changed after exclusion, so all predictions remained the same. Accuracy stayed at 51.56%.",
  );
  assert.doesNotMatch(nonDisjointZero, /disjoint/i);

  // Disjoint sources (with rows and with unseen stub lacking rows)
  assert.equal(
    describeExclusionOutcome(
      { sameSourceCount: 0 },
      { total: 64, baselineCorrect: 35, excludedCorrect: 35, changedCount: 0, rows: makeOutcomeRows(64, 0, { disjoint: true }) },
    ),
    "Training and test sources are disjoint — 0 nearest neighbours and 0 predictions changed. Accuracy stayed at 54.69%.",
  );
  assert.equal(
    describeExclusionOutcome(
      { conditionId: "unseen", sameSourceCount: 0 },
      { conditionId: "unseen", total: 64, baselineCorrect: 35, excludedCorrect: 35, changedCount: 0 },
    ),
    "Training and test sources are disjoint — 0 nearest neighbours and 0 predictions changed. Accuracy stayed at 54.69%.",
  );
});

test("describeExclusionOutcome matches independent audit calculations across 20 synthetic seeds and 50 Sentinel-2 rounds", () => {
  const counts = {
    disjoint: 0,
    noNbNonDisjoint: 0,
    nbOnly: 0,
    reached50: 0,
    closer: 0,
    further: 0,
    equalDist: 0,
  };

  function expectedOutcome(res, aud, label) {
    const total = aud.total;
    const disjoint = aud.rows.every((r) => r.excludedIndex === null);
    const nbChanged = aud.rows.filter((r) => r.originalNeighbour !== r.excludedNeighbour).length;
    const predChanged = aud.rows.filter((r) => r.originalPrediction !== r.excludedPrediction).length;
    assert.equal(predChanged, aud.changedCount, `${label}: predChanged mismatch`);
    const basePct = formatPercent(aud.baselineCorrect, total);
    const exclPct = formatPercent(aud.excludedCorrect, total);
    const diff = aud.excludedCorrect - aud.baselineCorrect;

    if (disjoint && nbChanged === 0 && predChanged === 0 && diff === 0) {
      counts.disjoint += 1;
      return `Training and test sources are disjoint — 0 nearest neighbours and 0 predictions changed. Accuracy stayed at ${basePct}.`;
    }
    if (nbChanged === 0 && predChanged === 0 && diff === 0) {
      counts.noNbNonDisjoint += 1;
      return `No nearest neighbour changed after exclusion, so all predictions remained the same. Accuracy stayed at ${basePct}.`;
    }
    if (predChanged === 0 && diff === 0) {
      counts.nbOnly += 1;
      return `${nbChanged} nearest neighbour${nbChanged === 1 ? "" : "s"} changed, but all predicted labels remained the same. Accuracy stayed at ${basePct}.`;
    }
    const obs = `${nbChanged} nearest neighbour${nbChanged === 1 ? "" : "s"} changed, resulting in ${predChanged} different prediction${predChanged === 1 ? "" : "s"}.`;
    if (diff === 0) {
      return `${obs} Accuracy stayed equal at ${basePct} (${aud.baselineCorrect} / ${total}).`;
    }
    const dBase = Math.abs(2 * aud.baselineCorrect - total);
    const dExcl = Math.abs(2 * aud.excludedCorrect - total);
    const absPP = (Math.round((Math.abs(diff) / total) * 10000) / 100).toFixed(2);
    const dir = diff < 0 ? "dropped" : "rose";
    const sign = diff < 0 ? "−" : "+";
    let clause;
    if (dExcl === 0) {
      counts.reached50 += 1;
      clause = "reaching the 50% chance level";
    } else if (dExcl < dBase) {
      counts.closer += 1;
      clause = "moving closer to the 50% chance level";
    } else if (dExcl > dBase) {
      counts.further += 1;
      clause = "moving further from the 50% chance level in this round";
    } else {
      counts.equalDist += 1;
      clause = "remaining equally distant from the 50% chance level";
    }
    return `${obs} Accuracy ${dir} from ${basePct} to ${exclPct} (${sign}${absPP} pp), ${clause}.`;
  }

  for (let seed = 1; seed <= 20; seed++) {
    const exp = createExperiment({ pixelSeed: seed, labelRound: 0 });
    for (const c of CONDITIONS) {
      const res = exp.run(c.id);
      const aud = runLeakageAudit(res);
      const label = `synthetic seed=${seed} ${c.id}`;
      assert.equal(describeExclusionOutcome(res, aud), expectedOutcome(res, aud, label), label);
    }
  }

  for (let round = 0; round < 50; round++) {
    const exp = createRealSatelliteExperiment({ labelRound: round });
    for (const c of CONDITIONS) {
      const res = exp.run(c.id);
      const aud = runLeakageAudit(res);
      const label = `satellite round=${round + 1} ${c.id}`;
      assert.equal(describeExclusionOutcome(res, aud), expectedOutcome(res, aud, label), label);
    }
  }

  assert.ok(counts.disjoint > 0, "must cover disjoint");
  assert.ok(counts.noNbNonDisjoint > 0, "must cover non-disjoint zero-change");
  assert.ok(counts.nbOnly > 0, "must cover neighbour-only change");
  assert.ok(counts.reached50 > 0, "must cover exact 50% landing");
  assert.ok(counts.closer > 0, "must cover moving closer to 50%");
  assert.ok(counts.further > 0, "must cover moving further from 50%");
  assert.ok(counts.equalDist > 0, "must cover equal distance across 50%");

  // Specific regression cases verified verbatim
  const s1 = createExperiment({ pixelSeed: 1, labelRound: 0 }).run("overlap80");
  assert.equal(
    describeExclusionOutcome(s1, runLeakageAudit(s1)),
    "64 nearest neighbours changed, resulting in 29 different predictions. Accuracy dropped from 100% to 54.69% (−45.31 pp), moving closer to the 50% chance level.",
  );
  const s2 = createExperiment({ pixelSeed: 2, labelRound: 0 }).run("overlap0");
  assert.equal(
    describeExclusionOutcome(s2, runLeakageAudit(s2)),
    "1 nearest neighbour changed, but all predicted labels remained the same. Accuracy stayed at 50%.",
  );
  const s4 = createExperiment({ pixelSeed: 4, labelRound: 0 }).run("overlap0");
  const s4Text = describeExclusionOutcome(s4, runLeakageAudit(s4));
  assert.match(s4Text, /^No nearest neighbour changed after exclusion, so all predictions remained the same\./);
  assert.doesNotMatch(s4Text, /disjoint/i);

  const sat6 = createRealSatelliteExperiment({ labelRound: 5 }).run("overlap0");
  assert.equal(
    describeExclusionOutcome(sat6, runLeakageAudit(sat6)),
    "14 nearest neighbours changed, resulting in 9 different predictions. Accuracy dropped from 54.69% to 40.63% (−14.06 pp), moving further from the 50% chance level in this round.",
  );
  const sat8 = createRealSatelliteExperiment({ labelRound: 7 }).run("overlap0");
  assert.equal(
    describeExclusionOutcome(sat8, runLeakageAudit(sat8)),
    "14 nearest neighbours changed, resulting in 8 different predictions. Accuracy dropped from 62.5% to 50% (−12.50 pp), reaching the 50% chance level.",
  );
  const sat24 = createRealSatelliteExperiment({ labelRound: 23 }).run("overlap0");
  assert.equal(
    describeExclusionOutcome(sat24, runLeakageAudit(sat24)),
    "14 nearest neighbours changed, resulting in 8 different predictions. Accuracy dropped from 56.25% to 43.75% (−12.50 pp), remaining equally distant from the 50% chance level.",
  );
  const sat26 = createRealSatelliteExperiment({ labelRound: 25 }).run("overlap0");
  assert.equal(
    describeExclusionOutcome(sat26, runLeakageAudit(sat26)),
    "14 nearest neighbours changed, resulting in 5 different predictions. Accuracy dropped from 50% to 42.19% (−7.81 pp), moving further from the 50% chance level in this round.",
  );
});

test("study=none round-trips on evidence and is omitted on other stages", () => {
  assert.deepEqual(
    { ...parseQuery("?stage=evidence&study=none") },
    { stage: "evidence", study: "none" },
  );
  assert.equal(
    buildQuery({ stage: "evidence", study: "none" }),
    "?stage=evidence&study=none",
  );
  assert.equal(
    buildQuery({ stage: "audit", study: "none" }),
    "?stage=audit",
  );
  assert.equal(
    buildQuery({ stage: "experiment", study: "none" }),
    "",
  );
});

test("buildExcludedInspectorView exposes the post-exclusion neighbour and unseen control cleanly", () => {
  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const o80 = exp.run("overlap80");
  const aud80 = runLeakageAudit(o80);
  const view = buildExcludedInspectorView(o80, aud80.rows[1], 1);
  assert.equal(view.testIndex, 1);
  assert.equal(view.removedIndex, 65);
  assert.equal(view.chosenIndex, 58);
  assert.equal(view.sameSourceChosen, false);
  assert.equal(view.sharedPixelsWithChosen, 0);
  assert.equal(view.unchangedNeighbour, false);
  assert.equal(view.prediction, aud80.rows[1].excludedPrediction);
  assert.equal(view.correct, aud80.rows[1].excludedCorrect);
  assert.equal(view.distance, aud80.rows[1].excludedDistance);

  const unseen = exp.run("unseen");
  const audUnseen = runLeakageAudit(unseen);
  const unseenView = buildExcludedInspectorView(unseen, audUnseen.rows[0], 0);
  assert.equal(unseenView.removedIndex, null);
  assert.equal(unseenView.removedEntry, null);
  assert.equal(unseenView.unchangedNeighbour, true);
});

test("getActiveIntervention and evidenceFilename reflect baseline, flipped, excluded and paused-flip states", () => {
  assert.equal(getActiveIntervention({ flowExcluded: false, flipTrainIndex: null }), "baseline");
  assert.equal(getActiveIntervention({ flowExcluded: false, flipTrainIndex: 64 }), "flipped");
  assert.equal(getActiveIntervention({ flowExcluded: true, flipTrainIndex: null }), "excluded");
  assert.equal(getActiveIntervention({ flowExcluded: true, flipTrainIndex: 64 }), "excluded");

  assert.equal(
    evidenceFilename({ datasetMode: "synthetic", pixelSeed: 1, labelRound: 0, conditionId: "overlap80", intervention: "baseline", flippedTrainIndex: null }),
    "pixel-alibi-v3-synthetic-seed1-round1-overlap80.json",
  );
  assert.equal(
    evidenceFilename({ datasetMode: "synthetic", pixelSeed: 1, labelRound: 0, conditionId: "overlap80", intervention: "flipped", flippedTrainIndex: 64 }),
    "pixel-alibi-v3-synthetic-seed1-round1-overlap80-flip65.json",
  );
  assert.equal(
    evidenceFilename({ datasetMode: "synthetic", pixelSeed: 1, labelRound: 0, conditionId: "overlap80", intervention: "excluded", flippedTrainIndex: 64 }),
    "pixel-alibi-v3-synthetic-seed1-round1-overlap80-excluded.json",
  );
});

test("exclude and flow URL params round-trip safely and ignore malformed values", () => {
  const q1 = buildQuery({ stage: "investigate", selectedTest: 1, flowExcluded: true });
  assert.equal(q1, "?test=2&stage=investigate&exclude=1");
  const p1 = parseQuery(q1);
  assert.equal(p1.flowExcluded, true);
  assert.equal(p1.test, 1);
  assert.equal(p1.stage, "investigate");

  const q2 = buildQuery({
    mode: "satellite",
    conditionId: "overlap0",
    stage: "experiment",
    flowExcluded: true,
    flowViewMode: "focus",
  });
  assert.equal(q2, "?mode=satellite&condition=overlap0&stage=experiment&exclude=1&flow=focus");
  const p2 = parseQuery(q2);
  assert.equal(p2.mode, "satellite");
  assert.equal(p2.conditionId, "overlap0");
  assert.equal(p2.stage, "experiment");
  assert.equal(p2.flowExcluded, true);
  assert.equal(p2.flowViewMode, "focus");

  const q3 = buildQuery({ stage: "experiment", flowViewMode: "overview" });
  assert.equal(q3, "?stage=experiment&flow=overview");
  assert.equal(parseQuery(q3).flowViewMode, "overview");

  // Default baseline URL omits exclude and flow
  assert.equal(buildQuery({ stage: "experiment", flowExcluded: false, flowViewMode: null }), "");

  // Invalid values are ignored without crashing
  for (const bad of ["?exclude=abc", "?exclude=0", "?exclude=-1", "?exclude=999", "?flow=invalid"]) {
    const parsed = parseQuery(bad);
    assert.equal(parsed.flowExcluded, undefined);
    assert.equal(parsed.flowViewMode, undefined);
  }
});
