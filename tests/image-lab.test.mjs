import { test } from "node:test";
import assert from "node:assert/strict";
import { sliceSingleImageIntoSources } from "../src/image-lab.mjs";
import { createExperimentFromPixels } from "../src/experiment.mjs";
import { runLeakageAudit } from "../src/audit.mjs";

function makeGradientRgba(width, height) {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      buf[p] = Math.floor((x / width) * 255);
      buf[p + 1] = Math.floor((y / height) * 255);
      buf[p + 2] = Math.floor((((x + y) % 64) / 64) * 255);
      buf[p + 3] = 255;
    }
  }
  return buf;
}

test("sliceSingleImageIntoSources returns 192 distinct region strips with valid 64-bin pixels", () => {
  const rgba = makeGradientRgba(240, 160);
  const sources = sliceSingleImageIntoSources(rgba, 240, 160);
  assert.equal(sources.length, 192);
  assert.equal(new Set(sources.map((s) => s.regionLabel)).size, 192);
  for (let i = 0; i < 192; i++) {
    assert.equal(sources[i].sourceId, i);
    assert.equal(sources[i].rgb.length, 600);
    assert.equal(sources[i].pixels.length, 200);
    for (const px of sources[i].pixels) {
      assert.ok(px >= 0 && px < 64);
    }
  }
});

test("sliceSingleImageIntoSources works end-to-end with experiment and counterfactual audit", () => {
  const rgba = makeGradientRgba(240, 160);
  const sources = sliceSingleImageIntoSources(rgba, 240, 160);
  const exp = createExperimentFromPixels({ sourcesPixels: sources, pixelSeed: 1, labelRound: 0, datasetId: "custom" });
  assert.equal(exp.datasetId, "custom");
  const r80 = exp.run("overlap80");
  const a80 = runLeakageAudit(r80);
  assert.equal(a80.total, 64);
  assert.equal(a80.baselineCorrect - a80.excludedCorrect, a80.changedCount);
  assert.ok(exp.run("unseen").sameSourceCount === 0);
});

test("sliceSingleImageIntoSources rejects undersized images and truncated buffers", () => {
  assert.throws(() => sliceSingleImageIntoSources(new Uint8ClampedArray(100), 40, 20), /80×40/);
  assert.throws(() => sliceSingleImageIntoSources(new Uint8ClampedArray(16), 80, 40), /smaller/);
});

test("zero-overlap crops never reuse an input column across the midpoint", () => {
  for (const width of [80, 84, 108, 120, 228, 240, 252]) {
    const rgba = new Uint8ClampedArray(width * 40 * 4);
    for (let x = 0; x < width; x++) {
      for (let y = 0; y < 40; y++) {
        const offset = (y * width + x) * 4;
        rgba[offset] = x;
        rgba[offset + 3] = 255;
      }
    }
    for (const { rgb } of sliceSingleImageIntoSources(rgba, width, 40)) {
      for (let row = 0; row < 10; row++) {
        const left = rgb[(row * 20 + 9) * 3];
        const right = rgb[(row * 20 + 10) * 3];
        assert.ok(left < right, `width ${width}: columns ${left} and ${right}`);
      }
    }
  }
});
