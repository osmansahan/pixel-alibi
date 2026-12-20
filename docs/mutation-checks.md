# Mutation checks — do the tests actually catch these bugs?

Each fault below was injected **one at a time** into a scratch copy of this
repository (never into the submitted tree), the relevant test file was run,
and the fault was reverted. After restoring all three files, the full suite
passes again: **56 tests, 56 pass, 0 fail** (the tests added later cover UI
input rules, layout bounds, cleared-flip notices, URL state and the stricter evidence schema; the faults below
target the core modules, whose relevant run counts are unchanged).

| # | Deliberate fault | Relevant run | Caught by |
|---|---|---|---|
| 1 | Nearest-neighbour ties resolve to the **last** row instead of the lowest index (`d < best` → `d <= best` in `src/predict.mjs`) | `node --test tests/predict.test.mjs tests/experiment.test.mjs` → 18 tests, **3 fail** | `ties resolve to the lowest training index`; `reproduces the research run for seeds 1..3`; `known flip examples … (seed 1)` |
| 2 | A label flip mutates **shared source labels** instead of a per-run copy (flip persists into later baseline runs) | `node --test tests/experiment.test.mjs` → 12 tests, **1 fail** | `no state leaks across conditions or back to the baseline` |
| 3 | The *Unseen regions* control quietly reuses the **test sources** (`sources[128 + i]` → `sources[i]` in `src/split.mjs`) | `node --test tests/experiment.test.mjs` → 12 tests, **4 fail** | `unseen regions has an empty train/test source intersection`; `reproduces the research run…`; `test-answer secrecy in the unseen condition…`; `known flip examples…` |

Conclusion: each fault breaks at least one named test, and the clean tree
passes the full suite. The faulty copies were discarded; no mutated code is
part of this repository.
