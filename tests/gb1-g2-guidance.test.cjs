"use strict";
// GOLD-22: Gold switches are ON by default now. These tests were written against the old Gold-off default,
// so any default-on switch the test does not name is set explicitly to 0 (Gold off, as before).
const GB22_DEFAULT_ON = ["oneMoreRun", "goldDebrief", "goldGuidance", "goldReceipt", "goldShopMatch", "goldDiscovery", "goldProgress", "goldFlavour", "goldLayoutFixes", "goldAmbient", "night"];
function gb22GoldOff(q) {
  q = q || "";
  const have = new URLSearchParams(q.startsWith("?") ? q.slice(1) : q);
  const add = GB22_DEFAULT_ON.filter(n => !have.has(n)).map(n => n + "=0");
  if (!add.length) return q;
  return q + (q === "" ? "?" : (q === "?" ? "" : "&")) + add.join("&");
}
/** GB1977 G2 — guidance and payout receipts. Synthetic fixtures only; no seeds or run IDs. */
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const RUN_KEY = "gutterbones1977:run:v1";
const ALL = "goldGuidance=1&goldReceipt=1";
const DESK = { width: 1366, height: 768 };
const VIEWS = [DESK, { width: 390, height: 844 }, { width: 844, height: 390 }];
let server, baseUrl, browser;

before(async () => {
  const types = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".css": "text/css", ".json": "application/json" };
  server = http.createServer((req, res) => {
    const u = decodeURIComponent((req.url || "/").split("?")[0]);
    const f = path.join(ROOT, (u === "/" ? "/index.html" : u).replace(/^\//, ""));
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; return res.end("nf"); }
    res.setHeader("Content-Type", types[path.extname(f)] || "application/octet-stream");
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  baseUrl = "http://127.0.0.1:" + server.address().port;
  browser = await require("playwright").chromium.launch({ headless: true });
});
after(async () => {
  if (browser) await browser.close();
  if (server) await new Promise((r) => server.close(r));
});

function pure() {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const a = html.indexOf("/* GB-G2-PURE-START */");
  const b = html.indexOf("/* GB-G2-PURE-END */");
  assert.ok(a >= 0 && b > a, "G2 presentation functions exist");
  const ctx = { URLSearchParams, WeakMap, Map, Set };
  vm.createContext(ctx);
  vm.runInContext(html.slice(a, b) + "\n;globalThis.api={gbG2Switch,gbG2Guidance,gbG2SettledLines};", ctx);
  return ctx.api;
}
const fixture = (id) => JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "gb1", id + ".json"), "utf8"));
const sleep = (p, ms) => p.waitForTimeout(ms);
const isMobile = (v) => v.width < 768 || v.height < 500;
const clean = (s) => (s || "").replace(/\s+/g, " ").trim();

test("switches: independent, on by default on every host, each with its own =0 override (GOLD-22)", () => {
  // GOLD-22 (Luke, 2 Jan 2027, "All Gold features"): goldGuidance and goldReceipt are ON by default on every
  // host, production included. Updated from the old "off by default, review hosts only" expectation.
  const g = pure();
  const on = (hostname, search, name) => g.gbG2Switch({ location: { hostname, search } }, name);
  for (const h of ["localhost", "127.0.0.1", "::1", "", "auditrelease-git-gb1-g2-guidance-team.vercel.app", "coldforge.tech", "auditrelease.vercel.app", "auditrelease-abc123.vercel.app", "x-git-y.vercel.app.example.com", "example.com"]) {
    assert.equal(on(h, "?goldGuidance=1", "goldGuidance"), true, h);
    assert.equal(on(h, "?goldReceipt=1", "goldReceipt"), true, h);
    assert.equal(on(h, "?goldGuidance=1", "goldReceipt"), true, h);
    assert.equal(on(h, "", "goldGuidance"), true, h);
    assert.equal(on(h, "", "goldReceipt"), true, h);
    assert.equal(on(h, "?goldGuidance=true", "goldGuidance"), true, h);
    assert.equal(on(h, "?goldGuidance=0", "goldGuidance"), false, h);
    assert.equal(on(h, "?goldGuidance=0", "goldReceipt"), true, h);
    assert.equal(on(h, "?goldReceipt=0", "goldReceipt"), false, h);
    assert.equal(on(h, "?goldReceipt=0", "goldGuidance"), true, h);
    assert.equal(on(h, "?goldGuidance=1&goldReceipt=1", "goldGuidance"), true, h);
    assert.equal(on(h, "?goldGuidance=1&goldReceipt=1", "goldReceipt"), true, h);
  }
  assert.equal(g.gbG2Switch(null, "goldGuidance"), false);
});

test("guidance priority: locks, coach, warnings, clear, modes, focus, last play, hint", () => {
  const { gbG2Guidance: f } = pure();
  const base = { score: 50, target: 100, hands: 3, hasRolled: true };
  assert.equal(f(base).text, "50 heat needed");
  assert.equal(f({ ...base, hasRolled: false }).text, "50 heat needed · Hit ROLL 'EM");
  assert.equal(f({ ...base, hands: 1, hasRolled: false }).text, "Last play · 50 heat needed");
  assert.equal(f({ ...base, score: NaN }).text, "Choose a payout row to score");
  for (const k of ["busy", "onboarding"]) assert.equal(f({ ...base, [k]: true, hint: true, warning: "W" }), null);
  assert.match(f({ ...base, warning: "W", hands: 1 }).text, /W/);
  assert.equal(f({ ...base, score: 100 }), null);
  assert.equal(f({ ...base, score: 120 }), null);
  assert.match(f({ ...base, mode: "SHUFFLE: tap two bones", hands: 1 }).text, /^SHUFFLE/);
  assert.equal(f({ ...base, focused: { name: "Triad", total: 66 }, hands: 1 }).text, "Triad · Hand value 66");
  assert.equal(f({ ...base, hands: 1, sniff: "SNIFF", hint: true }).text, "Last play · 50 heat needed");
  assert.equal(f({ ...base, sniff: "SNIFF", hint: true }).text, "SNIFF");
  assert.equal(f({ ...base, hint: true, best: 66 }).text, "Tap a payout row on the Matchbook to score · best hand value 66");
  assert.equal(f({ ...base, hint: true, phone: true, best: 66 }).text, "50 heat needed");
  assert.equal(f({ ...base, stashFull: true }).text, "Stash full · spend it on a program");
});

test("settled receipt separates hand value, banked heat and cash; missing data is omitted", () => {
  const { gbG2SettledLines: f } = pure();
  const join = (s) => Array.from(f(s)).join(" | ");
  assert.equal(join({ raw: 40, pending: true }), "Hand value 40 | Heat banked: pending");
  assert.equal(join({ raw: 40 }), "Hand value 40");
  const capped = join({ raw: 600, settled: true, valid: true, heat: 488, capped: true, roundHeat: 500, quota: 400, hustleCash: 3, overflowCash: 2, handEffect: -1, sideBetCash: 4 });
  assert.match(capped, /Hand value 600 \| Heat banked \+488 \| First-round heat cap applied\. \| Round heat 500 \/ 400/);
  assert.match(capped, /Hustle cash \+\$3/);
  assert.match(capped, /Overflow cash \+\$2/);
  assert.match(capped, /Hand effect cash −\$1/);
  assert.match(capped, /Side bet cash \+\$4/);
  assert.match(join({ raw: 0, settled: true, valid: false, heat: 0, roundHeat: 10, quota: 100 }), /Heat banked \+0/);
  assert.doesNotMatch(join({ raw: 12, settled: true, valid: true }), /Heat banked|undefined|NaN/);
  assert.equal(join(null), "");
});

async function open(id, opts = {}) {
  const fx = fixture(id);
  const st = fx.storage || {};
  if (opts.edit) opts.edit(st[RUN_KEY], st);
  const vp = opts.viewport || DESK;
  const mobile = isMobile(vp);
  const ctx = await browser.newContext({ viewport: vp, hasTouch: mobile, isMobile: mobile, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.__ctx = ctx;
  page.__errors = [];
  page.__mobile = mobile;
  page.on("pageerror", (e) => page.__errors.push(e.message));
  await page.addInitScript((data) => {
    if (sessionStorage.getItem("gb1g2-seeded")) return;
    sessionStorage.setItem("gb1g2-seeded", "1");
    for (const [k, v] of Object.entries(data)) localStorage.setItem(k, JSON.stringify(v));
  }, st);
  let origin = baseUrl;
  if (opts.host) {
    origin = "https://" + opts.host;
    await page.route(origin + "/**", async (route) => {
      const u = new URL(route.request().url());
      const response = await route.fetch({ url: baseUrl + u.pathname + u.search });
      await route.fulfill({ response });
    });
  }
  await page.goto(origin + (opts.gb22Defaults ? "/index.html?layoutAudit=1" + (opts.query ? "&" + opts.query : "") : gb22GoldOff("/index.html?layoutAudit=1" + (opts.query ? "&" + opts.query : ""))), { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, null, { timeout: 90000 });
  await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.resumeSavedRun());
  await sleep(page, 1500);
  for (let i = 0; i < 4; i++) {
    const story = page.locator('[aria-label="Story panel"]');
    if (!(await story.count())) break;
    await page.keyboard.press("Space");
    await sleep(page, 700);
  }
  return page;
}
async function using(id, opts, fn) {
  const p = await open(id, opts);
  try {
    await fn(p);
    assert.deepEqual(p.__errors, [], "no page errors");
  } finally { await p.__ctx.close(); }
}
const guidance = async (p) => clean(await p.evaluate(() => {
  const e = document.querySelector('[data-layout-key="gold-guidance"]');
  return e ? e.innerText : "";
}));
async function openSheet(p) {
  if (!p.__mobile) return;
  const o = p.locator('[data-layout-key="mobile-score-sheet-open"]');
  if (await o.count() && await o.first().isVisible()) { await o.first().evaluate((e) => e.click()); await sleep(p, 700); }
}
async function row(p, id = "C") {
  const desktop = p.locator('[data-layout-key="play-ledger-column"]');
  const useDesktop = await desktop.count() && await desktop.first().isVisible();
  const r = p.locator((useDesktop ? '[data-layout-key="play-ledger-column"]' : '[data-layout-key="play-mobile-score-sheet"]') + ' button[data-payout-row="' + id + '"]');
  await r.first().evaluate((e) => e.scrollIntoView({ block: "nearest" }));
  return r.first();
}
const saved = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), RUN_KEY);

test("all off: original screens, no G2 elements, styles or body gating", async () => {
  await using("gb1-saved-mid-run", {}, async (p) => {
    assert.equal(await p.locator('[data-layout-key^="gold-g2"], [data-layout-key="gold-guidance"], #gb-g2-styles').count(), 0);
    assert.equal(await p.evaluate(() => document.body.hasAttribute("data-gb-gold-debrief")), false);
    assert.match(await p.locator('[data-layout-key="play-score-hint"]').innerText(), /best preview/);
  });
});

async function checkReceipt(p, value, viewport) {
  const info = await p.evaluate(() => [...document.querySelectorAll('[data-layout-key="gold-g2-receipt"]')].map((e) => {
    const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    let clipped = false;
    for (let a = e.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
      const c = getComputedStyle(a);
      if (/(hidden|clip|auto|scroll)/.test(c.overflow + c.overflowX + c.overflowY)) clipped = true;
    }
    return { text: e.innerText, left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, visibility: s.visibility, opacity: s.opacity, pointer: s.pointerEvents, clipped, nested: !!e.closest("button") };
  }));
  assert.equal(info.length, 1, "one receipt: " + JSON.stringify(info));
  const i = info[0];
  assert.match(i.text, /Hand value \(gross\)/);
  assert.ok(i.text.includes(value), i.text + " contains " + value);
  assert.match(i.text, /Shown after scoring/);
  assert.ok(i.width > 100 && i.height > 40, JSON.stringify(i));
  assert.ok(i.left >= 0 && i.top >= 0 && i.right <= viewport.width + 1 && i.bottom <= viewport.height + 1, JSON.stringify(i));
  assert.equal(i.visibility, "visible");
  assert.ok(Number(i.opacity) > 0.9);
  assert.equal(i.pointer, "none");
  assert.equal(i.clipped, false);
  assert.equal(i.nested, false);
}

for (const viewport of VIEWS) {
  test("guidance and readable receipts at " + viewport.width + "×" + viewport.height, async () => {
    await using("gb1-late-loss", { viewport, query: ALL, edit: (r) => { r.round = 3; r.hands = 3; r.activeWager = { stake: 5, threshold: 50 }; } }, async (p) => {
      const g = await guidance(p);
      if (p.__mobile) {
        assert.equal(g, "300 heat needed");
        assert.equal(await p.locator('[data-layout-key="play-score-hint"]:visible').count(), 0);
      } else {
        assert.match(g, /Tap a payout row on the Matchbook to score · best hand value/);
      }
      const wager = clean(await p.locator('[data-layout-key="side-wager-row"]').textContent());
      assert.match(wager, /SIDE BET \$5 · need \d+\+ · win \+\$\d+ · best 15/);
      await openSheet(p);
      const r = await row(p, "C");
      const value = clean(await r.locator(".payout-heat-pill").innerText()).replace("+", "");
      if (p.__mobile) {
        // The fixed ROLL 'EM button covers lower rows on portrait phones (known G0 defect).
        await r.evaluate((e) => e.scrollIntoView({ block: "center" }));
        const cdp = await p.__ctx.newCDPSession(p);
        const b = await r.boundingBox();
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: b.x + b.width / 2, y: b.y + Math.min(b.height / 2, 10) }] });
        await sleep(p, 800);
        await checkReceipt(p, value, viewport);
        await cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
        await cdp.detach();
      } else {
        await r.hover();
        await sleep(p, 300);
        await checkReceipt(p, value, viewport);
        await p.mouse.move(5, 5);
        await p.keyboard.press("Tab");
        await r.focus();
        await sleep(p, 300);
        await checkReceipt(p, value, viewport);
        assert.match(await guidance(p), /Slop · Hand value/);
      }
      const s = await saved(p);
      if (s) assert.equal(s.hands, 3, "inspection does not score");
    });
  });
}

test("last play and independent switches", async () => {
  await using("gb1-saved-mid-run", { query: "goldGuidance=1", edit: (r) => { r.hands = 1; r.hasRolled = false; } }, async (p) => {
    assert.equal(await guidance(p), "Last play · 90 heat needed");
    assert.equal(await p.getByText("Hit ROLL 'EM to throw your bones.", { exact: true }).filter({ visible: true }).count(), 0);
  });
  await using("gb1-saved-mid-run", { query: "goldReceipt=1" }, async (p) => {
    assert.equal(await p.locator('[data-layout-key="gold-guidance"]').count(), 0);
    assert.match(await p.locator('[data-layout-key="play-score-hint"]').innerText(), /best preview/);
    assert.match(await p.locator(".matchbook-compact-head").innerText(), /HAND VALUE/i);
  });
});

test("hosted preview and production host both honour switches; =0 turns them off on production (GOLD-22)", async () => {
  // GOLD-22: production now honours the Gold switches (default on, =0 off). Updated from "production host ignores them".
  await using("gb1-saved-mid-run", { host: "auditrelease-git-gb1-g2-team.vercel.app", query: ALL }, async (p) => {
    assert.equal(await p.locator('[data-layout-key="gold-guidance"]').count(), 1);
  });
  await using("gb1-saved-mid-run", { host: "auditrelease.vercel.app", query: ALL }, async (p) => {
    assert.equal(await p.locator('[data-layout-key="gold-guidance"]').count(), 1);
    assert.match(await p.locator(".matchbook-compact-head").innerText(), /HAND VALUE/i);
  });
  await using("gb1-saved-mid-run", { host: "auditrelease.vercel.app", gb22Defaults: true }, async (p) => {
    assert.equal(await p.locator('[data-layout-key="gold-guidance"]').count(), 1, "production default on");
  });
  await using("gb1-saved-mid-run", { host: "auditrelease.vercel.app", query: "goldGuidance=0&goldReceipt=0" }, async (p) => {
    assert.equal(await p.locator('[data-layout-key="gold-guidance"]').count(), 0);
    assert.doesNotMatch(await p.locator(".matchbook-compact-head").innerText(), /HAND VALUE/i);
  });
});

async function recordSettlement(p) {
  await p.evaluate(() => {
    window.__g2Seen = [];
    const take = () => {
      for (const e of document.querySelectorAll('[data-layout-key="gold-g2-settled"]')) {
        const t = e.innerText.replace(/\s+/g, " ").trim();
        if (t && !window.__g2Seen.includes(t)) window.__g2Seen.push(t);
      }
    };
    new MutationObserver(take).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
}

test("ordinary payout: one click scores, settled overlay and log match the saved score", async () => {
  await using("gb1-saved-mid-run", { query: ALL, edit: (r) => {
    r.history = [{ id: 1, round: 2, category: "ONES", total: 7, values: [1, 2, 3, 4, 5], triggers: [], chainDepth: 0 }];
  } }, async (p) => {
    await recordSettlement(p);
    const r = await row(p, "C");
    await r.hover();
    await sleep(p, 200);
    await r.click();
    await sleep(p, 1800);
    const seen = (await p.evaluate(() => window.__g2Seen)).join(" || ");
    const s = await saved(p);
    assert.equal(s.hands, 2);
    assert.match(seen, /Hand value \d+/);
    assert.ok(seen.includes("Heat banked +" + (s.score - 60)), seen + " saved " + s.score);
    assert.ok(seen.includes("Round heat " + s.score + " / 150"), seen);
    assert.match(seen, /Hustle cash \+\$/);
    assert.doesNotMatch(JSON.stringify(s), /goldGuidance|goldReceipt|gbG2/);
    await p.evaluate(() => { const a = window.__GB_LAYOUT_AUDIT__; if (a.dismissScoreOverlays) a.dismissScoreOverlays(); });
    await sleep(p, 500);
    await p.locator('[data-layout-key="play-history-log"]').first().click();
    await sleep(p, 400);
    const log = clean(await p.locator('[data-layout-key="play-history-drawer"]').innerText());
    assert.ok(log.includes("Heat banked +" + (s.score - 60)), log);
    assert.match(log, /Hand value 7/);
  });
});

test("first-round cap and side bet are reported from settlement", async () => {
  await using("gb1-ordinary-loss", { query: "goldReceipt=1", edit: (r, st) => {
    st["gutterbones1977:meta:v1"] = fixture("gb1-advanced-unlocks").storage["gutterbones1977:meta:v1"];
    r.target = 20; r.hands = 3; r.activeWager = { stake: 5, threshold: 1 };
    for (const d of r.dice) d.value = 6;
  } }, async (p) => {
    await recordSettlement(p);
    await (await row(p, "Y")).evaluate((e) => e.click());
    for (let i = 0; i < 20; i++) {
      await sleep(p, 400);
      if ((await p.evaluate(() => window.__g2Seen)).some((t) => t.includes("heat cap"))) break;
      await p.evaluate(() => { const a = window.__GB_LAYOUT_AUDIT__; if (a.isScoreOverlayVisible && a.isScoreOverlayVisible() && a.scoreOverlayCanDismiss()) a.dismissScoreOverlays(); });
    }
    const seen = (await p.evaluate(() => window.__g2Seen)).join(" || ");
    assert.match(seen, /Heat banked \+24/);
    assert.match(seen, /First-round heat cap applied\./);
    assert.match(seen, /Side bet cash \+\$/);
  });
});

test("parity with a modifier run: inspection does not change the committed hand", async () => {
  const out = [];
  for (const query of ["", ALL]) {
    await using("gb1-saved-mid-run", { query, edit: (r) => { r.runModifierIds = ["SACRIFICE_SLOT"]; } }, async (p) => {
      for (const id of ["C", "ONES", "TWOS", "C"]) {
        const x = await row(p, id);
        if (await x.isEnabled()) { await x.hover(); await x.focus(); await sleep(p, 100); }
      }
      await (await row(p, "C")).evaluate((e) => e.click());
      await sleep(p, 2200);
      const s = await saved(p);
      out.push({ score: s.score, hands: s.hands, gold: s.gold, debt: s.debt, round: s.round, usedCats: s.usedCats, dice: s.dice.map((d) => d.value), totals: s.history.map((h) => h.total), stash: s.stash });
    });
  }
  assert.deepEqual(out[1], out[0]);
});

async function captureTransition(p) {
  await p.evaluate(() => {
    window.__g2Trans = [];
    const vis = (e) => {
      if (!e) return false;
      const r = e.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return false;
      for (let a = e; a; a = a.parentElement) {
        const s = getComputedStyle(a);
        if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) < 0.05) return false;
      }
      return true;
    };
    const tick = () => {
      const story = document.querySelector('[aria-label="Story panel"]');
      const loss = document.querySelector('[data-layout-key="loss-explanation-panel"]');
      if (story || loss) {
        let overlap = false;
        if (story && loss && vis(loss) && story.lastElementChild) {
          const a = loss.getBoundingClientRect();
          for (const b of story.lastElementChild.children) {
            const c = b.getBoundingClientRect();
            if (Math.min(a.right, c.right) - Math.max(a.left, c.left) > 1 && Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top) > 1) overlap = true;
          }
        }
        window.__g2Trans.push({ story: !!story, loss: !!loss, lossVisible: vis(loss), overlap });
      }
      if (window.__g2Trans.length < 4000) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await openSheet(p);
  await (await row(p, "C")).evaluate((e) => e.click());
  const start = Date.now();
  while (Date.now() - start < 30000) {
    await sleep(p, 350);
    const ph = await p.evaluate(() => document.getElementById("root-gutterbones")?.getAttribute("data-phase"));
    if (ph === "RAP_SHEET" || ph === "VICTORY") break;
    if (await p.locator('[aria-label="Story panel"]').count()) {
      await sleep(p, 500);
      await p.keyboard.press("Space");
      continue;
    }
    await p.evaluate(() => { const a = window.__GB_LAYOUT_AUDIT__; if (a.isScoreOverlayVisible && a.isScoreOverlayVisible() && a.scoreOverlayCanDismiss()) a.dismissScoreOverlays(); });
  }
  await sleep(p, 1800);
  return p.evaluate(() => window.__g2Trans);
}

for (const viewport of VIEWS) {
  test("debrief: bust transition does not overlap the story at " + viewport.width + "×" + viewport.height, async () => {
    await using("gb1-ordinary-loss", { viewport, query: "goldDebrief=1&oneMoreRun=1" }, async (p) => {
      assert.equal(await p.evaluate(() => document.body.getAttribute("data-gb-gold-debrief")), "1");
      const t = await captureTransition(p);
      assert.ok(t.some((x) => x.story), "story panel appeared");
      assert.ok(t.some((x) => x.loss), "loss explanation appeared");
      assert.equal(t.filter((x) => x.overlap).length, 0, "loss panel overlaps story caption");
      assert.equal(t.filter((x) => x.story && x.lossVisible).length, 0, "loss panel hidden during story");
      assert.equal(await p.evaluate(() => document.getElementById("root-gutterbones").getAttribute("data-phase")), "RAP_SHEET");
    });
  });
  test("debrief: collapsed victory fits its content at " + viewport.width + "×" + viewport.height, async () => {
    await using("gb1-win", { viewport, query: "goldDebrief=1&oneMoreRun=1" }, async (p) => {
      await captureTransition(p);
      assert.equal(await p.evaluate(() => document.getElementById("root-gutterbones").getAttribute("data-phase")), "VICTORY");
      const measure = () => p.evaluate(() => {
        const card = document.querySelector('[data-layout-key="victory-card"]');
        const body = card.querySelector(":scope > .gb-modal-body");
        const d = card.querySelector('[data-layout-key="gold-newspaper-details"]');
        const actions = card.querySelector('[data-layout-key="end-run-actions"]');
        const c = card.getBoundingClientRect(), a = actions.getBoundingClientRect(), b = body.getBoundingClientRect();
        return { gap: a.top - d.querySelector("summary").getBoundingClientRect().bottom, cardTop: c.top, cardBottom: c.bottom, actionBottom: a.bottom, actionTop: a.top, bodyBottom: b.bottom, end: d.getBoundingClientRect().bottom };
      });
      const closed = await measure();
      assert.ok(closed.gap < 90, "collapsed gap " + JSON.stringify(closed));
      assert.ok(closed.cardTop >= -1 && closed.cardBottom <= viewport.height + 1, JSON.stringify(closed));
      await p.locator('[data-layout-key="gold-newspaper-details"] > summary').evaluate((e) => e.click());
      await sleep(p, 400);
      await p.evaluate(() => { const b = document.querySelector('[data-layout-key="victory-card"] > .gb-modal-body'); b.scrollTop = b.scrollHeight; });
      await sleep(p, 300);
      const opened = await measure();
      assert.ok(opened.end <= opened.actionTop + 2, "details end above actions " + JSON.stringify(opened));
      assert.ok(opened.actionBottom <= viewport.height + 1, JSON.stringify(opened));
    });
  });
}
