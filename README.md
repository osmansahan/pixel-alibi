# Pixel Alibi — Code Olympics Winter 2026 · Freestyle

> Can a classifier score perfectly on coin-flip labels? Pick a prediction, flip one training label and see exactly which answers change. Then slide the training crops away while keeping the test images fixed.

**Try it in 60 seconds.** Open the demo, inspect a tile, use *Forecast: flip train #… label*, apply the flip and undo it. Set the overlap to *Same source, 0% overlap*, then select *Unseen regions*. Compare accuracy with the number of predictions that retrieved their own source — then export the evidence file and verify it.

**Live demo:** *to be added after deployment — until then run it locally below.*

## Run locally (no install, no dependencies)

Requires Node.js 18 or newer. There are no npm dependencies.

```bash
node scripts/serve.mjs
```

Then open <http://localhost:4173/>. Or serve the folder with any static host — `index.html` at the repository root is the entry point (GitHub Pages works as-is).

## What you are looking at

Every source image was labelled by flipping a fair coin. The model only ever sees a 64-bin colour histogram of a 10×10 crop, yet in the default condition it scores **64/64**. Nothing is wrong with the classifier; the *evaluation* is leaking. Training crops overlap the test crops, so the nearest neighbour is usually the same source image wearing a slightly shifted window — and it carries the identical coin-flip label.

The experiment lets you prove that mechanism yourself, one prediction at a time:

1. **Inspect a prediction.** Click any of the 64 test tiles. You see the test crop, the training crop the model *actually chose*, both labels, the histogram distance, and a diagram of the source image showing both windows and their hatched overlap.
2. **Flip one training label.** The inspector first *forecasts* which predictions depend on that training row, then *Apply the flip* recomputes the model from scratch. Forecast and recomputation are compared openly. *Undo the flip* restores the baseline exactly.
3. **Remove the overlap.** Move from 80% shared pixels down to *Same source, 0% overlap* (windows from the same image sharing no pixel), then to *Unseen regions* (training crops from entirely new source images). The test tiles never change, so accuracy collapses for one reason only: source reuse is gone.

## Why this is leakage, not skill — in one decomposition

At 40% overlap, in the 100-seed reference run, 4,000 of 6,400 predictions retrieved a crop from their own source image — and were all correct, because both crops inherit the same label from that source. The remaining 2,400 split 1,176 / 2,400: chance. If neighbour choice is label-blind (the page shows it is — redrawing all labels leaves every neighbour and distance identical), expected accuracy is `0.5 + 0.5·q`, where `q` is the same-source rate. The on-screen *Why does the score collapse?* panel recomputes this decomposition for the experiment in front of you.

A label flip alone only proves *dependence* on a training row; it can also change predictions in the unseen control. The leakage conclusion comes from the combination: shared source + shared pixels + the fixed-test comparisons + the chance-level remainder.

## Reference results (100 seeds, seeds 1–100)

Reproduce with `node scripts/run100.mjs`:

| Condition | Correct / 6,400 | Accuracy | Same-source neighbours / 6,400 |
|---|---:|---:|---:|
| 80% overlap | 6,400 | 100% | 6,400 |
| 60% overlap | 6,375 | 99.61% | 6,345 |
| 40% overlap | 5,176 | 80.88% | 4,000 |
| 20% overlap | 3,538 | 55.28% | 743 |
| Same source, 0% overlap | 3,216 | 50.25% | 49 |
| Unseen regions | 3,158 | 49.34% | 0 |

These are synthetic images with noise labels by construction. They demonstrate source reuse in a controlled setting; they are **not** a claim about accuracy on real satellite imagery or about other classifiers.

## Method (the exact contract the code implements)

1. **Sources.** 192 images of 20×10 pixels, values 0–63, from the pixel-seed stream. One independent fair coin-flip label per source from a separate stream (label seed derived from pixel seed + round; the UI displays rounds starting at 1).
2. **Fixed split.** Test = left 10×10 crop of sources 1–64 (locked). Training = sources 65–128 fixed crops plus, per condition, either a shifted second crop of each test source (offsets 2, 4, 6, 8, 10 px → 80%, 60%, 40%, 20%, 0% of the 100 test pixels shared), or — for *Unseen regions* — sources 129–192 instead. Training size is always 128, test always 64.
3. **Prediction.** 64-bin colour histogram per crop (counts sum to 100). Nearest training histogram by squared Euclidean distance; ties go to the lowest training index. The prediction code receives histograms and training labels only — there is no parameter through which a test label could reach it. Test labels are used afterwards for scoring; source ids and coordinates are used only for explanation.
4. **Three distinct actions.** *Redraw all labels* changes only yes/no answers (images, windows, distances and neighbour ids stay fixed). *Flip one training label* changes one copied training label for that run only. *Changing overlap / unseen* moves only the second half of the training crops. Changing condition, seed or label round clears any flip, and the screen says so.

## Evidence files and independent replay

*Export evidence (.json)* downloads the current experiment: schema and generator versions, seeds, condition, all crop windows with source ids and labels, neighbours, distances, predictions, counts, and — for a flipped run — the forecast and the actual changed set. `evidence-example.json` in this repository is one such file (seed 1, 40% overlap, train #1 flipped).

Replay it without trusting any stored number:

```bash
node scripts/replay.mjs evidence-example.json
# PASS evidence-example.json — seed 1, label round 1, overlap40, flipped train #1: 49/64 correct, 38/64 same-source neighbours
```

The replay regenerates the sources from the seeds, rebuilds the split, re-predicts, and compares every field — reporting the first mismatch by field name and example index (try changing one prediction in a copy). A fingerprint covers fields that recomputation cannot reach. Note honestly: a passing replay proves the file is internally consistent, not who produced it. Inside the web page, *Verify an evidence file* runs the same checks and can load a verified experiment.

Malformed input (empty, negative, fractional or overflowing seeds; broken JSON; unsupported schema version; oversized files) is rejected with a field-named message and the running experiment stays usable.

## Tests

```bash
node --test
```

47 tests, no dependencies. They cover, among others: test-answer secrecy (changing answers cannot move predictions, neighbours or distances); label-independent neighbour choice; forecast-vs-recomputed flip equality for rows affecting zero, one and many predictions (including the seed-1 cases: at 80% overlap tile #1 depends on train #65; at 40% flipping train #1 changes tiles #1, #28, #58); no state leaking across conditions; fairness of the fixed test set across all six conditions; crop geometry against a brute-force pixel count; tie-breaking; the dot-product route to squared distance; evidence round-trips and tamper detection; and seed-input validation. Three deliberate faults were injected one at a time into a scratch copy to confirm the relevant tests break — see [docs/mutation-checks.md](docs/mutation-checks.md).

## Project structure

| File | Single responsibility |
|---|---|
| `src/generate.mjs` | Seeds, deterministic pixel generation, independent label rounds |
| `src/geometry.mjs` | Crop-rectangle intersection (exact shared-pixel counts) |
| `src/split.mjs` | The fixed 192-source layout and the six conditions |
| `src/predict.mjs` | Histograms, distances, tie rule — no access to test labels |
| `src/experiment.mjs` | Scoring, flips on copies, forecast-then-recompute trials |
| `src/evidence.mjs` | Evidence schema, fingerprint, full recomputing replay |
| `src/ui.mjs` | Pure view models (inspector data, formatting, input validation) |
| `src/app.mjs` | DOM rendering, canvases, keyboard support, export/import |
| `index.html`, `styles.css` | Page skeleton and presentation |
| `scripts/serve.mjs` | Zero-dependency local static server |
| `scripts/replay.mjs` | Command-line evidence verifier |
| `scripts/run100.mjs` | Reproduces the 100-seed reference table |

## Limitations

All imagery is synthetic; no real satellite data is used or implied. Neighbouring real-world crops can genuinely resemble each other, which is why the same-source 0% condition and the unseen-source control are kept separate throughout. Single-seed scores vary around the reference averages — the page never substitutes the 100-seed table for the experiment on screen. Flipping a label demonstrates dependence on a training row, not by itself leakage (see above).

## AI assistance

AI assistants were used as drafting, testing and review tools during development.
## Licence

MIT — see [LICENSE](LICENSE).
