#!/usr/bin/env node
// Repeatable 3-browser (Chromium, Firefox, WebKit) end-to-end integration test.
// Keeps the repository zero-dependency: resolves `playwright-core` via
// PLAYWRIGHT_MODULE_PATH (pointing at a package.json or module) or standard Node lookup.
//
// Usage:
//   node scripts/browser-e2e.mjs
//   node scripts/browser-e2e.mjs --url=https://osmansahan.github.io/pixel-alibi/

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

const urlArg = process.argv.find((a) => a.startsWith("--url="));
const externalUrl = urlArg ? urlArg.slice("--url=".length) : null;
const browsersArg = process.argv.find((a) => a.startsWith("--browsers="));
const BROWSERS = browsersArg
  ? browsersArg.slice("--browsers=".length).split(",").filter(Boolean)
  : ["chromium", "firefox", "webkit"];

function loadPlaywright() {
  const customPath = process.env.PLAYWRIGHT_MODULE_PATH;
  if (customPath) {
    const req = createRequire(path.resolve(customPath));
    return req("playwright-core");
  }
  const req = createRequire(import.meta.url);
  return req("playwright-core");
}

function startLocalServer(port) {
  return new Promise((resolve, reject) => {
    const srv = spawn(process.execPath, ["scripts/serve.mjs"], {
      cwd: REPO_ROOT,
      env: { ...process.env, PORT: String(port) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stderr = "";
    srv.stderr.on("data", (d) => {
      stderr += d.toString();
    });
    srv.on("error", reject);
    srv.on("exit", (code) => {
      if (code !== null && code !== 0) {
        reject(new Error(`Local server exited with code ${code}: ${stderr}`));
      }
    });
    srv.stdout.once("data", () => {
      resolve({ srv, baseUrl: `http://127.0.0.1:${port}/` });
    });
  });
}

async function waitHydrated(page) {
  await page.waitForFunction(() => {
    const el = document.getElementById("statAccuracy");
    return el && el.textContent && el.textContent.includes("%");
  });
}

async function runBrowserSuite(pw, name, baseUrl) {
  let browser;
  const errors = [];
  const failedReqs = [];
  const attachListeners = (page) => {
    page.on("pageerror", (e) => errors.push(`PAGEERROR: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(`CONSOLE: ${m.text()}`);
    });
    page.on("response", (r) => {
      if (r.status() >= 400) failedReqs.push(`${r.status()} ${r.url()}`);
    });
  };

  try {
    browser = await pw[name].launch({ timeout: 20000 });
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      reducedMotion: "reduce",
      acceptDownloads: true,
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    attachListeners(page);

    const openAuditEvidence = async () => {
      await page.click('[data-stage="audit"]');
      const open = await page.evaluate(() => document.getElementById("evidenceProtocolDetails").open);
      if (!open) await page.click("#evidenceProtocolDetails > summary");
    };

    // 1-6. Open app, step to Tile #2, Remove leakage, Inspect details (#59), reload, open in new tab
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await waitHydrated(page);
    await page.click("#focusNextBtn");
    await page.click("#toggleLeakageFlowBtn");
    await page.waitForTimeout(160);
    assert.equal(await page.textContent("#statAccuracy"), "54.69%");
    assert.equal(await page.textContent("#statSameSource"), "0 / 64");
    assert.equal(await page.textContent("#focusTrainTitle"), "Crop #59");
    assert.match(page.url(), /exclude=1/);

    await page.click("#focusInspectBtn");
    await page.waitForTimeout(150);
    assert.match(
      await page.textContent("#inspectorTitle"),
      /Tile #2 — after removing leakage, the model copied train #59/,
    );
    assert.equal(await page.textContent("#trainChip"), "NEW NEIGHBOUR");
    assert.match(page.url(), /test=2/);
    assert.match(page.url(), /stage=investigate/);
    assert.match(page.url(), /exclude=1/);

    // 7-8. Reload and verify #59 persists
    const sharedUrl = page.url();
    await page.reload({ waitUntil: "networkidle" });
    await waitHydrated(page);
    assert.match(
      await page.textContent("#inspectorTitle"),
      /Tile #2 — after removing leakage, the model copied train #59/,
    );
    assert.equal(await page.textContent("#trainChip"), "NEW NEIGHBOUR");

    // 9-10. Open shared URL in a brand-new tab and verify exact same state
    const secondTab = await ctx.newPage();
    secondTab.setDefaultTimeout(15000);
    attachListeners(secondTab);
    await secondTab.goto(sharedUrl, { waitUntil: "networkidle" });
    await waitHydrated(secondTab);
    assert.match(
      await secondTab.textContent("#inspectorTitle"),
      /Tile #2 — after removing leakage, the model copied train #59/,
    );
    assert.equal(await secondTab.textContent("#trainChip"), "NEW NEIGHBOUR");
    await secondTab.close();

    // 11-13. Export audit JSON, verify contents, re-upload and check 64 -> 35 + View baseline / View exclusion
    await openAuditEvidence();
    const summaryExcl = await page.textContent("#evidenceSummaryBox");
    assert.match(summaryExcl, /54\.69% \(35\/64\)/);
    assert.equal(await page.textContent("#exportBtn"), "Export audit evidence (.json)");

    const [exclDl] = await Promise.all([page.waitForEvent("download"), page.click("#exportBtn")]);
    assert.match(exclDl.suggestedFilename(), /-excluded\.json$/);
    const exclPath = await exclDl.path();
    const exclRecord = JSON.parse(fs.readFileSync(exclPath, "utf8"));
    assert.equal(exclRecord.correctCount, 64);
    assert.equal(exclRecord.flippedTrainIndex, null);
    assert.equal(exclRecord.audit.baselineCorrect, 64);
    assert.equal(exclRecord.audit.excludedCorrect, 35);
    assert.equal(exclRecord.audit.placeboCorrect, 64);
    assert.equal(exclRecord.audit.changedCount, 29);

    await page.setInputFiles("#importInput", exclPath);
    await page.waitForTimeout(220);
    const importText = await page.textContent("#importResult");
    assert.match(importText, /Verification passed/);
    assert.match(importText, /64→35\/64 excluded/);
    await page.click('#importResult button:has-text("View baseline")');
    await page.waitForTimeout(120);
    assert.equal(page.url().includes("exclude=1"), false);
    await page.click('[data-stage="experiment"]');
    assert.equal(await page.textContent("#statAccuracy"), "100%");

    await openAuditEvidence();
    await page.setInputFiles("#importInput", exclPath);
    await page.waitForTimeout(220);
    await page.click('#importResult button:has-text("View exclusion")');
    await page.waitForTimeout(120);
    assert.match(page.url(), /exclude=1/);
    await page.click('[data-stage="experiment"]');
    assert.equal(await page.textContent("#statAccuracy"), "54.69%");

    // 14-15. Restore baseline -> Inspect shows #66
    await page.click("#focusInspectBtn");
    await page.click("#inspectorRestoreBtn");
    await page.waitForTimeout(140);
    assert.match(await page.textContent("#inspectorTitle"), /Tile #1 — the model copied train #65/);
    await page.click('[data-stage="experiment"]');
    await page.click("#focusNextBtn");
    await page.click("#focusInspectBtn");
    assert.match(await page.textContent("#inspectorTitle"), /Tile #2 — the model copied train #66/);

    // 16. Paused-flip + exclusion export consistency + Restore resumes flip + Reload ?flip=65&exclude=1
    await page.goto(`${baseUrl}?stage=experiment&flip=65`, { waitUntil: "networkidle" });
    await waitHydrated(page);
    assert.equal(await page.textContent("#statAccuracy"), "98.44%");
    assert.match(await page.textContent("#heroScoreLine"), /98\.44% accuracy \(1 flip applied\)/);
    assert.match(await page.textContent("#flowScoreReadout"), /Flipped \(train #65\): 98\.44%/);
    assert.match(await page.textContent("#focusTrainMeta"), /label 0 \(flipped by you\)/);
    await page.click("#toggleLeakageFlowBtn");
    await page.waitForTimeout(150);
    assert.equal(await page.textContent("#statAccuracy"), "54.69%");
    assert.match(await page.textContent("#heroScoreLine"), /100% accuracy/);
    assert.match(await page.textContent("#heroQuestion"), /paused/);
    assert.match(await page.textContent("#statState"), /Same-source exclusion active.*paused/);
    assert.match(await page.textContent("#flowScoreReadout"), /Leakage removed: 54\.69%.*paused/);
    assert.match(page.url(), /flip=65/);
    assert.match(page.url(), /exclude=1/);

    await openAuditEvidence();
    assert.equal(await page.evaluate(() => document.getElementById("evidenceFlipPausedNote").hidden), false);
    assert.match(await page.textContent("#evidenceFlipPausedNote"), /paused/i);
    const [pausedDl] = await Promise.all([page.waitForEvent("download"), page.click("#exportBtn")]);
    assert.match(pausedDl.suggestedFilename(), /-excluded\.json$/);
    const pausedRecord = JSON.parse(fs.readFileSync(await pausedDl.path(), "utf8"));
    assert.equal(pausedRecord.correctCount, 64);
    assert.equal(pausedRecord.flippedTrainIndex, null);
    assert.equal(pausedRecord.audit.excludedCorrect, 35);

    // Reload ?flip=65&exclude=1&stage=experiment, then click Restore baseline -> flip #65 resumes!
    await page.goto(`${baseUrl}?flip=65&exclude=1&stage=experiment`, { waitUntil: "networkidle" });
    await waitHydrated(page);
    assert.equal(await page.textContent("#statAccuracy"), "54.69%");
    assert.match(await page.textContent("#heroScoreLine"), /100% accuracy/);
    assert.match(await page.textContent("#heroQuestion"), /paused/);
    await page.click("#toggleLeakageFlowBtn");
    await page.waitForTimeout(150);
    assert.equal(await page.textContent("#statAccuracy"), "98.44%");
    assert.match(await page.textContent("#heroScoreLine"), /98\.44% accuracy \(1 flip applied\)/);
    assert.match(await page.textContent("#flowScoreReadout"), /Flipped \(train #65\): 98\.44%/);
    assert.match(await page.textContent("#focusTrainMeta"), /label 0 \(flipped by you\)/);
    assert.equal(page.url().includes("exclude=1"), false);
    assert.match(page.url(), /flip=65/);

    // Export resumed flipped run -> -flip65.json (63/64, audit: null)
    await openAuditEvidence();
    const [flipDl] = await Promise.all([page.waitForEvent("download"), page.click("#exportBtn")]);
    assert.match(flipDl.suggestedFilename(), /-flip65\.json$/);
    const flipPath = await flipDl.path();
    const flipRecord = JSON.parse(fs.readFileSync(flipPath, "utf8"));
    assert.equal(flipRecord.correctCount, 63);
    assert.equal(flipRecord.flippedTrainIndex, 64);
    assert.equal(flipRecord.audit, null);

    // Importing flipped evidence while exclusion is active on same seed/condition clears exclusion cleanly
    await page.click('[data-stage="experiment"]');
    await page.click("#toggleLeakageFlowBtn");
    await page.waitForTimeout(120);
    assert.match(page.url(), /exclude=1/);
    await openAuditEvidence();
    await page.setInputFiles("#importInput", flipPath);
    await page.waitForTimeout(220);
    await page.click('#importResult button:has-text("Load this verified experiment")');
    await page.waitForTimeout(140);
    assert.equal(page.url().includes("exclude=1"), false);
    await page.click('[data-stage="experiment"]');
    assert.equal(await page.textContent("#statAccuracy"), "98.44%");

    // 17. Edge cases: dataset/overlap switch clears exclusion, unseen exclusion, custom empty mode, flow param, invalid query
    await page.click("#toggleLeakageFlowBtn");
    await page.waitForTimeout(120);
    await page.selectOption("#expOverlapSelect", "unseen");
    await page.waitForTimeout(120);
    assert.equal(page.url().includes("exclude=1"), false);
    await page.click("#toggleLeakageFlowBtn");
    await page.waitForTimeout(120);
    assert.match(await page.textContent("#flowTakeaway"), /disjoint/i);
    assert.equal(await page.textContent("#focusTrainRole"), "TRAIN");

    await page.selectOption("#expDatasetSelect", "custom");
    await page.waitForTimeout(120);
    assert.equal(page.url().includes("exclude=1"), false);
    await openAuditEvidence();
    assert.equal(await page.evaluate(() => document.getElementById("exportBtn").disabled), true);

    await page.goto(`${baseUrl}?mode=satellite&condition=overlap0&exclude=1&flow=overview&stage=experiment`, { waitUntil: "networkidle" });
    await waitHydrated(page);
    assert.equal(await page.evaluate(() => document.getElementById("flowOverviewWrap").hidden), false);
    assert.equal(await page.textContent("#statAccuracy"), "45.31%");

    await page.goto(`${baseUrl}?exclude=abc&flow=invalid`, { waitUntil: "networkidle" });
    await waitHydrated(page);
    assert.equal(await page.textContent("#statAccuracy"), "100%");

    // 17b. Regression checks for exclusion outcome descriptions
    await page.goto(`${baseUrl}?mode=satellite&round=6&condition=overlap0&stage=experiment&exclude=1`, { waitUntil: "networkidle" });
    await waitHydrated(page);
    assert.equal(await page.textContent("#statAccuracy"), "40.63%");
    assert.equal(
      await page.textContent("#flowTakeaway"),
      "14 nearest neighbours changed, resulting in 9 different predictions. Accuracy dropped from 54.69% to 40.63% (−14.06 pp), moving further from the 50% chance level in this round.",
    );

    await page.goto(`${baseUrl}?seed=2&condition=overlap0&stage=experiment&exclude=1`, { waitUntil: "networkidle" });
    await waitHydrated(page);
    assert.equal(await page.textContent("#statAccuracy"), "50%");
    assert.equal(
      await page.textContent("#flowTakeaway"),
      "1 nearest neighbour changed, but all predicted labels remained the same. Accuracy stayed at 50%.",
    );

    await page.goto(`${baseUrl}?seed=4&condition=overlap0&stage=experiment&exclude=1`, { waitUntil: "networkidle" });
    await waitHydrated(page);
    const s4Text = await page.textContent("#flowTakeaway");
    assert.match(s4Text, /^No nearest neighbour changed after exclusion, so all predictions remained the same\. Accuracy stayed at /);
    assert.equal(/disjoint/i.test(s4Text), false);

    // 18. Methodology hash & Evidence study=none reload checks + viewport overflow matrix
    await page.goto(`${baseUrl}?stage=methodology#method-04`, { waitUntil: "networkidle" });
    await waitHydrated(page);
    await page.click('[data-stage="audit"]');
    await page.waitForTimeout(100);
    assert.equal(page.url().includes("#method-04"), false);
    await page.reload({ waitUntil: "networkidle" });
    await waitHydrated(page);
    const activeAudit = await page.evaluate(() =>
      [...document.querySelectorAll("[data-workspace]")].filter((s) => !s.hidden).map((s) => s.dataset.workspace),
    );
    assert.deepEqual(activeAudit, ["audit"]);

    await page.click('[data-stage="evidence"]');
    await page.click("#studyRandomLabels > summary");
    await page.waitForTimeout(140);
    assert.match(page.url(), /study=none/);
    await page.reload({ waitUntil: "networkidle" });
    await waitHydrated(page);
    assert.equal(
      await page.evaluate(() => document.querySelectorAll("[data-study][open]").length),
      0,
    );

    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 820 });
      for (const tab of ["experiment", "evidence", "audit", "methodology"]) {
        await page.click(`[data-stage="${tab}"]`);
        await page.waitForTimeout(70);
        const ov = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert.ok(ov <= 0, `${name} overflow at ${width}px on ${tab}: ${ov}`);
      }
    }

    assert.deepEqual(errors, [], `${name} runtime errors: ${JSON.stringify(errors)}`);
    assert.deepEqual(failedReqs, [], `${name} failed network requests: ${JSON.stringify(failedReqs)}`);
    await ctx.close();
    return { browser: name, ok: true };
  } finally {
    if (browser) await browser.close();
  }
}

async function main() {
  const pw = loadPlaywright();
  let serverHandle = null;
  let baseUrl = externalUrl;
  if (!baseUrl) {
    serverHandle = await startLocalServer(4699);
    baseUrl = serverHandle.baseUrl;
  }
  try {
    const results = await Promise.all(BROWSERS.map((b) => runBrowserSuite(pw, b, baseUrl)));
    console.log(JSON.stringify({ target: baseUrl, results }, null, 2));
    console.log("BROWSER_E2E_PASSED");
  } finally {
    if (serverHandle) serverHandle.srv.kill();
  }
}

main().catch((err) => {
  console.error("BROWSER_E2E_FAILED:", err);
  process.exit(1);
});
