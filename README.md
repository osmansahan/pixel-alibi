# Pixel Alibi

**Code Olympics Winter 2026 · Freestyle**

How can a classifier predict fair coin flips with **100% accuracy**?

Imagine cutting a satellite image into tiles, then randomly splitting the tiles into training and test sets. A model can recognise the landscape it saw during training, even when the two crops share no pixels. That can make a poor model look like the best choice for a new location.

Pixel Alibi lets you trace a prediction back to the training crop it copied, remove that crop and watch the prediction change. You can also check your own split for shared sources and download a repaired version.

**[Try Pixel Alibi live](https://osmansahan.github.io/pixel-alibi/)** · [Run locally](#run-locally) · [Audit your own split](#audit-your-own-split) · [Results](#results) · [Reproduce the experiments](#reproduce-the-experiments) · [Verify evidence](#verify-evidence)

## Run locally

Use Node.js 18 or newer and a modern browser. From the repository root, run

```sh
node scripts/serve.mjs
```

Open **[http://localhost:4173/](http://localhost:4173/)** (or use the **[live GitHub Pages demo](https://osmansahan.github.io/pixel-alibi/)**). The application uses browser modules, so open it through the server. All data and code ship with the repository. There is no package installation, build step or API key. Press Ctrl+C to stop the server.

### What to try first

1. **Follow a prediction.** In **Experiment** (the default view), all 64 synthetic test crops match a crop from their own source. Select **Remove leakage**. In the first round, the score falls from **64/64 (100%) to 35/64 (54.69%)**. On mobile screens, swipe or use the arrows to step through individual pairs, or toggle **All 64**.
2. **Try zero overlap.** Open **Evidence → 02. Does leakage survive zero pixel overlap?** (`?stage=evidence&study=zero-overlap`) or jump straight to [Sentinel-2 at 0% overlap in Experiment](https://osmansahan.github.io/pixel-alibi/?mode=satellite&condition=overlap0&view=attribution&stage=experiment). Select **Inspect a prediction →** to view the original 64×64 patch beside the 20×10 model input.
3. **Compare models.** Open **Evidence → 03. Can leakage change which model wins?** (`?stage=evidence&study=leaderboard`). The slope chart compares 80% overlap against unseen sources: 1-nearest neighbour (1-NN) drops from first place (`86.46%`) to last among the four learned classifiers (`32.81%`), while 5-NN leads on unseen patches (`38.54%`).
4. **Repair a split.** In **Audit** (`?stage=audit`), select **Try a leaky sample dataset →** (or drop your own CSV/JSON). Compare how many rows each repair strategy moves or removes, then download a repaired CSV.

## Audit your own split

In **[Audit](https://osmansahan.github.io/pixel-alibi/?stage=audit)**, drop a CSV/JSON file or open **Paste CSV or JSON manually & view required columns**, paste the following CSV and select **Audit & repair split**. The limits are 2,000 rows and 500,000 bytes.

```csv
sample_id,source_id,split,x,y,width,height
a,scene_1,train,0,0,100,100
b,scene_1,test,20,0,100,100
c,scene_2,train,0,0,100,100
d,scene_3,test,0,0,100,100
```

Rows `a` and `b` share **8,000 pixels** (80% of the test crop). Strategy A moves one row. Strategy B drops one training row. Both leave zero shared sources.

Give each crop a unique `sample_id` and use the same `source_id` for every crop from one image. Coordinates are non-negative integers in the source image. Width and height are positive integers. Include both `train` and `test` rows.

| Strategy | What it preserves | When it works |
|---|---|---|
| Minimal-Movement Group Split | Keeps every row. Minimises rows moved, then the change in test-set size. | At least two distinct sources |
| Locked-Test Minimal Drop | Keeps every test row in place. Drops training rows whose source appears in the test set. | At least one training source is absent from the test set |

The app rechecks each feasible repair for shared source IDs and overlapping crops. This audit depends on accurate source IDs. To measure the effect on your own model, retrain and evaluate it on the repaired split.

## How the experiment works

Each run uses **192 source strips** of 20×10 pixels. The test set contains 64 fixed 10×10 crops. The training set contains 64 crops from separate sources plus 64 paired crops. Shifting the paired crops changes overlap from 80% to 0%. The **Unseen source images** control replaces those 64 crops with crops from 64 other sources, keeping training size constant.

- **Random labels isolate source reuse.** Each source gets one independent coin flip. Crops from the same source inherit the same answer. A classifier can exploit that relationship even though the image contains no information about a fresh coin flip.
- **A simple classifier makes each decision inspectable.** The 1-NN model compares 64-bin colour histograms by squared Euclidean distance. The lowest training index breaks ties. Test labels enter only when scoring predictions.
- **Two interventions test the explanation.** For each query, recompute the prediction after excluding its matching source, if present. In a separate placebo run, exclude one predetermined row from a different source. The test crop and its label stay fixed.
- **An exact prediction provides a check.** If `q` is the fraction of test crops whose nearest neighbour shares their source, expected accuracy is `q × 1 + (1 − q) × 0.5`. This assumes unmodified, independent binary source labels and neighbour selection based only on pixels.

Use **Inspect** (via **Inspect a prediction →** in Experiment) to compare crops, forecast the effect of flipping a training label and check which predictions changed. Open **Evidence → 04. How sensitive is the result?** for the **Leakage Stress Test**, **Source-level bootstrap** and **Label randomization**. Full technical notes live under **Methodology** (`?stage=methodology`).

## Results

### Random labels on synthetic images

Across 100 seeds, the classifier gets all **6,400** predictions right at 80% overlap. Excluding the matching source reduces accuracy to **50.56%**. The placebo leaves it at **100%**.

![Synthetic accuracy with and without the matching training source, compared with placebo removal](docs/counterfactual-results.svg)

<details>
<summary>All six conditions · 6,400 predictions per condition</summary>

| Condition | Baseline / 6,400 | Same-source excluded / 6,400 | Placebo / 6,400 | Changed | Drop (pp) |
|---|---:|---:|---:|---:|---:|
| 80% overlap | 6,400 (100%) | 3,236 (50.56%) | 6,400 (100%) | 3,164 | 49.44 |
| 60% overlap | 6,375 (99.61%) | 3,218 (50.28%) | 6,375 (99.61%) | 3,157 | 49.33 |
| 40% overlap | 5,176 (80.88%) | 3,160 (49.38%) | 5,181 (80.95%) | 2,016 | 31.50 |
| 20% overlap | 3,538 (55.28%) | 3,155 (49.3%) | 3,546 (55.41%) | 383 | 5.98 |
| Same source, 0% overlap | 3,216 (50.25%) | 3,187 (49.8%) | 3,213 (50.2%) | 29 | 0.45 |
| Unseen source images | 3,158 (49.34%) | 3,158 (49.34%) | 3,155 (49.3%) | 0 | 0.00 |

The **Changed** column counts predictions that switch labels after same-source exclusion. Drop is baseline accuracy minus accuracy after exclusion, in percentage points (pp).

</details>

### Random labels on Sentinel-2 images

At **0% overlap**, 14 of 64 nearest neighbours still come from the same patch. The formula predicts **60.94%** accuracy. Across 1,000 label rounds on the same images, the measured mean is **60.95%**. Excluding the matching source brings it to **50.03%**.

![At zero overlap, synthetic accuracy is 50.25% and Sentinel-2 accuracy is 60.95%](docs/synthetic-vs-real.svg)

<details>
<summary>All six conditions · 64 test crops per round</summary>

| Condition | Same-source / 64 | Baseline mean | Same-source excluded | Placebo mean | Drop (pp) |
|---|---:|---:|---:|---:|---:|
| 80% overlap | 50 | 88.95% | 50.18% | 88.95% | 38.77 |
| 60% overlap | 34 | 76.4% | 50.02% | 76.4% | 26.38 |
| 40% overlap | 27 | 71.02% | 50.05% | 71.02% | 20.97 |
| 20% overlap | 17 | 63.11% | 49.95% | 63.11% | 13.16 |
| Same source, 0% overlap | 14 | 60.95% | 50.03% | 60.95% | 10.92 |
| Unseen source images | 0 | 49.95% | 49.95% | 49.92% | 0.00 |

The **Same-source** column counts queries whose nearest neighbour comes from the original patch. The neighbour choices stay fixed across label rounds.

</details>

### Real land-cover labels on EuroSAT

This experiment uses the **10 original EuroSAT classes**. Three folds rotate the 192 patches so each supplies one test crop per condition. The 1-NN score falls by **53.65 percentage points** between 80% overlap and unseen sources. On unseen sources, **5-NN** leads at **38.54%**.

![EuroSAT model rankings across the five overlap settings and the unseen-source control](docs/real-landcover-models.svg)

| Condition | Same-src (1-NN) | 1-NN | 5-NN | LogReg | Tree | Random |
|---|---:|---:|---:|---:|---:|---:|
| 80% overlap | 151/192 | 86.46% | 57.81% | 50% | 59.38% | 9.38% |
| 60% overlap | 106/192 | 69.79% | 52.6% | 51.04% | 52.6% | 9.38% |
| 40% overlap | 85/192 | 61.98% | 50% | 51.04% | 50% | 9.38% |
| 20% overlap | 58/192 | 49.48% | 49.48% | 49.48% | 44.27% | 9.38% |
| Same source, 0% overlap | 46/192 | 46.88% | 50.52% | 46.88% | 47.4% | 9.38% |
| Unseen source images | 0/192 | 32.81% | 38.54% | 36.98% | 35.94% | 9.38% |

Same-source refers to 1-NN. LogReg is multinomial logistic regression and Tree is a Gini decision tree. Random is one seeded baseline with 10% expected accuracy. The scores describe this subset and these histogram models. Distinct patch IDs alone cannot establish geographic independence.

## Reproduce the experiments

Run the tests and replay the three bundled records from a clean checkout.

```sh
node --test
node scripts/replay.mjs evidence-example.json evidence-audit-example.json evidence-v3-satellite-example.json
```

The [CI workflow](.github/workflows/test.yml) runs both commands on pushes and pull requests. The [121 automated tests](tests/) cover tie-breaking, label isolation, invalid inputs, split repair, image sampling, evidence tampering, URL/intervention state and reference results. [Mutation checks](docs/mutation-checks.md) document four deliberately introduced faults and the tests that caught them.

| Command | Output |
|---|---|
| `node scripts/run100.mjs` | Synthetic accuracy and same-source counts for seeds 1–100 |
| `node scripts/run-audit100.mjs` | Synthetic exclusion and placebo results |
| `node scripts/run-real-audit.mjs` | Sentinel-2 random-label results and synthetic comparison |
| `node scripts/run-real-classification.mjs` | Three-fold land-cover results for all five models |
| `node scripts/generate-chart-svg.mjs` | Regenerates the three figures in [docs](docs/) |
| `node scripts/browser-e2e.mjs` | Repeatable 3-browser (Chromium, Firefox, WebKit) E2E check (requires external `playwright-core`) |

The browser also runs the 100-seed audit and exports per-seed CSV results. **Label randomisation** redraws the answers on fixed images. **Source bootstrap** resamples the 64 paired test-source outcomes with replacement to estimate 95% intervals for the current run. It keeps the training set and neighbour choices fixed.

## Verify evidence

In **Audit**, expand **Export & verify replayable Evidence (Protocol V1 / V2 / V3)** to export the current 1-NN coin-flip experiment as V3 JSON, select **Verify evidence file** to recompute a record, or select **Test tampered copy** to see a deliberately altered field fail verification.

| Example | What to check |
|---|---|
| [V1 · Training-label flip](evidence-example.json) | Synthetic, 40% overlap, first training label flipped, 49/64 correct |
| [V2 · Exclusion and placebo](evidence-audit-example.json) | Synthetic, 80% overlap, 64/64 baseline, 35/64 after exclusion, 64/64 placebo |
| [V3 · Satellite](evidence-v3-satellite-example.json) | Sentinel-2, 0% overlap, 39/64 baseline, 29/64 after exclusion, 95% drop interval of 6.25–25 pp |

V1 and V2 are earlier synthetic formats. V3 adds dataset identity, a pixel digest, quantisation, label mode, model ID and optional bootstrap statistics. The verifier also supports V3 satellite records with land-cover labels. The five-model comparison is reproduced with the classification script. Replay checks consistency. The 32-bit FNV-1a digest cannot authenticate the author.

### Your Own Image

Choose a local PNG, JPEG or WebP of at least 80×40 pixels and at most 25 MiB. When resizing is needed, the browser uses nearest-neighbour sampling. It divides the photo into 12 columns and 16 rows and samples each region into a 20×10 strip. All 192 regions share one scene, so use this mode to explore crop behaviour.

Photos stay in the browser. Shared URLs contain experiment settings, and custom evidence stores a digest in place of photo pixels. To replay a custom record, load the original photo in **Your Own Image**, then verify the JSON in the browser. The command-line verifier has no photo input. Older custom records can differ after changes to resizing or crop boundaries. The three example records are independent of photo processing.

## Data and licence

The app includes 192 RGB patches from [EuroSAT](https://zenodo.org/records/7711810) by Helber, Bischke, Dengel and Borth, sampled from the [RGB mirror](https://huggingface.co/datasets/blanchon/EuroSAT_RGB). For visual inspection, the original 64×64 RGB patches are bundled as a lazy-loaded sprite (`assets/eurosat-64-sprite.webp`, 12×16 grid, 768×1024 px) and verified bit-for-bit against the downsampled 20×10 model inputs (192/192 exact match, max channel error 0). The [source inventory](docs/real-satellite-provenance.md) lists each filename, class, extraction step and quantisation rule.

[Code licence](LICENSE) · MIT. EuroSAT · MIT. Contains modified Copernicus Sentinel data (Sentinel-2).

## AI assistance

AI assistants were used as drafting, testing and review tools during development.
