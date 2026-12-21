// Canvas 2D & pure-DOM SVG chart renderers (zero innerHTML, HiDPI editorial system).

import { CONDITIONS } from "./split.mjs";
import {
  auditChartLayout,
  flowNodeLayout,
  randomizationChartLayout,
  sourceStripLayout,
} from "./ui.mjs";

const SVG_NS = "http://www.w3.org/2000/svg";
const FONT_SANS = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif';
const FONT_MONO = '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

const COLORS = Object.freeze({
  bg: "#ffffff",
  ink: "#191919",
  inkSoft: "#373a40",
  muted: "#60646c",
  grid: "#e6e8eb",
  axis: "#d5d8de",
  blue: "#2457c5",
  leak: "#b83e32",
  clean: "#18724f",
  passive: "#9da5b1",
});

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

function getDpr() {
  if (typeof window === "undefined") return 1;
  const raw = Number(window.devicePixelRatio);
  if (!Number.isFinite(raw) || raw < 1) return 1;
  return Math.min(2, raw);
}

function measureContainerContentWidth(canvas) {
  const parent = canvas?.parentElement;
  if (!parent || !parent.clientWidth) return canvas?.clientWidth || 0;
  let padX = 0;
  if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
    const cs = window.getComputedStyle(parent);
    padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
  }
  return Math.max(0, Math.floor(parent.clientWidth - padX));
}

function applyHiDPISize(canvas, ctx, logicalW, logicalH, dpr, applyCssSize) {
  const physW = Math.round(logicalW * dpr);
  const physH = Math.round(logicalH * dpr);
  if (canvas.width !== physW) canvas.width = physW;
  if (canvas.height !== physH) canvas.height = physH;
  if (applyCssSize && canvas.style) {
    canvas.style.width = `${logicalW}px`;
    canvas.style.height = `${logicalH}px`;
  }
  if (canvas.dataset) {
    canvas.dataset.logicalWidth = String(logicalW);
    canvas.dataset.logicalHeight = String(logicalH);
  }
  if (ctx && typeof ctx.setTransform === "function") {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
}

/**
 * Resize a chart canvas backing buffer at up to 2x HiDPI matching its container's
 * exact CSS content width so typography and curves stay razor-sharp from 320px to 1920px.
 */
export function fitChartCanvas(canvas, defaultW = 942, defaultH = 260, { minMobileH = null } = {}) {
  if (!canvas) return { width: defaultW, height: defaultH, compact: false, dpr: 1 };
  const ctx = canvas.getContext("2d");
  const dpr = getDpr();

  if (canvas.dataset && canvas.dataset.fixedSize === "true") {
    const baseW = Number(canvas.dataset.baseWidth) || canvas.width || defaultW;
    const baseH = Number(canvas.dataset.baseHeight) || canvas.height || defaultH;
    if (!canvas.dataset.baseWidth) {
      canvas.dataset.baseWidth = String(baseW);
      canvas.dataset.baseHeight = String(baseH);
    }
    applyHiDPISize(canvas, ctx, baseW, baseH, dpr, true);
    return { width: baseW, height: baseH, compact: baseW < 520, dpr };
  }

  const availW = measureContainerContentWidth(canvas);
  const targetW = availW > 0 ? Math.max(220, Math.min(defaultW, availW)) : defaultW;
  const compact = targetW < 520;
  const targetH = compact ? (minMobileH ?? Math.round(defaultH * 1.12)) : defaultH;

  applyHiDPISize(canvas, ctx, targetW, targetH, dpr, availW > 0 || dpr > 1);
  return { width: targetW, height: targetH, compact, dpr };
}

function fitFixedCanvas(canvas, logicalW, logicalH) {
  const ctx = canvas.getContext("2d");
  const dpr = getDpr();
  if (canvas.dataset) {
    canvas.dataset.logicalWidth = String(logicalW);
    canvas.dataset.logicalHeight = String(logicalH);
  }
  const physW = Math.round(logicalW * dpr);
  const physH = Math.round(logicalH * dpr);
  if (canvas.width !== physW) canvas.width = physW;
  if (canvas.height !== physH) canvas.height = physH;
  if (ctx && typeof ctx.setTransform === "function") {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  return { ctx, width: logicalW, height: logicalH, dpr };
}

function drawWrappedCenteredText(ctx, text, cx, cy, maxWidth, lineHeight = 17) {
  const safeMax = Math.max(120, maxWidth);
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width <= safeMax || !line) {
      line = candidate;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const startY = cy - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((ln, idx) => ctx.fillText(ln, cx, startY + idx * lineHeight));
}

function drawWrappedLegend(ctx, items, startX, maxRight, startY = 14, rowStep = 17) {
  ctx.font = `500 12px ${FONT_SANS}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  let x = startX;
  let y = startY;
  for (const item of items) {
    const tw = ctx.measureText(item.text).width;
    const itemW = 18 + tw + 14;
    if (x > startX && x + itemW > maxRight) {
      x = startX;
      y += rowStep;
    }
    if (item.dash && item.dash.length) {
      ctx.save();
      ctx.strokeStyle = item.color;
      ctx.lineWidth = 2;
      ctx.setLineDash(item.dash);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 12, y);
      ctx.stroke();
      ctx.restore();
    } else if (item.line) {
      ctx.save();
      ctx.strokeStyle = item.color;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 12, y);
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.fillStyle = item.color;
      ctx.fillRect(x, y - 4, 9, 9);
    }
    ctx.fillStyle = COLORS.inkSoft;
    ctx.fillText(item.text, x + 16, y);
    x += itemW;
  }
}

function placeDirectLabels(labels, minY, maxY, minGap = 17) {
  const sorted = labels
    .map((item) => ({ ...item, y: Math.max(minY, Math.min(maxY, item.y)) }))
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].y - sorted[i - 1].y < minGap) {
      sorted[i].y = sorted[i - 1].y + minGap;
    }
  }
  const overflow = sorted.length > 0 ? sorted[sorted.length - 1].y - maxY : 0;
  if (overflow > 0) {
    for (let i = sorted.length - 1; i >= 0; i--) {
      sorted[i].y -= overflow;
      if (i > 0 && sorted[i].y - sorted[i - 1].y < minGap) {
        sorted[i - 1].y = sorted[i].y - minGap;
      }
    }
    if (sorted[0].y < minY) sorted[0].y = minY;
  }
  return sorted;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

// ===== Authentic 64x64 EuroSAT Sprite Sheet (12x16 grid = 768x1024 WebP) =====
let eurosatSprite = null;
let eurosatSpriteState = "idle"; // "idle" | "loading" | "ready" | "error"
const eurosatListeners = new Set();

export function loadEurosatSprite(onReady) {
  if (typeof Image === "undefined") return false;
  if (eurosatSpriteState === "ready") return true;
  if (typeof onReady === "function") eurosatListeners.add(onReady);
  if (eurosatSpriteState === "loading" || eurosatSpriteState === "error") return false;
  eurosatSpriteState = "loading";
  const img = new Image();
  img.onload = () => {
    eurosatSprite = img;
    eurosatSpriteState = "ready";
    for (const cb of [...eurosatListeners]) {
      eurosatListeners.delete(cb);
      try { cb(); } catch {}
    }
  };
  img.onerror = () => {
    eurosatSpriteState = "error";
    eurosatListeners.clear();
  };
  img.src = new URL("../assets/eurosat-64-sprite.webp", import.meta.url).href;
  return false;
}

export function drawOriginalSatellitePatch(canvas, sourceId, model, sources, onReady) {
  if (!canvas) return;
  const { ctx, width, height } = fitFixedCanvas(canvas, 180, 180);
  if (!ctx) return;

  ctx.fillStyle = "#f4f5f7";
  ctx.fillRect(0, 0, width, height);

  const ready = loadEurosatSprite(onReady);
  if (ready && eurosatSprite && Number.isInteger(sourceId) && sourceId >= 0 && sourceId < 192) {
    const col = sourceId % 12;
    const row = Math.floor(sourceId / 12);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(eurosatSprite, col * 64, row * 64, 64, 64, 0, 0, width, height);
    ctx.imageSmoothingEnabled = true;

    // Subtle matte outside the centered 64x32 horizontal model strip (y: 16..48 out of 64)
    const stripTop = (16 / 64) * height;
    const stripH = (32 / 64) * height;
    ctx.fillStyle = "rgba(25, 25, 25, 0.34)";
    ctx.fillRect(0, 0, width, stripTop);
    ctx.fillRect(0, stripTop + stripH, width, height - (stripTop + stripH));

    // Hairline strip boundary
    ctx.strokeStyle = "rgba(255, 255, 255, 0.72)";
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, stripTop + 0.5, width - 1, stripH - 1);

    const drawRectOutline = (rect, color) => {
      if (!rect) return;
      const rx = (rect.x / 20) * width;
      const rw = (rect.w / 20) * width;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.6;
      ctx.strokeRect(rx + 1.5, stripTop + 1.5, rw - 3, stripH - 3);
    };

    if (model && model.testEntry && model.testEntry.sourceId === sourceId) {
      drawRectOutline(model.testEntry.rect, COLORS.blue);
    }
    if (model && model.chosenEntry && model.chosenEntry.sourceId === sourceId) {
      drawRectOutline(model.chosenEntry.rect, COLORS.leak);
    }
    return;
  }

  // Honest fallback while sprite is loading: show the 20x10 model strip centered
  const src = sources?.[sourceId];
  if (!src) return;
  const rgb = src.rgb || null;
  const stripTop = height * 0.25;
  const cellW = width / 20;
  const cellH = (height * 0.5) / 10;
  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 20; x++) {
      const i = y * 20 + x;
      ctx.fillStyle = rgb
        ? `rgb(${rgb[i * 3]},${rgb[i * 3 + 1]},${rgb[i * 3 + 2]})`
        : PALETTE[src.pixels[i]];
      ctx.fillRect(x * cellW, stripTop + y * cellH, cellW + 0.3, cellH + 0.3);
    }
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
  const { ctx, width, height } = fitFixedCanvas(canvas, 400, 248);
  if (!ctx) return;
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, width, height);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  const drawWindow = (ox, oy, s, rect, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.strokeRect(ox + rect.x * s + 1.5, oy + rect.y * s + 1.5, rect.w * s - 3, rect.h * s - 3);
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
    ctx.strokeStyle = "rgba(25,25,25,0.55)";
    ctx.lineWidth = 1.5;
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
    ctx.fillStyle = COLORS.inkSoft;
    ctx.font = `600 11px ${FONT_MONO}`;
    ctx.fillText(`SOURCE #${model.testEntry.sourceId + 1} (20×10 MODEL INPUT)`, layout.labelX, layout.labelY);
    drawStrip(model.testEntry.sourceId, layout.stripX, layout.stripY, layout.scale);
    drawWindow(layout.stripX, layout.stripY, layout.scale, model.testEntry.rect, COLORS.blue);
    drawWindow(layout.stripX, layout.stripY, layout.scale, model.chosenEntry.rect, COLORS.leak);
    if (model.sharedPixelsWithChosen > 0) {
      const ix = Math.max(model.testEntry.rect.x, model.chosenEntry.rect.x);
      const iw = Math.min(
        model.testEntry.rect.x + model.testEntry.rect.w,
        model.chosenEntry.rect.x + model.chosenEntry.rect.w,
      ) - ix;
      if (iw > 0) hatch(layout.stripX, layout.stripY, layout.scale, { x: ix, y: 0, w: iw, h: 10 });
    }
  } else {
    ctx.font = `600 10.5px ${FONT_MONO}`;
    ctx.fillStyle = COLORS.blue;
    ctx.fillText(`TEST SOURCE #${model.testEntry.sourceId + 1}`, layout.testLabelX, layout.testLabelY);
    drawStrip(model.testEntry.sourceId, layout.testStripX, layout.testStripY, layout.scale);
    drawWindow(layout.testStripX, layout.testStripY, layout.scale, model.testEntry.rect, COLORS.blue);
    ctx.fillStyle = COLORS.leak;
    ctx.fillText(`TRAIN SOURCE #${model.chosenEntry.sourceId + 1}`, layout.trainLabelX, layout.trainLabelY);
    drawStrip(model.chosenEntry.sourceId, layout.trainStripX, layout.trainStripY, layout.scale);
    drawWindow(layout.trainStripX, layout.trainStripY, layout.scale, model.chosenEntry.rect, COLORS.leak);
  }
}

export function drawHistogram(canvas, model) {
  const { ctx, width: w, height: h } = fitFixedCanvas(canvas, 384, 84);
  if (!ctx) return;

  const padTop = 8;
  const padBottom = 17;
  const innerH = h - padTop - padBottom;
  const slotW = w / model.bins;

  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = COLORS.axis;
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
      ctx.fillStyle = COLORS.blue;
      ctx.fillRect(x + 0.5, h - padBottom - barH, Math.max(1.5, slotW * 0.44), barH);
    }
    if (rVal > 0) {
      const barH = (rVal / model.maxBin) * innerH;
      ctx.fillStyle = COLORS.leak;
      ctx.fillRect(x + slotW * 0.48, h - padBottom - barH, Math.max(1.5, slotW * 0.44), barH);
    }
  }

  ctx.fillStyle = COLORS.muted;
  ctx.font = `500 10.5px ${FONT_MONO}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText("0", 4, h - 3);
  ctx.textAlign = "center";
  ctx.fillText("colour bin", w / 2, h - 3);
  ctx.textAlign = "right";
  ctx.fillText("63", w - 4, h - 3);
}

export function drawAuditChart(canvas, summary) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width, height, compact } = fitChartCanvas(canvas, 920, 270, { minMobileH: 300 });
  const layout = auditChartLayout(width, height);

  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, layout.width, layout.height);

  ctx.font = `500 12px ${FONT_MONO}`;
  ctx.textBaseline = "middle";
  for (const pct of [30, 40, 50, 60, 80, 100]) {
    const y = layout.yForPct(pct);
    ctx.save();
    ctx.strokeStyle = pct === 50 ? COLORS.passive : COLORS.grid;
    ctx.lineWidth = pct === 50 ? 1.2 : 1;
    if (pct === 50) ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(layout.plotLeft, y);
    ctx.lineTo(layout.plotRight, y);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = pct === 50 ? COLORS.inkSoft : COLORS.muted;
    ctx.textAlign = "right";
    ctx.fillText(`${pct}%`, layout.plotLeft - 7, y);
  }

  ctx.save();
  ctx.strokeStyle = COLORS.axis;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(layout.dividerX, layout.plotTop);
  ctx.lineTo(layout.dividerX, layout.plotBottom);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = COLORS.inkSoft;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.font = `500 ${width < 340 ? 10.5 : 12}px ${FONT_SANS}`;
  for (const cid of [...layout.overlapConditionIds, layout.unseenConditionId]) {
    const cond = CONDITIONS.find((c) => c.id === cid);
    const x = layout.xForCondition(cid);
    const lbl = compact ? cond.shortLabel.replace("Unseen", "New") : cond.shortLabel;
    ctx.fillText(lbl, Math.min(layout.width - 14, Math.max(layout.plotLeft, x)), layout.plotBottom + 10);
  }
  ctx.fillStyle = COLORS.muted;
  ctx.font = `500 11.5px ${FONT_SANS}`;
  ctx.fillText(compact ? "Overlap" : "Same-source overlap", (layout.plotLeft + layout.dividerX) / 2, layout.plotBottom + 32);
  ctx.textAlign = width < 340 ? "right" : "center";
  ctx.fillText("Disjoint", width < 340 ? layout.width - 6 : layout.unseenX, layout.plotBottom + 32);

  const series = [
    { key: "baselinePct", label: "Baseline", color: COLORS.blue, marker: "circle", width: 2.4, dash: [] },
    { key: "placeboPct", label: compact ? "Placebo" : "Placebo excluded", color: COLORS.passive, marker: "square", width: 1.9, dash: [6, 4] },
    { key: "excludedPct", label: compact ? "Excluded" : "Same-source excluded", color: COLORS.clean, marker: "diamond", width: 2.2, dash: [3, 3] },
  ];
  drawWrappedLegend(
    ctx,
    series.map((s) => ({ color: s.color, text: s.label, dash: s.dash, line: s.dash.length === 0 })),
    layout.plotLeft,
    layout.width - 8,
    14,
    18,
  );

  if (!summary || summary.length === 0) {
    ctx.fillStyle = COLORS.muted;
    ctx.font = `500 12.5px ${FONT_SANS}`;
    drawWrappedCenteredText(
      ctx,
      "Click 'Run 100 experiments' to plot live results",
      layout.plotLeft + layout.plotWidth / 2,
      layout.plotTop + layout.plotHeight / 2,
      layout.plotWidth - 20,
      18,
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
      ctx.strokeStyle = COLORS.bg;
      ctx.lineWidth = 1.5;
      if (s.marker === "square") {
        ctx.fillRect(x - 3.5, y - 3.5, 7, 7);
        ctx.strokeRect(x - 3.5, y - 3.5, 7, 7);
      } else if (s.marker === "diamond") {
        ctx.beginPath();
        ctx.moveTo(x, y - 4.5);
        ctx.lineTo(x + 4.5, y);
        ctx.lineTo(x, y + 4.5);
        ctx.lineTo(x - 4.5, y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
  }
}

export function drawRandomizationChart(
  canvas,
  randResult,
  emptyMessage = "Click 'Run 1,000 rounds' to plot accuracy distributions",
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width, height, compact } = fitChartCanvas(canvas, 920, 230, { minMobileH: 255 });
  const layout = randomizationChartLayout(width, height, randResult?.total ?? 64);

  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, layout.width, layout.height);

  ctx.strokeStyle = COLORS.axis;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(layout.plotLeft, layout.plotBottom);
  ctx.lineTo(layout.plotRight, layout.plotBottom);
  ctx.stroke();

  const chanceX = layout.xForCount(layout.total / 2);
  ctx.save();
  ctx.strokeStyle = COLORS.passive;
  ctx.lineWidth = 1.2;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(chanceX, layout.plotTop);
  ctx.lineTo(chanceX, layout.plotBottom);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = COLORS.inkSoft;
  ctx.font = `500 12px ${FONT_MONO}`;
  ctx.textBaseline = "top";
  const ticks = compact
    ? [[0, "0%"], [32, "50%"], [64, "100%"]]
    : [[0, "0 (0%)"], [16, "16 (25%)"], [32, "32 (50%)"], [48, "48 (75%)"], [64, "64 (100%)"]];
  for (const [count, label] of ticks) {
    if (count === layout.total) {
      ctx.textAlign = "right";
      ctx.fillText(label, layout.width - 10, layout.plotBottom + 8);
    } else if (count === 0) {
      ctx.textAlign = "left";
      ctx.fillText(label, layout.plotLeft, layout.plotBottom + 8);
    } else {
      ctx.textAlign = "center";
      ctx.fillText(label, layout.xForCount(count), layout.plotBottom + 8);
    }
  }
  ctx.textAlign = "center";
  ctx.fillStyle = COLORS.muted;
  ctx.font = `500 11.5px ${FONT_SANS}`;
  ctx.fillText("Correct predictions / 64", layout.plotLeft + layout.plotWidth / 2, layout.plotBottom + 28);

  drawWrappedLegend(
    ctx,
    [
      { color: COLORS.blue, text: compact ? "Baseline" : "Current condition (baseline)" },
      { color: COLORS.clean, text: compact ? "Excluded" : "After same-source exclusion" },
    ],
    layout.plotLeft,
    layout.width - 8,
    14,
    17,
  );

  if (!randResult) {
    ctx.fillStyle = COLORS.muted;
    ctx.font = `500 12.5px ${FONT_SANS}`;
    drawWrappedCenteredText(
      ctx,
      emptyMessage,
      layout.plotLeft + layout.plotWidth / 2,
      layout.plotTop + layout.plotHeight / 2,
      layout.plotWidth - 16,
      18,
    );
    return;
  }

  let maxFreq = 1;
  for (let i = 0; i <= layout.total; i++) {
    if (randResult.origHistogram[i] > maxFreq) maxFreq = randResult.origHistogram[i];
    if (randResult.exclHistogram[i] > maxFreq) maxFreq = randResult.exclHistogram[i];
  }

  ctx.fillStyle = COLORS.muted;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.font = `500 11.5px ${FONT_MONO}`;
  ctx.fillText(String(maxFreq), layout.plotLeft - 7, layout.plotTop + 4);
  ctx.fillText("0", layout.plotLeft - 7, layout.plotBottom);

  const barW = Math.max(2, layout.slotWidth * 0.44);
  for (let c = 0; c <= layout.total; c++) {
    const cx = layout.xForCount(c);
    const eFreq = randResult.exclHistogram[c];
    if (eFreq > 0) {
      const y = layout.yForFreq(eFreq, maxFreq);
      ctx.fillStyle = "rgba(24, 114, 79, 0.72)";
      ctx.fillRect(cx - barW * 0.95, y, barW, layout.plotBottom - y);
    }
    const oFreq = randResult.origHistogram[c];
    if (oFreq > 0) {
      const y = layout.yForFreq(oFreq, maxFreq);
      ctx.fillStyle = "rgba(36, 87, 197, 0.85)";
      ctx.fillRect(cx, y, barW, layout.plotBottom - y);
    }
  }
}

export function drawConvergenceChart(
  canvas,
  conv,
  emptyMessage = "Convergence data unavailable on a flipped run.",
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width: w, height: h, compact } = fitChartCanvas(canvas, 920, 240, { minMobileH: 265 });
  const pad = {
    left: 48,
    right: compact ? 16 : 156,
    top: compact ? 54 : 20,
    bottom: 44,
  };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const plotB = h - pad.bottom;

  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, w, h);

  if (!conv || !conv.points || conv.points.length === 0) {
    ctx.fillStyle = COLORS.muted;
    ctx.font = `500 12.5px ${FONT_SANS}`;
    drawWrappedCenteredText(ctx, emptyMessage, w / 2, h / 2, w - 32, 18);
    return;
  }

  const maxLog = Math.log10(Math.max(10, conv.maxRounds));
  const xForRound = (r) => pad.left + (Math.log10(Math.max(1, r)) / maxLog) * plotW;
  const minY = 30;
  const maxY = 102;
  const yForPct = (pct) => plotB - ((Math.max(minY, Math.min(maxY, pct)) - minY) / (maxY - minY)) * plotH;

  ctx.font = `500 12px ${FONT_MONO}`;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  const yTicks = compact ? [40, 60, 80, 100] : [40, 50, 60, 70, 80, 90, 100];
  for (const pct of yTicks) {
    const y = yForPct(pct);
    ctx.save();
    ctx.strokeStyle = pct === 50 ? COLORS.axis : COLORS.grid;
    ctx.lineWidth = 1;
    if (pct === 50) ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = pct === 50 ? COLORS.inkSoft : COLORS.muted;
    ctx.fillText(`${pct}%`, pad.left - 8, y);
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillStyle = COLORS.muted;
  const xTicks = compact ? [1, 10, 100, 1000] : [1, 5, 10, 50, 100, 500, 1000];
  for (const r of xTicks) {
    if (r > conv.maxRounds) continue;
    const tx = xForRound(r);
    if (r === conv.maxRounds && compact) {
      ctx.textAlign = "right";
      ctx.fillText(String(r), w - 8, plotB + 8);
      ctx.textAlign = "center";
    } else {
      ctx.fillText(String(r), tx, plotB + 8);
    }
  }
  ctx.font = `500 11.5px ${FONT_SANS}`;
  ctx.fillText(
    compact ? "Label rounds (log)" : "Independent coin-flip label rounds (log scale)",
    pad.left + plotW / 2,
    plotB + 26,
  );

  ctx.save();
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = COLORS.leak;
  ctx.beginPath();
  ctx.moveTo(pad.left, yForPct(conv.theoreticalBaselinePct));
  ctx.lineTo(w - pad.right, yForPct(conv.theoreticalBaselinePct));
  ctx.stroke();

  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = COLORS.passive;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(pad.left, yForPct(conv.theoreticalExcludedPct));
  ctx.lineTo(w - pad.right, yForPct(conv.theoreticalExcludedPct));
  ctx.stroke();
  ctx.restore();

  const drawCurve = (key, color) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.1;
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
  drawCurve("baselinePct", COLORS.blue);
  drawCurve("excludedPct", COLORS.clean);

  const last = conv.points[conv.points.length - 1];
  const endX = xForRound(last.round);
  const baseEndY = yForPct(last.baselinePct);
  const exclEndY = yForPct(last.excludedPct);
  for (const [cy, col] of [
    [baseEndY, COLORS.blue],
    [exclEndY, COLORS.clean],
  ]) {
    ctx.fillStyle = col;
    ctx.strokeStyle = COLORS.bg;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(endX, cy, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  if (compact) {
    drawWrappedLegend(
      ctx,
      [
        { color: COLORS.blue, text: `Base ${conv.measuredBaselinePct}%`, line: true },
        { color: COLORS.leak, text: `Theory ${conv.theoreticalBaselinePct.toFixed(1)}%`, dash: [5, 4] },
        { color: COLORS.clean, text: `Excl ${conv.measuredExcludedPct}%`, line: true },
        { color: COLORS.passive, text: "Chance 50%", dash: [3, 3] },
      ],
      pad.left,
      w - 8,
      14,
      17,
    );
  } else {
    const placed = placeDirectLabels(
      [
        { y: baseEndY, text: `Baseline ${conv.measuredBaselinePct}%`, color: COLORS.blue, bold: true },
        { y: yForPct(conv.theoreticalBaselinePct), text: `Theory ${conv.theoreticalBaselinePct.toFixed(1)}%`, color: COLORS.leak, bold: false },
        { y: exclEndY, text: `Excluded ${conv.measuredExcludedPct}%`, color: COLORS.clean, bold: true },
        { y: yForPct(conv.theoreticalExcludedPct), text: "Chance 50.0%", color: COLORS.muted, bold: false },
      ],
      pad.top + 8,
      plotB - 4,
      17,
    );
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    for (const lbl of placed) {
      ctx.font = `${lbl.bold ? "600" : "500"} 12px ${FONT_MONO}`;
      ctx.fillStyle = lbl.color;
      ctx.fillText(lbl.text, endX + 10, lbl.y);
    }
  }
}

export function drawLeakageFlow(
  canvas,
  result,
  audit,
  {
    progress = 0,
    selectedTest = 0,
    hoveredTest = -1,
    emptyMessage = "Upload a photo above to render Leakage Flow.",
  } = {},
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width, height, compact } = fitChartCanvas(canvas, 960, 270, { minMobileH: 310 });
  if (!result || !audit) {
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = COLORS.muted;
    ctx.font = `500 12.5px ${FONT_SANS}`;
    drawWrappedCenteredText(ctx, emptyMessage, width / 2, height / 2, width - 32, 18);
    return;
  }

  const layout = flowNodeLayout(width, height);
  const t = Math.max(0, Math.min(1, progress));
  const focusTest =
    hoveredTest >= 0 && hoveredTest < audit.rows.length ? hoveredTest : selectedTest;

  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, layout.width, layout.height);

  // Clean hairline brackets separating fixed vs paired training groups
  const bracketX = layout.trainX - 10;
  ctx.strokeStyle = COLORS.axis;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(bracketX - 4, layout.topY);
  ctx.lineTo(bracketX, layout.topY);
  ctx.lineTo(bracketX, layout.splitY - 7);
  ctx.lineTo(bracketX - 4, layout.splitY - 7);
  ctx.stroke();

  ctx.strokeStyle = result.conditionId === "unseen" ? COLORS.axis : "#e5b8b0";
  ctx.beginPath();
  ctx.moveTo(bracketX - 4, layout.splitY + 7);
  ctx.lineTo(bracketX, layout.splitY + 7);
  ctx.lineTo(bracketX, layout.bottomY);
  ctx.lineTo(bracketX - 4, layout.bottomY);
  ctx.stroke();

  // Column labels
  ctx.font = `600 11px ${FONT_MONO}`;
  ctx.textBaseline = "middle";
  ctx.fillStyle = COLORS.muted;
  ctx.textAlign = "left";
  ctx.fillText(compact ? "TRAIN" : "TRAINING · 128", 10, 17);

  ctx.font = `500 ${compact ? 11 : 12}px ${FONT_SANS}`;
  ctx.fillStyle = COLORS.inkSoft;
  ctx.fillText(compact ? "#1–64" : "Fixed (#1–64)", 10, (layout.topY + layout.splitY - 7) / 2);
  ctx.fillStyle = result.conditionId === "unseen" ? COLORS.inkSoft : COLORS.leak;
  ctx.fillText(
    compact ? "#65–128" : result.conditionId === "unseen" ? "Unseen (#65–128)" : "Paired (#65–128)",
    10,
    (layout.splitY + 7 + layout.bottomY) / 2,
  );

  ctx.font = `600 11px ${FONT_MONO}`;
  ctx.textAlign = "right";
  ctx.fillStyle = COLORS.muted;
  ctx.fillText(compact ? "TEST" : "LOCKED TEST · 64", layout.width - 10, 17);

  const midX = (layout.trainX + layout.testX) / 2;

  const drawEdge = (i, emphasis) => {
    const row = audit.rows[i];
    const te = layout.testNodes[i];
    const tr0 = layout.trainNodes[row.originalNeighbour];
    const tr1 = layout.trainNodes[row.excludedNeighbour];
    const startY = tr0.y + (tr1.y - tr0.y) * t;
    const isSameOrig = result.train[row.originalNeighbour].sourceId === result.test[i].sourceId;

    let color;
    let alpha;
    let widthPx;
    let dash = [];
    if (isSameOrig && row.changed) {
      color = t > 0.5 ? COLORS.clean : COLORS.leak;
      alpha = emphasis === "focus" ? 1 : emphasis === "secondary" ? 0.5 : 0.19;
      widthPx = emphasis === "focus" ? 2.6 : emphasis === "secondary" ? 1.6 : 0.9;
    } else if (isSameOrig) {
      color = t > 0.5 ? COLORS.blue : COLORS.leak;
      alpha = emphasis === "focus" ? 1 : emphasis === "secondary" ? 0.45 : 0.15;
      widthPx = emphasis === "focus" ? 2.4 : emphasis === "secondary" ? 1.5 : 0.85;
    } else {
      color = COLORS.blue;
      alpha = emphasis === "focus" ? 0.95 : emphasis === "secondary" ? 0.4 : 0.13;
      widthPx = emphasis === "focus" ? 2.2 : emphasis === "secondary" ? 1.4 : 0.85;
      dash = [3, 3];
    }

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = widthPx;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(layout.trainX, startY);
    ctx.bezierCurveTo(midX - 36, startY, midX + 36, te.y, layout.testX, te.y);
    ctx.stroke();
    ctx.restore();

    if (emphasis === "focus") {
      ctx.save();
      ctx.fillStyle = COLORS.bg;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(layout.trainX, startY, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  };

  for (let i = 0; i < audit.rows.length; i++) {
    if (i !== focusTest && i !== selectedTest) drawEdge(i, "bg");
  }
  if (selectedTest >= 0 && selectedTest < audit.rows.length && selectedTest !== focusTest) {
    drawEdge(selectedTest, "secondary");
  }
  if (focusTest >= 0 && focusTest < audit.rows.length) {
    drawEdge(focusTest, "focus");
  }

  for (let k = 0; k < layout.trainNodes.length; k++) {
    const node = layout.trainNodes[k];
    ctx.fillStyle = node.group === "paired" && result.conditionId !== "unseen" ? COLORS.leak : COLORS.blue;
    ctx.globalAlpha = 0.72;
    ctx.fillRect(node.x - 4, node.y - 1, 4, 2);
  }
  ctx.globalAlpha = 1;

  for (let i = 0; i < layout.testNodes.length; i++) {
    const node = layout.testNodes[i];
    const row = audit.rows[i];
    const correctNow = t > 0.5 ? row.excludedCorrect : row.originalCorrect;
    const isFocus = i === focusTest;
    ctx.fillStyle = isFocus
      ? COLORS.ink
      : row.changed && t > 0.5
        ? COLORS.clean
        : correctNow
          ? COLORS.blue
          : COLORS.leak;
    if (row.changed && t > 0.5 && !isFocus) {
      ctx.beginPath();
      ctx.moveTo(node.x + 2, node.y - 3.2);
      ctx.lineTo(node.x + 5.2, node.y);
      ctx.lineTo(node.x + 2, node.y + 3.2);
      ctx.lineTo(node.x - 1.2, node.y);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(node.x + 2, node.y, isFocus ? 4.2 : 2.1, 0, Math.PI * 2);
      ctx.fill();
      if (isFocus) {
        ctx.strokeStyle = COLORS.bg;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  }

  // Focused tile callout in right margin
  if (focusTest >= 0 && focusTest < layout.testNodes.length) {
    const node = layout.testNodes[focusTest];
    const row = audit.rows[focusTest];
    const activeNbr = t > 0.5 ? row.excludedNeighbour : row.originalNeighbour;
    const label = compact ? `#${focusTest + 1}←#${activeNbr + 1}` : `Tile #${focusTest + 1} ← #${activeNbr + 1}`;
    ctx.fillStyle = COLORS.ink;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = `600 11px ${FONT_MONO}`;
    const maxRight = layout.width - 6;
    const textW = ctx.measureText(label).width;
    const tx = node.x + 10 + textW > maxRight ? maxRight - textW : node.x + 10;
    ctx.fillText(label, tx, node.y);
  }

  drawWrappedLegend(
    ctx,
    compact
      ? [
          { color: COLORS.leak, text: "Same-src", line: true },
          { color: COLORS.blue, text: "Other", dash: [3, 3] },
          { color: COLORS.clean, text: "Changed" },
        ]
      : [
          { color: COLORS.leak, text: "Same-source match", line: true },
          { color: COLORS.blue, text: "Different source", dash: [3, 3] },
          { color: COLORS.clean, text: "Changed after exclusion" },
        ],
    10,
    layout.width - 8,
    layout.height - 12,
    16,
  );

  // Subtle status badge at top center
  const activeCorrect = t > 0.5 ? audit.excludedCorrect : audit.baselineCorrect;
  const pct = Math.round((activeCorrect / audit.total) * 10000) / 100;
  const badgeText =
    t > 0.5
      ? compact
        ? `EXCL ${pct}%`
        : `EXCLUDED · ${pct}% (${activeCorrect}/${audit.total})`
      : compact
        ? `BASE ${pct}%`
        : `BASELINE · ${pct}% (${activeCorrect}/${audit.total})`;
  ctx.font = `600 11px ${FONT_MONO}`;
  const bw = ctx.measureText(badgeText).width + 20;
  const bx = (layout.width - bw) / 2;
  ctx.fillStyle = t > 0.5 ? COLORS.clean : COLORS.ink;
  drawRoundedRect(ctx, bx, 6, bw, 22, 4);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(badgeText, layout.width / 2, 17);
}

export function drawStressTestChart(canvas, sweep, { activeLeakPct = 100, activeOverlap = 80 } = {}) {
  const ctx = canvas.getContext("2d");
  if (!ctx || !sweep) return;
  const { width: w, height: h, compact } = fitChartCanvas(canvas, 920, 260, { minMobileH: 290 });
  const pad = {
    left: 48,
    right: compact ? 16 : 136,
    top: compact ? 54 : 24,
    bottom: 46,
  };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const plotB = h - pad.bottom;

  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, w, h);

  const minY = sweep.numClasses > 2 ? 0 : 25;
  const maxY = 102;
  const xForPct = (pct) => pad.left + (pct / 100) * plotW;
  const yForPct = (pct) => plotB - ((Math.max(minY, Math.min(maxY, pct)) - minY) / (maxY - minY)) * plotH;

  ctx.font = `500 12px ${FONT_MONO}`;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  const yTicks = sweep.numClasses > 2 ? [0, 20, 40, 60, 80, 100] : [30, 50, 70, 90, 100];
  for (const pct of yTicks) {
    const y = yForPct(pct);
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(`${pct}%`, pad.left - 8, y);
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillStyle = COLORS.muted;
  const xTicks = compact ? [0, 25, 50, 75, 100] : [0, 20, 40, 60, 80, 100];
  for (const pct of xTicks) {
    if (pct === 100 && compact) {
      ctx.textAlign = "right";
      ctx.fillText(`${pct}%`, w - 8, plotB + 8);
      ctx.textAlign = "center";
    } else if (pct === 0 && compact) {
      ctx.textAlign = "left";
      ctx.fillText(`${pct}%`, pad.left, plotB + 8);
      ctx.textAlign = "center";
    } else {
      ctx.fillText(`${pct}%`, xForPct(pct), plotB + 8);
    }
  }
  ctx.font = `500 11.5px ${FONT_SANS}`;
  ctx.fillText(
    compact ? "Leaked sources (%)" : "Test sources leaked into training (%)",
    pad.left + plotW / 2,
    plotB + 27,
  );

  ctx.save();
  ctx.strokeStyle = COLORS.passive;
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pad.left, yForPct(sweep.unseenAccuracyPct));
  ctx.lineTo(w - pad.right, yForPct(sweep.unseenAccuracyPct));
  ctx.stroke();
  ctx.restore();

  const vx = xForPct(activeLeakPct);
  ctx.save();
  ctx.strokeStyle = "rgba(25, 25, 25, 0.22)";
  ctx.setLineDash([3, 3]);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(vx, pad.top);
  ctx.lineTo(vx, plotB);
  ctx.stroke();
  ctx.restore();

  const colorMap = {
    80: COLORS.leak,
    60: COLORS.leak,
    40: COLORS.blue,
    20: COLORS.clean,
    0: COLORS.clean,
  };
  const dashMap = { 80: [], 60: [8, 3], 40: [6, 3], 20: [4, 2], 0: [2, 3] };
  const markerMap = { 80: "circle", 60: "square", 40: "square", 20: "diamond", 0: "diamond" };

  const directLabels = [];
  for (const s of sweep.series) {
    const color = colorMap[s.overlapPercent] || COLORS.blue;
    const dash = dashMap[s.overlapPercent] || [];
    const marker = markerMap[s.overlapPercent] || "circle";
    const isActive = s.overlapPercent === activeOverlap;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = isActive ? 2.4 : 1.7;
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
      ctx.strokeStyle = COLORS.bg;
      ctx.lineWidth = 1.4;
      if (marker === "square") {
        ctx.fillRect(px - 3, py - 3, 6, 6);
        ctx.strokeRect(px - 3, py - 3, 6, 6);
      } else if (marker === "diamond") {
        ctx.beginPath();
        ctx.moveTo(px, py - 4);
        ctx.lineTo(px + 4, py);
        ctx.lineTo(px, py + 4);
        ctx.lineTo(px - 4, py);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(px, py, isActive ? 3.8 : 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    const lastPt = s.points[s.points.length - 1];
    if (lastPt) {
      directLabels.push({
        y: yForPct(lastPt.accuracyPct),
        text: `${s.overlapPercent}% ovl · ${lastPt.accuracyPct}%`,
        color,
        bold: isActive,
      });
    }
  }

  if (compact) {
    const legendItems = sweep.series.map((s) => ({
      color: colorMap[s.overlapPercent] || COLORS.blue,
      dash: dashMap[s.overlapPercent] || [],
      line: (dashMap[s.overlapPercent] || []).length === 0,
      text: `${s.overlapPercent}%`,
    }));
    legendItems.push({ color: COLORS.passive, dash: [4, 4], text: `Unseen ${sweep.unseenAccuracyPct}%` });
    drawWrappedLegend(ctx, legendItems, pad.left, w - 8, 14, 17);
  } else {
    directLabels.push({
      y: yForPct(sweep.unseenAccuracyPct),
      text: `Unseen ${sweep.unseenAccuracyPct}%`,
      color: COLORS.muted,
      bold: false,
    });
    const placed = placeDirectLabels(directLabels, pad.top + 6, plotB - 4, 17);
    const labelX = w - pad.right + 10;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    for (const lbl of placed) {
      ctx.font = `${lbl.bold ? "600" : "500"} 12px ${FONT_MONO}`;
      ctx.fillStyle = lbl.color;
      ctx.fillText(lbl.text, labelX, lbl.y);
    }
  }
}

export function drawBootstrapChart(
  canvas,
  boot,
  emptyMessage = "Click 'Run 1,000 bootstraps' to plot 95% CI",
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width: w, height: h, compact } = fitChartCanvas(canvas, 920, 230, { minMobileH: 255 });
  const pad = { left: 46, right: 20, top: compact ? 44 : 30, bottom: 48 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const plotB = h - pad.bottom;

  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, w, h);

  if (!boot || !boot.dropHistogram) {
    ctx.fillStyle = COLORS.muted;
    ctx.font = `500 12.5px ${FONT_SANS}`;
    drawWrappedCenteredText(ctx, emptyMessage, w / 2, h / 2, w - 32, 18);
    return;
  }

  const hist = boot.dropHistogram;
  const lo = Math.min(0, hist.min, boot.dropPP.ciLow);
  const hi = Math.max(5, hist.max, boot.dropPP.ciHigh);
  const span = Math.max(1, hi - lo);
  const xFor = (v) => pad.left + ((v - lo) / span) * plotW;

  const ciX1 = xFor(boot.dropPP.ciLow);
  const ciX2 = xFor(boot.dropPP.ciHigh);
  ctx.fillStyle = "rgba(24, 114, 79, 0.11)";
  ctx.fillRect(ciX1, pad.top, Math.max(2, ciX2 - ciX1), plotH);

  for (const bin of hist.bins) {
    const x1 = xFor(bin.low);
    const x2 = xFor(bin.high);
    const barH = (bin.count / Math.max(1, hist.maxCount)) * plotH;
    const inCi = bin.high >= boot.dropPP.ciLow && bin.low <= boot.dropPP.ciHigh;
    ctx.fillStyle = inCi ? COLORS.clean : "#d6d8de";
    ctx.fillRect(x1 + 1, plotB - barH, Math.max(2, x2 - x1 - 2), barH);
  }

  ctx.save();
  ctx.strokeStyle = COLORS.leak;
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(xFor(0), pad.top);
  ctx.lineTo(xFor(0), plotB);
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(xFor(boot.dropPP.mean), pad.top);
  ctx.lineTo(xFor(boot.dropPP.mean), plotB);
  ctx.stroke();

  ctx.strokeStyle = COLORS.axis;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad.left, plotB);
  ctx.lineTo(w - pad.right, plotB);
  ctx.stroke();

  ctx.fillStyle = COLORS.inkSoft;
  ctx.font = `500 11.5px ${FONT_MONO}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const placedXs = [];
  const minGap = compact ? 60 : 58;
  for (const v of [0, boot.dropPP.mean, lo, hi]) {
    const x = xFor(v);
    if (placedXs.some((px) => Math.abs(px - x) < minGap)) continue;
    placedXs.push(x);
    ctx.fillText(`${v.toFixed(1)} pp`, Math.max(pad.left + 16, Math.min(w - pad.right - 22, x)), plotB + 8);
  }
  ctx.fillStyle = COLORS.muted;
  ctx.font = `500 11.5px ${FONT_SANS}`;
  ctx.fillText(
    compact ? "Accuracy drop (pp)" : "Bootstrap accuracy drop after same-source exclusion (pp)",
    pad.left + plotW / 2,
    plotB + 28,
  );

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = COLORS.ink;
  ctx.font = `600 12px ${FONT_MONO}`;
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

// ===== Pure-DOM Publication SVG Charts (zero innerHTML) =====
function svgEl(tag, attrs = {}, text = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  if (text !== null && text !== undefined) node.textContent = text;
  return node;
}

export function renderRandomLabelsSvg(container) {
  if (!container) return;
  const W = 680;
  const H = 178;
  const padL = 148;
  const padR = 82;
  const plotW = W - padL - padR;
  const xFor = (pct) => padL + (pct / 100) * plotW;

  const svg = svgEl("svg", {
    viewBox: `0 0 ${W} ${H}`,
    class: "editorial-svg",
    role: "img",
    "aria-label": "Horizontal bar chart comparing 100-seed synthetic accuracy: Original 100.00%, Placebo 100.00%, Source excluded 50.56%.",
  });

  // Grid lines & x-axis ticks
  for (const pct of [0, 50, 100]) {
    const x = xFor(pct);
    svg.append(
      svgEl("line", {
        x1: x,
        y1: 20,
        x2: x,
        y2: 142,
        stroke: pct === 50 ? COLORS.passive : COLORS.grid,
        "stroke-width": pct === 50 ? 1.2 : 1,
        "stroke-dasharray": pct === 50 ? "4 4" : "none",
      }),
      svgEl(
        "text",
        {
          x,
          y: 162,
          "text-anchor": "middle",
          fill: COLORS.muted,
          "font-family": FONT_MONO,
          "font-size": 12,
        },
        `${pct}%`,
      ),
    );
  }
  svg.append(
    svgEl(
      "text",
      {
        x: xFor(50),
        y: 14,
        "text-anchor": "middle",
        fill: COLORS.muted,
        "font-family": FONT_SANS,
        "font-size": 11,
      },
      "Random chance (50%)",
    ),
  );

  const rows = [
    { label: "Original", pct: 100, color: COLORS.blue, value: "100.00%" },
    { label: "Placebo", pct: 100, color: COLORS.passive, value: "100.00%" },
    { label: "Source excluded", pct: 50.56, color: COLORS.clean, value: "50.56%" },
  ];
  rows.forEach((row, i) => {
    const y = 34 + i * 38;
    svg.append(
      svgEl(
        "text",
        {
          x: padL - 12,
          y: y + 14,
          "text-anchor": "end",
          fill: i === 2 ? COLORS.ink : COLORS.inkSoft,
          "font-family": FONT_SANS,
          "font-size": 13,
          "font-weight": i === 2 ? 600 : 500,
        },
        row.label,
      ),
      svgEl("rect", {
        x: padL,
        y,
        width: plotW,
        height: 22,
        rx: 3,
        fill: "#f4f5f7",
      }),
      svgEl("rect", {
        x: padL,
        y,
        width: (row.pct / 100) * plotW,
        height: 22,
        rx: 3,
        fill: row.color,
      }),
      svgEl(
        "text",
        {
          x: padL + (row.pct / 100) * plotW + 10,
          y: y + 15,
          "text-anchor": "start",
          fill: row.color === COLORS.passive ? COLORS.muted : row.color,
          "font-family": FONT_MONO,
          "font-size": 12.5,
          "font-weight": 600,
        },
        row.value,
      ),
    );
  });

  container.replaceChildren(svg);
}

export function renderZeroOverlapSvg(
  container,
  { synthBase = 50.25, synthExcl = 49.8, satBase = 60.95, satExcl = 50.03 } = {},
) {
  if (!container) return;
  const W = 680;
  const H = 198;
  const padL = 132;
  const padR = 64;
  const plotW = W - padL - padR;
  const minP = 44;
  const maxP = 68;
  const xFor = (pct) => padL + ((pct - minP) / (maxP - minP)) * plotW;

  const svg = svgEl("svg", {
    viewBox: `0 0 ${W} ${H}`,
    class: "editorial-svg",
    role: "img",
    "aria-label": `Paired comparison at zero pixel overlap: Synthetic moves from ${synthBase}% to ${synthExcl}%, Sentinel-2 drops from ${satBase}% to ${satExcl}%.`,
  });

  for (const pct of [45, 50, 55, 60, 65]) {
    const x = xFor(pct);
    svg.append(
      svgEl("line", {
        x1: x,
        y1: 30,
        x2: x,
        y2: 146,
        stroke: pct === 50 ? COLORS.passive : COLORS.grid,
        "stroke-width": pct === 50 ? 1.3 : 1,
        "stroke-dasharray": pct === 50 ? "4 4" : "none",
      }),
      svgEl(
        "text",
        {
          x,
          y: 166,
          "text-anchor": "middle",
          fill: COLORS.muted,
          "font-family": FONT_MONO,
          "font-size": 12,
        },
        `${pct}%`,
      ),
    );
  }
  svg.append(
    svgEl(
      "text",
      {
        x: xFor(50),
        y: 185,
        "text-anchor": "middle",
        fill: COLORS.muted,
        "font-family": FONT_SANS,
        "font-size": 11.5,
      },
      "Chance (50%)",
    ),
  );

  // Legend
  svg.append(
    svgEl("circle", { cx: padL, cy: 14, r: 5, fill: COLORS.leak }),
    svgEl("text", { x: padL + 10, y: 18, fill: COLORS.inkSoft, "font-family": FONT_SANS, "font-size": 11.5 }, "Baseline"),
    svgEl("circle", { cx: padL + 78, cy: 14, r: 5, fill: COLORS.clean }),
    svgEl("text", { x: padL + 88, y: 18, fill: COLORS.inkSoft, "font-family": FONT_SANS, "font-size": 11.5 }, "Source excluded"),
  );

  const items = [
    { label: "Synthetic", sub: "0% pixel overlap", base: synthBase, excl: synthExcl, y: 66 },
    { label: "Sentinel-2", sub: "0% pixel overlap", base: satBase, excl: satExcl, y: 118 },
  ];
  for (const item of items) {
    const xb = xFor(item.base);
    const xe = xFor(item.excl);
    const isReal = item.label === "Sentinel-2";
    svg.append(
      svgEl(
        "text",
        { x: padL - 14, y: item.y - 2, "text-anchor": "end", fill: COLORS.ink, "font-family": FONT_SANS, "font-size": 13.5, "font-weight": 600 },
        item.label,
      ),
      svgEl(
        "text",
        { x: padL - 14, y: item.y + 14, "text-anchor": "end", fill: COLORS.muted, "font-family": FONT_SANS, "font-size": 11 },
        item.sub,
      ),
      svgEl("line", {
        x1: xb,
        y1: item.y,
        x2: xe,
        y2: item.y,
        stroke: isReal ? COLORS.leak : COLORS.passive,
        "stroke-width": isReal ? 3 : 2,
      }),
      svgEl("circle", { cx: xe, cy: item.y, r: 6.5, fill: COLORS.clean, stroke: "#fff", "stroke-width": 1.8 }),
      svgEl("circle", { cx: xb, cy: item.y, r: 6.5, fill: isReal ? COLORS.leak : COLORS.passive, stroke: "#fff", "stroke-width": 1.8 }),
      svgEl(
        "text",
        { x: xb + (xb >= xe ? 11 : -11), y: item.y + 4, "text-anchor": xb >= xe ? "start" : "end", fill: isReal ? COLORS.leak : COLORS.inkSoft, "font-family": FONT_MONO, "font-size": 12, "font-weight": 600 },
        `${item.base.toFixed(2)}%`,
      ),
      svgEl(
        "text",
        { x: xe + (xe <= xb ? -11 : 11), y: item.y + (isReal ? -12 : 4), "text-anchor": isReal ? "middle" : xe <= xb ? "end" : "start", fill: COLORS.clean, "font-family": FONT_MONO, "font-size": 12, "font-weight": 600 },
        `${item.excl.toFixed(2)}%`,
      ),
    );
  }

  container.replaceChildren(svg);
}

export function renderLeaderboardSlopeSvg(container, realClassResult) {
  if (!container || !realClassResult) return;
  const o80 = realClassResult.rows.find((r) => r.conditionId === "overlap80");
  const unseen = realClassResult.rows.find((r) => r.conditionId === "unseen");
  if (!o80 || !unseen) return;

  const getPct = (row, id) => row.models.find((m) => m.modelId === id)?.accuracyPct ?? 0;
  const models = [
    { id: "knn1", name: "1-NN", color: COLORS.leak, width: 2.8, bold: true },
    { id: "knn5", name: "5-NN", color: COLORS.blue, width: 2.5, bold: true },
    { id: "tree", name: "Decision Tree", color: COLORS.passive, width: 1.6, bold: false },
    { id: "logreg", name: "Logistic Reg.", color: COLORS.passive, width: 1.6, bold: false },
  ].map((m) => ({ ...m, left: getPct(o80, m.id), right: getPct(unseen, m.id) }));
  const randomPct = getPct(unseen, "random");

  const W = 720;
  const H = 310;
  const xL = 200;
  const xR = 520;
  const padT = 46;
  const padB = 34;
  const yFor = (pct) => padT + ((96 - pct) / 96) * (H - padT - padB);

  const svg = svgEl("svg", {
    viewBox: `0 0 ${W} ${H}`,
    class: "editorial-svg",
    role: "img",
    "aria-label": "Slope chart comparing EuroSAT 10-class accuracy from 80% overlap to unseen sources: 1-NN falls from 86.46% to 32.81%, while 5-NN rises to first place at 38.54%.",
  });

  // Column axes & headers
  for (const [x, title] of [
    [xL, "80% overlap"],
    [xR, "Unseen source images"],
  ]) {
    svg.append(
      svgEl("line", { x1: x, y1: padT - 4, x2: x, y2: H - padB, stroke: COLORS.axis, "stroke-width": 1.2 }),
      svgEl(
        "text",
        { x, y: 24, "text-anchor": "middle", fill: COLORS.ink, "font-family": FONT_SANS, "font-size": 13, "font-weight": 650 },
        title,
      ),
    );
  }

  // Random-guess floor reference
  const ry = yFor(randomPct);
  svg.append(
    svgEl("line", { x1: xL, y1: ry, x2: xR, y2: ry, stroke: COLORS.passive, "stroke-width": 1.2, "stroke-dasharray": "4 4" }),
    svgEl(
      "text",
      { x: (xL + xR) / 2, y: ry + 16, "text-anchor": "middle", fill: COLORS.muted, "font-family": FONT_MONO, "font-size": 11.5 },
      `Random guess floor · ${randomPct.toFixed(2)}%`,
    ),
  );

  // Draw passive lines first, highlighted lines on top
  const drawOrder = [...models].sort((a, b) => Number(a.bold) - Number(b.bold));
  for (const m of drawOrder) {
    const y1 = yFor(m.left);
    const y2 = yFor(m.right);
    svg.append(
      svgEl("line", {
        x1: xL,
        y1,
        x2: xR,
        y2,
        stroke: m.color,
        "stroke-width": m.width,
        "stroke-linecap": "round",
      }),
      svgEl("circle", { cx: xL, cy: y1, r: m.bold ? 5 : 3.5, fill: m.color, stroke: "#fff", "stroke-width": 1.5 }),
      svgEl("circle", { cx: xR, cy: y2, r: m.bold ? 5 : 3.5, fill: m.color, stroke: "#fff", "stroke-width": 1.5 }),
    );
  }

  const leftLabels = placeDirectLabels(
    models.map((m) => ({ y: yFor(m.left), text: `${m.name}  ${m.left.toFixed(2)}%`, color: m.bold ? m.color : COLORS.inkSoft, bold: m.bold })),
    padT + 8,
    H - padB - 18,
    20,
  );
  const rightLabels = placeDirectLabels(
    models.map((m) => ({ y: yFor(m.right), text: `${m.right.toFixed(2)}%  ${m.name}`, color: m.bold ? m.color : COLORS.inkSoft, bold: m.bold })),
    padT + 20,
    ry - 14,
    20,
  );

  for (const lbl of leftLabels) {
    svg.append(
      svgEl(
        "text",
        { x: xL - 14, y: lbl.y + 4, "text-anchor": "end", fill: lbl.color, "font-family": FONT_SANS, "font-size": 12.5, "font-weight": lbl.bold ? 650 : 500 },
        lbl.text,
      ),
    );
  }
  for (const lbl of rightLabels) {
    svg.append(
      svgEl(
        "text",
        { x: xR + 14, y: lbl.y + 4, "text-anchor": "start", fill: lbl.color, "font-family": FONT_SANS, "font-size": 12.5, "font-weight": lbl.bold ? 650 : 500 },
        lbl.text,
      ),
    );
  }

  container.replaceChildren(svg);
}
