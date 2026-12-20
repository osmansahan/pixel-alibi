# Pixel Alibi — Code Olympics Winter 2026 · Freestyle

> Can a classifier score perfectly on coin-flip labels? Pick a prediction, flip one training label and see exactly which answers change. Then slide the training crops away while keeping the test images fixed.

**Try it in 60 seconds.** Open the demo (or run it locally below), inspect a tile, use *Forecast the flip*, apply the flip and undo it. Point the forecaster at any training row (1–128), or press *Forecast an unused row* to watch a zero-prediction forecast come true. Set the overlap to *Same source, 0% overlap*, then select *Unseen regions*. Compare accuracy with the number of predictions that retrieved their own source — then export the evidence file and verify it.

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
2. **Flip one training label.** The inspector first *forecasts* which predictions depend on the training row chosen for the selected tile. You can also type any training row from 1 to 128, or press *Forecast an unused row*: because 64 predictions can choose at most 64 of the 128 rows, an unused row always exists and its forecast is *no predictions*. *Apply the flip* recomputes the model from scratch and compares the forecast with the recomputation openly. *Undo the flip* restores the baseline exactly.
3. **Remove the overlap.** Move from 80% shared pixels down to *Same source, 0% overlap* (windows from the same image sharing no pixel), then to *Unseen regions* (training crops from entirely new source images). The test tiles never change, so accuracy collapses for one reason only: source reuse is gone.
4. **Share the exact screen.** Seed, label round, condition, selected tile and the applied flip are mirrored in the address bar, for example `?seed=42&condition=overlap40&test=7&flip=65`. Opening such a link restores that experiment; defaults are omitted and unknown or invalid parameters are ignored, so a hand-edited link still opens a working page.

## What is new here

- **Forecast and recomputation are separate code paths.** The forecast only reads which training rows the current predictions chose; it never runs the flipped model. Applying the flip recomputes the entire run from scratch, and the page shows whether the forecast matched (a mismatch would be displayed in red — nothing forces the two to agree).
- **One fixed test set, two different controls.** Every condition keeps the same 64 locked test tiles. *Same source, 0% overlap* removes shared pixels while keeping the shared source image; *Unseen regions* removes the shared source as well. Together they separate "overlapping pixels" from "reusing a source image".
- **Recomputing evidence instead of a stored score.** An exported evidence file is not trusted: `node scripts/replay.mjs` regenerates sources, crops, distances, neighbours, predictions, flip forecast and actual changes from the seeds, and names the first field that differs.

These pieces build on standard ideas (nearest-neighbour histograms, leakage controls, deterministic replay); the contribution is a small, dependency-free demonstration that puts them in one interactive page.

## Why this is leakage, not skill — in one decomposition

At 40% overlap, in the 100-seed reference run, 4,000 of 6,400 predictions retrieved a crop from their own source image — and were all correct, because both crops inherit the same label from that source. The remaining 2,400 split 1,176 / 2,400: chance. If neighbour choice is label-blind (the page shows it is — redrawing all labels leaves every neighbour and distance identical), expected accuracy is `0.5 + 0.5·q`, where `q` is the same-source rate. The on-screen *Why does the score collapse?* panel recomputes this decomposition for the experiment in front of you.

A label flip alone only proves *dependence* on a training row; it can also change predictions in the unseen control. The leakage conclusion comes from the combination: shared source + shared pixels + the fixed-test comparisons + the chance-level remainder.

## Reference results (100 seeds, seeds 1–100)

Reproduce with `node scripts/run100.mjs`:

| Condition | Correct / 6,400 | Accuracy | Same-source neighbours / 6,400 | Per-seed correct range (/64) |
|---|---:|---:|---:|---:|
| 80% overlap | 6,400 | 100% | 6,400 | 64–64 |
| 60% overlap | 6,375 | 99.61% | 6,345 | 62–64 |
| 40% overlap | 5,176 | 80.88% | 4,000 | 41–60 |
| 20% overlap | 3,538 | 55.28% | 743 | 26–45 |
| Same source, 0% overlap | 3,216 | 50.25% | 49 | 21–42 |
| Unseen regions | 3,158 | 49.34% | 0 | 21–41 |

Those are synthetic images with noise labels by construction. They demonstrate source reuse in a controlled setting; they are **not** a claim about accuracy on real satellite imagery or about other classifiers.

## Method (the exact contract the code implements)

1. **Sources.** 192 images of 20×10 pixels, values 0–63, from the pixel-seed stream. One independent fair coin-flip label per source from a separate stream (label seed derived from pixel seed + round; the interface and the URL `round` parameter count rounds from 1, while the evidence file stores the 0-based `labelRound`).
2. **Fixed split.** Test = left 10×10 crop of sources 1–64 (locked). Training = sources 65–128 fixed crops plus, per condition, either a shifted second crop of each test source (offsets 2, 4, 6, 8, 10 px → 80%, 60%, 40%, 20%, 0% of the 100 test pixels shared), or — for *Unseen regions* — sources 129–192 instead. Training size is always 128, test always 64.
3. **Prediction.** 64-bin colour histogram per crop (counts sum to 100). Nearest training histogram by squared Euclidean distance; ties go to the lowest training index. The prediction code receives histograms and training labels only — there is no parameter through which a test label could reach it. Test labels are used afterwards for scoring; source ids and coordinates are used only for explanation.
4. **Three distinct actions.** *Redraw all labels* changes only yes/no answers (images, windows, distances and neighbour ids stay fixed). *Flip one training label* changes one copied training label for that run only. *Changing overlap / unseen* moves only the second half of the training crops. Changing condition, seed or label round clears any flip, and the screen says so.
5. **Seeds typed in the field.** Leaving the seed field with a valid *new* seed applies it immediately (resetting the label round to 1 and clearing any flip), so a following click on *Redraw all labels* can never silently act on the previous seed. Invalid text shows an error and leaves the running experiment unchanged.

## Evidence files and independent replay

*Export evidence (.json)* downloads the current experiment: schema and generator versions, seeds, condition, all crop windows with source ids and labels, neighbours, distances, predictions, counts, and — for a flipped run — the forecast and the actual changed set. `evidence-example.json` in this repository is one such file (seed 1, 40% overlap, train #1 flipped; the file stores `labelRound: 0`, displayed as label round 1).

Replay it without trusting any stored number:

```bash
node scripts/replay.mjs evidence-example.json
# PASS evidence-example.json — seed 1, label round 1, overlap40, flipped train #1: 49/64 correct, 38/64 same-source neighbours
```

The replay regenerates the sources from the seeds, rebuilds the split, re-predicts, and compares every field — reporting the first mismatch by field name and example index (try changing one prediction in a copy). A fingerprint covers fields that recomputation cannot reach. Note honestly: a passing replay proves the file is internally consistent, not who produced it. Inside the web page, *Verify an evidence file* runs the same checks and can load a verified experiment.

The schema is strict: every required field must be present, `generatorVersion` must match `"1.0.0"`, **unknown fields at any level are rejected by name** (for example `train[3].pixels` or `test[1].rect.rotation`), `forecast` and `actualChanged` must both be arrays or both `null` and may only be non-null when a training row was flipped, and `labelSeed` is checked against the seed derivation before anything else is recomputed.

Malformed input (empty, negative, fractional or overflowing seeds; broken JSON; unsupported schema or generator version; oversized files; unknown or missing fields; one-sided forecast/actualChanged; mismatched `labelSeed`) is rejected with a field-named message and the running experiment stays usable.

## Tests

```bash
node --test
```

56 tests, no dependencies. They cover, among others: test-answer secrecy (changing answers cannot move predictions, neighbours or distances); label-independent neighbour choice; forecast-vs-recomputed flip equality for rows affecting zero, one and many predictions (including the seed-1 cases: at 80% overlap tile #1 depends on train #65; at 40% flipping train #1 changes tiles #1, #28, #58); no state leaking across conditions; fairness of the fixed test set across all six conditions; crop geometry against a brute-force pixel count; tie-breaking; the dot-product route to squared distance; evidence round-trips and tamper detection; rejection of unknown fields, unsupported `generatorVersion`, missing/one-sided forecast pairs and tampered `labelSeed`; zero-impact flipped runs in the evidence file; training-row validation; unused-row selection; source-diagram non-overlap layout and cleared-flip notices; URL query parsing and building; and seed-input validation. Three deliberate faults were injected one at a time into a scratch copy to confirm the relevant tests break — see [docs/mutation-checks.md](docs/mutation-checks.md).

GitHub Actions runs the same test suite and the example replay on every push and pull request — see [.github/workflows/test.yml](.github/workflows/test.yml).

## Project structure

| File | Single responsibility |
|---|---|
| `src/generate.mjs` | Seeds, deterministic pixel generation, independent label rounds |
| `src/geometry.mjs` | Crop-rectangle intersection (exact shared-pixel counts) |
| `src/split.mjs` | The fixed 192-source layout and the six conditions |
| `src/predict.mjs` | Histograms, distances, tie rule — no access to test labels |
| `src/experiment.mjs` | Scoring, flips on copies, forecast-then-recompute trials |
| `src/evidence.mjs` | Strict evidence schema, fingerprint, full recomputing replay |
| `src/ui.mjs` | Pure view models and input rules (inspector data, formatting, validation, URL query build/parse) |
| `src/app.mjs` | DOM rendering, canvases, keyboard support, URL state, export/import |
| `index.html`, `styles.css` | Page skeleton and presentation |
| `scripts/serve.mjs` | Zero-dependency local static server |
| `scripts/replay.mjs` | Command-line evidence verifier |
| `scripts/run100.mjs` | Reproduces the 100-seed reference table, including the per-seed range |
| `.github/workflows/test.yml` | Runs `node --test` and the example replay on push and pull request |

## Limitations

All imagery is synthetic; no real satellite data is used or implied. Neighbouring real-world crops can genuinely resemble each other, which is why the same-source 0% condition and the unseen-source control are kept separate throughout. Single-seed scores vary around the reference averages — the per-seed range column shows how widely (for example 41–60 of 64 at 40% overlap) — and the page never substitutes the 100-seed table for the experiment on screen. Flipping a label demonstrates dependence on a training row, not by itself leakage (see above). An evidence file's FNV-1a 32-bit fingerprint is an integrity check, not a cryptographic signature.

## AI assistance

AI assistants were used as drafting, testing and review tools during development.
## Licence

MIT — see [LICENSE](LICENSE).
