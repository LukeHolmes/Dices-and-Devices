"use strict";
/**
 * DEF-SHOP-TOAST-ARROW-20261220 — mechanic toast must not steal hits from shop stock paging.
 */
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const http = require("node:http");
const fs = require("node:fs");
const { createGame, plain } = require("./helpers/game.cjs");
const fixtures = require("./fixtures/runs.cjs");

const ROOT = path.join(__dirname, "..");
const ARTIFACT_DIR = "/opt/cursor/artifacts";
const RUN_KEY = "gutterbones1977:run:v1";

const VIEWPORTS = [
  { label: "390x844", width: 390, height: 844 },
  { label: "1280x800", width: 1280, height: 800 },
];

function shopPaginatedRun() {
  const busy = fixtures.shopBusy();
  const extra = Array.from({ length: 10 }, (_, i) => ({
    id: `PAG_EXTRA_${i}`,
    value: 0,
    label: `EXTRA ${i}`,
    type: "modifier",
    cost: 12 + i,
    rarity: "common",
    style: "bg-[#111]",
  }));
  return { ...busy, shopItems: [...busy.shopItems, ...extra] };
}

let server;
let baseUrl;

before(async () => {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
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

async function enterShop(page) {
  const payload = plain(createGame(fixtures.snapshot()).api.normalizeSavedRun(shopPaginatedRun()));
  await page.goto(`${baseUrl}/index.html?layoutAudit=1`, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await page.evaluate(
    ({ key, data }) => {
      localStorage.setItem(
        "gutterbones1977:settings:v1",
        JSON.stringify({ pacing: "fast", tutorialCompleted: true, skippedAlleyIntro: true }),
      );
      localStorage.setItem(key, JSON.stringify(data));
    },
    { key: RUN_KEY, data: payload },
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, { timeout: 90_000 });
  await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.resumeSavedRun());
  await page.waitForSelector('[data-layout-key="shop-item-pagination"]', { timeout: 60_000 });
  await page.waitForTimeout(800);
}

async function stockLabel(page) {
  return page.evaluate(() => {
    const pag = document.querySelector('[data-layout-key="shop-item-pagination"]');
    const text = pag?.innerText || pag?.textContent || "";
    const m = text.match(/STOCK\s+\d+\/\d+/);
    return m ? m[0] : text.trim();
  });
}

async function elementFromPointOnPrev(page) {
  return page.evaluate(() => {
    const btn = document.querySelector('[data-layout-key="shop-stock-prev"]');
    if (!btn) return { ok: false, reason: "no_prev_button" };
    const r = btn.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const top = document.elementFromPoint(x, y);
    const hitPrev = top === btn || btn.contains(top);
    return {
      ok: hitPrev,
      hitTag: top?.tagName,
      hitLayoutKey: top?.getAttribute?.("data-layout-key"),
      hitAria: top?.getAttribute?.("aria-label"),
    };
  });
}

for (const vp of VIEWPORTS) {
  test(`shop toast does not block previous stock arrow @ ${vp.label}`, { timeout: 120_000 }, async () => {
    const { chromium } = require("playwright");
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
    try {
      await enterShop(page);
      const pageCount = await page.evaluate(() => {
        const pag = document.querySelector('[data-layout-key="shop-item-pagination"]');
        const text = pag?.innerText || pag?.textContent || "";
        const m = text.match(/STOCK\s+\d+\/(\d+)/);
        return m ? Number(m[1]) : 1;
      });
      assert.ok(pageCount > 1, `need paginated stock for test, pageCount=${pageCount}`);
      await page.getByRole("button", { name: "Next stock page" }).click();
      await page.waitForFunction(
        () => /STOCK\s+2\//.test(document.querySelector('[data-layout-key="shop-item-pagination"]')?.innerText || ""),
        { timeout: 5000 },
      );

      await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.openMechanicToast());
      await page.waitForSelector('[data-layout-key="mechanic-toast"]', { timeout: 5000 });
      await page.evaluate(() => {
        const row = document.querySelector('[data-layout-key="mechanic-toast"]');
        if (row) {
          row.classList.remove("pointer-events-none");
          row.classList.add("pointer-events-auto");
        }
        const stack = document.querySelector('[data-phase="SHOP"] .toast-stack-root');
        if (stack) stack.style.pointerEvents = "auto";
      });
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, `shop-toast-arrow-before-${vp.label}.png`),
      });
      await page.evaluate(() => {
        const row = document.querySelector('[data-layout-key="mechanic-toast"]');
        if (row) {
          row.classList.add("pointer-events-none");
          row.classList.remove("pointer-events-auto");
        }
        const stack = document.querySelector('[data-phase="SHOP"] .toast-stack-root');
        if (stack) stack.style.pointerEvents = "";
      });
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, `shop-toast-arrow-after-${vp.label}.png`),
      });

      const hit = await elementFromPointOnPrev(page);
      assert.ok(hit.ok, `elementFromPoint should hit prev arrow, got ${JSON.stringify(hit)}`);

      await page.getByRole("button", { name: "Previous stock page" }).click();
      await page.waitForFunction(
        () => /STOCK\s+1\//.test(document.querySelector('[data-layout-key="shop-item-pagination"]')?.innerText || ""),
        { timeout: 5000 },
      );
      const label = await stockLabel(page);
      assert.match(label, /STOCK 1\//, `tap should page stock back, saw ${label}`);
    } finally {
      await browser.close();
    }
  });
}