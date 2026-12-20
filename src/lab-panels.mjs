// Interactive lab panels controller (all DOM nodes built via createElement/textContent, zero innerHTML).

import { computeTheoryConvergence, runSourceBootstrap } from "./stats.mjs";
import { runLeakageStressSweep, runStressTestPoint } from "./stress.mjs";
import { evaluateModelSuite, runRealLandCoverExperiment } from "./models.mjs";
import {
  drawBootstrapChart,
  drawConvergenceChart,
  drawLeakageFlow,
  drawStressTestChart,
} from "./charts.mjs";
import {
  buildDetectiveChallengeModel,
  DETECTIVE_STEPS,
  flowHitTestTestTile,
  GUIDED_TOUR_STEPS,
} from "./ui.mjs";

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function metricTile(label, value, detail = "", extraClass = "") {
  const card = el("div", extraClass ? `split-metric ${extraClass}` : "split-metric");
  card.append(el("span", "", label), el("strong", "", value));
  if (detail) card.append(el("small", "metric-sub", detail));
  return card;
}

function prefersReducedMotion() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function createLabPanels(doc, callbacks) {
  const $ = (id) => doc.getElementById(id);

  const els = {
    workspaceTabs: $("workspaceTabs"),
    guidedTourBtn: $("guidedTourBtn"),
    resetAllBtn: $("resetAllBtn"),
    guidedTourBar: $("guidedTourBar"),
    tourStepTitle: $("tourStepTitle"),
    tourStepText: $("tourStepText"),
    tourStepShort: $("tourStepShort"),
    tourProgressFill: $("tourProgressFill"),
    tourPrevBtn: $("tourPrevBtn"),
    tourNextBtn: $("tourNextBtn"),
    tourCloseBtn: $("tourCloseBtn"),
    theoryMetrics: $("theoryMetrics"),
    theoryScopeNote: $("theoryScopeNote"),
    convergenceCanvas: $("convergenceCanvas"),
    toggleLeakageFlowBtn: $("toggleLeakageFlowBtn"),
    flowScoreReadout: $("flowScoreReadout"),
    flowCanvas: $("flowCanvas"),
    stressDatasetSelect: $("stressDatasetSelect"),
    stressModelSelect: $("stressModelSelect"),
    stressOverlapSelect: $("stressOverlapSelect"),
    stressLeakSlider: $("stressLeakSlider"),
    stressLeakVal: $("stressLeakVal"),
    stressNoiseSlider: $("stressNoiseSlider"),
    stressNoiseVal: $("stressNoiseVal"),
    stressQuickChips: $("stressQuickChips"),
    stressMetrics: $("stressMetrics"),
    stressCanvas: $("stressCanvas"),
    runMultiModelBtn: $("runMultiModelBtn"),
    runRealClassBtn: $("runRealClassBtn"),
    multiModelSummary: $("multiModelSummary"),
    multiModelTableWrap: $("multiModelTableWrap"),
    realClassCardBody: $("realClassCardBody"),
    realClassHighlights: $("realClassHighlights"),
    realClassSummary: $("realClassSummary"),
    realClassTableWrap: $("realClassTableWrap"),
    realClassPerClassDetails: $("realClassPerClassDetails"),
    realClassPerClassWrap: $("realClassPerClassWrap"),
    runBootstrapBtn: $("runBootstrapBtn"),
    bootstrapSummary: $("bootstrapSummary"),
    bootstrapMetrics: $("bootstrapMetrics"),
    bootstrapCanvas: $("bootstrapCanvas"),
    cohortTableWrap: $("cohortTableWrap"),
    bootstrapDistinctionNote: $("bootstrapDistinctionNote"),
    challengeAccA: $("challengeAccA"),
    challengeAccB: $("challengeAccB"),
    challengeAccC: $("challengeAccC"),
    trustModelABtn: $("trustModelABtn"),
    trustModelBBtn: $("trustModelBBtn"),
    trustModelCBtn: $("trustModelCBtn"),
    trustNeitherBtn: $("trustNeitherBtn"),
    inspectModelABtn: $("inspectModelABtn"),
    inspectModelBBtn: $("inspectModelBBtn"),
    inspectModelCBtn: $("inspectModelCBtn"),
    challengeReveal: $("challengeReveal"),
    challengeRevealText: $("challengeRevealText"),
    detectiveChecklist: $("detectiveChecklist"),
    detectiveFinalRow: $("detectiveFinalRow"),
    finalModelABtn: $("finalModelABtn"),
    finalModelBBtn: $("finalModelBBtn"),
    finalModelCBtn: $("finalModelCBtn"),
    finalNeitherBtn: $("finalNeitherBtn"),
    detectiveVerdict: $("detectiveVerdict"),
    splitAuditDetails: $("splitAuditDetails"),
  };

  let flowExcluded = false;
  let flowProgress = 0;
  let flowHovered = -1;
  let flowRafId = null;
  let lastFlowKey = "";
  let tourIndex = -1;
  let activeTourTargetEl = null;
  let stressRafPending = false;
  let lastTheoryKey = "";
  let lastStressSweepKey = "";
  let lastStressPointKey = "";
  let lastMultiModelKey = "";
  let cachedMultiModelSuite = null;
  let latestConv = null;
  let latestStressSweep = null;
  let latestStressActive = { activeLeakPct: 100, activeOverlap: 80 };
  let cachedRealClass = null;
  let cachedBootstrapKey = "";
  let latestBootstrap = null;
  const completedDetectiveSteps = new Set();
  let finalChoice = null;
  let lastContext = null;
  let lastDetectiveModel = null;

  function renderTheory(ctx) {
    const stageVisible = ctx.stage === "explore" || ctx.stage === "all";
    if (ctx.customEmpty) {
      lastTheoryKey = "";
      latestConv = null;
      els.theoryMetrics.replaceChildren(
        metricTile(
          "Theory convergence",
          "Awaiting image",
          "Upload a PNG, JPG, or WebP photo above to compare theory against 1,000 coin-flip rounds.",
        ),
      );
      els.theoryScopeNote.textContent = "No custom image loaded yet.";
      if (stageVisible) {
        drawConvergenceChart(els.convergenceCanvas, null, "Upload a photo above to plot theory convergence.");
      }
      return;
    }
    if (!ctx.baselineResult || !ctx.baselineAudit || ctx.flipTrainIndex !== null) {
      lastTheoryKey = "";
      latestConv = null;
      els.theoryMetrics.replaceChildren(
        metricTile(
          "Theory convergence",
          "Paused",
          "Reset any active label flip to compare closed-form theory against 1,000 coin-flip rounds.",
        ),
      );
      els.theoryScopeNote.textContent = "Holds strictly for label-independent 1-NN on balanced coin-flip labels.";
      if (stageVisible) drawConvergenceChart(els.convergenceCanvas, null);
      return;
    }

    const theoryKey = `${ctx.mode}:${ctx.customRev ?? 0}:${ctx.pixelSeed}:${ctx.conditionId}`;
    if (theoryKey !== lastTheoryKey || !latestConv) {
      lastTheoryKey = theoryKey;
      const conv = computeTheoryConvergence(ctx.baselineResult, ctx.baselineAudit, {
        maxRounds: 1000,
        startRound: 0,
      });
      latestConv = conv;
      const gapSign = conv.gapBaselinePP >= 0 ? "+" : "";
      els.theoryMetrics.replaceChildren(
        metricTile("Same-source rate q", `${conv.sameSourceCount} / ${conv.total}`, `q = ${conv.q.toFixed(4)}`),
        metricTile("Theory 0.5 + 0.5q", `${conv.theoreticalBaselinePct.toFixed(2)}%`, "Exact expected baseline"),
        metricTile(
          "Measured 1,000-round mean",
          `${conv.measuredBaselinePct.toFixed(2)}%`,
          `Gap: ${gapSign}${conv.gapBaselinePP.toFixed(3)} pp`,
        ),
        metricTile(
          "After exclusion (theory → mean)",
          `${conv.theoreticalExcludedPct.toFixed(2)}% → ${conv.measuredExcludedPct.toFixed(2)}%`,
          `Gap: ${conv.gapExcludedPP >= 0 ? "+" : ""}${conv.gapExcludedPP.toFixed(3)} pp`,
        ),
      );
      els.theoryScopeNote.textContent = `${conv.formulaScope} (${ctx.baselineResult.condition.label}, ${ctx.modeLabel}).`;
    }
    if (stageVisible) drawConvergenceChart(els.convergenceCanvas, latestConv);
  }

  function updateFlowReadout(ctx) {
    if (!ctx) return;
    if (ctx.customEmpty || !ctx.baselineAudit || !ctx.baselineResult) {
      els.toggleLeakageFlowBtn.disabled = true;
      els.toggleLeakageFlowBtn.textContent = "Remove Leakage";
      els.toggleLeakageFlowBtn.setAttribute("aria-pressed", "false");
      els.flowScoreReadout.textContent =
        "Upload a photo above to trace training-to-test leakage on your own image.";
      return;
    }
    els.toggleLeakageFlowBtn.disabled = false;
    const aud = ctx.baselineAudit;
    const pctBase = Math.round((aud.baselineCorrect / aud.total) * 10000) / 100;
    const pctExcl = Math.round((aud.excludedCorrect / aud.total) * 10000) / 100;
    els.toggleLeakageFlowBtn.textContent = flowExcluded ? "Restore Baseline" : "Remove Leakage";
    els.toggleLeakageFlowBtn.setAttribute("aria-pressed", String(flowExcluded));
    const flipNote =
      ctx.flipTrainIndex !== null ? " · Clean baseline shown (active flip ignored)." : "";
    els.flowScoreReadout.textContent = flowExcluded
      ? `Leakage removed: ${pctExcl}% (${aud.excludedCorrect}/${aud.total}) · ${aud.changedCount} prediction(s) flipped vs baseline ${pctBase}%.${flipNote}`
      : `Baseline: ${pctBase}% (${aud.baselineCorrect}/${aud.total}) · ${ctx.baselineResult.sameSourceCount}/${aud.total} same-source connections.${flipNote}`;
  }

  function drawFlowFrame(ctx) {
    if (ctx.customEmpty || !ctx.baselineResult || !ctx.baselineAudit) {
      drawLeakageFlow(els.flowCanvas, null, null, {
        emptyMessage: "Upload a photo above to render Leakage Flow.",
      });
      updateFlowReadout(ctx);
      return;
    }
    drawLeakageFlow(els.flowCanvas, ctx.baselineResult, ctx.baselineAudit, {
      progress: flowProgress,
      selectedTest: ctx.selectedTest,
      hoveredTest: flowHovered,
    });
    updateFlowReadout(ctx);
  }

  function animateFlowTo(target) {
    if (flowRafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(flowRafId);
      flowRafId = null;
    }
    if (!lastContext) return;
    if (prefersReducedMotion() || typeof requestAnimationFrame !== "function") {
      flowProgress = target;
      drawFlowFrame(lastContext);
      return;
    }
    const start = flowProgress;
    const startTime = typeof performance !== "undefined" ? performance.now() : Date.now();
    const duration = 420;
    const tick = (now) => {
      const elapsed = now - startTime;
      const raw = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - raw, 3);
      flowProgress = start + (target - start) * eased;
      drawFlowFrame(lastContext);
      if (raw < 1) {
        flowRafId = requestAnimationFrame(tick);
      } else {
        flowRafId = null;
      }
    };
    flowRafId = requestAnimationFrame(tick);
  }

  function renderStressTest(force = false) {
    const datasetMode = els.stressDatasetSelect.value;
    const modelId = els.stressModelSelect.value;
    const overlapPercent = Number(els.stressOverlapSelect.value);
    const leakFractionPct = Number(els.stressLeakSlider.value);
    const labelNoisePct = Number(els.stressNoiseSlider.value);
    els.stressLeakVal.textContent = `${leakFractionPct}%`;
    els.stressNoiseVal.textContent = `${labelNoisePct}%`;

    const pixelSeed = lastContext && lastContext.mode === "synthetic" ? lastContext.pixelSeed : 1;
    const labelRound = lastContext ? lastContext.labelRound : 0;
    const overlaps = overlapPercent === 80 || overlapPercent === 40 || overlapPercent === 0
      ? [80, 40, 0]
      : [80, overlapPercent, 0];
    const sweepKey = `${datasetMode}|${modelId}|${overlaps.join(",")}|${labelNoisePct}|${pixelSeed}|${labelRound}`;
    const pointKey = `${sweepKey}|${overlapPercent}|${leakFractionPct}`;
    const stageVisible = !lastContext || lastContext.stage === "explore" || lastContext.stage === "all";

    const sweepChanged = force || sweepKey !== lastStressSweepKey || !latestStressSweep;
    if (sweepChanged) {
      lastStressSweepKey = sweepKey;
      latestStressSweep = runLeakageStressSweep({
        datasetMode,
        pixelSeed,
        labelRound,
        labelNoisePct,
        modelId,
        overlaps,
      });
    }

    const pointChanged = force || pointKey !== lastStressPointKey;
    if (pointChanged) {
      lastStressPointKey = pointKey;
      const pt = runStressTestPoint({
        datasetMode,
        pixelSeed,
        labelRound,
        leakFractionPct,
        overlapPercent,
        labelNoisePct,
        modelId,
      });
      const inflSign = pt.inflationPP >= 0 ? "+" : "";
      els.stressMetrics.replaceChildren(
        metricTile(
          "Leaked sources",
          `${pt.leakedSourceCount} / ${pt.total}`,
          `${pt.leakFractionPct}% of test sources`,
        ),
        metricTile(
          "Active accuracy",
          `${pt.accuracyPct}%`,
          `${pt.correctCount} / ${pt.total} correct`,
        ),
        metricTile(
          "Unseen control (0% leak)",
          `${pt.unseenAccuracyPct}%`,
          pt.noiseCount === 0 ? "Clean training labels" : `Same noise (${pt.noiseCount} train flips)`,
        ),
        metricTile(
          "Leakage inflation",
          `${inflSign}${pt.inflationPP.toFixed(2)} pp`,
          pt.sameSourceNeighbourCount !== null
            ? `${pt.sameSourceNeighbourCount}/${pt.total} same-src neighbours`
            : pt.sameSourceVoteSharePct !== null
              ? `Same-src vote share: ${pt.sameSourceVoteSharePct}%`
              : `Model: ${modelId}`,
        ),
      );
    }

    latestStressActive = { activeLeakPct: leakFractionPct, activeOverlap: overlapPercent };
    if (latestStressSweep && (sweepChanged || pointChanged || stageVisible)) {
      drawStressTestChart(els.stressCanvas, latestStressSweep, latestStressActive);
    }
  }

  function scheduleStressRender() {
    if (stressRafPending) return;
    stressRafPending = true;
    const run = () => {
      stressRafPending = false;
      renderStressTest();
    };
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
    else run();
  }

  function renderMultiModelOnActive() {
    if (!lastContext || lastContext.customEmpty || !lastContext.baselineResult || !lastContext.unseenResult) return;
    const key = `${lastContext.mode}:${lastContext.customRev ?? 0}:${lastContext.pixelSeed}:${lastContext.labelRound}:${lastContext.conditionId}`;
    const needsCompute =
      key !== lastMultiModelKey ||
      !cachedMultiModelSuite ||
      els.multiModelTableWrap.children.length === 0;
    if (needsCompute) {
      lastMultiModelKey = key;
      cachedMultiModelSuite = evaluateModelSuite(lastContext.baselineResult, {
        numClasses: 2,
        seed: lastContext.pixelSeed + lastContext.labelRound * 31,
        unseenResult: lastContext.unseenResult,
      });
    }
    const suite = cachedMultiModelSuite;
    const flipNote = lastContext.flipTrainIndex !== null ? " (clean baseline; active flip ignored)" : "";
    els.multiModelSummary.textContent =
      `Evaluated on ${lastContext.modeLabel} · ${suite.conditionLabel} vs Unseen control (coin-flip labels, 50% chance).${flipNote}`;

    if (!needsCompute) return;
    const table = el("table", "live-table");
    const thead = el("thead");
    const hr = el("tr");
    for (const h of ["Model", "Active condition", "Unseen control", "Leakage inflation (pp)", "Same-src / vote share"]) {
      hr.append(el("th", "", h));
    }
    thead.append(hr);
    const tbody = el("tbody");
    for (const m of suite.models) {
      const tr = el("tr");
      const sign = m.inflationPP >= 0 ? "+" : "";
      const sameText =
        m.sameSourceCount !== null
          ? `${m.sameSourceCount}/${m.total}`
          : m.sameSourceVoteSharePct !== null
            ? `${m.sameSourceVoteSharePct}% of votes`
            : "—";
      tr.append(
        el("td", "", m.label),
        el("td", "", `${m.accuracyPct}% (${m.correctCount}/${m.total})`),
        el("td", "", `${m.unseenAccuracyPct}%`),
        el("td", "", `${sign}${m.inflationPP.toFixed(2)}`),
        el("td", "", sameText),
      );
      tbody.append(tr);
    }
    table.append(thead, tbody);
    els.multiModelTableWrap.replaceChildren(table);
  }

  function renderRealLandCover() {
    if (!cachedRealClass) {
      cachedRealClass = runRealLandCoverExperiment();
    }
    const res = cachedRealClass;
    const rev = res.leaderboardReversal;
    const overlap80Row = res.rows.find((row) => row.conditionId === "overlap80");
    const unseenRow = res.rows.find((row) => row.conditionId === "unseen");
    const unseenRandom = unseenRow ? unseenRow.models.find((m) => m.modelId === "random") : null;
    if (els.realClassHighlights && rev && rev.detected) {
      const o80Knn5 = overlap80Row ? overlap80Row.models.find((m) => m.modelId === "knn5") : null;
      const leakyPill = el("div", "reversal-pill reversal-pill-leaky");
      leakyPill.append(
        el("strong", "", `80% overlap: ${rev.leakyWinner.shortLabel} leads · ${rev.leakyWinner.accuracyPct}%`),
        el(
          "span",
          "",
          o80Knn5
            ? `${o80Knn5.shortLabel}: ${o80Knn5.accuracyPct}% · same-source crops inflate 1-NN`
            : "Same-source crops inflate 1-NN",
        ),
      );
      const cleanPill = el("div", "reversal-pill reversal-pill-clean");
      cleanPill.append(
        el("strong", "", `Unseen source images: ${rev.unseenWinner.shortLabel} leads · ${rev.unseenWinner.accuracyPct}%`),
        el(
          "span",
          "",
          `${rev.leakyWinner.shortLabel} drops to ${rev.leakyWinnerOnUnseen.accuracyPct}% — last among 4 learned classifiers${unseenRandom ? ` (random floor ${unseenRandom.accuracyPct}%)` : ""}`,
        ),
      );
      els.realClassHighlights.replaceChildren(leakyPill, cleanPill);
    }
    if (rev && rev.detected) {
      const randomFloorNote = unseenRandom
        ? ` (above only the ${unseenRandom.accuracyPct}% random-guess floor; `
        : " (";
      els.realClassSummary.textContent =
        `Leaderboard reversal across ${res.totalPerCondition} locked EuroSAT Sentinel-2 patches (10 real land-cover classes, 10% chance): ` +
        `at 80% overlap, ${rev.leakyWinner.shortLabel} wins (${rev.leakyWinner.accuracyPct}%); ` +
        `on Unseen source images, ${rev.unseenWinner.shortLabel} wins (${rev.unseenWinner.accuracyPct}%) while ` +
        `${rev.leakyWinner.shortLabel} drops to last among the four learned classifiers at ${rev.leakyWinnerOnUnseen.accuracyPct}%` +
        `${randomFloorNote}+${(rev.leakyWinner.accuracyPct - rev.leakyWinnerOnUnseen.accuracyPct).toFixed(2)} pp inflation).`;
    } else {
      els.realClassSummary.textContent =
        `3-fold source-rotated real EuroSAT 10-class experiment (${res.totalPerCondition} locked test predictions per condition).`;
    }

    const table = el("table", "live-table");
    const thead = el("thead");
    const hr = el("tr");
    for (const h of ["Condition", "Same-src (1-NN)", "1-NN", "5-NN", "LogReg", "Tree", "Random"]) {
      hr.append(el("th", "", h));
    }
    thead.append(hr);
    const tbody = el("tbody");
    for (const row of res.rows) {
      const byId = Object.fromEntries(row.models.map((m) => [m.modelId, m]));
      const tr = el("tr", row.conditionId === "overlap0" || row.conditionId === "unseen" ? "is-active-row" : "");
      tr.append(
        el("td", "", row.label),
        el("td", "", `${row.sameSourceKnn1}/${row.total}`),
        el("td", "", `${byId.knn1.accuracyPct}%`),
        el("td", "", `${byId.knn5.accuracyPct}%`),
        el("td", "", `${byId.logreg.accuracyPct}%`),
        el("td", "", `${byId.tree.accuracyPct}%`),
        el("td", "", `${byId.random.accuracyPct}%`),
      );
      tbody.append(tr);
    }
    table.append(thead, tbody);
    els.realClassTableWrap.replaceChildren(table);

    const cTable = el("table", "live-table");
    const cHead = el("thead");
    const cHr = el("tr");
    for (const h of ["EuroSAT class", "Patches", "1-NN (80%)", "1-NN (Unseen)", "5-NN (80%)", "5-NN (Unseen)"]) {
      cHr.append(el("th", "", h));
    }
    cHead.append(cHr);
    const cBody = el("tbody");
    for (const c of res.perClass) {
      const tr = el("tr");
      tr.append(
        el("td", "", c.className),
        el("td", "", String(c.total)),
        el("td", "", `${c.knn1Overlap80Pct}%`),
        el("td", "", `${c.knn1UnseenPct}%`),
        el("td", "", `${c.knn5Overlap80Pct}%`),
        el("td", "", `${c.knn5UnseenPct}%`),
      );
      cBody.append(tr);
    }
    cTable.append(cHead, cBody);
    els.realClassPerClassWrap.replaceChildren(cTable);
    els.realClassCardBody.hidden = false;
  }

  function renderBootstrap() {
    if (!lastContext || lastContext.customEmpty || !lastContext.baselineResult || !lastContext.baselineAudit) return;
    if (lastContext.flipTrainIndex !== null) {
      els.bootstrapSummary.textContent = "Clear the active label flip to run source-level bootstrap on the clean baseline.";
      els.bootstrapMetrics.replaceChildren();
      els.cohortTableWrap.replaceChildren();
      drawBootstrapChart(els.bootstrapCanvas, null);
      return;
    }

    const key = `${lastContext.mode}:${lastContext.customRev ?? 0}:${lastContext.pixelSeed}:${lastContext.labelRound}:${lastContext.conditionId}`;
    const boot = runSourceBootstrap(lastContext.baselineResult, lastContext.baselineAudit, {
      replicates: 1000,
      seed: 2026,
    });
    cachedBootstrapKey = key;
    latestBootstrap = boot;

    els.bootstrapSummary.textContent =
      `${boot.replicates.toLocaleString("en-US")} source-level bootstrap replicates (${lastContext.modeLabel}, ${lastContext.baselineResult.condition.label}): ` +
      `accuracy drop mean ${boot.dropPP.mean.toFixed(2)} pp, 95% CI [${boot.dropPP.ciLow.toFixed(2)}, ${boot.dropPP.ciHigh.toFixed(2)}] pp.`;
    els.bootstrapMetrics.replaceChildren(
      metricTile("Baseline 95% CI", `[${boot.baselinePct.ciLow}%, ${boot.baselinePct.ciHigh}%]`, `Mean ${boot.baselinePct.mean}%`),
      metricTile("Excluded 95% CI", `[${boot.excludedPct.ciLow}%, ${boot.excludedPct.ciHigh}%]`, `Mean ${boot.excludedPct.mean}%`),
      metricTile("Actual drop 95% CI", `[${boot.dropPP.ciLow}, ${boot.dropPP.ciHigh}] pp`, `Median ${boot.dropPP.median} pp`),
      metricTile("Expected drop (0.5q)", `[${boot.expectedDropPP.ciLow}, ${boot.expectedDropPP.ciHigh}] pp`, `Same-src mean ${boot.sameSourceRatePct.mean}%`),
    );
    drawBootstrapChart(els.bootstrapCanvas, boot);

    const table = el("table", "live-table");
    const thead = el("thead");
    const hr = el("tr");
    for (const h of ["Disjoint cohort", "Sources", "Same-source", "Baseline", "Excluded", "Drop (pp)"]) {
      hr.append(el("th", "", h));
    }
    thead.append(hr);
    const tbody = el("tbody");
    for (const c of boot.cohorts) {
      const tr = el("tr");
      tr.append(
        el("td", "", c.label),
        el("td", "", String(c.total)),
        el("td", "", String(c.sameSourceCount)),
        el("td", "", `${c.baselinePct}% (${c.baselineCorrect}/${c.total})`),
        el("td", "", `${c.excludedPct}% (${c.excludedCorrect}/${c.total})`),
        el("td", "", c.dropPP.toFixed(2)),
      );
      tbody.append(tr);
    }
    table.append(thead, tbody);
    els.cohortTableWrap.replaceChildren(table);
    els.bootstrapDistinctionNote.textContent = boot.distinctionNote;
  }

  function renderDetectiveChecklist() {
    const items = DETECTIVE_STEPS.map((step) => {
      const done = completedDetectiveSteps.has(step.id);
      const chip = el("button", done ? "detective-step is-done" : "detective-step", `${done ? "✓ " : "○ "}${step.label}`);
      chip.type = "button";
      chip.dataset.stepId = step.id;
      chip.setAttribute("aria-pressed", String(done));
      chip.addEventListener("click", () => {
        if (completedDetectiveSteps.has(step.id)) completedDetectiveSteps.delete(step.id);
        else completedDetectiveSteps.add(step.id);
        renderDetectiveChecklist();
        if (finalChoice && lastDetectiveModel) {
          els.detectiveVerdict.hidden = false;
          els.detectiveVerdict.textContent = lastDetectiveModel.verdictForFinalChoice(
            finalChoice,
            [...completedDetectiveSteps],
          );
        }
      });
      return chip;
    });
    els.detectiveChecklist.replaceChildren(...items);
  }

  function renderDetective(ctx) {
    const detectiveButtons = [
      els.trustModelABtn,
      els.trustModelBBtn,
      els.trustModelCBtn,
      els.trustNeitherBtn,
      els.inspectModelABtn,
      els.inspectModelBBtn,
      els.inspectModelCBtn,
      els.finalModelABtn,
      els.finalModelBBtn,
      els.finalModelCBtn,
      els.finalNeitherBtn,
    ];
    if (ctx.customEmpty || !ctx.overlap80Result || !ctx.unseenResult) {
      lastDetectiveModel = null;
      els.challengeAccA.textContent = "—";
      els.challengeAccB.textContent = "—";
      els.challengeAccC.textContent = "—";
      els.challengeReveal.hidden = true;
      els.challengeRevealText.textContent = "";
      els.detectiveFinalRow.hidden = true;
      els.detectiveVerdict.hidden = true;
      for (const btn of detectiveButtons) btn.disabled = true;
      return;
    }
    for (const btn of detectiveButtons) btn.disabled = false;
    const subtleResult = ctx.mode === "satellite" ? ctx.overlap0Result : ctx.overlap40Result;
    const model = buildDetectiveChallengeModel({
      highResult: ctx.overlap80Result,
      subtleResult,
      cleanResult: ctx.unseenResult,
      mode: ctx.mode,
    });
    lastDetectiveModel = model;
    els.challengeAccA.textContent = model.modelA.accuracy;
    els.challengeAccB.textContent = model.modelB.accuracy;
    els.challengeAccC.textContent = model.modelC.accuracy;
    els.inspectModelBBtn.textContent =
      ctx.mode === "satellite" ? "Inspect Model B (0%)" : "Inspect Model B (40%)";

    els.trustModelABtn.setAttribute("aria-pressed", String(ctx.challengeChoice === "A"));
    els.trustModelBBtn.setAttribute("aria-pressed", String(ctx.challengeChoice === "B"));
    els.trustModelCBtn.setAttribute("aria-pressed", String(ctx.challengeChoice === "C"));
    els.trustNeitherBtn.setAttribute("aria-pressed", String(ctx.challengeChoice === "neither"));

    if (ctx.challengeChoice === null) {
      els.challengeReveal.hidden = true;
      els.challengeRevealText.textContent = "";
      els.detectiveFinalRow.hidden = true;
      els.detectiveVerdict.hidden = true;
    } else {
      els.challengeReveal.hidden = false;
      els.challengeRevealText.textContent = model.initialFeedback(ctx.challengeChoice);
      els.detectiveFinalRow.hidden = false;
      renderDetectiveChecklist();
      if (finalChoice) {
        els.detectiveVerdict.hidden = false;
        els.detectiveVerdict.textContent = model.verdictForFinalChoice(
          finalChoice,
          [...completedDetectiveSteps],
        );
      }
    }
  }

  function clearTourHighlight() {
    if (activeTourTargetEl) {
      activeTourTargetEl.classList.remove("tour-highlight");
      activeTourTargetEl = null;
    }
  }

  function closeTour({ restoreFocus = false } = {}) {
    tourIndex = -1;
    clearTourHighlight();
    renderTourBar();
    if (restoreFocus && els.guidedTourBtn) els.guidedTourBtn.focus();
  }

  function renderTourBar() {
    const isOpen = tourIndex >= 0 && tourIndex < GUIDED_TOUR_STEPS.length;
    if (doc.body && doc.body.classList) {
      doc.body.classList.toggle("has-tour-bar", isOpen);
    }
    if (!isOpen) {
      els.guidedTourBar.hidden = true;
      clearTourHighlight();
      return;
    }
    const step = GUIDED_TOUR_STEPS[tourIndex];
    els.guidedTourBar.hidden = false;
    els.tourStepTitle.textContent = step.title;
    els.tourStepText.textContent = step.summary;
    if (els.tourStepShort) {
      els.tourStepShort.textContent = step.shortSummary || step.summary;
    }
    if (els.tourProgressFill) {
      els.tourProgressFill.style.width = `${Math.round(((tourIndex + 1) / GUIDED_TOUR_STEPS.length) * 100)}%`;
    }
    els.tourPrevBtn.disabled = tourIndex === 0;
    els.tourNextBtn.textContent = tourIndex === GUIDED_TOUR_STEPS.length - 1 ? "Done" : "Next →";
  }

  function applyTourStep(idx) {
    tourIndex = idx;
    clearTourHighlight();
    if (idx >= 0 && idx < GUIDED_TOUR_STEPS.length) {
      const step = GUIDED_TOUR_STEPS[idx];
      callbacks.onApplyTourStep(step);
      if (step.id === "real-class") {
        renderRealLandCover();
      }
      const targetId =
        step.id === "flow"
          ? "flowCard"
          : step.id === "satellite0"
            ? "theoryCard"
            : step.id === "real-class"
              ? "multiModelCard"
              : "splitRepairSection";
      const targetEl = $(targetId);
      if (targetEl) {
        activeTourTargetEl = targetEl;
        targetEl.classList.add("tour-highlight");
        const highlights = els.realClassHighlights;
        const narrow = doc.defaultView?.matchMedia?.("(max-width: 640px)")?.matches;
        const scrollTarget = step.id === "real-class" && narrow && highlights?.childElementCount
          ? highlights
          : targetEl;
        if (typeof scrollTarget.scrollIntoView === "function") {
          scrollTarget.scrollIntoView({
            behavior: prefersReducedMotion() ? "auto" : "smooth",
            block: "start",
          });
        }
      }
    }
    renderTourBar();
  }

  function renderWorkspaceStage(stage) {
    els.workspaceTabs.querySelectorAll("button").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.stage === stage));
    });
    doc.querySelectorAll("[data-workspace]").forEach((section) => {
      section.hidden = stage !== "all" && section.dataset.workspace !== stage;
    });
    if (stage === "repair" || stage === "all") {
      els.splitAuditDetails.open = true;
    }
  }

  els.workspaceTabs.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => callbacks.onSelectStage(btn.dataset.stage));
  });
  els.guidedTourBtn.addEventListener("click", () => applyTourStep(0));
  els.tourPrevBtn.addEventListener("click", () => {
    if (tourIndex > 0) applyTourStep(tourIndex - 1);
  });
  els.tourNextBtn.addEventListener("click", () => {
    if (tourIndex < GUIDED_TOUR_STEPS.length - 1) applyTourStep(tourIndex + 1);
    else closeTour({ restoreFocus: true });
  });
  els.tourCloseBtn.addEventListener("click", () => closeTour({ restoreFocus: true }));
  els.resetAllBtn.addEventListener("click", () => {
    closeTour();
    flowExcluded = false;
    flowProgress = 0;
    finalChoice = null;
    completedDetectiveSteps.clear();
    callbacks.onResetAll();
  });

  els.flowCanvas.addEventListener("keydown", (event) => {
    if (!lastContext || lastContext.customEmpty || !lastContext.baselineResult) return;
    let next = lastContext.selectedTest;
    switch (event.key) {
      case "ArrowDown":
      case "ArrowRight":
        next = (next + 1) % 64;
        break;
      case "ArrowUp":
      case "ArrowLeft":
        next = (next + 63) % 64;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = 63;
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        markDetectiveStep("inspect");
        callbacks.onInspectTileFromFlow(lastContext.selectedTest);
        return;
      default:
        return;
    }
    event.preventDefault();
    if (typeof callbacks.onSelectTileFromFlow === "function") {
      callbacks.onSelectTileFromFlow(next);
    } else {
      setSelectedTile(next);
    }
  });

  els.toggleLeakageFlowBtn.addEventListener("click", () => {
    if (!lastContext || lastContext.customEmpty || !lastContext.baselineResult) return;
    flowExcluded = !flowExcluded;
    if (flowExcluded) markDetectiveStep("exclude");
    animateFlowTo(flowExcluded ? 1 : 0);
  });

  function flowCanvasCoords(event) {
    const rect = els.flowCanvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const logicalW = Number(els.flowCanvas.dataset?.logicalWidth) || els.flowCanvas.width;
    const logicalH = Number(els.flowCanvas.dataset?.logicalHeight) || els.flowCanvas.height;
    return {
      x: ((event.clientX - rect.left) / rect.width) * logicalW,
      y: ((event.clientY - rect.top) / rect.height) * logicalH,
      logicalW,
      logicalH,
    };
  }

  els.flowCanvas.addEventListener("mousemove", (event) => {
    if (!lastContext || lastContext.customEmpty || !lastContext.baselineResult) return;
    const coords = flowCanvasCoords(event);
    if (!coords) return;
    const idx = flowHitTestTestTile(coords.x, coords.y, coords.logicalW, coords.logicalH);
    if (idx !== flowHovered) {
      flowHovered = idx;
      drawFlowFrame(lastContext);
    }
  });

  els.flowCanvas.addEventListener("mouseleave", () => {
    if (flowHovered !== -1) {
      flowHovered = -1;
      if (lastContext) drawFlowFrame(lastContext);
    }
  });

  els.flowCanvas.addEventListener("click", (event) => {
    if (!lastContext || lastContext.customEmpty || !lastContext.baselineResult) return;
    const coords = flowCanvasCoords(event);
    if (!coords) return;
    const idx = flowHitTestTestTile(coords.x, coords.y, coords.logicalW, coords.logicalH);
    if (idx >= 0) {
      markDetectiveStep("inspect");
      callbacks.onInspectTileFromFlow(idx);
    }
  });

  for (const input of [
    els.stressDatasetSelect,
    els.stressModelSelect,
    els.stressOverlapSelect,
    els.stressLeakSlider,
    els.stressNoiseSlider,
  ]) {
    input.addEventListener("input", scheduleStressRender);
    input.addEventListener("change", scheduleStressRender);
  }
  els.stressQuickChips.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      els.stressLeakSlider.value = btn.dataset.leakPct;
      renderStressTest();
    });
  });

  els.runMultiModelBtn.addEventListener("click", renderMultiModelOnActive);
  els.runRealClassBtn.addEventListener("click", renderRealLandCover);
  els.runBootstrapBtn.addEventListener("click", renderBootstrap);

  for (const [btn, choice] of [
    [els.finalModelABtn, "A"],
    [els.finalModelBBtn, "B"],
    [els.finalModelCBtn, "C"],
    [els.finalNeitherBtn, "neither"],
  ]) {
    btn.addEventListener("click", () => {
      if (!lastContext || lastContext.customEmpty) return;
      finalChoice = choice;
      completedDetectiveSteps.add("reevaluate");
      renderDetectiveChecklist();
      if (lastDetectiveModel) {
        els.detectiveVerdict.hidden = false;
        els.detectiveVerdict.textContent = lastDetectiveModel.verdictForFinalChoice(
          finalChoice,
          [...completedDetectiveSteps],
        );
      }
    });
  }

  function markDetectiveStep(stepId) {
    if (!completedDetectiveSteps.has(stepId)) {
      completedDetectiveSteps.add(stepId);
      if (lastContext && lastContext.challengeChoice !== null) {
        renderDetectiveChecklist();
      }
    }
  }

  function resetDetective() {
    finalChoice = null;
    completedDetectiveSteps.clear();
    els.detectiveVerdict.hidden = true;
  }

  function getLatestBootstrapFor(ctx) {
    if (ctx.customEmpty || ctx.flipTrainIndex != null) return null;
    const key = `${ctx.mode}:${ctx.customRev ?? 0}:${ctx.pixelSeed}:${ctx.labelRound}:${ctx.conditionId}`;
    return key === cachedBootstrapKey ? latestBootstrap : null;
  }

  function setSelectedTile(index) {
    if (!lastContext || lastContext.customEmpty) return;
    lastContext = { ...lastContext, selectedTest: index };
    drawFlowFrame(lastContext);
  }

  function redrawCharts() {
    if (!lastContext) return;
    drawFlowFrame(lastContext);
    drawConvergenceChart(
      els.convergenceCanvas,
      latestConv,
      lastContext.customEmpty ? "Upload a photo above to plot theory convergence." : undefined,
    );
    if (latestStressSweep) {
      drawStressTestChart(els.stressCanvas, latestStressSweep, latestStressActive);
    }
    drawBootstrapChart(
      els.bootstrapCanvas,
      latestBootstrap,
      lastContext.customEmpty ? "Upload a photo above to plot 95% CI." : undefined,
    );
  }

  function renderChartTo(chartKey, targetCanvas) {
    if (!lastContext || !targetCanvas) return null;
    if (chartKey === "flow") {
      drawLeakageFlow(
        targetCanvas,
        lastContext.customEmpty ? null : lastContext.baselineResult,
        lastContext.customEmpty ? null : lastContext.baselineAudit,
        {
          progress: flowProgress,
          selectedTest: lastContext.selectedTest,
          emptyMessage: "Upload a photo above to render Leakage Flow.",
        },
      );
      return "Leakage Flow — 128 training rows → 64 locked test tiles";
    }
    if (chartKey === "convergence") {
      drawConvergenceChart(
        targetCanvas,
        lastContext.customEmpty ? null : latestConv,
        lastContext.customEmpty ? "Upload a photo above to plot theory convergence." : undefined,
      );
      return "Theory vs measurement convergence (1,000 coin-flip rounds)";
    }
    if (chartKey === "stress") {
      if (latestStressSweep) {
        drawStressTestChart(targetCanvas, latestStressSweep, latestStressActive);
      }
      return "Leakage Stress Test — accuracy vs leaked source fraction";
    }
    if (chartKey === "bootstrap") {
      drawBootstrapChart(
        targetCanvas,
        lastContext.customEmpty ? null : latestBootstrap,
        lastContext.customEmpty ? "Upload a photo above to plot 95% CI." : undefined,
      );
      return "Source-level bootstrap 95% confidence interval";
    }
    return null;
  }

  function update(ctx) {
    const flowKey = ctx.customEmpty
      ? "custom:empty"
      : `${ctx.mode}:${ctx.customRev ?? 0}:${ctx.pixelSeed}:${ctx.conditionId}`;
    if (flowKey !== lastFlowKey) {
      if (flowRafId !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(flowRafId);
        flowRafId = null;
      }
      flowExcluded = false;
      flowProgress = 0;
      flowHovered = -1;
      lastFlowKey = flowKey;
    }
    lastContext = ctx;
    renderWorkspaceStage(ctx.stage);
    renderTheory(ctx);
    drawFlowFrame(ctx);
    renderStressTest();
    renderDetective(ctx);
    renderTourBar();
    els.runMultiModelBtn.disabled = Boolean(ctx.customEmpty);
    els.runBootstrapBtn.disabled = Boolean(ctx.customEmpty);
    if (ctx.customEmpty) {
      lastMultiModelKey = "";
      cachedMultiModelSuite = null;
      els.multiModelTableWrap.replaceChildren();
      els.multiModelSummary.textContent =
        "Upload a photo above to evaluate all 5 classifiers on your own image (EuroSAT 10-class below runs independently).";
      latestBootstrap = null;
      cachedBootstrapKey = "";
      els.bootstrapSummary.textContent =
        "Upload a photo above to run 1,000 source-level bootstrap replicates on your own image.";
      els.bootstrapMetrics.replaceChildren();
      els.cohortTableWrap.replaceChildren();
      if (ctx.stage === "repair" || ctx.stage === "all") {
        drawBootstrapChart(els.bootstrapCanvas, null, "Upload a photo above to plot 95% CI.");
      }
      return;
    }
    if (!els.multiModelTableWrap.hidden && els.multiModelTableWrap.children.length > 0) {
      renderMultiModelOnActive();
    }
    if (latestBootstrap && getLatestBootstrapFor(ctx) === null) {
      latestBootstrap = null;
      cachedBootstrapKey = "";
      drawBootstrapChart(els.bootstrapCanvas, null);
      els.bootstrapSummary.textContent =
        ctx.flipTrainIndex !== null
          ? "Active label flip paused source-level bootstrap — clear the flip to recompute on the clean baseline."
          : "Dataset or condition changed — click 'Run 1,000 source bootstraps' to recompute 95% CIs.";
      els.bootstrapMetrics.replaceChildren();
      els.cohortTableWrap.replaceChildren();
    }
    if (ctx.stage === "repair" || ctx.stage === "all") {
      drawBootstrapChart(els.bootstrapCanvas, latestBootstrap);
    }
  }

  return {
    update,
    setSelectedTile,
    redrawCharts,
    renderChartTo,
    closeTour,
    isTourOpen: () => tourIndex >= 0,
    markDetectiveStep,
    resetDetective,
    getLatestBootstrapFor,
    renderMultiModelOnActive,
    renderRealLandCover,
    renderBootstrap,
  };
}
