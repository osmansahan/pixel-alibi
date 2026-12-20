import { test } from "node:test";
import assert from "node:assert/strict";
import { createExperiment } from "../src/experiment.mjs";
import {
  buildEvidence,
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
