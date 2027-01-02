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
  await page.goto(baseUrl + "/index.html" + gb22GoldOff(audit ? "?layoutAudit=1" : ""), { waitUntil: "domcontentloaded", timeout: 90000 });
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

function score(spec, mirror, extra = {}) {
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
    ...extra,
  });
  const fired = (out.synergyEvents || []).some((e) => (e.id || e.chainId) === "ghost_echo");
  const scoring = R.resolveDice(R.prepScoringDice(dice, inv, false).scoringDice);
  return { fired, mult: out.mult, total: out.total, resolved: scoring.resolved, destroyed: scoring.destroyed, out };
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

// ---- ghostEchoPreSwap: Luke-approved experiment, off by default ----
// Full serialized scoring results captured from the build before ghostEchoPreSwap (1c08b60).
const BEFORE_GHOST_ECHO_PRE_SWAP = {
  "G E 2 3 4 | none": {"chips":9,"mult":6,"total":54,"sha256":"691670a106b8dbcdfbba025da5a2b4811af1079cdbdc88bf03eb85c245a1b22f"},
  "G E 2 3 4 | mirror": {"chips":11,"mult":3,"total":33,"sha256":"ae65fe1656b6184d4b5338cdb91e334a18620eace2729e0d8aa54b505e6a99ed"},
  "E G 2 3 4 | none": {"chips":9,"mult":4,"total":36,"sha256":"3c8e7b49a6f3579f3941f61b4f895376b7b998d2c8693ac231b286cdc664d8e1"},
  "E G 2 3 4 | mirror": {"chips":9,"mult":3,"total":27,"sha256":"ab3e90154fee3b7494501450936baac67e0d537f8363ab72b52509e9fb6385ba"},
  "G E 2 G 4 | none": {"chips":6,"mult":8,"total":48,"sha256":"4ee4f51a19fcbba6c764b4fb5d7bcaade2babbe84a7b67a6d3657b02c2c86281"},
  "G E 2 G 4 | mirror": {"chips":8,"mult":6,"total":48,"sha256":"45b289801b359fe4945c5c3d1c5e5636b6a9b6489122b48c8c45d7e7c3f73711"},
  "2 G E 3 4 | none": {"chips":9,"mult":6,"total":54,"sha256":"691670a106b8dbcdfbba025da5a2b4811af1079cdbdc88bf03eb85c245a1b22f"},
  "2 G E 3 4 | mirror": {"chips":12,"mult":4,"total":48,"sha256":"3d64837ec075a18ecd173f92ef3a5287ada6c3250c0cc1b147d0e3da1e0bbd3d"},
  "2 E G 3 4 | none": {"chips":11,"mult":4,"total":44,"sha256":"08104f56f46c64751b31b4c92ab622ef44a4992813be2b16c5cfe0ca9653db80"},
  "2 E G 3 4 | mirror": {"chips":9,"mult":6,"total":54,"sha256":"691670a106b8dbcdfbba025da5a2b4811af1079cdbdc88bf03eb85c245a1b22f"},
  "G 2 E 3 4 | none": {"chips":11,"mult":3,"total":33,"sha256":"ae65fe1656b6184d4b5338cdb91e334a18620eace2729e0d8aa54b505e6a99ed"},
  "G 2 E 3 4 | mirror": {"chips":12,"mult":3,"total":36,"sha256":"63ebcde5c80d4583182c7ddbadf9e5eef21a92cfc8657013c027e92b00e8428e"},
  "G 2 3 E 4 | none": {"chips":12,"mult":3,"total":36,"sha256":"63ebcde5c80d4583182c7ddbadf9e5eef21a92cfc8657013c027e92b00e8428e"},
  "G 2 3 E 4 | mirror": {"chips":9,"mult":6,"total":54,"sha256":"691670a106b8dbcdfbba025da5a2b4811af1079cdbdc88bf03eb85c245a1b22f"},
  "2 3 G E 4 | none": {"chips":9,"mult":6,"total":54,"sha256":"691670a106b8dbcdfbba025da5a2b4811af1079cdbdc88bf03eb85c245a1b22f"},
  "2 3 G E 4 | mirror": {"chips":11,"mult":4,"total":44,"sha256":"08104f56f46c64751b31b4c92ab622ef44a4992813be2b16c5cfe0ca9653db80"},
  "2 3 E G 4 | none": {"chips":12,"mult":4,"total":48,"sha256":"3d64837ec075a18ecd173f92ef3a5287ada6c3250c0cc1b147d0e3da1e0bbd3d"},
  "2 3 E G 4 | mirror": {"chips":9,"mult":6,"total":54,"sha256":"691670a106b8dbcdfbba025da5a2b4811af1079cdbdc88bf03eb85c245a1b22f"},
  "E 2 G 3 4 | none": {"chips":9,"mult":3,"total":27,"sha256":"ab3e90154fee3b7494501450936baac67e0d537f8363ab72b52509e9fb6385ba"},
  "E 2 G 3 4 | mirror": {"chips":9,"mult":3,"total":27,"sha256":"ab3e90154fee3b7494501450936baac67e0d537f8363ab72b52509e9fb6385ba"},
  "G 2 E G 4 | none": {"chips":8,"mult":6,"total":48,"sha256":"ddc490c6de16763abe02ed36dc4c1eba81c76b91009e369d8112cbf260e27e72"},
  "G 2 E G 4 | mirror": {"chips":6,"mult":8,"total":48,"sha256":"4ee4f51a19fcbba6c764b4fb5d7bcaade2babbe84a7b67a6d3657b02c2c86281"}
};

test("(b) ghostEchoPreSwap off (default or explicit false): scores match the previous build exactly across CASES", () => {
  const crypto = require("node:crypto");
  let checked = 0;
  for (const spec of CASES) {
    for (const mirror of [false, true]) {
      const key = spec.join(" ") + " | " + (mirror ? "mirror" : "none");
      const expected = BEFORE_GHOST_ECHO_PRE_SWAP[key];
      assert.ok(expected, key);
      for (const extra of [{}, { ghostEchoPreSwap: false }]) {
        const { out } = score(spec, mirror, extra);
        assert.deepEqual({
          chips: out.chips, mult: out.mult, total: out.total,
          sha256: crypto.createHash("sha256").update(JSON.stringify(out)).digest("hex"),
        }, expected, key + " " + JSON.stringify(extra));
        checked++;
      }
    }
  }
  assert.equal(checked, CASES.length * 4);
});

test("(b) ghostEchoPreSwap on: MIRROR_RIG fires ghost_echo for Ghost in slot 1 and Echo in slot 2, either order", () => {
  const on = { ghostEchoPreSwap: true };
  const a = score(["G", "E", 2, 3, 4], true, on);
  const b = score(["E", "G", 2, 3, 4], true, on);
  assert.equal(a.fired, true);
  assert.equal(b.fired, true);
  assert.equal(a.out.synergyEvents.filter((e) => e.id === "ghost_echo").length, 1);
  // Mirror Rig still swaps slots 2 and 4 for the rest of scoring.
  assert.equal(a.out.chips, score(["G", "E", 2, 3, 4], true).out.chips);
  assert.equal(a.mult, score(["G", "E", 2, 3, 4], true).mult + 1);
  const matchOff = score(["G", "E", 2, 0, 4], true);
  const matchOn = score(["G", "E", 2, 0, 4], true, on);
  for (const m of [matchOff, matchOn]) assert.ok(m.out.triggers.some((t) => t.name === "MIRROR"), "matching swapped values still add mult");
});

test("(b) ghostEchoPreSwap on: Ghost in slot 1 and Echo in slot 4 under MIRROR_RIG does not fire", () => {
  assert.equal(score(["G", 2, 3, "E", 4], true, { ghostEchoPreSwap: true }).fired, false);
  assert.equal(score(["G", 2, 3, "E", 4], true, { ghostEchoPreSwap: false }).fired, true);
  assert.equal(score(["E", 2, 3, "G", 4], true, { ghostEchoPreSwap: true }).fired, false);
});

test("(b) ghostEchoPreSwap on without active MIRROR_RIG: scores are unchanged across CASES", () => {
  for (const spec of CASES) {
    assert.equal(JSON.stringify(score(spec, false, { ghostEchoPreSwap: true }).out), JSON.stringify(score(spec, false).out), spec.join(" "));
  }
});

test("(b) ghostEchoPreSwap is enabled only by URL or localStorage on localhost and branch previews", () => {
  const vm = require("node:vm");
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const start = html.indexOf("    const gbGhostEchoPreSwap = ");
  assert.ok(start >= 0, "ghostEchoPreSwap switch exists");
  const end = html.indexOf("    /* GB-GHOST-ECHO-PRESWAP-END */", start);
  assert.ok(end > start);
  const read = (host, search, stored) => {
    let storageReads = 0;
    const win = {
      location: { hostname: host, search },
      get localStorage() {
        storageReads++;
        if (stored === "throw") throw new Error("unavailable");
        return { getItem: (k) => (k === "ghostEchoPreSwap" && stored != null ? stored : null) };
      },
    };
    const fn = vm.runInNewContext(html.slice(start, end) + "\ngbGhostEchoPreSwap", { URLSearchParams, window: win });
    return { on: fn(win), storageReads };
  };
  for (const host of ["localhost", "127.0.0.1", "::1", "auditrelease-git-gb1-old-bug-fixes-holmeslukej-2774s-projects.vercel.app"]) {
    assert.equal(read(host, "", null).on, false, host);
    assert.equal(read(host, "?ghostEchoPreSwap=1", null).on, true, host);
    assert.equal(read(host, "", "1").on, true, host);
    assert.equal(read(host, "?ghostEchoPreSwap=0", "1").on, false, host);
    assert.equal(read(host, "", "0").on, false, host);
    assert.equal(read(host, "", "throw").on, false, host);
  }
  for (const host of ["auditrelease.vercel.app", "auditrelease-git-main-holmeslukej-2774s-projects.vercel.app", "lukeholmes.github.io", "coldforge.tech"]) {
    assert.deepEqual(read(host, "?ghostEchoPreSwap=1", "1"), { on: false, storageReads: 0 }, host);
    assert.deepEqual(read(host, "", "1"), { on: false, storageReads: 0 }, host);
  }
  const { actionSource } = require("./helpers/game.cjs");
  assert.match(actionSource("calculateScore"), /gbGhostEchoPreSwap\(/);
});
