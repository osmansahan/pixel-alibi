// Pixel Alibi interface. All numbers shown here are recomputed live with
// the modules in src/ — nothing is hard-coded from the 100-seed reference.
// Dynamic DOM content is always built with createElement/textContent (no innerHTML).

import { createExperiment } from "./experiment.mjs";
import { CONDITIONS } from "./split.mjs";
import { formatAuditCsv, runLeakageAudit, summarizeAuditBatch } from "./audit.mjs";
import {
  buildEvidence,
  DEFAULT_MAX_BYTES,
  EVIDENCE_V2_SCHEMA_VERSION,
  parseEvidenceText,
  replayEvidence,
} from "./evidence.mjs";
import {
  affectedDisplay,
  ATTRIBUTION_CLASSES,
  ATTRIBUTION_META,
  auditChartLayout,
  buildInspectorModel,
  buildQuery,
  expectedAccuracy,
  formatClearedFlipNotice,
  formatCount,
  formatPercent,
  GUIDED_PRESETS,
  heroCopyForRun,
  histogramChartModel,
  nextChangedTestIndex,
  parseQuery,
  pickUnusedTrainRow,
  sourceStripLayout,
  validateSeedInput,
  validateTrainRowInput,
} from "./ui.mjs";

const $ = (id) => document.getElementById(id);
const els = {
  heroScoreLine: $("heroScoreLine"),
  heroQuestion: $("heroQuestion"),
  investigateBtn: $("investigateBtn"),
  presetRow: $("presetRow"),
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
  inspectorTitle: $("inspectorTitle"),
  testCanvas: $("testCanvas"),
  trainCanvas: $("trainCanvas"),
  testCaption: $("testCaption"),
  trainCaption: $("trainCaption"),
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
  exportBtn: $("exportBtn"),
  importBtn: $("importBtn"),
  tamperDemoBtn: $("tamperDemoBtn"),
  importInput: $("importInput"),
  importResult: $("importResult"),
};

// Deterministic palette: pixel value 0..63 -> hue 155..218.
function hslToRgb(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}
const PALETTE = Array.from({ length: 64 }, (_, v) => {
  const [r, g, b] = hslToRgb(155 + v, 0.28, 0.30 + v * 0.0062);
  return `rgb(${r},${g},${b})`;
});

const state = {
  conditionId: "overlap80",
  selectedTest: 0,
  gridView: "accuracy",
  showAltCrop: false,
  flipTrainIndex: null,
  pendingTrainIndex: null,
  pendingForecast: null,
  flipOutcome: null,
  clearedFlipNotice: null,
};
let experiment = createExperiment({ pixelSeed: 1, labelRound: 0 });
let baselineResult = null;
let baselineAudit = null;
let currentResult = null;

// Live multi-seed reproduction state.
let activeWorker = null;
let fallbackTimer = null;
let batchRunning = false;
let batchRows = [];
let latestBatchSummary = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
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

function drawCrop(canvas, pixels) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 10; x++) {
      ctx.fillStyle = PALETTE[pixels[y * 10 + x]];
      ctx.fillRect(x, y, 1, 1);
    }
  }
}

function drawSourceStrip(model) {
  const canvas = els.sourceCanvas;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textBaseline = "alphabetic";

  const drawWindow = (ox, oy, s, rect, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.strokeRect(ox + rect.x * s + 2, oy + rect.y * s + 2, rect.w * s - 4, rect.h * s - 4);
  };
  const drawStrip = (sourceId, ox, oy, s) => {
    const pixels = experiment.sources[sourceId].pixels;
    for (let y = 0; y < 10; y++) {
      for (let x = 0; x < 20; x++) {
        ctx.fillStyle = PALETTE[pixels[y * 20 + x]];
        ctx.fillRect(ox + x * s, oy + y * s, s, s);
      }
    }
  };
  const hatch = (ox, oy, s, rect) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox + rect.x * s, oy + rect.y * s, rect.w * s, rect.h * s);
    ctx.clip();
    ctx.strokeStyle = "rgba(24,34,46,0.65)";
    ctx.lineWidth = 2;
    const x0 = ox + rect.x * s;
    const y0 = oy + rect.y * s;
    const x1 = x0 + rect.w * s;
    const y1 = y0 + rect.h * s;
    for (let d = -rect.h * s; d < rect.w * s + rect.h * s; d += 7) {
      ctx.beginPath();
      ctx.moveTo(x0 + d, y1);
      ctx.lineTo(x0 + d + rect.h * s, y0);
      ctx.stroke();
    }
    ctx.restore();
  };

  const layout = sourceStripLayout(model.sameSourceChosen);
  if (layout.mode === "same") {
    ctx.fillStyle = "#33414f";
    ctx.font = "bold 12px system-ui, sans-serif";
    ctx.fillText(`SOURCE #${model.testEntry.sourceId + 1} (20 x 10)`, layout.labelX, layout.labelY);
    drawStrip(model.testEntry.sourceId, layout.stripX, layout.stripY, layout.scale);
    drawWindow(layout.stripX, layout.stripY, layout.scale, model.testEntry.rect, "#1757a8");
    drawWindow(layout.stripX, layout.stripY, layout.scale, model.chosenEntry.rect, "#d95f06");
    if (model.sharedPixelsWithChosen > 0) {
      const ix = Math.max(model.testEntry.rect.x, model.chosenEntry.rect.x);
      const iw = Math.min(
        model.testEntry.rect.x + model.testEntry.rect.w,
        model.chosenEntry.rect.x + model.chosenEntry.rect.w,
      ) - ix;
      if (iw > 0) hatch(layout.stripX, layout.stripY, layout.scale, { x: ix, y: 0, w: iw, h: 10 });
    }
  } else {
    ctx.font = "bold 11px system-ui, sans-serif";
    ctx.fillStyle = "#1757a8";
    ctx.fillText(`TEST SOURCE #${model.testEntry.sourceId + 1}`, layout.testLabelX, layout.testLabelY);
    drawStrip(model.testEntry.sourceId, layout.testStripX, layout.testStripY, layout.scale);
    drawWindow(layout.testStripX, layout.testStripY, layout.scale, model.testEntry.rect, "#1757a8");
    ctx.fillStyle = "#d95f06";
    ctx.fillText(`TRAIN SOURCE #${model.chosenEntry.sourceId + 1}`, layout.trainLabelX, layout.trainLabelY);
    drawStrip(model.chosenEntry.sourceId, layout.trainStripX, layout.trainStripY, layout.scale);
    drawWindow(layout.trainStripX, layout.trainStripY, layout.scale, model.chosenEntry.rect, "#d95f06");
  }
}

function drawHistogram(testPixels, trainPixels) {
  const canvas = els.histCanvas;
  const ctx = canvas.getContext("2d");
  const model = histogramChartModel(testPixels, trainPixels);
  els.histCaption.textContent =
    `64 colour bins (0–63) · blue = test tile, orange = chosen train crop · squared Euclidean distance = ${model.distance}`;
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  const padTop = 8;
  const padBottom = 14;
  const innerH = h - padTop - padBottom;
  const slotW = w / model.bins;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);

  // Subtle baseline.
  ctx.strokeStyle = "#d7ccb5";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h - padBottom + 0.5);
  ctx.lineTo(w, h - padBottom + 0.5);
  ctx.stroke();

  for (let b = 0; b < model.bins; b++) {
    const x = b * slotW;
    const tVal = model.testHist[b];
    const rVal = model.trainHist[b];
    if (tVal > 0) {
      const barH = (tVal / model.maxBin) * innerH;
      ctx.fillStyle = "#1757a8";
      ctx.fillRect(x + 0.5, h - padBottom - barH, Math.max(1.5, slotW * 0.44), barH);
    }
    if (rVal > 0) {
      const barH = (rVal / model.maxBin) * innerH;
      ctx.fillStyle = "#d95f06";
      ctx.fillRect(x + slotW * 0.48, h - padBottom - barH, Math.max(1.5, slotW * 0.44), barH);
    }
  }

  ctx.fillStyle = "#5d6b78";
  ctx.font = "10px system-ui, sans-serif";
  ctx.fillText("0", 4, h - 2);
  ctx.fillText("bin", w / 2 - 8, h - 2);
  ctx.fillText("63", w - 16, h - 2);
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

function renderHero() {
  if (!currentResult || !baselineAudit) return;
  const copy = heroCopyForRun(currentResult, baselineAudit);
  els.heroScoreLine.textContent = copy.scoreLine;
  els.heroQuestion.textContent = copy.questionLine;

  els.statAccuracy.textContent = formatPercent(currentResult.correctCount, 64);
  els.statCorrect.textContent =
    `${formatCount(currentResult.correctCount, 64)} correct` +
    (state.flipTrainIndex !== null
      ? ` after your flip (baseline ${baselineResult.correctCount} / 64)`
      : "");
  els.statSameSource.textContent = formatCount(currentResult.sameSourceCount, 64);
  els.statExcluded.textContent = formatPercent(baselineAudit.excludedCorrect, baselineAudit.total);
  els.statExcludedDetail.textContent =
    `${formatCount(baselineAudit.excludedCorrect, baselineAudit.total)} · -${baselineAudit.accuracyDropPP.toFixed(2)} pp · placebo ${formatCount(baselineAudit.placeboCorrect, baselineAudit.total)}` +
    (state.flipTrainIndex !== null ? " (baseline)" : "");

  els.statState.textContent =
    state.flipTrainIndex !== null
      ? `Flip applied: train #${state.flipTrainIndex + 1}`
      : "Clean baseline";
  els.statMeta.textContent =
    `Seed ${experiment.pixelSeed} · Label round ${experiment.labelRound + 1} · ${currentResult.condition.label}`;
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
    drawCrop(els.altCanvas, altEntry.pixels);
    els.altCropCaption.textContent =
      `Train #${altEntry.index + 1} · source #${altEntry.sourceId + 1} · label ${baselineResult.trainLabels[altEntry.index]} · distance ${row.excludedDistance}` +
      (row.excludedIndex === null ? " (same as original — no same-source row exists)" : "");
  }
}

function renderInspector() {
  if (!currentResult || !baselineAudit) return;
  const model = buildInspectorModel(currentResult, state.selectedTest);
  const t = model.testIndex + 1;
  els.inspectorTitle.textContent =
    `Tile #${t} — the model copied train #${model.chosenIndex + 1}`;
  drawCrop(els.testCanvas, model.testEntry.pixels);
  drawCrop(els.trainCanvas, model.chosenEntry.pixels);
  els.testCaption.textContent = `Tile #${t} · source #${model.testEntry.sourceId + 1} · true label ${model.testLabel}`;
  els.trainCaption.textContent =
    `Train #${model.chosenIndex + 1} · source #${model.chosenEntry.sourceId + 1} · label ${model.chosenLabel}` +
    (model.chosenLabelFlipped ? " (flipped by you)" : "");
  drawSourceStrip(model);
  drawHistogram(model.testEntry.pixels, model.chosenEntry.pixels);
  renderTileAudit(baselineAudit);

  els.sourceCaption.textContent = model.sameSourceChosen
    ? `One source image. Blue outline = test window, orange outline = chosen training window, hatched = ${model.sharedPixelsWithChosen} shared pixels.`
    : model.designedEntry
      ? `The chosen training crop comes from a different source image, so they share 0 pixels. The crop designed for this tile was train #${model.designedIndex + 1} — the model did not choose it.`
      : `The chosen training crop comes from a different source image, so they share 0 pixels. In Unseen regions every training crop comes from a new source.`;

  const labelNodes = [document.createTextNode(`${model.chosenLabel}`)];
  if (model.chosenLabelFlipped) {
    labelNodes.push(document.createTextNode(" "), el("span", "val-flipped", "(your flip)"));
  }

  els.factList.replaceChildren(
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
  );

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
      btn.setAttribute(
        "aria-label",
        `Test tile ${i + 1}: ${meta.label}. Activate to inspect.`,
      );
    } else {
      badge.className = "badge " + (result.correct[i] ? "badge-ok" : "badge-bad");
      badge.textContent = result.correct[i] ? "✓" : "✗";
      btn.setAttribute(
        "aria-label",
        `Test tile ${i + 1}: ${result.correct[i] ? "correct" : "wrong"}, prediction ${result.predictions[i]}, true label ${entry.label}. Activate to inspect.`,
      );
    }

    btn.className = cls;
    btn.dataset.index = String(i);
    if (i === state.selectedTest) btn.setAttribute("aria-current", "true");

    const canvas = document.createElement("canvas");
    canvas.width = 10;
    canvas.height = 10;
    canvas.setAttribute("aria-hidden", "true");
    drawCrop(canvas, entry.pixels);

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
    const result = experiment.run(condition.id);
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

function drawAuditChart(summary) {
  const canvas = els.auditChartCanvas;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const layout = auditChartLayout(canvas.width, canvas.height);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, layout.width, layout.height);

  // Horizontal grid lines (40%, 50% chance, 60%, 80%, 100%).
  ctx.font = "11px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  for (const pct of [40, 50, 60, 80, 100]) {
    const y = layout.yForPct(pct);
    ctx.save();
    ctx.strokeStyle = pct === 50 ? "#64748b" : "#e5decb";
    ctx.lineWidth = pct === 50 ? 1.5 : 1;
    if (pct === 50) ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(layout.plotLeft, y);
    ctx.lineTo(layout.plotRight, y);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = pct === 50 ? "#334155" : "#5d6b78";
    ctx.textAlign = "right";
    ctx.fillText(`${pct}%`, layout.plotLeft - 8, y);
  }

  // Vertical divider isolating Unseen from same-source conditions.
  ctx.save();
  ctx.strokeStyle = "#cbd5e1";
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(layout.dividerX, layout.plotTop);
  ctx.lineTo(layout.dividerX, layout.plotBottom);
  ctx.stroke();
  ctx.restore();

  // Axes labels.
  ctx.fillStyle = "#334155";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (const cid of [...layout.overlapConditionIds, layout.unseenConditionId]) {
    const cond = CONDITIONS.find((c) => c.id === cid);
    const x = layout.xForCondition(cid);
    ctx.fillText(cond.shortLabel, x, layout.plotBottom + 10);
  }
  ctx.fillStyle = "#5d6b78";
  ctx.font = "10.5px system-ui, sans-serif";
  ctx.fillText("Same-source overlap", (layout.plotLeft + layout.dividerX) / 2, layout.plotBottom + 30);
  ctx.fillText("Disjoint", layout.unseenX, layout.plotBottom + 30);

  // Legend at top.
  const series = [
    { key: "baselinePct", label: "Baseline", color: "#1757a8", marker: "circle", width: 3.5, dash: [] },
    { key: "placeboPct", label: "Placebo excluded", color: "#64748b", marker: "square", width: 2, dash: [6, 4] },
    { key: "excludedPct", label: "Same-source excluded", color: "#7c3aed", marker: "diamond", width: 2.5, dash: [] },
  ];
  let lx = layout.plotLeft;
  ctx.font = "11px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  for (const s of series) {
    ctx.fillStyle = s.color;
    ctx.fillRect(lx, 10, 10, 10);
    ctx.fillStyle = "#18222e";
    ctx.fillText(s.label, lx + 15, 15);
    lx += ctx.measureText(s.label).width + 34;
  }

  if (!summary || summary.length === 0) {
    ctx.fillStyle = "#5d6b78";
    ctx.textAlign = "center";
    ctx.font = "13px system-ui, sans-serif";
    ctx.fillText("Press 'Run 100 experiments' to plot live results", layout.plotLeft + layout.plotWidth / 2, layout.plotTop + layout.plotHeight / 2);
    return;
  }

  const byId = new Map(summary.map((s) => [s.conditionId, s]));
  for (const s of series) {
    ctx.save();
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width;
    ctx.setLineDash(s.dash);
    ctx.beginPath();
    layout.overlapConditionIds.forEach((cid, idx) => {
      const entry = byId.get(cid);
      const x = layout.xForCondition(cid);
      const y = layout.yForPct(entry ? entry[s.key] : 50);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.restore();

    // Draw markers on all six conditions (unseen plotted separately past divider).
    for (const cid of [...layout.overlapConditionIds, layout.unseenConditionId]) {
      const entry = byId.get(cid);
      if (!entry) continue;
      const x = layout.xForCondition(cid);
      const y = layout.yForPct(entry[s.key]);
      ctx.fillStyle = s.color;
      if (s.marker === "square") {
        ctx.fillRect(x - 4, y - 4, 8, 8);
      } else if (s.marker === "diamond") {
        ctx.beginPath();
        ctx.moveTo(x, y - 5);
        ctx.lineTo(x + 5, y);
        ctx.lineTo(x, y + 5);
        ctx.lineTo(x - 5, y);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(x, y, 4.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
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
  for (const h of ["Condition", "Seeds", "Baseline", "Same-source excluded", "Placebo", "Changed", "Drop (pp)"]) {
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
    );
    tbody.append(tr);
  }
  table.append(thead, tbody);
  els.batchTableWrap.replaceChildren(table);
  els.batchTableWrap.hidden = false;
}

function renderAll() {
  const activeConditionInBars =
    typeof document !== "undefined" && els.compareBars.contains(document.activeElement);
  baselineResult = experiment.run(state.conditionId);
  baselineAudit = runLeakageAudit(baselineResult);
  currentResult =
    state.flipTrainIndex === null
      ? baselineResult
      : experiment.run(state.conditionId, { flipTrainIndex: state.flipTrainIndex });

  renderHero();
  renderAuditPanel(baselineAudit);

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
  syncUrl();
}

function selectTest(index, { focus = false } = {}) {
  if (!Number.isInteger(index) || index < 0 || index > 63) return;
  state.selectedTest = index;
  state.pendingForecast = null;
  state.pendingTrainIndex = null;
  updateSelectionClasses();
  renderInspector();
  highlightAffected();
  syncUrl();
  if (focus) {
    const tile = els.testGrid.querySelector(`.tile[data-index="${index}"]`);
    if (tile) tile.focus();
  }
}

function setGridView(view) {
  if (view !== "accuracy" && view !== "attribution") return;
  state.gridView = view;
  renderAll();
}

function setCondition(conditionId) {
  if (conditionId === state.conditionId && state.flipTrainIndex === null) {
    renderAll();
    return;
  }
  const reason = conditionId === state.conditionId ? "resetting the condition" : "switching condition";
  state.conditionId = conditionId;
  clearFlipState({ reason });
  renderAll();
}

function applySeedValue(value) {
  experiment = createExperiment({ pixelSeed: value, labelRound: 0 });
  clearFlipState({ reason: "changing pixel seed" });
  els.seedInput.value = String(value);
  clearSeedError();
  renderAll();
}

function loadExperiment({
  pixelSeed = 1,
  labelRound = 0,
  conditionId = "overlap80",
  selectedTest = 0,
  flipTrainIndex = null,
  view = state.gridView,
} = {}) {
  experiment = createExperiment({ pixelSeed, labelRound });
  state.conditionId = conditionId;
  state.selectedTest = selectedTest;
  state.gridView = view === "attribution" ? "attribution" : "accuracy";
  clearFlipState();
  if (flipTrainIndex !== null) {
    const trial = experiment.flipTrial(conditionId, flipTrainIndex);
    state.flipTrainIndex = trial.trainIndex;
    state.flipOutcome = trial;
  }
  els.seedInput.value = String(experiment.pixelSeed);
  clearSeedError();
}

function applyPreset(preset) {
  let flipTrainIndex = preset.flipTrainIndex ?? null;
  if (preset.flipUnused) {
    const tempExp = createExperiment({ pixelSeed: preset.pixelSeed, labelRound: preset.labelRound });
    flipTrainIndex = pickUnusedTrainRow(tempExp.run(preset.conditionId));
  }
  loadExperiment({
    pixelSeed: preset.pixelSeed,
    labelRound: preset.labelRound,
    conditionId: preset.conditionId,
    selectedTest: preset.selectedTest ?? 0,
    flipTrainIndex,
    view: preset.view ?? "accuracy",
  });
  renderAll();
}

function syncUrl() {
  if (typeof window === "undefined" || !window.history || !window.location) return;
  const query = buildQuery({
    pixelSeed: experiment.pixelSeed,
    labelRound: experiment.labelRound,
    conditionId: state.conditionId,
    selectedTest: state.selectedTest,
    flipTrainIndex: state.flipTrainIndex,
    view: state.gridView,
  });
  const { pathname, search, hash } = window.location;
  const next = `${pathname}${query}${hash}`;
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

function renderImportStatus(badgeClass, badgeText, nodes) {
  const badge = el("span", badgeClass, badgeText);
  els.importResult.replaceChildren(badge, document.createTextNode(" "), ...nodes);
}

// ---- Guided presets & hero CTA -------------------------------------------
els.investigateBtn.addEventListener("click", () => {
  els.auditPanel.scrollIntoView({ behavior: "smooth", block: "start" });
  els.auditPanel.focus({ preventScroll: true });
});

for (const preset of GUIDED_PRESETS) {
  const btn = el("button", "btn preset-btn", preset.label);
  btn.type = "button";
  btn.dataset.presetId = preset.id;
  btn.addEventListener("click", () => applyPreset(preset));
  els.presetRow.appendChild(btn);
}

// ---- Audit panel buttons -------------------------------------------------
els.inspectAffectedBtn.addEventListener("click", () => {
  const next = nextChangedTestIndex(baselineAudit, state.selectedTest);
  if (next !== null) selectTest(next, { focus: true });
});

els.openAttributionBtn.addEventListener("click", () => {
  setGridView("attribution");
  els.testGrid.scrollIntoView({ behavior: "smooth", block: "center" });
});

// ---- Grid view toggle ----------------------------------------------------
els.gridViewTabs.querySelectorAll("button").forEach((btn) => {
  btn.addEventListener("click", () => setGridView(btn.dataset.view));
});

// ---- Alternative crop toggle ---------------------------------------------
els.toggleAltCropBtn.addEventListener("click", () => {
  state.showAltCrop = !state.showAltCrop;
  if (baselineAudit) renderTileAudit(baselineAudit);
});

// ---- Condition tabs ------------------------------------------------------
for (const condition of CONDITIONS) {
  const btn = el("button", "", condition.label);
  btn.type = "button";
  btn.dataset.conditionId = condition.id;
  btn.setAttribute("aria-pressed", String(condition.id === state.conditionId));
  btn.addEventListener("click", () => setCondition(condition.id));
  els.conditionTabs.appendChild(btn);
}

// ---- Seed controls -------------------------------------------------------
function showSeedError(message) {
  els.seedError.textContent = message;
  els.seedError.hidden = false;
  els.seedInput.setAttribute("aria-invalid", "true");
}

els.seedForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const checked = validateSeedInput(els.seedInput.value);
  if (!checked.ok) {
    showSeedError(checked.message);
    return;
  }
  applySeedValue(checked.value);
});

els.seedInput.addEventListener("input", clearSeedError);

els.seedInput.addEventListener("change", () => {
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
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  els.seedInput.value = String(value[0]);
  applySeedValue(value[0]);
});

els.redrawBtn.addEventListener("click", () => {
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
  if (experiment.labelRound >= 100000) {
    showSeedError("Label round limit reached for this seed. Apply a new pixel seed to continue.");
    return;
  }
  experiment = experiment.withLabelRound(experiment.labelRound + 1);
  clearFlipState({ reason: "redrawing labels" });
  renderAll();
});

// ---- Grid keyboard navigation --------------------------------------------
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

// ---- Flip flow -----------------------------------------------------------
els.flipPreviewBtn.addEventListener("click", () => {
  if (!currentResult || state.flipTrainIndex !== null) return;
  const model = buildInspectorModel(currentResult, state.selectedTest);
  setPendingForecast(model.chosenIndex);
});

els.flipUnusedBtn.addEventListener("click", () => {
  if (!currentResult || state.flipTrainIndex !== null) return;
  const unused = pickUnusedTrainRow(currentResult);
  if (unused !== null) setPendingForecast(unused);
});

els.flipRowForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!currentResult || state.flipTrainIndex !== null) return;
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
  state.pendingForecast = null;
  state.pendingTrainIndex = null;
  clearRowError();
  renderInspector();
  highlightAffected();
  els.flipPreviewBtn.focus();
});

els.flipApplyBtn.addEventListener("click", () => {
  if (state.pendingTrainIndex === null) return;
  const trial = experiment.flipTrial(state.conditionId, state.pendingTrainIndex);
  state.flipTrainIndex = trial.trainIndex;
  state.flipOutcome = trial;
  state.pendingForecast = null;
  state.pendingTrainIndex = null;
  state.clearedFlipNotice = null;
  currentResult = trial.after;
  renderAll();
  els.undoFlipBtn.focus();
});

els.undoFlipBtn.addEventListener("click", () => {
  clearFlipState();
  renderAll();
  els.flipPreviewBtn.focus();
});

// ---- Browser 100-seed batch runner ---------------------------------------
function stopBatchHandles() {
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
  els.batchStatus.textContent = statusText;
}

function applyBatchProgress(completed, total, summary) {
  els.batchProgress.max = total;
  els.batchProgress.value = completed;
  els.batchStatus.textContent = `Running seed ${completed} / ${total} (${completed * 6 * 64} queries across 3 protocols)...`;
  latestBatchSummary = summary;
  drawAuditChart(summary);
  renderBatchTable(summary);
}

function runFallbackBatch(seedCount, labelRound) {
  let seed = 1;
  const step = () => {
    if (!batchRunning) return;
    try {
      const end = Math.min(seedCount, seed + 1);
      for (; seed <= end; seed++) {
        const exp = createExperiment({ pixelSeed: seed, labelRound });
        for (const condition of CONDITIONS) {
          const audit = runLeakageAudit(exp.run(condition.id));
          batchRows.push({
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
      const completed = seed - 1;
      const summary = summarizeAuditBatch(batchRows);
      applyBatchProgress(completed, seedCount, summary);
      if (completed >= seedCount) {
        finishBatchUi(`Done: ${seedCount} seeds (${seedCount * 6 * 64} test queries × 3 protocols).`);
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
  batchRows = [];
  latestBatchSummary = null;
  els.batchError.hidden = true;
  els.batchError.textContent = "";
  els.runBatchBtn.disabled = true;
  els.cancelBatchBtn.disabled = false;
  els.exportCsvBtn.disabled = true;
  els.batchProgress.max = seedCount;
  els.batchProgress.value = 0;
  els.batchStatus.textContent = `Starting ${seedCount} experiments (label round ${experiment.labelRound + 1})...`;

  const labelRound = experiment.labelRound;
  if (typeof Worker === "function") {
    try {
      const worker = new Worker(new URL("./audit-worker.mjs", import.meta.url), { type: "module" });
      activeWorker = worker;
      worker.onmessage = ({ data }) => {
        if (!batchRunning) return;
        if (data.type === "progress") {
          applyBatchProgress(data.completed, data.total, data.summary);
        } else if (data.type === "complete") {
          batchRows = data.rows;
          applyBatchProgress(data.seedCount, data.seedCount, data.summary);
          finishBatchUi(`Done: ${data.seedCount} seeds (${(data.seedCount * 6 * 64).toLocaleString("en-US")} test queries × 3 protocols).`);
        } else if (data.type === "error") {
          els.batchError.textContent = `Worker error: ${data.message}`;
          els.batchError.hidden = false;
          finishBatchUi("Batch stopped due to a worker error.");
        }
      };
      worker.onerror = (event) => {
        if (!batchRunning) return;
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
  runFallbackBatch(seedCount, labelRound);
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
  const csv = formatAuditCsv(batchRows);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `pixel-alibi-audit-${Math.floor(batchRows.length / CONDITIONS.length)}seeds.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

// ---- Export / verify / tamper demo ---------------------------------------
function currentEvidenceObject() {
  return buildEvidence(experiment, currentResult, {
    forecast: state.flipOutcome ? state.flipOutcome.forecast : null,
    actualChanged: state.flipOutcome ? state.flipOutcome.actualChanged : null,
    audit: state.flipTrainIndex === null ? baselineAudit : null,
    schemaVersion: EVIDENCE_V2_SCHEMA_VERSION,
  });
}

els.exportBtn.addEventListener("click", () => {
  if (!currentResult) return;
  const evidence = currentEvidenceObject();
  const text = JSON.stringify(evidence, null, 2);
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download =
    `pixel-alibi-v2-seed${evidence.pixelSeed}-round${evidence.labelRound + 1}-${evidence.conditionId}` +
    (evidence.flippedTrainIndex !== null ? `-flip${evidence.flippedTrainIndex + 1}` : "") +
    ".json";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

els.tamperDemoBtn.addEventListener("click", () => {
  if (!currentResult) return;
  const tampered = JSON.parse(JSON.stringify(currentEvidenceObject()));
  let description;
  if (tampered.schemaVersion === EVIDENCE_V2_SCHEMA_VERSION && tampered.audit !== null) {
    tampered.audit.excludedNeighbours[0] = (tampered.audit.excludedNeighbours[0] + 1) % 128;
    description = "Tampered in-memory copy (altered audit.excludedNeighbours[0]).";
  } else {
    tampered.predictions[5] = 1 - tampered.predictions[5];
    description = "Tampered in-memory copy (flipped predictions[5]).";
  }
  const outcome = replayEvidence(tampered);
  if (!outcome.ok) {
    const where = outcome.index !== undefined ? ` at index ${outcome.index}` : "";
    const detail =
      outcome.message ??
      `stored ${JSON.stringify(outcome.stored)} != recomputed ${JSON.stringify(outcome.recomputed)}`;
    renderImportStatus("fail", "Verification failed.", [
      document.createTextNode(
        `${description} Caught field "${outcome.field}"${where}: ${detail}. The experiment on screen is unchanged.`,
      ),
    ]);
  }
});

els.importBtn.addEventListener("click", () => {
  els.importInput.click();
});

els.importInput.addEventListener("change", async () => {
  const file = els.importInput.files && els.importInput.files[0];
  els.importInput.value = "";
  if (!file) return;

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
    evidence = parseEvidenceText(await file.text());
  } catch (err) {
    showFailure(`Field "${err.field ?? "file"}": ${err.message}`);
    return;
  }

  const outcome = replayEvidence(evidence);
  if (!outcome.ok) {
    const where = outcome.index !== undefined ? ` at index ${outcome.index}` : "";
    const detail =
      outcome.message ??
      `stored ${JSON.stringify(outcome.stored)} != recomputed ${JSON.stringify(outcome.recomputed)}`;
    showFailure(`Field "${outcome.field}"${where}: ${detail}.`);
    return;
  }

  const loadBtn = el("button", "btn", "Load this verified experiment");
  loadBtn.type = "button";
  loadBtn.addEventListener("click", () => {
    loadExperiment({
      pixelSeed: evidence.pixelSeed,
      labelRound: evidence.labelRound,
      conditionId: evidence.conditionId,
      selectedTest: 0,
      flipTrainIndex: evidence.flippedTrainIndex,
    });
    renderAll();
    renderImportStatus("pass", "Loaded.", [
      document.createTextNode(
        `Showing seed ${evidence.pixelSeed}, label round ${evidence.labelRound + 1}` +
          (evidence.flippedTrainIndex !== null ? `, with train #${evidence.flippedTrainIndex + 1} flipped.` : "."),
      ),
    ]);
  });

  const auditNote = outcome.summary.auditSummary
    ? ` Audit: ${outcome.summary.auditSummary.baselineCorrect}→${outcome.summary.auditSummary.excludedCorrect}/64 excluded.`
    : "";
  renderImportStatus("pass", "Verification passed.", [
    document.createTextNode(
      `Schema v${outcome.summary.schemaVersion} replays exactly: seed ${outcome.summary.pixelSeed}, label round ${outcome.summary.labelRound + 1}, ` +
        `${outcome.summary.correctCount} / 64 correct.${auditNote} `,
    ),
    loadBtn,
  ]);
});

// Open the experiment described by the URL (if any) instead of always seed 1.
const initial = parseQuery(window.location.search);
loadExperiment({
  pixelSeed: initial.seed ?? 1,
  labelRound: initial.labelRound ?? 0,
  conditionId: initial.conditionId ?? "overlap80",
  selectedTest: initial.test ?? 0,
  flipTrainIndex: initial.flipTrainIndex ?? null,
  view: initial.view ?? "accuracy",
});
renderAll();
drawAuditChart(latestBatchSummary);
