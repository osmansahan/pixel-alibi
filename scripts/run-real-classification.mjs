// Reproduce the 3-fold 192-patch EuroSAT 10-class real land-cover experiment
// across all five deterministic classifiers.
// Usage: node scripts/run-real-classification.mjs
import { runRealLandCoverExperiment } from "../src/models.mjs";

const res = runRealLandCoverExperiment();
console.log(`=== ${res.dataset} ===`);
console.log(`3-fold source-rotated evaluation (${res.totalPerCondition} locked test predictions per condition, random chance = ${res.chancePct}%)\n`);
console.log("| Condition | Same-src (1-NN) | 1-NN | 5-NN | LogReg | Tree | Random |");
console.log("|---|---:|---:|---:|---:|---:|---:|");
for (const row of res.rows) {
  const byId = Object.fromEntries(row.models.map((m) => [m.modelId, m]));
  console.log(
    `| ${row.label} | ${row.sameSourceKnn1}/${row.total} | ${byId.knn1.accuracyPct}% | ${byId.knn5.accuracyPct}% | ${byId.logreg.accuracyPct}% | ${byId.tree.accuracyPct}% | ${byId.random.accuracyPct}% |`,
  );
}
if (res.leaderboardReversal) {
  const r = res.leaderboardReversal;
  console.log(
    `\nLeaderboard reversal detected: ${r.detected}. ` +
      `At 80% overlap, ${r.leakyWinner.shortLabel} wins (${r.leakyWinner.accuracyPct}%). ` +
      `On unseen patches, ${r.unseenWinner.shortLabel} wins (${r.unseenWinner.accuracyPct}%) while ` +
      `${r.leakyWinner.shortLabel} drops to ${r.leakyWinnerOnUnseen.accuracyPct}%.`,
  );
}
