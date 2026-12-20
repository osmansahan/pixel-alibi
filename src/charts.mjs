// Zero-dependency Canvas 2D renderers for Pixel Alibi.
// All coordinate geometry comes from pure helpers in src/ui.mjs.

import { CONDITIONS } from "./split.mjs";
import {
  auditChartLayout,
  flowNodeLayout,
  randomizationChartLayout,
  sourceStripLayout,
} from "./ui.mjs";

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

export const PALETTE = Object.freeze(
  Array.from({ length: 64 }, (_, v) => {
    const [r, g, b] = hslToRgb(155 + v, 0.28, 0.30 + v * 0.0062);
    return `rgb(${r},${g},${b})`;
  }),
);

/**
 * Resize a chart canvas backing buffer to match its container CSS width so
 * 12px Canvas labels stay readable on narrow mobile screens without shrinking.
 */
export function fitChartCanvas(canvas, defaultW = 720, defaultH = 260, { minMobileH = null } = {}) {
  if (!canvas) return { width: defaultW, height: defaultH, compact: false };
  if (canvas.dataset && canvas.dataset.fixedSize === "true") {
    return { width: canvas.width, height: canvas.height, compact: canvas.width < 520 };
  }
  const cssW = canvas.parentElement?.clientWidth || canvas.clientWidth || 0;
  if (cssW > 0) {
    const targetW = Math.max(340, Math.min(defaultW, Math.round(cssW)));
    const compact = targetW < 520;
    const targetH = compact ? (minMobileH ?? Math.round(defaultH * 1.15)) : defaultH;
    if (canvas.width !== targetW) canvas.width = targetW;
    if (canvas.height !== targetH) canvas.height = targetH;
  }
  return { width: canvas.width, height: canvas.height, compact: canvas.width < 520 };
}

function drawWrappedLegend(ctx, items, startX, maxRight, startY = 14, rowStep = 18) {
  ctx.font = "12px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  let x = startX;
  let y = startY;
  for (const item of items) {
    const tw = ctx.measureText(item.text).width;
    const itemW = 16 + tw + 16;
    if (x > startX && x + itemW > maxRight) {
      x = startX;
      y += rowStep;
    }
    ctx.fillStyle = item.color;
    if (item.dash && item.dash.length) {
      ctx.save();
      ctx.strokeStyle = item.color;
      ctx.lineWidth = 2.5;
      ctx.setLineDash(item.dash);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 12, y);
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.fillRect(x, y - 5, 10, 10);
    }
    ctx.fillStyle = "#18222e";
    ctx.fillText(item.text, x + 15, y);
    x += itemW;
  }
}

export function drawCrop(canvas, pixels, rgb = null) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 10; x++) {
      const i = y * 10 + x;
      if (rgb) {
        ctx.fillStyle = `rgb(${rgb[i * 3]},${rgb[i * 3 + 1]},${rgb[i * 3 + 2]})`;
      } else {
        ctx.fillStyle = PALETTE[pixels[i]];
      }
      ctx.fillRect(x, y, 1, 1);
    }
  }
}

export function drawSourceStrip(canvas, sources, model) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  const drawWindow = (ox, oy, s, rect, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.strokeRect(ox + rect.x * s + 2, oy + rect.y * s + 2, rect.w * s - 4, rect.h * s - 4);
  };
  const drawStrip = (sourceId, ox, oy, s) => {
    const src = sources[sourceId];
    const pixels = src.pixels;
    const rgb = src.rgb || null;
    for (let y = 0; y < 10; y++) {
      for (let x = 0; x < 20; x++) {
        const i = y * 20 + x;
        if (rgb) {
          ctx.fillStyle = `rgb(${rgb[i * 3]},${rgb[i * 3 + 1]},${rgb[i * 3 + 2]})`;
        } else {
          ctx.fillStyle = PALETTE[pixels[i]];
        }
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

export function drawHistogram(canvas, model) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  const padTop = 8;
  const padBottom = 14;
  const innerH = h - padTop - padBottom;
  const slotW = w / model.bins;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);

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
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText("0", 4, h - 2);
  ctx.fillText("bin", w / 2 - 8, h - 2);
  ctx.fillText("63", w - 16, h - 2);
}

export function drawAuditChart(canvas, summary) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width, height, compact } = fitChartCanvas(canvas, 720, 300, { minMobileH: 320 });
  const layout = auditChartLayout(width, height);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, layout.width, layout.height);

  // Horizontal grid lines (30%, 40%, 50% chance, 60%, 80%, 100%).
  ctx.font = "12px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  for (const pct of [30, 40, 50, 60, 80, 100]) {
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
  ctx.font = "12px system-ui, sans-serif";
  for (const cid of [...layout.overlapConditionIds, layout.unseenConditionId]) {
    const cond = CONDITIONS.find((c) => c.id === cid);
    const x = layout.xForCondition(cid);
    ctx.fillText(compact ? cond.shortLabel.replace("Unseen", "New") : cond.shortLabel, x, layout.plotBottom + 10);
  }
  ctx.fillStyle = "#5d6b78";
  ctx.font = "12px system-ui, sans-serif";
  ctx.fillText(compact ? "Overlap" : "Same-source overlap", (layout.plotLeft + layout.dividerX) / 2, layout.plotBottom + 32);
  ctx.fillText("Disjoint", layout.unseenX, layout.plotBottom + 32);

  // Wrapped colour-blind-safe legend at top.
  const series = [
    { key: "baselinePct", label: "Baseline", color: "#1757a8", marker: "circle", width: 3.5, dash: [] },
    { key: "placeboPct", label: compact ? "Placebo" : "Placebo excluded", color: "#64748b", marker: "square", width: 2.2, dash: [6, 4] },
    { key: "excludedPct", label: compact ? "Excluded" : "Same-source excluded", color: "#7c3aed", marker: "diamond", width: 2.6, dash: [3, 3] },
  ];
  drawWrappedLegend(
    ctx,
    series.map((s) => ({ color: s.color, text: s.label, dash: s.dash })),
    layout.plotLeft,
    layout.width - 10,
    14,
    19,
  );

  if (!summary || summary.length === 0) {
    ctx.fillStyle = "#5d6b78";
    ctx.textAlign = "center";
    ctx.font = "13px system-ui, sans-serif";
    ctx.fillText(
      "Press 'Run 100 experiments' to plot live results",
      layout.plotLeft + layout.plotWidth / 2,
      layout.plotTop + layout.plotHeight / 2,
    );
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

export function drawRandomizationChart(
  canvas,
  randResult,
  emptyMessage = "Click 'Run 1,000 label rounds' to plot accuracy distributions",
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width, height, compact } = fitChartCanvas(canvas, 720, 220, { minMobileH: 255 });
  const layout = randomizationChartLayout(width, height, randResult?.total ?? 64);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, layout.width, layout.height);

  // Baseline axis.
  ctx.strokeStyle = "#d7ccb5";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(layout.plotLeft, layout.plotBottom);
  ctx.lineTo(layout.plotRight, layout.plotBottom);
  ctx.stroke();

  // Vertical dashed 50% line.
  const chanceX = layout.xForCount(layout.total / 2);
  ctx.save();
  ctx.strokeStyle = "#64748b";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  ctx.moveTo(chanceX, layout.plotTop);
  ctx.lineTo(chanceX, layout.plotBottom);
  ctx.stroke();
  ctx.restore();

  // X ticks (>= 12px, concise on narrow screens).
  ctx.fillStyle = "#334155";
  ctx.font = "12px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const ticks = compact
    ? [[0, "0%"], [32, "50%"], [64, "100%"]]
    : [[0, "0 (0%)"], [16, "16 (25%)"], [32, "32 (50%)"], [48, "48 (75%)"], [64, "64 (100%)"]];
  for (const [count, label] of ticks) {
    if (count === layout.total) {
      ctx.textAlign = "right";
      ctx.fillText(label, layout.width - 8, layout.plotBottom + 8);
    } else {
      ctx.textAlign = "center";
      ctx.fillText(label, layout.xForCount(count), layout.plotBottom + 8);
    }
  }
  ctx.textAlign = "center";
  ctx.fillStyle = "#5d6b78";
  ctx.font = "12px system-ui, sans-serif";
  ctx.fillText("Correct predictions / 64", layout.plotLeft + layout.plotWidth / 2, layout.plotBottom + 28);

  drawWrappedLegend(
    ctx,
    [
      { color: "#1757a8", text: compact ? "Baseline" : "Current condition (baseline)" },
      { color: "#7c3aed", text: compact ? "Excluded" : "After same-source exclusion" },
    ],
    layout.plotLeft,
    layout.width - 10,
    14,
    18,
  );

  if (!randResult) {
    ctx.fillStyle = "#5d6b78";
    ctx.textAlign = "center";
    ctx.font = "13px system-ui, sans-serif";
    ctx.fillText(
      emptyMessage,
      layout.plotLeft + layout.plotWidth / 2,
      layout.plotTop + layout.plotHeight / 2,
    );
    return;
  }

  let maxFreq = 1;
  for (let i = 0; i <= layout.total; i++) {
    if (randResult.origHistogram[i] > maxFreq) maxFreq = randResult.origHistogram[i];
    if (randResult.exclHistogram[i] > maxFreq) maxFreq = randResult.exclHistogram[i];
  }

  // Horizontal max-count reference label.
  ctx.fillStyle = "#5d6b78";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.font = "12px system-ui, sans-serif";
  ctx.fillText(String(maxFreq), layout.plotLeft - 6, layout.plotTop + 4);
  ctx.fillText("0", layout.plotLeft - 6, layout.plotBottom);

  const barW = Math.max(2, layout.slotWidth * 0.44);
  for (let c = 0; c <= layout.total; c++) {
    const cx = layout.xForCount(c);
    const eFreq = randResult.exclHistogram[c];
    if (eFreq > 0) {
      const y = layout.yForFreq(eFreq, maxFreq);
      ctx.fillStyle = "rgba(124, 58, 237, 0.72)";
      ctx.fillRect(cx - barW * 0.95, y, barW, layout.plotBottom - y);
    }
    const oFreq = randResult.origHistogram[c];
    if (oFreq > 0) {
      const y = layout.yForFreq(oFreq, maxFreq);
      ctx.fillStyle = "rgba(23, 87, 168, 0.85)";
      ctx.fillRect(cx, y, barW, layout.plotBottom - y);
    }
  }
}

/**
 * Plot live convergence of running coin-flip label means (1..maxRounds)
 * against the closed-form theoretical lines (0.5 + 0.5q and 50%).
 */
export function drawConvergenceChart(
  canvas,
  conv,
  emptyMessage = "Convergence data unavailable on a flipped run.",
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width: w, height: h, compact } = fitChartCanvas(canvas, 720, 220, { minMobileH: 265 });
  const pad = { left: 50, right: 18, top: compact ? 54 : 34, bottom: 46 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const plotB = h - pad.bottom;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);

  if (!conv || !conv.points || conv.points.length === 0) {
    ctx.fillStyle = "#5d6b78";
    ctx.font = "13px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(emptyMessage, w / 2, h / 2);
    return;
  }

  const maxLog = Math.log10(Math.max(10, conv.maxRounds));
  const xForRound = (r) => pad.left + (Math.log10(Math.max(1, r)) / maxLog) * plotW;
  const minY = 30;
  const maxY = 102;
  const yForPct = (pct) => plotB - ((Math.max(minY, Math.min(maxY, pct)) - minY) / (maxY - minY)) * plotH;

  // Horizontal grid lines (>= 12px).
  ctx.strokeStyle = "#ece5d6";
  ctx.lineWidth = 1;
  ctx.fillStyle = "#5d6b78";
  ctx.font = "12px system-ui, sans-serif";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  const yTicks = compact ? [40, 60, 80, 100] : [40, 50, 60, 70, 80, 90, 100];
  for (const pct of yTicks) {
    const y = yForPct(pct);
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
    ctx.fillText(`${pct}%`, pad.left - 8, y);
  }

  // X ticks (log scale rounds).
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const xTicks = compact ? [1, 10, 100, 1000] : [1, 5, 10, 50, 100, 500, 1000];
  for (const r of xTicks) {
    if (r > conv.maxRounds) continue;
    const x = xForRound(r);
    ctx.fillText(String(r), x, plotB + 8);
  }
  ctx.fillText(compact ? "Label rounds (log)" : "Independent coin-flip label rounds (log scale)", pad.left + plotW / 2, plotB + 26);

  // Dashed theoretical baseline and 50% excluded lines.
  ctx.save();
  ctx.setLineDash([6, 4]);
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = "#d95f06";
  ctx.beginPath();
  ctx.moveTo(pad.left, yForPct(conv.theoreticalBaselinePct));
  ctx.lineTo(w - pad.right, yForPct(conv.theoreticalBaselinePct));
  ctx.stroke();

  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = "#7c3aed";
  ctx.beginPath();
  ctx.moveTo(pad.left, yForPct(conv.theoreticalExcludedPct));
  ctx.lineTo(w - pad.right, yForPct(conv.theoreticalExcludedPct));
  ctx.stroke();
  ctx.restore();

  // Measured cumulative curves with redundant marker shapes.
  const drawCurve = (key, color, dash = []) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.4;
    ctx.setLineDash(dash);
    ctx.beginPath();
    conv.points.forEach((pt, idx) => {
      const x = xForRound(pt.round);
      const y = yForPct(pt[key]);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.restore();
  };
  drawCurve("baselinePct", "#1757a8");
  drawCurve("excludedPct", "#6d28d9", [8, 3]);

  const last = conv.points[conv.points.length - 1];
  ctx.fillStyle = "#1757a8";
  ctx.beginPath();
  ctx.arc(xForRound(last.round), yForPct(last.baselinePct), 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#6d28d9";
  ctx.fillRect(xForRound(last.round) - 4, yForPct(last.excludedPct) - 4, 8, 8);

  drawWrappedLegend(
    ctx,
    [
      { color: "#1757a8", text: `Base ${conv.measuredBaselinePct}%` },
      { color: "#d95f06", text: `Theory ${conv.theoreticalBaselinePct.toFixed(1)}%`, dash: [6, 4] },
      { color: "#6d28d9", text: `Excl ${conv.measuredExcludedPct}%`, dash: [8, 3] },
      { color: "#7c3aed", text: "Theory 50%", dash: [3, 3] },
    ],
    pad.left,
    w - 10,
    14,
    18,
  );
}

/**
 * Interactive bipartite Leakage Flow diagram linking 128 training rows (left)
 * to 64 locked test tiles (right). `progress` in [0, 1] smoothly morphs edges
 * from baseline neighbours to excluded neighbours.
 */
export function drawLeakageFlow(
  canvas,
  result,
  audit,
  { progress = 0, selectedTest = 0, emptyMessage = "Upload a photo above to render Leakage Flow." } = {},
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width, height, compact } = fitChartCanvas(canvas, 720, 360, { minMobileH: 380 });
  if (!result || !audit) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#5d6b78";
    ctx.font = "13px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(emptyMessage, width / 2, height / 2);
    return;
  }
  const layout = flowNodeLayout(width, height);
  const t = Math.max(0, Math.min(1, progress));

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, layout.width, layout.height);

  // Subtle background bands strictly left of the training nodes.
  ctx.fillStyle = "#f4f7fb";
  ctx.fillRect(6, layout.topY - 8, layout.trainX - 12, layout.splitY - layout.topY + 4);
  ctx.fillStyle = "#fff5e8";
  ctx.fillRect(6, layout.splitY + 4, layout.trainX - 12, layout.bottomY - layout.splitY + 6);

  // Column headers & labels (>= 12px, sized cleanly inside bands).
  ctx.font = "bold 12px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#334155";
  ctx.textAlign = "left";
  ctx.fillText(compact ? "TRAIN" : "TRAINING SET (128)", 10, 18);
  ctx.fillText(compact ? "#1–64" : "Fixed (#1–64)", 10, layout.topY + 12);
  ctx.fillStyle = "#9a4200";
  ctx.fillText(
    compact ? "#65–128" : result.conditionId === "unseen" ? "Unseen (#65–128)" : "Paired (#65–128)",
    10,
    layout.splitY + 18,
  );
  ctx.textAlign = "right";
  ctx.fillStyle = "#334155";
  ctx.fillText(compact ? "TEST" : "TEST SET (64 LOCKED)", layout.width - 10, 18);

  const midX = (layout.trainX + layout.testX) / 2;

  // Draw all 64 edges with colour-blind-safe solid vs dashed stroke encoding.
  const drawEdge = (i, isSelected) => {
    const row = audit.rows[i];
    const te = layout.testNodes[i];
    const tr0 = layout.trainNodes[row.originalNeighbour];
    const tr1 = layout.trainNodes[row.excludedNeighbour];
    const startY = tr0.y + (tr1.y - tr0.y) * t;
    const isSameOrig = result.train[row.originalNeighbour].sourceId === result.test[i].sourceId;

    let color;
    let alpha;
    let dash = [];
    if (isSameOrig && row.changed) {
      color = t > 0.5 ? "#7c3aed" : "#d95f06";
      alpha = isSelected ? 1 : 0.74;
    } else if (isSameOrig) {
      color = t > 0.5 ? "#1d4ed8" : "#ea580c";
      alpha = isSelected ? 1 : 0.55;
    } else {
      color = "#1757a8";
      alpha = isSelected ? 0.95 : 0.25;
      dash = [4, 3];
    }

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = isSelected ? 3.2 : isSameOrig ? 1.8 : 1.1;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(layout.trainX, startY);
    ctx.bezierCurveTo(midX - 24, startY, midX + 24, te.y, layout.testX, te.y);
    ctx.stroke();
    ctx.restore();
  };

  for (let i = 0; i < audit.rows.length; i++) {
    if (i !== selectedTest) drawEdge(i, false);
  }
  if (selectedTest >= 0 && selectedTest < audit.rows.length) {
    drawEdge(selectedTest, true);
  }

  // Training nodes.
  for (let k = 0; k < layout.trainNodes.length; k++) {
    const node = layout.trainNodes[k];
    ctx.fillStyle = node.group === "paired" ? "#d95f06" : "#1757a8";
    ctx.fillRect(node.x - 4, node.y - 1.5, 4, 3);
  }

  // Test nodes with redundant shapes (diamond = flipped after exclusion).
  for (let i = 0; i < layout.testNodes.length; i++) {
    const node = layout.testNodes[i];
    const row = audit.rows[i];
    const correctNow = t > 0.5 ? row.excludedCorrect : row.originalCorrect;
    ctx.fillStyle =
      i === selectedTest
        ? "#18222e"
        : row.changed && t > 0.5
          ? "#7c3aed"
          : correctNow
            ? "#14713c"
            : "#b3261e";
    if (row.changed && t > 0.5 && i !== selectedTest) {
      ctx.beginPath();
      ctx.moveTo(node.x + 2, node.y - 3.6);
      ctx.lineTo(node.x + 5.6, node.y);
      ctx.lineTo(node.x + 2, node.y + 3.6);
      ctx.lineTo(node.x - 1.6, node.y);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(node.x + 2, node.y, i === selectedTest ? 4.4 : 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Selected tile callout on right margin (>= 12px).
  if (selectedTest >= 0 && selectedTest < layout.testNodes.length) {
    const node = layout.testNodes[selectedTest];
    const row = audit.rows[selectedTest];
    ctx.fillStyle = "#18222e";
    ctx.textAlign = "left";
    ctx.font = "bold 12px system-ui, sans-serif";
    const activeNbr = t > 0.5 ? row.excludedNeighbour : row.originalNeighbour;
    ctx.fillText(compact ? `#${selectedTest + 1}←#${activeNbr + 1}` : `Tile #${selectedTest + 1} ← #${activeNbr + 1}`, node.x + 9, node.y);
  }

  // Bottom legend (>= 12px).
  drawWrappedLegend(
    ctx,
    compact
      ? [
          { color: "#d95f06", text: "Leak" },
          { color: "#1757a8", text: "Other", dash: [4, 3] },
          { color: "#7c3aed", text: "Flipped" },
        ]
      : [
          { color: "#d95f06", text: "Same-source leak (solid)" },
          { color: "#1757a8", text: "Different source (dashed)", dash: [4, 3] },
          { color: "#7c3aed", text: "Flipped after exclusion (diamond)" },
        ],
    10,
    layout.width - 8,
    layout.height - 13,
    16,
  );

  // Live state pill centered at top.
  const activeCorrect = t > 0.5 ? audit.excludedCorrect : audit.baselineCorrect;
  const pct = Math.round((activeCorrect / audit.total) * 10000) / 100;
  const badgeText =
    t > 0.5
      ? compact
        ? `EXCL ${pct}%`
        : `EXCLUDED: ${pct}% (${activeCorrect}/${audit.total})`
      : compact
        ? `BASE ${pct}%`
        : `BASELINE: ${pct}% (${activeCorrect}/${audit.total})`;
  ctx.font = "bold 12px system-ui, sans-serif";
  const bw = ctx.measureText(badgeText).width + 18;
  const bx = (layout.width - bw) / 2;
  ctx.fillStyle = t > 0.5 ? "#7c3aed" : "#18222e";
  ctx.fillRect(bx, 6, bw, 22);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.fillText(badgeText, layout.width / 2, 17);
}

/**
 * Two-axis Leakage Stress Test plot: accuracy vs leaked source fraction
 * (0%..100%) across overlap curves (80%, 40%, 0%) + Unseen dashed baseline.
 */
export function drawStressTestChart(canvas, sweep, { activeLeakPct = 100, activeOverlap = 80 } = {}) {
  const ctx = canvas.getContext("2d");
  if (!ctx || !sweep) return;
  const { width: w, height: h, compact } = fitChartCanvas(canvas, 720, 280, { minMobileH: 300 });
  const pad = { left: 50, right: 18, top: compact ? 56 : 36, bottom: 50 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const plotB = h - pad.bottom;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);

  const minY = sweep.numClasses > 2 ? 0 : 25;
  const maxY = 102;
  const xForPct = (pct) => pad.left + (pct / 100) * plotW;
  const yForPct = (pct) => plotB - ((Math.max(minY, Math.min(maxY, pct)) - minY) / (maxY - minY)) * plotH;

  ctx.strokeStyle = "#ece5d6";
  ctx.lineWidth = 1;
  ctx.fillStyle = "#5d6b78";
  ctx.font = "12px system-ui, sans-serif";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  const yTicks = sweep.numClasses > 2 ? [0, 20, 40, 60, 80, 100] : [30, 50, 70, 90, 100];
  for (const pct of yTicks) {
    const y = yForPct(pct);
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
    ctx.fillText(`${pct}%`, pad.left - 8, y);
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const xTicks = compact ? [0, 25, 50, 75, 100] : [0, 20, 40, 60, 80, 100];
  for (const pct of xTicks) {
    ctx.fillText(`${pct}%`, xForPct(pct), plotB + 8);
  }
  ctx.fillText(compact ? "Leaked sources (%)" : "Test sources leaked into training (%)", pad.left + plotW / 2, plotB + 28);

  // Dashed Unseen control baseline.
  ctx.save();
  ctx.strokeStyle = "#64748b";
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(pad.left, yForPct(sweep.unseenAccuracyPct));
  ctx.lineTo(w - pad.right, yForPct(sweep.unseenAccuracyPct));
  ctx.stroke();
  ctx.restore();

  // Active leak fraction vertical marker.
  const vx = xForPct(activeLeakPct);
  ctx.save();
  ctx.strokeStyle = "rgba(24, 34, 46, 0.28)";
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(vx, pad.top);
  ctx.lineTo(vx, plotB);
  ctx.stroke();
  ctx.restore();

  const colorMap = { 80: "#d95f06", 60: "#c2410c", 40: "#1757a8", 20: "#0f7a6d", 0: "#7c3aed" };
  const dashMap = { 80: [], 60: [9, 3], 40: [6, 3], 20: [4, 2], 0: [2, 3] };
  const markerMap = { 80: "circle", 60: "square", 40: "square", 20: "diamond", 0: "diamond" };
  for (const s of sweep.series) {
    const color = colorMap[s.overlapPercent] || "#1757a8";
    const dash = dashMap[s.overlapPercent] || [];
    const marker = markerMap[s.overlapPercent] || "circle";
    const isActive = s.overlapPercent === activeOverlap;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = isActive ? 3.2 : 2.0;
    ctx.setLineDash(dash);
    ctx.beginPath();
    s.points.forEach((pt, idx) => {
      const x = xForPct(pt.leakFractionPct);
      const y = yForPct(pt.accuracyPct);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.restore();
    for (const pt of s.points) {
      const px = xForPct(pt.leakFractionPct);
      const py = yForPct(pt.accuracyPct);
      ctx.fillStyle = color;
      if (marker === "square") {
        ctx.fillRect(px - 3.5, py - 3.5, 7, 7);
      } else if (marker === "diamond") {
        ctx.beginPath();
        ctx.moveTo(px, py - 4.4);
        ctx.lineTo(px + 4.4, py);
        ctx.lineTo(px, py + 4.4);
        ctx.lineTo(px - 4.4, py);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(px, py, isActive ? 3.8 : 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const legendItems = sweep.series.map((s) => ({
    color: colorMap[s.overlapPercent] || "#1757a8",
    dash: dashMap[s.overlapPercent] || [],
    text: compact ? `${s.overlapPercent}%` : `${s.overlapPercent}% overlap`,
  }));
  legendItems.push({ color: "#64748b", dash: [5, 4], text: `Unseen ${sweep.unseenAccuracyPct}%` });
  drawWrappedLegend(ctx, legendItems, pad.left, w - 10, 14, 18);
}

/**
 * Histogram of source-level bootstrap accuracy drops (pp) with shaded 95% CI.
 */
export function drawBootstrapChart(
  canvas,
  boot,
  emptyMessage = "Click 'Run 1,000 source bootstraps' to plot 95% CI",
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width: w, height: h, compact } = fitChartCanvas(canvas, 720, 220, { minMobileH: 255 });
  const pad = { left: 46, right: 20, top: compact ? 42 : 30, bottom: 48 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const plotB = h - pad.bottom;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);

  if (!boot || !boot.dropHistogram) {
    ctx.fillStyle = "#5d6b78";
    ctx.font = "13px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(emptyMessage, w / 2, h / 2);
    return;
  }

  const hist = boot.dropHistogram;
  const lo = Math.min(0, hist.min, boot.dropPP.ciLow);
  const hi = Math.max(5, hist.max, boot.dropPP.ciHigh);
  const span = Math.max(1, hi - lo);
  const xFor = (v) => pad.left + ((v - lo) / span) * plotW;

  // Shaded 95% CI band.
  const ciX1 = xFor(boot.dropPP.ciLow);
  const ciX2 = xFor(boot.dropPP.ciHigh);
  ctx.fillStyle = "rgba(124, 58, 237, 0.14)";
  ctx.fillRect(ciX1, pad.top, Math.max(2, ciX2 - ciX1), plotH);

  // Histogram bars.
  for (const bin of hist.bins) {
    const x1 = xFor(bin.low);
    const x2 = xFor(bin.high);
    const barH = (bin.count / Math.max(1, hist.maxCount)) * plotH;
    const inCi = bin.high >= boot.dropPP.ciLow && bin.low <= boot.dropPP.ciHigh;
    ctx.fillStyle = inCi ? "#7c3aed" : "#cbd5e1";
    ctx.fillRect(x1 + 1, plotB - barH, Math.max(2, x2 - x1 - 2), barH);
  }

  // Zero-effect dashed line.
  ctx.save();
  ctx.strokeStyle = "#b3261e";
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(xFor(0), pad.top);
  ctx.lineTo(xFor(0), plotB);
  ctx.stroke();
  ctx.restore();

  // Mean solid line.
  ctx.strokeStyle = "#18222e";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(xFor(boot.dropPP.mean), pad.top);
  ctx.lineTo(xFor(boot.dropPP.mean), plotB);
  ctx.stroke();

  // Axis & deduplicated >= 12px labels with generous spacing.
  ctx.strokeStyle = "#d7ccb5";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad.left, plotB);
  ctx.lineTo(w - pad.right, plotB);
  ctx.stroke();

  ctx.fillStyle = "#334155";
  ctx.font = "12px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const placedXs = [];
  const minGap = compact ? 56 : 52;
  for (const v of [0, boot.dropPP.mean, lo, hi]) {
    const x = xFor(v);
    if (placedXs.some((px) => Math.abs(px - x) < minGap)) continue;
    placedXs.push(x);
    ctx.fillText(`${v.toFixed(1)} pp`, Math.max(pad.left + 8, Math.min(w - pad.right - 16, x)), plotB + 8);
  }
  ctx.fillStyle = "#5d6b78";
  ctx.fillText(
    compact ? "Accuracy drop (pp)" : "Bootstrap accuracy drop after same-source exclusion (pp)",
    pad.left + plotW / 2,
    plotB + 28,
  );

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#18222e";
  ctx.font = "bold 12px system-ui, sans-serif";
  if (compact) {
    ctx.fillText(`Mean: ${boot.dropPP.mean.toFixed(2)} pp`, pad.left, 13);
    ctx.fillText(`95% CI: [${boot.dropPP.ciLow.toFixed(1)}, ${boot.dropPP.ciHigh.toFixed(1)}] pp`, pad.left, 29);
  } else {
    ctx.fillText(
      `Mean: ${boot.dropPP.mean.toFixed(2)} pp   ·   95% CI: [${boot.dropPP.ciLow.toFixed(2)}, ${boot.dropPP.ciHigh.toFixed(2)}] pp`,
      pad.left,
      15,
    );
  }
}
