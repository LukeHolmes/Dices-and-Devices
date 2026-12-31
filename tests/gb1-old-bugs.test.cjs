"use strict";
/**
 * Old recorded Gutterbones bugs (Luke, 31 Dec 2026: "Fix all bugs").
 * (a) The old START NEW RUN (victory) and PLAY AGAIN (bust) buttons swallowed the first Enter/Space press.
 * (b) MIRROR_RIG with Ghost in slot 1 and Echo in slot 2 does not trigger ghost_echo.
 * Uses the P0 gb1 synthetic fixtures. No seeds or run IDs; 55-59 untouched.
 */
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");

const ROOT = path.join(__dirname, "..");
const FX = path.join(__dirname, "fixtures", "gb1");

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

const sleep = (page, ms) => page.waitForTimeout(ms);
const phase = (page) => page.evaluate(() => document.getElementById("root-gutterbones")?.getAttribute("data-phase") || null);

async function newPage() {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  page.__ctx = ctx;
  return page;
}

async function openFixture(page, id, { audit }) {
  const fx = JSON.parse(fs.readFileSync(path.join(FX, id + ".json"), "utf8"));
  await page.addInitScript((st) => {
    if (sessionStorage.getItem("gb1-oldbugs-seeded")) return;
    sessionStorage.setItem("gb1-oldbugs-seeded", "1");
    for (const [k, v] of Object.entries(st)) localStorage.setItem(k, JSON.stringify(v));
  }, fx.storage || {});
  await page.goto(baseUrl + "/index.html" + (audit ? "?layoutAudit=1" : ""), { waitUntil: "domcontentloaded", timeout: 90000 });
  if (audit) {
    await page.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, { timeout: 90000 });
    await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.resumeSavedRun());
  } else {
    await sleep(page, 2500);
    const btn = page.getByRole("button", { name: /RESUME|CONTINUE/i }).first();
    if (await btn.count()) await btn.click({ force: true }).catch(() => {});
  }
  await sleep(page, 2000);
}

async function scoreHand(page) {
  const rows = page.locator("button[data-payout-row]");
  for (let t = 0; t < 30 && !(await rows.count()); t++) await sleep(page, 300);
  for (let i = 0; i < await rows.count(); i++) {
    const r = rows.nth(i);
    if (await r.isVisible().catch(() => false) && await r.isEnabled().catch(() => false)) { await r.evaluate((el) => el.click()); return true; }
  }
  return false;
}

async function advanceTo(page, target) {
  for (let t = 0; t < 80 && (await phase(page)) !== target; t++) {
    await sleep(page, 400);
    const story = page.locator('[aria-label="Story panel"]');
    if (await story.count() && await story.first().isVisible().catch(() => false)) { await page.keyboard.press("Space"); continue; }
    await page.evaluate(() => { const a = window.__GB_LAYOUT_AUDIT__; if (a && a.isScoreOverlayVisible && a.isScoreOverlayVisible() && a.scoreOverlayCanDismiss && a.scoreOverlayCanDismiss()) a.dismissScoreOverlays(); });
    const cont = page.getByRole("button", { name: /CONTINUE|DISMISS|CLOSE/i });
    for (let j = 0; j < await cont.count(); j++) if (await cont.nth(j).isVisible().catch(() => false)) { await cont.nth(j).click({ force: true }).catch(() => {}); break; }
  }
  return phase(page);
}

/** Dismiss the bust reveal gate the way a player does. gate: mouse | Enter | Space */
async function dismissRevealGate(page, gate) {
  const g = page.locator('[data-layout-key="rap-reveal-gate"]');
  for (let i = 0; i < 40 && (await g.count()); i++) {
    const txt = await g.innerText().catch(() => "");
    if (/TAP TO CONTINUE/.test(txt)) {
      if (gate === "mouse") await page.mouse.click(30, 30);
      else { await g.focus().catch(() => {}); await page.keyboard.press(gate); }
      await sleep(page, 700);
    } else await sleep(page, 400);
  }
  return !(await g.count());
}

const END = {
  bust: { id: "gb1-ordinary-loss", phase: "RAP_SHEET", sel: '[data-layout-key="rap-play-again"]' },
  victory: { id: "gb1-win", phase: "VICTORY", sel: 'button:has-text("START NEW RUN")' },
};

async function reachEnd(page, kind, { gate = "mouse" } = {}) {
  const e = END[kind];
  await openFixture(page, e.id, { audit: false });
  assert.ok(await scoreHand(page), "scored the last hand");
  assert.equal(await advanceTo(page, e.phase), e.phase, "reached " + e.phase);
  if (kind === "bust") assert.ok(await dismissRevealGate(page, gate), "reveal gate dismissed");
  await sleep(page, 4000);
  const b = page.locator(e.sel).first();
  assert.ok(await b.isVisible().catch(() => false), "end button visible");
  return b;
}

for (const kind of ["bust", "victory"]) {
  for (const key of ["Enter", "Space"]) {
    test("(a) " + kind + ": one " + key + " press on the old end button starts a new run", async () => {
      const page = await newPage();
      const b = await reachEnd(page, kind, { gate: "mouse" });
      await b.focus();
      await page.keyboard.press(key);
      await sleep(page, 1500);
      assert.equal(await phase(page), "LINEUP", kind + " " + key + ": first press leaves the end screen");
      await page.__ctx.close();
    });
  }
  test("(a) " + kind + ": one click on the old end button still starts a new run", async () => {
    const page = await newPage();
    const b = await reachEnd(page, kind, { gate: "mouse" });
    const bb = await b.boundingBox();
    await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
    await sleep(page, 1500);
    assert.equal(await phase(page), "LINEUP", kind + " click");
    await page.__ctx.close();
  });
}

test("(a) bust: keyboard-dismissed reveal gate, first Enter on PLAY AGAIN starts a new run", async () => {
  const page = await newPage();
  const b = await reachEnd(page, "bust", { gate: "Enter" });
  await b.focus();
  await page.keyboard.press("Enter");
  await sleep(page, 1500);
  assert.equal(await phase(page), "LINEUP");
  await page.__ctx.close();
});

// ---- (b) ghost_echo and MIRROR_RIG (pure rules) ----
const { createGame } = require("./helpers/game.cjs");
const { snapshot, diceWithFaces } = require("./fixtures/runs.cjs");
const FACES = { G: { faceId: "GHOST_FACE", type: "ethereal", value: 0 }, E: { faceId: "ECHO_FACE", type: "adjacent", value: 0 } };
const lane = (spec) => diceWithFaces(spec.map((s) => (typeof s === "number" ? { value: s } : FACES[s])));

function score(spec, mirror) {
  const g = createGame(snapshot());
  const R = g.api.GutterbonesRules;
  const api = g.api;
  const dice = lane(spec);
  const inv = mirror ? [{ id: "MIRROR_RIG" }] : [];
  const out = R.calculateScore("C", dice, {
    handLevels: {}, flowStreak: 0, debt: 0, inventory: inv, hardwareDisabled: false, activeBoss: null,
    CATEGORIES: api.CATEGORIES, HAND_MASTERY_TUNING: { baseLevel: 1, maxLevel: 8, chipPerLevel: 5 },
    getFlowMultiplier: api.getFlowMultiplier, getHandMasteryBonus: api.getHandMasteryBonus,
    synergyTuning: { enabled: true, chainLinkingEnabled: true, maxChainPasses: 8, maxChainBonusMultPerHand: 6 },
  });
  const fired = (out.synergyEvents || []).some((e) => (e.id || e.chainId) === "ghost_echo");
  const scoring = R.resolveDice(R.prepScoringDice(dice, inv, false).scoringDice);
  return { fired, mult: out.mult, total: out.total, resolved: scoring.resolved, destroyed: scoring.destroyed };
}

/** Chain definition: GHOST_FACE adjacent to ECHO_FACE (or an echoed die), both undestroyed, on the dice as scored
 *  (after Mirror Rig swaps slots 2 and 4). Computed independently of the chain code. */
function adjacentByDefinition(resolved, destroyed) {
  for (let i = 0; i < 5; i++) {
    if (destroyed.has(i) || resolved[i].faceId !== "GHOST_FACE") continue;
    for (const j of [i - 1, i + 1]) {
      if (j < 0 || j > 4 || destroyed.has(j)) continue;
      if (resolved[j].faceId === "ECHO_FACE" || resolved[j].isEchoed) return true;
    }
  }
  return false;
}

const CASES = [
  ["G", "E", 2, 3, 4], ["E", "G", 2, 3, 4], ["G", "E", 2, "G", 4],
  [2, "G", "E", 3, 4], [2, "E", "G", 3, 4], ["G", 2, "E", 3, 4], ["G", 2, 3, "E", 4],
  [2, 3, "G", "E", 4], [2, 3, "E", "G", 4], ["E", 2, "G", 3, 4], ["G", 2, "E", "G", 4],
];

test("(b) no MIRROR_RIG: Ghost in slot 1 next to Echo in slot 2 triggers ghost_echo, either order", () => {
  assert.equal(score(["G", "E", 2, 3, 4], false).fired, true);
  assert.equal(score(["E", "G", 2, 3, 4], false).fired, true);
});

test("(b) MIRROR_RIG: ghost_echo follows adjacency after slots 2 and 4 swap, for every Ghost/Echo layout", () => {
  for (const spec of CASES) {
    for (const mirror of [false, true]) {
      const s = score(spec, mirror);
      assert.equal(s.fired, adjacentByDefinition(s.resolved, s.destroyed), spec.join(" ") + " mirror=" + mirror);
    }
  }
});

test("(b) MIRROR_RIG: Ghost slot 1 + Echo slot 2 are not neighbours after the swap, so no ghost_echo (reverse too)", () => {
  const a = score(["G", "E", 2, 3, 4], true);
  assert.deepEqual(a.resolved.map((d) => d.faceId || String(d.value)), ["GHOST_FACE", "3", "2", "2", "4"]);
  assert.equal(a.fired, false);
  assert.equal(score(["E", "G", 2, 3, 4], true).fired, false);
  // The swap brings Echo from slot 4 next to Ghost in slot 1: that combo does trigger under MIRROR_RIG.
  assert.equal(score(["G", 2, 3, "E", 4], true).fired, true);
  assert.equal(score(["G", 2, 3, "E", 4], false).fired, false);
});
