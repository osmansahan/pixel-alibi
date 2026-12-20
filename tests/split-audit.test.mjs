import { test } from "node:test";
import assert from "node:assert/strict";
import {
  auditCustomSplit,
  formatSplitCsv,
  parseSplitText,
  repairCustomSplit,
  SAMPLE_SPLITS,
  SplitAuditError,
  suggestGroupSplit,
} from "../src/split-audit.mjs";

test("leaky sample split reports exact shared sources, overlaps and sorted top pairs", () => {
  const records = parseSplitText(SAMPLE_SPLITS.leaky);
  const report = auditCustomSplit(records);
  assert.equal(report.totalSamples, 16);
  assert.equal(report.trainCount, 8);
  assert.equal(report.testCount, 8);
  assert.equal(report.sharedSourceTestCount, 4);
  assert.equal(report.overlappingTestCount, 3);
  assert.equal(report.unseenSourceTestCount, 4);
  assert.equal(report.maxOverlapPct, 80);
  assert.deepEqual([...report.sharedSourceIds], ["scene_01", "scene_02", "scene_03", "scene_04"]);
  assert.equal(report.overlappingPairs.length, 3);
  assert.equal(report.overlappingPairs[0].sourceId, "scene_01");
  assert.equal(report.overlappingPairs[0].overlapPct, 80);
  assert.equal(report.overlappingPairs[1].overlapPct, 60);
  assert.equal(report.overlappingPairs[2].overlapPct, 50);
});

test("clean sample split reports zero shared sources and zero overlaps", () => {
  const records = parseSplitText(SAMPLE_SPLITS.clean);
  const report = auditCustomSplit(records);
  assert.equal(report.sharedSourceTestCount, 0);
  assert.equal(report.overlappingTestCount, 0);
  assert.equal(report.maxOverlapPct, 0);
  assert.equal(report.unseenSourceTestCount, 8);
  assert.equal(report.overlappingPairs.length, 0);
});

test("JSON input and alias column names w/h parse identically", () => {
  const json = JSON.stringify([
    { sampleId: "a", sourceId: "src1", split: "train", x: 0, y: 0, w: 10, h: 10 },
    { sampleId: "b", sourceId: "src1", split: "test", x: 5, y: 0, w: 10, h: 10 },
  ]);
  const recs = parseSplitText(json);
  const report = auditCustomSplit(recs);
  assert.equal(report.overlappingTestCount, 1);
  assert.equal(report.maxOverlapPct, 50);

  const csvAlias = "sampleId,sourceId,split,x,y,w,h\na,src1,train,0,0,10,10\nb,src1,test,5,0,10,10\n";
  const csvReport = auditCustomSplit(parseSplitText(csvAlias));
  assert.equal(csvReport.maxOverlapPct, 50);
});

test("suggestGroupSplit eliminates source overlap and round-trips through CSV", () => {
  const leaky = parseSplitText(SAMPLE_SPLITS.leaky);
  const fixed = suggestGroupSplit(leaky);
  const report = auditCustomSplit(fixed);
  assert.equal(report.sharedSourceTestCount, 0);
  assert.equal(report.overlappingTestCount, 0);
  assert.equal(report.totalSamples, leaky.length);

  const csv = formatSplitCsv(fixed);
  const reparsed = parseSplitText(csv);
  const reReport = auditCustomSplit(reparsed);
  assert.equal(reReport.sharedSourceTestCount, 0);
  assert.equal(reReport.overlappingTestCount, 0);
});

test("parseSplitText and auditCustomSplit reject malformed inputs clearly", () => {
  assert.throws(() => parseSplitText(""), (err) => err instanceof SplitAuditError && err.field === "input");
  assert.throws(() => parseSplitText("a,b\n1,2"), (err) => err instanceof SplitAuditError && err.field === "header");
  assert.throws(
    () => parseSplitText("sample_id,source_id,split,x,y,width,height\n1,s1,train,0,0,10,10\n1,s2,test,0,0,10,10"),
    (err) => err instanceof SplitAuditError && err.field === "sample_id",
  );
  assert.throws(
    () => parseSplitText("sample_id,source_id,split,x,y,width,height\n1,s1,val,0,0,10,10"),
    (err) => err instanceof SplitAuditError && err.field === "split",
  );
  assert.throws(
    () => parseSplitText("sample_id,source_id,split,x,y,width,height\n1,s1,train,-1,0,10,10"),
    (err) => err instanceof SplitAuditError && err.field === "rect",
  );
  assert.throws(
    () => parseSplitText("sample_id,source_id,split,x,y,width,height\n1,s1,train,0,0,0,10"),
    (err) => err instanceof SplitAuditError && err.field === "rect",
  );
  assert.throws(
    () => parseSplitText("{bad json"),
    (err) => err instanceof SplitAuditError && err.field === "json",
  );
  assert.throws(
    () => auditCustomSplit(parseSplitText("sample_id,source_id,split,x,y,width,height\n1,s1,train,0,0,10,10")),
    (err) => err instanceof SplitAuditError && err.field === "split",
  );
});

test("repairCustomSplit finds minimal-movement group split and locked-test drop cleanup", () => {
  const leaky = parseSplitText(SAMPLE_SPLITS.leaky);
  const repair = repairCustomSplit(leaky);
  assert.equal(repair.sourceBreakdown[0].isShared, true);
  assert.equal(repair.sourceBreakdown[0].maxOverlapPct, 80);

  // Strategy A: optimal DP moves exactly 4 rows (global minimum for 4 balanced 1:1 shared scenes), 100% kept.
  assert.equal(repair.groupSplit.feasible, true);
  assert.equal(repair.groupSplit.movedCount, 4);
  assert.equal(repair.groupSplit.droppedCount, 0);
  assert.equal(repair.groupSplit.retentionPct, 100);
  assert.equal(repair.groupSplit.report.sharedSourceTestCount, 0);
  assert.equal(repair.groupSplit.report.overlappingTestCount, 0);

  // Strategy B: locked-test drop leaves all 8 test rows untouched, drops 4 leaking train rows (75% retained).
  assert.equal(repair.lockedTestDrop.feasible, true);
  assert.equal(repair.lockedTestDrop.droppedCount, 4);
  assert.equal(repair.lockedTestDrop.retentionPct, 75);
  assert.equal(repair.lockedTestDrop.report.testCount, 8);
  assert.equal(repair.lockedTestDrop.report.sharedSourceTestCount, 0);

  // Asymmetric source: 9 train rows + 1 test row in s1 -> DP moves ONLY 1 row (to train) instead of 9!
  const asym = parseSplitText([
    "sample_id,source_id,split,x,y,width,height",
    ...Array.from({ length: 9 }, (_, i) => `t${i},s1,train,${i * 5},0,20,20`),
    "q1,s1,test,2,0,20,20",
    "q2,s2,test,0,0,20,20",
    "q3,s2,test,30,0,20,20",
  ].join("\n"));
  const asymRepair = repairCustomSplit(asym);
  assert.equal(asymRepair.groupSplit.movedCount, 1);
  assert.equal(asymRepair.groupSplit.report.sharedSourceTestCount, 0);

  // When every training source also appears in test, locked-test drop reports infeasible honestly.
  const allShared = parseSplitText([
    "sample_id,source_id,split,x,y,width,height",
    "a1,s1,train,0,0,10,10",
    "a2,s1,test,2,0,10,10",
    "b1,s2,train,0,0,10,10",
    "b2,s2,test,2,0,10,10",
  ].join("\n"));
  const sharedRepair = repairCustomSplit(allShared);
  assert.equal(sharedRepair.groupSplit.feasible, true);
  assert.equal(sharedRepair.groupSplit.report.sharedSourceTestCount, 0);
  assert.equal(sharedRepair.lockedTestDrop.feasible, false);
});

test("already-disjoint splits with 200, 201 and 2,000 unique sources move zero rows", () => {
  for (const count of [200, 201, 2000]) {
    const trainCount = Math.floor(count / 2);
    const records = Array.from({ length: count }, (_, i) => ({
      sampleId: `s${i}`,
      sourceId: `src_${i}`,
      split: i < trainCount ? "train" : "test",
      rect: { x: 0, y: 0, width: 10, height: 10 },
    }));
    const repair = repairCustomSplit(records);
    assert.equal(repair.groupSplit.feasible, true, `count=${count}`);
    assert.equal(repair.groupSplit.movedCount, 0, `count=${count}`);
    assert.equal(repair.groupSplit.keptInPlaceCount, count, `count=${count}`);
    assert.equal(repair.groupSplit.report.sharedSourceTestCount, 0, `count=${count}`);
    assert.equal(repair.groupSplit.report.overlappingTestCount, 0, `count=${count}`);
  }
});

test("mixed leaky split with 250 unique sources finds exact minimum moves", () => {
  const records = [];
  let seq = 0;
  const pushRow = (sourceId, split, x = 0) => {
    records.push({
      sampleId: `r${seq++}`,
      sourceId,
      split,
      rect: { x, y: 0, width: 10, height: 10 },
    });
  };
  // 120 disjoint train-only sources (0 moves)
  for (let i = 0; i < 120; i++) pushRow(`tr_${i}`, "train");
  // 120 disjoint test-only sources (0 moves)
  for (let i = 0; i < 120; i++) pushRow(`te_${i}`, "test");
  // 5 asymmetric leaky sources: 3 train + 1 test each -> min 1 move each (5 moves)
  for (let i = 0; i < 5; i++) {
    pushRow(`asym_${i}`, "train", 0);
    pushRow(`asym_${i}`, "train", 2);
    pushRow(`asym_${i}`, "train", 4);
    pushRow(`asym_${i}`, "test", 1);
  }
  // 5 tied 1:1 leaky sources -> min 1 move each (5 moves)
  for (let i = 0; i < 5; i++) {
    pushRow(`tied_${i}`, "train", 0);
    pushRow(`tied_${i}`, "test", 2);
  }
  const repair = repairCustomSplit(records);
  assert.equal(repair.groupSplit.feasible, true);
  assert.equal(repair.groupSplit.movedCount, 10);
  assert.equal(repair.groupSplit.retentionPct, 100);
  assert.equal(repair.groupSplit.report.sharedSourceTestCount, 0);
  assert.equal(repair.groupSplit.report.overlappingTestCount, 0);
});

test("exact group split handles all-train-majority, all-test-majority and all-tied edge cases", () => {
  const buildFromCounts = (specs) => {
    const out = [];
    let seq = 0;
    for (const [sourceId, tr, te] of specs) {
      for (let i = 0; i < tr; i++) out.push({ sampleId: `id_${seq++}`, sourceId, split: "train", rect: { x: 0, y: 0, width: 10, height: 10 } });
      for (let i = 0; i < te; i++) out.push({ sampleId: `id_${seq++}`, sourceId, split: "test", rect: { x: 0, y: 0, width: 10, height: 10 } });
    }
    return out;
  };

  // All strict train-majority: (3,1) and (2,1) -> move (2,1) to test => 1 + 2 = 3 moves.
  const allTrain = repairCustomSplit(buildFromCounts([["a", 3, 1], ["b", 2, 1]]));
  assert.equal(allTrain.groupSplit.movedCount, 3);
  assert.equal(allTrain.groupSplit.report.testCount, 3);
  assert.equal(allTrain.groupSplit.report.sharedSourceTestCount, 0);

  // All strict test-majority: (1,4) and (1,2) -> move (1,2) to train => 1 + 2 = 3 moves.
  const allTest = repairCustomSplit(buildFromCounts([["a", 1, 4], ["b", 1, 2]]));
  assert.equal(allTest.groupSplit.movedCount, 3);
  assert.equal(allTest.groupSplit.report.trainCount, 3);
  assert.equal(allTest.groupSplit.report.sharedSourceTestCount, 0);

  // All tied: (1,1), (2,2), (3,3) -> origTest = 6; putting (3,3) or (1,1)+(2,2) in test achieves exact balance (dist=0, moves=6).
  const allTied = repairCustomSplit(buildFromCounts([["a", 1, 1], ["b", 2, 2], ["c", 3, 3]]));
  assert.equal(allTied.groupSplit.movedCount, 6);
  assert.equal(allTied.groupSplit.report.testCount, 6);
  assert.equal(allTied.groupSplit.report.sharedSourceTestCount, 0);
});

test("exact group split matches exhaustive brute-force optimum on 30 random small datasets", () => {
  let rng = 0x12345678;
  const nextInt = (max) => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return rng % max;
  };

  for (let trial = 0; trial < 30; trial++) {
    const gCount = 2 + nextInt(9); // 2..10 groups -> at most 1022 valid masks
    const mode = trial % 4; // 0 mixed, 1 all-tied, 2 all-train-majority, 3 all-test-majority
    const groups = [];
    const records = [];
    let origTest = 0;
    let total = 0;
    let seq = 0;

    for (let g = 0; g < gCount; g++) {
      let tr;
      let te;
      if (mode === 1) {
        const k = 1 + nextInt(4);
        tr = k;
        te = k;
      } else if (mode === 2) {
        te = nextInt(3);
        tr = te + 1 + nextInt(4);
      } else if (mode === 3) {
        tr = nextInt(3);
        te = tr + 1 + nextInt(4);
      } else {
        tr = nextInt(5);
        te = nextInt(5);
        if (tr === 0 && te === 0) tr = 1;
      }
      const sourceId = `g${g}`;
      groups.push({ sourceId, trainCount: tr, testCount: te, totalCount: tr + te });
      origTest += te;
      total += tr + te;
      for (let i = 0; i < tr; i++) records.push({ sampleId: `r${seq++}`, sourceId, split: "train", rect: { x: 0, y: 0, width: 10, height: 10 } });
      for (let i = 0; i < te; i++) records.push({ sampleId: `r${seq++}`, sourceId, split: "test", rect: { x: 0, y: 0, width: 10, height: 10 } });
    }

    if (origTest === 0 || origTest === total) {
      records[0].split = origTest === 0 ? "test" : "train";
      const target = groups.find((item) => item.sourceId === records[0].sourceId);
      target.trainCount += origTest === 0 ? -1 : 1;
      target.testCount += origTest === 0 ? 1 : -1;
      origTest = origTest === 0 ? 1 : total - 1;
    }

    let bestMoves = Infinity;
    let bestDist = Infinity;
    const totalMasks = 1 << gCount;
    for (let mask = 1; mask < totalMasks - 1; mask++) {
      let moves = 0;
      let testRows = 0;
      for (let g = 0; g < gCount; g++) {
        if ((mask & (1 << g)) !== 0) {
          moves += groups[g].trainCount;
          testRows += groups[g].totalCount;
        } else {
          moves += groups[g].testCount;
        }
      }
      const dist = Math.abs(testRows - origTest);
      if (moves < bestMoves || (moves === bestMoves && dist < bestDist)) {
        bestMoves = moves;
        bestDist = dist;
      }
    }

    const repair = repairCustomSplit(records);
    assert.equal(repair.groupSplit.feasible, true, `trial ${trial}`);
    assert.equal(repair.groupSplit.report.sharedSourceTestCount, 0, `trial ${trial}`);
    assert.equal(repair.groupSplit.movedCount, bestMoves, `trial ${trial} mode ${mode}: movedCount`);
    assert.equal(
      Math.abs(repair.groupSplit.report.testCount - origTest),
      bestDist,
      `trial ${trial} mode ${mode}: testCount distance`,
    );
  }
});
