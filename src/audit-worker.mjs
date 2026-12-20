// Module Web Worker: runs the multi-seed counterfactual leakage audit off the
// main thread so the interface stays responsive while recomputing all 38,400
// test evaluations (100 seeds x 6 conditions x 64 queries, 3 protocols each).

import { createExperiment } from "./experiment.mjs";
import { CONDITIONS } from "./split.mjs";
import { runLeakageAudit, summarizeAuditBatch } from "./audit.mjs";

self.onmessage = ({ data = {} } = {}) => {
  try {
    const seedCount =
      Number.isInteger(data.seedCount) && data.seedCount >= 1 && data.seedCount <= 100
        ? data.seedCount
        : 100;
    const labelRound =
      Number.isInteger(data.labelRound) && data.labelRound >= 0 && data.labelRound <= 100000
        ? data.labelRound
        : 0;

    const rows = [];
    for (let seed = 1; seed <= seedCount; seed++) {
      const exp = createExperiment({ pixelSeed: seed, labelRound });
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
      if (seed % 2 === 0 || seed === seedCount) {
        self.postMessage({
          type: "progress",
          completed: seed,
          total: seedCount,
          summary: summarizeAuditBatch(rows),
          rows,
        });
      }
    }

    self.postMessage({
      type: "complete",
      seedCount,
      summary: summarizeAuditBatch(rows),
      rows,
    });
  } catch (err) {
    self.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
