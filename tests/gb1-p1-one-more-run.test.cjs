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
/**
 * GB1977 Phase 1 P1 — ONE MORE RUN (T-20261230-GB1-03).
 * New test file. Uses the P0 gb1 synthetic fixtures (copied from gb1/p0-baseline). No seeds or run IDs.
 * Switch: local host + ?oneMoreRun=1. Real pointer/touch input is used (mouse.click / touchscreen.tap at the
 * centre) because the victory card's infinite sway keeps Playwright's stability wait from settling.
 */
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");

const ROOT = path.join(__dirname, "..");
const FX = path.join(__dirname, "fixtures", "gb1");
const RUN_KEY = "gutterbones1977:run:v1";
const META_KEY = "gutterbones1977:meta:v1";
const OMR_FIELD = "gbOneMoreRunSelection";
const OUT = process.env.GB1_P1_EVIDENCE || "";

let server, baseUrl, chromium, browser;

before(async () => {
  chromium = require("playwright").chromium;
  const types = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".css": "text/css", ".json": "application/json", ".ico": "image/x-icon" };
  server = http.createServer((req, res) => {
    const u = decodeURIComponent((req.url || "/").split("?")[0]);
    const f = path.join(ROOT, (u === "/" ? "/index.html" : u).replace(/^\//, ""));
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; return res.end("nf"); }
    res.setHeader("Content-Type", types[path.extname(f)] || "application/octet-stream");
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  baseUrl = "http://127.0.0.1:" + server.address().port;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  if (browser) await browser.close();
  if (server) await new Promise((r) => server.close(r));
});

const fixture = (id) => JSON.parse(fs.readFileSync(path.join(FX, id + ".json"), "utf8"));
const phase = (page) => page.evaluate(() => document.getElementById("root-gutterbones")?.getAttribute("data-phase") || null);
const sleep = (page, ms) => page.waitForTimeout(ms);

async function openFixture(page, id, { on = true, extraQuery = "" } = {}) {
  const fx = fixture(id);
  await page.addInitScript((st) => {
    if (sessionStorage.getItem("gb1p1-seeded")) return;
    sessionStorage.setItem("gb1p1-seeded", "1");
    for (const [k, v] of Object.entries(st)) localStorage.setItem(k, JSON.stringify(v));
  }, fx.storage || {});
  const q = "?layoutAudit=1" + (on ? "&oneMoreRun=1" : "") + extraQuery;
  await page.goto(baseUrl + "/index.html" + gb22GoldOff(q), { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, { timeout: 90000 });
  return fx;
}

async function resume(page) {
  await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.resumeSavedRun());
  await sleep(page, 1800);
}

async function scoreHand(page, mobile) {
  if (mobile) {
    const o = page.locator('[data-layout-key="mobile-score-sheet-open"]');
    if (await o.count() && await o.first().isVisible().catch(() => false)) { await o.first().click({ force: true }); await sleep(page, 700); }
  }
  const rows = page.locator("button[data-payout-row]");
  const n = await rows.count();
  const cand = [];
  for (let i = 0; i < n; i++) {
    const r = rows.nth(i);
    if (await r.isVisible().catch(() => false) && await r.isEnabled().catch(() => false)) cand.push({ i, id: await r.getAttribute("data-payout-row") });
  }
  if (!cand.length) return false;
  const pref = ["C", "ONES", "TWOS", "Y", "FOK", "TOK", "SIXES"];
  let pick = null;
  for (const id of pref) { pick = cand.find((c) => c.id === id); if (pick) break; }
  if (!pick) pick = cand[0];
  await rows.nth(pick.i).evaluate((el) => el.click());
  return true;
}

async function advanceTo(page, target, maxMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    if ((await phase(page)) === target) break;
    await sleep(page, 400);
    const story = page.locator('[aria-label="Story panel"]');
    if (await story.count() && await story.first().isVisible().catch(() => false)) { await page.keyboard.press("Space"); await sleep(page, 600); continue; }
    await page.evaluate(() => { const a = window.__GB_LAYOUT_AUDIT__; if (a.isScoreOverlayVisible && a.isScoreOverlayVisible() && a.scoreOverlayCanDismiss && a.scoreOverlayCanDismiss()) a.dismissScoreOverlays(); });
  }
  return phase(page);
}

async function dismissRevealGate(page) {
  const gate = page.locator('[data-layout-key="rap-reveal-gate"]');
  for (let i = 0; i < 30; i++) {
    if (!(await gate.count())) return true;
    const txt = await gate.innerText().catch(() => "");
    if (/TAP TO CONTINUE/.test(txt)) { await page.mouse.click(30, 30); await sleep(page, 700); }
    else await sleep(page, 400);
  }
  return !(await gate.count());
}

/** Reach a settled end screen from a fixture. kind: bust | victory */
async function reachEnd(page, id, kind, mobile = false) {
  await openFixture(page, id, { on: page.__omrOn !== false });
  await resume(page);
  assert.ok(await scoreHand(page, mobile), "scored the last hand");
  const target = kind === "victory" ? "VICTORY" : "RAP_SHEET";
  assert.equal(await advanceTo(page, target), target, "reached " + target);
  if (kind !== "victory") assert.ok(await dismissRevealGate(page), "reveal gate dismissed");
  await sleep(page, 3500);
}

async function centre(page, selector) {
  const loc = page.locator(selector).first();
  const bb = await loc.boundingBox();
  assert.ok(bb, "visible " + selector);
  return { x: bb.x + bb.width / 2, y: bb.y + bb.height / 2, bb };
}

async function realClick(page, selector) {
  const c = await centre(page, selector);
  await page.mouse.click(c.x, c.y);
}

async function realTap(page, selector) {
  const c = await centre(page, selector);
  await page.touchscreen.tap(c.x, c.y);
}

async function waitPhase(page, want, ms = 15000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if ((await phase(page)) === want) return true;
    await sleep(page, 150);
  }
  return false;
}

async function waitPlayable(page, ms = 20000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    const ok = await page.evaluate(() => {
      const root = document.getElementById("root-gutterbones");
      if (root?.getAttribute("data-phase") !== "PLAY") return false;
      if (document.querySelector('[aria-label="Story panel"]')) return false;
      return [...document.querySelectorAll("button")].some((b) => /ROLL/i.test(b.innerText) && b.getClientRects().length && !b.disabled);
    });
    if (ok) return Date.now() - start;
    await sleep(page, 50);
  }
  return -1;
}

const storageDump = (page) => page.evaluate(() => {
  const out = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); out[k] = localStorage.getItem(k); }
  return out;
});

function runSnapshot(dump) {
  if (!dump[RUN_KEY]) return null;
  const r = JSON.parse(dump[RUN_KEY]);
  const dice = (r.dice || []).map((d) => ({ faces: (d.faces || []).map((f) => f.id + ":" + f.value), faceId: d.faceId || null }));
  return {
    phase: r.phase, personaId: r.personaId, round: r.round, target: r.target, score: r.score,
    hands: r.hands, discards: r.discards, gold: r.gold, debt: r.debt, stash: r.stash,
    insaneContract: !!r.insaneContract, inventory: (r.inventory || []).map((i) => i.id),
    consumables: (r.consumables || []).map((i) => i.id), dice,
    history: (r.history || []).length, usedCats: r.usedCats || [],
    routeModifiers: r.routeModifiers || {}, synergyState: r.synergyState || null,
    runModifierIds: r.runModifierIds || [], activeBossId: r.activeBossId || null,
    selectedShopPathId: r.selectedShopPathId || null, activeWager: r.activeWager || null,
    pillRunBonus: r.pillRunBonus || 0, tutorialActive: !!r.tutorialActive,
  };
}

async function newPage(opts = {}) {
  const mobile = !!opts.mobile;
  const ctx = await browser.newContext({ viewport: opts.viewport || (mobile ? { width: 390, height: 844 } : { width: 1366, height: 768 }), hasTouch: mobile, isMobile: mobile });
  const page = await ctx.newPage();
  page.__omrOn = opts.on !== false;
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.__errors = errors;
  page.__ctx = ctx;
  return page;
}

const ONE_MORE = '[data-layout-key="end-run-one-more"]';

test("switch off: end screens unchanged and no one-more-run storage write", async () => {
  const page = await newPage({ on: false });
  await reachEnd(page, "gb1-ordinary-loss", "bust");
  const info = await page.evaluate(() => ({
    attr: document.getElementById("root-gutterbones").hasAttribute("data-gb-one-more-run"),
    oneMore: document.querySelectorAll('[data-layout-key="end-run-one-more"]').length,
    group: document.querySelectorAll('[data-layout-key="end-run-actions"]').length,
    playAgain: document.querySelector('[data-layout-key="rap-play-again"]')?.textContent.trim(),
  }));
  assert.equal(info.attr, false);
  assert.equal(info.oneMore, 0);
  assert.equal(info.group, 0);
  assert.equal(info.playAgain, "PLAY AGAIN");
  const dump = await storageDump(page);
  assert.equal(JSON.parse(dump[META_KEY] || "{}")[OMR_FIELD], undefined, "no storage write with switch off");
  await page.__ctx.close();
});

test("switch off: victory keeps START NEW RUN", async () => {
  const page = await newPage({ on: false });
  await reachEnd(page, "gb1-win", "victory");
  const info = await page.evaluate(() => ({
    oneMore: document.querySelectorAll('[data-layout-key="end-run-one-more"]').length,
    labels: [...document.querySelectorAll('[data-layout-key="victory-card"] button')].map((b) => b.textContent.trim()),
  }));
  assert.equal(info.oneMore, 0);
  assert.deepEqual(info.labels, ["START NEW RUN"]);
  await page.__ctx.close();
});

for (const [id, label] of [["gb1-ordinary-loss", "ordinary bust"], ["gb1-late-loss", "late bust"]]) {
  test("switch on: " + label + " shows ONE MORE RUN and CHANGE OPERATOR", async () => {
    const page = await newPage();
    await reachEnd(page, id, "bust");
    const info = await page.evaluate(() => ({
      attr: document.getElementById("root-gutterbones").getAttribute("data-gb-one-more-run"),
      labels: [...document.querySelectorAll('[data-layout-key="end-run-actions"] button')].map((b) => b.textContent.trim()),
      disabled: document.querySelector('[data-layout-key="end-run-one-more"]')?.disabled,
      settled: document.querySelector('[data-layout-key="rap-sheet"]')?.getAttribute("data-rap-sheet-settled"),
    }));
    assert.equal(info.attr, "1");
    assert.deepEqual(info.labels, ["ONE MORE RUN", "CHANGE OPERATOR"]);
    assert.equal(info.disabled, false, "enabled once settled: " + JSON.stringify(info));
    assert.deepEqual(page.__errors, []);
    await page.__ctx.close();
  });
}

test("switch on: victory shows the pair and keeps the victory screen", async () => {
  const page = await newPage();
  await reachEnd(page, "gb1-win", "victory");
  const labels = await page.evaluate(() => [...document.querySelectorAll('[data-layout-key="end-run-actions"] button')].map((b) => b.textContent.trim()));
  assert.deepEqual(labels, ["ONE MORE RUN", "CHANGE OPERATOR"]);
  assert.equal(await phase(page), "VICTORY", "no auto-restart");
  await page.__ctx.close();
});

test("CHANGE OPERATOR keeps the Lineup route", async () => {
  const page = await newPage();
  await reachEnd(page, "gb1-ordinary-loss", "bust");
  await realClick(page, '[data-layout-key="rap-play-again"]');
  assert.ok(await waitPhase(page, "LINEUP"), "went to Lineup");
  await page.__ctx.close();
});

test("fresh-state comparison: ONE MORE RUN matches a normal Lineup start", async () => {
  // A: bust -> ONE MORE RUN
  const a = await newPage();
  await reachEnd(a, "gb1-ordinary-loss", "bust");
  const metaBeforeA = JSON.parse((await storageDump(a))[META_KEY]);
  await realClick(a, ONE_MORE);
  assert.ok(await waitPhase(a, "PLAY") || (await phase(a)) !== "RAP_SHEET", "left the bust screen");
  assert.ok((await waitPlayable(a)) >= 0, "A reached a usable table");
  await sleep(a, 800);
  const dumpA = await storageDump(a);
  const snapA = runSnapshot(dumpA);
  const metaA = JSON.parse(dumpA[META_KEY]);

  // B: same bust -> CHANGE OPERATOR -> Lineup -> START
  const b = await newPage();
  await reachEnd(b, "gb1-ordinary-loss", "bust");
  await realClick(b, '[data-layout-key="rap-play-again"]');
  assert.ok(await waitPhase(b, "LINEUP"));
  await sleep(b, 800);
  await realClick(b, '[data-layout-key="lineup-start"]');
  assert.ok((await waitPlayable(b)) >= 0, "B reached a usable table");
  await sleep(b, 800);
  const dumpB = await storageDump(b);
  const snapB = runSnapshot(dumpB);
  const metaB = JSON.parse(dumpB[META_KEY]);

  assert.ok(snapA && snapB, "both runs saved");
  assert.deepEqual(snapA, snapB);
  assert.equal(snapA.round, 1);
  assert.equal(metaA.totalRuns, metaBeforeA.totalRuns, "starting a run does not bank again");
  assert.deepEqual(metaA, metaB, "meta (permanent progression) identical");
  await a.__ctx.close();
  await b.__ctx.close();
});

test("permanent bonuses survive ONE MORE RUN (advanced unlocks)", async () => {
  const page = await newPage();
  // advanced unlocks fixture has no run; start from returning profile is not a loss. Use ordinary loss run with advanced meta.
  const adv = fixture("gb1-advanced-unlocks");
  const loss = fixture("gb1-ordinary-loss");
  const storage = { ...loss.storage, [META_KEY]: adv.storage[META_KEY] };
  await page.addInitScript((st) => { for (const [k, v] of Object.entries(st)) localStorage.setItem(k, JSON.stringify(v)); }, storage);
  await page.goto(baseUrl + "/index.html" + gb22GoldOff("?layoutAudit=1&oneMoreRun=1"), { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__GB_LAYOUT_AUDIT__);
  await resume(page);
  assert.ok(await scoreHand(page, false));
  assert.equal(await advanceTo(page, "RAP_SHEET"), "RAP_SHEET");
  assert.ok(await dismissRevealGate(page));
  await sleep(page, 3500);
  const before = JSON.parse((await storageDump(page))[META_KEY]);
  await realClick(page, ONE_MORE);
  assert.ok((await waitPlayable(page)) >= 0);
  await sleep(page, 800);
  const dump = await storageDump(page);
  const after = JSON.parse(dump[META_KEY]);
  assert.deepEqual(after.purchasedUpgradeIds, before.purchasedUpgradeIds);
  assert.deepEqual(after.unlockedPersonaIds, before.unlockedPersonaIds);
  const snap = runSnapshot(dump);
  // fixer-network perk grants a blueprint at run start when purchased
  if ((before.purchasedUpgradeIds || []).includes("fixer-network")) {
    const raw = JSON.parse(dump[RUN_KEY]);
    assert.ok((raw.blueprints || []).length >= 1, "fixer-network blueprint granted");
  }
  assert.equal(snap.round, 1);
  await page.__ctx.close();
});

test("duplicate activation: double click, double tap and Enter start exactly one run", async () => {
  for (const mode of ["dblclick", "tap", "enter"]) {
    const mobile = mode === "tap";
    const page = await newPage({ mobile });
    await reachEnd(page, "gb1-ordinary-loss", "bust", mobile);
    await page.evaluate(() => {
      window.__starts = 0;
      const prev = window.gutterbonesTrack;
      window.gutterbonesTrack = function (name, ...rest) { if (name === "run_start") window.__starts++; if (typeof prev === "function") return prev.call(this, name, ...rest); };
    });
    const c = await centre(page, ONE_MORE);
    if (mode === "dblclick") { await page.mouse.click(c.x, c.y); await page.mouse.click(c.x, c.y); await page.mouse.click(c.x, c.y); }
    if (mode === "tap") { await page.touchscreen.tap(c.x, c.y); await page.touchscreen.tap(c.x, c.y); }
    if (mode === "enter") {
      await page.locator(ONE_MORE).focus();
      await page.keyboard.down("Enter"); await page.keyboard.down("Enter"); await page.keyboard.down("Enter"); await page.keyboard.up("Enter");
    }
    assert.ok((await waitPlayable(page)) >= 0, mode + ": reached table");
    await sleep(page, 1500);
    const starts = await page.evaluate(() => window.__starts);
    assert.equal(starts, 1, mode + ": exactly one run_start");
    const rolled = await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.getPlayLocks?.().hasRolled ?? null);
    const snap = runSnapshot(await storageDump(page));
    assert.equal(snap.round, 1);
    assert.equal(snap.history, 0);
    if (rolled !== null) assert.equal(rolled, false, mode + ": new hand not rolled by the same gesture");
    await page.__ctx.close();
  }
});

test("keyboard, pointer and touch paths each start one fresh run", async () => {
  const cases = [
    { name: "mouse", mobile: false, act: (p) => realClick(p, ONE_MORE) },
    { name: "touch", mobile: true, act: (p) => realTap(p, ONE_MORE) },
    { name: "Enter", mobile: false, act: async (p) => { await p.locator(ONE_MORE).focus(); await p.keyboard.press("Enter"); } },
    { name: "Space", mobile: false, act: async (p) => { await p.locator(ONE_MORE).focus(); await p.keyboard.press("Space"); } },
  ];
  for (const c of cases) {
    const page = await newPage({ mobile: c.mobile });
    await reachEnd(page, "gb1-ordinary-loss", "bust", c.mobile);
    await c.act(page);
    assert.ok((await waitPlayable(page)) >= 0, c.name + ": usable table");
    const snap = runSnapshot(await storageDump(page));
    assert.equal(snap.round, 1, c.name);
    assert.equal(snap.personaId, "STREET_RAT", c.name);
    await page.__ctx.close();
  }
});

test("reload after settlement and after restart: no duplicate banking, lost run not resurrected", async () => {
  const page = await newPage();
  await reachEnd(page, "gb1-ordinary-loss", "bust");
  const settled = await storageDump(page);
  const metaSettled = JSON.parse(settled[META_KEY]);
  assert.equal(settled[RUN_KEY], undefined, "lost run cleared at settlement");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__GB_LAYOUT_AUDIT__);
  await sleep(page, 1500);
  let dump = await storageDump(page);
  assert.equal(dump[RUN_KEY], undefined, "reload does not resurrect the lost run");
  assert.deepEqual(JSON.parse(dump[META_KEY]), metaSettled, "reload does not bank again");
  assert.ok(JSON.parse(dump[META_KEY])[OMR_FIELD], "last selection persisted in meta while switch on");
  const stored = JSON.parse(dump[META_KEY])[OMR_FIELD];
  assert.equal(stored.personaId, "STREET_RAT");

  await page.__ctx.close();
});

test("reload after restart keeps the new run and does not bank again", async () => {
  const page = await newPage();
  await reachEnd(page, "gb1-ordinary-loss", "bust");
  await realClick(page, ONE_MORE);
  assert.ok((await waitPlayable(page)) >= 0);
  await sleep(page, 800);
  const beforeReload = runSnapshot(await storageDump(page));
  const metaAfterStart = JSON.parse((await storageDump(page))[META_KEY]);
  assert.ok(beforeReload, "new run saved");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__GB_LAYOUT_AUDIT__);
  await sleep(page, 1200);
  await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.resumeSavedRun());
  await sleep(page, 1500);
  const dump = await storageDump(page);
  assert.deepEqual(runSnapshot(dump), beforeReload, "new run survives reload unchanged");
  assert.deepEqual(JSON.parse(dump[META_KEY]), metaAfterStart, "no duplicate banking after restart reload");
  await page.__ctx.close();
});

async function reachEndAgain(page) {
  // After a reload the player is on TITLE/LINEUP. Start a normal contract from the Lineup, then lose it.
  if ((await phase(page)) === "TITLE") {
    await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.openLineup && window.__GB_LAYOUT_AUDIT__.openLineup());
    await sleep(page, 1200);
  }
  assert.equal(await phase(page), "LINEUP", "on Lineup after reload");
  await realClick(page, '[data-layout-key="lineup-start"]');
  assert.ok((await waitPlayable(page)) >= 0, "started from Lineup");
  // play until bust: roll, score first enabled row, repeat
  for (let step = 0; step < 40; step++) {
    const ph = await phase(page);
    if (ph === "RAP_SHEET") break;
    const story = page.locator('[aria-label="Story panel"]');
    if (await story.count() && await story.first().isVisible().catch(() => false)) { await page.keyboard.press("Space"); await sleep(page, 600); continue; }
    if (ph === "PLAY") {
      const rolled = await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.getPlayLocks?.().hasRolled ?? null);
      if (!rolled) {
        const roll = page.getByRole("button", { name: /ROLL/i }).first();
        if (await roll.isVisible().catch(() => false) && await roll.isEnabled().catch(() => false)) { const bb = await roll.boundingBox(); await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); }
        await sleep(page, 1500);
        continue;
      }
      if (await scoreHand(page, false)) { await sleep(page, 1500); continue; }
    }
    await page.evaluate(() => { const a = window.__GB_LAYOUT_AUDIT__; if (a.isScoreOverlayVisible && a.isScoreOverlayVisible() && a.scoreOverlayCanDismiss && a.scoreOverlayCanDismiss()) a.dismissScoreOverlays(); });
    if (ph === "SHOP") {
      // leave shop via its advance control if present
      const adv = page.getByRole("button", { name: /HIT THE STREETS|NEXT|LEAVE/i }).first();
      if (await adv.isVisible().catch(() => false)) { const bb = await adv.boundingBox(); await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); }
    }
    await sleep(page, 700);
  }
  assert.equal(await phase(page), "RAP_SHEET", "lost the run");
  assert.ok(await dismissRevealGate(page));
  await sleep(page, 3500);
}

test("voluntary forfeit offers ONE MORE RUN", async () => {
  const page = await newPage();
  await openFixture(page, "gb1-saved-mid-run");
  await resume(page);
  await sleep(page, 1000);
  const ok = await page.evaluate(() => { const a = window.__GB_LAYOUT_AUDIT__; if (a.forfeitRunDemo) { a.forfeitRunDemo(); return true; } if (window.__GB_E2E__?.forceForfeitRun) { window.__GB_E2E__.forceForfeitRun(); return true; } return false; });
  assert.ok(ok, "forfeit hook available");
  assert.equal(await advanceTo(page, "RAP_SHEET"), "RAP_SHEET");
  await sleep(page, 3000);
  const labels = await page.evaluate(() => [...document.querySelectorAll('[data-layout-key="end-run-actions"] button')].map((b) => b.textContent.trim()));
  assert.deepEqual(labels, ["ONE MORE RUN", "CHANGE OPERATOR"]);
  await page.__ctx.close();
});

test("Safehouse never shows the pair", async () => {
  const page = await newPage();
  await reachEnd(page, "gb1-ordinary-loss", "bust");
  await realClick(page, '[data-layout-key="rap-play-again"]');
  assert.ok(await waitPhase(page, "LINEUP"));
  await sleep(page, 600);
  await realClick(page, '[data-layout-key="lineup-safehouse"]');
  assert.ok(await waitPhase(page, "SAFEHOUSE"));
  await sleep(page, 800);
  const n = await page.evaluate(() => document.querySelectorAll('[data-layout-key="end-run-one-more"]').length);
  assert.equal(n, 0);
  await page.__ctx.close();
});

test("timing: eligible click to usable table, ONE MORE RUN vs normal Lineup path", async () => {
  const samples = { oneMore: [], normal: [] };
  for (let i = 0; i < 3; i++) {
    const a = await newPage();
    await reachEnd(a, "gb1-ordinary-loss", "bust");
    let t0 = Date.now();
    await realClick(a, ONE_MORE);
    const ta = await waitPlayable(a);
    samples.oneMore.push(ta < 0 ? -1 : Date.now() - t0);
    await a.__ctx.close();

    const b = await newPage();
    await reachEnd(b, "gb1-ordinary-loss", "bust");
    await realClick(b, '[data-layout-key="rap-play-again"]');
    await waitPhase(b, "LINEUP");
    await sleep(b, 800);
    t0 = Date.now();
    await realClick(b, '[data-layout-key="lineup-start"]');
    const tb = await waitPlayable(b);
    samples.normal.push(tb < 0 ? -1 : Date.now() - t0);
    await b.__ctx.close();
  }
  console.log("TIMING " + JSON.stringify(samples));
  assert.ok(samples.oneMore.every((v) => v > 0) && samples.normal.every((v) => v > 0));
});
