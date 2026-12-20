// Custom train/test split auditor for user-supplied crop-window lists.
// Accepts CSV or JSON describing {sample_id, source_id, split, x, y, width, height}
// and detects shared sources, exact overlapping pixel regions, and a clean
// source-grouped re-split suggestion.
//
// Honest caveat: finding shared sources or overlapping pixels identifies
// leakage *risk* — it does not by itself prove how much a model's score moved.

import { intersectionPixels, validateRect } from "./geometry.mjs";

export const SPLIT_AUDIT_MAX_BYTES = 500000;
export const SPLIT_AUDIT_MAX_ROWS = 2000;

export class SplitAuditError extends Error {
  constructor(field, message, line = null) {
    super(line !== null ? `Line ${line}: ${message}` : message);
    this.name = "SplitAuditError";
    this.field = field;
    this.line = line;
  }
}

export const SAMPLE_SPLITS = Object.freeze({
  leaky: [
    "sample_id,source_id,split,x,y,width,height",
    "s01,scene_01,train,0,0,100,100",
    "s02,scene_01,test,20,0,100,100",
    "s03,scene_02,train,0,0,100,100",
    "s04,scene_02,test,40,0,100,100",
    "s05,scene_03,train,10,10,100,100",
    "s06,scene_03,test,60,10,100,100",
    "s07,scene_04,train,0,0,100,100",
    "s08,scene_04,test,120,0,100,100",
    "s09,scene_05,train,0,0,100,100",
    "s10,scene_05,train,120,0,100,100",
    "s11,scene_06,train,0,0,100,100",
    "s12,scene_06,train,120,0,100,100",
    "s13,scene_07,test,0,0,100,100",
    "s14,scene_07,test,120,0,100,100",
    "s15,scene_08,test,0,0,100,100",
    "s16,scene_08,test,120,0,100,100",
  ].join("\n"),
  clean: [
    "sample_id,source_id,split,x,y,width,height",
    "c01,scene_01,train,0,0,100,100",
    "c02,scene_01,train,110,0,100,100",
    "c03,scene_02,train,0,0,100,100",
    "c04,scene_02,train,110,0,100,100",
    "c05,scene_03,train,0,0,100,100",
    "c06,scene_03,train,110,0,100,100",
    "c07,scene_04,train,0,0,100,100",
    "c08,scene_04,train,110,0,100,100",
    "c09,scene_05,test,0,0,100,100",
    "c10,scene_05,test,110,0,100,100",
    "c11,scene_06,test,0,0,100,100",
    "c12,scene_06,test,110,0,100,100",
    "c13,scene_07,test,0,0,100,100",
    "c14,scene_07,test,110,0,100,100",
    "c15,scene_08,test,0,0,100,100",
    "c16,scene_08,test,110,0,100,100",
  ].join("\n"),
});

const COLUMN_ALIASES = Object.freeze({
  sample_id: "sampleId",
  sampleid: "sampleId",
  source_id: "sourceId",
  sourceid: "sourceId",
  split: "split",
  x: "x",
  y: "y",
  width: "w",
  w: "w",
  height: "h",
  h: "h",
});

const REQUIRED_FIELDS = Object.freeze(["sampleId", "sourceId", "split", "x", "y", "w", "h"]);

function fail(field, message, line = null) {
  throw new SplitAuditError(field, message, line);
}

function parseIntField(raw, field, line) {
  const s = String(raw ?? "").trim();
  if (!/^-?\d+$/.test(s)) {
    fail(field, `${field} must be a whole number (got ${JSON.stringify(raw)})`, line);
  }
  const n = Number(s);
  if (!Number.isSafeInteger(n)) {
    fail(field, `${field} is out of safe integer range`, line);
  }
  return n;
}

function parseCsvLine(lineText) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < lineText.length; i++) {
    const ch = lineText[i];
    if (inQuotes) {
      if (ch === '"' && lineText[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (inQuotes) fail("csv", "unterminated quoted field");
  out.push(cur.trim());
  return out;
}

function normalizeRecord(raw, line, seenSampleIds) {
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) {
    fail("row", "each row must be an object", line);
  }
  const mapped = {};
  for (const [k, v] of Object.entries(raw)) {
    const canonical = COLUMN_ALIASES[k.trim().toLowerCase()];
    if (canonical) mapped[canonical] = v;
  }
  for (const req of REQUIRED_FIELDS) {
    if (mapped[req] === undefined || mapped[req] === null || String(mapped[req]).trim() === "") {
      fail(req, `missing required field "${req}"`, line);
    }
  }

  const sampleId = String(mapped.sampleId).trim();
  const sourceId = String(mapped.sourceId).trim();
  if (seenSampleIds.has(sampleId)) {
    fail("sample_id", `duplicate sample_id "${sampleId}"`, line);
  }
  seenSampleIds.add(sampleId);

  const split = String(mapped.split).trim().toLowerCase();
  if (split !== "train" && split !== "test") {
    fail("split", `split must be "train" or "test" (got ${JSON.stringify(mapped.split)})`, line);
  }

  let rect;
  try {
    rect = validateRect(
      {
        x: parseIntField(mapped.x, "x", line),
        y: parseIntField(mapped.y, "y", line),
        w: parseIntField(mapped.w, "width", line),
        h: parseIntField(mapped.h, "height", line),
      },
      "rect",
    );
  } catch (err) {
    if (err instanceof SplitAuditError) throw err;
    fail("rect", err.message, line);
  }

  return Object.freeze({ sampleId, sourceId, split, rect });
}

/**
 * Parse CSV or JSON text into validated normalized split records.
 */
export function parseSplitText(text, { maxBytes = SPLIT_AUDIT_MAX_BYTES, maxRows = SPLIT_AUDIT_MAX_ROWS } = {}) {
  if (typeof text !== "string") fail("input", "split data must be text");
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > maxBytes) {
    fail("input", `input is ${bytes} bytes, exceeding the ${maxBytes}-byte limit`);
  }
  const trimmed = text.trim();
  if (!trimmed) fail("input", "split input is empty");

  const seenSampleIds = new Set();
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      fail("json", `invalid JSON: ${err.message}`);
    }
    if (!Array.isArray(parsed)) {
      fail("json", "JSON input must be an array of crop-window objects");
    }
    if (parsed.length > maxRows) {
      fail("rows", `found ${parsed.length} rows, exceeding the ${maxRows}-row limit`);
    }
    if (parsed.length === 0) fail("rows", "split input contains no rows");
    return Object.freeze(parsed.map((row, idx) => normalizeRecord(row, idx + 1, seenSampleIds)));
  }

  const rawLines = trimmed.split(/\r?\n/);
  const nonEmpty = [];
  rawLines.forEach((lineText, idx) => {
    const clean = lineText.trim();
    if (clean) nonEmpty.push({ text: clean, lineNo: idx + 1 });
  });
  if (nonEmpty.length < 2) {
    fail("csv", "CSV needs a header row and at least one data row");
  }

  const headers = parseCsvLine(nonEmpty[0].text);
  const canonicalHeaders = headers.map((h) => COLUMN_ALIASES[h.toLowerCase()] ?? null);
  for (const req of REQUIRED_FIELDS) {
    if (!canonicalHeaders.includes(req)) {
      fail("header", `missing required CSV column "${req === "w" ? "width" : req === "h" ? "height" : req}"`, nonEmpty[0].lineNo);
    }
  }

  const dataRows = nonEmpty.slice(1);
  if (dataRows.length > maxRows) {
    fail("rows", `found ${dataRows.length} rows, exceeding the ${maxRows}-row limit`);
  }

  const records = dataRows.map(({ text: rowText, lineNo }) => {
    const cols = parseCsvLine(rowText);
    if (cols.length !== headers.length) {
      fail("csv", `expected ${headers.length} columns, found ${cols.length}`, lineNo);
    }
    const obj = {};
    headers.forEach((h, i) => {
      obj[h] = cols[i];
    });
    return normalizeRecord(obj, lineNo, seenSampleIds);
  });

  return Object.freeze(records);
}

function roundPct(n, d) {
  if (d === 0) return 0;
  return Math.round((n / d) * 10000) / 100;
}

/**
 * Audit a normalized split for source reuse and exact overlapping pixel regions.
 */
export function auditCustomSplit(records) {
  if (!Array.isArray(records) || records.length === 0) {
    fail("rows", "audit requires at least one record");
  }
  const trainRows = [];
  const testRows = [];
  const allSources = new Set();
  const trainBySource = new Map();

  for (const r of records) {
    allSources.add(r.sourceId);
    if (r.split === "train") {
      trainRows.push(r);
      if (!trainBySource.has(r.sourceId)) trainBySource.set(r.sourceId, []);
      trainBySource.get(r.sourceId).push(r);
    } else {
      testRows.push(r);
    }
  }

  if (trainRows.length === 0) fail("split", "split must include at least one train row");
  if (testRows.length === 0) fail("split", "split must include at least one test row");

  const sharedSourceSet = new Set();
  const overlappingPairs = [];
  let sharedSourceTestCount = 0;
  let overlappingTestCount = 0;
  let maxOverlapPct = 0;

  for (const t of testRows) {
    const matches = trainBySource.get(t.sourceId);
    if (!matches || matches.length === 0) continue;
    sharedSourceSet.add(t.sourceId);
    sharedSourceTestCount += 1;
    let testHasOverlap = false;
    const testArea = t.rect.w * t.rect.h;
    for (const tr of matches) {
      const sharedPixels = intersectionPixels(t.rect, tr.rect);
      if (sharedPixels > 0) {
        testHasOverlap = true;
        const overlapPct = roundPct(sharedPixels, testArea);
        if (overlapPct > maxOverlapPct) maxOverlapPct = overlapPct;
        overlappingPairs.push(
          Object.freeze({
            testSampleId: t.sampleId,
            trainSampleId: tr.sampleId,
            sourceId: t.sourceId,
            sharedPixels,
            testArea,
            overlapPct,
          }),
        );
      }
    }
    if (testHasOverlap) overlappingTestCount += 1;
  }

  overlappingPairs.sort(
    (a, b) =>
      b.overlapPct - a.overlapPct ||
      b.sharedPixels - a.sharedPixels ||
      a.testSampleId.localeCompare(b.testSampleId),
  );

  const unseenSourceTestCount = testRows.length - sharedSourceTestCount;
  return Object.freeze({
    totalSamples: records.length,
    trainCount: trainRows.length,
    testCount: testRows.length,
    uniqueSources: allSources.size,
    sharedSourceIds: Object.freeze([...sharedSourceSet].sort()),
    sharedSourceTestCount,
    overlappingTestCount,
    unseenSourceTestCount,
    sharedSourceRatePct: roundPct(sharedSourceTestCount, testRows.length),
    overlappingRatePct: roundPct(overlappingTestCount, testRows.length),
    maxOverlapPct,
    overlappingPairs: Object.freeze(overlappingPairs),
  });
}

/**
 * Suggest a deterministic source-grouped split keeping every sourceId entirely
 * in train or test while matching the original test ratio as closely as possible.
 */
export function suggestGroupSplit(records) {
  if (!Array.isArray(records) || records.length === 0) {
    fail("rows", "cannot suggest a group split for empty data");
  }
  const groups = new Map();
  let origTestCount = 0;
  for (const r of records) {
    if (r.split === "test") origTestCount += 1;
    if (!groups.has(r.sourceId)) groups.set(r.sourceId, []);
    groups.get(r.sourceId).push(r);
  }
  const ordered = [...groups.entries()].sort(
    (a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]),
  );
  if (ordered.length < 2) {
    fail("source_id", "at least two distinct source_id values are needed for a disjoint split");
  }

  const targetTest = Math.max(1, Math.min(records.length - 1, origTestCount || Math.round(records.length * 0.25)));
  const testSources = new Set();
  let assignedTest = 0;
  for (let i = 0; i < ordered.length; i++) {
    const [sourceId, items] = ordered[i];
    const remaining = ordered.length - i - 1;
    if (assignedTest === 0 && remaining === 0) {
      testSources.add(sourceId);
      assignedTest += items.length;
    } else if (testSources.size === ordered.length - 1) {
      // Reserve at least one source group for training.
      continue;
    } else if (assignedTest + items.length <= targetTest || (assignedTest === 0 && i === ordered.length - 2)) {
      testSources.add(sourceId);
      assignedTest += items.length;
    }
  }

  if (testSources.size === 0) {
    testSources.add(ordered[ordered.length - 1][0]);
  }
  if (testSources.size === ordered.length) {
    testSources.delete(ordered[0][0]);
  }

  return Object.freeze(
    records.map((r) =>
      Object.freeze({
        sampleId: r.sampleId,
        sourceId: r.sourceId,
        split: testSources.has(r.sourceId) ? "test" : "train",
        rect: Object.freeze({ ...r.rect }),
      }),
    ),
  );
}

function escapeCsvCell(value) {
  const s = String(value);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** Serialize normalized split records back to CSV. */
export function formatSplitCsv(records) {
  const lines = ["sample_id,source_id,split,x,y,width,height"];
  for (const r of records) {
    lines.push(
      [
        escapeCsvCell(r.sampleId),
        escapeCsvCell(r.sourceId),
        r.split,
        r.rect.x,
        r.rect.y,
        r.rect.w,
        r.rect.h,
      ].join(","),
    );
  }
  return lines.join("\n") + "\n";
}
