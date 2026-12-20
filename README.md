# Pixel Alibi — Code Olympics Winter 2026 · Freestyle

> **Pixel Alibi — An Interactive Laboratory for Detecting, Measuring, Explaining and Repairing Machine Learning Data Leakage.**
>
> Verified across **deterministic synthetic imagery**, **192 real Copernicus Sentinel-2 patches (EuroSAT — both coin-flip labels and authentic 10-class land cover)**, **5 classifiers**, **two-axis Leakage Stress Tests**, **source-level bootstrap 95% CIs**, **dual-strategy exact Leakage Repair**, and **Evidence Protocol V1/V2/V3**.
>
> - **Synthetic Lab (100 seeds × 64 = 6,400 predictions):** at 80% overlap, baseline scores **100%**, placebo leaves **100%**, and same-source exclusion drops it to **50.56%**.
> - **Real Sentinel-2 Coin-Flip Lab (192 patches, 1,000 rounds):** even at **0% pixel overlap**, real landscapes still leak (**60.95%** measured vs **60.94%** exact theory `0.5 + 0.5q`, gap **+0.01 pp**) and collapse to **50.03%** only once same-source images are excluded.
> - **Real EuroSAT 10-Class Classification (3-fold source-rotated, 192 locked test predictions):** at 80% overlap, **1-NN wins (86.46%)**; on **Unseen source images**, **5-NN wins (38.54%)** while **1-NN drops to last among the four learned classifiers (32.81%, above only the 9.38% random-guess floor)** — a textbook **leaderboard reversal** caused by data leakage.

![Counterfactual leakage audit across 100 seeds (6,400 predictions per condition)](docs/counterfactual-results.svg)

![Synthetic versus real Sentinel-2 EuroSAT leakage comparison](docs/synthetic-vs-real.svg)

![Real EuroSAT 10-class multi-model leakage and leaderboard reversal](docs/real-landcover-models.svg)

**Live demo:** *to be added after deployment — until then run it locally below.*

## Three Experiment Modes (100% Local, Zero Dependencies)

| Mode | Data | Purpose |
|---|---|---|
| **Synthetic Lab** | 192 deterministic 20×10 generated sources | Mathematical mechanism, 100-seed reproduction, V1/V2 seed-replay evidence files |
| **Real Satellite Lab** | **192 distinct Copernicus Sentinel-2 patches** ([EuroSAT](https://zenodo.org/records/7711810), MIT License) | Proves the same leakage mechanism on real satellite imagery — offline, zero runtime fetches, full provenance |
| **Your Own Image** | Any local PNG, JPG or WebP (≥ 80×40 px, never uploaded) | Lets judges test their own photo (with explicit caveat that regions of one photo are not independent sources) |

Custom photos use nearest-neighbour resizing before slicing. At 0% overlap, the two halves of each strip draw from separate input columns. Older custom evidence may have a different pixel digest for small or resized photos. To create a new record, reload the original photo and export the evidence again.

## Run locally (no install, no dependencies)

Requires Node.js 18 or newer. There are no runtime dependencies.

```bash
node scripts/serve.mjs
```

Then open <http://localhost:4173/>. Or serve the folder with any static host — `index.html` at the repository root uses relative paths only, so GitHub Pages subdirectory hosting works as-is.

## Verified Real Sentinel-2 vs Synthetic Results

Reproduce all three tables from scratch:

```bash
node scripts/run-audit100.mjs
node scripts/run-real-audit.mjs
node scripts/run-real-classification.mjs
```

### Real EuroSAT 10-Class Land Cover (3-fold source-rotated, 192 locked test predictions, 10% chance)

| Condition | Same-src (1-NN) | 1-NN | 5-NN | LogReg | Tree | Random |
|---|---:|---:|---:|---:|---:|---:|
| 80% overlap | 151/192 | 86.46% | 57.81% | 50% | 59.38% | 9.38% |
| 60% overlap | 106/192 | 69.79% | 52.6% | 51.04% | 52.6% | 9.38% |
| 40% overlap | 85/192 | 61.98% | 50% | 51.04% | 50% | 9.38% |
| 20% overlap | 58/192 | 49.48% | 49.48% | 49.48% | 44.27% | 9.38% |
| Same source, 0% overlap | 46/192 | 46.88% | 50.52% | 46.88% | 47.4% | 9.38% |
| Unseen source images | 0/192 | 32.81% | 38.54% | 36.98% | 35.94% | 9.38% |

*Leaderboard reversal:* at 80% overlap, **1-NN** ranks #1 (**86.46%**). On **Unseen source images**, **5-NN** ranks #1 (**38.54%**) while **1-NN** drops to last among the four learned classifiers (**32.81%**, above only the **9.38%** random-guess floor) — **+53.65 pp** inflation.

### Real Sentinel-2 (EuroSAT RGB, 192 patches, 1,000 coin-flip label rounds)

| Condition | Same-source / 64 | Baseline mean | Same-source excluded | Placebo mean | Drop (pp) |
|---|---:|---:|---:|---:|---:|
| 80% overlap | 50 | 88.95% | 50.18% | 88.95% | 38.77 |
| 60% overlap | 34 | 76.4% | 50.02% | 76.4% | 26.38 |
| 40% overlap | 27 | 71.02% | 50.05% | 71.02% | 20.97 |
| 20% overlap | 17 | 63.11% | 49.95% | 63.11% | 13.16 |
| Same source, 0% overlap | 14 | 60.95% | 50.03% | 60.95% | 10.92 |
| Unseen source images | 0 | 49.95% | 49.95% | 49.92% | 0.00 |

### Synthetic counterfactual audit (100 seeds, 6,400 predictions per condition)

| Condition | Baseline / 6,400 | Same-source excluded / 6,400 | Placebo / 6,400 | Changed | Drop (pp) |
|---|---:|---:|---:|---:|---:|
| 80% overlap | 6,400 (100%) | 3,236 (50.56%) | 6,400 (100%) | 3,164 | 49.44 |
| 60% overlap | 6,375 (99.61%) | 3,218 (50.28%) | 6,375 (99.61%) | 3,157 | 49.33 |
| 40% overlap | 5,176 (80.88%) | 3,160 (49.38%) | 5,181 (80.95%) | 2,016 | 31.50 |
| 20% overlap | 3,538 (55.28%) | 3,155 (49.3%) | 3,546 (55.41%) | 383 | 5.98 |
| Same source, 0% overlap | 3,216 (50.25%) | 3,187 (49.8%) | 3,213 (50.2%) | 29 | 0.45 |
| Unseen source images | 3,158 (49.34%) | 3,158 (49.34%) | 3,155 (49.3%) | 0 | 0.00 |

Two findings stand out on real Sentinel-2 data:
1. At 80% overlap, real imagery scores **88.95%** instead of 100% because smooth real-world land cover makes 14 of 64 tiles find a slightly closer histogram in a different patch than their own shifted crop.
2. At **0% pixel overlap**, synthetic white-noise strips collapse to **50.25%**, whereas real Sentinel-2 strips stay inflated at **60.95%** because adjacent regions of the same landscape share similar colour distributions. Excluding the same source collapses accuracy to **50.03%**.

## Key Features

- **Structured Workspace + 30-Second Guided Tour.** Clean **1. Explore · 2. Investigate · 3. Repair & Verify · Full Lab** navigation with a 4-step guided tour and one-click *Reset to start*.
- **Interactive Leakage Flow Visualization.** Animated bipartite diagram connecting 128 training rows to 64 locked test tiles (`Remove Leakage` / `Restore Baseline` morphs orange same-source leaks to their replacement neighbours; click any test tile to inspect its crops).
- **Live Theory vs Measurement Convergence.** Compares exact closed-form `E[Acc] = 0.5 + 0.5q` against running cumulative means across 1,000 coin-flip label draws (`q = 14/64 → 60.94%` theory vs `60.95%` measured on Sentinel-2 0% overlap, and `50.00%` after exclusion), with explicit formula scope.
- **Controlled Two-Axis Leakage Stress Test.** Independently varies **leaked source fraction (0%–100%, strictly nested)** and **pixel overlap (0%–80%)**, plus training-only label noise (0%–40%), classifier/`k` (`1-NN`, `3-NN`, `5-NN`, `7-NN`, `LogReg`, `Tree`, `Random`), and dataset mode (`Synthetic`, `Sentinel-2 coin-flip`, `Sentinel-2 real 10-class`).
- **Multi-Model Suite & Real EuroSAT 10-Class Classification.** Deterministic, test-label-blind implementations of `1-NN`, `5-NN`, L2-regularized multinomial `Logistic Regression`, Gini `Decision Tree (CART)` and `Random Guess`, showing real-learning vs leakage-inflation decomposition and **leaderboard reversal**.
- **3-Model Detective Challenge (`Can you catch the leak?`).** Anonymous deployment candidates A (`80%`), B (subtle leak: `0%` Sentinel-2 / `40%` synthetic), and C (`Unseen`) with an auto-updating 6-step investigative checklist and final trust verdict.
- **Source-Level Bootstrap (95% CI) & Disjoint Cohorts.** Resamples image sources with replacement (1,000 replicates) alongside `Even/Odd` and `#1–32/#33–64` disjoint cohort checks — explicitly contrasted against fixed-image label randomization.
- **Placebo-controlled counterfactual audit & Attribution Map.** Drops each query's same-source training row vs a deterministic different-source placebo row (`64 + ((testIndex + 1) % 64)`), with live 64-bin colour histograms, true 24-bit RGB Sentinel-2 crops, *Show alternative crop* (`Δd`), and forecast-then-recompute flips.
- **Dual-strategy Leakage Repair (`Audit & repair your own split`).** Paste or upload any CSV/JSON list of crop windows (`sample_id,source_id,split,x,y,width,height`), view offending source chips and exact pixel overlaps, then repair via either:
  - **Strategy A — Optimal Minimal-Movement Group Split** (globally exact solver across all supported inputs up to 2,000 rows — no source-count fallback, 0% data loss, re-audited to 0 shared sources and 0 overlaps)
  - **Strategy B — Locked-Test Minimal Drop** (0 test rows moved; drops only leaking training rows and reports exact retention % or honest infeasibility)
- **Live 100-seed Web Worker reproduction & 1,000-round label randomization.** Recomputes all 38,400 synthetic test queries × 3 protocols off the main thread with live Canvas chart, per-seed range table and CSV export.
- **Evidence Protocol V1 / V2 / V3 across ALL modes.** Exports and replays self-contained evidence for Synthetic Lab, Real Satellite Lab (`coin-flip` and `eurosat-landcover` offline replay with dataset digest & bootstrap CI), and Your Own Image (digest-only — never embeds private photo bytes).

## Real Satellite Provenance & License

- **Dataset:** EuroSAT — Helber, P., Bischke, B., Dengel, A., & Borth, D. (2019), [Zenodo DOI 10.5281/zenodo.7711810](https://zenodo.org/records/7711810), extracted from `blanchon/EuroSAT_RGB` (`test` split).
- **License:** **MIT License** (EuroSAT). Underlying imagery: *Contains modified Copernicus Sentinel data* (free and open under EU Copernicus Sentinel Data Terms).
- **Quantizer (zero corpus fitting):** `16` Rec.601 luminance levels (`y >> 4`) × `2` (`R >= G`) × `2` (`B >= G`) = `64` bins. Original EuroSAT class names are shown for provenance only and are **never** used as model labels.
- Full 192-patch table: [docs/real-satellite-provenance.md](docs/real-satellite-provenance.md).

## Evidence Replay & Shareable URLs

```bash
node scripts/replay.mjs evidence-example.json evidence-audit-example.json evidence-v3-satellite-example.json
```

URL query parameters mirror mode (`mode=satellite`), workspace stage (`stage=explore|investigate|repair|all`), seed, label round (1-based), condition, selected tile (1-based), applied flip (1-based) and view (`view=attribution`). From the landing hero, the one-click **Sentinel-2 · 0% overlap** finding card opens the direct showcase link (showing both the active single label round and the 1,000-round mean side by side):

`?mode=satellite&condition=overlap0&view=attribution`

All dynamic UI output is built with `createElement` / `textContent` (zero `innerHTML` usage in `src/app.mjs` or `src/lab-panels.mjs`).

## Tests

```bash
node --test
```

**113 tests, zero dependencies** covering synthetic experiments, counterfactual audits, 1,000-round label randomization, live theory convergence, source-level bootstrap 95% CI & disjoint cohorts, 5-model suite & 3-fold EuroSAT 10-class land-cover experiment, two-axis Leakage Stress Test, schema v1/v2/v3 evidence replay & custom-image digest verification, UI view-models & chart geometry, custom split auditing & globally exact minimal-movement leakage repair (up to 2,000 rows), single-image slicing, and the 192-patch EuroSAT Sentinel-2 benchmark. Four deliberate core/audit faults were verified via mutation testing — see [docs/mutation-checks.md](docs/mutation-checks.md). CI runs `node --test` and all three evidence replays on every push/PR via [.github/workflows/test.yml](.github/workflows/test.yml).

## Project structure

| File | Single responsibility |
|---|---|
| `src/generate.mjs` | Seeds, deterministic synthetic pixels, independent coin-flip label streams |
| `src/geometry.mjs` | Exact crop-rectangle intersection (shared-pixel counts) |
| `src/split.mjs` | Fixed 192-source layout, six conditions, optional RGB & provenance crop extraction |
| `src/predict.mjs` | 64-bin histograms, squared Euclidean distance, lowest-index tie rule — no test labels |
| `src/experiment.mjs` | `createExperiment` (synthetic) and `createExperimentFromPixels` (real/custom sources) |
| `src/audit.mjs` | Counterfactual exclusion, placebo control, 1,000-round randomization, summary, CSV |
| `src/audit-worker.mjs` | Module Web Worker executing 100-seed counterfactual reproduction |
| `src/real-satellite-data.mjs` | 192 bundled EuroSAT Sentinel-2 patches (RGB base64) + 64-bin quantizer |
| `src/real-satellite.mjs` | Real Satellite Lab factory and 1,000-round benchmark runner |
| `src/models.mjs` | 5 deterministic test-label-blind classifiers + 3-fold EuroSAT 10-class experiment |
| `src/stats.mjs` | Closed-form theory convergence (`0.5+0.5q`) + source-level bootstrap 95% CI & disjoint cohorts |
| `src/stress.mjs` | Controlled two-axis Leakage Stress Test (nested leak fraction × overlap + train-only noise) |
| `src/image-lab.mjs` | Pure client-side single-image slicer (12×16 interleaved 2:1 grid) |
| `src/split-audit.mjs` | CSV/JSON split auditor + dual-strategy Leakage Repair (exact group split up to 2,000 rows + locked-test drop) |
| `src/evidence.mjs` | Strict schema v1, v2 & v3 validation, pixel digest, fingerprint, full offline recomputing replay |
| `src/ui.mjs` | Pure view models (inspector, detective challenge, tour, flow layout, URL query) |
| `src/charts.mjs` | Zero-dependency Canvas 2D renderers (RGB crops, flow, convergence, stress test, bootstrap, charts) |
| `src/lab-panels.mjs` | Safe DOM controller (`textContent` only) for v4 Explore/Investigate/Repair panels & tour |
| `src/app.mjs` | Safe DOM rendering (`textContent` only), 3-mode lab, worker, tamper demo, V3 replay & repair UI |
| `scripts/serve.mjs` | Zero-dependency local static server |
| `scripts/replay.mjs` | CLI verifier for v1, v2 and v3 evidence files |
| `scripts/run100.mjs`, `scripts/run-audit100.mjs` | Reproduce the 100-seed synthetic baseline & audit tables |
| `scripts/run-real-audit.mjs` | Reproduces the 1,000-round real Sentinel-2 benchmark & comparison table |
| `scripts/run-real-classification.mjs` | Reproduces the 3-fold 192-patch EuroSAT 10-class multi-model table |
| `scripts/generate-chart-svg.mjs` | Generates all three publication SVGs in `docs/` |
| `docs/real-satellite-provenance.md` | License, citation, extraction contract and full 192-patch source list |

## Limitations

- Real Satellite Lab uses 192 downsampled 20×10 EuroSAT patches. The coin-flip benchmark validates source-reuse leakage under pure noise, while the 10-class land-cover benchmark measures real classification inflation across 5 histogram models (it does not model deep CNN/ViT spatial representations).
- **Your Own Image** mode slices one photograph into 192 regional strips, which share global lighting/scene statistics and are *not* independent scenes.
- **Label randomization vs source-level bootstrap:** 1,000-round label randomization keeps the exact same images and redraws coin-flip labels (label-noise variance); source-level bootstrap resamples image sources with replacement (image-selection variance). Neither replaces gathering a larger external geographic test set.
- The deterministic placebo index (`64 + ((testIndex + 1) % 64)`) assumes the fixed 64-test / 128-train layout.
- In custom split auditing, shared sources indicate leakage *risk*, not proven accuracy inflation.
- Schema v3 evidence replay supports `knn1` across all 3 modes (for custom images, re-select the original local image to verify the digest without storing private pixels). FNV-1a 32-bit is an integrity check, not a cryptographic signature.

## AI assistance

AI assistants were used as drafting, testing and review tools during development.
## Licence

Code: MIT — see [LICENSE](LICENSE). Bundled satellite patches: EuroSAT (MIT License); *Contains modified Copernicus Sentinel data (Sentinel-2)*.
