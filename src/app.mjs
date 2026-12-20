// Pixel Alibi interface. All numbers shown here are recomputed live with
// the modules in src/ — nothing is hard-coded from the 100-seed reference.

import { createExperiment } from "./experiment.mjs";
import { CONDITIONS } from "./split.mjs";
import { buildEvidence, parseEvidenceText, replayEvidence, DEFAULT_MAX_BYTES } from "./evidence.mjs";
import {
  affectedDisplay,
  buildInspectorModel,
  buildQuery,
  expectedAccuracy,
  formatClearedFlipNotice,
  formatCount,
  formatPercent,
  parseQuery,
  pickUnusedTrainRow,
  sourceStripLayout,
  validateSeedInput,
  validateTrainRowInput,
} from "./ui.mjs";

const $ = (id) => document.getElementById(id);
const els = {
  statAccuracy: $("statAccuracy"),
  statCorrect: $("statCorrect"),
  statSameSource: $("statSameSource"),
  statExpected: $("statExpected"),
  statExpectedDetail: $("statExpectedDetail"),
  statState: $("statState"),
  statMeta: $("statMeta"),
  statNotice: $("statNotice"),
  conditionTabs: $("conditionTabs"),
  conditionNote: $("conditionNote"),
  seedForm: $("seedForm"),
  seedInput: $("seedInput"),
  seedError: $("seedError"),
  randomSeedBtn: $("randomSeedBtn"),
  redrawBtn: $("redrawBtn"),
  labelRoundNote: $("labelRoundNote"),
  testGrid: $("testGrid"),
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
  exportBtn: $("exportBtn"),
  importBtn: $("importBtn"),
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
  flipTrainIndex: null,
  pendingTrainIndex: null,
  pendingForecast: null,
  flipOutcome: null,
  clearedFlipNotice: null,
};
let experiment = createExperiment({ pixelSeed: 1, labelRound: 0 });
let baselineResult = null;
let currentResult = null;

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

function factRow(label, valueHtml) {
  return `<div class="fact"><dt>${label}</dt><dd>${valueHtml}</dd></div>`;
}

function renderInspector() {
  if (!currentResult) return;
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

  els.sourceCaption.textContent = model.sameSourceChosen
    ? `One source image. Blue outline = test window, orange outline = chosen training window, hatched = ${model.sharedPixelsWithChosen} shared pixels.`
    : model.designedEntry
      ? `The chosen training crop comes from a different source image, so they share 0 pixels. The crop designed for this tile was train #${model.designedIndex + 1} — the model did not choose it.`
      : `The chosen training crop comes from a different source image, so they share 0 pixels. In Unseen regions every training crop comes from a new source.`;

  const flipNote = model.chosenLabelFlipped
    ? ` <span class="val-flipped">(your flip)</span>`
    : "";
  els.factList.innerHTML = [
    factRow("True label (scoring only)", `${model.testLabel}`),
    factRow("Model prediction", `${model.prediction}`),
    factRow("Result", model.correct ? `<span class="val-ok">&#10003; Correct</span>` : `<span class="val-bad">&#10007; Wrong</span>`),
    factRow("Nearest training crop", `Train #${model.chosenIndex + 1} (source #${model.chosenEntry.sourceId + 1})`),
    factRow("That crop&rsquo;s label", `${model.chosenLabel}${flipNote}`),
    factRow("Squared histogram distance", `${model.distance}`),
    factRow("Same source as the tile?", model.sameSourceChosen ? `Yes — source #${model.testEntry.sourceId + 1}` : "No — different source"),
    factRow("Pixels shared with chosen crop", `${model.sharedPixelsWithChosen} / 100`),
    model.designedEntry
      ? factRow("Designed pair for this tile", `Train #${model.designedIndex + 1} (${model.sharedPixelsWithDesigned} / 100 shared)`)
      : factRow("Designed pair for this tile", "None — unseen control"),
    model.designedEntry
      ? factRow("Did the model choose the designed pair?", model.designedIsChosen ? "Yes" : "No")
      : factRow("Did the model choose the designed pair?", "—"),
  ].join("");

  renderFlipArea(model);
  renderWhy();
}

function renderWhy() {
  if (!baselineResult) return;
  const same = baselineResult.sameSourceCount;
  const correct = baselineResult.correctCount;
  const otherTotal = 64 - same;
  const otherCorrect = correct - same; // same-source neighbours are always correct pre-flip
  const expected = expectedAccuracy(same, 64);
  els.statExpected.textContent = `${Math.round(expected * 10000) / 100}%`;
  els.statExpectedDetail.textContent =
    `0.5 + 0.5 × q, with q = ${same} / 64 same-source neighbours (baseline)`;
  els.whyText.innerHTML =
    `In the clean baseline, <strong>${same} of 64</strong> predictions retrieved a training crop from the tile&rsquo;s own source image. ` +
    `Both crops inherit the same coin-flip label from that source, so those ${same} are correct by construction. ` +
    `The other ${otherTotal} split <strong>${otherCorrect} / ${otherTotal}</strong> — chance. ` +
    `Equivalently: if neighbour choice is label-blind, expected accuracy is 0.5 + 0.5&thinsp;q = <strong>${Math.round(expected * 10000) / 100}%</strong> here, against <strong>${correct} / 64</strong> measured. ` +
    (state.flipTrainIndex !== null
      ? `Your flip is excluded from this decomposition, since it changes copied answers, not neighbour choices.`
      : `Flip the chosen training label above and watch which of these predictions change.`);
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
    els.flipPreviewBtn.textContent =
      `Forecast: flip train #${model.chosenIndex + 1} label`;
    if (state.pendingForecast !== null) {
      const tn = state.pendingTrainIndex + 1;
      els.flipForecastText.innerHTML =
        state.pendingForecast.length === 0
          ? `<strong>Forecast:</strong> no prediction depends on train #${tn}. Applying the flip should change nothing.`
          : `<strong>Forecast:</strong> train #${tn} is the chosen neighbour for ${tilesText(state.pendingForecast)}. Flipping its label should change exactly those predictions.`;
    }
  } else if (state.flipOutcome) {
    const o = state.flipOutcome;
    els.flipResultText.innerHTML =
      `<strong>Applied:</strong> train #${o.trainIndex + 1} flipped. ` +
      `Forecast said ${tilesText(o.forecast)}; the recomputation changed ${tilesText(o.actualChanged)}.` +
      (o.matches
        ? `<span class="match-badge">Forecast = reality &#10003;</span>`
        : `<span class="match-badge" style="background:#b3261e">Mismatch!</span>`) +
      `<br>Neighbour choices and distances did not move — only the copied answers did.`;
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

function buildGrid(result) {
  els.testGrid.innerHTML = "";
  result.test.forEach((entry, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tile" + (i === state.selectedTest ? " selected" : "");
    btn.dataset.index = String(i);
    btn.setAttribute(
      "aria-label",
      `Test tile ${i + 1}: ${result.correct[i] ? "correct" : "wrong"}, prediction ${result.predictions[i]}, true label ${entry.label}. Activate to inspect.`,
    );
    if (i === state.selectedTest) btn.setAttribute("aria-current", "true");

    const canvas = document.createElement("canvas");
    canvas.width = 10;
    canvas.height = 10;
    canvas.setAttribute("aria-hidden", "true");
    drawCrop(canvas, entry.pixels);

    const badge = document.createElement("span");
    badge.className = "badge " + (result.correct[i] ? "badge-ok" : "badge-bad");
    badge.setAttribute("aria-hidden", "true");
    badge.textContent = result.correct[i] ? "✓" : "✗";

    const num = document.createElement("span");
    num.className = "tile-num";
    num.setAttribute("aria-hidden", "true");
    num.textContent = String(i + 1);

    btn.append(canvas, badge, num);
    btn.addEventListener("click", () => selectTest(i));
    els.testGrid.appendChild(btn);
  });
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
  els.compareBars.innerHTML = "";
  for (const condition of CONDITIONS) {
    const result = experiment.run(condition.id);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "compare-row";
    btn.dataset.conditionId = condition.id;
    btn.setAttribute("aria-pressed", String(condition.id === state.conditionId));

    const samePct = (result.sameSourceCount / 64) * 100;
    const correctPct = (result.correctCount / 64) * 100;
    const restPct = Math.max(0, correctPct - samePct);
    btn.innerHTML =
      `<span class="compare-top"><span>${condition.label}</span><span>${result.correctCount} / 64 correct</span></span>` +
      `<span class="compare-track"><span class="fill-same" style="width:${samePct}%"></span><span class="fill-correct" style="width:${restPct}%"></span></span>` +
      `<span class="compare-detail">${result.sameSourceCount} / 64 same-source neighbours` +
      (condition.id === "unseen" ? " · train/test sources disjoint" : ` · ${condition.overlapPercent} of 100 pixels shared`) +
      `</span>`;
    btn.addEventListener("click", () => setCondition(condition.id));
    els.compareBars.appendChild(btn);
  }
}

function renderAll() {
  const activeConditionInBars =
    typeof document !== "undefined" && els.compareBars.contains(document.activeElement);
  baselineResult = experiment.run(state.conditionId);
  currentResult =
    state.flipTrainIndex === null
      ? baselineResult
      : experiment.run(state.conditionId, { flipTrainIndex: state.flipTrainIndex });

  // Header stats (current screen state; baseline labelled where relevant).
  els.statAccuracy.textContent = formatPercent(currentResult.correctCount, 64);
  els.statCorrect.textContent =
    `${formatCount(currentResult.correctCount, 64)} correct` +
    (state.flipTrainIndex !== null
      ? ` after your flip (baseline ${baselineResult.correctCount} / 64)`
      : "");
  els.statSameSource.textContent = formatCount(currentResult.sameSourceCount, 64);
  els.statState.textContent =
    state.flipTrainIndex !== null
      ? `Flip applied: train #${state.flipTrainIndex + 1}`
      : "Clean baseline";
  els.statMeta.textContent =
    `Seed ${experiment.pixelSeed} · Label round ${experiment.labelRound + 1} · ${currentResult.condition.label}`;
  els.statNotice.hidden = !state.clearedFlipNotice;
  els.statNotice.textContent = state.clearedFlipNotice ?? "";
  els.labelRoundNote.textContent =
    `Label round ${experiment.labelRound + 1}. Images and neighbour choices do not change — only the answers do.`;
  els.conditionNote.textContent =
    currentResult.condition.id === "unseen"
      ? "Paired training crops replaced with crops from sources 129–192. The test tiles are unchanged; train and test source sets are now disjoint."
      : `Training crops shifted by ${currentResult.condition.offset} px, sharing ${currentResult.condition.overlapPercent} of 100 test pixels. Same test tiles in every condition.`;

  els.conditionTabs.querySelectorAll("button").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.conditionId === state.conditionId));
  });

  buildGrid(currentResult);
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
  // A pending forecast was made for the previously selected tile's chosen
  // row; applying a flip is still possible from the new inspector view.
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

function setCondition(conditionId) {
  if (conditionId === state.conditionId && state.flipTrainIndex === null) {
    renderAll();
    return;
  }
  const reason = conditionId === state.conditionId ? "resetting the condition" : "switching condition";
  state.conditionId = conditionId;
  clearFlipState({ reason }); // interventions never carry across conditions
  renderAll();
}

function applySeedValue(value) {
  experiment = createExperiment({ pixelSeed: value, labelRound: 0 });
  clearFlipState({ reason: "changing pixel seed" });
  els.seedInput.value = String(value);
  clearSeedError();
  renderAll();
}

// Load a complete, already validated experiment state (initial URL or a
// verified evidence file). Condition and selected tile are kept/as given.
function loadExperiment({
  pixelSeed = 1,
  labelRound = 0,
  conditionId = "overlap80",
  selectedTest = 0,
  flipTrainIndex = null,
} = {}) {
  experiment = createExperiment({ pixelSeed, labelRound });
  state.conditionId = conditionId;
  state.selectedTest = selectedTest;
  clearFlipState();
  if (flipTrainIndex !== null) {
    const trial = experiment.flipTrial(conditionId, flipTrainIndex);
    state.flipTrainIndex = trial.trainIndex;
    state.flipOutcome = trial;
  }
  els.seedInput.value = String(experiment.pixelSeed);
  clearSeedError();
}

// Keep the address bar shareable: seed, round, condition, selected tile and
// applied flip are mirrored into the query string with history.replaceState
// (no new history entries). Defaults are omitted, so the clean URL stays bare.
function syncUrl() {
  if (typeof window === "undefined" || !window.history || !window.location) return;
  const query = buildQuery({
    pixelSeed: experiment.pixelSeed,
    labelRound: experiment.labelRound,
    conditionId: state.conditionId,
    selectedTest: state.selectedTest,
    flipTrainIndex: state.flipTrainIndex,
  });
  const { pathname, search, hash } = window.location;
  const next = `${pathname}${query}${hash}`;
  if (next === `${pathname}${search}${hash}`) return;
  try {
    window.history.replaceState(null, "", next);
  } catch {
    // Some hosts (file://, sandboxed frames) refuse history updates; the
    // experiment still works, only the address bar is not updated.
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
  renderAllNoticeOnly();
  renderInspector();
  highlightAffected();
}

function renderAllNoticeOnly() {
  els.statNotice.hidden = !state.clearedFlipNotice;
  els.statNotice.textContent = state.clearedFlipNotice ?? "";
}

// ---- Condition tabs -------------------------------------------------------
for (const condition of CONDITIONS) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.dataset.conditionId = condition.id;
  btn.textContent = condition.label;
  btn.setAttribute("aria-pressed", String(condition.id === state.conditionId));
  btn.addEventListener("click", () => setCondition(condition.id));
  els.conditionTabs.appendChild(btn);
}

// ---- Seed controls --------------------------------------------------------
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

// Leaving the field with a valid new seed applies it right away, so a later
// click on "Redraw all labels" can never silently act on the previous seed.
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

// ---- Grid keyboard navigation ---------------------------------------------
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

// ---- Flip flow --------------------------------------------------------------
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
  // The preview buttons are hidden now; move focus to the active follow-up action.
  els.undoFlipBtn.focus();
});

els.undoFlipBtn.addEventListener("click", () => {
  clearFlipState();
  renderAll();
  els.flipPreviewBtn.focus();
});

// ---- Export / verify ---------------------------------------------------------
els.exportBtn.addEventListener("click", () => {
  if (!currentResult) return;
  const evidence = buildEvidence(experiment, currentResult, {
    forecast: state.flipOutcome ? state.flipOutcome.forecast : null,
    actualChanged: state.flipOutcome ? state.flipOutcome.actualChanged : null,
  });
  const text = JSON.stringify(evidence, null, 2);
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download =
    `pixel-alibi-seed${evidence.pixelSeed}-round${evidence.labelRound + 1}-${evidence.conditionId}` +
    (evidence.flippedTrainIndex !== null ? `-flip${evidence.flippedTrainIndex + 1}` : "") +
    ".json";
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revoking synchronously can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

els.importBtn.addEventListener("click", () => {
  els.importInput.click();
});

els.importInput.addEventListener("change", async () => {
  const file = els.importInput.files && els.importInput.files[0];
  els.importInput.value = "";
  if (!file) return;

  const renderImportStatus = (badgeClass, badgeText, nodes) => {
    const badge = document.createElement("span");
    badge.className = badgeClass;
    badge.textContent = badgeText;
    els.importResult.replaceChildren(badge, document.createTextNode(" "), ...nodes);
  };

  const showFailure = (message) => {
    renderImportStatus("fail", "Verification failed.", [
      document.createTextNode(`${message} The experiment on screen is unchanged.`),
    ]);
  };

  if (file.size > DEFAULT_MAX_BYTES) {
    showFailure(`Field "file": the file is ${file.size.toLocaleString("en-US")} bytes, exceeding the ${DEFAULT_MAX_BYTES.toLocaleString("en-US")}-byte limit.`);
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

  const loadBtn = document.createElement("button");
  loadBtn.type = "button";
  loadBtn.className = "btn";
  loadBtn.textContent = "Load this verified experiment";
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

  renderImportStatus("pass", "Verification passed.", [
    document.createTextNode(
      `This file replays exactly: seed ${outcome.summary.pixelSeed}, label round ${outcome.summary.labelRound + 1}, ` +
        `${outcome.summary.correctCount} / 64 correct. `,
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
});
renderAll();
