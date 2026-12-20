// Reproduce the 100-seed counterfactual leakage audit (seeds 1..100, label round 0).
// Usage: node scripts/run-audit100.mjs
import { createExperiment } from "../src/experiment.mjs";
import { CONDITIONS } from "../src/split.mjs";
import { runLeakageAudit, summarizeAuditBatch } from "../src/audit.mjs";

const rows = [];
for (let seed = 1; seed <= 100; seed++) {
  const exp = createExperiment({ pixelSeed: seed, labelRound: 0 });
  for (const condition of CONDITIONS) {
    const result = exp.run(condition.id);
    const audit = runLeakageAudit(result);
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
const fmtPct = (pct) => pct.toFixed(2).replace(/\.?0+$/, "") + "%";

console.log(
  "| Condition | Baseline / 6,400 | Same-source excluded / 6,400 | Placebo / 6,400 | Changed | Drop (pp) |",
);
console.log("|---|---:|---:|---:|---:|---:|");
for (const s of summary) {
  console.log(
    `| ${s.label} | ${s.baselineCorrect.toLocaleString("en-US")} (${fmtPct(s.baselinePct)}) | ` +
      `${s.excludedCorrect.toLocaleString("en-US")} (${fmtPct(s.excludedPct)}) | ` +
      `${s.placeboCorrect.toLocaleString("en-US")} (${fmtPct(s.placeboPct)}) | ` +
      `${s.changedCount.toLocaleString("en-US")} | ${s.dropPP.toFixed(2)} |`,
  );
}
