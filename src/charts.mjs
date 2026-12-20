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
  const layout = auditChartLayout(canvas.width, canvas.height);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, layout.width, layout.height);

  // Horizontal grid lines (30%, 40%, 50% chance, 60%, 80%, 100%).
  ctx.font = "11px system-ui, sans-serif";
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

export function drawRandomizationChart(canvas, randResult) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const layout = randomizationChartLayout(canvas.width, canvas.height, randResult?.total ?? 64);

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

  // X ticks.
  ctx.fillStyle = "#334155";
  ctx.font = "11px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (const [count, label] of [
    [0, "0 (0%)"],
    [16, "16 (25%)"],
    [32, "32 (50%)"],
    [48, "48 (75%)"],
    [64, "64 (100%)"],
  ]) {
    ctx.fillText(label, layout.xForCount(count), layout.plotBottom + 8);
  }
  ctx.fillStyle = "#5d6b78";
  ctx.font = "10.5px system-ui, sans-serif";
  ctx.fillText("Correct predictions out of 64", layout.plotLeft + layout.plotWidth / 2, layout.plotBottom + 26);

  // Legend bar.
  ctx.font = "11px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#1757a8";
  ctx.fillRect(layout.plotLeft, 10, 10, 10);
  ctx.fillStyle = "#18222e";
  ctx.fillText("Current condition (baseline)", layout.plotLeft + 15, 15);
  const lx2 = layout.plotLeft + 185;
  ctx.fillStyle = "#7c3aed";
  ctx.fillRect(lx2, 10, 10, 10);
  ctx.fillStyle = "#18222e";
  ctx.fillText("After same-source exclusion", lx2 + 15, 15);

  if (!randResult) {
    ctx.fillStyle = "#5d6b78";
    ctx.textAlign = "center";
    ctx.font = "13px system-ui, sans-serif";
    ctx.fillText(
      "Click 'Run 1,000 label rounds' to plot accuracy distributions",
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
  ctx.font = "10.5px system-ui, sans-serif";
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
export function drawConvergenceChart(canvas, conv) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const pad = { left: 52, right: 24, top: 30, bottom: 40 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const plotB = h - pad.bottom;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);

  if (!conv || !conv.points || conv.points.length === 0) {
    ctx.fillStyle = "#5d6b78";
    ctx.font = "13px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Convergence data unavailable on a flipped run.", w / 2, h / 2);
    return;
  }

  const maxLog = Math.log10(Math.max(10, conv.maxRounds));
  const xForRound = (r) => pad.left + (Math.log10(Math.max(1, r)) / maxLog) * plotW;
  const minY = 30;
  const maxY = 102;
  const yForPct = (pct) => plotB - ((Math.max(minY, Math.min(maxY, pct)) - minY) / (maxY - minY)) * plotH;

  // Horizontal grid lines.
  ctx.strokeStyle = "#ece5d6";
  ctx.lineWidth = 1;
  ctx.fillStyle = "#5d6b78";
  ctx.font = "11px system-ui, sans-serif";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (const pct of [40, 50, 60, 70, 80, 90, 100]) {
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
  for (const r of [1, 5, 10, 50, 100, 500, 1000]) {
    if (r > conv.maxRounds) continue;
    const x = xForRound(r);
    ctx.fillText(String(r), x, plotB + 8);
  }
  ctx.fillText("Independent coin-flip label rounds (log scale)", pad.left + plotW / 2, plotB + 23);

  // Dashed theoretical baseline and 50% excluded lines.
  ctx.save();
  ctx.setLineDash([6, 4]);
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = "#d95f06";
  ctx.beginPath();
  ctx.moveTo(pad.left, yForPct(conv.theoreticalBaselinePct));
  ctx.lineTo(w - pad.right, yForPct(conv.theoreticalBaselinePct));
  ctx.stroke();

  ctx.strokeStyle = "#7c3aed";
  ctx.beginPath();
  ctx.moveTo(pad.left, yForPct(conv.theoreticalExcludedPct));
  ctx.lineTo(w - pad.right, yForPct(conv.theoreticalExcludedPct));
  ctx.stroke();
  ctx.restore();

  // Measured cumulative curves.
  const drawCurve = (key, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    conv.points.forEach((pt, idx) => {
      const x = xForRound(pt.round);
      const y = yForPct(pt[key]);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  };
  drawCurve("baselinePct", "#1757a8");
  drawCurve("excludedPct", "#6d28d9");

  // Final dots.
  const last = conv.points[conv.points.length - 1];
  for (const [val, color] of [
    [last.baselinePct, "#1757a8"],
    [last.excludedPct, "#6d28d9"],
  ]) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(xForRound(last.round), yForPct(val), 4.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Top legend (compact so all 4 labels fit comfortably inside 720 px).
  ctx.font = "10.5px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const items = [
    ["#1757a8", `Baseline (${conv.measuredBaselinePct}%)`],
    ["#d95f06", `Theory 0.5+0.5q (${conv.theoreticalBaselinePct.toFixed(2)}%)`],
    ["#6d28d9", `Excluded (${conv.measuredExcludedPct}%)`],
    ["#7c3aed", "Theory 50%"],
  ];
  let lx = pad.left;
  for (const [color, text] of items) {
    ctx.fillStyle = color;
    ctx.fillRect(lx, 10, 9, 9);
    ctx.fillStyle = "#18222e";
    ctx.fillText(text, lx + 13, 15);
    lx += ctx.measureText(text).width + 29;
  }
}

/**
 * Interactive bipartite Leakage Flow diagram linking 128 training rows (left)
 * to 64 locked test tiles (right). `progress` in [0, 1] smoothly morphs edges
 * from baseline neighbours to excluded neighbours.
 */
export function drawLeakageFlow(canvas, result, audit, { progress = 0, selectedTest = 0 } = {}) {
  const ctx = canvas.getContext("2d");
  if (!ctx || !result || !audit) return;
  const layout = flowNodeLayout(canvas.width, canvas.height);
  const t = Math.max(0, Math.min(1, progress));

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, layout.width, layout.height);

  // Subtle background bands strictly left of the training nodes.
  ctx.fillStyle = "#f4f7fb";
  ctx.fillRect(8, layout.topY - 8, layout.trainX - 16, layout.splitY - layout.topY + 4);
  ctx.fillStyle = "#fff5e8";
  ctx.fillRect(8, layout.splitY + 4, layout.trainX - 16, layout.bottomY - layout.splitY + 6);

  // Column headers & labels (sized to clear trainX cleanly).
  ctx.font = "bold 10.5px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#334155";
  ctx.textAlign = "left";
  ctx.fillText("TRAINING SET (128)", 12, 16);
  ctx.fillText("Fixed (#1–64)", 14, layout.topY + 12);
  ctx.fillStyle = "#9a4200";
  ctx.fillText(
    result.conditionId === "unseen" ? "Unseen (#65–128)" : "Paired (#65–128)",
    14,
    layout.splitY + 18,
  );
  ctx.textAlign = "right";
  ctx.fillStyle = "#334155";
  ctx.fillText("TEST SET (64 LOCKED)", layout.width - 12, 16);

  const midX = (layout.trainX + layout.testX) / 2;

  // Draw all 64 edges (selected edge last so it pops on top).
  const drawEdge = (i, isSelected) => {
    const row = audit.rows[i];
    const te = layout.testNodes[i];
    const tr0 = layout.trainNodes[row.originalNeighbour];
    const tr1 = layout.trainNodes[row.excludedNeighbour];
    const startY = tr0.y + (tr1.y - tr0.y) * t;
    const isSameOrig = result.train[row.originalNeighbour].sourceId === result.test[i].sourceId;

    let color;
    let alpha;
    if (isSameOrig && row.changed) {
      color = t > 0.5 ? "#7c3aed" : "#d95f06";
      alpha = isSelected ? 1 : 0.72;
    } else if (isSameOrig) {
      color = t > 0.5 ? "#1d4ed8" : "#ea580c";
      alpha = isSelected ? 1 : 0.52;
    } else {
      color = "#1757a8";
      alpha = isSelected ? 0.95 : 0.24;
    }

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = isSelected ? 3.2 : isSameOrig ? 1.7 : 1.0;
    ctx.beginPath();
    ctx.moveTo(layout.trainX, startY);
    ctx.bezierCurveTo(midX - 30, startY, midX + 30, te.y, layout.testX, te.y);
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

  // Test nodes coloured by active correctness/change status.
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
    ctx.beginPath();
    ctx.arc(node.x + 2, node.y, i === selectedTest ? 4.2 : 2.3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Selected tile callout on right margin.
  if (selectedTest >= 0 && selectedTest < layout.testNodes.length) {
    const node = layout.testNodes[selectedTest];
    const row = audit.rows[selectedTest];
    ctx.fillStyle = "#18222e";
    ctx.textAlign = "left";
    ctx.font = "bold 11px system-ui, sans-serif";
    const activeNbr = t > 0.5 ? row.excludedNeighbour : row.originalNeighbour;
    ctx.fillText(`Tile #${selectedTest + 1} ← #${activeNbr + 1}`, node.x + 10, node.y);
  }

  // Bottom legend.
  ctx.font = "11px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.fillStyle = "#5d6b78";
  const legendItems = [
    ["#d95f06", "Same-source leak"],
    ["#1757a8", "Different source"],
    ["#7c3aed", "Flipped after exclusion"],
  ];
  let lx = 12;
  for (const [color, text] of legendItems) {
    ctx.fillStyle = color;
    ctx.fillRect(lx, layout.height - 15, 10, 10);
    ctx.fillStyle = "#18222e";
    ctx.fillText(text, lx + 14, layout.height - 10);
    lx += ctx.measureText(text).width + 28;
  }

  // Live state pill centered at top.
  const activeCorrect = t > 0.5 ? audit.excludedCorrect : audit.baselineCorrect;
  const pct = Math.round((activeCorrect / audit.total) * 10000) / 100;
  const badgeText =
    t > 0.5
      ? `EXCLUDED: ${pct}% (${activeCorrect}/${audit.total})`
      : `BASELINE: ${pct}% (${activeCorrect}/${audit.total})`;
  ctx.font = "bold 11.5px system-ui, sans-serif";
  const bw = ctx.measureText(badgeText).width + 18;
  const bx = (layout.width - bw) / 2;
  ctx.fillStyle = t > 0.5 ? "#7c3aed" : "#18222e";
  ctx.fillRect(bx, 6, bw, 20);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.fillText(badgeText, layout.width / 2, 16);
}

/**
 * Two-axis Leakage Stress Test plot: accuracy vs leaked source fraction
 * (0%..100%) across overlap curves (80%, 40%, 0%) + Unseen dashed baseline.
 */
export function drawStressTestChart(canvas, sweep, { activeLeakPct = 100, activeOverlap = 80 } = {}) {
  const ctx = canvas.getContext("2d");
  if (!ctx || !sweep) return;
  const w = canvas.width;
  const h = canvas.height;
  const pad = { left: 52, right: 24, top: 32, bottom: 44 };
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
  ctx.font = "11px system-ui, sans-serif";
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
  for (const pct of [0, 20, 40, 60, 80, 100]) {
    ctx.fillText(`${pct}%`, xForPct(pct), plotB + 8);
  }
  ctx.fillText("Test sources leaked into training (%)", pad.left + plotW / 2, plotB + 25);

  // Dashed Unseen control baseline.
  ctx.save();
  ctx.strokeStyle = "#64748b";
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = 1.5;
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
  for (const s of sweep.series) {
    const color = colorMap[s.overlapPercent] || "#1757a8";
    const isActive = s.overlapPercent === activeOverlap;
    ctx.strokeStyle = color;
    ctx.lineWidth = isActive ? 3.0 : 1.8;
    ctx.beginPath();
    s.points.forEach((pt, idx) => {
      const x = xForPct(pt.leakFractionPct);
      const y = yForPct(pt.accuracyPct);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    for (const pt of s.points) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(xForPct(pt.leakFractionPct), yForPct(pt.accuracyPct), isActive ? 3.6 : 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Legend.
  ctx.font = "11px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  let lx = pad.left;
  for (const s of sweep.series) {
    const color = colorMap[s.overlapPercent] || "#1757a8";
    const label = `${s.overlapPercent}% overlap`;
    ctx.fillStyle = color;
    ctx.fillRect(lx, 11, 10, 10);
    ctx.fillStyle = "#18222e";
    ctx.fillText(label, lx + 14, 16);
    lx += ctx.measureText(label).width + 26;
  }
  ctx.fillStyle = "#64748b";
  ctx.fillRect(lx, 14, 12, 3);
  ctx.fillStyle = "#18222e";
  ctx.fillText(`Unseen (${sweep.unseenAccuracyPct}%)`, lx + 16, 16);
}

/**
 * Histogram of source-level bootstrap accuracy drops (pp) with shaded 95% CI.
 */
export function drawBootstrapChart(canvas, boot) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const pad = { left: 48, right: 24, top: 28, bottom: 42 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const plotB = h - pad.bottom;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);

  if (!boot || !boot.dropHistogram) {
    ctx.fillStyle = "#5d6b78";
    ctx.font = "13px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Click 'Run 1,000 source bootstraps' to plot 95% CI", w / 2, h / 2);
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

  // Axis & labels.
  ctx.strokeStyle = "#d7ccb5";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad.left, plotB);
  ctx.lineTo(w - pad.right, plotB);
  ctx.stroke();

  ctx.fillStyle = "#334155";
  ctx.font = "11px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  // Deduplicate and space X ticks so 0.0 pp / mean / bounds never overlap.
  const placedXs = [];
  for (const v of [0, boot.dropPP.mean, lo, hi]) {
    const x = xFor(v);
    if (placedXs.some((px) => Math.abs(px - x) < 48)) continue;
    placedXs.push(x);
    ctx.fillText(`${v.toFixed(1)} pp`, x, plotB + 7);
  }
  ctx.fillStyle = "#5d6b78";
  ctx.fillText("Bootstrap accuracy drop after same-source exclusion (percentage points)", pad.left + plotW / 2, plotB + 24);

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#18222e";
  ctx.fillText(
    `Mean: ${boot.dropPP.mean.toFixed(2)} pp   ·   95% CI: [${boot.dropPP.ciLow.toFixed(2)}, ${boot.dropPP.ciHigh.toFixed(2)}] pp`,
    pad.left,
    14,
  );
}
