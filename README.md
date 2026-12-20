# Pixel Alibi — Code Olympics Winter 2026 · Freestyle

> Pixel Alibi is an interactive machine learning experiment that investigates why a classifier can achieve 100% accuracy on coin-flip labels.
>
> Across 6,400 predictions at 80% crop overlap, accuracy reaches **100%**. Excluding one unrelated training example (placebo) per query leaves accuracy at **100%**. Excluding the single example from the same source reduces it to **50.56%** (3,164 predictions changed).
>
> Every prediction can be inspected, attributed, flipped, reproduced live in your browser, and independently replayed.

**Live demo:** *to be added after deployment — until then run it locally below.*

## Try it in 60 seconds

1. Open the live demo (or run `node scripts/serve.mjs` below).
2. Click **Investigate the leak →** to see the three-way counterfactual comparison on the default seed (100% baseline · 100% placebo · 54.69% after same-source exclusion).
3. Click any of the four **guided scenarios** in the hero:
   - `1. 100% leak (80%)` — switches straight to the Leakage Attribution map (29 dependent, 35 retained).
   - `2. 3-tile ripple (40%, flip #1)` — shows a single training label flip changing tiles #1, #28 and #58.
   - `3. Zero-effect unused row` — shows a forecast of zero affected predictions matching recomputation.
   - `4. Full collapse (Unseen)` — removes shared sources completely; exclusion changes 0 predictions.
4. Click any test tile to inspect its source-image diagram, live **64-bin colour histogram**, counterfactual alternative neighbour (toggle *Show alternative crop*), and *Forecast → Apply → Undo* flip tool.
5. Scroll to **Reproduce 100 experiments live in your browser** and run all 38,400 test queries across 3 protocols in a Web Worker, with live chart plotting and CSV export.
6. Press **Test a tampered copy** to watch the evidence replay catch a single modified audit field (`audit.excludedNeighbours[0]`) and refuse it without touching the running screen.

## Run locally (no install, no dependencies)

Requires Node.js 18 or newer. There are no runtime dependencies.

```bash
node scripts/serve.mjs
```

Then open <http://localhost:4173/>. Or serve the folder with any static host — `index.html` at the repository root uses relative paths only, so GitHub Pages subdirectory hosting works as-is.

## What is new here

- **Placebo-controlled counterfactual audit.** For every locked test query on the clean baseline, `src/audit.mjs` re-predicts twice: once excluding that query's same-source training row, and once excluding a deterministic different-source placebo row (`64 + ((testIndex + 1) % 64)`). Original training indices and lowest-index tie-breaking are preserved.
- **Leakage Attribution Map + live 64-bin histogram.** Toggle between *Prediction accuracy* and *Leakage attribution* (4 accessible classes with distinct icons, borders and colours: dependent `Δ`, retained `=`, other-correct `✓`, incorrect `✗`). Inside the inspector, see the exact 64-bin colour histogram the 1-NN model compares, alongside the alternative crop selected after same-source exclusion.
- **Forecast and recomputation are separate code paths.** Flipping a training label forecasts affected tiles from the pre-flip neighbours only, then recomputes the entire run from scratch and openly compares forecast vs reality.
- **Live 100-seed Web Worker reproduction.** Recompute all 100 seeds × 6 conditions × 3 protocols directly in the browser without freezing the UI, view the live SVG-free Canvas chart (`Unseen` isolated past a vertical divider), and export the full per-seed CSV.
- **Recomputing evidence replay (schema v1 & v2).** Exported evidence files are never trusted: `scripts/replay.mjs` and the in-page verifier regenerate sources, splits, distances, predictions, flip forecasts and (in v2) every counterfactual audit field from the seeds.

## Counterfactual audit reference (100 seeds, seeds 1–100)

Reproduce with `node scripts/run-audit100.mjs` (or click *Run 100 experiments* in the browser):

| Condition | Baseline / 6,400 | Same-source excluded / 6,400 | Placebo / 6,400 | Changed | Drop (pp) |
|---|---:|---:|---:|---:|---:|
| 80% overlap | 6,400 (100%) | 3,236 (50.56%) | 6,400 (100%) | 3,164 | 49.44 |
| 60% overlap | 6,375 (99.61%) | 3,218 (50.28%) | 6,375 (99.61%) | 3,157 | 49.33 |
| 40% overlap | 5,176 (80.88%) | 3,160 (49.38%) | 5,181 (80.95%) | 2,016 | 31.50 |
| 20% overlap | 3,538 (55.28%) | 3,155 (49.3%) | 3,546 (55.41%) | 383 | 5.98 |
| Same source, 0% overlap | 3,216 (50.25%) | 3,187 (49.8%) | 3,213 (50.2%) | 29 | 0.45 |
| Unseen regions | 3,158 (49.34%) | 3,158 (49.34%) | 3,155 (49.3%) | 0 | 0.00 |

## Baseline reference results (100 seeds, seeds 1–100)

Reproduce with `node scripts/run100.mjs`:

| Condition | Correct / 6,400 | Accuracy | Same-source neighbours / 6,400 | Per-seed correct range (/64) |
|---|---:|---:|---:|---:|
| 80% overlap | 6,400 | 100% | 6,400 | 64–64 |
| 60% overlap | 6,375 | 99.61% | 6,345 | 62–64 |
| 40% overlap | 5,176 | 80.88% | 4,000 | 41–60 |
| 20% overlap | 3,538 | 55.28% | 743 | 26–45 |
| Same source, 0% overlap | 3,216 | 50.25% | 49 | 21–42 |
| Unseen regions | 3,158 | 49.34% | 0 | 21–41 |

At 40% overlap, 4,000 of 6,400 predictions retrieved a crop from their own source image and were all correct; the remaining 2,400 split 1,176 / 2,400 (chance). Expected accuracy under label-blind neighbour choice is `0.5 + 0.5·q`, where `q` is the same-source rate.

## Shareable URLs

Seed, label round (1-based), condition, selected tile (1-based), applied flip (1-based) and view mode (`view=attribution`) are mirrored in the address bar via `history.replaceState`, for example:

`?seed=42&condition=overlap40&test=7&view=attribution`

Defaults are omitted so the bare URL stays clean; invalid or unknown parameters are silently ignored.

## Method (the exact contract the code implements)

1. **Sources.** 192 images of 20×10 pixels, values 0–63, from the pixel-seed stream. One independent fair coin-flip label per source from a separate stream (UI and URL count rounds from 1; evidence files store 0-based `labelRound`).
2. **Fixed split.** Test = left 10×10 crop of sources 1–64 (locked across all conditions). Training = sources 65–128 fixed crops plus either a shifted second crop of each test source (offsets 2, 4, 6, 8, 10 px → 80%–0% overlap) or — for *Unseen regions* — sources 129–192. Training size is always 128, test always 64.
3. **Prediction.** 64-bin colour histogram per crop (counts sum to 100). Nearest training histogram by squared Euclidean distance; ties resolve to the lowest training index. Neither `predictAll` nor `predictExcluding` accepts test labels.
4. **Counterfactual leakage audit.** Only runs on clean baselines (`flipTrainIndex === null`); never silently mixed with a label flip. Same-source exclusion drops the training row matching `test.sourceId` (leaving `unseen` unchanged). Placebo exclusion drops `64 + ((testIndex + 1) % 64)`, verified disjoint from `test.sourceId`.
5. **Three distinct user actions.** *Redraw all labels* changes only answers (neighbours and distances stay fixed). *Flip one training label* modifies one training row on a per-run copy. *Changing overlap / unseen* moves only the second half of training crops. Changing condition, seed or label round clears any active flip and displays a notice.

## Evidence files (schema v1 and v2) and independent replay

*Export evidence (.json)* produces schema v2 files including the full `audit` block on clean baselines (or `audit: null` on flipped runs). Both schema v1 (`evidence-example.json`) and schema v2 (`evidence-audit-example.json`) replay cleanly:

```bash
node scripts/replay.mjs evidence-example.json evidence-audit-example.json
```

Strict validation checks exact key sets at every level (unknown fields are rejected by name), `generatorVersion === "1.0.0"`, paired `forecast`/`actualChanged`, `audit.protocolVersion === 1`, `labelSeed` derivation, and full recomputation of every neighbour, distance, prediction, exclusion index, placebo index and attribution class. A passing replay proves internal consistency, not who produced the file.

All dynamic UI output is rendered with `createElement` / `textContent` (zero `innerHTML` usage in `src/app.mjs`), so hostile keys inside malformed evidence files cannot inject markup.

## Tests

```bash
node --test
```

**77 tests, zero dependencies.** They cover:
- All 56 original v1 tests (test-answer secrecy, label-independent neighbours, flip forecast vs recomputation, state isolation, crop geometry, tie-breaking, dot-product distance cross-check, seed/row/URL validation, source-diagram non-overlap layout, cleared-flip notices, and schema v1 replay/tamper detection).
- **10 counterfactual audit tests** (`tests/audit.test.mjs`): seed-1 reference, `unseen` identity, disjoint placebo verification, independent filtered brute-force cross-check, lowest-index tie-breaking after exclusion, test-answer secrecy under exclusion, non-mutation, conservation laws, batch summary + CSV serialization, and full 100-seed reference reproduction.
- **5 schema v2 evidence tests** (`tests/evidence.test.mjs`): clean and `unseen` v2 round-trips, flipped v2 pairing rules, unknown/invalid audit key rejection, field+index tamper detection across audit fields, and replay of both committed example files.
- **6 v2 UI helper tests** (`tests/ui.test.mjs`): `classifyAttribution` & metadata, `heroCopyForRun`, `histogramChartModel`, `auditChartLayout` bounds & `unseen` divider separation, `nextChangedTestIndex`, and `view=attribution` URL round-trips.

Four deliberate faults were injected one at a time into a scratch copy to confirm the tests catch them — see [docs/mutation-checks.md](docs/mutation-checks.md). GitHub Actions runs `node --test` and both example replays on every push and pull request — see [.github/workflows/test.yml](.github/workflows/test.yml).

## Project structure

| File | Single responsibility |
|---|---|
| `src/generate.mjs` | Seeds, deterministic pixel generation, independent label rounds |
| `src/geometry.mjs` | Crop-rectangle intersection (exact shared-pixel counts) |
| `src/split.mjs` | Fixed 192-source layout and six conditions |
| `src/predict.mjs` | 64-bin histograms, squared Euclidean distance, tie rule — no test labels |
| `src/experiment.mjs` | Scoring, flips on copies, forecast-then-recompute trials |
| `src/audit.mjs` | Counterfactual same-source & placebo exclusion, attribution, batch summary, CSV |
| `src/audit-worker.mjs` | Module Web Worker executing 100-seed counterfactual reproduction |
| `src/evidence.mjs` | Strict schema v1 & v2 validation, fingerprint, full recomputing replay |
| `src/ui.mjs` | Pure view models (inspector, hero copy, histogram, chart layout, URL query, presets) |
| `src/app.mjs` | Safe DOM rendering (`textContent` only), canvases, keyboard nav, worker & tamper demo |
| `index.html`, `styles.css` | Accessible page skeleton, Open Graph metadata, responsive presentation |
| `scripts/serve.mjs` | Zero-dependency local static server |
| `scripts/replay.mjs` | CLI verifier for v1 and v2 evidence files |
| `scripts/run100.mjs` | Reproduces the 100-seed baseline reference table |
| `scripts/run-audit100.mjs` | Reproduces the 100-seed counterfactual audit reference table |
| `evidence-example.json` | Committed schema v1 example (seed 1, 40% overlap, train #1 flipped) |
| `evidence-audit-example.json` | Committed schema v2 example (seed 1, 80% overlap, full counterfactual audit) |
| `.github/workflows/test.yml` | Runs `node --test` and replays both example files on push/PR |

## Limitations

All imagery is synthetic and labels are pure noise by construction; this measures source reuse in a controlled setting and makes no claim about real satellite imagery or other classifiers. The deterministic placebo index (`64 + ((testIndex + 1) % 64)`) assumes the fixed 64-test / 128-train layout. Single-seed scores vary widely around the 100-seed averages (e.g. 41–60 of 64 at 40% overlap). The FNV-1a 32-bit fingerprint is an integrity check, not a cryptographic signature.

## AI assistance

AI assistants were used as drafting, testing and review tools during development.
## Licence

MIT — see [LICENSE](LICENSE).
