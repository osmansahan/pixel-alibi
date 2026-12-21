// Interactive lab panels controller (pure createElement/textContent, zero innerHTML).

import { computeTheoryConvergence, runSourceBootstrap } from "./stats.mjs";
import { runLeakageStressSweep, runStressTestPoint } from "./stress.mjs";
import { evaluateModelSuite, runRealLandCoverExperiment } from "./models.mjs";
import {
  drawBootstrapChart,
  drawConvergenceChart,
  drawLeakageFlow,
  drawStressTestChart,
  renderLeaderboardSlopeSvg,
  renderRandomLabelsSvg,
  renderZeroOverlapSvg,
} from "./charts.mjs";
import {
  buildDetectiveChallengeModel,
  describeExclusionOutcome,
  DETECTIVE_STEPS,
  flowHitTestTestTile,
  formatPercent,
  normalizeStage,
} from "./ui.mjs";

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function metricTile(label, value, detail = "") {
  const card = el("div", "split-metric");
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
    theoryMetrics: $("theoryMetrics"),
    theoryScopeNote: $("theoryScopeNote"),
    convergenceCanvas: $("convergenceCanvas"),
    toggleLeakageFlowBtn: $("toggleLeakageFlowBtn"),
    flowScoreReadout: $("flowScoreReadout"),
    flowCanvas: $("flowCanvas"),
    flowBeforeAfter: $("flowBeforeAfter"),
    flowOutcomeBox: $("flowOutcomeBox"),
    flowTakeaway: $("flowTakeaway"),
    statAccuracy: $("statAccuracy"),
    statCorrect: $("statCorrect"),
    statSameSource: $("statSameSource"),
    statExcludedDetail: $("statExcludedDetail"),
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
    realClassPerClassWrap: $("realClassPerClassWrap"),
    svgStudy1: $("svgStudy1"),
    svgStudy2: $("svgStudy2"),
    svgStudy3: $("svgStudy3"),
    studyRandomLabels: $("studyRandomLabels"),
    studyZeroOverlap: $("studyZeroOverlap"),
    studyLeaderboard: $("studyLeaderboard"),
    studySensitivity: $("studySensitivity"),
    nestedTheory: $("nestedTheory"),
    nestedRepro: $("nestedRepro"),
    nestedZeroTheory: $("nestedZeroTheory"),
    nestedStress: $("nestedStress"),
    nestedBootstrap: $("nestedBootstrap"),
    nestedRand: $("nestedRand"),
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
  };

  let flowExcluded = false;
  let flowProgress = 0;
  let flowHovered = -1;
  let flowRafId = null;
  let lastFlowKey = "";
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
  let study1Rendered = false;
  let study2Rendered = false;
  let cachedBootstrapKey = "";
  let latestBootstrap = null;
  const completedDetectiveSteps = new Set();
  let finalChoice = null;
  let lastContext = null;
  let lastDetectiveModel = null;

  function renderEvidenceSvgs(ctx) {
    if (!study1Rendered && els.svgStudy1) {
      renderRandomLabelsSvg(els.svgStudy1);
      study1Rendered = true;
    }
    if (!study2Rendered && els.svgStudy2) {
      renderZeroOverlapSvg(els.svgStudy2, {
        synthBase: 50.25,
        synthExcl: 49.8,
        satBase: 60.95,
        satExcl: 50.03,
      });
      study2Rendered = true;
    }
    if (ctx && normalizeStage(ctx.stage) === "evidence" && els.studyLeaderboard?.open) {
      renderRealLandCover();
    }
  }

  function renderTheory(ctx) {
    const visible = Boolean(
      ctx &&
      normalizeStage(ctx.stage) === "evidence" &&
      els.studyRandomLabels?.open &&
      els.nestedTheory?.open,
    );
    if (ctx.customEmpty) {
      lastTheoryKey = "";
      latestConv = null;
      els.theoryMetrics.replaceChildren(
        metricTile(
          "Theory convergence",
          "Awaiting image",
          "Load a PNG, JPEG or WebP photo in Experiment mode first.",
        ),
      );
      els.theoryScopeNote.textContent = "No custom image loaded yet.";
      if (visible) {
        drawConvergenceChart(els.convergenceCanvas, null, "Upload a photo in Experiment mode to plot theory convergence.");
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
          "Clear any active label flip to compare closed-form theory against 1,000 coin-flip rounds.",
        ),
      );
      els.theoryScopeNote.textContent = "Holds strictly for label-independent 1-NN on balanced coin-flip labels.";
      if (visible) drawConvergenceChart(els.convergenceCanvas, null);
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
          "1,000-round mean",
          `${conv.measuredBaselinePct.toFixed(2)}%`,
          `Gap: ${gapSign}${conv.gapBaselinePP.toFixed(3)} pp`,
        ),
        metricTile(
          "Excluded (theory → mean)",
          `${conv.theoreticalExcludedPct.toFixed(2)}% → ${conv.measuredExcludedPct.toFixed(2)}%`,
          `Gap: ${conv.gapExcludedPP >= 0 ? "+" : ""}${conv.gapExcludedPP.toFixed(3)} pp`,
        ),
      );
      els.theoryScopeNote.textContent = `${conv.formulaScope} (${ctx.baselineResult.condition.label}, ${ctx.modeLabel}).`;
    }
    if (visible) drawConvergenceChart(els.convergenceCanvas, latestConv);
  }

  function updateFlowReadout(ctx) {
    if (!ctx) return;
    if (ctx.customEmpty || !ctx.baselineAudit || !ctx.baselineResult) {
      els.toggleLeakageFlowBtn.disabled = true;
      els.toggleLeakageFlowBtn.textContent = "Remove leakage";
      els.toggleLeakageFlowBtn.setAttribute("aria-pressed", "false");
      if (els.flowBeforeAfter) els.flowBeforeAfter.hidden = true;
      if (els.flowOutcomeBox) els.flowOutcomeBox.hidden = true;
      els.flowScoreReadout.textContent = "Upload a photo to trace training-to-test leakage.";
      return;
    }
    els.toggleLeakageFlowBtn.disabled = false;
    const aud = ctx.baselineAudit;
    const pctBase = formatPercent(aud.baselineCorrect, aud.total);
    const pctExcl = formatPercent(aud.excludedCorrect, aud.total);

    els.toggleLeakageFlowBtn.textContent = flowExcluded ? "Restore baseline" : "Remove leakage";
    els.toggleLeakageFlowBtn.setAttribute("aria-pressed", String(flowExcluded));

    if (els.statAccuracy && els.statCorrect && els.flowBeforeAfter) {
      if (flowExcluded) {
        els.statAccuracy.textContent = pctExcl;
        els.flowBeforeAfter.textContent = `from ${pctBase}`;
        els.flowBeforeAfter.hidden = false;
        els.statCorrect.textContent =
          `${aud.baselineCorrect} / ${aud.total} → ${aud.excludedCorrect} / ${aud.total}` +
          (ctx.flipTrainIndex !== null ? " (clean baseline)" : "");
      } else {
        els.statAccuracy.textContent = formatPercent(ctx.currentCorrectCount ?? aud.baselineCorrect, aud.total);
        els.flowBeforeAfter.hidden = true;
        els.statCorrect.textContent =
          `${ctx.currentCorrectCount ?? aud.baselineCorrect} / ${aud.total} correct` +
          (ctx.flipTrainIndex !== null ? ` · train #${ctx.flipTrainIndex + 1} flipped` : "");
      }
    }

    if (els.statSameSource && els.statExcludedDetail) {
      if (flowExcluded) {
        els.statSameSource.textContent = `0 / ${aud.total}`;
        els.statExcludedDetail.textContent = `${ctx.baselineResult.sameSourceCount} removed · placebo ${aud.placeboCorrect} / ${aud.total}`;
      } else {
        const dropSign = aud.accuracyDropPP >= 0 ? "-" : "+";
        els.statSameSource.textContent = `${ctx.baselineResult.sameSourceCount} / ${aud.total}`;
        els.statExcludedDetail.textContent =
          `${aud.excludedCorrect} / ${aud.total} · ${dropSign}${Math.abs(aud.accuracyDropPP).toFixed(2)} pp · placebo ${aud.placeboCorrect} / ${aud.total}` +
          (ctx.flipTrainIndex !== null ? " (baseline)" : "");
      }
    }

    if (els.flowOutcomeBox && els.flowTakeaway) {
      if (flowExcluded) {
        els.flowTakeaway.textContent = describeExclusionOutcome(ctx.baselineResult, aud);
        els.flowOutcomeBox.hidden = false;
      } else {
        els.flowOutcomeBox.hidden = true;
      }
    }

    if (flowExcluded) {
      const pausedNote =
        ctx.flipTrainIndex !== null
          ? ` · Label flip on train #${ctx.flipTrainIndex + 1} paused (clean baseline shown).`
          : "";
      els.flowScoreReadout.textContent =
        `Leakage removed: ${pctExcl} (${aud.excludedCorrect}/${aud.total}) · ${aud.changedCount} prediction(s) changed vs baseline ${pctBase}.${pausedNote}`;
    } else if (ctx.flipTrainIndex !== null) {
      const currCorrect = ctx.currentCorrectCount ?? aud.baselineCorrect;
      els.flowScoreReadout.textContent =
        `Flipped (train #${ctx.flipTrainIndex + 1}): ${formatPercent(currCorrect, aud.total)} (${currCorrect}/${aud.total}) · ${ctx.baselineResult.sameSourceCount}/${aud.total} same-source matches.`;
    } else {
      els.flowScoreReadout.textContent =
        `Baseline: ${pctBase} (${aud.baselineCorrect}/${aud.total}) · ${ctx.baselineResult.sameSourceCount}/${aud.total} same-source matches.`;
    }
  }

  function drawFlowFrame(ctx) {
    if (!ctx) return;
    if (ctx.customEmpty || !ctx.baselineResult || !ctx.baselineAudit) {
      drawLeakageFlow(els.flowCanvas, null, null, {
        emptyMessage: "Upload a photo above to render Leakage Flow.",
      });
      updateFlowReadout(ctx);
      return;
    }
    if (normalizeStage(ctx.stage) === "experiment") {
      drawLeakageFlow(els.flowCanvas, ctx.baselineResult, ctx.baselineAudit, {
        progress: flowProgress,
        selectedTest: ctx.selectedTest,
        hoveredTest: flowHovered,
      });
    }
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
    const duration = 680;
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

  function isStressVisible() {
    return Boolean(
      lastContext &&
      normalizeStage(lastContext.stage) === "evidence" &&
      els.studySensitivity?.open &&
      els.nestedStress?.open,
    );
  }

  function renderStressTest(force = false) {
    const visible = isStressVisible();
    if (!force && !visible) return;
    const datasetMode = els.stressDatasetSelect.value;
    const modelId = els.stressModelSelect.value;
    const overlapPercent = Number(els.stressOverlapSelect.value);
    const leakFractionPct = Number(els.stressLeakSlider.value);
    const labelNoisePct = Number(els.stressNoiseSlider.value);
    els.stressLeakVal.textContent = `${leakFractionPct}%`;
    els.stressNoiseVal.textContent = `${labelNoisePct}%`;

    const pixelSeed = lastContext && lastContext.mode === "synthetic" ? lastContext.pixelSeed : 1;
    const labelRound = lastContext ? lastContext.labelRound : 0;
    const overlaps =
      overlapPercent === 80 || overlapPercent === 40 || overlapPercent === 0
        ? [80, 40, 0]
        : [80, overlapPercent, 0];
    const sweepKey = `${datasetMode}|${modelId}|${overlaps.join(",")}|${labelNoisePct}|${pixelSeed}|${labelRound}`;
    const pointKey = `${sweepKey}|${overlapPercent}|${leakFractionPct}`;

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
        metricTile("Leaked sources", `${pt.leakedSourceCount} / ${pt.total}`, `${pt.leakFractionPct}% of test sources`),
        metricTile("Active accuracy", `${pt.accuracyPct}%`, `${pt.correctCount} / ${pt.total} correct`),
        metricTile(
          "Unseen control",
          `${pt.unseenAccuracyPct}%`,
          pt.noiseCount === 0 ? "Clean training labels" : `${pt.noiseCount} train flips`,
        ),
        metricTile(
          "Leakage inflation",
          `${inflSign}${pt.inflationPP.toFixed(2)} pp`,
          pt.sameSourceNeighbourCount !== null
            ? `${pt.sameSourceNeighbourCount}/${pt.total} same-src`
            : pt.sameSourceVoteSharePct !== null
              ? `Same-src vote share: ${pt.sameSourceVoteSharePct}%`
              : `Model: ${modelId}`,
        ),
      );
    }

    latestStressActive = { activeLeakPct: leakFractionPct, activeOverlap: overlapPercent };
    if (latestStressSweep && visible) {
      drawStressTestChart(els.stressCanvas, latestStressSweep, latestStressActive);
    }
  }

  function scheduleStressRender() {
    if (stressRafPending) return;
    stressRafPending = true;
    const run = () => {
      stressRafPending = false;
      renderStressTest(true);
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
      `Active coin-flip split: ${lastContext.modeLabel} · ${suite.conditionLabel} vs Unseen control.${flipNote}`;

    if (!needsCompute) return;
    const table = el("table", "live-table");
    const thead = el("thead");
    const hr = el("tr");
    for (const h of ["Model", "Active condition", "Unseen control", "Inflation (pp)", "Same-src / votes"]) {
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
            ? `${m.sameSourceVoteSharePct}%`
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
    if (els.svgStudy3) {
      renderLeaderboardSlopeSvg(els.svgStudy3, res);
    }
    const rev = res.leaderboardReversal;
    const unseenRow = res.rows.find((row) => row.conditionId === "unseen");
    const overlap80Row = res.rows.find((row) => row.conditionId === "overlap80");
    const unseenRandom = unseenRow ? unseenRow.models.find((m) => m.modelId === "random") : null;
    if (els.realClassHighlights && rev && rev.detected) {
      const o80Knn5 = overlap80Row ? overlap80Row.models.find((m) => m.modelId === "knn5") : null;
      const leakyPill = el("div", "reversal-pill reversal-pill-leaky");
      leakyPill.append(
        el("strong", "", `80% overlap: ${rev.leakyWinner.shortLabel} leads · ${rev.leakyWinner.accuracyPct}%`),
        el("span", "", o80Knn5 ? `${o80Knn5.shortLabel}: ${o80Knn5.accuracyPct}%` : "Same-source crops inflate 1-NN"),
      );
      const cleanPill = el("div", "reversal-pill reversal-pill-clean");
      cleanPill.append(
        el("strong", "", `Unseen sources: ${rev.unseenWinner.shortLabel} leads · ${rev.unseenWinner.accuracyPct}%`),
        el("span", "", `${rev.leakyWinner.shortLabel} falls to ${rev.leakyWinnerOnUnseen.accuracyPct}% (last of 4 learned models)`),
      );
      els.realClassHighlights.replaceChildren(leakyPill, cleanPill);
    }
    if (rev && rev.detected) {
      const floorText = unseenRandom ? ` (random floor ${unseenRandom.accuracyPct}%)` : "";
      els.realClassSummary.textContent =
        `1-NN drops from ${rev.leakyWinner.accuracyPct}% at 80% overlap to ${rev.leakyWinnerOnUnseen.accuracyPct}% on unseen sources ` +
        `(−${(rev.leakyWinner.accuracyPct - rev.leakyWinnerOnUnseen.accuracyPct).toFixed(2)} pp), while ${rev.unseenWinner.shortLabel} leads at ${rev.unseenWinner.accuracyPct}%${floorText}.`;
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
      const tr = el("tr", row.conditionId === "overlap80" || row.conditionId === "unseen" ? "is-active-row" : "");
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
      `1,000 source-level bootstraps (${lastContext.modeLabel}, ${lastContext.baselineResult.condition.label}): ` +
      `drop mean ${boot.dropPP.mean.toFixed(2)} pp, 95% CI [${boot.dropPP.ciLow.toFixed(2)}, ${boot.dropPP.ciHigh.toFixed(2)}] pp.`;
    els.bootstrapMetrics.replaceChildren(
      metricTile("Baseline 95% CI", `[${boot.baselinePct.ciLow}%, ${boot.baselinePct.ciHigh}%]`, `Mean ${boot.baselinePct.mean}%`),
      metricTile("Excluded 95% CI", `[${boot.excludedPct.ciLow}%, ${boot.excludedPct.ciHigh}%]`, `Mean ${boot.excludedPct.mean}%`),
      metricTile("Drop 95% CI", `[${boot.dropPP.ciLow}, ${boot.dropPP.ciHigh}] pp`, `Median ${boot.dropPP.median} pp`),
      metricTile("Expected (0.5q)", `[${boot.expectedDropPP.ciLow}, ${boot.expectedDropPP.ciHigh}] pp`, `Same-src ${boot.sameSourceRatePct.mean}%`),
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
      els.detectiveFinalRow.hidden = true;
      els.detectiveVerdict.hidden = true;
      for (const btn of detectiveButtons) if (btn) btn.disabled = true;
      return;
    }
    for (const btn of detectiveButtons) if (btn) btn.disabled = false;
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

  function renderWorkspaceStage(stage) {
    const active = normalizeStage(stage);
    els.workspaceTabs.querySelectorAll("button").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.stage === active));
    });
    doc.querySelectorAll("[data-workspace]").forEach((section) => {
      section.hidden = section.dataset.workspace !== active;
    });
  }

  function getOpenStudies() {
    const entries = [
      ["random-labels", els.studyRandomLabels],
      ["zero-overlap", els.studyZeroOverlap],
      ["leaderboard", els.studyLeaderboard],
      ["sensitivity", els.studySensitivity],
    ];
    return entries.filter(([, node]) => Boolean(node?.open)).map(([key]) => key);
  }

  function openStudy(studyId) {
    const map = {
      "random-labels": els.studyRandomLabels,
      "zero-overlap": els.studyZeroOverlap,
      leaderboard: els.studyLeaderboard,
      sensitivity: els.studySensitivity,
    };
    for (const [key, node] of Object.entries(map)) {
      if (!node) continue;
      node.open = studyId !== "none" && key === studyId;
    }
    if (studyId === "leaderboard") {
      renderRealLandCover();
    }
  }

  function setFlowExcludedVisual(excluded, { animate = false } = {}) {
    const next = Boolean(excluded);
    if (flowRafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(flowRafId);
      flowRafId = null;
    }
    flowExcluded = next;
    if (animate) {
      animateFlowTo(next ? 1 : 0);
      return;
    }
    flowProgress = next ? 1 : 0;
    if (lastContext) drawFlowFrame(lastContext);
  }

  // Wire top navigation tabs
  els.workspaceTabs.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => callbacks.onSelectStage(btn.dataset.stage));
  });

  // Wire lazy redraws when <details> disclosures open
  if (els.nestedTheory) {
    els.nestedTheory.addEventListener("toggle", () => {
      if (els.nestedTheory.open && lastContext) renderTheory(lastContext);
    });
  }
  if (els.nestedRepro) {
    els.nestedRepro.addEventListener("toggle", () => {
      if (els.nestedRepro.open && typeof callbacks.onRedrawRepro === "function") {
        callbacks.onRedrawRepro();
      }
    });
  }
  if (els.studyLeaderboard) {
    els.studyLeaderboard.addEventListener("toggle", () => {
      if (els.studyLeaderboard.open) renderRealLandCover();
      if (typeof callbacks.onStudyToggle === "function") {
        callbacks.onStudyToggle("leaderboard", els.studyLeaderboard.open);
      }
    });
  }
  for (const [id, node] of [
    ["random-labels", els.studyRandomLabels],
    ["zero-overlap", els.studyZeroOverlap],
    ["sensitivity", els.studySensitivity],
  ]) {
    if (!node) continue;
    node.addEventListener("toggle", () => {
      if (node.open && id === "sensitivity" && els.nestedStress?.open) renderStressTest(true);
      if (node.open && id === "random-labels" && els.nestedTheory?.open && lastContext) {
        renderTheory(lastContext);
      }
      if (typeof callbacks.onStudyToggle === "function") {
        callbacks.onStudyToggle(id, node.open);
      }
    });
  }
  if (els.nestedStress) {
    els.nestedStress.addEventListener("toggle", () => {
      if (els.nestedStress.open) renderStressTest(true);
    });
  }
  if (els.nestedBootstrap) {
    els.nestedBootstrap.addEventListener("toggle", () => {
      if (els.nestedBootstrap.open) {
        drawBootstrapChart(
          els.bootstrapCanvas,
          lastContext && !lastContext.customEmpty ? latestBootstrap : null,
          lastContext?.customEmpty ? "Upload a photo in Experiment mode to plot 95% CI." : undefined,
        );
      }
    });
  }
  if (els.nestedRand) {
    els.nestedRand.addEventListener("toggle", () => {
      if (els.nestedRand.open && typeof callbacks.onRedrawRand === "function") {
        callbacks.onRedrawRand();
      }
    });
  }

  // Flow keyboard navigation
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
    if (typeof callbacks.onToggleFlowExcluded === "function") {
      callbacks.onToggleFlowExcluded();
    } else {
      setFlowExcludedVisual(!flowExcluded, { animate: true });
    }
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
      if (typeof callbacks.onFocusTileFromFlow === "function") {
        callbacks.onFocusTileFromFlow(idx);
      } else {
        callbacks.onInspectTileFromFlow(idx);
      }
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
      renderStressTest(true);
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
    if (els.nestedTheory?.open && normalizeStage(lastContext.stage) === "evidence") {
      drawConvergenceChart(
        els.convergenceCanvas,
        latestConv,
        lastContext.customEmpty ? "Upload a photo in Experiment mode to plot theory convergence." : undefined,
      );
    }
    if (latestStressSweep && isStressVisible()) {
      drawStressTestChart(els.stressCanvas, latestStressSweep, latestStressActive);
    }
    if (els.nestedBootstrap?.open && normalizeStage(lastContext.stage) === "evidence") {
      drawBootstrapChart(
        els.bootstrapCanvas,
        latestBootstrap,
        lastContext.customEmpty ? "Upload a photo in Experiment mode to plot 95% CI." : undefined,
      );
    }
  }

  function renderChartTo(chartKey, targetCanvas) {
    if (!lastContext || !targetCanvas) return null;
    if (chartKey === "flow") {
      drawLeakageFlow(
        targetCanvas,
        lastContext.customEmpty ? null : lastContext.baselineResult,
        lastContext.customEmpty ? null : lastContext.baselineAudit,
        {
          progress: flowExcluded ? 1 : 0,
          selectedTest: lastContext.selectedTest,
          emptyMessage: "Upload a photo above to render Leakage Flow.",
        },
      );
      return "Leakage Flow — 128 training rows → 64 locked test tiles";
    }
    if (chartKey === "convergence") {
      if (!latestConv && !lastContext.customEmpty && lastContext.baselineResult && lastContext.baselineAudit && lastContext.flipTrainIndex === null) {
        latestConv = computeTheoryConvergence(lastContext.baselineResult, lastContext.baselineAudit, {
          maxRounds: 1000,
          startRound: 0,
        });
      }
      drawConvergenceChart(
        targetCanvas,
        lastContext.customEmpty ? null : latestConv,
        lastContext.customEmpty ? "Upload a photo in Experiment mode to plot theory convergence." : undefined,
      );
      return "Theory vs measurement convergence (1,000 coin-flip rounds)";
    }
    if (chartKey === "stress") {
      if (!latestStressSweep) renderStressTest(true);
      if (latestStressSweep) {
        drawStressTestChart(targetCanvas, latestStressSweep, latestStressActive);
      }
      return "Leakage Stress Test — accuracy vs leaked source fraction";
    }
    if (chartKey === "bootstrap") {
      drawBootstrapChart(
        targetCanvas,
        lastContext.customEmpty ? null : latestBootstrap,
        lastContext.customEmpty ? "Upload a photo in Experiment mode to plot 95% CI." : undefined,
      );
      return "Source-level bootstrap 95% confidence interval";
    }
    return null;
  }

  function update(ctx) {
    const nextExcluded = Boolean(ctx.flowExcluded);
    const flowKey = ctx.customEmpty
      ? "custom:empty"
      : `${ctx.mode}:${ctx.customRev ?? 0}:${ctx.pixelSeed}:${ctx.conditionId}`;
    if (flowKey !== lastFlowKey || flowExcluded !== nextExcluded) {
      if (flowRafId !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(flowRafId);
        flowRafId = null;
      }
      flowExcluded = nextExcluded;
      flowProgress = nextExcluded ? 1 : 0;
      if (flowKey !== lastFlowKey) {
        flowHovered = -1;
        lastFlowKey = flowKey;
      }
    }
    lastContext = ctx;
    renderWorkspaceStage(ctx.stage);
    renderEvidenceSvgs(ctx);
    renderTheory(ctx);
    drawFlowFrame(ctx);
    if (isStressVisible()) renderStressTest(false);
    renderDetective(ctx);
    els.runMultiModelBtn.disabled = Boolean(ctx.customEmpty);
    els.runBootstrapBtn.disabled = Boolean(ctx.customEmpty);
    if (ctx.customEmpty) {
      lastMultiModelKey = "";
      cachedMultiModelSuite = null;
      els.multiModelTableWrap.replaceChildren();
      els.multiModelSummary.textContent =
        "Load a photo in Experiment mode to compare 5 classifiers on your own image.";
      latestBootstrap = null;
      cachedBootstrapKey = "";
      els.bootstrapSummary.textContent =
        "Load a photo in Experiment mode to run 1,000 source-level bootstrap replicates.";
      els.bootstrapMetrics.replaceChildren();
      els.cohortTableWrap.replaceChildren();
      if (normalizeStage(ctx.stage) === "evidence" && els.nestedBootstrap?.open) {
        drawBootstrapChart(els.bootstrapCanvas, null, "Upload a photo in Experiment mode to plot 95% CI.");
      }
      return;
    }
    if (els.multiModelTableWrap.children.length > 0) {
      renderMultiModelOnActive();
    }
    if (latestBootstrap && getLatestBootstrapFor(ctx) === null) {
      latestBootstrap = null;
      cachedBootstrapKey = "";
      if (els.nestedBootstrap?.open) drawBootstrapChart(els.bootstrapCanvas, null);
      els.bootstrapSummary.textContent =
        ctx.flipTrainIndex !== null
          ? "Active label flip paused source-level bootstrap — clear the flip to recompute."
          : "Dataset or condition changed — click 'Run 1,000 bootstraps' to recompute 95% CIs.";
      els.bootstrapMetrics.replaceChildren();
      els.cohortTableWrap.replaceChildren();
    }
    if (normalizeStage(ctx.stage) === "evidence" && els.nestedBootstrap?.open) {
      drawBootstrapChart(els.bootstrapCanvas, latestBootstrap);
    }
  }

  return {
    update,
    setSelectedTile,
    redrawCharts,
    renderChartTo,
    openStudy,
    getOpenStudies,
    setFlowExcludedVisual,
    setFlowExcluded: setFlowExcludedVisual,
    isFlowExcluded: () => flowExcluded,
    markDetectiveStep,
    resetDetective,
    getLatestBootstrapFor,
    renderMultiModelOnActive,
    renderRealLandCover,
    renderBootstrap,
  };
}
