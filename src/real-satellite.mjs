// Real Satellite Lab helpers wrapping the 192 bundled Copernicus Sentinel-2
// EuroSAT RGB patches with the exact same experiment, audit and randomization
// contract used for Synthetic Lab.

import { createExperimentFromPixels } from "./experiment.mjs";
import { generateLabels } from "./generate.mjs";
import { CONDITIONS } from "./split.mjs";
import { runLabelRandomization, runLeakageAudit } from "./audit.mjs";
import { loadRealSatelliteSources, REAL_SATELLITE_META } from "./real-satellite-data.mjs";

export { REAL_SATELLITE_META };

export function createRealSatelliteExperiment({
  labelSeed = 1,
  labelRound = 0,
  labelsBySource = null,
} = {}) {
  const sourcesPixels = loadRealSatelliteSources();
  return createExperimentFromPixels({
    sourcesPixels,
    pixelSeed: labelSeed,
    labelRound,
    labelsBySource,
    datasetId: "satellite",
  });
}

/**
 * Evaluate all six conditions on the 192 real Sentinel-2 patches across
 * `rounds` independent coin-flip label draws, returning baseline, same-source
 * exclusion and placebo exclusion means alongside round-0 counts.
 */
export function runRealSatelliteBenchmark({ labelSeed = 1, rounds = 1000 } = {}) {
  const exp = createRealSatelliteExperiment({ labelSeed, labelRound: 0 });
  const rows = CONDITIONS.map((condition) => {
    const result = exp.run(condition.id);
    const audit = runLeakageAudit(result);
    const rand = runLabelRandomization(result, audit, { rounds, startRound: 0 });

    const testSrc = result.test.map((t) => t.sourceId);
    const placSrc = audit.rows.map((r) => result.train[r.placeboNeighbour].sourceId);
    let placSum = 0;
    for (let r = 0; r < rounds; r++) {
      const labels = generateLabels(labelSeed, r);
      for (let i = 0; i < result.test.length; i++) {
        if (labels[placSrc[i]] === labels[testSrc[i]]) placSum += 1;
      }
    }
    const placeboMeanPct = Math.round((placSum / (rounds * result.test.length)) * 10000) / 100;

    return Object.freeze({
      conditionId: condition.id,
      label: condition.label,
      shortLabel: condition.shortLabel,
      overlapPercent: condition.overlapPercent,
      sameSourceCount: result.sameSourceCount,
      total: result.test.length,
      round0Baseline: audit.baselineCorrect,
      round0Excluded: audit.excludedCorrect,
      round0Placebo: audit.placeboCorrect,
      baselinePct: rand.origMeanPct,
      excludedPct: rand.exclMeanPct,
      placeboPct: placeboMeanPct,
      dropPP: Math.round((rand.origMeanPct - rand.exclMeanPct) * 100) / 100,
    });
  });

  return Object.freeze({
    dataset: REAL_SATELLITE_META.dataset,
    license: REAL_SATELLITE_META.license,
    labelSeed,
    rounds,
    rows: Object.freeze(rows),
  });
}
