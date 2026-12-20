// Generate docs/counterfactual-results.svg from the real 100-seed audit
// (seeds 1..100, label round 0). Zero dependencies, zero hardcoded numbers.
// Usage: node scripts/generate-chart-svg.mjs
import { writeFileSync } from "node:fs";
import { createExperiment } from "../src/experiment.mjs";
import { CONDITIONS } from "../src/split.mjs";
import { runLeakageAudit, summarizeAuditBatch } from "../src/audit.mjs";
import { runRealSatelliteBenchmark } from "../src/real-satellite.mjs";
import { runRealLandCoverExperiment } from "../src/models.mjs";
import { auditChartLayout } from "../src/ui.mjs";

const rows = [];
for (let seed = 1; seed <= 100; seed++) {
  const exp = createExperiment({ pixelSeed: seed, labelRound: 0 });
  for (const condition of CONDITIONS) {
    const audit = runLeakageAudit(exp.run(condition.id));
    rows.push({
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

const summary = summarizeAuditBatch(rows);
const byId = new Map(summary.map((s) => [s.conditionId, s]));
const W = 760;
const H = 370;
const layout = auditChartLayout(W, 340);

const r2 = (n) => Math.round(n * 100) / 100;
const polyline = (key) =>
  layout.overlapConditionIds
    .map((cid) => `${r2(layout.xForCondition(cid))},${r2(layout.yForPct(byId.get(cid)[key]))}`)
    .join(" ");

const gridLines = [30, 40, 50, 60, 80, 100]
  .map((pct) => {
    const y = r2(layout.yForPct(pct));
    const dash = pct === 50 ? ' stroke-dasharray="5 5" stroke="#64748b" stroke-width="1.5"' : ' stroke="#e5decb" stroke-width="1"';
    const label = `${pct}%`;
    return [
      `<line x1="${layout.plotLeft}" y1="${y}" x2="${layout.plotRight}" y2="${y}"${dash}/>`,
      `<text x="${layout.plotLeft - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="${pct === 50 ? "#334155" : "#5d6b78"}">${label}</text>`,
    ].join("");
  })
  .join("\n  ");

const xLabels = [...layout.overlapConditionIds, layout.unseenConditionId]
  .map((cid) => {
    const cond = CONDITIONS.find((c) => c.id === cid);
    return `<text x="${r2(layout.xForCondition(cid))}" y="${layout.plotBottom + 19}" text-anchor="middle" font-size="11.5" fill="#334155">${cond.shortLabel}</text>`;
  })
  .join("\n  ");

const markers = (key, color, shape) =>
  [...layout.overlapConditionIds, layout.unseenConditionId]
    .map((cid) => {
      const x = r2(layout.xForCondition(cid));
      const y = r2(layout.yForPct(byId.get(cid)[key]));
      if (shape === "square") {
        return `<rect x="${r2(x - 4)}" y="${r2(y - 4)}" width="8" height="8" fill="${color}"/>`;
      }
      if (shape === "diamond") {
        return `<polygon points="${x},${r2(y - 5.5)} ${r2(x + 5.5)},${y} ${x},${r2(y + 5.5)} ${r2(x - 5.5)},${y}" fill="${color}"/>`;
      }
      return `<circle cx="${x}" cy="${y}" r="4.5" fill="${color}"/>`;
    })
    .join("\n  ");

const s80 = byId.get("overlap80");
const sUnseen = byId.get("unseen");
const x80 = r2(layout.xForCondition("overlap80"));
const y80Base = r2(layout.yForPct(s80.baselinePct));
const y80Excl = r2(layout.yForPct(s80.excludedPct));
const fmtPct = (v) => `${v.toFixed(2).replace(/\.?0+$/, "")}%`;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Counterfactual leakage audit across 100 seeds (6,400 predictions per condition)">
  <rect width="${W}" height="${H}" rx="12" fill="#fffdf7" stroke="#ddd2bd"/>
  <g font-family="system-ui, -apple-system, Segoe UI, Roboto, sans-serif">
  <text x="${layout.plotLeft}" y="18" font-size="13" font-weight="700" fill="#18222e">Pixel Alibi — Counterfactual Leakage Audit (100 seeds, 6,400 predictions per condition)</text>

  ${gridLines}

  <line x1="${r2(layout.dividerX)}" y1="${layout.plotTop}" x2="${r2(layout.dividerX)}" y2="${layout.plotBottom}" stroke="#cbd5e1" stroke-width="1.5" stroke-dasharray="4 4"/>
  ${xLabels}
  <text x="${r2((layout.plotLeft + layout.dividerX) / 2)}" y="${layout.plotBottom + 38}" text-anchor="middle" font-size="11" fill="#5d6b78">Same-source crop overlap</text>
  <text x="${r2(layout.unseenX)}" y="${layout.plotBottom + 38}" text-anchor="middle" font-size="11" fill="#5d6b78">Disjoint</text>

  <polyline fill="none" stroke="#1757a8" stroke-width="3.5" points="${polyline("baselinePct")}"/>
  <polyline fill="none" stroke="#64748b" stroke-width="2" stroke-dasharray="6 4" points="${polyline("placeboPct")}"/>
  <polyline fill="none" stroke="#7c3aed" stroke-width="2.5" points="${polyline("excludedPct")}"/>

  ${markers("baselinePct", "#1757a8", "circle")}
  ${markers("placeboPct", "#64748b", "square")}
  ${markers("excludedPct", "#7c3aed", "diamond")}

  <text x="${r2(x80 + 10)}" y="${r2(y80Base + 16)}" font-size="11" font-weight="700" fill="#1757a8">Baseline &amp; placebo: ${fmtPct(s80.baselinePct)}</text>
  <text x="${r2(x80 + 10)}" y="${r2(y80Excl - 12)}" font-size="11" font-weight="700" fill="#7c3aed">Same-source excluded: ${fmtPct(s80.excludedPct)}</text>
  <text x="${r2(layout.unseenX)}" y="${r2(layout.yForPct(sUnseen.baselinePct) - 14)}" text-anchor="middle" font-size="10.5" fill="#334155">${fmtPct(sUnseen.baselinePct)}</text>
  <text x="${r2(layout.plotRight - 4)}" y="${r2(layout.yForPct(50) + 14)}" text-anchor="end" font-size="10" fill="#64748b">50% chance</text>

  <g transform="translate(${r2(W / 2 - 175)}, ${H - 16})">
    <rect x="0" y="-9" width="10" height="10" fill="#1757a8"/>
    <text x="15" y="0" font-size="11" fill="#18222e">Baseline</text>
    <rect x="82" y="-9" width="10" height="10" fill="#64748b"/>
    <text x="97" y="0" font-size="11" fill="#18222e">Placebo excluded</text>
    <rect x="208" y="-9" width="10" height="10" fill="#7c3aed"/>
    <text x="223" y="0" font-size="11" fill="#18222e">Same-source excluded</text>
  </g>
  </g>
</svg>
`;

writeFileSync("docs/counterfactual-results.svg", svg, "utf8");
console.log("Wrote docs/counterfactual-results.svg", svg.length, "bytes");

// Second SVG: Synthetic (100 seeds) vs Real Sentinel-2 (1,000 label rounds)
const realBench = runRealSatelliteBenchmark({ labelSeed: 1, rounds: 1000 });
const realById = new Map(realBench.rows.map((r) => [r.conditionId, r]));

const realPoly = (key) =>
  layout.overlapConditionIds
    .map((cid) => `${r2(layout.xForCondition(cid))},${r2(layout.yForPct(realById.get(cid)[key]))}`)
    .join(" ");

const realMarkers = (key, color, shape) =>
  [...layout.overlapConditionIds, layout.unseenConditionId]
    .map((cid) => {
      const x = r2(layout.xForCondition(cid));
      const y = r2(layout.yForPct(realById.get(cid)[key]));
      if (shape === "square") return `<rect x="${r2(x - 4)}" y="${r2(y - 4)}" width="8" height="8" fill="${color}"/>`;
      if (shape === "diamond") return `<polygon points="${x},${r2(y - 5.5)} ${r2(x + 5.5)},${y} ${x},${r2(y + 5.5)} ${r2(x - 5.5)},${y}" fill="${color}"/>`;
      return `<circle cx="${x}" cy="${y}" r="4.5" fill="${color}"/>`;
    })
    .join("\n  ");

const x0 = r2(layout.xForCondition("overlap0"));
const r0Real = realById.get("overlap0");
const r0Synth = byId.get("overlap0");
const y0Real = r2(layout.yForPct(r0Real.baselinePct));

const svgReal = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Synthetic versus real Sentinel-2 EuroSAT leakage comparison across six conditions">
  <rect width="${W}" height="${H}" rx="12" fill="#fffdf7" stroke="#ddd2bd"/>
  <g font-family="system-ui, -apple-system, Segoe UI, Roboto, sans-serif">
  <text x="${layout.plotLeft}" y="18" font-size="13" font-weight="700" fill="#18222e">Synthetic (100 seeds) vs Real Sentinel-2 EuroSAT (192 patches, 1,000 label rounds)</text>

  ${gridLines}

  <line x1="${r2(layout.dividerX)}" y1="${layout.plotTop}" x2="${r2(layout.dividerX)}" y2="${layout.plotBottom}" stroke="#cbd5e1" stroke-width="1.5" stroke-dasharray="4 4"/>
  ${xLabels}
  <text x="${r2((layout.plotLeft + layout.dividerX) / 2)}" y="${layout.plotBottom + 38}" text-anchor="middle" font-size="11" fill="#5d6b78">Same-source crop overlap</text>
  <text x="${r2(layout.unseenX)}" y="${layout.plotBottom + 38}" text-anchor="middle" font-size="11" fill="#5d6b78">Disjoint</text>

  <polyline fill="none" stroke="#1757a8" stroke-width="2.5" stroke-dasharray="6 4" points="${polyline("baselinePct")}"/>
  <polyline fill="none" stroke="#d95f06" stroke-width="3.2" points="${realPoly("baselinePct")}"/>
  <polyline fill="none" stroke="#7c3aed" stroke-width="2.4" points="${realPoly("excludedPct")}"/>

  ${markers("baselinePct", "#1757a8", "circle")}
  ${realMarkers("baselinePct", "#d95f06", "square")}
  ${realMarkers("excludedPct", "#7c3aed", "diamond")}

  <text x="${r2(x0 + 28)}" y="${r2(y0Real - 36)}" text-anchor="end" font-size="11" font-weight="700" fill="#b44d04">0% overlap: real ${fmtPct(r0Real.baselinePct)} vs synth ${fmtPct(r0Synth.baselinePct)}</text>
  <line x1="${r2(x0)}" y1="${r2(y0Real - 31)}" x2="${r2(x0)}" y2="${r2(y0Real - 5)}" stroke="#b44d04" stroke-width="1" stroke-dasharray="2 2"/>
  <text x="${r2(x80 + 10)}" y="${r2(layout.yForPct(realById.get("overlap80").excludedPct) + 18)}" font-size="11" font-weight="700" fill="#7c3aed">Real after exclusion: ~50% across all overlaps</text>
  <text x="${r2(layout.plotRight - 4)}" y="${r2(layout.yForPct(50) + 14)}" text-anchor="end" font-size="10" fill="#64748b">50% chance</text>

  <g transform="translate(${r2(W / 2 - 220)}, ${H - 16})">
    <rect x="0" y="-9" width="10" height="10" fill="#1757a8"/>
    <text x="15" y="0" font-size="11" fill="#18222e">Synthetic baseline</text>
    <rect x="130" y="-9" width="10" height="10" fill="#d95f06"/>
    <text x="145" y="0" font-size="11" fill="#18222e">Real Sentinel-2 baseline</text>
    <rect x="296" y="-9" width="10" height="10" fill="#7c3aed"/>
    <text x="311" y="0" font-size="11" fill="#18222e">Real same-source excluded</text>
  </g>
  </g>
</svg>
`;

writeFileSync("docs/synthetic-vs-real.svg", svgReal, "utf8");
console.log("Wrote docs/synthetic-vs-real.svg", svgReal.length, "bytes");

// --- Third chart: Real EuroSAT 10-class multi-model leaderboard reversal ---
const lc = runRealLandCoverExperiment();
const lc80 = Object.fromEntries(lc.rows.find((r) => r.conditionId === "overlap80").models.map((m) => [m.modelId, m]));
const lc0 = Object.fromEntries(lc.rows.find((r) => r.conditionId === "overlap0").models.map((m) => [m.modelId, m]));
const lcU = Object.fromEntries(lc.rows.find((r) => r.conditionId === "unseen").models.map((m) => [m.modelId, m]));
const modelOrder = [
  ["knn1", "1-NN"],
  ["knn5", "5-NN"],
  ["logreg", "LogReg"],
  ["tree", "Tree (CART)"],
  ["random", "Random"],
];
const cw = 760;
const ch = 365;
const padL = 56;
const padR = 26;
const padT = 56;
const padB = 72;
const plotW = cw - padL - padR;
const plotH = ch - padT - padB;
const plotB = ch - padB;
const yPct = (p) => r2(plotB - (p / 100) * plotH);
const groupW = plotW / modelOrder.length;
const barW = 26;
const barGap = 6;

const lcBars = modelOrder.map(([id, label], gi) => {
  const gx = padL + gi * groupW + groupW / 2;
  const x1 = gx - (barW * 3 + barGap * 2) / 2;
  const items = [
    [lc80[id].accuracyPct, "#d95f06", x1],
    [lc0[id].accuracyPct, "#1757a8", x1 + barW + barGap],
    [lcU[id].accuracyPct, "#0f7a6d", x1 + (barW + barGap) * 2],
  ];
  const rects = items
    .map(([val, col, x]) => {
      const y = yPct(val);
      const bh = r2(plotB - y);
      return `<rect x="${r2(x)}" y="${y}" width="${barW}" height="${bh}" rx="3" fill="${col}"/>` +
        `<text x="${r2(x + barW / 2)}" y="${r2(y - 5)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#18222e">${val.toFixed(1)}%</text>`;
    })
    .join("\n  ");
  return `${rects}\n  <text x="${r2(gx)}" y="${plotB + 18}" text-anchor="middle" font-size="12" font-weight="700" fill="#18222e">${label}</text>`;
}).join("\n  ");

const rev = lc.leaderboardReversal;
const svgModels = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${cw} ${ch}" width="${cw}" height="${ch}" role="img" aria-label="Real EuroSAT 10-class land-cover accuracy across five models showing leaderboard reversal">
  <title>Real EuroSAT 10-Class Land-Cover Classification: Multi-Model Leakage &amp; Leaderboard Reversal</title>
  <rect width="${cw}" height="${ch}" rx="12" fill="#fffdf7" stroke="#ddd2bd"/>
  <g font-family="system-ui, -apple-system, Segoe UI, Roboto, sans-serif">
  <text x="${padL}" y="26" font-size="15" font-weight="700" fill="#18222e">Real EuroSAT 10-Class Land Cover: Multi-Model Leakage &amp; Leaderboard Reversal</text>
  <text x="${padL}" y="44" font-size="11.5" fill="#5d6b78">3-fold source-rotated across all 192 Sentinel-2 patches (192 locked test predictions per condition, random baseline = 10%)</text>

  ${[0, 20, 40, 60, 80, 100].map((p) => {
    const y = yPct(p);
    return `<line x1="${padL}" y1="${y}" x2="${cw - padR}" y2="${y}" stroke="#ece5d6"/>` +
      `<text x="${padL - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="#5d6b78">${p}%</text>`;
  }).join("\n  ")}
  <line x1="${padL}" y1="${yPct(10)}" x2="${cw - padR}" y2="${yPct(10)}" stroke="#64748b" stroke-width="1.4" stroke-dasharray="5 4"/>
  <text x="${cw - padR}" y="${yPct(10) - 20}" text-anchor="end" font-size="10" fill="#475569">dashed line: 10% chance</text>

  ${lcBars}

  <text x="${cw / 2}" y="${plotB + 39}" text-anchor="middle" font-size="11.5" font-weight="600" fill="#7a3b00">Leaderboard reversal: ${rev.leakyWinner.shortLabel} wins at 80% overlap (${rev.leakyWinner.accuracyPct}%) yet drops to ${rev.leakyWinnerOnUnseen.accuracyPct}% on Unseen — ${rev.unseenWinner.shortLabel} wins honestly (${rev.unseenWinner.accuracyPct}%)</text>

  <g transform="translate(${r2(cw / 2 - 190)}, ${ch - 14})">
    <rect x="0" y="-9" width="10" height="10" fill="#d95f06"/>
    <text x="15" y="0" font-size="11" fill="#18222e">80% overlap</text>
    <rect x="108" y="-9" width="10" height="10" fill="#1757a8"/>
    <text x="123" y="0" font-size="11" fill="#18222e">0% overlap (same source)</text>
    <rect x="280" y="-9" width="10" height="10" fill="#0f7a6d"/>
    <text x="295" y="0" font-size="11" fill="#18222e">Unseen sources</text>
  </g>
  </g>
</svg>
`;

writeFileSync("docs/real-landcover-models.svg", svgModels, "utf8");
console.log("Wrote docs/real-landcover-models.svg", svgModels.length, "bytes");
