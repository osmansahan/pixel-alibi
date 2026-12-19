// Reproduce the 100-seed reference summary (seeds 1..100, label round 0).
// Usage: node scripts/run100.mjs
import { createExperiment } from "../src/experiment.mjs";
import { CONDITIONS } from "../src/split.mjs";

const totals = CONDITIONS.map((c) => ({
  id: c.id,
  label: c.label,
  correct: 0,
  sameSource: 0,
  perSeedCorrect: [],
  perSeedSameSource: [],
}));

for (let seed = 1; seed <= 100; seed++) {
  const exp = createExperiment({ pixelSeed: seed, labelRound: 0 });
  for (const condition of CONDITIONS) {
    const result = exp.run(condition.id);
    const row = totals.find((t) => t.id === condition.id);
    row.correct += result.correctCount;
    row.sameSource += result.sameSourceCount;
    row.perSeedCorrect.push(result.correctCount);
    row.perSeedSameSource.push(result.sameSourceCount);
  }
}

const range = (values) => `${Math.min(...values)}–${Math.max(...values)}`;

console.log("| Condition | Correct / 6,400 | Accuracy | Same-source neighbours / 6,400 | Per-seed correct range (/64) |");
console.log("|---|---:|---:|---:|---:|");
for (const row of totals) {
  const pct = ((row.correct / 6400) * 100).toFixed(2).replace(/\.?0+$/, "");
  console.log(
    `| ${row.label} | ${row.correct.toLocaleString("en-US")} | ${pct}% | ${row.sameSource.toLocaleString("en-US")} | ${range(row.perSeedCorrect)} |`,
  );
}
