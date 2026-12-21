// Live UI controller (all DOM nodes built via createElement/textContent, zero innerHTML).

import { createExperiment, createExperimentFromPixels } from "./experiment.mjs";
import { CONDITIONS } from "./split.mjs";
import {
  formatAuditCsv,
  runLabelRandomization,
  runLeakageAudit,
  summarizeAuditBatch,
} from "./audit.mjs";
import {
  createRealSatelliteExperiment,
  REAL_SATELLITE_META,
  runRealSatelliteBenchmark,
} from "./real-satellite.mjs";
import { sliceSingleImageIntoSources } from "./image-lab.mjs";
import {
  auditCustomSplit,
  formatSplitCsv,
  parseSplitText,
  repairCustomSplit,
  SAMPLE_SPLITS,
  SPLIT_AUDIT_MAX_BYTES,
} from "./split-audit.mjs";
import {
  buildEvidence,
  DEFAULT_MAX_BYTES,
  EVIDENCE_V3_SCHEMA_VERSION,
  parseEvidenceText,
  replayEvidence,
} from "./evidence.mjs";
import { createLabPanels } from "./lab-panels.mjs";
import {
  drawAuditChart,
  drawCrop,
  drawHistogram,
  drawOriginalSatellitePatch,
  drawRandomizationChart,
  drawSourceStrip,
} from "./charts.mjs";
import {
  affectedDisplay,
  ATTRIBUTION_CLASSES,
  ATTRIBUTION_META,
  buildExcludedInspectorView,
  buildInspectorModel,
  buildQuery,
  evidenceFilename,
  expectedAccuracy,
  firstLeakingTestIndex,
  formatClearedFlipNotice,
  formatCount,
  formatPercent,
  getActiveIntervention,
  heroCopyForRun,
  histogramChartModel,
  nextChangedTestIndex,
  normalizeStage,
  parseQuery,
  pickUnusedTrainRow,
  validateSeedInput,
  validateTrainRowInput,
} from "./ui.mjs";

const $ = (id) => document.getElementById(id);
const els = {
  brandHomeLink: $("brandHomeLink"),
  expDatasetSelect: $("expDatasetSelect"),
  expOverlapSelect: $("expOverlapSelect"),
  flowModeOverviewBtn: $("flowModeOverviewBtn"),
  flowModeFocusBtn: $("flowModeFocusBtn"),
  flowOverviewWrap: $("flowOverviewWrap"),
  flowFocusWrap: $("flowFocusWrap"),
  flowStageHint: $("flowStageHint"),
  focusSwipeArea: $("focusSwipeArea"),
  focusTrainCanvas: $("focusTrainCanvas"),
  focusTestCanvas: $("focusTestCanvas"),
  focusTrainRole: $("focusTrainRole"),
  focusTestRole: $("focusTestRole"),
  focusTrainTitle: $("focusTrainTitle"),
  focusTrainMeta: $("focusTrainMeta"),
  focusTestTitle: $("focusTestTitle"),
  focusTestMeta: $("focusTestMeta"),
  focusOverlapPill: $("focusOverlapPill"),
  focusOrigWrap: $("focusOrigWrap"),
  focusOrigCanvas: $("focusOrigCanvas"),
  focusOrigMeta: $("focusOrigMeta"),
  focusPrevBtn: $("focusPrevBtn"),
  focusNextBtn: $("focusNextBtn"),
  focusCounter: $("focusCounter"),
  focusInspectBtn: $("focusInspectBtn"),
  outcomeWhyBtn: $("outcomeWhyBtn"),
  outcomeEvidenceBtn: $("outcomeEvidenceBtn"),
  howItWorksLink: $("howItWorksLink"),
  backToExpBtn: $("backToExpBtn"),
  customImageDropZone: $("customImageDropZone"),
  customImageBtn: $("customImageBtn"),
  customImageInput: $("customImageInput"),
  customImageStatus: $("customImageStatus"),
  heroScoreLine: $("heroScoreLine"),
  heroQuestion: $("heroQuestion"),
  investigateBtn: $("investigateBtn"),
  chartLightbox: $("chartLightbox"),
  lightboxTitle: $("lightboxTitle"),
  lightboxCloseBtn: $("lightboxCloseBtn"),
  lightboxScroll: $("lightboxScroll"),
  lightboxCanvas: $("lightboxCanvas"),
  challengeAccA: $("challengeAccA"),
  challengeAccB: $("challengeAccB"),
  trustModelABtn: $("trustModelABtn"),
  trustModelBBtn: $("trustModelBBtn"),
  trustModelCBtn: $("trustModelCBtn"),
  trustNeitherBtn: $("trustNeitherBtn"),
  challengeReveal: $("challengeReveal"),
  challengeRevealText: $("challengeRevealText"),
  inspectModelABtn: $("inspectModelABtn"),
  inspectModelBBtn: $("inspectModelBBtn"),
  inspectModelCBtn: $("inspectModelCBtn"),
  resetChallengeBtn: $("resetChallengeBtn"),
  statAccuracy: $("statAccuracy"),
  statCorrect: $("statCorrect"),
  statSameSource: $("statSameSource"),
  statExpected: $("statExpected"),
  statExpectedDetail: $("statExpectedDetail"),
  statExcluded: $("statExcluded"),
  statExcludedDetail: $("statExcludedDetail"),
  statState: $("statState"),
  statMeta: $("statMeta"),
  statNotice: $("statNotice"),
  realVsSynthCard: $("realVsSynthCard"),
  realRoundCompare: $("realRoundCompare"),
  inspectRealZeroBtn: $("inspectRealZeroBtn"),
  realZeroOnlyBtn: $("realZeroOnlyBtn"),
  realVsSynthTableWrap: $("realVsSynthTableWrap"),
  auditPanel: $("auditPanel"),
  auditFlipNote: $("auditFlipNote"),
  auditBars: $("auditBars"),
  auditSummary: $("auditSummary"),
  inspectAffectedBtn: $("inspectAffectedBtn"),
  openAttributionBtn: $("openAttributionBtn"),
  conditionTabs: $("conditionTabs"),
  conditionNote: $("conditionNote"),
  seedForm: $("seedForm"),
  seedInput: $("seedInput"),
  seedError: $("seedError"),
  randomSeedBtn: $("randomSeedBtn"),
  redrawBtn: $("redrawBtn"),
  labelRoundNote: $("labelRoundNote"),
  gridViewTabs: $("gridViewTabs"),
  gridAttributionNote: $("gridAttributionNote"),
  testGrid: $("testGrid"),
  accuracyLegend: $("accuracyLegend"),
  attributionLegend: $("attributionLegend"),
  gotoForm: $("gotoForm"),
  gotoInput: $("gotoInput"),
  gotoError: $("gotoError"),
  compareBars: $("compareBars"),
  gridHeading: $("gridHeading"),
  inspectorPanel: $("inspectorPanel"),
  inspectorTitle: $("inspectorTitle"),
  inspectorExcludedBanner: $("inspectorExcludedBanner"),
  inspectorExcludedText: $("inspectorExcludedText"),
  inspectorRestoreBtn: $("inspectorRestoreBtn"),
  testCanvas: $("testCanvas"),
  trainCanvas: $("trainCanvas"),
  trainChip: $("trainChip"),
  testCaption: $("testCaption"),
  trainCaption: $("trainCaption"),
  origPatchBlock: $("origPatchBlock"),
  origPatchCanvas: $("origPatchCanvas"),
  origPatchCaption: $("origPatchCaption"),
  sourceCanvas: $("sourceCanvas"),
  sourceCaption: $("sourceCaption"),
  histCanvas: $("histCanvas"),
  histCaption: $("histCaption"),
  tileAuditList: $("tileAuditList"),
  toggleAltCropBtn: $("toggleAltCropBtn"),
  altCropPanel: $("altCropPanel"),
  altCanvas: $("altCanvas"),
  altCropCaption: $("altCropCaption"),
  factList: $("factList"),
  flipPreviewArea: $("flipPreviewArea"),
  flipPreviewBtn: $("flipPreviewBtn"),
  flipUnusedBtn: $("flipUnusedBtn"),
  flipRowForm: $("flipRowForm"),
  flipRowInput: $("flipRowInput"),
  flipRowError: $("flipRowError"),
  flipClearedNote: $("flipClearedNote"),
  flipForecast: $("flipForecast"),
  flipForecastText: $("flipForecastText"),
  flipApplyBtn: $("flipApplyBtn"),
  flipCancelBtn: $("flipCancelBtn"),
  flipResult: $("flipResult"),
  flipResultText: $("flipResultText"),
  undoFlipBtn: $("undoFlipBtn"),
  whyText: $("whyText"),
  runBatchBtn: $("runBatchBtn"),
  cancelBatchBtn: $("cancelBatchBtn"),
  exportCsvBtn: $("exportCsvBtn"),
  batchProgress: $("batchProgress"),
  batchStatus: $("batchStatus"),
  batchError: $("batchError"),
  auditChartCanvas: $("auditChartCanvas"),
  batchTableWrap: $("batchTableWrap"),
  runRandBtn: $("runRandBtn"),
  randSummary: $("randSummary"),
  randCanvas: $("randCanvas"),
  evidenceModeNote: $("evidenceModeNote"),
  evidenceSummaryBox: $("evidenceSummaryBox"),
  evidenceFlipPausedNote: $("evidenceFlipPausedNote"),
  exportBtn: $("exportBtn"),
  importBtn: $("importBtn"),
  tamperDemoBtn: $("tamperDemoBtn"),
  copyLinkBtn: $("copyLinkBtn"),
  copyLinkStatus: $("copyLinkStatus"),
  importInput: $("importInput"),
  importResult: $("importResult"),
  splitDropZone: $("splitDropZone"),
  auditResultsWrap: $("auditResultsWrap"),
  auditVerdictTitle: $("auditVerdictTitle"),
  manualCsvDetails: $("manualCsvDetails"),
  loadLeakySplitBtn: $("loadLeakySplitBtn"),
  loadCleanSplitBtn: $("loadCleanSplitBtn"),
  runSplitAuditBtn: $("runSplitAuditBtn"),
  uploadSplitBtn: $("uploadSplitBtn"),
  splitAuditFile: $("splitAuditFile"),
  splitAuditInput: $("splitAuditInput"),
  splitAuditError: $("splitAuditError"),
  splitAuditMetrics: $("splitAuditMetrics"),
  splitSourceBreakdown: $("splitSourceBreakdown"),
  splitAuditPairs: $("splitAuditPairs"),
  splitRepairPanel: $("splitRepairPanel"),
  splitRepairCards: $("splitRepairCards"),
  applyGroupSplitBtn: $("applyGroupSplitBtn"),
  downloadGroupSplitBtn: $("downloadGroupSplitBtn"),
  downloadLockedDropBtn: $("downloadLockedDropBtn"),
  nestedRepro: $("nestedRepro"),
  nestedRand: $("nestedRand"),
  nestedZeroTheory: $("nestedZeroTheory"),
  nestedStress: $("nestedStress"),
  nestedBootstrap: $("nestedBootstrap"),
  studySensitivity: $("studySensitivity"),
  auditPanelDetails: $("auditPanelDetails"),
  evidenceProtocolDetails: $("evidenceProtocolDetails"),
  method04: $("method-04"),
};

const state = {
  mode: "synthetic", // "synthetic" | "satellite" | "custom"
  stage: "experiment", // "experiment" | "evidence" | "audit" | "methodology" | "investigate"
  study: "random-labels", // "random-labels" | "zero-overlap" | "leaderboard" | "sensitivity"
  flowViewMode: typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 640px)").matches ? "focus" : "overview",
  flowViewModeExplicit: false,
  flowExcluded: false,
  conditionId: "overlap80",
  selectedTest: 0,
  gridView: "accuracy",
  showAltCrop: false,
  challengeChoice: null,
  randActive: false,
  flipTrainIndex: null,
  pendingTrainIndex: null,
  pendingForecast: null,
  flipOutcome: null,
  clearedFlipNotice: null,
};
let experiment = createExperiment({ pixelSeed: 1, labelRound: 0 });
let customSources = null;
let customImageName = null;
let customImageRev = 0;
let customImageLoadToken = 0;
let importFileToken = 0;
let splitAuditToken = 0;
let batchRunToken = 0;
const CUSTOM_IMAGE_MAX_BYTES = 25 * 1024 * 1024;
let baselineResult = null;
let baselineAudit = null;
let currentResult = null;
let latestRandResult = null;
let latestRandKey = "";
let latestRandElapsedMs = 0;
let latestRepair = null;
let cachedRealVsSynth = null;

// Cache clean baseline runs per (datasetId, pixelSeed, labelRound) so toggling
// views or switching conditions avoids recomputing all six conditions.
const baselineCache = new Map();
let cachedExpKey = "";

function ensureCacheKey() {
  const key = `${experiment.datasetId}:${experiment.pixelSeed}:${experiment.labelRound}`;
  if (key !== cachedExpKey) {
    baselineCache.clear();
    cachedExpKey = key;
  }
}

function getCachedBaseline(conditionId) {
  ensureCacheKey();
  if (!baselineCache.has(conditionId)) {
    baselineCache.set(conditionId, experiment.run(conditionId));
  }
  return baselineCache.get(conditionId);
}

let activeWorker = null;
let fallbackTimer = null;
let batchRunning = false;
let batchRows = [];
let latestBatchSummary = null;
let latestBatchRound = null;
let latestBatchTargetSeeds = 100;
let latestBatchStatusText = "";
let lastLightboxTrigger = null;
let isHydrating = true;

function formatStaleBatchStatus() {
  const completedSeeds =
    (latestBatchSummary && latestBatchSummary[0] && latestBatchSummary[0].seedCount) ||
    Math.floor(batchRows.length / CONDITIONS.length);
  const partial = completedSeeds > 0 && completedSeeds < latestBatchTargetSeeds ? "partial " : "";
  const seedLabel = `${completedSeeds}-seed`;
  return isCustomEmpty()
    ? `Showing ${partial}${seedLabel} synthetic results from label round ${latestBatchRound + 1} — active view is custom (no photo loaded yet). Re-run in Synthetic Lab to update.`
    : `Showing ${partial}${seedLabel} synthetic results from label round ${latestBatchRound + 1} — active view is ${state.mode} (round ${experiment.labelRound + 1}). Re-run to update.`;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function downloadBlob(content, mime, filename) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function clearSeedError() {
  els.seedError.hidden = true;
  els.seedError.textContent = "";
  els.seedInput.removeAttribute("aria-invalid");
}

function clearGotoError() {
  els.gotoError.hidden = true;
  els.gotoError.textContent = "";
  els.gotoInput.removeAttribute("aria-invalid");
}

function clearRowError() {
  els.flipRowError.hidden = true;
  els.flipRowError.textContent = "";
  els.flipRowInput.removeAttribute("aria-invalid");
}

function resetFlipRowForm() {
  els.flipRowInput.value = "1";
  clearRowError();
}

function clearFlipState({ reason = null } = {}) {
  const previousTrainIndex = state.flipTrainIndex;
  state.flipTrainIndex = null;
  state.pendingTrainIndex = null;
  state.pendingForecast = null;
  state.flipOutcome = null;
  state.clearedFlipNotice = reason ? formatClearedFlipNotice(previousTrainIndex, reason) : null;
  resetFlipRowForm();
}

function factRowNode(label, valueNodes) {
  const row = el("div", "fact");
  const dt = el("dt", "", label);
  const dd = el("dd");
  if (Array.isArray(valueNodes)) dd.append(...valueNodes);
  else if (typeof valueNodes === "string") dd.textContent = valueNodes;
  else dd.append(valueNodes);
  row.append(dt, dd);
  return row;
}

function isCustomEmpty() {
  return state.mode === "custom" && !customSources;
}

function clearCanvasToWhite(canvas) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.save();
  if (typeof ctx.setTransform === "function") ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
}

function renderModeChrome() {
  if (els.expDatasetSelect) els.expDatasetSelect.value = state.mode;
  if (els.expOverlapSelect) {
    els.expOverlapSelect.value = state.conditionId;
    els.expOverlapSelect.disabled = isCustomEmpty();
  }

  const isSynth = state.mode === "synthetic";
  const isCustom = state.mode === "custom";

  els.customImageDropZone.hidden = !isCustom;
  els.seedInput.disabled = !isSynth;
  els.randomSeedBtn.disabled = !isSynth;
  const applySeedBtn = els.seedForm.querySelector('button[type="submit"]');
  if (applySeedBtn) applySeedBtn.disabled = !isSynth;

  const emptyCustom = isCustom && !customSources;
  const flipDisabled = emptyCustom || state.flowExcluded;
  els.exportBtn.disabled = emptyCustom;
  els.tamperDemoBtn.disabled = emptyCustom;
  els.redrawBtn.disabled = emptyCustom;
  els.runRandBtn.disabled = emptyCustom;
  els.openAttributionBtn.disabled = emptyCustom;
  els.toggleAltCropBtn.disabled = emptyCustom;
  els.flipPreviewBtn.disabled = flipDisabled;
  els.flipUnusedBtn.disabled = flipDisabled;
  els.flipRowInput.disabled = flipDisabled;
  const flipRowSubmit = els.flipRowForm.querySelector('button[type="submit"]');
  if (flipRowSubmit) flipRowSubmit.disabled = flipDisabled;
  els.gotoInput.disabled = emptyCustom;
  const gotoSubmit = els.gotoForm.querySelector('button[type="submit"]');
  if (gotoSubmit) gotoSubmit.disabled = emptyCustom;
  els.resetChallengeBtn.disabled = emptyCustom;
  els.conditionTabs.querySelectorAll("button").forEach((btn) => {
    btn.disabled = emptyCustom;
  });
  els.gridViewTabs.querySelectorAll("button").forEach((btn) => {
    btn.disabled = emptyCustom;
  });
  els.evidenceModeNote.hidden = !isCustom;
  els.evidenceModeNote.textContent = isCustom
    ? "Custom-image Evidence V3 stores only a pixel digest (never your private photo bytes). Re-select the same local image when verifying."
    : "";
}

function renderFocusView() {
  const isFocus = state.flowViewMode === "focus";
  if (els.flowModeOverviewBtn) els.flowModeOverviewBtn.setAttribute("aria-pressed", String(!isFocus));
  if (els.flowModeFocusBtn) els.flowModeFocusBtn.setAttribute("aria-pressed", String(isFocus));
  if (els.flowOverviewWrap) els.flowOverviewWrap.hidden = isFocus;
  if (els.flowFocusWrap) els.flowFocusWrap.hidden = !isFocus;

  if (!isFocus) return;
  if (isCustomEmpty() || !baselineResult || !baselineAudit) {
    els.focusCounter.textContent = "—";
    els.focusTrainTitle.textContent = "Awaiting image";
    els.focusTestTitle.textContent = "Awaiting image";
    els.focusTrainMeta.textContent = "";
    els.focusTestMeta.textContent = "";
    els.focusOverlapPill.textContent = "—";
    els.focusOrigWrap.hidden = true;
    els.focusSwipeArea.classList.remove("has-orig");
    clearCanvasToWhite(els.focusTrainCanvas);
    clearCanvasToWhite(els.focusTestCanvas);
    els.focusPrevBtn.disabled = true;
    els.focusNextBtn.disabled = true;
    els.focusInspectBtn.disabled = true;
    return;
  }

  els.focusPrevBtn.disabled = false;
  els.focusNextBtn.disabled = false;
  els.focusInspectBtn.disabled = false;

  const auditRow = baselineAudit.rows[state.selectedTest];
  const showingExcl = Boolean(state.flowExcluded && auditRow);
  const activeResult = showingExcl ? baselineResult : (currentResult || baselineResult);
  const model = buildInspectorModel(activeResult, state.selectedTest);
  const activeTrainIdx = showingExcl ? auditRow.excludedNeighbour : model.chosenIndex;
  const activeTrain = activeResult.train[activeTrainIdx];
  const activeLabel = activeResult.trainLabels[activeTrainIdx];
  const sameSrc = activeTrain.sourceId === model.testEntry.sourceId;
  const sharedPx = sameSrc ? model.sharedPixelsWithChosen : 0;

  drawCrop(els.focusTrainCanvas, activeTrain.pixels, activeTrain.rgb || null);
  drawCrop(els.focusTestCanvas, model.testEntry.pixels, model.testEntry.rgb || null);

  let trainMetaSuffix = "";
  if (showingExcl && state.flipTrainIndex !== null) {
    trainMetaSuffix = " (clean baseline)";
  } else if (!showingExcl && state.flipTrainIndex === activeTrainIdx) {
    trainMetaSuffix = " (flipped by you)";
  }

  els.focusTrainRole.textContent =
    showingExcl && activeTrainIdx !== model.chosenIndex ? "NEW NEIGHBOUR" : "TRAIN";
  els.focusTrainTitle.textContent = `Crop #${activeTrainIdx + 1}`;
  els.focusTrainMeta.textContent = `Source #${activeTrain.sourceId + 1} · label ${activeLabel}${trainMetaSuffix}`;
  els.focusTestTitle.textContent = `Test #${state.selectedTest + 1}`;
  els.focusTestMeta.textContent = `Source #${model.testEntry.sourceId + 1} · label ${model.testLabel}`;

  els.focusOverlapPill.textContent = sameSrc
    ? `Same source · ${sharedPx} px shared`
    : "Different source";
  els.focusOverlapPill.classList.toggle("is-disjoint", !sameSrc);
  els.focusCounter.textContent = `${state.selectedTest + 1} / 64`;

  const showOrig = state.mode === "satellite";
  els.focusOrigWrap.hidden = !showOrig;
  els.focusSwipeArea.classList.toggle("has-orig", showOrig);
  if (showOrig) {
    const focusModel = { ...model, chosenEntry: activeTrain };
    drawOriginalSatellitePatch(
      els.focusOrigCanvas,
      model.testEntry.sourceId,
      focusModel,
      experiment.sources,
      () => renderFocusView(),
    );
    els.focusOrigMeta.textContent = model.testEntry.className
      ? `${model.testEntry.className} (64×64)`
      : "Original 64×64 patch";
  }
}

function renderRealVsSynth() {
  if (state.stage !== "evidence" || !els.nestedZeroTheory?.open) return;
  if (!cachedRealVsSynth) {
    const real = runRealSatelliteBenchmark({ labelSeed: 1, rounds: 1000 });
    const synthExp = createExperiment({ pixelSeed: 1, labelRound: 0 });
    const synthRows = CONDITIONS.map((c) => {
      const res = synthExp.run(c.id);
      const aud = runLeakageAudit(res);
      const rand = runLabelRandomization(res, aud, { rounds: 1000, startRound: 0 });
      return {
        conditionId: c.id,
        label: c.label,
        baselinePct: rand.origMeanPct,
        excludedPct: rand.exclMeanPct,
      };
    });
    cachedRealVsSynth = { real: real.rows, synth: synthRows };
  }

  const satExp = createRealSatelliteExperiment({ labelSeed: 1, labelRound: 0 });
  const sat0 = satExp.run("overlap0");
  const sat0Audit = runLeakageAudit(sat0);
  const singleBox = el("div", "round-compare-box");
  singleBox.append(
    el("span", "round-compare-label", "Sentinel-2 round 1 · 0% overlap (64 tiles)"),
    el(
      "strong",
      "round-compare-value",
      `Baseline ${formatPercent(sat0.correctCount, 64)} (${sat0.correctCount}/64) → Excluded ${formatPercent(sat0Audit.excludedCorrect, 64)} (${sat0Audit.excludedCorrect}/64)`,
    ),
    el("span", "round-compare-meta", `${sat0.sameSourceCount}/64 same-source neighbours despite zero shared pixels.`),
  );
  const real0 = cachedRealVsSynth.real.find((r) => r.conditionId === "overlap0");
  const meanBox = el("div", "round-compare-box round-compare-box-mean");
  meanBox.append(
    el("span", "round-compare-label", "1,000 coin-flip rounds mean · 0% overlap"),
    el(
      "strong",
      "round-compare-value",
      `Baseline ${real0.baselinePct}% → Excluded ${real0.excludedPct}%`,
    ),
    el(
      "span",
      "round-compare-meta",
      `Placebo ${real0.placeboPct}% · −${real0.dropPP.toFixed(2)} pp drop · neighbours stay identical across all 1,000 draws.`,
    ),
  );
  els.realRoundCompare.replaceChildren(singleBox, meanBox);

  const table = el("table", "live-table");
  const thead = el("thead");
  const hr = el("tr");
  for (const h of [
    "Condition",
    "Synthetic baseline",
    "Synthetic excluded",
    "Sentinel-2 baseline",
    "Sentinel-2 excluded",
    "Sentinel-2 placebo",
  ]) {
    hr.append(el("th", "", h));
  }
  thead.append(hr);
  const tbody = el("tbody");
  for (let i = 0; i < CONDITIONS.length; i++) {
    const s = cachedRealVsSynth.synth[i];
    const r = cachedRealVsSynth.real[i];
    const tr = el("tr", r.conditionId === "overlap0" ? "is-active-row" : "");
    tr.append(
      el("td", "", r.label),
      el("td", "", `${s.baselinePct}%`),
      el("td", "", `${s.excludedPct}%`),
      el("td", "", `${r.baselinePct}%`),
      el("td", "", `${r.excludedPct}%`),
      el("td", "", `${r.placeboPct}%`),
    );
    tbody.append(tr);
  }
  table.append(thead, tbody);
  els.realVsSynthTableWrap.replaceChildren(table);
}

function renderHero() {
  if (!currentResult || !baselineAudit) return;
  const heroSource = state.flowExcluded ? baselineResult : currentResult;
  const copy = heroCopyForRun(heroSource, baselineAudit, { mode: state.mode });
  els.heroScoreLine.textContent = copy.scoreLine;
  els.heroQuestion.textContent =
    state.flowExcluded && state.flipTrainIndex !== null
      ? `Label flip on train #${state.flipTrainIndex + 1} paused — showing clean-baseline exclusion.`
      : copy.questionLine;

  els.statAccuracy.textContent = formatPercent(currentResult.correctCount, 64);
  els.statCorrect.textContent =
    `${formatCount(currentResult.correctCount, 64)} correct` +
    (state.flipTrainIndex !== null
      ? ` after your flip (baseline ${baselineResult.correctCount} / 64)`
      : ` · Round ${experiment.labelRound + 1} (64 tiles)`);
  els.statSameSource.textContent = formatCount(currentResult.sameSourceCount, 64);
  els.statExcluded.textContent = formatPercent(baselineAudit.excludedCorrect, baselineAudit.total);
  els.statExcludedDetail.textContent =
    `${formatCount(baselineAudit.excludedCorrect, baselineAudit.total)} · -${baselineAudit.accuracyDropPP.toFixed(2)} pp · placebo ${formatCount(baselineAudit.placeboCorrect, baselineAudit.total)}` +
    (state.flipTrainIndex !== null ? " (baseline)" : "");

  els.statState.textContent = state.flowExcluded
    ? state.flipTrainIndex !== null
      ? `Same-source exclusion active (train #${state.flipTrainIndex + 1} flip paused)`
      : "Same-source exclusion active"
    : state.flipTrainIndex !== null
      ? `Flip applied: train #${state.flipTrainIndex + 1}`
      : "Clean baseline";
  const modeLabel =
    state.mode === "satellite"
      ? "Sentinel-2"
      : state.mode === "custom"
        ? "Custom image"
        : `Seed ${experiment.pixelSeed}`;
  els.statMeta.textContent =
    `${modeLabel} · Label round ${experiment.labelRound + 1} · ${currentResult.condition.label}`;
  els.statNotice.hidden = !state.clearedFlipNotice;
  els.statNotice.textContent = state.clearedFlipNotice ?? "";
}

function renderAuditPanel(audit) {
  const hasFlip = state.flipTrainIndex !== null;
  els.auditFlipNote.hidden = !hasFlip;
  els.auditFlipNote.textContent = hasFlip
    ? `A label flip is active on train #${state.flipTrainIndex + 1}. This counterfactual audit always evaluates the clean baseline so the two interventions are never mixed.`
    : "";

  const items = [
    { label: "Original evaluation (128 training rows)", count: audit.baselineCorrect, cls: "audit-bar-baseline" },
    { label: "Remove unrelated example (placebo)", count: audit.placeboCorrect, cls: "audit-bar-placebo" },
    { label: "Remove same-source example", count: audit.excludedCorrect, cls: "audit-bar-excluded" },
  ];

  const rows = items.map((item) => {
    const pct = (item.count / audit.total) * 100;
    const row = el("div", "audit-row");
    const top = el("div", "audit-row-top");
    top.append(
      el("span", "", item.label),
      el("span", "", `${formatPercent(item.count, audit.total)} (${item.count} / ${audit.total})`),
    );
    const track = el("div", "audit-bar-track");
    track.setAttribute("aria-hidden", "true");
    const fill = el("div", `audit-bar-fill ${item.cls}`);
    fill.style.width = `${pct}%`;
    track.append(fill);
    row.append(top, track);
    return row;
  });
  els.auditBars.replaceChildren(...rows);

  const dropSign = audit.accuracyDropPP >= 0 ? `-${audit.accuracyDropPP.toFixed(2)}` : `+${Math.abs(audit.accuracyDropPP).toFixed(2)}`;
  els.auditSummary.textContent =
    audit.changedCount === 0
      ? `0 of ${audit.total} predictions changed when excluding same-source rows (0.00 pp change).`
      : `${audit.changedCount} of ${audit.total} predictions changed (${dropSign} pp). Placebo changed ${audit.placeboChangedCount} of ${audit.total}.`;

  els.inspectAffectedBtn.disabled = audit.changedCount === 0;
  els.inspectAffectedBtn.textContent =
    audit.changedCount === 0
      ? "No predictions changed (0)"
      : `Inspect affected predictions (${audit.changedCount})`;
}

function renderTileAudit(audit) {
  const row = audit.rows[state.selectedTest];
  const meta = ATTRIBUTION_META[row.attribution];
  const exclText =
    row.excludedIndex === null
      ? "None (unseen control)"
      : `Train #${row.excludedIndex + 1} removed → train #${row.excludedNeighbour + 1} (d=${row.excludedDistance})`;

  const attrBadge = el("span", "attr-badge-sample", meta.badge);
  attrBadge.style.background = meta.color;
  attrBadge.setAttribute("aria-hidden", "true");

  const nodes = [
    factRowNode("Original neighbour", `Train #${row.originalNeighbour + 1} (d=${row.originalDistance})`),
    factRowNode("Alternative after exclusion", exclText),
    factRowNode("Original → excluded prediction", `${row.originalPrediction} → ${row.excludedPrediction}`),
    factRowNode(
      "Changed after exclusion?",
      el("span", row.changed ? "val-changed" : "", row.changed ? "Yes" : "No"),
    ),
    factRowNode("Attribution class", [attrBadge, document.createTextNode(` ${meta.shortLabel}`)]),
    factRowNode(
      "Placebo exclusion",
      `Train #${row.placeboIndex + 1} removed → ${row.placeboChanged ? "changed" : "unchanged"}`,
    ),
  ];
  els.tileAuditList.replaceChildren(...nodes);

  const altEntry = baselineResult.train[row.excludedNeighbour];
  els.toggleAltCropBtn.setAttribute("aria-expanded", String(state.showAltCrop));
  els.toggleAltCropBtn.textContent = state.showAltCrop ? "Hide alternative crop" : "Show alternative crop";
  els.altCropPanel.hidden = !state.showAltCrop;
  if (state.showAltCrop && altEntry) {
    drawCrop(els.altCanvas, altEntry.pixels, altEntry.rgb || null);
    let note;
    if (row.excludedIndex === null) {
      note = " (same as original — no same-source row exists)";
    } else if (row.excludedNeighbour === row.originalNeighbour) {
      note = " (same as original — the excluded same-source row was not the nearest neighbour)";
    } else {
      const deltaD = row.excludedDistance - row.originalDistance;
      note = ` (Δd = ${deltaD >= 0 ? "+" : ""}${deltaD} vs original neighbour)`;
    }
    els.altCropCaption.textContent =
      `Train #${altEntry.index + 1} · source #${altEntry.sourceId + 1} · label ${baselineResult.trainLabels[altEntry.index]} · distance ${row.excludedDistance}${note}`;
  }
}

function sourceTagForEntry(entry) {
  if (entry.filename && entry.className) return ` · ${entry.filename} (${entry.className})`;
  if (entry.regionLabel) return ` · ${entry.regionLabel}`;
  return "";
}

function renderInspector() {
  if (!currentResult || !baselineAudit) return;
  const baseModel = buildInspectorModel(currentResult, state.selectedTest);
  const auditRow = baselineAudit.rows[state.selectedTest];
  const showingExcl = Boolean(state.flowExcluded && auditRow);

  if (showingExcl) {
    const excl = buildExcludedInspectorView(baselineResult, auditRow, state.selectedTest);
    const t = excl.testIndex + 1;
    if (els.inspectorExcludedBanner && els.inspectorExcludedText) {
      els.inspectorExcludedBanner.hidden = false;
      els.inspectorExcludedText.textContent =
        excl.removedIndex === null
          ? "Leakage removal active (Unseen sources: no same-source rows exist — predictions unchanged)."
          : `Leakage removed: same-source train #${excl.removedIndex + 1} excluded → nearest remaining neighbour is train #${excl.chosenIndex + 1}.`;
    }
    els.inspectorTitle.textContent =
      `Tile #${t} — after removing leakage, the model ${excl.unchangedNeighbour ? "still " : ""}copied train #${excl.chosenIndex + 1}`;
    if (els.trainChip) {
      els.trainChip.textContent = excl.unchangedNeighbour ? "TRAIN" : "NEW NEIGHBOUR";
      els.trainChip.classList.toggle("chip-train-excluded", !excl.unchangedNeighbour);
    }
    drawCrop(els.testCanvas, excl.testEntry.pixels, excl.testEntry.rgb || null);
    drawCrop(els.trainCanvas, excl.chosenEntry.pixels, excl.chosenEntry.rgb || null);
    els.testCaption.textContent =
      `Tile #${t} · source #${excl.testEntry.sourceId + 1} · true label ${excl.testLabel}${sourceTagForEntry(excl.testEntry)}`;
    els.trainCaption.textContent =
      `Train #${excl.chosenIndex + 1} · source #${excl.chosenEntry.sourceId + 1} · label ${excl.chosenLabel}${sourceTagForEntry(excl.chosenEntry)}`;

    const showOrig = state.mode === "satellite";
    if (els.origPatchBlock && els.origPatchCanvas) {
      els.origPatchBlock.hidden = !showOrig;
      if (showOrig) {
        drawOriginalSatellitePatch(
          els.origPatchCanvas,
          excl.testEntry.sourceId,
          excl,
          experiment.sources,
          () => renderInspector(),
        );
        els.origPatchCaption.textContent = excl.sameSourceChosen
          ? `Authentic 64×64 EuroSAT patch (${excl.testEntry.filename || "Sentinel-2"}). Blue = test crop, red = remaining training crop.`
          : `Authentic 64×64 EuroSAT patch (${excl.testEntry.filename || "Sentinel-2"}). Bright band marks the centered 64×32 strip downsampled to 20×10. Blue = test crop; the remaining training crop comes from a different source patch.`;
      }
    }

    drawSourceStrip(els.sourceCanvas, experiment.sources, excl);

    const histModel = histogramChartModel(excl.testEntry.pixels, excl.chosenEntry.pixels);
    drawHistogram(els.histCanvas, histModel);
    els.histCaption.textContent =
      `64 colour bins (0–63) · blue = test tile, red = remaining train crop · squared Euclidean distance = ${excl.distance}`;

    renderTileAudit(baselineAudit);

    els.sourceCaption.textContent = excl.sameSourceChosen
      ? `Same source image after exclusion. Blue outline = test window, red outline = remaining training window, hatched = ${excl.sharedPixelsWithChosen} shared pixels.`
      : excl.removedIndex !== null
        ? `After excluding same-source train #${excl.removedIndex + 1}, the nearest remaining crop comes from a different source image, sharing 0 pixels.`
        : `Unseen source images: no same-source training crop exists to exclude, so the chosen neighbour comes from a different source image (0 shared pixels).`;

    const factNodes = [
      factRowNode("True label (scoring only)", `${excl.testLabel}`),
      factRowNode("Prediction (after exclusion)", `${excl.prediction}`),
      factRowNode(
        "Result (after exclusion)",
        el("span", excl.correct ? "val-ok" : "val-bad", excl.correct ? "✓ Correct" : "✗ Wrong"),
      ),
      factRowNode("Nearest remaining crop", `Train #${excl.chosenIndex + 1} (source #${excl.chosenEntry.sourceId + 1})`),
      factRowNode("That crop’s label", `${excl.chosenLabel}`),
      factRowNode("Squared histogram distance", `${excl.distance}`),
      factRowNode(
        "Removed same-source crop",
        excl.removedIndex === null
          ? "None (unseen control)"
          : `Train #${excl.removedIndex + 1} (original neighbour #${excl.originalNeighbour + 1})`,
      ),
      factRowNode(
        "Baseline → excluded prediction",
        `${excl.originalPrediction} → ${excl.prediction}${excl.changed ? " (changed)" : " (unchanged)"}`,
      ),
      factRowNode(
        "Same source as the tile?",
        excl.sameSourceChosen ? `Yes — source #${excl.testEntry.sourceId + 1}` : "No — different source",
      ),
      factRowNode("Pixels shared with remaining crop", `${excl.sharedPixelsWithChosen} / 100`),
    ];
    if (excl.testEntry.filename && excl.testEntry.className) {
      factNodes.push(
        factRowNode("Test patch (provenance only)", `${excl.testEntry.filename} · ${excl.testEntry.className}`),
      );
    }
    els.factList.replaceChildren(...factNodes);

    renderFlipArea(excl);
    renderWhy();
    return;
  }

  if (els.inspectorExcludedBanner) els.inspectorExcludedBanner.hidden = true;
  if (els.trainChip) {
    els.trainChip.textContent = "TRAIN";
    els.trainChip.classList.remove("chip-train-excluded");
  }

  const model = baseModel;
  const t = model.testIndex + 1;
  els.inspectorTitle.textContent =
    `Tile #${t} — the model copied train #${model.chosenIndex + 1}`;
  drawCrop(els.testCanvas, model.testEntry.pixels, model.testEntry.rgb || null);
  drawCrop(els.trainCanvas, model.chosenEntry.pixels, model.chosenEntry.rgb || null);
  els.testCaption.textContent =
    `Tile #${t} · source #${model.testEntry.sourceId + 1} · true label ${model.testLabel}${sourceTagForEntry(model.testEntry)}`;
  els.trainCaption.textContent =
    `Train #${model.chosenIndex + 1} · source #${model.chosenEntry.sourceId + 1} · label ${model.chosenLabel}` +
    (model.chosenLabelFlipped ? " (flipped by you)" : "") +
    sourceTagForEntry(model.chosenEntry);

  const showOrig = state.mode === "satellite";
  if (els.origPatchBlock && els.origPatchCanvas) {
    els.origPatchBlock.hidden = !showOrig;
    if (showOrig) {
      drawOriginalSatellitePatch(
        els.origPatchCanvas,
        model.testEntry.sourceId,
        model,
        experiment.sources,
        () => renderInspector(),
      );
      els.origPatchCaption.textContent =
        `Authentic 64×64 EuroSAT patch (${model.testEntry.filename || "Sentinel-2"}). Bright band marks the centered 64×32 strip downsampled to 20×10 for the model. Blue = test crop, red = train crop.`;
    }
  }

  drawSourceStrip(els.sourceCanvas, experiment.sources, model);

  const histModel = histogramChartModel(model.testEntry.pixels, model.chosenEntry.pixels);
  drawHistogram(els.histCanvas, histModel);
  els.histCaption.textContent =
    `64 colour bins (0–63) · blue = test tile, red = chosen train crop · squared Euclidean distance = ${histModel.distance}`;

  renderTileAudit(baselineAudit);

  els.sourceCaption.textContent = model.sameSourceChosen
    ? `One source image. Blue outline = test window, red outline = chosen training window, hatched = ${model.sharedPixelsWithChosen} shared pixels.`
    : model.designedEntry
      ? `The chosen training crop comes from a different source image, so they share 0 pixels. The crop designed for this tile was train #${model.designedIndex + 1} — the model did not choose it.`
      : `The chosen training crop comes from a different source image, so they share 0 pixels. In Unseen source images every training crop comes from a new source.`;

  const labelNodes = [document.createTextNode(`${model.chosenLabel}`)];
  if (model.chosenLabelFlipped) {
    labelNodes.push(document.createTextNode(" "), el("span", "val-flipped", "(your flip)"));
  }

  const factNodes = [
    factRowNode("True label (scoring only)", `${model.testLabel}`),
    factRowNode("Model prediction", `${model.prediction}`),
    factRowNode(
      "Result",
      el("span", model.correct ? "val-ok" : "val-bad", model.correct ? "✓ Correct" : "✗ Wrong"),
    ),
    factRowNode("Nearest training crop", `Train #${model.chosenIndex + 1} (source #${model.chosenEntry.sourceId + 1})`),
    factRowNode("That crop’s label", labelNodes),
    factRowNode("Squared histogram distance", `${model.distance}`),
    factRowNode(
      "Same source as the tile?",
      model.sameSourceChosen ? `Yes — source #${model.testEntry.sourceId + 1}` : "No — different source",
    ),
    factRowNode("Pixels shared with chosen crop", `${model.sharedPixelsWithChosen} / 100`),
    model.designedEntry
      ? factRowNode("Designed pair for this tile", `Train #${model.designedIndex + 1} (${model.sharedPixelsWithDesigned} / 100 shared)`)
      : factRowNode("Designed pair for this tile", "None — unseen control"),
    model.designedEntry
      ? factRowNode("Did the model choose the designed pair?", model.designedIsChosen ? "Yes" : "No")
      : factRowNode("Did the model choose the designed pair?", "—"),
  ];
  if (model.testEntry.filename && model.testEntry.className) {
    factNodes.push(
      factRowNode("Test patch (provenance only)", `${model.testEntry.filename} · ${model.testEntry.className}`),
    );
  }
  els.factList.replaceChildren(...factNodes);

  renderFlipArea(model);
  renderWhy();
}

function renderWhy() {
  if (!baselineResult) return;
  const same = baselineResult.sameSourceCount;
  const correct = baselineResult.correctCount;
  const otherTotal = 64 - same;
  const otherCorrect = correct - same;
  const expected = expectedAccuracy(same, 64);
  const expectedPct = `${Math.round(expected * 10000) / 100}%`;
  els.statExpected.textContent = expectedPct;
  els.statExpectedDetail.textContent = `Expected (0.5 + 0.5q, q=${same}/64):`;

  els.whyText.replaceChildren(
    document.createTextNode("In the clean baseline, "),
    el("strong", "", `${same} of 64`),
    document.createTextNode(
      ` predictions retrieved a training crop from the tile’s own source image. Both crops inherit the same coin-flip label from that source, so those ${same} are correct by construction. The other ${otherTotal} split `,
    ),
    el("strong", "", `${otherCorrect} / ${otherTotal}`),
    document.createTextNode(
      " — chance. Equivalently: if neighbour choice is label-blind, expected accuracy is 0.5 + 0.5 q = ",
    ),
    el("strong", "", expectedPct),
    document.createTextNode(" here, against "),
    el("strong", "", `${correct} / 64`),
    document.createTextNode(
      " measured. " +
        (state.flipTrainIndex !== null
          ? "Your flip is excluded from this decomposition, since it changes copied answers, not neighbour choices."
          : "Flip the chosen training label above and watch which of these predictions change."),
    ),
  );
}

function tilesText(zeroBased) {
  const display = affectedDisplay(zeroBased);
  if (display.count === 0) return "no predictions";
  return `${display.count} prediction${display.count === 1 ? "" : "s"} (tile${display.count === 1 ? "" : "s"} ${display.oneBased.join(", ")})`;
}

function renderFlipArea(model) {
  if (state.flowExcluded) {
    els.flipClearedNote.hidden = false;
    els.flipClearedNote.textContent =
      "Leakage removal is active. Select 'Restore baseline' above to forecast a single-label flip on the baseline.";
    els.flipPreviewArea.hidden = false;
    els.flipResult.hidden = true;
    els.flipForecast.hidden = true;
    els.flipPreviewBtn.textContent = "Forecast the flip (baseline only)";
    return;
  }
  const applied = state.flipTrainIndex !== null;
  const clearedNote = !applied ? state.clearedFlipNotice : null;
  els.flipClearedNote.hidden = !clearedNote;
  els.flipClearedNote.textContent = clearedNote ?? "";
  els.flipPreviewArea.hidden = applied;
  els.flipResult.hidden = !applied;
  els.flipForecast.hidden = applied || state.pendingForecast === null;

  if (!applied) {
    els.flipPreviewBtn.textContent = `Forecast: flip train #${model.chosenIndex + 1} label`;
    if (state.pendingForecast !== null) {
      const tn = state.pendingTrainIndex + 1;
      const body =
        state.pendingForecast.length === 0
          ? ` no prediction depends on train #${tn}. Applying the flip should change nothing.`
          : ` train #${tn} is the chosen neighbour for ${tilesText(state.pendingForecast)}. Flipping its label should change exactly those predictions.`;
      els.flipForecastText.replaceChildren(el("strong", "", "Forecast:"), document.createTextNode(body));
    }
  } else if (state.flipOutcome) {
    const o = state.flipOutcome;
    const badge = el(
      "span",
      o.matches ? "match-badge" : "match-badge match-badge-bad",
      o.matches ? "Forecast = reality ✓" : "Mismatch!",
    );
    els.flipResultText.replaceChildren(
      el("strong", "", "Applied:"),
      document.createTextNode(
        ` train #${o.trainIndex + 1} flipped. Forecast said ${tilesText(o.forecast)}; the recomputation changed ${tilesText(o.actualChanged)}.`,
      ),
      badge,
      document.createElement("br"),
      document.createTextNode("Neighbour choices and distances did not move — only the copied answers did."),
    );
  }
}

function highlightAffected() {
  const affected = new Set();
  if (state.flipOutcome) state.flipOutcome.forecast.forEach((i) => affected.add(i));
  else if (state.pendingForecast) state.pendingForecast.forEach((i) => affected.add(i));
  els.testGrid.querySelectorAll(".tile").forEach((tile) => {
    tile.classList.toggle("affected", affected.has(Number(tile.dataset.index)));
  });
}

function renderLegends() {
  const isAttr = state.gridView === "attribution";
  els.accuracyLegend.hidden = isAttr;
  els.attributionLegend.hidden = !isAttr;
  els.gridAttributionNote.hidden = !(isAttr && state.flipTrainIndex !== null);
  if (isAttr && state.flipTrainIndex !== null) {
    els.gridAttributionNote.textContent =
      `Showing clean-baseline attribution (your label flip on train #${state.flipTrainIndex + 1} is hidden in this view).`;
  }
  if (isAttr && baselineAudit) {
    const chips = ATTRIBUTION_CLASSES.map((cls) => {
      const meta = ATTRIBUTION_META[cls];
      const count = baselineAudit.attributionCounts[cls];
      const chip = el("span", "attr-chip");
      const sample = el("span", "attr-badge-sample", meta.badge);
      sample.style.background = meta.color;
      sample.setAttribute("aria-hidden", "true");
      chip.append(sample, document.createTextNode(`${meta.shortLabel}: ${count}`));
      return chip;
    });
    els.attributionLegend.replaceChildren(...chips);
  }
}

function buildGrid(result, audit) {
  const isAttr = state.gridView === "attribution" && audit;
  const showingExcl = Boolean(state.flowExcluded && !isAttr && audit);
  if (els.gridHeading) {
    els.gridHeading.textContent = showingExcl
      ? `64 locked test predictions (leakage removed · ${audit.excludedCorrect} / ${audit.total} correct)`
      : "64 locked test predictions";
  }
  const fragment = [];
  result.test.forEach((entry, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    let cls = "tile";
    if (i === state.selectedTest) cls += " selected";

    const badge = el("span", "badge");
    badge.setAttribute("aria-hidden", "true");

    if (isAttr) {
      const attr = audit.rows[i].attribution;
      const meta = ATTRIBUTION_META[attr];
      cls += ` attr-${attr}`;
      badge.textContent = meta.badge;
      btn.setAttribute("aria-label", `Test tile ${i + 1}: ${meta.label}. Activate to inspect.`);
    } else {
      const isCorrect = showingExcl ? audit.rows[i].excludedCorrect : result.correct[i];
      const pred = showingExcl ? audit.rows[i].excludedPrediction : result.predictions[i];
      badge.className = "badge " + (isCorrect ? "badge-ok" : "badge-bad");
      badge.textContent = isCorrect ? "✓" : "✗";
      btn.setAttribute(
        "aria-label",
        `Test tile ${i + 1}: ${isCorrect ? "correct" : "wrong"}, prediction ${pred}, true label ${entry.label}${showingExcl ? " (after exclusion)" : ""}. Activate to inspect.`,
      );
    }

    btn.className = cls;
    btn.dataset.index = String(i);
    if (i === state.selectedTest) btn.setAttribute("aria-current", "true");

    const canvas = document.createElement("canvas");
    canvas.width = 10;
    canvas.height = 10;
    canvas.setAttribute("aria-hidden", "true");
    drawCrop(canvas, entry.pixels, entry.rgb || null);

    const num = el("span", "tile-num", String(i + 1));
    num.setAttribute("aria-hidden", "true");

    btn.append(canvas, badge, num);
    btn.addEventListener("click", () => selectTest(i));
    fragment.push(btn);
  });
  els.testGrid.replaceChildren(...fragment);
}

function updateSelectionClasses() {
  els.testGrid.querySelectorAll(".tile").forEach((tile) => {
    const selected = Number(tile.dataset.index) === state.selectedTest;
    tile.classList.toggle("selected", selected);
    if (selected) tile.setAttribute("aria-current", "true");
    else tile.removeAttribute("aria-current");
  });
  els.gotoInput.value = String(state.selectedTest + 1);
  clearGotoError();
}

function buildCompareBars() {
  const buttons = CONDITIONS.map((condition) => {
    const result = getCachedBaseline(condition.id);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "compare-row";
    btn.dataset.conditionId = condition.id;
    btn.setAttribute("aria-pressed", String(condition.id === state.conditionId));

    const samePct = (result.sameSourceCount / 64) * 100;
    const correctPct = (result.correctCount / 64) * 100;
    const restPct = Math.max(0, correctPct - samePct);

    const top = el("span", "compare-top");
    top.append(el("span", "", condition.label), el("span", "", `${result.correctCount} / 64 correct`));
    const track = el("span", "compare-track");
    const fillSame = el("span", "fill-same");
    fillSame.style.width = `${samePct}%`;
    const fillRest = el("span", "fill-correct");
    fillRest.style.width = `${restPct}%`;
    track.append(fillSame, fillRest);
    const detail = el(
      "span",
      "compare-detail",
      `${result.sameSourceCount} / 64 same-source neighbours` +
        (condition.id === "unseen" ? " · train/test sources disjoint" : ` · ${condition.overlapPercent} of 100 pixels shared`),
    );

    btn.append(top, track, detail);
    btn.addEventListener("click", () => setCondition(condition.id));
    return btn;
  });
  els.compareBars.replaceChildren(...buttons);
}

function renderRandomization({ forceDraw = false } = {}) {
  const stageVisible = state.stage === "evidence" && Boolean(els.nestedRand?.open);
  if (isCustomEmpty()) {
    els.randSummary.textContent =
      "Upload a photo in Experiment mode to run 1,000 fresh coin-flip label rounds on your own image.";
    if (forceDraw || stageVisible) {
      drawRandomizationChart(els.randCanvas, null, "Upload a photo in Experiment mode to plot label randomization.");
    }
    return;
  }
  if (!state.randActive || !baselineResult || !baselineAudit) {
    if (forceDraw || stageVisible) {
      drawRandomizationChart(els.randCanvas, null);
    }
    return;
  }
  const key = `${state.mode}:${customImageRev}:${baselineResult.pixelSeed}:${baselineResult.conditionId}`;
  const recomputed = key !== latestRandKey || !latestRandResult;
  if (recomputed) {
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    latestRandResult = runLabelRandomization(baselineResult, baselineAudit, { rounds: 1000, startRound: 0 });
    latestRandElapsedMs = Math.max(1, Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0));
    latestRandKey = key;
  }
  if (forceDraw || recomputed || stageVisible) {
    drawRandomizationChart(els.randCanvas, latestRandResult);
  }
  const srcLabel =
    state.mode === "satellite"
      ? "Real Sentinel-2"
      : state.mode === "custom"
        ? "Custom image"
        : `Seed ${latestRandResult.pixelSeed}`;
  const flipNote = state.flipTrainIndex !== null ? " (clean baseline; active flip ignored)" : "";
  els.randSummary.textContent =
    `${srcLabel}, ${baselineResult.condition.label} (${latestRandResult.rounds.toLocaleString("en-US")} label rounds, ${latestRandElapsedMs} ms): ` +
    `baseline mean ${latestRandResult.origMeanPct}% (range ${latestRandResult.origMin}–${latestRandResult.origMax}/64, ${latestRandResult.origPerfectCount} perfect) vs ` +
    `same-source excluded mean ${latestRandResult.exclMeanPct}% (range ${latestRandResult.exclMin}–${latestRandResult.exclMax}/64, ${latestRandResult.exclPerfectCount} perfect).${flipNote}`;
}

function renderBatchTable(summary) {
  if (!summary || summary.length === 0) {
    els.batchTableWrap.hidden = true;
    els.batchTableWrap.replaceChildren();
    return;
  }
  const table = el("table", "live-table");
  const thead = el("thead");
  const headRow = el("tr");
  for (const h of [
    "Condition",
    "Seeds",
    "Baseline",
    "Same-source excluded",
    "Placebo",
    "Changed",
    "Drop (pp)",
    "Per-seed range (/64)",
  ]) {
    headRow.append(el("th", "", h));
  }
  thead.append(headRow);
  const tbody = el("tbody");
  for (const s of summary) {
    const tr = el("tr");
    tr.append(
      el("td", "", s.label),
      el("td", "", String(s.seedCount)),
      el("td", "", `${s.baselineCorrect.toLocaleString("en-US")}/${s.totalPredictions.toLocaleString("en-US")} (${s.baselinePct}%)`),
      el("td", "", `${s.excludedCorrect.toLocaleString("en-US")}/${s.totalPredictions.toLocaleString("en-US")} (${s.excludedPct}%)`),
      el("td", "", `${s.placeboCorrect.toLocaleString("en-US")}/${s.totalPredictions.toLocaleString("en-US")} (${s.placeboPct}%)`),
      el("td", "", s.changedCount.toLocaleString("en-US")),
      el("td", "", s.dropPP.toFixed(2)),
      el("td", "", `${s.baselineMin}–${s.baselineMax} → ${s.excludedMin}–${s.excludedMax}`),
    );
    tbody.append(tr);
  }
  table.append(thead, tbody);
  els.batchTableWrap.replaceChildren(table);
  els.batchTableWrap.hidden = false;
}

function renderEmptyCustomView() {
  baselineResult = null;
  baselineAudit = null;
  currentResult = null;

  renderModeChrome();
  renderRealVsSynth();
  renderFocusView();
  renderEvidenceSummary();

  els.heroScoreLine.textContent = "Upload a photo to run.";
  els.heroQuestion.textContent =
    "Choose or drop a PNG, JPG, or WebP image above — processed 100% locally in your browser.";
  els.statAccuracy.textContent = "—";
  els.statCorrect.textContent = "Waiting for an uploaded image";
  els.statSameSource.textContent = "—";
  els.statExcluded.textContent = "—";
  els.statExcludedDetail.textContent = "Upload a photo to run same-source exclusion";
  els.statExpected.textContent = "—";
  els.statExpectedDetail.textContent = "Expected (0.5 + 0.5q):";
  els.statState.textContent = "Awaiting image";
  els.statMeta.textContent = "Custom image mode · no photo loaded yet";
  els.statNotice.hidden = true;
  els.statNotice.textContent = "";

  els.auditFlipNote.hidden = true;
  els.auditFlipNote.textContent = "";
  els.auditBars.replaceChildren(
    el("p", "control-note", "Upload a photo above to run the counterfactual leakage audit on your own image."),
  );
  els.auditSummary.textContent = "No custom image loaded yet.";
  els.inspectAffectedBtn.disabled = true;
  els.inspectAffectedBtn.textContent = "Inspect affected predictions";

  els.labelRoundNote.textContent = "Upload a photo above to run coin-flip label rounds on your own image.";
  els.conditionNote.textContent = "Conditions unlock as soon as you load a local PNG, JPG, or WebP photo.";
  els.compareBars.replaceChildren(
    el("p", "control-note", "Upload a photo above to compare overlap conditions on your own image."),
  );
  els.testGrid.replaceChildren(
    el("p", "control-note", "Upload a photo above to populate the 64 locked test tiles."),
  );

  if (els.gridHeading) els.gridHeading.textContent = "64 locked test predictions";
  if (els.inspectorExcludedBanner) els.inspectorExcludedBanner.hidden = true;
  if (els.trainChip) {
    els.trainChip.textContent = "TRAIN";
    els.trainChip.classList.remove("chip-train-excluded");
  }
  els.inspectorTitle.textContent = "Upload a photo above to inspect tiles";
  if (els.origPatchBlock) els.origPatchBlock.hidden = true;
  clearCanvasToWhite(els.testCanvas);
  clearCanvasToWhite(els.trainCanvas);
  clearCanvasToWhite(els.sourceCanvas);
  clearCanvasToWhite(els.histCanvas);
  els.testCaption.textContent = "";
  els.trainCaption.textContent = "";
  els.sourceCaption.textContent = "No custom image loaded yet.";
  els.histCaption.textContent = "Upload a photo above to compare 64-bin colour histograms.";
  els.tileAuditList.replaceChildren();
  els.altCropPanel.hidden = true;
  els.whyText.textContent =
    "Upload a PNG, JPG, or WebP photo above to slice it into 192 regional strips and measure same-source leakage.";
  els.flipClearedNote.hidden = true;
  els.flipPreviewArea.hidden = false;
  els.flipResult.hidden = true;
  els.flipForecast.hidden = true;

  if (latestBatchSummary && !batchRunning) {
    els.batchStatus.textContent = formatStaleBatchStatus();
  }

  labPanels.update({
    customEmpty: true,
    flowExcluded: false,
    mode: "custom",
    modeLabel: "Custom image",
    customRev: customImageRev,
    stage: state.stage,
    conditionId: state.conditionId,
    pixelSeed: 1,
    labelRound: 0,
    selectedTest: 0,
    flipTrainIndex: null,
    challengeChoice: null,
    baselineResult: null,
    baselineAudit: null,
    overlap80Result: null,
    overlap40Result: null,
    overlap0Result: null,
    unseenResult: null,
  });
  renderRandomization();
  if (state.stage === "evidence" && els.nestedRepro?.open) {
    drawAuditChart(els.auditChartCanvas, latestBatchSummary);
  }
  syncUrl();
}

function renderAll() {
  if (isCustomEmpty()) {
    renderEmptyCustomView();
    return;
  }
  const activeConditionInBars =
    typeof document !== "undefined" && els.compareBars.contains(document.activeElement);
  baselineResult = getCachedBaseline(state.conditionId);
  baselineAudit = runLeakageAudit(baselineResult);
  currentResult =
    state.flipTrainIndex === null
      ? baselineResult
      : experiment.run(state.conditionId, { flipTrainIndex: state.flipTrainIndex });

  renderModeChrome();
  renderRealVsSynth();
  renderHero();
  renderAuditPanel(baselineAudit);
  renderFocusView();
  renderEvidenceSummary();

  els.labelRoundNote.textContent =
    `Label round ${experiment.labelRound + 1}. Images and neighbour choices do not change — only the answers do.`;
  els.conditionNote.textContent =
    currentResult.condition.id === "unseen"
      ? "Paired training crops replaced with crops from sources 129–192. The test tiles are unchanged; train and test source sets are now disjoint."
      : `Training crops shifted by ${currentResult.condition.offset} px, sharing ${currentResult.condition.overlapPercent} of 100 test pixels. Same test tiles in every condition.`;

  els.conditionTabs.querySelectorAll("button").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.conditionId === state.conditionId));
  });
  els.gridViewTabs.querySelectorAll("button").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.view === state.gridView));
  });

  renderLegends();
  buildGrid(currentResult, baselineAudit);
  updateSelectionClasses();
  buildCompareBars();
  if (activeConditionInBars) {
    const activeBar = els.compareBars.querySelector(`.compare-row[data-condition-id="${state.conditionId}"]`);
    if (activeBar) activeBar.focus();
  }
  highlightAffected();
  renderInspector();
  if (latestBatchSummary && !batchRunning) {
    const stale = state.mode !== "synthetic" || experiment.labelRound !== latestBatchRound;
    els.batchStatus.textContent = stale ? formatStaleBatchStatus() : latestBatchStatusText;
  }
  const modeLabel =
    state.mode === "satellite"
      ? "Sentinel-2"
      : state.mode === "custom"
        ? "Custom image"
        : `Seed ${experiment.pixelSeed}`;
  labPanels.update({
    mode: state.mode,
    modeLabel,
    customRev: customImageRev,
    stage: state.stage,
    conditionId: state.conditionId,
    pixelSeed: experiment.pixelSeed,
    labelRound: experiment.labelRound,
    selectedTest: state.selectedTest,
    flipTrainIndex: state.flipTrainIndex,
    flowExcluded: state.flowExcluded,
    currentCorrectCount: currentResult.correctCount,
    challengeChoice: state.challengeChoice,
    baselineResult,
    baselineAudit,
    overlap80Result: getCachedBaseline("overlap80"),
    overlap40Result: getCachedBaseline("overlap40"),
    overlap0Result: getCachedBaseline("overlap0"),
    unseenResult: getCachedBaseline("unseen"),
  });
  renderRandomization();
  if (state.stage === "evidence" && els.nestedRepro?.open) {
    drawAuditChart(els.auditChartCanvas, latestBatchSummary);
  }
  syncUrl();
}

function setStage(nextStage, { study = null } = {}) {
  state.stage = normalizeStage(nextStage);
  if (state.stage === "evidence" && study) {
    state.study = study;
    labPanels.openStudy(study);
  }
  renderAll();
}

function setFlowExcluded(nextExcluded, { animate = false, sync = true } = {}) {
  const next = Boolean(nextExcluded);
  state.flowExcluded = next;
  if (!isCustomEmpty() && currentResult && baselineAudit && els.testGrid) {
    renderHero();
    labPanels.setFlowExcludedVisual(next, { animate });
    renderFocusView();
    buildGrid(currentResult, baselineAudit);
    updateSelectionClasses();
    renderInspector();
    renderModeChrome();
    renderEvidenceSummary();
  } else {
    labPanels.setFlowExcludedVisual(next, { animate });
    renderEvidenceSummary();
  }
  if (sync) syncUrl();
}

function switchMode(nextMode) {
  if (nextMode !== "synthetic" && nextMode !== "satellite" && nextMode !== "custom") return;
  customImageLoadToken += 1;
  importFileToken += 1;
  state.mode = nextMode;
  state.flowExcluded = false;
  clearFlipState();
  clearSeedError();
  if (nextMode === "synthetic") {
    const checked = validateSeedInput(els.seedInput.value);
    experiment = createExperiment({ pixelSeed: checked.ok ? checked.value : 1, labelRound: 0 });
    els.seedInput.value = String(experiment.pixelSeed);
  } else if (nextMode === "satellite") {
    experiment = createRealSatelliteExperiment({ labelSeed: 1, labelRound: 0 });
  } else if (nextMode === "custom") {
    if (customSources) {
      experiment = createExperimentFromPixels({
        sourcesPixels: customSources,
        pixelSeed: 1,
        labelRound: 0,
        datasetId: "custom",
      });
    }
  }
  renderAll();
}

function selectTest(index, { focus = false } = {}) {
  if (isCustomEmpty()) return;
  if (!Number.isInteger(index) || index < 0 || index > 63) return;
  state.selectedTest = index;
  state.pendingForecast = null;
  state.pendingTrainIndex = null;
  updateSelectionClasses();
  renderInspector();
  renderFocusView();
  highlightAffected();
  labPanels.setSelectedTile(index);
  syncUrl();
  if (focus) {
    const tile = els.testGrid.querySelector(`.tile[data-index="${index}"]`);
    if (tile) tile.focus();
  }
}

function setGridView(view) {
  if (isCustomEmpty()) return;
  if (view !== "accuracy" && view !== "attribution") return;
  state.gridView = view;
  renderAll();
}

function setCondition(conditionId) {
  if (isCustomEmpty()) return;
  if (conditionId === state.conditionId && state.flipTrainIndex === null && !state.flowExcluded) {
    renderAll();
    return;
  }
  const reason = conditionId === state.conditionId ? "resetting the condition" : "switching condition";
  state.conditionId = conditionId;
  state.flowExcluded = false;
  clearFlipState({ reason });
  renderAll();
}

function applySeedValue(value) {
  if (state.mode !== "synthetic") return;
  experiment = createExperiment({ pixelSeed: value, labelRound: 0 });
  state.flowExcluded = false;
  clearFlipState({ reason: "changing pixel seed" });
  els.seedInput.value = String(value);
  clearSeedError();
  renderAll();
}

function loadExperiment({
  mode = "synthetic",
  pixelSeed = 1,
  labelRound = 0,
  conditionId = "overlap80",
  selectedTest = 0,
  flipTrainIndex = null,
  view = state.gridView,
  flowExcluded = false,
} = {}) {
  customImageLoadToken += 1;
  importFileToken += 1;
  state.mode = mode === "satellite" ? "satellite" : "synthetic";
  experiment =
    state.mode === "satellite"
      ? createRealSatelliteExperiment({ labelSeed: pixelSeed, labelRound })
      : createExperiment({ pixelSeed, labelRound });
  state.conditionId = conditionId;
  state.selectedTest = selectedTest;
  state.gridView = view === "attribution" ? "attribution" : "accuracy";
  state.flowExcluded = Boolean(flowExcluded);
  clearFlipState();
  if (flipTrainIndex !== null) {
    const trial = experiment.flipTrial(conditionId, flipTrainIndex);
    state.flipTrainIndex = trial.trainIndex;
    state.flipOutcome = trial;
  }
  els.seedInput.value = String(state.mode === "synthetic" ? experiment.pixelSeed : 1);
  clearSeedError();
}

function applyPreset(preset) {
  let flipTrainIndex = preset.flipTrainIndex ?? null;
  if (preset.flipUnused) {
    const tempExp =
      state.mode === "satellite"
        ? createRealSatelliteExperiment({ labelSeed: 1, labelRound: preset.labelRound })
        : createExperiment({ pixelSeed: preset.pixelSeed, labelRound: preset.labelRound });
    flipTrainIndex = pickUnusedTrainRow(tempExp.run(preset.conditionId));
  }
  loadExperiment({
    mode: state.mode === "satellite" ? "satellite" : "synthetic",
    pixelSeed: preset.pixelSeed,
    labelRound: preset.labelRound,
    conditionId: preset.conditionId,
    selectedTest: preset.selectedTest ?? 0,
    flipTrainIndex,
    view: preset.view ?? "accuracy",
  });
  state.stage = "investigate";
  renderAll();
}

function syncUrl() {
  if (isHydrating) return;
  if (typeof window === "undefined" || !window.history || !window.location) return;
  const query = buildQuery({
    mode: state.mode,
    pixelSeed: experiment.pixelSeed,
    labelRound: experiment.labelRound,
    conditionId: state.conditionId,
    selectedTest: state.selectedTest,
    flipTrainIndex: state.flipTrainIndex,
    view: state.gridView,
    stage: state.stage,
    study: state.stage === "evidence" ? state.study : null,
    flowExcluded: state.flowExcluded,
    flowViewMode: state.flowViewModeExplicit ? state.flowViewMode : null,
  });
  const { pathname, search, hash } = window.location;
  const isMethodAnchor = /^#method-(0[1-9]|10)$/.test(hash);
  const nextHash = isMethodAnchor && state.stage !== "methodology" ? "" : hash;
  const next = `${pathname}${query}${nextHash}`;
  if (next === `${pathname}${search}${hash}`) return;
  try {
    window.history.replaceState(null, "", next);
  } catch {
    // Some hosts (file://, sandboxed frames) refuse history updates.
  }
}

function setPendingForecast(trainIndex) {
  if (!currentResult || state.flipTrainIndex !== null) return;
  if (!Number.isInteger(trainIndex) || trainIndex < 0 || trainIndex >= currentResult.train.length) return;
  state.clearedFlipNotice = null;
  state.pendingTrainIndex = trainIndex;
  state.pendingForecast = experiment.forecastAffected(currentResult, trainIndex);
  els.flipRowInput.value = String(trainIndex + 1);
  clearRowError();
  els.statNotice.hidden = true;
  els.statNotice.textContent = "";
  renderInspector();
  highlightAffected();
}

function verificationDetail(outcome) {
  const message = outcome.message ??
    `stored ${JSON.stringify(outcome.stored)} != recomputed ${JSON.stringify(outcome.recomputed)}`;
  return /[.!?]$/.test(message) ? message : `${message}.`;
}

function renderImportStatus(badgeClass, badgeText, nodes) {
  const badge = el("span", badgeClass, badgeText);
  els.importResult.replaceChildren(badge, document.createTextNode(" "), ...nodes);
}

if (els.brandHomeLink) {
  els.brandHomeLink.addEventListener("click", () => {
    setStage("experiment");
    if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
      window.scrollTo({ top: 0 });
    }
  });
}
if (els.expDatasetSelect) {
  els.expDatasetSelect.addEventListener("change", () => switchMode(els.expDatasetSelect.value));
}
if (els.expOverlapSelect) {
  els.expOverlapSelect.addEventListener("change", () => setCondition(els.expOverlapSelect.value));
}
if (els.flowModeOverviewBtn) {
  els.flowModeOverviewBtn.addEventListener("click", () => {
    state.flowViewMode = "overview";
    state.flowViewModeExplicit = true;
    renderFocusView();
    labPanels.redrawCharts();
    syncUrl();
  });
}
if (els.flowModeFocusBtn) {
  els.flowModeFocusBtn.addEventListener("click", () => {
    state.flowViewMode = "focus";
    state.flowViewModeExplicit = true;
    renderFocusView();
    syncUrl();
  });
}
if (els.focusPrevBtn) {
  els.focusPrevBtn.addEventListener("click", () => selectTest((state.selectedTest + 63) % 64));
}
if (els.focusNextBtn) {
  els.focusNextBtn.addEventListener("click", () => selectTest((state.selectedTest + 1) % 64));
}
if (els.focusInspectBtn) {
  els.focusInspectBtn.addEventListener("click", () => {
    setStage("investigate");
    selectTest(state.selectedTest, { focus: true });
    if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
      window.scrollTo({ top: 0 });
    }
  });
}
if (els.focusSwipeArea) {
  let touchStartX = null;
  els.focusSwipeArea.addEventListener("touchstart", (e) => {
    touchStartX = e.changedTouches?.[0]?.clientX ?? null;
  }, { passive: true });
  els.focusSwipeArea.addEventListener("touchend", (e) => {
    if (touchStartX === null) return;
    const endX = e.changedTouches?.[0]?.clientX ?? null;
    if (endX !== null) {
      const dx = endX - touchStartX;
      if (dx > 40) selectTest((state.selectedTest + 63) % 64);
      else if (dx < -40) selectTest((state.selectedTest + 1) % 64);
    }
    touchStartX = null;
  }, { passive: true });
}
if (els.outcomeWhyBtn) {
  els.outcomeWhyBtn.addEventListener("click", () => {
    setStage("methodology");
    if (els.method04) {
      els.method04.open = true;
      scrollSmooth(els.method04);
    }
  });
}
if (els.outcomeEvidenceBtn) {
  els.outcomeEvidenceBtn.addEventListener("click", () => {
    setStage("evidence", { study: "random-labels" });
    if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
      window.scrollTo({ top: 0 });
    }
  });
}
if (els.howItWorksLink) {
  els.howItWorksLink.addEventListener("click", () => {
    setStage("methodology");
    if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
      window.scrollTo({ top: 0 });
    }
  });
}
if (els.backToExpBtn) {
  els.backToExpBtn.addEventListener("click", () => {
    setStage("experiment");
    if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
      window.scrollTo({ top: 0 });
    }
  });
}
if (els.inspectorRestoreBtn) {
  els.inspectorRestoreBtn.addEventListener("click", () => {
    setFlowExcluded(false, { animate: false, sync: true });
  });
}

if (els.nestedZeroTheory) {
  els.nestedZeroTheory.addEventListener("toggle", () => {
    if (els.nestedZeroTheory.open) renderRealVsSynth();
  });
}

async function handleCustomImageFile(file) {
  if (!file) return;
  const token = ++customImageLoadToken;
  const hasSupportedType =
    /^image\/(png|jpeg|webp)$/i.test(file.type || "") ||
    (!file.type && /\.(png|jpe?g|webp)$/i.test(file.name || ""));
  if (!hasSupportedType) {
    els.customImageStatus.textContent = "Unsupported file type. Use PNG, JPG or WebP.";
    return;
  }
  if (typeof file.size === "number" && file.size > CUSTOM_IMAGE_MAX_BYTES) {
    els.customImageStatus.textContent = `Image is ${(file.size / (1024 * 1024)).toFixed(1)} MB, exceeding the 25 MB browser limit.`;
    return;
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const node = new Image();
      node.onload = () => resolve(node);
      node.onerror = () => reject(new Error("Could not decode image."));
      node.src = url;
    });
    if (token !== customImageLoadToken) return;
    if (!img.width || !img.height || img.width <= 0 || img.height <= 0) {
      throw new Error("Image has invalid dimensions.");
    }
    if (img.width < 80 || img.height < 40) {
      throw new RangeError("Image must be at least 80×40 pixels.");
    }
    const maxDim = 960;
    const minScale = Math.max(80 / img.width, 40 / img.height);
    const scale = Math.min(1, Math.max(minScale, maxDim / Math.max(img.width, img.height)));
    const w = Math.min(4096, Math.max(80, Math.round(img.width * scale)));
    const h = Math.min(4096, Math.max(40, Math.round(img.height * scale)));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable.");
    // Prevent interpolation from mixing original pixels across crop boundaries.
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, w, h);
    const rgba = ctx.getImageData(0, 0, w, h).data;
    const sliced = sliceSingleImageIntoSources(rgba, w, h);
    if (token !== customImageLoadToken) return;
    customSources = sliced;
    customImageRev += 1;
    customImageName = file.name;
    importFileToken += 1;
    els.importResult.replaceChildren();
    state.mode = "custom";
    state.flowExcluded = false;
    experiment = createExperimentFromPixels({
      sourcesPixels: customSources,
      pixelSeed: 1,
      labelRound: 0,
      datasetId: "custom",
    });
    clearFlipState();
    els.customImageStatus.textContent = `Loaded "${file.name}" (${img.width}×${img.height} px → 192 regional strips).`;
    renderAll();
  } catch (err) {
    if (token !== customImageLoadToken) return;
    els.customImageStatus.textContent = `Image error: ${err.message}`;
  } finally {
    URL.revokeObjectURL(url);
  }
}

els.customImageBtn.addEventListener("click", () => els.customImageInput.click());
els.customImageInput.addEventListener("change", () => {
  const file = els.customImageInput.files && els.customImageInput.files[0];
  els.customImageInput.value = "";
  if (file) handleCustomImageFile(file);
});
els.customImageDropZone.addEventListener("dragover", (e) => {
  e.preventDefault();
  els.customImageDropZone.classList.add("dragover");
});
els.customImageDropZone.addEventListener("dragleave", () => {
  els.customImageDropZone.classList.remove("dragover");
});
els.customImageDropZone.addEventListener("drop", (e) => {
  e.preventDefault();
  els.customImageDropZone.classList.remove("dragover");
  const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (file) handleCustomImageFile(file);
});

function setChallengeChoice(choice) {
  if (isCustomEmpty()) return;
  state.challengeChoice = choice;
  renderAll();
}
els.trustModelABtn.addEventListener("click", () => setChallengeChoice("A"));
els.trustModelBBtn.addEventListener("click", () => setChallengeChoice("B"));
els.trustModelCBtn.addEventListener("click", () => setChallengeChoice("C"));
els.trustNeitherBtn.addEventListener("click", () => setChallengeChoice("neither"));
els.resetChallengeBtn.addEventListener("click", () => {
  if (isCustomEmpty()) return;
  labPanels.resetDetective();
  setChallengeChoice(null);
});
els.inspectModelABtn.addEventListener("click", () => {
  if (isCustomEmpty()) return;
  labPanels.markDetectiveStep("sources");
  state.stage = "investigate";
  setCondition("overlap80");
  els.auditPanel.scrollIntoView({ behavior: "smooth", block: "start" });
});
els.inspectModelBBtn.addEventListener("click", () => {
  if (isCustomEmpty()) return;
  labPanels.markDetectiveStep("sources");
  state.stage = "investigate";
  setCondition(state.mode === "satellite" ? "overlap0" : "overlap40");
  els.auditPanel.scrollIntoView({ behavior: "smooth", block: "start" });
});
els.inspectModelCBtn.addEventListener("click", () => {
  if (isCustomEmpty()) return;
  labPanels.markDetectiveStep("sources");
  state.stage = "investigate";
  setCondition("unseen");
  els.auditPanel.scrollIntoView({ behavior: "smooth", block: "start" });
});

els.investigateBtn.addEventListener("click", () => {
  if (isCustomEmpty()) {
    els.customImageDropZone.scrollIntoView({ behavior: "smooth", block: "center" });
    els.customImageBtn.focus();
    return;
  }
  state.stage = "investigate";
  renderAll();
  if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
    window.scrollTo({ top: 0 });
  }
});

els.inspectRealZeroBtn.addEventListener("click", () => {
  const nextRound = state.mode === "satellite" ? experiment.labelRound : 0;
  const satExp = createRealSatelliteExperiment({ labelSeed: 1, labelRound: nextRound });
  const satRes = satExp.run("overlap0");
  const satAudit = runLeakageAudit(satRes);
  const leakingTile = firstLeakingTestIndex(satRes, satAudit);
  loadExperiment({
    mode: "satellite",
    pixelSeed: 1,
    labelRound: nextRound,
    conditionId: "overlap0",
    selectedTest: leakingTile,
    flipTrainIndex: null,
    view: "attribution",
  });
  state.stage = "investigate";
  renderAll();
  labPanels.markDetectiveStep("inspect");
  els.inspectorPanel.scrollIntoView({ behavior: "smooth", block: "start" });
});

els.realZeroOnlyBtn.addEventListener("click", () => {
  loadExperiment({
    mode: "satellite",
    pixelSeed: 1,
    labelRound: 0,
    conditionId: "overlap0",
    selectedTest: 0,
    flipTrainIndex: null,
    view: "accuracy",
  });
  state.stage = "experiment";
  renderAll();
  if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
    window.scrollTo({ top: 0 });
  }
});

els.inspectAffectedBtn.addEventListener("click", () => {
  if (isCustomEmpty() || !baselineAudit) return;
  labPanels.markDetectiveStep("exclude");
  const next = nextChangedTestIndex(baselineAudit, state.selectedTest);
  if (next !== null) selectTest(next, { focus: true });
});

els.openAttributionBtn.addEventListener("click", () => {
  if (isCustomEmpty()) return;
  labPanels.markDetectiveStep("exclude");
  setGridView("attribution");
  els.testGrid.scrollIntoView({ behavior: "smooth", block: "center" });
});

els.gridViewTabs.querySelectorAll("button").forEach((btn) => {
  btn.addEventListener("click", () => setGridView(btn.dataset.view));
});

els.toggleAltCropBtn.addEventListener("click", () => {
  if (isCustomEmpty() || !baselineAudit) return;
  state.showAltCrop = !state.showAltCrop;
  if (baselineAudit) renderTileAudit(baselineAudit);
});

for (const condition of CONDITIONS) {
  const btn = el("button", "", condition.label);
  btn.type = "button";
  btn.dataset.conditionId = condition.id;
  btn.setAttribute("aria-pressed", String(condition.id === state.conditionId));
  btn.addEventListener("click", () => setCondition(condition.id));
  els.conditionTabs.appendChild(btn);
}

function showSeedError(message) {
  els.seedError.textContent = message;
  els.seedError.hidden = false;
  els.seedInput.setAttribute("aria-invalid", "true");
}

els.seedForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (state.mode !== "synthetic") return;
  const checked = validateSeedInput(els.seedInput.value);
  if (!checked.ok) {
    showSeedError(checked.message);
    return;
  }
  applySeedValue(checked.value);
});

els.seedInput.addEventListener("input", clearSeedError);

els.seedInput.addEventListener("change", () => {
  if (state.mode !== "synthetic") return;
  const checked = validateSeedInput(els.seedInput.value);
  if (!checked.ok) {
    showSeedError(checked.message);
    return;
  }
  if (checked.value === experiment.pixelSeed) {
    els.seedInput.value = String(checked.value);
    clearSeedError();
    return;
  }
  applySeedValue(checked.value);
});

els.randomSeedBtn.addEventListener("click", () => {
  if (state.mode !== "synthetic") return;
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  els.seedInput.value = String(value[0]);
  applySeedValue(value[0]);
});

els.redrawBtn.addEventListener("click", () => {
  if (isCustomEmpty()) return;
  if (state.mode === "synthetic") {
    const checked = validateSeedInput(els.seedInput.value);
    if (!checked.ok) {
      showSeedError(checked.message);
      els.seedInput.focus();
      return;
    }
    if (checked.value !== experiment.pixelSeed) {
      applySeedValue(checked.value);
      return;
    }
  }
  if (experiment.labelRound >= 100000) {
    showSeedError("Label round limit reached for this seed. Apply a new pixel seed to continue.");
    return;
  }
  experiment = experiment.withLabelRound(experiment.labelRound + 1);
  clearFlipState({ reason: "redrawing labels" });
  renderAll();
});

els.testGrid.addEventListener("keydown", (event) => {
  const tile = event.target.closest(".tile");
  if (!tile) return;
  const current = Number(tile.dataset.index);
  let next = null;
  switch (event.key) {
    case "ArrowRight": next = (current + 1) % 64; break;
    case "ArrowLeft": next = (current + 63) % 64; break;
    case "ArrowDown": next = Math.min(63, current + 8); break;
    case "ArrowUp": next = Math.max(0, current - 8); break;
    case "Home": next = 0; break;
    case "End": next = 63; break;
    default: return;
  }
  event.preventDefault();
  selectTest(next, { focus: true });
});

els.gotoForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (isCustomEmpty()) return;
  const trimmed = els.gotoInput.value.trim();
  const value = /^\d+$/.test(trimmed) ? Number(trimmed) : NaN;
  if (!Number.isInteger(value) || value < 1 || value > 64) {
    els.gotoError.textContent = "Enter a tile number from 1 to 64.";
    els.gotoError.hidden = false;
    els.gotoInput.setAttribute("aria-invalid", "true");
    return;
  }
  clearGotoError();
  selectTest(value - 1, { focus: true });
});

els.gotoInput.addEventListener("input", clearGotoError);

els.flipPreviewBtn.addEventListener("click", () => {
  if (!currentResult || state.flipTrainIndex !== null || state.flowExcluded) return;
  const model = buildInspectorModel(currentResult, state.selectedTest);
  setPendingForecast(model.chosenIndex);
});

els.flipUnusedBtn.addEventListener("click", () => {
  if (!currentResult || state.flipTrainIndex !== null || state.flowExcluded) return;
  const unused = pickUnusedTrainRow(currentResult);
  if (unused !== null) setPendingForecast(unused);
});

els.flipRowForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!currentResult || state.flipTrainIndex !== null || state.flowExcluded) return;
  const checked = validateTrainRowInput(els.flipRowInput.value);
  if (!checked.ok) {
    els.flipRowError.textContent = checked.message;
    els.flipRowError.hidden = false;
    els.flipRowInput.setAttribute("aria-invalid", "true");
    return;
  }
  setPendingForecast(checked.index);
});

els.flipRowInput.addEventListener("input", clearRowError);

els.flipCancelBtn.addEventListener("click", () => {
  if (isCustomEmpty()) return;
  state.pendingForecast = null;
  state.pendingTrainIndex = null;
  clearRowError();
  renderInspector();
  highlightAffected();
  els.flipPreviewBtn.focus();
});

els.flipApplyBtn.addEventListener("click", () => {
  if (isCustomEmpty() || state.pendingTrainIndex === null || state.flowExcluded) return;
  const trial = experiment.flipTrial(state.conditionId, state.pendingTrainIndex);
  state.flipTrainIndex = trial.trainIndex;
  state.flipOutcome = trial;
  state.pendingForecast = null;
  state.pendingTrainIndex = null;
  state.clearedFlipNotice = null;
  currentResult = trial.after;
  labPanels.markDetectiveStep("flip");
  renderAll();
  els.undoFlipBtn.focus();
});

els.undoFlipBtn.addEventListener("click", () => {
  if (isCustomEmpty()) return;
  clearFlipState();
  renderAll();
  els.flipPreviewBtn.focus();
});

els.runRandBtn.addEventListener("click", () => {
  if (isCustomEmpty()) return;
  state.randActive = true;
  renderRandomization({ forceDraw: true });
});

function stopBatchHandles() {
  batchRunToken += 1;
  if (activeWorker) {
    activeWorker.terminate();
    activeWorker = null;
  }
  if (fallbackTimer !== null) {
    clearTimeout(fallbackTimer);
    fallbackTimer = null;
  }
}

function finishBatchUi(statusText) {
  batchRunning = false;
  stopBatchHandles();
  els.runBatchBtn.disabled = false;
  els.cancelBatchBtn.disabled = true;
  els.exportCsvBtn.disabled = batchRows.length === 0;
  latestBatchStatusText = statusText;
  if (latestBatchSummary && (state.mode !== "synthetic" || experiment.labelRound !== latestBatchRound)) {
    els.batchStatus.textContent = formatStaleBatchStatus();
  } else {
    els.batchStatus.textContent = statusText;
  }
}

function applyBatchProgress(completed, total, summary, labelRound) {
  els.batchProgress.max = total;
  els.batchProgress.value = completed;
  els.batchStatus.textContent =
    `Label round ${labelRound + 1} · seed ${completed} / ${total} (${(completed * 6 * 64).toLocaleString("en-US")} queries across 3 protocols)...`;
  latestBatchSummary = summary;
  latestBatchRound = labelRound;
  drawAuditChart(els.auditChartCanvas, summary);
  renderBatchTable(summary);
}

function runFallbackBatch(seedCount, labelRound, token) {
  let seed = 1;
  const step = () => {
    if (!batchRunning || token !== batchRunToken) return;
    try {
      const end = Math.min(seedCount, seed + 1);
      const stepRows = [];
      for (; seed <= end; seed++) {
        const exp = createExperiment({ pixelSeed: seed, labelRound });
        for (const condition of CONDITIONS) {
          const audit = runLeakageAudit(exp.run(condition.id));
          stepRows.push({
            seed,
            conditionId: condition.id,
            total: audit.total,
            baselineCorrect: audit.baselineCorrect,
            excludedCorrect: audit.excludedCorrect,
            placeboCorrect: audit.placeboCorrect,
            changedCount: audit.changedCount,
          });
        }
      }
      batchRows.push(...stepRows);
      const completed = seed - 1;
      const summary = summarizeAuditBatch(batchRows);
      applyBatchProgress(completed, seedCount, summary, labelRound);
      if (completed >= seedCount) {
        finishBatchUi(
          `Done (label round ${labelRound + 1}): ${seedCount} seeds (${(seedCount * 6 * 64).toLocaleString("en-US")} test queries × 3 protocols).`,
        );
      } else {
        fallbackTimer = setTimeout(step, 0);
      }
    } catch (err) {
      els.batchError.textContent = `Batch error: ${err.message}`;
      els.batchError.hidden = false;
      finishBatchUi("Batch stopped due to an error.");
    }
  };
  fallbackTimer = setTimeout(step, 0);
}

function startBatchRun(seedCount = 100) {
  if (batchRunning) return;
  batchRunning = true;
  const token = ++batchRunToken;
  batchRows = [];
  latestBatchSummary = null;
  latestBatchRound = null;
  latestBatchTargetSeeds = seedCount;
  latestBatchStatusText = "";
  els.batchError.hidden = true;
  els.batchError.textContent = "";
  els.runBatchBtn.disabled = true;
  els.cancelBatchBtn.disabled = false;
  els.exportCsvBtn.disabled = true;
  els.batchProgress.max = seedCount;
  els.batchProgress.value = 0;
  renderBatchTable(null);
  drawAuditChart(els.auditChartCanvas, null);

  const labelRound = experiment.labelRound;
  els.batchStatus.textContent = `Starting ${seedCount} synthetic experiments (label round ${labelRound + 1})...`;

  if (typeof Worker === "function") {
    try {
      const worker = new Worker(new URL("./audit-worker.mjs", import.meta.url), { type: "module" });
      activeWorker = worker;
      worker.onmessage = ({ data }) => {
        if (!batchRunning || token !== batchRunToken) return;
        if (data.type === "progress") {
          batchRows = data.rows;
          applyBatchProgress(data.completed, data.total, data.summary, labelRound);
        } else if (data.type === "complete") {
          batchRows = data.rows;
          applyBatchProgress(data.seedCount, data.seedCount, data.summary, labelRound);
          finishBatchUi(
            `Done (label round ${labelRound + 1}): ${data.seedCount} seeds (${(data.seedCount * 6 * 64).toLocaleString("en-US")} test queries × 3 protocols).`,
          );
        } else if (data.type === "error") {
          els.batchError.textContent = `Worker error: ${data.message}`;
          els.batchError.hidden = false;
          finishBatchUi("Batch stopped due to a worker error.");
        }
      };
      worker.onerror = (event) => {
        if (!batchRunning || token !== batchRunToken) return;
        els.batchError.textContent = `Worker error: ${event.message || "could not run audit worker"}`;
        els.batchError.hidden = false;
        finishBatchUi("Batch stopped due to a worker error.");
      };
      worker.postMessage({ seedCount, labelRound });
      return;
    } catch (err) {
      els.batchError.textContent = `Worker unavailable (${err.message}); fell back to main thread.`;
      els.batchError.hidden = false;
    }
  }
  runFallbackBatch(seedCount, labelRound, token);
}

els.runBatchBtn.addEventListener("click", () => startBatchRun(100));

els.cancelBatchBtn.addEventListener("click", () => {
  if (!batchRunning) return;
  const completedSeeds = Math.floor(batchRows.length / CONDITIONS.length);
  finishBatchUi(
    completedSeeds > 0
      ? `Cancelled after ${completedSeeds} seed${completedSeeds === 1 ? "" : "s"} (partial results shown).`
      : "Cancelled.",
  );
});

els.exportCsvBtn.addEventListener("click", () => {
  if (batchRows.length === 0) return;
  downloadBlob(
    formatAuditCsv(batchRows),
    "text/csv;charset=utf-8",
    `pixel-alibi-audit-${Math.floor(batchRows.length / CONDITIONS.length)}seeds.csv`,
  );
});

function renderEvidenceSummary() {
  if (!els.evidenceSummaryBox) return;
  if (isCustomEmpty() || !baselineResult || !baselineAudit || !currentResult) {
    els.evidenceSummaryBox.replaceChildren(
      el("p", "control-note", "No image loaded yet — upload a photo in Experiment mode before exporting evidence."),
    );
    if (els.evidenceFlipPausedNote) {
      els.evidenceFlipPausedNote.hidden = true;
      els.evidenceFlipPausedNote.textContent = "";
    }
    if (els.exportBtn) els.exportBtn.textContent = "Export evidence v3 (.json)";
    return;
  }

  const intervention = getActiveIntervention(state);
  const datasetLabel =
    state.mode === "satellite"
      ? "Sentinel-2"
      : state.mode === "custom"
        ? "Custom image"
        : `Synthetic (seed ${experiment.pixelSeed})`;
  const condLabel = baselineResult.condition.label;
  const rows = [
    ["Dataset", datasetLabel],
    ["Condition", condLabel],
  ];
  if (intervention === "excluded") {
    rows.push(
      ["Baseline", `${formatPercent(baselineAudit.baselineCorrect, baselineAudit.total)} (${baselineAudit.baselineCorrect}/${baselineAudit.total})`],
      ["After exclusion", `${formatPercent(baselineAudit.excludedCorrect, baselineAudit.total)} (${baselineAudit.excludedCorrect}/${baselineAudit.total})`],
      ["Placebo", `${formatPercent(baselineAudit.placeboCorrect, baselineAudit.total)} (${baselineAudit.placeboCorrect}/${baselineAudit.total})`],
    );
    if (els.exportBtn) els.exportBtn.textContent = "Export audit evidence (.json)";
  } else if (intervention === "flipped") {
    rows.push(
      ["Intervention", `Training label #${state.flipTrainIndex + 1} flipped`],
      ["Accuracy", `${formatPercent(currentResult.correctCount, currentResult.test.length)} (${currentResult.correctCount}/${currentResult.test.length})`],
    );
    if (els.exportBtn) els.exportBtn.textContent = "Export evidence v3 (.json)";
  } else {
    rows.push(
      ["Active result", "Baseline"],
      ["Accuracy", `${formatPercent(baselineResult.correctCount, baselineResult.test.length)} (${baselineResult.correctCount}/${baselineResult.test.length})`],
    );
    if (els.exportBtn) els.exportBtn.textContent = "Export evidence v3 (.json)";
  }

  const title = el("p", "evidence-summary-title", "Evidence summary");
  const dl = el("dl", "evidence-summary-list");
  for (const [label, value] of rows) {
    const row = el("div", "evidence-summary-row");
    row.append(el("dt", "", label), el("dd", "", value));
    dl.append(row);
  }
  els.evidenceSummaryBox.replaceChildren(title, dl);

  if (els.evidenceFlipPausedNote) {
    const flipPaused = intervention === "excluded" && state.flipTrainIndex !== null;
    els.evidenceFlipPausedNote.hidden = !flipPaused;
    els.evidenceFlipPausedNote.textContent = flipPaused
      ? `Your label flip on train #${state.flipTrainIndex + 1} is paused. This audit compares the original baseline with same-source exclusion.`
      : "";
  }
}

function currentEvidenceObject() {
  const intervention = getActiveIntervention(state);
  const isFlipped = intervention === "flipped";
  const result = isFlipped ? currentResult : baselineResult;
  const audit = isFlipped ? null : baselineAudit;
  const flipOutcome = isFlipped ? state.flipOutcome : null;
  const boot = isFlipped
    ? null
    : labPanels.getLatestBootstrapFor({
        mode: state.mode,
        customRev: customImageRev,
        pixelSeed: experiment.pixelSeed,
        labelRound: experiment.labelRound,
        conditionId: state.conditionId,
        flipTrainIndex: null,
      });
  const stats = boot
    ? {
        bootstrapReplicates: boot.replicates,
        bootstrapSeed: boot.seed,
        dropCiLowPP: boot.dropPP.ciLow,
        dropCiHighPP: boot.dropPP.ciHigh,
      }
    : null;
  return buildEvidence(experiment, result, {
    forecast: flipOutcome ? flipOutcome.forecast : null,
    actualChanged: flipOutcome ? flipOutcome.actualChanged : null,
    audit,
    schemaVersion: EVIDENCE_V3_SCHEMA_VERSION,
    datasetMode: state.mode,
    labelMode: "coin-flip",
    stats,
  });
}

els.exportBtn.addEventListener("click", () => {
  if (isCustomEmpty() || !currentResult || !baselineResult) return;
  const intervention = getActiveIntervention(state);
  const evidence = currentEvidenceObject();
  downloadBlob(
    JSON.stringify(evidence, null, 2),
    "application/json",
    evidenceFilename({
      datasetMode: evidence.datasetMode,
      pixelSeed: evidence.pixelSeed,
      labelRound: evidence.labelRound,
      conditionId: evidence.conditionId,
      intervention,
      flippedTrainIndex: evidence.flippedTrainIndex,
    }),
  );
});

els.tamperDemoBtn.addEventListener("click", () => {
  if (isCustomEmpty() || !currentResult) return;
  importFileToken += 1;
  const tampered = JSON.parse(JSON.stringify(currentEvidenceObject()));
  let description;
  if (tampered.audit !== null) {
    tampered.audit.excludedNeighbours[0] = (tampered.audit.excludedNeighbours[0] + 1) % 128;
    description = "Tampered in-memory copy (altered audit.excludedNeighbours[0]).";
  } else {
    tampered.predictions[5] = 1 - tampered.predictions[5];
    description = "Tampered in-memory copy (flipped predictions[5]).";
  }
  const outcome = replayEvidence(tampered, {
    customSources: state.mode === "custom" ? customSources : null,
  });
  if (!outcome.ok) {
    const where = outcome.index !== undefined ? ` at index ${outcome.index}` : "";
    const detail = verificationDetail(outcome);
    renderImportStatus("fail", "Verification failed.", [
      document.createTextNode(
        `${description} Caught field "${outcome.field}"${where}: ${detail} The experiment on screen is unchanged.`,
      ),
    ]);
  }
});

els.copyLinkBtn.addEventListener("click", async () => {
  const url = window.location.href;
  const customNote =
    state.mode === "custom"
      ? " (note: your private photo stays local and is not embedded in the URL — export V3 evidence JSON to share this run)."
      : ".";
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(url);
      els.copyLinkStatus.textContent = `Link copied${customNote}`;
      return;
    }
  } catch {
    // Clipboard unavailable; display URL below.
  }
  els.copyLinkStatus.textContent = `Copy from address bar: ${url}${state.mode === "custom" ? customNote : ""}`;
});

els.importBtn.addEventListener("click", () => {
  els.importInput.click();
});

els.importInput.addEventListener("change", async () => {
  const file = els.importInput.files && els.importInput.files[0];
  els.importInput.value = "";
  if (!file) return;
  const token = ++importFileToken;

  const showFailure = (message) => {
    renderImportStatus("fail", "Verification failed.", [
      document.createTextNode(`${message} The experiment on screen is unchanged.`),
    ]);
  };

  if (file.size > DEFAULT_MAX_BYTES) {
    showFailure(
      `Field "file": the file is ${file.size.toLocaleString("en-US")} bytes, exceeding the ${DEFAULT_MAX_BYTES.toLocaleString("en-US")}-byte limit.`,
    );
    return;
  }

  let evidence;
  try {
    const raw = await file.text();
    if (token !== importFileToken) return;
    evidence = parseEvidenceText(raw);
  } catch (err) {
    if (token !== importFileToken) return;
    showFailure(`Field "${err.field ?? "file"}": ${err.message}`);
    return;
  }

  const outcome = replayEvidence(evidence, {
    customSources: evidence.datasetMode === "custom" ? customSources : null,
  });
  if (!outcome.ok) {
    if (outcome.needsCustomImage) {
      showFailure(
        `Custom-image V3 evidence requires loading the original local image first (expected digest ${outcome.expectedDigest}).`,
      );
      return;
    }
    const where = outcome.index !== undefined ? ` at index ${outcome.index}` : "";
    const detail = verificationDetail(outcome);
    showFailure(`Field "${outcome.field}"${where}: ${detail}`);
    return;
  }

  const canLoadInteractive =
    !(evidence.schemaVersion === 3 && (evidence.labelMode === "eurosat-landcover" || evidence.datasetMode === "custom"));
  const targetMode =
    evidence.schemaVersion === 3 && evidence.datasetMode === "satellite" ? "satellite" : "synthetic";
  const nodes = [];
  const modeTag = evidence.schemaVersion === 3 ? ` (${evidence.datasetMode}/${evidence.labelMode})` : "";
  const auditNote = outcome.summary.auditSummary
    ? ` Audit: ${outcome.summary.auditSummary.baselineCorrect}→${outcome.summary.auditSummary.excludedCorrect}/64 excluded.`
    : "";
  const statsNote = outcome.summary.statsSummary
    ? ` Drop 95% CI: [${outcome.summary.statsSummary.dropCiLowPP}, ${outcome.summary.statsSummary.dropCiHighPP}] pp.`
    : "";
  nodes.push(
    document.createTextNode(
      `Schema v${outcome.summary.schemaVersion}${modeTag} replays exactly: seed ${outcome.summary.pixelSeed}, label round ${outcome.summary.labelRound + 1}, ` +
        `${outcome.summary.correctCount} / 64 correct.${auditNote}${statsNote} `,
    ),
  );
  if (canLoadInteractive) {
    const actions = el("div", "import-result-actions");
    const loadWithExclusion = (excluded, labelText) => {
      loadExperiment({
        mode: targetMode,
        pixelSeed: evidence.pixelSeed,
        labelRound: evidence.labelRound,
        conditionId: evidence.conditionId,
        selectedTest: 0,
        flipTrainIndex: evidence.flippedTrainIndex,
        flowExcluded: excluded,
      });
      renderAll();
      renderImportStatus("pass", "Loaded.", [
        document.createTextNode(
          `Showing ${targetMode} seed ${evidence.pixelSeed}, label round ${evidence.labelRound + 1}` +
            (evidence.flippedTrainIndex !== null
              ? `, with train #${evidence.flippedTrainIndex + 1} flipped.`
              : ` (${labelText}).`),
        ),
      ]);
    };

    if (outcome.summary.auditSummary && evidence.flippedTrainIndex === null) {
      const baseBtn = el("button", "btn btn-small", "View baseline");
      baseBtn.type = "button";
      baseBtn.addEventListener("click", () => loadWithExclusion(false, "baseline view"));
      const exclBtn = el("button", "btn btn-primary btn-small", "View exclusion");
      exclBtn.type = "button";
      exclBtn.addEventListener("click", () => loadWithExclusion(true, "same-source exclusion view"));
      actions.append(baseBtn, exclBtn);
    } else {
      const loadBtn = el("button", "btn btn-small", "Load this verified experiment");
      loadBtn.type = "button";
      loadBtn.addEventListener("click", () => loadWithExclusion(false, "verified run"));
      actions.append(loadBtn);
    }
    nodes.push(actions);
  }
  renderImportStatus("pass", "Verification passed.", nodes);
});

function clearSplitAuditError() {
  els.splitAuditError.hidden = true;
  els.splitAuditError.textContent = "";
}

function showSplitAuditError(message) {
  els.splitAuditError.textContent = message;
  els.splitAuditError.hidden = false;
  if (els.auditResultsWrap) els.auditResultsWrap.hidden = true;
  els.splitAuditMetrics.replaceChildren();
  els.splitSourceBreakdown.replaceChildren();
  els.splitAuditPairs.replaceChildren();
  els.splitRepairPanel.hidden = true;
  els.splitRepairCards.replaceChildren();
  latestRepair = null;
  els.applyGroupSplitBtn.disabled = true;
  els.downloadGroupSplitBtn.disabled = true;
  els.downloadLockedDropBtn.disabled = true;
}

function runCustomSplitAudit() {
  clearSplitAuditError();
  let records;
  try {
    records = parseSplitText(els.splitAuditInput.value);
  } catch (err) {
    showSplitAuditError(`Field "${err.field ?? "input"}": ${err.message}`);
    return;
  }

  let repair;
  try {
    repair = repairCustomSplit(records);
  } catch (err) {
    showSplitAuditError(`Field "${err.field ?? "split"}": ${err.message}`);
    return;
  }

  const report = repair.before;
  latestRepair = repair;
  if (els.auditResultsWrap) els.auditResultsWrap.hidden = false;
  if (els.auditVerdictTitle) {
    els.auditVerdictTitle.textContent =
      report.sharedSourceTestCount > 0 ? "Potential leakage detected" : "No shared sources detected";
  }

  const metricCard = (label, value) => {
    const card = el("div", "split-metric");
    card.append(el("span", "", label), el("strong", "", value));
    return card;
  };
  els.splitAuditMetrics.replaceChildren(
    metricCard("Test samples", String(report.testCount)),
    metricCard("Shared-source test", `${report.sharedSourceTestCount} (${report.sharedSourceRatePct}%)`),
    metricCard("Overlapping test", `${report.overlappingTestCount} (${report.overlappingRatePct}%)`),
    metricCard("Max overlap", `${report.maxOverlapPct}%`),
  );

  const chips = repair.sourceBreakdown.slice(0, 24).map((g) => {
    const text = g.isShared
      ? `${g.sourceId}: ${g.trainCount} train / ${g.testCount} test${g.maxOverlapPct > 0 ? ` · ${g.maxOverlapPct}% overlap` : " · shared"}`
      : `${g.sourceId}: ${g.trainCount > 0 ? `${g.trainCount} train` : `${g.testCount} test`}`;
    return el("span", g.isShared ? "source-chip source-chip-leaky" : "source-chip", text);
  });
  els.splitSourceBreakdown.replaceChildren(...chips);

  if (report.overlappingPairs.length === 0) {
    els.splitAuditPairs.replaceChildren(
      el(
        "p",
        "panel-sub",
        report.sharedSourceTestCount === 0
          ? "No shared sources and no overlapping pixels detected between train and test."
          : `No overlapping pixels, though ${report.sharedSourceTestCount} test sample(s) share a source_id with training (${report.sharedSourceIds.join(", ")}).`,
      ),
    );
  } else {
    const table = el("table", "live-table");
    const thead = el("thead");
    const hr = el("tr");
    for (const h of ["Source", "Test sample", "Train sample", "Shared pixels", "Overlap (%)"]) {
      hr.append(el("th", "", h));
    }
    thead.append(hr);
    const tbody = el("tbody");
    for (const p of report.overlappingPairs.slice(0, 20)) {
      const tr = el("tr");
      tr.append(
        el("td", "", p.sourceId),
        el("td", "", p.testSampleId),
        el("td", "", p.trainSampleId),
        el("td", "", `${p.sharedPixels} / ${p.testArea}`),
        el("td", "", `${p.overlapPct}%`),
      );
      tbody.append(tr);
    }
    table.append(thead, tbody);
    els.splitAuditPairs.replaceChildren(table);
  }

  const gs = repair.groupSplit;
  const ld = repair.lockedTestDrop;
  const cardA = el("div", "repair-card");
  if (gs.feasible) {
    cardA.append(
      el("strong", "", "Strategy A — Minimal-Movement Group Split (0% loss)"),
      el(
        "span",
        "",
        `Moved: ${gs.movedCount} row(s) · Kept in place: ${gs.keptInPlaceCount} · Retention: ${gs.retentionPct}% · Re-audited leakage: ${gs.report.sharedSourceTestCount} shared sources, ${gs.report.overlappingTestCount} overlaps (test count: ${report.testCount} → ${gs.report.testCount}).`,
      ),
    );
  } else {
    cardA.append(
      el("strong", "", "Strategy A — Minimal-Movement Group Split"),
      el("span", "", gs.reason),
    );
  }

  const cardB = el("div", "repair-card");
  if (ld.feasible) {
    cardB.append(
      el("strong", "", "Strategy B — Locked-Test Minimal Drop (0 test rows moved)"),
      el(
        "span",
        "",
        `Dropped: ${ld.droppedCount} leaking train row(s) · Retention: ${ld.retentionPct}% · Re-audited leakage: ${ld.report.sharedSourceTestCount} shared sources, ${ld.report.overlappingTestCount} overlaps (test locked at ${ld.report.testCount}).`,
      ),
    );
  } else {
    cardB.append(
      el("strong", "", "Strategy B — Locked-Test Minimal Drop"),
      el("span", "", ld.reason),
    );
  }

  els.splitRepairCards.replaceChildren(cardA, cardB);
  els.splitRepairPanel.hidden = false;
  els.applyGroupSplitBtn.disabled = !gs.feasible;
  els.downloadGroupSplitBtn.disabled = !gs.feasible;
  els.downloadLockedDropBtn.disabled = !ld.feasible;
}

els.loadLeakySplitBtn.addEventListener("click", () => {
  splitAuditToken += 1;
  els.splitAuditInput.value = SAMPLE_SPLITS.leaky;
  runCustomSplitAudit();
});

els.loadCleanSplitBtn.addEventListener("click", () => {
  splitAuditToken += 1;
  els.splitAuditInput.value = SAMPLE_SPLITS.clean;
  runCustomSplitAudit();
});

els.runSplitAuditBtn.addEventListener("click", () => {
  splitAuditToken += 1;
  runCustomSplitAudit();
});

els.splitAuditInput.addEventListener("input", () => {
  splitAuditToken += 1;
  if (
    !latestRepair &&
    els.splitRepairPanel.hidden &&
    els.splitAuditMetrics.children.length === 0 &&
    els.splitSourceBreakdown.children.length === 0
  ) {
    return;
  }
  latestRepair = null;
  if (els.auditResultsWrap) els.auditResultsWrap.hidden = true;
  els.splitRepairPanel.hidden = true;
  els.splitRepairCards.replaceChildren();
  els.splitAuditMetrics.replaceChildren();
  els.splitSourceBreakdown.replaceChildren();
  els.splitAuditError.hidden = true;
  els.splitAuditError.textContent = "";
  els.applyGroupSplitBtn.disabled = true;
  els.downloadGroupSplitBtn.disabled = true;
  els.downloadLockedDropBtn.disabled = true;
  els.splitAuditPairs.replaceChildren(
    el("p", "control-note", "Split text edited — click 'Audit & repair split' to recompute before applying or downloading."),
  );
});

async function handleSplitAuditFile(file) {
  if (!file) return;
  const token = ++splitAuditToken;
  if (file.size > SPLIT_AUDIT_MAX_BYTES) {
    showSplitAuditError(
      `Field "file": file is ${file.size.toLocaleString("en-US")} bytes, exceeding the ${SPLIT_AUDIT_MAX_BYTES.toLocaleString("en-US")}-byte limit.`,
    );
    return;
  }
  try {
    const text = await file.text();
    if (token !== splitAuditToken) return;
    els.splitAuditInput.value = text;
    runCustomSplitAudit();
  } catch (err) {
    if (token !== splitAuditToken) return;
    showSplitAuditError(`Could not read split file: ${err.message}`);
  }
}

if (els.splitDropZone) {
  els.splitDropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    els.splitDropZone.classList.add("dragover");
  });
  els.splitDropZone.addEventListener("dragleave", () => {
    els.splitDropZone.classList.remove("dragover");
  });
  els.splitDropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    els.splitDropZone.classList.remove("dragover");
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) handleSplitAuditFile(file);
  });
}

els.uploadSplitBtn.addEventListener("click", () => {
  els.splitAuditFile.click();
});

els.splitAuditFile.addEventListener("change", async () => {
  const file = els.splitAuditFile.files && els.splitAuditFile.files[0];
  els.splitAuditFile.value = "";
  if (file) await handleSplitAuditFile(file);
});

els.applyGroupSplitBtn.addEventListener("click", () => {
  if (!latestRepair || !latestRepair.groupSplit.feasible) return;
  splitAuditToken += 1;
  labPanels.markDetectiveStep("repair");
  els.splitAuditInput.value = formatSplitCsv(latestRepair.groupSplit.records).trim();
  runCustomSplitAudit();
});

els.downloadGroupSplitBtn.addEventListener("click", () => {
  if (!latestRepair || !latestRepair.groupSplit.feasible) return;
  downloadBlob(
    formatSplitCsv(latestRepair.groupSplit.records),
    "text/csv;charset=utf-8",
    "pixel-alibi-group-split.csv",
  );
});

els.downloadLockedDropBtn.addEventListener("click", () => {
  if (!latestRepair || !latestRepair.lockedTestDrop.feasible) return;
  downloadBlob(
    formatSplitCsv(latestRepair.lockedTestDrop.records),
    "text/csv;charset=utf-8",
    "pixel-alibi-locked-test-clean.csv",
  );
});

const labPanels = createLabPanels(document, {
  onSelectStage(nextStage) {
    setStage(nextStage);
  },
  onStudyToggle(studyId, isOpen) {
    if (isOpen) {
      state.study = studyId;
    } else {
      const remaining = labPanels.getOpenStudies();
      if (state.study === studyId || !remaining.includes(state.study)) {
        state.study = remaining.length > 0 ? remaining[remaining.length - 1] : "none";
      }
    }
    syncUrl();
  },
  onToggleFlowExcluded() {
    if (isCustomEmpty() || !baselineResult) return;
    const next = !state.flowExcluded;
    if (next) labPanels.markDetectiveStep("exclude");
    setFlowExcluded(next, { animate: true, sync: true });
  },
  onSelectTileFromFlow(index) {
    selectTest(index);
  },
  onFocusTileFromFlow(index) {
    state.selectedTest = index;
    state.flowViewMode = "focus";
    state.flowViewModeExplicit = true;
    renderFocusView();
    syncUrl();
  },
  onInspectTileFromFlow(index) {
    state.stage = "investigate";
    renderAll();
    selectTest(index, { focus: true });
    els.inspectorPanel.scrollIntoView({ behavior: "smooth", block: "start" });
  },
  onRedrawRepro() {
    drawAuditChart(els.auditChartCanvas, latestBatchSummary);
  },
  onRedrawRand() {
    renderRandomization({ forceDraw: true });
  },
});

const initial = parseQuery(window.location.search);
const methodHash = window.location.hash;
const isMethodHash = /^#method-(0[1-9]|10)$/.test(methodHash);
state.stage = initial.stage
  ? normalizeStage(initial.stage)
  : isMethodHash
    ? "methodology"
    : initial.flipTrainIndex !== undefined
      ? "investigate"
      : "experiment";
if (initial.study) {
  state.study = initial.study;
  labPanels.openStudy(initial.study);
}
if (isMethodHash && state.stage === "methodology") {
  const targetMethod = document.getElementById(methodHash.slice(1));
  if (targetMethod) targetMethod.open = true;
}
if (initial.flowViewMode) {
  state.flowViewMode = initial.flowViewMode;
  state.flowViewModeExplicit = true;
}
loadExperiment({
  mode: initial.mode ?? "synthetic",
  pixelSeed: initial.seed ?? 1,
  labelRound: initial.labelRound ?? 0,
  conditionId: initial.conditionId ?? "overlap80",
  selectedTest: initial.test ?? 0,
  flipTrainIndex: initial.flipTrainIndex ?? null,
  view: initial.view ?? "accuracy",
  flowExcluded: initial.flowExcluded === true,
});
renderAll();
isHydrating = false;
syncUrl();
if (isMethodHash && state.stage === "methodology") {
  const targetMethod = document.getElementById(methodHash.slice(1));
  if (targetMethod) targetMethod.scrollIntoView({ block: "start" });
}

function scrollSmooth(targetEl) {
  if (!targetEl || typeof targetEl.scrollIntoView !== "function") return;
  const reduced =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  targetEl.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
}

function getLightboxFocusable() {
  return [...els.chartLightbox.querySelectorAll('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')];
}

function closeLightbox() {
  if (els.chartLightbox.hidden) return;
  els.chartLightbox.hidden = true;
  if (document.body && document.body.classList) {
    document.body.classList.remove("lightbox-open");
  }
  if (lastLightboxTrigger && typeof lastLightboxTrigger.focus === "function") {
    lastLightboxTrigger.focus();
  }
  lastLightboxTrigger = null;
}

document.querySelectorAll("[data-expand-chart]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const key = btn.dataset.expandChart;
    lastLightboxTrigger = btn;
    let title = null;
    if (key === "audit") {
      drawAuditChart(els.lightboxCanvas, latestBatchSummary);
      const batchSeeds = latestBatchSummary?.[0]?.seedCount;
      title = batchSeeds ? `${batchSeeds}-seed counterfactual leakage audit` : "Counterfactual leakage audit";
    } else if (key === "rand") {
      drawRandomizationChart(
        els.lightboxCanvas,
        !isCustomEmpty() && state.randActive ? latestRandResult : null,
        isCustomEmpty() ? "Upload a photo above to plot label randomization." : undefined,
      );
      title = "1,000-round label randomization distribution";
    } else {
      title = labPanels.renderChartTo(key, els.lightboxCanvas);
    }
    els.lightboxTitle.textContent = title || "Chart detail";
    els.chartLightbox.hidden = false;
    if (document.body && document.body.classList) {
      document.body.classList.add("lightbox-open");
    }
    if (els.lightboxScroll) els.lightboxScroll.scrollLeft = 0;
    els.lightboxCloseBtn.focus();
  });
});

if (els.lightboxScroll) {
  els.lightboxScroll.addEventListener("keydown", (event) => {
    const step = 80;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      els.lightboxScroll.scrollLeft += step;
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      els.lightboxScroll.scrollLeft = Math.max(0, els.lightboxScroll.scrollLeft - step);
    } else if (event.key === "Home") {
      event.preventDefault();
      els.lightboxScroll.scrollLeft = 0;
    } else if (event.key === "End") {
      event.preventDefault();
      els.lightboxScroll.scrollLeft = els.lightboxScroll.scrollWidth;
    }
  });
}

els.lightboxCloseBtn.addEventListener("click", closeLightbox);
els.chartLightbox.addEventListener("click", (event) => {
  if (event.target === els.chartLightbox) closeLightbox();
});

document.addEventListener("keydown", (event) => {
  if (!els.chartLightbox.hidden && event.key === "Tab") {
    const focusables = getLightboxFocusable();
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || !els.chartLightbox.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !els.chartLightbox.contains(active)) {
      event.preventDefault();
      first.focus();
    }
    return;
  }
  if (event.key !== "Escape") return;
  if (!els.chartLightbox.hidden) {
    event.preventDefault();
    closeLightbox();
  }
});

function wireSegmentedArrows(container) {
  if (!container) return;
  container.addEventListener("keydown", (event) => {
    const buttons = [...container.querySelectorAll("button:not(:disabled)")];
    if (buttons.length < 2) return;
    const idx = buttons.indexOf(document.activeElement);
    if (idx === -1) return;
    let nextIdx = -1;
    if (event.key === "ArrowRight") nextIdx = (idx + 1) % buttons.length;
    else if (event.key === "ArrowLeft") nextIdx = (idx + buttons.length - 1) % buttons.length;
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = buttons.length - 1;
    else return;
    event.preventDefault();
    buttons[nextIdx].focus();
  });
}

for (const group of [$("workspaceTabs"), els.conditionTabs, els.gridViewTabs]) {
  wireSegmentedArrows(group);
}

let resizeTimer = null;
window.addEventListener("resize", () => {
  if (resizeTimer !== null) clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    resizeTimer = null;
    labPanels.redrawCharts();
    if (state.stage === "evidence" && els.nestedRepro?.open) {
      drawAuditChart(els.auditChartCanvas, latestBatchSummary);
    }
    if (state.stage === "evidence" && els.nestedRand?.open) {
      drawRandomizationChart(
        els.randCanvas,
        !isCustomEmpty() && state.randActive ? latestRandResult : null,
        isCustomEmpty() ? "Upload a photo in Experiment mode to plot label randomization." : undefined,
      );
    }
  }, 150);
});
