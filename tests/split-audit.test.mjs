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
