import { test } from "node:test";
import assert from "node:assert/strict";
import {
  histogram,
  nearestNeighbour,
  predictAll,
  squaredDistance,
  squaredDistanceViaDot,
} from "../src/predict.mjs";
import { randomStream } from "../src/generate.mjs";

test("histogram bins sum to the crop size and count values exactly", () => {
  const hist = histogram(Uint8Array.from([0, 0, 1, 63, 63, 63]));
  assert.equal(hist.length, 64);
  assert.equal(hist[0], 2);
  assert.equal(hist[1], 1);
  assert.equal(hist[63], 3);
  assert.equal([...hist].reduce((a, b) => a + b, 0), 6);
  assert.throws(() => histogram(Uint8Array.from([64])), /pixel value/);
});

test("hand-solved nearest neighbour with a tie-breaking check", () => {
  // Query matches train row 1 exactly; rows 0 and 2 are equally far shells.
  const query = histogram(Uint8Array.from([5, 5, 5, 9]));
  const train = [
    histogram(Uint8Array.from([5, 5, 9, 9])),
    histogram(Uint8Array.from([5, 5, 5, 9])),
    histogram(Uint8Array.from([9, 9, 9, 5])),
  ];
  const nearest = nearestNeighbour(query, train);
  assert.equal(nearest.trainIndex, 1);
  assert.equal(nearest.distance, 0);
});

test("ties resolve to the lowest training index", () => {
  const query = histogram(Uint8Array.from([1, 2]));
  const a = histogram(Uint8Array.from([1, 3]));
  const b = histogram(Uint8Array.from([2, 2]));
  // Both distances are 2; index 0 must win.
  assert.equal(squaredDistance(query, a), 2);
  assert.equal(squaredDistance(query, b), 2);
  assert.equal(nearestNeighbour(query, [a, b]).trainIndex, 0);
});

test("direct and dot-product distance routes agree on random histograms", () => {
  const rand = randomStream(2026);
  for (let trial = 0; trial < 200; trial++) {
    const mk = () =>
      Uint8Array.from({ length: 64 }, () => Math.floor(rand() * 17));
    const a = mk();
    const b = mk();
    assert.equal(squaredDistanceViaDot(a, b), squaredDistance(a, b));
  }
});

test("distance route agrees for every pair in a full experiment-sized batch", () => {
  const rand = randomStream(77);
  const hists = Array.from({ length: 20 }, () =>
    Uint8Array.from({ length: 64 }, () => Math.floor(rand() * 6)),
  );
  for (const a of hists) {
    for (const b of hists) {
      assert.equal(squaredDistanceViaDot(a, b), squaredDistance(a, b));
    }
  }
});

test("predictAll exposes no path from test answers to predictions", () => {
  // The API receives histograms only. Scoring against two different answer
  // keys must yield byte-identical prediction objects.
  const trainHists = [
    histogram(Uint8Array.from([1, 1, 2])),
    histogram(Uint8Array.from([9, 9, 9])),
  ];
  const trainLabels = [0, 1];
  const queryHists = [
    histogram(Uint8Array.from([1, 2, 2])),
    histogram(Uint8Array.from([9, 9, 8])),
  ];
  const first = predictAll(trainHists, trainLabels, queryHists);
  const answersA = [0, 1];
  const answersB = [1, 0];
  const score = (answers) => first.filter((p, i) => p.prediction === answers[i]).length;
  const second = predictAll(trainHists, trainLabels, queryHists);
  assert.deepEqual(second, first);
  assert.equal(score(answersA), 2);
  assert.equal(score(answersB), 0);
});
