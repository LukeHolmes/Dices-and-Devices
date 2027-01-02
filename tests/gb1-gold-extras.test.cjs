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
 * GB1977 Gold reward extras: goldIdentity and goldCleanGetaway.
 * Uses P0 gb1 synthetic fixtures and disposable browser contexts. No seeds or run IDs.
 * Pure helpers follow the interface in gold-g4-spec.md section 8.
 */
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");
const vm = require("node:vm");
const { createGame, plain } = require("./helpers/game.cjs");

const ROOT = path.join(__dirname, "..");
const FX = path.join(__dirname, "fixtures", "gb1");
const RUN_KEY = "gutterbones1977:run:v1";
const META_KEY = "gutterbones1977:meta:v1";
const SETTINGS_KEY = "gutterbones1977:settings:v1";
const COS_KEY = "gutterbones1977:cosmetic:v1";
const TEST_KEY = "gutterbones1977:cosmetic-test:v1";
const S = (k) => '[data-layout-key="' + k + '"]';
const ALL = "goldDiscovery=1&goldIdentity=1&goldProgress=1&goldFlavour=1";
const fixture = (id) => JSON.parse(fs.readFileSync(path.join(FX, id + ".json"), "utf8"));
const GAME = createGame(fixture("gb1-saved-mid-run").storage[RUN_KEY]).api;
const copy = (v) => JSON.parse(JSON.stringify(v));
let server, baseUrl, browser;

before(async () => {
  const types = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".css": "text/css", ".json": "application/json" };
  server = http.createServer((req, res) => {
    const u = decodeURIComponent((req.url || "/").split("?")[0]);
    const f = (u === "/base.html" && process.env.GB_EXTRAS_BASE) ? process.env.GB_EXTRAS_BASE : path.join(ROOT, (u === "/" ? "/index.html" : u).replace(/^\//, ""));
    if ((!f.startsWith(ROOT) && !(u === "/base.html" && process.env.GB_EXTRAS_BASE)) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; return res.end("nf"); }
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

// ---------- Browser tests ----------
const phase = (p) => p.evaluate(() => document.getElementById("root-gutterbones")?.getAttribute("data-phase") || null);
const dump = (p) => p.evaluate(() => Object.fromEntries(Object.keys(localStorage).sort().map((k) => [k, localStorage.getItem(k)])));
const cosmetics = async (p) => { const d = await dump(p); return d[TEST_KEY] ? JSON.parse(d[TEST_KEY]) : null; };
const notices = (p) => p.evaluate(() => window.__gbNotices);

async function withPage(opts, fn) {
  const mobile = !!opts.mobile;
  const ctx = await browser.newContext({
    viewport: opts.viewport || (mobile ? { width: 390, height: 844 } : { width: 1366, height: 768 }),
    hasTouch: mobile, isMobile: mobile, reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  try {
    const st = copy(fixture(opts.id || "gb1-saved-mid-run").storage || {});
    const s = st[RUN_KEY];
    if (s) {
      if (opts.chain !== false && s.phase === "PLAY") {
        (opts.faces || ["GHOST_FACE", "ECHO_FACE"]).forEach((id, i) => {
          const f = plain(GAME.FACE_DATABASE[id]);
          s.dice[i].faces[0] = { id: f.id, value: f.value, type: f.type, label: f.label, style: f.style };
          Object.assign(s.dice[i], { value: f.value, faceId: f.id, faceLabel: f.label, faceStyle: f.style, type: f.type });
        });
      }
      if (!opts.keepRound) { s.score = 0; s.target = 2000; s.hands = 3; }
      if (opts.edit) opts.edit(s);
    }
    if (st[SETTINGS_KEY]) {
      st[SETTINGS_KEY].reducedMotionPref = true;
      if (opts.muted) st[SETTINGS_KEY].audioMuted = true;
    }
    if (opts.cosmetic !== undefined) st[TEST_KEY] = typeof opts.cosmetic === "string" ? opts.cosmetic : JSON.stringify(opts.cosmetic);
    if (opts.realCosmetic !== undefined) st[COS_KEY] = opts.realCosmetic;

    if (opts.flags) Object.assign(st, opts.flags);
    await p.addInitScript(({ st, qa, fail, simulation }) => {
      if (qa) window.__GB_G4_TEST_PROFILE__ = true;
      if (simulation) window.addEventListener('load', () => { window.__GB_SIM_TELEM__ = { ...(window.__GB_SIM_TELEM__ || {}) }; });
      window.__gbCosmeticAccess = [];
      window.__gbNotices = [];
      for (const method of ["getItem", "setItem", "removeItem"]) {
        const original = Storage.prototype[method];
        Storage.prototype[method] = function (key, ...rest) {
          if (String(key).includes(":cosmetic")) {
            window.__gbCosmeticAccess.push([method, String(key)]);
            if (fail === "all" || (fail === "write" && method === "setItem")) throw new DOMException("denied", "QuotaExceededError");
          }
          return original.call(this, key, ...rest);
        };
      }
      const rawSet = Storage.prototype.setItem;
      if (sessionStorage.getItem("gb1g4-seeded") === null) {
        rawSet.call(sessionStorage, "gb1g4-seeded", "1");
        for (const [k, v] of Object.entries(st)) rawSet.call(localStorage, k, (k.includes(":cosmetic") || /^gbGold.*Enabled$/.test(k)) ? v : JSON.stringify(v));
      }
      new MutationObserver(() => {
        for (const el of document.querySelectorAll("[data-gb-discovery]")) {
          const t = el.textContent.replace(/\s+/g, " ").trim();
          if (t && window.__gbNotices[window.__gbNotices.length - 1] !== t) window.__gbNotices.push(t);
        }
      }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
    }, { st, qa: opts.qa !== false, fail: opts.fail || "" , simulation: !!opts.simulation });

    let origin = baseUrl;
    if (opts.host) {
      origin = "https://" + opts.host;
      await p.route(origin + "/**", async (route) => {
        const u = new URL(route.request().url());
        const response = await route.fetch({ url: baseUrl + u.pathname + u.search });
        await route.fulfill({ response });
      });
    }
    const query = opts.query ?? "goldDiscovery=1";
    await p.goto(origin + (opts.base ? "/base.html" : "/index.html") + gb22GoldOff("?layoutAudit=1" + (query ? "&" + query : "")), { waitUntil: "domcontentloaded", timeout: 90000 });
    await p.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, null, { timeout: 90000 });
    if (opts.resume !== false) await resume(p);
    await fn(p);
    assert.deepEqual(errors, [], "no page errors");
  } finally {
    await ctx.close();
  }
}

async function resume(p) {
  await p.evaluate(() => window.__GB_LAYOUT_AUDIT__.resumeSavedRun());
  await p.waitForTimeout(1500);
}
async function activate(p, l) {
  await l.scrollIntoViewIfNeeded();
  const bb = await l.boundingBox();
  assert.ok(bb, "element is visible");
  await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
}
async function score(p, category = "C") {
  const o = p.locator(S("mobile-score-sheet-open"));
  if (await o.count() && await o.first().isVisible().catch(() => false)) { await o.first().click({ force: true }); await p.waitForTimeout(700); }
  const row = p.locator('button[data-payout-row="' + category + '"]').first();
  await row.waitFor({ state: "attached" });
  assert.equal(await row.isEnabled(), true, category + " can be scored");
  await row.evaluate((el) => el.click());
  await p.waitForTimeout(1800);
}
async function waitPhase(p, want) {
  await p.waitForFunction((w) => document.getElementById("root-gutterbones")?.getAttribute("data-phase") === w, want, { timeout: 15000 });
}
async function advanceTo(p, targets) {
  const want = Array.isArray(targets) ? targets : [targets];
  const start = Date.now();
  while (Date.now() - start < 30000) {
    if (want.includes(await phase(p))) break;
    await p.waitForTimeout(400);
    if (await p.locator('[aria-label="Story panel"]').first().isVisible().catch(() => false)) { await p.keyboard.press("Space"); continue; }
    await p.evaluate(() => {
      const a = window.__GB_LAYOUT_AUDIT__;
      if (a.isScoreOverlayVisible && a.isScoreOverlayVisible() && a.scoreOverlayCanDismiss && a.scoreOverlayCanDismiss()) a.dismissScoreOverlays();
    });
  }
  assert.ok(want.includes(await phase(p)), "reached " + want.join(" or "));
  const gate = p.locator(S("rap-reveal-gate"));
  for (let i = 0; i < 30 && await gate.count(); i++) {
    if (/TAP TO CONTINUE/.test(await gate.innerText())) await p.mouse.click(30, 30);
    await p.waitForTimeout(500);
  }
  await p.waitForTimeout(1200);
}
const loss = { keepRound: true, edit: (s) => { s.score = 0; s.target = 2000; s.hands = 1; } };


const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
function pure() {
  const extract = (name) => {
    const a = html.indexOf("/* GB-" + name + "-PURE-START */");
    const b = html.indexOf("/* GB-" + name + "-PURE-END */");
    assert.ok(a >= 0 && b > a, name);
    return html.slice(a, b);
  };
  const ctx = { URLSearchParams, WeakMap, Map, Set };
  vm.createContext(ctx);
  vm.runInContext(extract("G2") + "\n" + extract("G4") + "\n;globalThis.api={gbG2Switch,gbG4CreateStore,gbG4Identity,gbG4IdentitySnapshot,gbG4CleanGetaway,gbGoldExtraSwitch,GB_G4_BADGES};", ctx);
  return ctx.api;
}
function switchValues(win) {
  const g = pure();
  const code = [
    "gbGoldDiscoveryEnabled", "gbGoldIdentityEnabled", "gbGoldCleanGetawayEnabled"
  ].map((name) => {
    const line = html.split("\n").find((l) => l.trim().startsWith("const " + name + " ="));
    assert.ok(line, name);
    return line;
  }).join("\n");
  return JSON.parse(JSON.stringify(vm.runInNewContext(code + "\n;({identity:!!gbGoldIdentityEnabled,clean:!!gbGoldCleanGetawayEnabled})", { ...g, window: win, URLSearchParams })));
}
function winAt(hostname, search = "", values = {}) {
  const access = [];
  return {
    access,
    location: { hostname, search },
    localStorage: {
      getItem(k) { access.push(k); return Object.prototype.hasOwnProperty.call(values, k) ? values[k] : null; },
      setItem() { throw new Error("switch must not write"); },
    },
  };
}
test("switches default off, are independent and never enable on production", () => {
  const preview = "auditrelease-git-gb1-gold-reward-extras-team.vercel.app";
  const none = { identity: false, clean: false };
  for (const host of ["localhost", "127.0.0.1", "::1", "", preview]) {
    assert.deepEqual(switchValues(winAt(host)), none);
    // GOLD-22: goldDiscovery is ON by default now, so the extras no longer need goldDiscovery=1 as well.
    // They still stay off until opted in themselves, and goldDiscovery=0 still disables both.
    assert.deepEqual(switchValues(winAt(host, "?goldIdentity=1&goldCleanGetaway=1")), { identity: true, clean: true });
    const stored = winAt(host, "", { gbGoldIdentityEnabled: "1", gbGoldCleanGetawayEnabled: "1" });
    assert.deepEqual(switchValues(stored), { identity: true, clean: true });
    const disabled = winAt(host, "?goldDiscovery=0", { gbGoldIdentityEnabled: "1", gbGoldCleanGetawayEnabled: "1" });
    assert.deepEqual(switchValues(disabled), none);
    assert.deepEqual(disabled.access, []);
    assert.deepEqual(switchValues(winAt(host, "?goldDiscovery=0&goldIdentity=1&goldCleanGetaway=1")), none);
    assert.deepEqual(switchValues(winAt(host, "?goldDiscovery=1")), none);
    assert.deepEqual(switchValues(winAt(host, "?goldDiscovery=1&goldIdentity=1")), { identity: true, clean: false });
    assert.deepEqual(switchValues(winAt(host, "?goldDiscovery=1&goldCleanGetaway=1")), { identity: false, clean: true });
    assert.deepEqual(switchValues(winAt(host, "?goldDiscovery=1", { gbGoldIdentityEnabled: "1", gbGoldCleanGetawayEnabled: "1" })), { identity: true, clean: true });
    assert.deepEqual(switchValues(winAt(host, "?goldDiscovery=1&goldIdentity=0&goldCleanGetaway=0", { gbGoldIdentityEnabled: "1", gbGoldCleanGetawayEnabled: "1" })), none);
    assert.deepEqual(switchValues(winAt(host, "?goldDiscovery=1&goldIdentity=true&goldCleanGetaway=true", { gbGoldIdentityEnabled: "true", gbGoldCleanGetawayEnabled: "true" })), none);
  }
  for (const host of ["auditrelease.vercel.app", "auditrelease-git-main-holmeslukej-2774s-projects.vercel.app", "coldforge.tech", "x-git-y.vercel.app.example.com"]) {
    const w = winAt(host, "?goldDiscovery=1&goldIdentity=1&goldCleanGetaway=1", { gbGoldIdentityEnabled: "1", gbGoldCleanGetawayEnabled: "1" });
    assert.deepEqual(switchValues(w), none);
    assert.deepEqual(w.access, []);
  }
});

const UI = { UNKNOWN: { label: "FORMING" }, BLOOD_RISK: { label: "BLOOD RISK" } };
test("identity uses existing labels and omits unknown, weak, ambiguous or unsupported builds", () => {
  const g = pure();
  const names = (id) => ({ BLOOD_6: "Blood 6" })[id] || null;
  const analysis = { primaryBuild: "BLOOD_RISK", confidence: 0.72, secondaryTag: null };
  const label = (a, keys = ["BLOOD_6"]) => g.gbG4Identity(g.gbG4IdentitySnapshot(a, keys, names), UI);
  assert.equal(label(analysis), "BLOOD RISK · Blood 6");
  assert.equal(label({ ...analysis, confidence: 0.719 }), null);
  assert.equal(label({ ...analysis, secondaryTag: "CHAOS" }), null);
  assert.equal(label({ ...analysis, primaryBuild: "UNKNOWN" }), null);
  assert.equal(label({ ...analysis, primaryBuild: "NEW" }), null);
  assert.equal(label(analysis, []), null);
  assert.equal(label(analysis, ["FLOW_STREAK", "SYNERGY_CHAINS", "MISSING"]), null);
  assert.equal(label(null), null);
  assert.equal(g.gbG4Identity({ ...g.gbG4IdentitySnapshot(analysis, ["BLOOD_6"], names), confirmed: false }, UI), null);
});

function victory(opts = {}, extra = {}) {
  const g = pure();
  const m = new Map();
  const storage = { getItem: (k) => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  const make = () => g.gbG4CreateStore({ enabled: true, storage: () => storage, context: {} });
  const st = make();
  st.start({ personaId: "STREET_RAT" });
  if (opts.excluded) st.exclude();
  const tracker = { terminal: null, cleared: 10, rounds: 10 };
  const enabled = opts.clean !== false;
  const lineA = html.split("\n").find((l) => l.includes("gbGoldEnd('victory'") && l.includes("typeof gbGoldEnd"));
  const lineB = html.split("\n").find((l) => l.includes("gbG4Record({ kind: 'end'") && l.includes("outcome: 'victory'"));
  const a = html.indexOf("        const gbGoldEnd = ");
  const b = html.indexOf("        const gbGoldReadMeta = ", a);
  assert.ok(lineA && lineB && a >= 0 && b > a);
  const ctx = {
    gbGoldSafe: (fn) => fn(), runMetaAwardedRef: { current: false }, gbGoldTracker: () => tracker,
    scoreAfter: 200, quotaTargetAtPlay: 100, settlementCashLocal: 20,
    round: extra.round ?? 10, persona: { name: "Test" },
    dailyRunActive: !!opts.daily, insaneContract: !!opts.contract,
    gbGoldCleanGetawayEnabled: enabled,
    gbGoldExtrasDebtRef: { current: Object.prototype.hasOwnProperty.call(opts, "debt") ? opts.debt : 0 },
    gbG4RunId: () => st.currentRunId(),
    gbG4Record: (e) => st.record({ ...e, ...extra }),
  };
  vm.runInNewContext(html.slice(a, b) + "\n" + lineA + "\n" + lineB + "\n", ctx);
  const out = copy(st.flush());
  return { g, st, make, tracker, out, m };
}
test("Clean Getaway captures final debt and awards only a standard debt-free round-10 victory", () => {
  const off = victory({ clean: false });
  assert.equal(Object.prototype.hasOwnProperty.call(off.tracker.terminal, "debt"), false);
  assert.equal(off.st.read().badges.clean_getaway, undefined);
  assert.ok(off.st.read().badges.out_of_town);

  const on = victory();
  assert.equal(on.tracker.terminal.debt, 0);
  assert.ok(on.out.newBadges.includes("clean_getaway"));
  assert.equal(on.g.GB_G4_BADGES.clean_getaway, "Clean Getaway");
  assert.ok(on.make().read().badges.clean_getaway, "badge persists across reload");

  for (const [opts, extra] of [
    [{ debt: 2 }, {}], [{ debt: null }, {}], [{ debt: undefined }, {}], [{ debt: "0" }, {}],
    [{ debt: NaN }, {}], [{ debt: -1 }, {}], [{ daily: true }, {}], [{ contract: true }, {}],
    [{}, { round: 9 }], [{}, { outcome: "quota_loss" }], [{}, { outcome: "voluntary_forfeit" }],
    [{ excluded: true }, {}], [{}, { standard: undefined }],
  ]) {
    const v = victory(opts, extra);
    assert.equal(v.st.read().badges.clean_getaway, undefined, JSON.stringify({ opts, extra }));
  }
  assert.equal(victory({ debt: 2 }).tracker.terminal.debt, 2);
});

async function openDetails(p) {
  const d = p.locator(S("gold-newspaper-details"));
  await d.waitFor({ state: "attached" });
  if (!(await d.evaluate((el) => el.open))) await d.locator("summary").click();
  return d;
}
async function view(p) {
  await openDetails(p);
  const end = p.locator(S("gold-newspaper"));
  const c = await cosmetics(p);
  const d = await dump(p);
  const run = d[RUN_KEY] ? JSON.parse(d[RUN_KEY]) : null;
  return {
    identity: await end.locator("[data-gb-gold-identity]").allTextContents(),
    oldBuild: await end.locator('[data-layout-key="rap-sheet-archetype"]').allTextContents(),
    milestones: await p.locator(S("gold-newspaper-milestones")).allTextContents(),
    records: await end.locator("[data-gb-cosmetic-records]").allTextContents(),
    badges: c ? Object.keys(c.badges).sort() : [],
    savedDebt: run ? run.debt : undefined,
    gambling: run ? { score: run.score, round: run.round, gold: run.gold, debt: run.debt } : null,
  };
}
const BASEQ = "goldDiscovery=1&goldDebrief=1";

test("browser: goldIdentity off keeps the build panel; on replaces it only for an established build", { timeout: 180000 }, async () => {
  const results = [];
  for (const opts of [
    { base: !!process.env.GB_EXTRAS_BASE, query: BASEQ },
    { query: BASEQ },
    { query: BASEQ + "&goldIdentity=0" },
  ]) {
    await withPage({ ...opts, id: "gb1-win", keepRound: true, faces: ["BLOOD_6"] }, async (p) => {
      await score(p); await advanceTo(p, "VICTORY");
      results.push(await view(p));
    });
  }
  const [original, off, zero] = results;
  assert.deepEqual(original.identity, []);
  assert.equal(original.oldBuild.length, 1);
  assert.deepEqual(off.identity, original.identity);
  assert.deepEqual(off.oldBuild, original.oldBuild);
  assert.deepEqual(off.milestones, original.milestones);
  assert.deepEqual(zero.oldBuild, original.oldBuild);
  assert.deepEqual(zero.identity, []);

  for (const opts of [
    { query: BASEQ + "&goldIdentity=1", mobile: true },
    { query: BASEQ, flags: { gbGoldIdentityEnabled: "1" } },
  ]) {
    await withPage({ ...opts, id: "gb1-win", keepRound: true, faces: ["BLOOD_6"] }, async (p) => {
      await score(p); await advanceTo(p, "VICTORY");
      const v = await view(p);
      assert.equal(v.identity.length, 1);
      assert.match(v.identity[0], /BLOOD RISK · Blood 6$/);
      assert.deepEqual(v.oldBuild, []);
      assert.equal(v.badges.includes("clean_getaway"), false);
    });
  }
  await withPage({ id: "gb1-win", keepRound: true, chain: false, query: BASEQ + "&goldIdentity=1" }, async (p) => {
    await score(p); await advanceTo(p, "VICTORY");
    const v = await view(p);
    assert.deepEqual(v.identity, []);
    assert.deepEqual(v.oldBuild, []);
  });
});

const cleanCases = [
  { name: "default off", query: BASEQ, award: false },
  { name: "explicitly off", query: BASEQ + "&goldCleanGetaway=0", award: false },
  { name: "query on, phone", query: BASEQ + "&goldCleanGetaway=1", award: true, mobile: true },
  { name: "localStorage on", query: BASEQ, flags: { gbGoldCleanGetawayEnabled: "1" }, award: true },
  { name: "remaining debt", query: BASEQ + "&goldCleanGetaway=1", award: false, edit: (s) => { s.debt = 4; } },
  { name: "daily run", query: BASEQ + "&goldCleanGetaway=1", award: false, edit: (s) => { s.dailyRunActive = true; } },
  { name: "insane contract", query: BASEQ + "&goldCleanGetaway=1", award: false, edit: (s) => { s.insaneContract = true; } },
  { name: "production", query: BASEQ + "&goldCleanGetaway=1&goldIdentity=1", host: "auditrelease.vercel.app", award: false, production: true },
];
for (const c of cleanCases) {
  test("browser: goldCleanGetaway " + c.name, { timeout: 120000 }, async () => {
    await withPage({ ...c, id: "gb1-win", keepRound: true, chain: false }, async (p) => {
      await score(p); await advanceTo(p, "VICTORY");
      if (c.production) {
        // GOLD-22: goldDiscovery is ON by default on production now, so the FILE CABINET button and the discovery
        // cosmetic store are expected there. The extras themselves stay review-host gated: no identity or badge.
        assert.equal(await p.locator("[data-gb-gold-identity], [data-gb-clean-getaway]").count(), 0);
        assert.ok(await p.locator(S("gold-cabinet-open")).count() >= 1, "goldDiscovery default on shows the cabinet on production");
        return;
      }
      const v = await view(p);
      assert.equal(v.badges.includes("clean_getaway"), c.award, c.name);
      assert.ok(v.badges.includes("out_of_town"), "existing victory badge is retained");
      const text = [...v.milestones, ...v.records].join(" ");
      if (c.award) assert.match(text, /Cosmetic badge · Clean Getaway/);
      else assert.doesNotMatch(text, /Clean Getaway/);
      assert.deepEqual(v.identity, [], "badge switch does not enable identity");
    });
  });
}

const earned = {
  version: 1, nextRun: 2, activeRun: null,
  collections: { faces: {}, hardware: {}, chains: {}, bosses: {} },
  badges: { clean_getaway: { firstSettlementId: "cr-1:end", runId: "cr-1" } },
  shopRuns: [], trophy: null, processed: [], history: [],
};
test("browser: earned Clean Getaway appears in the collection only while enabled", { timeout: 120000 }, async () => {
  for (const enabled of [false, true]) {
    await withPage({ id: "gb1-returning-player", resume: false, cosmetic: earned, query: "goldDiscovery=1" + (enabled ? "&goldCleanGetaway=1" : "") }, async (p) => {
      await activate(p, p.locator(S("title-play")));
      await waitPhase(p, "LINEUP");
      await activate(p, p.locator(S("lineup-safehouse")));
      await waitPhase(p, "SAFEHOUSE");
      assert.equal(await p.locator(S("end-run-one-more")).count(), 0);
      const beforeView = await dump(p);
      await p.locator(S("gold-cabinet-open")).click();
      await p.locator(S("gold-cabinet")).waitFor({ state: "visible" });
      assert.equal(await p.locator("[data-gb-clean-getaway]").count(), enabled ? 1 : 0);
      assert.deepEqual(await dump(p), beforeView);
    });
  }
});

test("browser: final-hand debt relief determines the Clean Getaway award", { timeout: 120000 }, async () => {
  for (const startDebt of [1, 2]) {
    await withPage({
      id: "gb1-win", keepRound: true, chain: false, query: BASEQ + "&goldCleanGetaway=1",
      edit: (s) => { s.debt = startDebt; s.inventory = [plain(GAME.DEVISES.BLOOD_PACT)]; s.handLevels = { C: 30 }; },
    }, async (p) => {
      await score(p); await advanceTo(p, "VICTORY");
      const details = await openDetails(p);
      const text = await details.textContent();
      const m = text.match(/Hand value ([0-9,]+)/);
      assert.ok(m && Number(m[1].replace(/,/g, "")) >= 195, "final hand triggers existing debt relief: " + text);
      if (startDebt === 1) assert.doesNotMatch(text, /Debt at end/);
      else assert.match(text, /Debt at end · \$1/);
      const c = await cosmetics(p);
      assert.equal(!!(c && c.badges.clean_getaway), startDebt === 1);
    });
  }
});
