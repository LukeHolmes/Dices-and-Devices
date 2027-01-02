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

const ONE_MORE_SEL = '[data-layout-key="end-run-one-more"]';

const vm = require("node:vm");

function pure() {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const a = html.indexOf("/* GB-GOLD-DEBRIEF-PURE-START */");
  const b = html.indexOf("/* GB-GOLD-DEBRIEF-PURE-END */");
  assert.ok(a >= 0 && b > a, "newspaper presentation functions exist");
  const ctx = { URLSearchParams };
  vm.createContext(ctx);
  vm.runInContext(html.slice(a, b) + "\n;globalThis.api={gbGoldView,gbGoldNewTracker,gbGoldAddHand,gbGoldBest,gbGoldRecordLines,gbGoldSwitch};", ctx);
  return ctx.api;
}
const text = (v) => [v.headline, v.operator, v.stage, v.notice, v.quota, v.best, v.bestIdentity, v.bestTie, v.contributor, ...(v.details || [])].filter(Boolean).join("\n");
const catalog = { categories: { C: { name: "Slop" }, TOK: { name: "Triad" } }, devices: { BOOKENDS: { name: "The Bookends" }, ENGINE: { name: "The Engine" } } };

test("copy: quota loss uses same-round heat and effective quota", () => {
  const g = pure();
  const v = g.gbGoldView({ reason: "quota_loss", round: 8, cleared: 7, heat: 438, quota: 455, operator: "Street Rat", totalHeat: 1250000, cut: 0, cash: 21, debt: 12 }, catalog);
  assert.equal(v.headline, "BUSTED ON JOB 8");
  assert.equal(v.stage, "Job 8 of 10 · 7 jobs cleared");
  assert.equal(v.quota, "438 of 455 heat banked · 17 short");
  assert.deepEqual(Array.from(v.details), ["Total heat banked this run · 1,250,000", "Safehouse cut · +$0", "Cash on you · $21", "Debt at end · $12"]);
  const early = g.gbGoldView({ reason: "quota_loss", round: 1, cleared: 0, heat: 0, quota: 75 }, catalog);
  assert.equal(early.stage, "Job 1 of 10 · 0 jobs cleared");
  assert.equal(early.quota, "0 of 75 heat banked · 75 short");
});

test("copy: victory, forfeit, unknown and missing data never invent a defeat", () => {
  const g = pure();
  const win = g.gbGoldView({ reason: "victory", round: 10, cleared: 10, heat: 505, quota: 480 }, catalog);
  assert.equal(win.headline, "ESCAPED AFTER JOB 10");
  assert.equal(win.quota, "Final job: 505 of 480 heat banked · 25 over quota");
  assert.equal(g.gbGoldView({ reason: "victory", round: 10, cleared: 10, heat: 480, quota: 480 }, catalog).quota, "Final job: 480 of 480 heat banked · quota met");
  const f = g.gbGoldView({ reason: "voluntary_forfeit", round: 4, cleared: 1, heat: 120, quota: 455 }, catalog);
  assert.equal(f.headline, "RUN FORFEITED ON JOB 4");
  assert.equal(f.stage, "Job 4 of 10 · 1 job cleared");
  assert.equal(f.quota, "When you left: 120 of 455 heat banked");
  assert.doesNotMatch(text(f), /BUSTED|short|ARREST|Arresting/i);
  const u = g.gbGoldView({ reason: "other", round: 8, heat: 1, quota: 9 }, catalog);
  assert.equal(u.headline, "RUN ENDED");
  assert.equal(u.stage, "Last job: Job 8");
  assert.ok(!u.quota);
  const missing = g.gbGoldView({ reason: "quota_loss", heat: NaN, quota: 10, cut: undefined, totalHeat: null }, catalog);
  assert.equal(missing.headline, "BUSTED");
  assert.doesNotMatch(text(missing), /undefined|NaN|null|—|\b0\b/);
  assert.equal(g.gbGoldView({ reason: "quota_loss", round: 11 }, catalog).stage, "Job 11");
});

test("best hand: credited value, earliest tie, one recorded contributor, restored runs", () => {
  const g = pure();
  const t = g.gbGoldNewTracker(null);
  assert.equal(g.gbGoldBest(t), null);
  g.gbGoldAddHand(t, { round: 1, category: "C", raw: 300, credited: 120, triggers: [{ name: "GOLD", value: "+$2" }, { name: "BOOKENDS", value: "+30" }, { name: "ENGINE", value: "+2x" }] });
  g.gbGoldAddHand(t, { round: 2, category: "TOK", raw: 120, credited: 120, triggers: [{ name: "ENGINE", value: "+1x" }] });
  g.gbGoldAddHand(t, { round: 2, category: "TOK", raw: 0, credited: 0, triggers: [] });
  const best = g.gbGoldBest(t);
  const v = g.gbGoldView({ reason: "quota_loss", round: 2, best }, catalog);
  assert.equal(v.best, "Best hand this run · 120 heat banked");
  assert.equal(v.bestIdentity, "Slop · Job 1");
  assert.equal(v.bestTie, "Tied for best hand this run.");
  assert.equal(v.contributor, "The Bookends triggered on that hand.");
  assert.ok(v.details.includes("Hand value 300 · heat banked 120 · capped"));
  const r = g.gbGoldNewTracker({ round: 5, runStats: { totalHeat: 400, biggestHustle: 140 }, history: [{ round: 3, category: "C", total: 140 }] });
  g.gbGoldAddHand(r, { round: 5, category: "TOK", raw: 20, credited: 20, triggers: [] });
  const rv = g.gbGoldView({ reason: "quota_loss", round: 5, best: g.gbGoldBest(r) }, catalog);
  assert.equal(rv.best, "Best hand this run · 140 heat banked");
  assert.ok(!rv.bestIdentity && !rv.contributor, "untracked restored hand is not identified");
  assert.equal(r.cleared, undefined, "cleared count is not inferred");
});

test("records: first, new, tied, lower, suppressed and daily", () => {
  const g = pure();
  const lines = (o) => Array.from(g.gbGoldRecordLines({ reliable: true, ...o }).lines);
  assert.deepEqual(lines({ previousRuns: 0, previousHeat: 0, previousRound: 0, heat: 438, round: 8 }), ["First total-heat record · 438 heat", "First job record · Job 8"]);
  assert.deepEqual(lines({ previousRuns: 2, previousHeat: 438, previousRound: 8, heat: 520, round: 9 }), ["New total-heat record · 520 heat (previous 438)", "Farthest job yet · Job 9 (previous Job 8)"]);
  assert.deepEqual(lines({ previousRuns: 2, previousHeat: 438, previousRound: 8, heat: 438, round: 8 }), ["Tied your total-heat record · 438 heat", "Tied your farthest job · Job 8"]);
  assert.deepEqual(lines({ previousRuns: 2, previousHeat: 900, previousRound: 10, heat: 438, round: 8 }), []);
  assert.deepEqual(lines({ previousRuns: 0, previousHeat: 0, previousRound: 0, heat: 0, round: undefined }), []);
  assert.deepEqual(lines({ reliable: false, previousRuns: 0, previousHeat: 0, previousRound: 0, heat: 438, round: 8 }), []);
  assert.deepEqual(lines({ excluded: true, previousRuns: 0, previousHeat: 0, previousRound: 0, heat: 438, round: 8 }), []);
  assert.deepEqual(lines({ daily: true, previousRuns: 2, previousHeat: 100, previousRound: 10, heat: 438, round: 8 }), ["New overall total-heat record · 438 heat (previous 100)"]);
});

test("switch: goldDebrief on by default on every host, goldDebrief=0 turns it off (GOLD-22)", () => {
  // GOLD-22: goldDebrief is ON by default on every host. Updated from "only local hosts with goldDebrief=1".
  const g = pure();
  for (const hostname of ["localhost", "127.0.0.1", "::1", "", "example.com", "auditrelease.vercel.app"]) {
    assert.equal(g.gbGoldSwitch({ location: { hostname, search: "?goldDebrief=1" } }), true);
    assert.equal(g.gbGoldSwitch({ location: { hostname, search: "?goldDebrief=0" } }), false);
    assert.equal(g.gbGoldSwitch({ location: { hostname, search: "" } }), true);
  }
  assert.equal(g.gbGoldSwitch({ location: { hostname: "example.com", search: "?goldDebrief=1" } }), true);
  assert.equal(g.gbGoldSwitch(null), false);
});

async function scenario(id, opts = {}) {
  const fx = fixture(id);
  const storage = fx.storage || {};
  if (opts.edit) opts.edit(storage[RUN_KEY], storage[META_KEY], storage);
  const vp = opts.viewport || { width: 1366, height: 768 };
  const mobile = vp.width < 900;
  const ctx = await browser.newContext({ viewport: vp, hasTouch: mobile, isMobile: mobile, reducedMotion: opts.reducedMotion || "no-preference" });
  const page = await ctx.newPage();
  page.__ctx = ctx;
  page.__errors = [];
  page.on("pageerror", (e) => page.__errors.push(e.message));
  await page.addInitScript(({ st, deny }) => {
    window.__goldWrites = [];
    const origSet = Storage.prototype.setItem;
    window.__goldDenyWrites = !!deny;
    Storage.prototype.setItem = function (k, v) {
      if (this === window.localStorage) {
        if (window.__goldDenyWrites && k === "gutterbones1977:meta:v1" && window.__goldArmed) throw new DOMException("denied", "QuotaExceededError");
        window.__goldWrites.push(k);
      }
      return origSet.call(this, k, v);
    };
    if (sessionStorage.getItem("gb1g1-seeded")) return;
    sessionStorage.setItem("gb1g1-seeded", "1");
    for (const [k, v] of Object.entries(st)) origSet.call(localStorage, k, JSON.stringify(v));
  }, { st: storage, deny: !!opts.denyWrites });
  let q = "?layoutAudit=1";
  if (opts.gold !== false) q += "&goldDebrief=1";
  if (opts.omr !== false) q += "&oneMoreRun=1";
  await page.goto(baseUrl + "/index.html" + gb22GoldOff(q), { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, { timeout: 90000 });
  await resume(page);
  if (opts.corruptMeta !== undefined) {
    await page.evaluate((v) => localStorage.setItem("gutterbones1977:meta:v1", v), opts.corruptMeta);
  }
  if (opts.denyWrites) await page.evaluate(() => { window.__goldArmed = true; });
  if (opts.kind === "forfeit") {
    await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.forfeitRunDemo());
  } else {
    assert.ok(await scoreHand(page, mobile), "scored a hand");
  }
  const target = opts.kind === "victory" ? "VICTORY" : "RAP_SHEET";
  assert.equal(await advanceTo(page, target), target, "reached " + target);
  if (target !== "VICTORY") assert.ok(await dismissRevealGate(page), "reveal gate dismissed");
  await sleep(page, 3000);
  return page;
}

const INFO = () => {
  const q = (s) => document.querySelector(s);
  const card = q('[data-layout-key="rap-sheet"]') || q('[data-layout-key="victory-card"]');
  const paper = q('[data-layout-key="gold-newspaper"]');
  const box = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
  const parse = (c) => (c.match(/[\d.]+/g) || []).map(Number);
  const lum = (c) => { const a = c.slice(0, 3).map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }); return .2126*a[0] + .7152*a[1] + .0722*a[2]; };
  const contrast = (el) => {
    let bg = null;
    for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c.length >= 3 && (c.length < 4 || c[3] > .99)) { bg = c; break; } }
    if (!bg) return null;
    let op = 1;
    for (let e = el; e; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
    const fg0 = parse(getComputedStyle(el).color);
    const fg = fg0.slice(0, 3).map((v, i) => v * op + bg[i] * (1 - op));
    const a = lum(fg), b = lum(bg);
    return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
  };
  const body = card && card.querySelector(":scope > .gb-modal-body");
  const actions = [...document.querySelectorAll('[data-layout-key="end-run-actions"] button, [data-layout-key="rap-sheet-footer"] > button, [data-layout-key="victory-card"] > button')]
    .filter((b) => b.getClientRects().length);
  const nested = body ? [...body.querySelectorAll("*")].filter((el) => {
    const cs = getComputedStyle(el);
    return el.getClientRects().length && /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1;
  }).map((el) => el.getAttribute("data-layout-key") || el.className) : [];
  const contrasts = [];
  if (paper) {
    for (const el of paper.querySelectorAll("*")) {
      if (!el.getClientRects().length || el.closest(".gold-original-art") || el.closest("svg")) continue;
      const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim();
      if (!own) continue;
      contrasts.push({ text: own.slice(0, 60), ratio: contrast(el), size: parseFloat(getComputedStyle(el).fontSize) });
    }
  }
  return {
    phase: q("#root-gutterbones")?.getAttribute("data-phase"),
    paper: !!paper,
    edition: paper?.getAttribute("data-edition"),
    text: paper ? paper.textContent.replace(/\s+/g, " ").trim() : "",
    visible: paper ? paper.innerText : "",
    headline: q('[data-layout-key="gold-newspaper-headline"]')?.textContent || null,
    first: q(".gold-outcome")?.textContent.replace(/\s+/g, " ").trim() || "",
    firstBox: box(q(".gold-outcome")),
    milestones: [...document.querySelectorAll('[data-layout-key="gold-newspaper-milestones"]')].map((e) => e.textContent),
    background: card ? getComputedStyle(card).backgroundColor : null,
    card: box(card),
    zoom: card ? getComputedStyle(card).zoom : null,
    settled: card?.getAttribute("data-rap-sheet-settled"),
    detailsOpen: q('[data-layout-key="gold-newspaper-details"]')?.open ?? null,
    body: body ? { ...box(body), overflowY: getComputedStyle(body).overflowY, scrollHeight: body.scrollHeight, clientHeight: body.clientHeight, scrollWidth: body.scrollWidth, clientWidth: body.clientWidth } : null,
    nested,
    actions: actions.map((b) => ({ text: b.textContent.trim(), disabled: b.disabled, ...box(b) })),
    active: document.activeElement?.getAttribute("data-layout-key") || document.activeElement?.tagName,
    docWidth: document.documentElement.scrollWidth,
    contrasts,
  };
};

async function withPage(id, opts, fn) {
  let page;
  try {
    page = await scenario(id, opts);
    await fn(page);
    assert.deepEqual(page.__errors, [], "no page errors");
  } finally {
    if (page) await page.__ctx.close();
  }
}
const info = (page) => page.evaluate(INFO);
const openDetails = async (page) => {
  const s = page.locator('[data-layout-key="gold-newspaper-details"] > summary');
  await s.click({ force: true });
  await sleep(page, 300);
};

test("switch off: bust and victory keep the P1 screens", async () => {
  await withPage("gb1-ordinary-loss", { gold: false }, async (p) => {
    const i = await info(p);
    assert.equal(i.paper, false);
    assert.match(await p.locator('[data-layout-key="rap-sheet"]').innerText(), /N\.Y\.P\.D\. Arrest Record/i);
    assert.deepEqual(i.actions.map((a) => a.text), ["ONE MORE RUN", "CHANGE OPERATOR"]);
  });
  await withPage("gb1-win", { gold: false, omr: false, kind: "victory" }, async (p) => {
    const i = await info(p);
    assert.equal(i.paper, false);
    assert.deepEqual(i.actions.map((a) => a.text), ["START NEW RUN"]);
  });
});

test("early bust: figures match settlement; interaction writes nothing; ONE MORE RUN clears paper", async () => {
  await withPage("gb1-ordinary-loss", {}, async (p) => {
    const i = await info(p);
    assert.equal(i.paper, true);
    assert.equal(i.edition, "dark");
    assert.match(i.text, /THE MIDNIGHT EXTRA/);
    assert.equal(i.headline, "BUSTED ON JOB 1");
    assert.match(i.first, /Job 1 of 10 · 0 jobs cleared/);
    const m = i.first.match(/([\d,]+) of ([\d,]+) heat banked · ([\d,]+) short/);
    assert.ok(m, i.first);
    const n = (s) => Number(s.replace(/,/g, ""));
    assert.equal(n(m[2]) - n(m[1]), n(m[3]));
    const meta = JSON.parse((await storageDump(p))[META_KEY]);
    assert.equal(meta.totalRuns, 5);
    assert.match(i.text, new RegExp("Total heat banked this run · " + m[1]));
    assert.equal(i.detailsOpen, false);
    const beforeStore = await storageDump(p);
    await openDetails(p);
    assert.equal((await info(p)).detailsOpen, true);
    await p.setViewportSize({ width: 1280, height: 720 });
    await sleep(p, 500);
    assert.deepEqual(await storageDump(p), beforeStore, "opening details and resizing write nothing");
    await p.locator(ONE_MORE_SEL).waitFor({ state: "visible" });
    await p.waitForFunction((s) => !document.querySelector(s).disabled, ONE_MORE_SEL);
    await realClick(p, ONE_MORE_SEL);
    assert.ok((await waitPlayable(p)) >= 0, "fresh contract is playable");
    assert.equal(await p.locator('[data-layout-key="gold-newspaper"]').count(), 0);
    const afterMeta = JSON.parse((await storageDump(p))[META_KEY]);
    assert.equal(afterMeta.totalRuns, meta.totalRuns, "settlement happens once");
  });
});

test("late boss bust with P1 off keeps original button and restored best hand value", async () => {
  await withPage("gb1-late-loss", { omr: false }, async (p) => {
    const i = await info(p);
    assert.equal(i.headline, "BUSTED ON JOB 9");
    assert.match(i.first, /\d[\d,]* of 420 heat banked · [\d,]+ short/);
    assert.doesNotMatch(i.first, /jobs? cleared/);
    assert.doesNotMatch(i.text, /Arresting Unit|STREET GOONS|Apprehended/);
    assert.deepEqual(i.actions.map((a) => a.text), ["PLAY AGAIN"]);
    assert.match(i.text, /Best hand this run · [\d,]+ heat banked/);
  });
});

test("victory edition is light and keeps the original artwork in details", async () => {
  await withPage("gb1-win", { kind: "victory", edit: (r, m) => { r.runStats.roundsCleared = 9; m.bestHeat = 10; m.bestRoundReached = 10; } }, async (p) => {
    const i = await info(p);
    assert.equal(i.edition, "light");
    assert.equal(i.background, "rgb(232, 230, 225)");
    assert.equal(i.headline, "ESCAPED AFTER JOB 10");
    assert.match(i.text, /VICTORY EDITION/);
    assert.match(i.first, /Job 10 of 10 · 10 jobs cleared/);
    assert.match(i.first, /Final job: [\d,]+ of [\d,]+ heat banked · (quota met|[\d,]+ over quota)/);
    assert.doesNotMatch(i.first, /BUSTED|short/);
    assert.equal(i.milestones.length, 1);
    assert.match(i.milestones[0], /New total-heat record/);
    assert.match(i.milestones[0], /Tied your farthest job · Job 10/);
    assert.match(i.text, /GREYHOUND - ONE WAY/);
    assert.deepEqual(i.actions.map((a) => a.text), ["ONE MORE RUN", "CHANGE OPERATOR"]);
    assert.equal(i.active, "gold-newspaper-headline");
  });
});

test("forfeit without valid hands", async () => {
  await withPage("gb1-saved-mid-run", { kind: "forfeit", edit: (r) => { r.round = 1; } }, async (p) => {
    const i = await info(p);
    assert.equal(i.headline, "RUN FORFEITED ON JOB 1");
    assert.match(i.first, /You left this run/);
    assert.doesNotMatch(i.text, /BUSTED|INCARCERATED|Best hand this run/);
    assert.match(i.text, /No paid hands logged/);
  });
});

test("first record and unlock notice share one milestone strip", async () => {
  await withPage("gb1-ordinary-loss", { edit: (r, m) => { m.totalRuns = 0; m.bestHeat = 0; m.bestRoundReached = 0; m.completedRuns = 0; } }, async (p) => {
    const i = await info(p);
    assert.equal(i.milestones.length, 1);
    assert.match(i.milestones[0], /First total-heat record/);
    assert.match(i.milestones[0], /First job record · Job 1/);
  });
  await withPage("gb1-ordinary-loss", { edit: (r, m) => { m.totalRuns = 1; } }, async (p) => {
    const i = await info(p);
    assert.equal(i.milestones.length, 1, JSON.stringify(i));
    assert.match(i.milestones[0], /Quad \(FOK\) unlocked/);
    assert.equal(await p.locator('[data-layout-key="unlock-toast"]:visible').count(), 0);
  });
});


test("capped round-1 hand separates hand value and credited heat after forfeit", async () => {
  const fx = fixture("gb1-ordinary-loss");
  fx.storage[RUN_KEY].target = 20;
  fx.storage[RUN_KEY].hands = 3;
  for (const d of fx.storage[RUN_KEY].dice || []) d.value = 6;
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const p = await ctx.newPage();
  try {
    await p.addInitScript((st) => { for (const [k, v] of Object.entries(st)) localStorage.setItem(k, JSON.stringify(v)); }, fx.storage);
    await p.goto(baseUrl + "/index.html" + gb22GoldOff("?layoutAudit=1&goldDebrief=1&oneMoreRun=1"), { waitUntil: "domcontentloaded", timeout: 90000 });
    await p.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, { timeout: 90000 });
    await resume(p);
    assert.ok(await scoreHand(p, false));
    await sleep(p, 5000);
    // A capped first-round hand clears the quota; end the run through the existing forfeit hook if still in a run.
    await p.evaluate(() => window.__GB_LAYOUT_AUDIT__.forfeitRunDemo());
    if ((await phase(p)) !== "RAP_SHEET") { await sleep(p, 3000); await p.evaluate(() => window.__GB_LAYOUT_AUDIT__.forfeitRunDemo()); }
    assert.equal(await advanceTo(p, "RAP_SHEET"), "RAP_SHEET");
    await dismissRevealGate(p);
    await sleep(p, 2500);
    const i = await info(p);
    assert.equal(i.paper, true);
    assert.match(i.text, /Hand value [\d,]+ · heat banked 24 · capped/);
  } finally { await ctx.close(); }
});

for (const [label, opts] of [
  ["malformed profile", { corruptMeta: "{bad json" }],
  ["failed storage write", { denyWrites: true }],
]) {
  test(label + ": no record claim, newspaper still usable", async () => {
    await withPage("gb1-ordinary-loss", { ...opts, edit: (r, m) => { m.bestHeat = 1; } }, async (p) => {
      const i = await info(p);
      assert.equal(i.paper, true);
      assert.doesNotMatch(i.text, /total-heat record|Farthest job yet|First job record|Tied your farthest/);
      assert.deepEqual(i.actions.map((a) => a.text), ["ONE MORE RUN", "CHANGE OPERATOR"]);
    });
  });
}

test("unsettled demo end screens keep the existing screen; Safehouse has no newspaper", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const p = await ctx.newPage();
  try {
    await openFixture(p, "gb1-returning-player");
    await p.goto(baseUrl + "/index.html" + gb22GoldOff("?layoutAudit=1&goldDebrief=1&oneMoreRun=1"), { waitUntil: "domcontentloaded" });
    await p.waitForFunction(() => window.__GB_LAYOUT_AUDIT__);
    await p.evaluate(() => window.__GB_LAYOUT_AUDIT__.openRapSheetDemo());
    await sleep(p, 1500);
    if (await p.locator('[data-layout-key="rap-sheet"]').count()) {
      assert.equal(await p.locator('[data-layout-key="gold-newspaper"]').count(), 0);
    }
    await p.evaluate(() => window.__GB_LAYOUT_AUDIT__.openSafehouseDemo());
    await sleep(p, 1000);
    assert.equal(await p.locator('[data-layout-key="gold-newspaper"]').count(), 0);
    assert.equal(await p.locator('[data-layout-key="end-run-actions"]').count(), 0);
  } finally { await ctx.close(); }
});

const VIEWPORTS = [[1366, 768], [390, 844], [844, 390]];
for (const [width, height] of VIEWPORTS) {
  for (const kind of ["bust", "victory"]) {
    test("layout " + kind + " " + width + "x" + height + ": first facts, one scroller, contrast and actions", async () => {
      await withPage(kind === "victory" ? "gb1-win" : "gb1-late-loss", {
        kind, viewport: { width, height }, reducedMotion: width === 390 ? "reduce" : "no-preference",
        edit: (r) => { r.runStats.totalHeat = 1250000; r.runStats.roundsCleared = r.round - 1; }
      }, async (p) => {
        let i = await info(p);
        assert.equal(i.paper, true);
        assert.equal(i.firstBox !== null, true);
        const firstActionTop = Math.min(...i.actions.map((a) => a.top));
        assert.ok(i.actions.length === 2, JSON.stringify(i.actions));
        for (const a of i.actions) {
          assert.ok(a.width >= 43.5 && a.height >= 43.5, JSON.stringify(a));
          assert.ok(a.top >= 0 && a.bottom <= height + 1 && a.left >= 0 && a.right <= width + 1, "action in viewport " + JSON.stringify(a));
          assert.equal(a.disabled, false, "action enabled " + JSON.stringify(i.card));
        }
        assert.ok(i.firstBox.top >= 0 && i.firstBox.bottom <= firstActionTop + 1, "outcome visible above actions: " + JSON.stringify({ first: i.firstBox, firstActionTop }));
        assert.equal(Number(i.zoom || 1), 1, "newspaper is not shrunk");
        if (kind === "bust") assert.equal(i.settled, "1");
        await openDetails(p);
        i = await info(p);
        assert.equal(i.detailsOpen, true);
        assert.deepEqual(i.nested, [], "no nested vertical scroll");
        assert.match(i.body.overflowY, /auto|scroll/);
        assert.ok(i.body.scrollWidth <= i.body.clientWidth + 1, "no horizontal overflow " + JSON.stringify(i.body));
        assert.ok(i.docWidth <= width + 1, "document has no horizontal overflow");
        assert.match(i.text, /1,250,0\d\d|1,25\d,\d\d\d/);
        const low = i.contrasts.filter((c) => c.ratio !== null && c.ratio < 4.5);
        assert.deepEqual(low, [], "informational text contrast");
        const last = await p.evaluate(() => {
          const card = document.querySelector('[data-layout-key="rap-sheet"], [data-layout-key="victory-card"]');
          const body = card.querySelector(":scope > .gb-modal-body");
          body.scrollTop = body.scrollHeight;
          const d = body.querySelector('[data-layout-key="gold-newspaper-details"]');
          return { bottom: d.getBoundingClientRect().bottom, bodyBottom: body.getBoundingClientRect().bottom };
        });
        assert.ok(last.bottom <= last.bodyBottom + 2, "end of details reachable " + JSON.stringify(last));
        assert.ok(last.bottom <= firstActionTop + 2, "end of details above actions " + JSON.stringify({ last, firstActionTop }));
      });
    });
  }
}

test("parity: identical payout with debrief off and on settles the same game state", async () => {
  const results = [];
  for (const gold of [false, true]) {
    await withPage("gb1-late-loss", { gold }, async (p) => {
      const d = await storageDump(p);
      const m = JSON.parse(d[META_KEY]);
      results.push({ meta: m, run: d[RUN_KEY] || null, keys: Object.keys(d).sort() });
    });
  }
  assert.deepEqual(results[1], results[0]);
});
