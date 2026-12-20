// Evidence files: a self-contained record of one experiment run that an
// independent replay can recompute from its seeds. Replay never trusts a
// stored score — it regenerates the sources, rebuilds the split, re-predicts
// and compares every field, reporting the first mismatch it finds.
//
// Schema v1 preserves the original baseline/flip format.
// Schema v2 adds the optional `audit` record for clean baselines (same-source
// exclusion vs deterministic placebo exclusion + per-tile attribution).
//
// A matching fingerprint + replay proves internal consistency only. It does
// not prove who produced the file.

import { labelSeedFor } from "./generate.mjs";
import { conditionById, TEST_COUNT, TRAIN_COUNT } from "./split.mjs";
import { createExperiment } from "./experiment.mjs";
import { AUDIT_PROTOCOL_VERSION, ATTRIBUTION_CLASSES, runLeakageAudit } from "./audit.mjs";

export const EVIDENCE_SCHEMA_VERSION = 1;
export const EVIDENCE_V2_SCHEMA_VERSION = 2;
export const SUPPORTED_SCHEMA_VERSIONS = Object.freeze([
  EVIDENCE_SCHEMA_VERSION,
  EVIDENCE_V2_SCHEMA_VERSION,
]);
export const GENERATOR_VERSION = "1.0.0";
export const DEFAULT_MAX_BYTES = 2000000;

// Exact key sets accepted by each schema. Anything else is rejected by name.
const TOP_LEVEL_KEYS_V1 = Object.freeze([
  "schemaVersion",
  "generatorVersion",
  "pixelSeed",
  "labelRound",
  "labelSeed",
  "conditionId",
  "flippedTrainIndex",
  "train",
  "test",
  "neighbours",
  "distances",
  "predictions",
  "correctCount",
  "sameSourceCount",
  "forecast",
  "actualChanged",
  "fingerprint",
]);
const TOP_LEVEL_KEYS_V2 = Object.freeze([...TOP_LEVEL_KEYS_V1, "audit"]);
const AUDIT_KEYS = Object.freeze([
  "protocolVersion",
  "baselineCorrect",
  "excludedCorrect",
  "placeboCorrect",
  "changedCount",
  "placeboChangedCount",
  "excludedIndices",
  "excludedNeighbours",
  "excludedDistances",
  "excludedPredictions",
  "placeboIndices",
  "placeboNeighbours",
  "placeboPredictions",
  "attributions",
]);
const ENTRY_KEYS = Object.freeze(["index", "sourceId", "rect", "label"]);
const RECT_KEYS = Object.freeze(["x", "y", "w", "h"]);

export class EvidenceError extends Error {
  constructor(field, message) {
    super(message);
    this.name = "EvidenceError";
    this.field = field;
  }
}

/** FNV-1a 32-bit fingerprint over a string, as 8 hex chars. Integrity check, not a signature. */
export function fnv1aHex(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** JSON stringify with recursively sorted object keys. */
export function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
}

function entryRecord(e) {
  return {
    index: e.index,
    sourceId: e.sourceId,
    rect: { x: e.rect.x, y: e.rect.y, w: e.rect.w, h: e.rect.h },
    label: e.label,
  };
}

/** Serialize a runLeakageAudit result into the strict schema-v2 audit block. */
export function serializeAudit(audit) {
  return {
    protocolVersion: audit.protocolVersion,
    baselineCorrect: audit.baselineCorrect,
    excludedCorrect: audit.excludedCorrect,
    placeboCorrect: audit.placeboCorrect,
    changedCount: audit.changedCount,
    placeboChangedCount: audit.placeboChangedCount,
    excludedIndices: audit.rows.map((r) => r.excludedIndex),
    excludedNeighbours: audit.rows.map((r) => r.excludedNeighbour),
    excludedDistances: audit.rows.map((r) => r.excludedDistance),
    excludedPredictions: audit.rows.map((r) => r.excludedPrediction),
    placeboIndices: audit.rows.map((r) => r.placeboIndex),
    placeboNeighbours: audit.rows.map((r) => r.placeboNeighbour),
    placeboPredictions: audit.rows.map((r) => r.placeboPrediction),
    attributions: audit.rows.map((r) => r.attribution),
  };
}

/**
 * Build the evidence object for a finished run.
 * Training labels recorded are the pre-flip labels; when a flip was applied
 * it is recorded separately as `flippedTrainIndex`.
 * Passing `audit` (or `schemaVersion: 2`) emits schema v2. Omitting both keeps
 * exact schema v1 output for backward compatibility.
 */
export function buildEvidence(
  experiment,
  result,
  { forecast = null, actualChanged = null, audit = null, schemaVersion = null } = {},
) {
  const version = schemaVersion ?? (audit ? EVIDENCE_V2_SCHEMA_VERSION : EVIDENCE_SCHEMA_VERSION);
  if (!SUPPORTED_SCHEMA_VERSIONS.includes(version)) {
    throw new EvidenceError(
      "schemaVersion",
      `unsupported schemaVersion: ${JSON.stringify(version)} (expected 1 or 2)`,
    );
  }
  if (version === EVIDENCE_SCHEMA_VERSION && audit !== null) {
    throw new EvidenceError("audit", "audit requires schemaVersion 2");
  }
  if (result.flipTrainIndex !== null && audit !== null) {
    throw new EvidenceError("audit", "audit cannot be attached to a flipped run");
  }

  const payload = {
    schemaVersion: version,
    generatorVersion: GENERATOR_VERSION,
    pixelSeed: result.pixelSeed,
    labelRound: result.labelRound,
    labelSeed: labelSeedFor(result.pixelSeed, result.labelRound),
    conditionId: result.conditionId,
    flippedTrainIndex: result.flipTrainIndex,
    train: result.train.map(entryRecord),
    test: result.test.map(entryRecord),
    neighbours: [...result.neighbours],
    distances: [...result.distances],
    predictions: [...result.predictions],
    correctCount: result.correctCount,
    sameSourceCount: result.sameSourceCount,
    forecast: forecast ? [...forecast] : null,
    actualChanged: actualChanged ? [...actualChanged] : null,
  };
  if (version === EVIDENCE_V2_SCHEMA_VERSION) {
    payload.audit =
      result.flipTrainIndex === null ? serializeAudit(audit ?? runLeakageAudit(result)) : null;
  }
  return Object.freeze({ ...payload, fingerprint: fnv1aHex(stableStringify(payload)) });
}

function fail(field, message) {
  throw new EvidenceError(field, message);
}

function checkInt(value, field, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) {
    fail(field, `${field} must be a whole number in ${min}..${max}`);
  }
}

function rejectUnknownKeys(obj, allowed, prefix) {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) {
      const field = prefix ? `${prefix}.${key}` : key;
      fail(field, `unexpected field "${field}"`);
    }
  }
}

function checkEntryArray(value, field, expectedLength) {
  if (!Array.isArray(value) || value.length !== expectedLength) {
    fail(field, `${field} must be an array of ${expectedLength} entries`);
  }
  value.forEach((e, i) => {
    const at = `${field}[${i}]`;
    if (e == null || typeof e !== "object" || Array.isArray(e)) fail(at, `${at} must be an object`);
    checkInt(e.index, `${at}.index`, 0, expectedLength - 1);
    checkInt(e.sourceId, `${at}.sourceId`, 0, 191);
    checkInt(e.label, `${at}.label`, 0, 1);
    if (e.rect == null || typeof e.rect !== "object" || Array.isArray(e.rect)) {
      fail(`${at}.rect`, `${at}.rect must be an object`);
    }
    rejectUnknownKeys(e, ENTRY_KEYS, at);
    rejectUnknownKeys(e.rect, RECT_KEYS, `${at}.rect`);
    for (const k of RECT_KEYS) checkInt(e.rect[k], `${at}.rect.${k}`, 0, 20);
  });
}

function checkNumberArray(value, field, expectedLength, max) {
  if (!Array.isArray(value) || value.length !== expectedLength) {
    fail(field, `${field} must be an array of ${expectedLength} numbers`);
  }
  value.forEach((v, i) => checkInt(v, `${field}[${i}]`, 0, max));
}

function checkNullableNumberArray(value, field, expectedLength, max) {
  if (!Array.isArray(value) || value.length !== expectedLength) {
    fail(field, `${field} must be an array of ${expectedLength} entries`);
  }
  value.forEach((v, i) => {
    if (v === null) return;
    checkInt(v, `${field}[${i}]`, 0, max);
  });
}

function checkAttributionArray(value, field, expectedLength) {
  if (!Array.isArray(value) || value.length !== expectedLength) {
    fail(field, `${field} must be an array of ${expectedLength} attribution classes`);
  }
  value.forEach((v, i) => {
    if (typeof v !== "string" || !ATTRIBUTION_CLASSES.includes(v)) {
      fail(`${field}[${i}]`, `${field}[${i}] must be one of: ${ATTRIBUTION_CLASSES.join(", ")}`);
    }
  });
}

function validateAudit(audit, flippedTrainIndex) {
  if (flippedTrainIndex !== null) {
    if (audit !== null) fail("audit", "audit must be null when a training label was flipped");
    return;
  }
  if (audit == null || typeof audit !== "object" || Array.isArray(audit)) {
    fail("audit", "audit must be an object for a clean baseline in schema v2");
  }
  rejectUnknownKeys(audit, AUDIT_KEYS, "audit");
  if (audit.protocolVersion !== AUDIT_PROTOCOL_VERSION) {
    fail(
      "audit.protocolVersion",
      `unsupported audit.protocolVersion: ${JSON.stringify(audit.protocolVersion)} (expected ${AUDIT_PROTOCOL_VERSION})`,
    );
  }
  checkInt(audit.baselineCorrect, "audit.baselineCorrect", 0, TEST_COUNT);
  checkInt(audit.excludedCorrect, "audit.excludedCorrect", 0, TEST_COUNT);
  checkInt(audit.placeboCorrect, "audit.placeboCorrect", 0, TEST_COUNT);
  checkInt(audit.changedCount, "audit.changedCount", 0, TEST_COUNT);
  checkInt(audit.placeboChangedCount, "audit.placeboChangedCount", 0, TEST_COUNT);
  checkNullableNumberArray(audit.excludedIndices, "audit.excludedIndices", TEST_COUNT, TRAIN_COUNT - 1);
  checkNumberArray(audit.excludedNeighbours, "audit.excludedNeighbours", TEST_COUNT, TRAIN_COUNT - 1);
  checkNumberArray(audit.excludedDistances, "audit.excludedDistances", TEST_COUNT, 1000000);
  checkNumberArray(audit.excludedPredictions, "audit.excludedPredictions", TEST_COUNT, 1);
  checkNumberArray(audit.placeboIndices, "audit.placeboIndices", TEST_COUNT, TRAIN_COUNT - 1);
  checkNumberArray(audit.placeboNeighbours, "audit.placeboNeighbours", TEST_COUNT, TRAIN_COUNT - 1);
  checkNumberArray(audit.placeboPredictions, "audit.placeboPredictions", TEST_COUNT, 1);
  checkAttributionArray(audit.attributions, "audit.attributions", TEST_COUNT);
}

/** Structural validation. Throws EvidenceError naming the offending field. */
export function validateEvidence(ev) {
  if (ev == null || typeof ev !== "object" || Array.isArray(ev)) {
    fail("evidence", "evidence must be a JSON object");
  }
  if (!SUPPORTED_SCHEMA_VERSIONS.includes(ev.schemaVersion)) {
    fail(
      "schemaVersion",
      `unsupported schemaVersion: ${JSON.stringify(ev.schemaVersion)} (expected 1 or 2)`,
    );
  }
  const allowedKeys =
    ev.schemaVersion === EVIDENCE_V2_SCHEMA_VERSION ? TOP_LEVEL_KEYS_V2 : TOP_LEVEL_KEYS_V1;
  rejectUnknownKeys(ev, allowedKeys, "");

  if (ev.generatorVersion !== GENERATOR_VERSION) {
    fail(
      "generatorVersion",
      `unsupported generatorVersion: ${JSON.stringify(ev.generatorVersion)} (expected ${JSON.stringify(GENERATOR_VERSION)})`,
    );
  }
  checkInt(ev.pixelSeed, "pixelSeed", 0, 4294967295);
  checkInt(ev.labelRound, "labelRound", 0, 100000);
  checkInt(ev.labelSeed, "labelSeed", 0, 4294967295);
  try {
    conditionById(ev.conditionId);
  } catch {
    fail("conditionId", `unknown conditionId: ${JSON.stringify(ev.conditionId)}`);
  }
  if (ev.flippedTrainIndex !== null) checkInt(ev.flippedTrainIndex, "flippedTrainIndex", 0, TRAIN_COUNT - 1);
  checkEntryArray(ev.train, "train", TRAIN_COUNT);
  checkEntryArray(ev.test, "test", TEST_COUNT);
  checkNumberArray(ev.neighbours, "neighbours", TEST_COUNT, TRAIN_COUNT - 1);
  checkNumberArray(ev.distances, "distances", TEST_COUNT, 1000000);
  checkNumberArray(ev.predictions, "predictions", TEST_COUNT, 1);
  checkInt(ev.correctCount, "correctCount", 0, TEST_COUNT);
  checkInt(ev.sameSourceCount, "sameSourceCount", 0, TEST_COUNT);
  if (typeof ev.fingerprint !== "string" || ev.fingerprint.length === 0) {
    fail("fingerprint", "fingerprint must be a non-empty string");
  }
  for (const field of ["forecast", "actualChanged"]) {
    if (!Object.prototype.hasOwnProperty.call(ev, field)) {
      fail(field, `${field} must be present (an array of test indices or null)`);
    }
    const v = ev[field];
    if (v === null) continue;
    if (!Array.isArray(v)) fail(field, `${field} must be an array or null`);
    v.forEach((n, i) => checkInt(n, `${field}[${i}]`, 0, TEST_COUNT - 1));
  }
  const hasForecast = ev.forecast !== null;
  const hasActual = ev.actualChanged !== null;
  if (hasForecast !== hasActual) {
    fail("forecast", "forecast and actualChanged must both be arrays or both be null");
  }
  if ((hasForecast || hasActual) && ev.flippedTrainIndex === null) {
    fail("forecast", "forecast/actualChanged present but no label was flipped");
  }
  if (ev.schemaVersion === EVIDENCE_V2_SCHEMA_VERSION) {
    if (!Object.prototype.hasOwnProperty.call(ev, "audit")) {
      fail("audit", "audit must be present in schemaVersion 2 (an object for clean baselines, or null when flipped)");
    }
    validateAudit(ev.audit, ev.flippedTrainIndex);
  }
  return ev;
}

/** Parse evidence JSON text with a size cap. Throws EvidenceError naming the field. */
export function parseEvidenceText(text, { maxBytes = DEFAULT_MAX_BYTES } = {}) {
  if (typeof text !== "string") fail("file", "evidence file could not be read as text");
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > maxBytes) {
    fail("file", `evidence file is ${bytes} bytes, exceeding the ${maxBytes}-byte limit`);
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    fail("json", `evidence is not valid JSON: ${err.message}`);
  }
  return validateEvidence(parsed);
}

function fingerprintOf(ev) {
  const { fingerprint, ...payload } = ev;
  return fnv1aHex(stableStringify(payload));
}

function firstArrayMismatch(stored, recomputed, field) {
  for (let i = 0; i < recomputed.length; i++) {
    if (stored[i] !== recomputed[i]) {
      return { ok: false, field, index: i, stored: stored[i], recomputed: recomputed[i] };
    }
  }
  return null;
}

function entriesMatch(stored, recomputed, field) {
  for (let i = 0; i < recomputed.length; i++) {
    const s = stored[i];
    const r = recomputed[i];
    const sameRect = s.rect.x === r.rect.x && s.rect.y === r.rect.y && s.rect.w === r.rect.w && s.rect.h === r.rect.h;
    if (s.index !== r.index || s.sourceId !== r.sourceId || s.label !== r.label || !sameRect) {
      return { ok: false, field: `${field}[${i}]`, index: i, stored: s, recomputed: entryRecord(r) };
    }
  }
  return null;
}

/**
 * Recompute everything from the seeds and compare.
 * @returns {ok:true, summary} or {ok:false, field, ...detail} for the first mismatch.
 */
export function replayEvidence(ev) {
  try {
    validateEvidence(ev);
  } catch (err) {
    if (err instanceof EvidenceError) return { ok: false, field: err.field, message: err.message };
    throw err;
  }

  // Recompute first so a tampered prediction or count is reported by its
  // own field and example index; the fingerprint catches anything else.
  const expectedLabelSeed = labelSeedFor(ev.pixelSeed, ev.labelRound);
  if (ev.labelSeed !== expectedLabelSeed) {
    return { ok: false, field: "labelSeed", stored: ev.labelSeed, recomputed: expectedLabelSeed };
  }

  const experiment = createExperiment({ pixelSeed: ev.pixelSeed, labelRound: ev.labelRound });
  const result = experiment.run(ev.conditionId, { flipTrainIndex: ev.flippedTrainIndex });

  const checks = [
    entriesMatch(ev.test, result.test, "test"),
    entriesMatch(ev.train, result.train, "train"),
    firstArrayMismatch(ev.neighbours, result.neighbours, "neighbours"),
    firstArrayMismatch(ev.distances, result.distances, "distances"),
    firstArrayMismatch(ev.predictions, result.predictions, "predictions"),
  ];
  for (const problem of checks) {
    if (problem) return problem;
  }

  if (ev.correctCount !== result.correctCount) {
    return { ok: false, field: "correctCount", stored: ev.correctCount, recomputed: result.correctCount };
  }
  if (ev.sameSourceCount !== result.sameSourceCount) {
    return { ok: false, field: "sameSourceCount", stored: ev.sameSourceCount, recomputed: result.sameSourceCount };
  }

  // Validation guarantees forecast and actualChanged are both arrays or both null,
  // and that they are present only when a training label was flipped.
  if (ev.forecast !== null) {
    const trial = experiment.flipTrial(ev.conditionId, ev.flippedTrainIndex);
    if (ev.forecast.length !== trial.forecast.length || ev.forecast.some((v, i) => v !== trial.forecast[i])) {
      return { ok: false, field: "forecast", stored: [...ev.forecast], recomputed: [...trial.forecast] };
    }
    if (
      ev.actualChanged.length !== trial.actualChanged.length ||
      ev.actualChanged.some((v, i) => v !== trial.actualChanged[i])
    ) {
      return { ok: false, field: "actualChanged", stored: [...ev.actualChanged], recomputed: [...trial.actualChanged] };
    }
  }

  let auditSummary = null;
  if (ev.schemaVersion === EVIDENCE_V2_SCHEMA_VERSION && ev.audit !== null) {
    const recomputedAudit = serializeAudit(runLeakageAudit(result));
    const scalarFields = [
      "protocolVersion",
      "baselineCorrect",
      "excludedCorrect",
      "placeboCorrect",
      "changedCount",
      "placeboChangedCount",
    ];
    for (const key of scalarFields) {
      if (ev.audit[key] !== recomputedAudit[key]) {
        return {
          ok: false,
          field: `audit.${key}`,
          stored: ev.audit[key],
          recomputed: recomputedAudit[key],
        };
      }
    }
    const arrayFields = [
      "excludedIndices",
      "excludedNeighbours",
      "excludedDistances",
      "excludedPredictions",
      "placeboIndices",
      "placeboNeighbours",
      "placeboPredictions",
      "attributions",
    ];
    for (const key of arrayFields) {
      const problem = firstArrayMismatch(ev.audit[key], recomputedAudit[key], `audit.${key}`);
      if (problem) return problem;
    }
    auditSummary = {
      baselineCorrect: recomputedAudit.baselineCorrect,
      excludedCorrect: recomputedAudit.excludedCorrect,
      placeboCorrect: recomputedAudit.placeboCorrect,
      changedCount: recomputedAudit.changedCount,
    };
  }

  const recomputedFingerprint = fingerprintOf(ev);
  if (recomputedFingerprint !== ev.fingerprint) {
    return {
      ok: false,
      field: "fingerprint",
      stored: ev.fingerprint,
      recomputed: recomputedFingerprint,
      message: "fingerprint does not match the file contents",
    };
  }

  const summary = {
    schemaVersion: ev.schemaVersion,
    pixelSeed: ev.pixelSeed,
    labelRound: ev.labelRound,
    conditionId: ev.conditionId,
    flippedTrainIndex: ev.flippedTrainIndex,
    correctCount: result.correctCount,
    sameSourceCount: result.sameSourceCount,
    total: TEST_COUNT,
  };
  if (auditSummary) summary.auditSummary = auditSummary;

  return { ok: true, summary };
}
