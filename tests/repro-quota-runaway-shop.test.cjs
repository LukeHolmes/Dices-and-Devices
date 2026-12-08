"use strict";
/**
 * DEF-QUOTA-RUNAWAY-20261208 — shop "Next quota" / target compounds when
 * handleAdvanceCore (hit streets) is paired with returnToInRunShop without
 * starting the next PLAY round. Measurement-only regression (expects fix later).
 */
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");

const ROOT = path.join(__dirname, "..");
const COMMIT = (() => {
  try {
    return require("node:child_process").execSync("git rev-parse HEAD", { cwd: ROOT }).toString().trim();
  } catch {
    return "unknown";
  }
})();

/** Protected holdouts 55–59; this rid uses seed 46 * 7919. */
const REPRO_SEED_RID = 46;
const REPRO_SEED = REPRO_SEED_RID * 7919;

/** @see diagnostics/tracking/defects/DEF-QUOTA-RUNAWAY-20261208.md */
const RUN_KNOWN_DEFECT_REPROS = process.env.RUN_KNOWN_DEFECT_REPROS === "1";
const COMPOUND_REPRO_SKIP = !RUN_KNOWN_DEFECT_REPROS
  ? "Known defect repro; set RUN_KNOWN_DEFECT_REPROS=1 — see diagnostics/tracking/defects/DEF-QUOTA-RUNAWAY-20261208.md"
  : false;

let server;
let baseUrl;
let chromium;

before(async () => {
  chromium = require("playwright").chromium;
  server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
    const rel = urlPath === "/" ? "/index.html" : urlPath;
    const filePath = path.join(ROOT, rel.replace(/^\//, ""));
    if (!filePath.startsWith(ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.statusCode = 404;
      res.end("Not found");
      return;
    }
    const ext = path.extname(filePath);
    const types = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png" };
    res.setHeader("Content-Type", types[ext] || "application/octet-stream");
    fs.createReadStream(filePath).pipe(res);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

async function bootRound2Shop(page) {
  await page.goto(`${baseUrl}/index.html?e2e=1`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__GB_E2E__, { timeout: 120_000 });
  await page.waitForTimeout(300);
  await page.evaluate(() => window.__GB_E2E__.startNewRun());
  await page.waitForFunction(() => window.__GB_E2E__.getState().phase === "PLAY", { timeout: 25_000 });
  await page.evaluate(() => {
    const e = window.__GB_E2E__;
    const s = e.getState();
    e.setScore(s.target);
    e.setPlaysRemaining(0);
    e.forceRoundWin();
  });
  await page.waitForFunction(
    () => {
      const s = window.__GB_E2E__.getState();
      return s.roundClearVisible || s.phase === "SHOP" || s.phase === "GAMBLE";
    },
    { timeout: 25_000 },
  );
  await page.evaluate(() => window.__GB_E2E__.finishRoundClear());
  await page.waitForFunction(() => window.__GB_E2E__.getState().phase === "SHOP", { timeout: 25_000 });
  await page.evaluate(() => window.__GB_E2E__.selectRoute("LOCAL"));
  const st = await page.evaluate(() => window.__GB_E2E__.getState());
  assert.equal(st.phase, "SHOP");
  assert.ok(st.round >= 2, `expected job round >= 2 after first clear, got ${JSON.stringify(st)}`);
  return st;
}

function readRouteQuotaDisplay(page) {
  return page.evaluate(() => {
    const card = document.querySelector('[data-layout-key="shop-route-card"]');
    if (!card) return null;
    const m = card.innerText.match(/~([\d.eE+]+)/);
    return m ? Number(m[1]) : null;
  });
}

test("DEF-QUOTA-RUNAWAY — idle shop keeps stable Next quota display", { timeout: 120_000 }, async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  try {
    await bootRound2Shop(page);
    const q1 = await readRouteQuotaDisplay(page);
    await page.waitForTimeout(400);
    const q2 = await readRouteQuotaDisplay(page);
    assert.ok(q1 != null && q2 != null);
    assert.equal(q1, q2, `idle shop quota drifted ${q1} -> ${q2} (commit ${COMMIT})`);
    assert.ok(q1 < 500, `sanity: idle next quota should be human-scale, saw ~${q1}`);
  } finally {
    await browser.close();
  }
});

test("DEF-QUOTA-RUNAWAY — repeated hitStreets + returnToInRunShop must not compound target", {
  timeout: 120_000,
  skip: COMPOUND_REPRO_SKIP,
}, async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const compoundCycles = 8;
  try {
    const st0 = await bootRound2Shop(page);
    const targetBefore = st0.target;
    const quotaUiBefore = await readRouteQuotaDisplay(page);

    for (let i = 0; i < compoundCycles; i += 1) {
      await page.evaluate(() => window.__GB_E2E__.hitStreets());
      await page.waitForTimeout(15);
      await page.evaluate(() => {
        if (typeof window.__GB_E2E__.returnFromCarvingToShop === "function") {
          window.__GB_E2E__.returnFromCarvingToShop();
        }
      });
      await page.waitForTimeout(15);
    }

    const st1 = await page.evaluate(() => window.__GB_E2E__.getState());
    const quotaUiAfter = await readRouteQuotaDisplay(page);

    const evidence = {
      commit: COMMIT,
      repro_seed_rid: REPRO_SEED_RID,
      repro_seed: REPRO_SEED,
      compound_cycles: compoundCycles,
      target_before: targetBefore,
      target_after: st1.target,
      quota_ui_before: quotaUiBefore,
      quota_ui_after: quotaUiAfter,
      phase: st1.phase,
      round: st1.round,
    };

    assert.ok(
      st1.target <= targetBefore + 30,
      `target compounded in SHOP without a PLAY round (DEF-QUOTA-RUNAWAY): ${JSON.stringify(evidence)}`,
    );
    if (quotaUiAfter != null && quotaUiBefore != null) {
      assert.ok(
        quotaUiAfter <= quotaUiBefore + 40,
        `Next quota UI compounded: ${JSON.stringify(evidence)}`,
      );
    }
  } finally {
    await browser.close();
  }
});