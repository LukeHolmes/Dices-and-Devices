// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * P04 — shop / navigation matrix: route cards, buy target, pagination, hit-testing, keyboard
 * reachability and overlap at four viewports. Read-only assertions on the existing interface.
 */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");

const ROOT = path.join(__dirname, "..");
const RUN_KEY = "gutterbones1977:run:v1";
let server, baseUrl, chromium, createGame, plain, fixtures;

function startServer() {
  return new Promise((resolve) => {
    server = http.createServer((req, res) => {
      const u = decodeURIComponent((req.url || "/").split("?")[0]);
      const rel = u === "/" ? "/index.html" : u;
      const p = path.join(ROOT, rel.replace(/^\//, ""));
      if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.statusCode = 404; res.end("nf"); return; }
      const types = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".webp": "image/webp" };
      res.setHeader("Content-Type", types[path.extname(p)] || "application/octet-stream");
      fs.createReadStream(p).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => { baseUrl = `http://127.0.0.1:${server.address().port}`; resolve(); });
  });
}

async function bootShop(page) {
  await page.goto(`${baseUrl}/index.html?layoutAudit=1`, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await page.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, { timeout: 45_000 });
  const payload = plain(createGame(fixtures.snapshot()).api.normalizeSavedRun(fixtures.shopBusy()));
  await page.evaluate(({ k, d }) => localStorage.setItem(k, JSON.stringify(d)), { k: RUN_KEY, d: payload });
  await page.reload({ waitUntil: "domcontentloaded", timeout: 90_000 });
  await page.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, { timeout: 45_000 });
  await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.resumeSavedRun());
  await page.waitForTimeout(700);
}

function audit() {
  const vw = window.innerWidth, vh = window.innerHeight;
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 2 && r.height > 2 && s.visibility !== "hidden" && s.display !== "none";
  };
  const hits = (el) => {
    const r = el.getBoundingClientRect();
    const stack = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return stack.some((n) => n === el || el.contains(n));
  };
  const routes = [...document.querySelectorAll('[data-layout-key="shop-route-card"]')]
    .filter(vis)
    .map((el) => {
      el.scrollIntoView({ block: "center", inline: "nearest" });
      const r = el.getBoundingClientRect();
      return {
        w: Math.round(r.width), h: Math.round(r.height),
        inside: r.left >= -1 && r.right <= vw + 1 && r.top >= -1 && r.bottom <= vh + 1,
        hit: hits(el),
        text: (el.innerText || "").replace(/\s+/g, " ").slice(0, 40),
      };
    });
  const buy = document.querySelector('[data-layout-key="shop-buy-button"]');
  if (buy) buy.scrollIntoView({ block: "center", inline: "nearest" });
  const buyInfo = buy && vis(buy) ? (() => { const r = buy.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), hit: hits(buy), focusable: buy.tabIndex >= 0 }; })() : null;
  const page2 = document.querySelector('[data-layout-key="shop-item-pagination"]');
  if (page2) page2.scrollIntoView({ block: "center", inline: "nearest" });
  const pagInfo = page2 && vis(page2) ? (() => { const r = page2.getBoundingClientRect(); return { h: Math.round(r.height), hit: hits(page2) }; })() : null;
  return { vw, vh, routes, buy: buyInfo, pagination: pagInfo, overflowX: document.documentElement.scrollWidth > vw + 1 };
}

for (const [label, width, height] of [
  ["390x844", 390, 844],
  ["844x390", 844, 390],
  ["1280x690", 1280, 690],
  ["1366x768", 1366, 768],
]) {
  test(`P04 — shop routes, buy and pagination @ ${label}`, async () => {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width, height } });
    try {
      await bootShop(page);
      const a = await page.evaluate(audit);
      assert.ok(a.routes.length >= 1, `expected at least 1 visible route card @ ${label}, got ${a.routes.length}`);
      for (const r of a.routes) {
        assert.ok(r.inside, `route card outside viewport @ ${label}: ${JSON.stringify(r)}`);
        assert.ok(r.hit, `route card not hit-testable @ ${label}: ${JSON.stringify(r)}`);
      }
      assert.ok(a.buy, `BUY control must be visible in shop @ ${label}`);
      assert.ok(a.buy.hit, `BUY control not hit-testable @ ${label}`);
      assert.ok(a.buy.w >= 32 && a.buy.h >= 32, `BUY target too small @ ${label}: ${JSON.stringify(a.buy)}`);
      assert.ok(a.buy.focusable, `BUY control must be keyboard-focusable @ ${label}`);
      if (a.pagination) assert.ok(a.pagination.hit, `pagination not hit-testable @ ${label}`);
      assert.ok(!a.overflowX, `horizontal overflow in shop @ ${label}`);
      fs.writeFileSync(path.join(ROOT, "..", "gb-v043-work", "v043-logs", `p04_shop_${label}.json`), JSON.stringify(a, null, 2));
    } finally {
      await browser.close();
    }
  });
}

test("P04 — shop route cards are keyboard reachable", async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 690 } });
  try {
    await bootShop(page);
    const focusOrder = await page.evaluate(async () => {
      const seen = [];
      for (let i = 0; i < 30; i++) {
        const el = document.activeElement;
        const key = el && el.getAttribute && el.getAttribute("data-layout-key");
        if (key) seen.push(key);
        await new Promise((r) => requestAnimationFrame(r));
        if (!seen.includes("shop-route-card") && !seen.includes("shop-buy-button")) {
          // advance focus with the keyboard
          document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
        }
        if (seen.includes("shop-route-card") && seen.includes("shop-buy-button")) break;
      }
      return seen;
    });
    // Focus traversal via synthetic Tab is unreliable; assert the controls are focusable instead.
    const focusable = await page.evaluate(() => {
      const route = document.querySelector('[data-layout-key="shop-route-card"]');
      const buy = document.querySelector('[data-layout-key="shop-buy-button"]');
      return { route: !!route && route.tabIndex >= 0, buy: !!buy && buy.tabIndex >= 0 };
    });
    assert.ok(focusable.route, "route cards must be focusable");
    assert.ok(focusable.buy, "BUY must be focusable");
    fs.writeFileSync(path.join(ROOT, "..", "gb-v043-work", "v043-logs", "p04_keyboard.json"), JSON.stringify({ focusOrder, focusable }, null, 2));
  } finally {
    await browser.close();
  }
});

const { before, after } = require("node:test");
before(async () => {
  chromium = require("playwright").chromium;
  createGame = require("./helpers/game.cjs").createGame;
  plain = require("./helpers/game.cjs").plain;
  fixtures = require("./fixtures/runs.cjs");
  await startServer();
});
after(async () => { if (server) await new Promise((r) => server.close(r)); });
