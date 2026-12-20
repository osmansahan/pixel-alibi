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
import { buildSplit, conditionById, TEST_COUNT, TRAIN_COUNT } from "./split.mjs";
import { histogram, predictAll } from "./predict.mjs";
import { createExperiment, createExperimentFromPixels } from "./experiment.mjs";
import { AUDIT_PROTOCOL_VERSION, ATTRIBUTION_CLASSES, runLeakageAudit } from "./audit.mjs";
import { loadRealSatelliteSources, REAL_SATELLITE_META } from "./real-satellite-data.mjs";
import { loadRealLandCoverSources } from "./models.mjs";
import { runSourceBootstrap } from "./stats.mjs";

export const EVIDENCE_SCHEMA_VERSION = 1;
export const EVIDENCE_V2_SCHEMA_VERSION = 2;
export const EVIDENCE_V3_SCHEMA_VERSION = 3;
export const SUPPORTED_SCHEMA_VERSIONS = Object.freeze([
  EVIDENCE_SCHEMA_VERSION,
  EVIDENCE_V2_SCHEMA_VERSION,
  EVIDENCE_V3_SCHEMA_VERSION,
]);
export const GENERATOR_VERSION = "1.0.0";
export const DEFAULT_MAX_BYTES = 2000000;

export const V3_DATASET_MODES = Object.freeze(["synthetic", "satellite", "custom"]);
export const V3_DATASET_IDS = Object.freeze({
  synthetic: "synthetic-192-v1",
  satellite: "eurosat-sentinel2-192-v1",
  custom: "custom-single-image-192-v1",
});
export const V3_LABEL_MODES = Object.freeze(["coin-flip", "eurosat-landcover"]);
export const V3_SYNTHETIC_QUANTIZER = "synthetic-uniform-64";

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
const TOP_LEVEL_KEYS_V3 = Object.freeze([
  ...TOP_LEVEL_KEYS_V2,
  "datasetMode",
  "datasetId",
  "datasetDigest",
  "quantizer",
  "labelMode",
  "modelId",
  "stats",
]);
const V3_STATS_KEYS = Object.freeze([
  "bootstrapReplicates",
  "bootstrapSeed",
  "dropCiLowPP",
  "dropCiHighPP",
]);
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

/**
 * Deterministic FNV-1a 32-bit digest over quantizer name and all 192 source
 * pixel arrays (each 200 quantized pixel bytes). Allows custom-image evidence
 * to verify the user's local image without embedding private image pixels.
 */
export function computeSourcesDigest(sourcesPixels, quantizer = "") {
  let hash = 0x811c9dc5;
  const header = `${quantizer}|`;
  for (let i = 0; i < header.length; i++) {
    hash ^= header.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  for (let s = 0; s < sourcesPixels.length; s++) {
    const px = sourcesPixels[s].pixels ?? sourcesPixels[s];
    for (let i = 0; i < px.length; i++) {
      hash ^= px[i] & 0xff;
      hash = Math.imul(hash, 0x01000193);
    }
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
  {
    forecast = null,
    actualChanged = null,
    audit = null,
    schemaVersion = null,
    datasetMode = null,
    labelMode = "coin-flip",
    modelId = "knn1",
    stats = null,
    sourcesPixels = null,
  } = {},
) {
  const version = schemaVersion ?? (audit ? EVIDENCE_V2_SCHEMA_VERSION : EVIDENCE_SCHEMA_VERSION);
  if (!SUPPORTED_SCHEMA_VERSIONS.includes(version)) {
    throw new EvidenceError(
      "schemaVersion",
      `unsupported schemaVersion: ${JSON.stringify(version)} (expected 1, 2 or 3)`,
    );
  }
  if (version === EVIDENCE_SCHEMA_VERSION && audit !== null) {
    throw new EvidenceError("audit", "audit requires schemaVersion 2 or 3");
  }
  if (result.flipTrainIndex !== null && audit !== null) {
    throw new EvidenceError("audit", "audit cannot be attached to a flipped run");
  }
  if (result.flipTrainIndex !== null && stats !== null) {
    throw new EvidenceError("stats", "stats cannot be attached to a flipped run");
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
  if (version >= EVIDENCE_V2_SCHEMA_VERSION) {
    payload.audit =
      result.flipTrainIndex === null ? serializeAudit(audit ?? runLeakageAudit(result)) : null;
  }
  if (version === EVIDENCE_V3_SCHEMA_VERSION) {
    const mode = datasetMode ?? experiment?.datasetId ?? "synthetic";
    if (!V3_DATASET_MODES.includes(mode)) {
      throw new EvidenceError("datasetMode", `unsupported datasetMode: ${JSON.stringify(mode)}`);
    }
    if (!V3_LABEL_MODES.includes(labelMode)) {
      throw new EvidenceError("labelMode", `unsupported labelMode: ${JSON.stringify(labelMode)}`);
    }
    if (labelMode === "eurosat-landcover" && mode !== "satellite") {
      throw new EvidenceError("labelMode", "eurosat-landcover labels apply only to satellite mode");
    }
    if (labelMode === "eurosat-landcover" && result.flipTrainIndex !== null) {
      throw new EvidenceError("flippedTrainIndex", "flipped runs are not supported in eurosat-landcover mode");
    }
    if (modelId !== "knn1") {
      throw new EvidenceError("modelId", `unsupported evidence modelId: ${JSON.stringify(modelId)} (expected "knn1")`);
    }
    const srcList = sourcesPixels ?? experiment?.sources;
    if (!srcList || srcList.length !== 192) {
      throw new EvidenceError("datasetDigest", "schema v3 requires all 192 source pixel arrays to compute datasetDigest");
    }
    const quantizer = mode === "synthetic" ? V3_SYNTHETIC_QUANTIZER : REAL_SATELLITE_META.quantizer;
    payload.datasetMode = mode;
    payload.datasetId = V3_DATASET_IDS[mode];
    payload.datasetDigest = computeSourcesDigest(srcList, quantizer);
    payload.quantizer = quantizer;
    payload.labelMode = labelMode;
    payload.modelId = modelId;
    payload.stats = stats
      ? {
          bootstrapReplicates: stats.bootstrapReplicates,
          bootstrapSeed: stats.bootstrapSeed,
          dropCiLowPP: stats.dropCiLowPP,
          dropCiHighPP: stats.dropCiHighPP,
        }
      : null;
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

function checkEntryArray(value, field, expectedLength, maxLabel = 1) {
  if (!Array.isArray(value) || value.length !== expectedLength) {
    fail(field, `${field} must be an array of ${expectedLength} entries`);
  }
  value.forEach((e, i) => {
    const at = `${field}[${i}]`;
    if (e == null || typeof e !== "object" || Array.isArray(e)) fail(at, `${at} must be an object`);
    checkInt(e.index, `${at}.index`, 0, expectedLength - 1);
    checkInt(e.sourceId, `${at}.sourceId`, 0, 191);
    checkInt(e.label, `${at}.label`, 0, maxLabel);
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

function validateAudit(audit, flippedTrainIndex, maxLabel = 1) {
  if (flippedTrainIndex !== null) {
    if (audit !== null) fail("audit", "audit must be null when a training label was flipped");
    return;
  }
  if (audit == null || typeof audit !== "object" || Array.isArray(audit)) {
    fail("audit", "audit must be an object for a clean baseline in schema v2/v3");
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
  checkNumberArray(audit.excludedPredictions, "audit.excludedPredictions", TEST_COUNT, maxLabel);
  checkNumberArray(audit.placeboIndices, "audit.placeboIndices", TEST_COUNT, TRAIN_COUNT - 1);
  checkNumberArray(audit.placeboNeighbours, "audit.placeboNeighbours", TEST_COUNT, TRAIN_COUNT - 1);
  checkNumberArray(audit.placeboPredictions, "audit.placeboPredictions", TEST_COUNT, maxLabel);
  checkAttributionArray(audit.attributions, "audit.attributions", TEST_COUNT);
}

function validateV3Stats(stats) {
  if (stats === null) return;
  if (typeof stats !== "object" || Array.isArray(stats)) {
    fail("stats", "stats must be an object or null");
  }
  rejectUnknownKeys(stats, V3_STATS_KEYS, "stats");
  checkInt(stats.bootstrapReplicates, "stats.bootstrapReplicates", 100, 5000);
  checkInt(stats.bootstrapSeed, "stats.bootstrapSeed", 0, 4294967295);
  for (const key of ["dropCiLowPP", "dropCiHighPP"]) {
    const v = stats[key];
    if (typeof v !== "number" || !Number.isFinite(v) || v < -100 || v > 100) {
      fail(`stats.${key}`, `stats.${key} must be a finite number in -100..100`);
    }
  }
  if (stats.dropCiLowPP > stats.dropCiHighPP) {
    fail("stats.dropCiLowPP", "stats.dropCiLowPP must be <= stats.dropCiHighPP");
  }
}

/** Structural validation. Throws EvidenceError naming the offending field. */
export function validateEvidence(ev) {
  if (ev == null || typeof ev !== "object" || Array.isArray(ev)) {
    fail("evidence", "evidence must be a JSON object");
  }
  if (!SUPPORTED_SCHEMA_VERSIONS.includes(ev.schemaVersion)) {
    fail(
      "schemaVersion",
      `unsupported schemaVersion: ${JSON.stringify(ev.schemaVersion)} (expected 1, 2 or 3)`,
    );
  }
  const isV3 = ev.schemaVersion === EVIDENCE_V3_SCHEMA_VERSION;
  const allowedKeys = isV3
    ? TOP_LEVEL_KEYS_V3
    : ev.schemaVersion === EVIDENCE_V2_SCHEMA_VERSION
      ? TOP_LEVEL_KEYS_V2
      : TOP_LEVEL_KEYS_V1;
  rejectUnknownKeys(ev, allowedKeys, "");

  let maxLabel = 1;
  if (isV3) {
    if (!V3_DATASET_MODES.includes(ev.datasetMode)) {
      fail("datasetMode", `unsupported datasetMode: ${JSON.stringify(ev.datasetMode)}`);
    }
    if (ev.datasetId !== V3_DATASET_IDS[ev.datasetMode]) {
      fail(
        "datasetId",
        `datasetId ${JSON.stringify(ev.datasetId)} does not match ${JSON.stringify(V3_DATASET_IDS[ev.datasetMode])}`,
      );
    }
    if (typeof ev.datasetDigest !== "string" || !/^[0-9a-f]{8}$/.test(ev.datasetDigest)) {
      fail("datasetDigest", "datasetDigest must be an 8-character lowercase hex string");
    }
    const expectedQuantizer =
      ev.datasetMode === "synthetic" ? V3_SYNTHETIC_QUANTIZER : REAL_SATELLITE_META.quantizer;
    if (typeof ev.quantizer !== "string" || ev.quantizer !== expectedQuantizer) {
      fail(
        "quantizer",
        `quantizer ${JSON.stringify(ev.quantizer)} does not match ${JSON.stringify(expectedQuantizer)}`,
      );
    }
    if (!V3_LABEL_MODES.includes(ev.labelMode)) {
      fail("labelMode", `unsupported labelMode: ${JSON.stringify(ev.labelMode)}`);
    }
    if (ev.labelMode === "eurosat-landcover" && ev.datasetMode !== "satellite") {
      fail("labelMode", "eurosat-landcover labels apply only to satellite mode");
    }
    if (ev.modelId !== "knn1") {
      fail("modelId", `unsupported modelId: ${JSON.stringify(ev.modelId)} (expected "knn1")`);
    }
    if (!Object.prototype.hasOwnProperty.call(ev, "stats")) {
      fail("stats", "stats must be present in schemaVersion 3 (an object or null)");
    }
    if (ev.flippedTrainIndex !== null && ev.stats !== null) {
      fail("stats", "stats must be null when a training label was flipped");
    }
    validateV3Stats(ev.stats);
    maxLabel = ev.labelMode === "eurosat-landcover" ? 9 : 1;
  }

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
  if (ev.flippedTrainIndex !== null) {
    if (isV3 && ev.labelMode === "eurosat-landcover") {
      fail("flippedTrainIndex", "flipped runs are not supported in eurosat-landcover mode");
    }
    checkInt(ev.flippedTrainIndex, "flippedTrainIndex", 0, TRAIN_COUNT - 1);
  }
  checkEntryArray(ev.train, "train", TRAIN_COUNT, maxLabel);
  checkEntryArray(ev.test, "test", TEST_COUNT, maxLabel);
  checkNumberArray(ev.neighbours, "neighbours", TEST_COUNT, TRAIN_COUNT - 1);
  checkNumberArray(ev.distances, "distances", TEST_COUNT, 1000000);
  checkNumberArray(ev.predictions, "predictions", TEST_COUNT, maxLabel);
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
  if (ev.schemaVersion >= EVIDENCE_V2_SCHEMA_VERSION) {
    if (!Object.prototype.hasOwnProperty.call(ev, "audit")) {
      fail("audit", "audit must be present in schemaVersion 2/3 (an object for clean baselines, or null when flipped)");
    }
    validateAudit(ev.audit, ev.flippedTrainIndex, maxLabel);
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

function buildEurosatLandCoverResult(conditionId, pixelSeed, labelRound) {
  const sources = loadRealLandCoverSources();
  const split = buildSplit(sources, conditionId);
  const trainLabels = split.train.map((e) => e.label);
  const trainHists = split.train.map((e) => histogram(e.pixels));
  const queryHists = split.test.map((e) => histogram(e.pixels));
  const predicted = predictAll(trainHists, trainLabels, queryHists);
  const neighbours = predicted.map((p) => p.trainIndex);
  const distances = predicted.map((p) => p.distance);
  const predictions = predicted.map((p) => p.prediction);
  const correct = predictions.map((p, i) => p === split.test[i].label);
  const sameSource = neighbours.map(
    (trainIndex, i) => split.train[trainIndex].sourceId === split.test[i].sourceId,
  );
  return {
    sources,
    result: Object.freeze({
      pixelSeed,
      labelRound,
      conditionId,
      condition: split.condition,
      flipTrainIndex: null,
      test: split.test,
      train: split.train,
      trainLabels: Object.freeze([...trainLabels]),
      neighbours: Object.freeze(neighbours),
      distances: Object.freeze(distances),
      predictions: Object.freeze(predictions),
      correct: Object.freeze(correct),
      correctCount: correct.reduce((n, c) => n + (c ? 1 : 0), 0),
      sameSource: Object.freeze(sameSource),
      sameSourceCount: sameSource.reduce((n, c) => n + (c ? 1 : 0), 0),
    }),
  };
}

/**
 * Recompute everything from the seeds (or bundled EuroSAT / supplied local
 * custom image for schema v3) and compare every field.
 * @returns {ok:true, summary} or {ok:false, field, ...detail} for the first mismatch.
 */
export function replayEvidence(ev, { customSources = null } = {}) {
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

  const isV3 = ev.schemaVersion === EVIDENCE_V3_SCHEMA_VERSION;
  let experiment = null;
  let result = null;
  if (isV3) {
    if (ev.datasetMode === "synthetic") {
      experiment = createExperiment({ pixelSeed: ev.pixelSeed, labelRound: ev.labelRound });
      const digest = computeSourcesDigest(experiment.sources, ev.quantizer);
      if (digest !== ev.datasetDigest) {
        return { ok: false, field: "datasetDigest", stored: ev.datasetDigest, recomputed: digest };
      }
      result = experiment.run(ev.conditionId, { flipTrainIndex: ev.flippedTrainIndex });
    } else if (ev.datasetMode === "satellite") {
      const satSources = loadRealSatelliteSources();
      const digest = computeSourcesDigest(satSources, ev.quantizer);
      if (digest !== ev.datasetDigest) {
        return { ok: false, field: "datasetDigest", stored: ev.datasetDigest, recomputed: digest };
      }
      if (ev.labelMode === "eurosat-landcover") {
        result = buildEurosatLandCoverResult(ev.conditionId, ev.pixelSeed, ev.labelRound).result;
      } else {
        experiment = createExperimentFromPixels({
          sourcesPixels: satSources,
          pixelSeed: ev.pixelSeed,
          labelRound: ev.labelRound,
          datasetId: "satellite",
        });
        result = experiment.run(ev.conditionId, { flipTrainIndex: ev.flippedTrainIndex });
      }
    } else if (ev.datasetMode === "custom") {
      if (!customSources) {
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
        return {
          ok: false,
          field: "customSources",
          needsCustomImage: true,
          expectedDigest: ev.datasetDigest,
          message: "Select the original local image to verify digest and replay custom-image evidence.",
        };
      }
      const digest = computeSourcesDigest(customSources, ev.quantizer);
      if (digest !== ev.datasetDigest) {
        return {
          ok: false,
          field: "datasetDigest",
          stored: ev.datasetDigest,
          recomputed: digest,
          message: "Selected image does not match the digest stored in this evidence file.",
        };
      }
      experiment = createExperimentFromPixels({
        sourcesPixels: customSources,
        pixelSeed: ev.pixelSeed,
        labelRound: ev.labelRound,
        datasetId: "custom",
      });
      result = experiment.run(ev.conditionId, { flipTrainIndex: ev.flippedTrainIndex });
    }
  } else {
    experiment = createExperiment({ pixelSeed: ev.pixelSeed, labelRound: ev.labelRound });
    result = experiment.run(ev.conditionId, { flipTrainIndex: ev.flippedTrainIndex });
  }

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
  if (ev.forecast !== null && experiment !== null) {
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
  let recomputedAuditObj = null;
  if (ev.schemaVersion >= EVIDENCE_V2_SCHEMA_VERSION && ev.audit !== null) {
    recomputedAuditObj = runLeakageAudit(result);
    const recomputedAudit = serializeAudit(recomputedAuditObj);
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

  let statsSummary = null;
  if (isV3 && ev.stats !== null) {
    const bootAudit = recomputedAuditObj ?? runLeakageAudit(result);
    const boot = runSourceBootstrap(result, bootAudit, {
      replicates: ev.stats.bootstrapReplicates,
      seed: ev.stats.bootstrapSeed,
    });
    if (ev.stats.dropCiLowPP !== boot.dropPP.ciLow) {
      return {
        ok: false,
        field: "stats.dropCiLowPP",
        stored: ev.stats.dropCiLowPP,
        recomputed: boot.dropPP.ciLow,
      };
    }
    if (ev.stats.dropCiHighPP !== boot.dropPP.ciHigh) {
      return {
        ok: false,
        field: "stats.dropCiHighPP",
        stored: ev.stats.dropCiHighPP,
        recomputed: boot.dropPP.ciHigh,
      };
    }
    statsSummary = {
      bootstrapReplicates: ev.stats.bootstrapReplicates,
      dropCiLowPP: boot.dropPP.ciLow,
      dropCiHighPP: boot.dropPP.ciHigh,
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
  if (isV3) {
    summary.datasetMode = ev.datasetMode;
    summary.labelMode = ev.labelMode;
    summary.modelId = ev.modelId;
    summary.datasetDigest = ev.datasetDigest;
    if (statsSummary) summary.statsSummary = statsSummary;
  }

  return { ok: true, summary };
}
