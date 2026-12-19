import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createSources,
  generateLabels,
  generatePixels,
  labelSeedFor,
  randomStream,
  validateSeed,
} from "../src/generate.mjs";

test("pixel generation is deterministic for a seed and changes with the seed", () => {
  const a = generatePixels(42);
  const b = generatePixels(42);
  const c = generatePixels(43);
  assert.equal(a.length, 192);
  assert.equal(a[0].length, 200);
  assert.deepEqual([...a[7]], [...b[7]]);
  assert.notDeepEqual([...a[7]], [...c[7]]);
  for (const px of a[0]) assert.ok(px >= 0 && px < 64);
});

test("randomStream stays in [0, 1)", () => {
  const next = randomStream(123);
  for (let i = 0; i < 1000; i++) {
    const v = next();
    assert.ok(v >= 0 && v < 1);
  }
});

test("seed validation rejects empty, negative, fractional and overflowing values", () => {
  assert.throws(() => validateSeed(-1), /pixelSeed|seed/);
  assert.throws(() => validateSeed(1.5), /whole number/);
  assert.throws(() => validateSeed(4294967296), /between 0 and/);
  assert.throws(() => validateSeed("7"), /whole number/);
  assert.equal(validateSeed(0), 0);
  assert.equal(validateSeed(4294967295), 4294967295);
});

test("label rounds redraw labels but never pixels", () => {
  const s0 = createSources({ pixelSeed: 9, labelRound: 0 });
  const s1 = createSources({ pixelSeed: 9, labelRound: 1 });
  for (let i = 0; i < 192; i++) {
    assert.deepEqual([...s0[i].pixels], [...s1[i].pixels], `pixels of source ${i} must not change`);
  }
  const l0 = [...s0.map((s) => s.label)];
  const l1 = [...s1.map((s) => s.label)];
  assert.notDeepEqual(l0, l1, "a new round should redraw at least some labels");
  assert.deepEqual(l0, [...generateLabels(9, 0)]);
});

test("labelSeedFor is deterministic and round-sensitive", () => {
  assert.equal(labelSeedFor(1, 0), labelSeedFor(1, 0));
  assert.notEqual(labelSeedFor(1, 0), labelSeedFor(1, 1));
  assert.equal(labelSeedFor(1, 0), 100001);
});

test("labelsBySource override is copied, not aliased", () => {
  const base = generateLabels(3, 0);
  const override = [...base];
  override[0] = 1 - override[0];
  const sources = createSources({ pixelSeed: 3, labelRound: 0, labelsBySource: override });
  override[0] = base[0];
  assert.equal(sources[0].label, 1 - base[0]);
});
