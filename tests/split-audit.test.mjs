import { test } from "node:test";
import assert from "node:assert/strict";
import {
  auditCustomSplit,
  formatSplitCsv,
  parseSplitText,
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
