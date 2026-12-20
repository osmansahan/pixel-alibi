// Reproduce the 1,000-round real Copernicus Sentinel-2 (EuroSAT) leakage
// benchmark and compare it side-by-side with the 100-seed synthetic audit.
// Usage: node scripts/run-real-audit.mjs
import { createExperiment } from "../src/experiment.mjs";
import { CONDITIONS } from "../src/split.mjs";
import { runLeakageAudit, summarizeAuditBatch } from "../src/audit.mjs";
import { runRealSatelliteBenchmark } from "../src/real-satellite.mjs";

const real = runRealSatelliteBenchmark({ labelSeed: 1, rounds: 1000 });
const fmt = (v) => `${v.toFixed(2).replace(/\.?0+$/, "")}%`;

console.log(`=== Real Sentinel-2 (EuroSAT RGB, 192 patches, ${real.rounds} coin-flip label rounds) ===`);
console.log("| Condition | Same-source / 64 | Baseline mean | Same-source excluded | Placebo mean | Drop (pp) |");
console.log("|---|---:|---:|---:|---:|---:|");
for (const r of real.rows) {
  console.log(
    `| ${r.label} | ${r.sameSourceCount} | ${fmt(r.baselinePct)} | ${fmt(r.excludedPct)} | ${fmt(r.placeboPct)} | ${r.dropPP.toFixed(2)} |`,
  );
}

const synthRows = [];
for (let seed = 1; seed <= 100; seed++) {
  const exp = createExperiment({ pixelSeed: seed, labelRound: 0 });
  for (const c of CONDITIONS) {
    const a = runLeakageAudit(exp.run(c.id));
    synthRows.push({
      seed,
      conditionId: c.id,
      total: a.total,
      baselineCorrect: a.baselineCorrect,
      excludedCorrect: a.excludedCorrect,
      placeboCorrect: a.placeboCorrect,
      changedCount: a.changedCount,
    });
  }
}
const synth = summarizeAuditBatch(synthRows);

console.log("\n=== Synthetic (100 seeds) vs Real Sentinel-2 (1,000 label rounds) ===");
console.log("| Condition | Synthetic baseline | Synthetic excluded | Real baseline | Real excluded |");
console.log("|---|---:|---:|---:|---:|");
for (let i = 0; i < CONDITIONS.length; i++) {
  console.log(
    `| ${CONDITIONS[i].label} | ${fmt(synth[i].baselinePct)} | ${fmt(synth[i].excludedPct)} | ${fmt(real.rows[i].baselinePct)} | ${fmt(real.rows[i].excludedPct)} |`,
  );
}
