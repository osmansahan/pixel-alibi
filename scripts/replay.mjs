// Replay one or more evidence files: regenerate each experiment from its
// seeds and compare every stored field.
// Usage: node scripts/replay.mjs evidence.json [more.json ...]
// Exit code 0 only when every file replays cleanly.
import { readFile } from "node:fs/promises";
import { parseEvidenceText, replayEvidence, EvidenceError } from "../src/evidence.mjs";

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error("Usage: node scripts/replay.mjs <evidence.json> [more.json ...]");
  process.exit(2);
}

let allOk = true;
for (const file of files) {
  let text;
  try {
    text = await readFile(file, "utf8");
  } catch (err) {
    console.log(`FAIL ${file} — could not read file: ${err.message}`);
    allOk = false;
    continue;
  }

  let evidence;
  try {
    evidence = parseEvidenceText(text);
  } catch (err) {
    if (err instanceof EvidenceError) {
      console.log(`FAIL ${file} — field "${err.field}": ${err.message}`);
    } else {
      console.log(`FAIL ${file} — ${err.message}`);
    }
    allOk = false;
    continue;
  }

  const outcome = replayEvidence(evidence);
  if (outcome.ok) {
    const s = outcome.summary;
    const v3Note =
      s.schemaVersion === 3 ? ` [v3 ${s.datasetMode}/${s.labelMode}/${s.modelId} digest:${s.datasetDigest}]` : "";
    const auditNote = s.auditSummary
      ? `, audit: ${s.auditSummary.baselineCorrect}→${s.auditSummary.excludedCorrect}/${s.total} excluded ` +
        `(placebo ${s.auditSummary.placeboCorrect}/${s.total}, ${s.auditSummary.changedCount} changed)`
      : "";
    const statsNote = s.statsSummary
      ? `, drop 95% CI [${s.statsSummary.dropCiLowPP}, ${s.statsSummary.dropCiHighPP}] pp`
      : "";
    console.log(
      `PASS ${file}${v3Note} — seed ${s.pixelSeed}, label round ${s.labelRound + 1}, ${s.conditionId}` +
        `${s.flippedTrainIndex === null ? "" : `, flipped train #${s.flippedTrainIndex + 1}`}: ` +
        `${s.correctCount}/${s.total} correct, ${s.sameSourceCount}/${s.total} same-source neighbours${auditNote}${statsNote}`,
    );
  } else {
    allOk = false;
    const where = outcome.index !== undefined ? ` at index ${outcome.index}` : "";
    const detail =
      outcome.message ??
      `stored ${JSON.stringify(outcome.stored)} != recomputed ${JSON.stringify(outcome.recomputed)}`;
    console.log(`FAIL ${file} — field "${outcome.field}"${where}: ${detail}`);
  }
}

process.exit(allOk ? 0 : 1);
