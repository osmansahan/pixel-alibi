import { test } from "node:test";
import assert from "node:assert/strict";
import { intersectionPixels, intersectionRect, validateRect } from "../src/geometry.mjs";

// Independent brute-force pixel count: enumerate every unit pixel on a grid.
function bruteForceShared(a, b) {
  let count = 0;
  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 20; x++) {
      const inA = x >= a.x && x < a.x + a.w && y >= a.y && y < a.y + a.h;
      const inB = x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
      if (inA && inB) count++;
    }
  }
  return count;
}

test("window offsets used by the experiment share 80/60/40/20/0 pixels", () => {
  const testRect = { x: 0, y: 0, w: 10, h: 10 };
  const expected = [80, 60, 40, 20, 0];
  [2, 4, 6, 8, 10].forEach((offset, i) => {
    const trainRect = { x: offset, y: 0, w: 10, h: 10 };
    assert.equal(intersectionPixels(testRect, trainRect), expected[i], `offset ${offset}`);
    assert.equal(bruteForceShared(testRect, trainRect), expected[i]);
  });
});

test("edge-touching windows share no pixels", () => {
  const a = { x: 0, y: 0, w: 10, h: 10 };
  const b = { x: 10, y: 0, w: 10, h: 10 };
  assert.equal(intersectionPixels(a, b), 0);
  assert.equal(intersectionRect(a, b), null);
});

test("a single shared pixel column/row is counted exactly", () => {
  const a = { x: 0, y: 0, w: 10, h: 10 };
  const b = { x: 9, y: 9, w: 10, h: 1 };
  assert.equal(intersectionPixels(a, b), 1);
  assert.equal(bruteForceShared(a, b), 1);
});

test("nested windows share the smaller window's full area", () => {
  const outer = { x: 0, y: 0, w: 10, h: 10 };
  const inner = { x: 2, y: 3, w: 4, h: 5 };
  assert.equal(intersectionPixels(outer, inner), 20);
  assert.equal(bruteForceShared(outer, inner), 20);
});

test("partial overlaps in both axes match brute force", () => {
  const cases = [
    [{ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 }],
    [{ x: 3, y: 2, w: 7, h: 6 }, { x: 8, y: 6, w: 9, h: 4 }],
    [{ x: 10, y: 0, w: 10, h: 10 }, { x: 0, y: 0, w: 10, h: 10 }],
  ];
  for (const [a, b] of cases) {
    assert.equal(intersectionPixels(a, b), bruteForceShared(a, b));
  }
});

test("validateRect rejects malformed rectangles by field", () => {
  assert.throws(() => validateRect({ x: -1, y: 0, w: 10, h: 10 }, "rect"), /rect\.x/);
  assert.throws(() => validateRect({ x: 0, y: 0, w: 1.5, h: 10 }, "rect"), /rect\.w/);
  assert.throws(() => validateRect(null, "rect"), /rect must be/);
});
