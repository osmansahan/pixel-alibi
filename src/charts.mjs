// Zero-dependency Canvas 2D renderers for Pixel Alibi.
// All coordinate geometry comes from pure helpers in src/ui.mjs.

import { CONDITIONS } from "./split.mjs";
import { auditChartLayout, randomizationChartLayout, sourceStripLayout } from "./ui.mjs";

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

  // Legend.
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
