# Mutation checks — do the tests actually catch these bugs?

Each fault below was injected **one at a time** into a scratch copy of this
repository (never into the submitted tree), the relevant test file was run,
and the fault was reverted. The clean tree passes the full suite: **123 tests,
123 pass, 0 fail**.

| # | Deliberate fault | Relevant run | Caught by |
|---|---|---|---|
| 1 | Nearest-neighbour ties resolve to the **last** row instead of the lowest index (`d < best` → `d <= best` in `src/predict.mjs`) | `node --test tests/predict.test.mjs tests/experiment.test.mjs` → 18 tests, **3 fail** | `ties resolve to the lowest training index`; `reproduces the research run for seeds 1..3`; `known flip examples … (seed 1)` |
| 2 | A label flip mutates **shared source labels** instead of a per-run copy (flip persists into later baseline runs) | `node --test tests/experiment.test.mjs` → 12 tests, **1 fail** | `no state leaks across conditions or back to the baseline` |
| 3 | The *Unseen source images* control quietly reuses the **test sources** (`sources[128 + i]` → `sources[i]` in `src/split.mjs`) | `node --test tests/experiment.test.mjs` → 12 tests, **4 fail** | `unseen source images has an empty train/test source intersection`; `reproduces the research run…`; `test-answer secrecy in the unseen condition…`; `known flip examples…` |
| 4 | Counterfactual exclusion fails to skip `excludedIndex` (`if (k === excludedIndex) continue;` → `if (false && k === excludedIndex) continue;` in `src/audit.mjs`) | `node --test tests/audit.test.mjs` → 13 tests, **7 fail** | `80 percent overlap reference audit (seed 1)`; `excluded source is never selected…`; `predictExcluding agrees with an independent filtered nearest-neighbour search`; `predictExcluding preserves lowest original training index on ties`; `summarizeAuditBatch and formatAuditCsv…`; `100-seed counterfactual audit reproduces all six reference rows`; `runLabelRandomization 1,000-round test on seed 1 overlap80` |

Conclusion: each fault breaks at least one named test, and the clean tree
passes the full suite. The faulty copies were discarded; no mutated code is
part of this repository.
