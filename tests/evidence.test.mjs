import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createExperiment, createExperimentFromPixels } from "../src/experiment.mjs";
import { createRealSatelliteExperiment } from "../src/real-satellite.mjs";
import { loadRealLandCoverSources } from "../src/models.mjs";
import { runSourceBootstrap } from "../src/stats.mjs";
import { buildSplit } from "../src/split.mjs";
import { histogram, predictAll } from "../src/predict.mjs";
import { runLeakageAudit } from "../src/audit.mjs";
import {
  buildEvidence,
  EVIDENCE_V3_SCHEMA_VERSION,
  EvidenceError,
  parseEvidenceText,
  replayEvidence,
  validateEvidence,
} from "../src/evidence.mjs";

function sampleEvidence({ conditionId = "overlap40", flip = false } = {}) {
  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  if (!flip) {
    return buildEvidence(exp, exp.run(conditionId));
  }
  const trial = exp.flipTrial(conditionId, 0);
  return buildEvidence(exp, trial.after, {
    forecast: trial.forecast,
    actualChanged: trial.actualChanged,
  });
}

function clone(ev) {
  return JSON.parse(JSON.stringify(ev));
}

test("a valid baseline evidence file replays cleanly", () => {
  const ev = sampleEvidence();
  const outcome = replayEvidence(ev);
  assert.equal(outcome.ok, true, JSON.stringify(outcome));
  assert.equal(outcome.summary.correctCount, 50);
  assert.equal(outcome.summary.conditionId, "overlap40");
});

test("a flipped-run evidence file with forecast replays cleanly", () => {
  const ev = sampleEvidence({ conditionId: "overlap40", flip: true });
  assert.deepEqual(ev.forecast, [0, 27, 57]);
  const outcome = replayEvidence(ev);
  assert.equal(outcome.ok, true, JSON.stringify(outcome));
  assert.equal(outcome.summary.flippedTrainIndex, 0);
});

test("tampering one prediction is reported by field and index", () => {
  const ev = clone(sampleEvidence());
  ev.predictions[5] = 1 - ev.predictions[5];
  const outcome = replayEvidence(ev);
  assert.equal(outcome.ok, false);
  assert.equal(outcome.field, "predictions");
  assert.equal(outcome.index, 5);
});

test("tampering the correct count is reported", () => {
  const ev = clone(sampleEvidence());
  ev.correctCount = ev.correctCount + 1;
  const outcome = replayEvidence(ev);
  assert.equal(outcome.ok, false);
  assert.equal(outcome.field, "correctCount");
});

test("tampering a neighbour, a distance and a test label are each reported", () => {
  const byNeighbour = clone(sampleEvidence());
  byNeighbour.neighbours[2] = (byNeighbour.neighbours[2] + 1) % 128;
  assert.equal(replayEvidence(byNeighbour).field, "neighbours");

  const byDistance = clone(sampleEvidence());
  byDistance.distances[3] += 1;
  const distOutcome = replayEvidence(byDistance);
  assert.equal(distOutcome.field, "distances");
  assert.equal(distOutcome.index, 3);

  const byLabel = clone(sampleEvidence());
  byLabel.test[4].label = 1 - byLabel.test[4].label;
  const labelOutcome = replayEvidence(byLabel);
  assert.equal(labelOutcome.ok, false);
  assert.equal(labelOutcome.field, "test[4]");
});

test("tampering only the fingerprint is still caught", () => {
  const ev = clone(sampleEvidence());
  ev.fingerprint = "deadbeef";
  const outcome = replayEvidence(ev);
  assert.equal(outcome.ok, false);
  assert.equal(outcome.field, "fingerprint");
});

test("validation names the field for unsupported version and broken shapes", () => {
  const wrongVersion = clone(sampleEvidence());
  wrongVersion.schemaVersion = 99;
  assert.throws(
    () => validateEvidence(wrongVersion),
    (err) => err instanceof EvidenceError && err.field === "schemaVersion",
  );

  const wrongGenerator = clone(sampleEvidence());
  wrongGenerator.generatorVersion = "0.9.0";
  assert.throws(
    () => validateEvidence(wrongGenerator),
    (err) => err instanceof EvidenceError && err.field === "generatorVersion",
  );

  const missingSeed = clone(sampleEvidence());
  delete missingSeed.pixelSeed;
  assert.throws(() => validateEvidence(missingSeed), /pixelSeed/);

  const shortTrain = clone(sampleEvidence());
  shortTrain.train = shortTrain.train.slice(0, 3);
  assert.throws(() => validateEvidence(shortTrain), /train must be an array of 128/);

  const badCondition = clone(sampleEvidence());
  badCondition.conditionId = "sideways";
  assert.throws(() => validateEvidence(badCondition), /conditionId/);
});

test("parseEvidenceText rejects broken JSON and oversized files by field", () => {
  assert.throws(
    () => parseEvidenceText("{not json"),
    (err) => err instanceof EvidenceError && err.field === "json",
  );
  const big = "x".repeat(5000);
  assert.throws(
    () => parseEvidenceText(big, { maxBytes: 100 }),
    (err) => err instanceof EvidenceError && err.field === "file" && /limit/.test(err.message),
  );
});

test("round trip through JSON text preserves replay", () => {
  const ev = sampleEvidence({ conditionId: "unseen", flip: true });
  const reparsed = parseEvidenceText(JSON.stringify(ev));
  assert.equal(replayEvidence(reparsed).ok, true);
});

test("schema rejects unknown top-level and nested fields by name", () => {
  const top = clone(sampleEvidence());
  top.extraNote = "hi";
  assert.throws(
    () => validateEvidence(top),
    (err) => err instanceof EvidenceError && err.field === "extraNote",
  );

  const nested = clone(sampleEvidence());
  nested.train[3].pixels = [1, 2, 3];
  assert.throws(
    () => validateEvidence(nested),
    (err) => err instanceof EvidenceError && err.field === "train[3].pixels",
  );

  const rectKey = clone(sampleEvidence());
  rectKey.test[1].rect.rotation = 90;
  assert.throws(
    () => validateEvidence(rectKey),
    (err) => err instanceof EvidenceError && err.field === "test[1].rect.rotation",
  );
});

test("forecast and actualChanged must be paired and belong to a flipped run", () => {
  const oneSided = clone(sampleEvidence({ flip: true }));
  oneSided.actualChanged = null;
  assert.throws(
    () => validateEvidence(oneSided),
    (err) => err instanceof EvidenceError && err.field === "forecast",
  );

  const missing = clone(sampleEvidence());
  delete missing.forecast;
  assert.throws(
    () => validateEvidence(missing),
    (err) => err instanceof EvidenceError && err.field === "forecast",
  );

  const noFlip = clone(sampleEvidence());
  noFlip.forecast = [];
  noFlip.actualChanged = [];
  assert.throws(
    () => validateEvidence(noFlip),
    (err) => err instanceof EvidenceError && err.field === "forecast",
  );

  // A flipped run whose row is chosen by no prediction is legitimate:
  // empty arrays match a recomputation that changes nothing.
  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const baseline = exp.run("overlap40");
  const unused = baseline.train.find((_, i) => !baseline.neighbours.includes(i)).index;
  const trial = exp.flipTrial("overlap40", unused);
  assert.deepEqual([...trial.forecast], []);
  assert.deepEqual([...trial.actualChanged], []);
  const ev = buildEvidence(exp, trial.after, { forecast: trial.forecast, actualChanged: trial.actualChanged });
  const outcome = replayEvidence(ev);
  assert.equal(outcome.ok, true, JSON.stringify(outcome));
  assert.equal(outcome.summary.flippedTrainIndex, unused);
});

test("a tampered labelSeed is reported by its own field", () => {
  const ev = clone(sampleEvidence());
  ev.labelSeed = (ev.labelSeed + 1) >>> 0;
  const outcome = replayEvidence(ev);
  assert.equal(outcome.ok, false);
  assert.equal(outcome.field, "labelSeed");
});

test("schema v2 clean baseline audit evidence builds, serializes and replays cleanly", () => {
  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const r80 = exp.run("overlap80");
  const ev80 = buildEvidence(exp, r80, { audit: runLeakageAudit(r80) });
  assert.equal(ev80.schemaVersion, 2);
  const parsed80 = parseEvidenceText(JSON.stringify(ev80));
  const out80 = replayEvidence(parsed80);
  assert.equal(out80.ok, true, JSON.stringify(out80));
  assert.deepEqual(out80.summary.auditSummary, {
    baselineCorrect: 64,
    excludedCorrect: 35,
    placeboCorrect: 64,
    changedCount: 29,
  });

  const rUnseen = exp.run("unseen");
  const evUnseen = buildEvidence(exp, rUnseen, { schemaVersion: 2 });
  assert.ok(evUnseen.audit.excludedIndices.every((v) => v === null));
  const outUnseen = replayEvidence(parseEvidenceText(JSON.stringify(evUnseen)));
  assert.equal(outUnseen.ok, true, JSON.stringify(outUnseen));
  assert.equal(outUnseen.summary.auditSummary.changedCount, 0);
});

test("schema v2 flipped runs keep audit null and enforce pairing rules", () => {
  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const trial = exp.flipTrial("overlap40", 0);
  const evFlip = buildEvidence(exp, trial.after, {
    forecast: trial.forecast,
    actualChanged: trial.actualChanged,
    schemaVersion: 2,
  });
  assert.equal(evFlip.schemaVersion, 2);
  assert.equal(evFlip.audit, null);
  const out = replayEvidence(parseEvidenceText(JSON.stringify(evFlip)));
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(out.summary.auditSummary, undefined);

  assert.throws(
    () => buildEvidence(exp, trial.after, { audit: runLeakageAudit(trial.before) }),
    (err) => err instanceof EvidenceError && err.field === "audit",
  );

  const missingAudit = clone(buildEvidence(exp, trial.before, { schemaVersion: 2 }));
  delete missingAudit.audit;
  assert.throws(
    () => validateEvidence(missingAudit),
    (err) => err instanceof EvidenceError && err.field === "audit",
  );
});

test("schema v1 rejects audit key and schema v2 rejects unknown or invalid audit fields", () => {
  const v1WithAudit = clone(sampleEvidence());
  v1WithAudit.audit = null;
  assert.throws(
    () => validateEvidence(v1WithAudit),
    (err) => err instanceof EvidenceError && err.field === "audit",
  );

  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const baseV2 = () => clone(buildEvidence(exp, exp.run("overlap80"), { schemaVersion: 2 }));

  const extraKey = baseV2();
  extraKey.audit.extra = 1;
  assert.throws(
    () => validateEvidence(extraKey),
    (err) => err instanceof EvidenceError && err.field === "audit.extra",
  );

  const badProtocol = baseV2();
  badProtocol.audit.protocolVersion = 99;
  assert.throws(
    () => validateEvidence(badProtocol),
    (err) => err instanceof EvidenceError && err.field === "audit.protocolVersion",
  );
});

test("tampering schema v2 audit fields reports exact field name and index", () => {
  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const make = () => clone(buildEvidence(exp, exp.run("overlap80"), { schemaVersion: 2 }));

  const excl = make();
  excl.audit.excludedCorrect += 1;
  assert.equal(replayEvidence(excl).field, "audit.excludedCorrect");

  const plac = make();
  plac.audit.placeboCorrect -= 1;
  assert.equal(replayEvidence(plac).field, "audit.placeboCorrect");

  const chg = make();
  chg.audit.changedCount += 1;
  assert.equal(replayEvidence(chg).field, "audit.changedCount");

  const nbr = make();
  nbr.audit.excludedNeighbours[3] = (nbr.audit.excludedNeighbours[3] + 1) % 128;
  const nbrOut = replayEvidence(nbr);
  assert.equal(nbrOut.ok, false);
  assert.equal(nbrOut.field, "audit.excludedNeighbours");
  assert.equal(nbrOut.index, 3);

  const pred = make();
  pred.audit.excludedPredictions[4] = 1 - pred.audit.excludedPredictions[4];
  const predOut = replayEvidence(pred);
  assert.equal(predOut.field, "audit.excludedPredictions");
  assert.equal(predOut.index, 4);

  const attr = make();
  attr.audit.attributions[2] = attr.audit.attributions[2] === "dependent" ? "retained" : "dependent";
  const attrOut = replayEvidence(attr);
  assert.equal(attrOut.field, "audit.attributions");
  assert.equal(attrOut.index, 2);

  const placIdx = make();
  placIdx.audit.placeboIndices[1] = (placIdx.audit.placeboIndices[1] + 1) % 128;
  const placIdxOut = replayEvidence(placIdx);
  assert.equal(placIdxOut.field, "audit.placeboIndices");
  assert.equal(placIdxOut.index, 1);
});

test("committed V1 and V2 example evidence files replay cleanly", () => {
  const v1 = parseEvidenceText(readFileSync(new URL("../evidence-example.json", import.meta.url), "utf8"));
  assert.equal(v1.schemaVersion, 1);
  assert.equal(replayEvidence(v1).ok, true);

  const v2 = parseEvidenceText(readFileSync(new URL("../evidence-audit-example.json", import.meta.url), "utf8"));
  assert.equal(v2.schemaVersion, 2);
  const v2Out = replayEvidence(v2);
  assert.equal(v2Out.ok, true, JSON.stringify(v2Out));
  assert.equal(v2Out.summary.auditSummary.excludedCorrect, 35);
});

test("schema v3 supports synthetic, satellite coin-flip, satellite 10-class and custom-image digest replay", () => {
  // 1. V3 synthetic with bootstrap stats
  const synthExp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const r80 = synthExp.run("overlap80");
  const a80 = runLeakageAudit(r80);
  const b80 = runSourceBootstrap(r80, a80, { replicates: 200, seed: 2026 });
  const v3Synth = buildEvidence(synthExp, r80, {
    audit: a80,
    schemaVersion: EVIDENCE_V3_SCHEMA_VERSION,
    datasetMode: "synthetic",
    stats: {
      bootstrapReplicates: 200,
      bootstrapSeed: 2026,
      dropCiLowPP: b80.dropPP.ciLow,
      dropCiHighPP: b80.dropPP.ciHigh,
    },
  });
  const synthOut = replayEvidence(v3Synth);
  assert.equal(synthOut.ok, true, JSON.stringify(synthOut));
  assert.equal(synthOut.summary.datasetMode, "synthetic");

  // Tamper stats.dropCiLowPP
  const badStats = clone(v3Synth);
  badStats.stats.dropCiLowPP = badStats.stats.dropCiLowPP - 1;
  assert.equal(replayEvidence(badStats).field, "stats.dropCiLowPP");

  // 2. V3 satellite (coin-flip) + committed example file
  const satExp = createRealSatelliteExperiment({ labelSeed: 1, labelRound: 0 });
  const rSat0 = satExp.run("overlap0");
  const aSat0 = runLeakageAudit(rSat0);
  const v3Sat = buildEvidence(satExp, rSat0, {
    audit: aSat0,
    schemaVersion: EVIDENCE_V3_SCHEMA_VERSION,
    datasetMode: "satellite",
  });
  assert.equal(replayEvidence(v3Sat).ok, true);
  const badDigest = clone(v3Sat);
  badDigest.datasetDigest = badDigest.datasetDigest === "00000000" ? "11111111" : "00000000";
  assert.equal(replayEvidence(badDigest).field, "datasetDigest");

  // 3. V3 satellite (real EuroSAT 10-class land-cover labels)
  const lcSources = loadRealLandCoverSources();
  const lcSplit = buildSplit(lcSources, "overlap0");
  const lcPred = predictAll(
    lcSplit.train.map((e) => histogram(e.pixels)),
    lcSplit.train.map((e) => e.label),
    lcSplit.test.map((e) => histogram(e.pixels)),
  );
  const lcNeighbours = lcPred.map((p) => p.trainIndex);
  const lcPredictions = lcPred.map((p) => p.prediction);
  const lcCorrect = lcPredictions.map((p, i) => p === lcSplit.test[i].label);
  const lcSame = lcNeighbours.map((k, i) => lcSplit.train[k].sourceId === lcSplit.test[i].sourceId);
  const lcResult = {
    pixelSeed: 1,
    labelRound: 0,
    conditionId: "overlap0",
    condition: lcSplit.condition,
    flipTrainIndex: null,
    test: lcSplit.test,
    train: lcSplit.train,
    trainLabels: lcSplit.train.map((e) => e.label),
    neighbours: lcNeighbours,
    distances: lcPred.map((p) => p.distance),
    predictions: lcPredictions,
    correct: lcCorrect,
    correctCount: lcCorrect.filter(Boolean).length,
    sameSource: lcSame,
    sameSourceCount: lcSame.filter(Boolean).length,
  };
  const v3Lc = buildEvidence({ datasetId: "satellite", sources: lcSources }, lcResult, {
    schemaVersion: EVIDENCE_V3_SCHEMA_VERSION,
    datasetMode: "satellite",
    labelMode: "eurosat-landcover",
    sourcesPixels: lcSources,
  });
  const lcOut = replayEvidence(parseEvidenceText(JSON.stringify(v3Lc)));
  assert.equal(lcOut.ok, true, JSON.stringify(lcOut));
  assert.equal(lcOut.summary.labelMode, "eurosat-landcover");

  // 4. V3 custom single-image digest replay
  const makeCustom = (offset) =>
    Array.from({ length: 192 }, (_, s) => ({
      sourceId: s,
      pixels: Uint8Array.from({ length: 200 }, (_, p) => (s * 7 + p + offset) % 64),
    }));
  const customA = makeCustom(0);
  const customB = makeCustom(13);
  const customExp = createExperimentFromPixels({
    sourcesPixels: customA,
    pixelSeed: 1,
    labelRound: 0,
    datasetId: "custom",
  });
  const customRes = customExp.run("overlap40");
  const v3Custom = buildEvidence(customExp, customRes, {
    schemaVersion: EVIDENCE_V3_SCHEMA_VERSION,
    datasetMode: "custom",
  });
  const missingImg = replayEvidence(v3Custom);
  assert.equal(missingImg.ok, false);
  assert.equal(missingImg.needsCustomImage, true);
  assert.equal(replayEvidence(v3Custom, { customSources: customB }).field, "datasetDigest");
  assert.equal(replayEvidence(v3Custom, { customSources: customA }).ok, true);

  // 5. Committed V3 satellite example file replays cleanly
  const v3File = parseEvidenceText(
    readFileSync(new URL("../evidence-v3-satellite-example.json", import.meta.url), "utf8"),
  );
  assert.equal(v3File.schemaVersion, 3);
  const fileOut = replayEvidence(v3File);
  assert.equal(fileOut.ok, true, JSON.stringify(fileOut));
  assert.equal(fileOut.summary.datasetMode, "satellite");
  assert.ok(fileOut.summary.statsSummary);

  // 6. Audit regression: flipped V3 rejects non-null stats cleanly (no RangeError crash)
  const trial = synthExp.flipTrial("overlap40", 0);
  const badStatsObj = { bootstrapReplicates: 200, bootstrapSeed: 2026, dropCiLowPP: 0, dropCiHighPP: 10 };
  assert.throws(
    () =>
      buildEvidence(synthExp, trial.after, {
        forecast: trial.forecast,
        actualChanged: trial.actualChanged,
        schemaVersion: EVIDENCE_V3_SCHEMA_VERSION,
        datasetMode: "synthetic",
        stats: badStatsObj,
      }),
    (err) => err instanceof EvidenceError && err.field === "stats",
  );
  const flippedV3 = clone(
    buildEvidence(synthExp, trial.after, {
      forecast: trial.forecast,
      actualChanged: trial.actualChanged,
      schemaVersion: EVIDENCE_V3_SCHEMA_VERSION,
      datasetMode: "synthetic",
    }),
  );
  flippedV3.stats = badStatsObj;
  assert.throws(
    () => validateEvidence(flippedV3),
    (err) => err instanceof EvidenceError && err.field === "stats",
  );
  assert.equal(replayEvidence(flippedV3).field, "stats");

  // 7. Audit regression: tampered quantizer rejected strictly by field name
  const badQuant = clone(v3Sat);
  badQuant.quantizer = "fake-quantizer";
  assert.throws(
    () => validateEvidence(badQuant),
    (err) => err instanceof EvidenceError && err.field === "quantizer",
  );

  // 8. Audit regression: custom-image V3 tamper with local image reports exact tampered field & index
  const tamperedCustom = clone(v3Custom);
  tamperedCustom.audit.excludedNeighbours[0] = (tamperedCustom.audit.excludedNeighbours[0] + 1) % 128;
  const tcOut = replayEvidence(tamperedCustom, { customSources: customA });
  assert.equal(tcOut.ok, false);
  assert.equal(tcOut.field, "audit.excludedNeighbours");
  assert.equal(tcOut.index, 0);
});

test("schema v3 intervention export separates baseline/exclusion audit from flipped runs and catches excluded tamper", () => {
  const exp = createExperiment({ pixelSeed: 1, labelRound: 0 });
  const baseRes = exp.run("overlap80");
  const baseAud = runLeakageAudit(baseRes);
  const flipTrial = exp.flipTrial("overlap80", 64);

  // Clean baseline + exclusion audit record (also used when flip is paused under exclusion)
  const evAudit = buildEvidence(exp, baseRes, {
    audit: baseAud,
    schemaVersion: EVIDENCE_V3_SCHEMA_VERSION,
    datasetMode: "synthetic",
    labelMode: "coin-flip",
  });
  assert.equal(evAudit.correctCount, 64);
  assert.equal(evAudit.flippedTrainIndex, null);
  assert.equal(evAudit.audit.baselineCorrect, 64);
  assert.equal(evAudit.audit.excludedCorrect, 35);
  assert.equal(evAudit.audit.placeboCorrect, 64);
  assert.equal(evAudit.audit.changedCount, 29);
  const auditReplay = replayEvidence(parseEvidenceText(JSON.stringify(evAudit)));
  assert.equal(auditReplay.ok, true);
  assert.equal(auditReplay.summary.auditSummary.excludedCorrect, 35);

  // Flipped #65 record (after restoring baseline with flip active)
  const evFlip = buildEvidence(exp, flipTrial.after, {
    forecast: flipTrial.forecast,
    actualChanged: flipTrial.actualChanged,
    audit: null,
    schemaVersion: EVIDENCE_V3_SCHEMA_VERSION,
    datasetMode: "synthetic",
    labelMode: "coin-flip",
  });
  assert.equal(evFlip.correctCount, 63);
  assert.equal(evFlip.flippedTrainIndex, 64);
  assert.equal(evFlip.audit, null);
  const flipReplay = replayEvidence(parseEvidenceText(JSON.stringify(evFlip)));
  assert.equal(flipReplay.ok, true);
  assert.equal(flipReplay.summary.correctCount, 63);

  // Tampering excludedPredictions or excludedCorrect fails verification with exact field/index
  const badPred = clone(evAudit);
  badPred.audit.excludedPredictions[5] = 1 - badPred.audit.excludedPredictions[5];
  const badPredOut = replayEvidence(badPred);
  assert.equal(badPredOut.ok, false);
  assert.equal(badPredOut.field, "audit.excludedPredictions");
  assert.equal(badPredOut.index, 5);

  const badCorrect = clone(evAudit);
  badCorrect.audit.excludedCorrect = 36;
  const badCorrectOut = replayEvidence(badCorrect);
  assert.equal(badCorrectOut.ok, false);
  assert.equal(badCorrectOut.field, "audit.excludedCorrect");
});
