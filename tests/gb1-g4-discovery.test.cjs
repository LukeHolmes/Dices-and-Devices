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
 * DRAFT — GB1977 Phase 1 G4 / P4 + P5 (T-20261231-GOLD-10).
 * Copy to tests/gb1-g4-discovery.test.cjs when implementation starts.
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
  const extract = (name) => {
    const a = html.indexOf("/* GB-" + name + "-PURE-START */");
    const b = html.indexOf("/* GB-" + name + "-PURE-END */");
    assert.ok(a >= 0 && b > a, name + " presentation functions exist");
    return html.slice(a, b);
  };
  const ctx = { URLSearchParams, WeakMap, Map, Set };
  vm.createContext(ctx);
  vm.runInContext(extract("G2") + "\n" + extract("G4") + "\n;globalThis.api={gbG2Switch,gbG4CreateStore,gbG4Notice,gbG4Collection,gbG4Identity," +
    "GB_G4_BACKFILL_EXISTING,GB_G4_COUNT_COUNTER_STARTING_BLACK_BOOK,GB_G4_BRASS_KNUCKLES_TEXT_FALLBACK};", ctx);
  return ctx.api;
}

function memory(initial = {}) {
  const m = new Map(Object.entries(initial));
  const s = {
    m, calls: [], failRead: false, failWrite: false,
    getItem(k) { s.calls.push(["get", k]); if (s.failRead) throw new Error("denied"); return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { s.calls.push(["set", k]); if (s.failWrite) { const e = new Error("full"); e.name = "QuotaExceededError"; throw e; } m.set(k, String(v)); },
    removeItem(k) { s.calls.push(["remove", k]); if (s.failWrite) throw new Error("denied"); m.delete(k); },
    clear() { s.calls.push(["clear"]); m.clear(); },
  };
  return s;
}
function setup(opts = {}) {
  const g = pure();
  const mem = opts.mem || memory(opts.initial || {});
  const make = (o = {}) => g.gbG4CreateStore({ enabled: true, storage: () => mem, context: {}, ...opts.options, ...o });
  const st = make();
  if (opts.start !== false) st.start({ personaId: "STREET_RAT" });
  return { g, mem, st, make };
}
const hand = (id, ids = ["ghost_echo"], extra = {}) => ({
  kind: "hand", settlementId: id, committed: true, valid: true,
  synergyEvents: ids.map((x) => ({ id: x, source: { chainId: x } })), ...extra,
});
function commit(st, ...events) {
  for (const e of events) st.record(e);
  return copy(st.flush());
}
const stored = (mem, key = COS_KEY) => mem.m.has(key) ? JSON.parse(mem.m.get(key)) : null;
const end = (id, outcome, extra = {}) => ({ kind: "end", settlementId: id, committed: true, outcome, round: 10, standard: true, ...extra });

test("switches: goldDiscovery, goldProgress and goldFlavour are on by default on every host; goldIdentity stays off by default (GOLD-22)", () => {
  // GOLD-22: discovery, progress and flavour are ON by default on every host. goldIdentity stays opt-in
  // (read through gbGoldExtraSwitch), and gbG2Switch keeps the old review-host rule for any other name.
  const g = pure();
  for (const name of ["goldDiscovery", "goldProgress", "goldFlavour"]) {
    const on = (hostname, search) => g.gbG2Switch({ location: { hostname, search } }, name);
    for (const h of ["localhost", "auditrelease-git-gb1-p4-team.vercel.app", "coldforge.tech", "auditrelease.vercel.app"]) {
      assert.equal(on(h, ""), true, h);
      assert.equal(on(h, "?" + name + "=true"), true, h);
      assert.equal(on(h, "?" + name + "=0"), false, h);
      assert.equal(on(h, "?" + name + "=1"), true, h);
    }
  }
  {
    const name = "goldIdentity";
    const on = (hostname, search) => g.gbG2Switch({ location: { hostname, search } }, name);
    for (const search of ["", "?" + name + "=0", "?" + name + "=true"]) assert.equal(on("localhost", search), false);
    assert.equal(on("localhost", "?" + name + "=1"), true);
    assert.equal(on("auditrelease-git-gb1-p4-team.vercel.app", "?" + name + "=1"), true);
    assert.equal(on("coldforge.tech", "?" + name + "=1"), false);
    assert.equal(on("auditrelease.vercel.app", "?" + name + "=1"), false);
  }
});

test("case 18: disabled cosmetic store writes nothing and accesses no storage", () => {
  const g = pure();
  for (const initial of [{}, { [COS_KEY]: "{broken", [META_KEY]: '{"version":1}' }]) {
    const mem = memory(initial);
    let accesses = 0;
    for (const options of [{ enabled: false }, {}]) {
      const st = g.gbG4CreateStore({ ...options, storage: () => { accesses++; return mem; } });
      st.start({ personaId: "STREET_RAT" });
      st.record(hand("a"));
      st.record({ kind: "carve", settlementId: "c", committed: true, itemId: "GHOST_FACE" });
      st.flush();
      st.resume({ personaId: "STREET_RAT" });
      st.record(end("e", "victory"));
      st.flush();
      st.read();
      st.reset();
    }
    assert.equal(accesses, 0);
    assert.deepEqual(mem.calls, []);
    assert.deepEqual([...mem.m.entries()], Object.entries(initial));
  }
});

test("case 11: first and repeated chains dedupe by discovery ID and settlement ID", () => {
  const { g, mem, st, make } = setup();
  const first = hand("run-a:hand:1:C", ["ghost_echo", "ghost_echo", "wire_feed"]);
  const frozen = JSON.stringify(first);
  const out = commit(st, first);
  assert.deepEqual(out.newDiscoveries, ["chain:ghost_echo", "chain:wire_feed"]);
  assert.ok(out.newBadges.includes("seeing_double"));
  assert.equal(JSON.stringify(first), frozen, "input is not mutated");
  assert.equal(g.gbG4Notice(out.newDiscoveries.slice(0, 1), { links: 1 }), "New connection · Ghost Echo · 1 LINK");
  assert.equal(g.gbG4Notice(out.newDiscoveries, { links: 2 }), "New connection · Ghost Echo · 2 LINKS · +1 more");

  const replay = mem.m.get(COS_KEY);
  assert.deepEqual(commit(st, first).newDiscoveries, []);
  assert.equal(mem.m.get(COS_KEY), replay);
  const repeat = commit(st, hand("run-a:hand:1:Y"));
  assert.deepEqual(repeat.newDiscoveries, []);
  assert.deepEqual(repeat.newBadges, []);
  assert.equal(g.gbG4Notice(repeat.newDiscoveries, { links: 1 }), null);

  const reloaded = make();
  reloaded.resume({ personaId: "STREET_RAT" });
  assert.deepEqual(commit(reloaded, first).newDiscoveries, []);
  reloaded.start({ personaId: "STREET_RAT" });
  assert.deepEqual(commit(reloaded, hand("run-b:hand:1:C")).newDiscoveries, []);
  assert.equal(stored(mem).collections.chains.ghost_echo.firstSettlementId, "run-a:hand:1:C");
  const pairs = stored(mem).history.map((h) => JSON.stringify([h.discoveryId, h.settlementId]));
  assert.equal(new Set(pairs).size, pairs.length);
});

test("case 11: busy banner or degraded storage defers the notice but keeps the discovery", () => {
  const { g, st } = setup();
  const out = commit(st, hand("a"), { kind: "clear", settlementId: "clear-a", committed: true, cleared: true, handsAfterPlay: 1, bossId: null });
  assert.deepEqual(out.newDiscoveries, ["chain:ghost_echo"]);
  assert.equal(g.gbG4Notice(out.newDiscoveries, { links: 1, busy: true }), null);
  assert.equal(g.gbG4Notice(out.newDiscoveries, { links: 1, degraded: true }), null);
  assert.ok(st.read().collections.chains.ghost_echo);
});

test("case 05: previews, offers and uncommitted events never record", () => {
  const { st, mem } = setup();
  const out = commit(st,
    hand("p1", ["ghost_echo"], { committed: false }),
    hand("p2", ["ghost_echo"], { preview: true }),
    { kind: "offer", settlementId: "offer", committed: true, itemId: "ENGINE" },
    { kind: "purchase", settlementId: "rejected", committed: false, itemId: "ENGINE", hardware: true });
  assert.deepEqual(out.newDiscoveries, []);
  assert.equal((stored(mem)?.history || []).length, 0);
  st.record(hand("interrupted"));
  assert.equal(stored(mem)?.collections?.chains?.ghost_echo, undefined, "queued event waits for a checkpoint");
});

test("case 06: invalid hands, missing settlement IDs and unknown chains invent nothing", () => {
  const { st } = setup();
  const out = commit(st,
    hand("bad", ["ghost_echo"], { valid: false }),
    hand("", ["ghost_echo"]),
    hand("unknown", ["debug_chain", "__proto__", "constructor"]),
    hand("none", []));
  assert.deepEqual(out.newDiscoveries, []);
  assert.deepEqual(copy(st.read().collections.chains), {});
});

test("case 07: settled Blood Ripple earns only its cosmetic badge", () => {
  const { st, mem } = setup();
  const out = commit(st, hand("blood", ["blood_ripple"]));
  assert.deepEqual(out.newDiscoveries, ["chain:blood_ripple"]);
  assert.deepEqual(out.newBadges, ["blood_on_the_felt"]);
  assert.deepEqual([...mem.m.keys()], [COS_KEY]);
});

test("case 01 and 17: excluded contexts never write the real profile", () => {
  for (const flag of ["tutorial", "guided", "simulation", "fixture", "testAccount", "developer", "demo"]) {
    const { st, mem } = setup({ options: { context: { [flag]: true } } });
    commit(st, hand("x"), { kind: "carve", settlementId: "c", committed: true, itemId: "GHOST_FACE" }, end("e", "victory"));
    assert.equal(mem.m.has(COS_KEY), false, flag);
  }
  const { st, mem } = setup();
  st.exclude();
  commit(st, hand("after-dev"));
  assert.equal(mem.m.has(COS_KEY), false, "exclusion lasts for the rest of the run");

  const qa = setup({ options: { context: { fixture: true }, testProfile: true } });
  commit(qa.st, hand("qa"));
  assert.equal(qa.mem.m.has(COS_KEY), false);
  assert.ok(stored(qa.mem, TEST_KEY).collections.chains.ghost_echo);
});

test("pending Luke decisions: three constants control the default behaviour", () => {
  const g = pure();
  assert.equal(g.GB_G4_BACKFILL_EXISTING, false);
  assert.equal(g.GB_G4_COUNT_COUNTER_STARTING_BLACK_BOOK, false);
  assert.equal(g.GB_G4_BRASS_KNUCKLES_TEXT_FALLBACK, true);
});

test("case 09: purchases, carves and starting items remain distinct", () => {
  const { g, st } = setup({ start: false });
  st.start({ personaId: "CARD_COUNTER", startingHardware: ["BLACK_BOOK"] });
  st.flush();
  assert.deepEqual(copy(st.read().collections.hardware), {});
  commit(st, { kind: "purchase", settlementId: "buy-face", committed: true, itemId: "GHOST_FACE", hardware: false });
  assert.deepEqual(copy(st.read().collections.faces), {});
  assert.equal(st.read().badges.first_cut, undefined);
  commit(st,
    { kind: "carve", settlementId: "carve", committed: true, itemId: "GHOST_FACE" },
    { kind: "purchase", settlementId: "buy-hw", committed: true, itemId: "ENGINE", hardware: true });
  assert.ok(st.read().collections.faces.GHOST_FACE);
  assert.ok(st.read().collections.hardware.ENGINE);
  assert.ok(st.read().badges.first_cut);

  const catalog = [
    { id: "ENGINE", name: "The Engine", art: "engine.webp" },
    { id: "BLACK_BOOK", name: "The Black Book", art: "book.webp" },
    { id: "BRASS_KNUCKLES", name: "The Brass Knuckles", art: "knuckles.webp" },
    { id: "ENGINE", name: "Duplicate" },
    { id: "DEBUG", name: "Debug", debug: true },
    { id: "OLD", name: "Old", retired: true },
  ];
  const data = copy(st.read());
  data.collections.hardware.OLD = { firstSettlementId: "old", round: 1, notice: "shown" };
  data.collections.hardware.BRASS_KNUCKLES = { firstSettlementId: "k", round: 1, notice: "shown" };
  const run = { inventory: [{ id: "BLACK_BOOK" }], dice: [], shopItems: [{ id: "ENGINE" }] };
  const input = JSON.stringify({ data, run });
  const c = copy(g.gbG4Collection(data, { tab: "hardware", catalog, meta: { unlockedHardwareIds: ["BLACK_BOOK", "BRASS_KNUCKLES"] }, run }));
  assert.equal(c.total, 3);
  assert.equal(c.discovered, 2);
  const by = Object.fromEntries(c.entries.map((e) => [e.id, e]));
  assert.equal(by.ENGINE.discovered, true);
  assert.equal(by.ENGINE.unlocked, false);
  assert.equal(by.ENGINE.owned, false, "a shop offer is not ownership");
  assert.equal(by.BLACK_BOOK.hidden, true);
  assert.equal(by.BLACK_BOOK.name, null);
  assert.equal(by.BLACK_BOOK.art, null);
  assert.equal(by.BLACK_BOOK.unlocked, true);
  assert.equal(by.BLACK_BOOK.owned, true);
  assert.equal(by.BRASS_KNUCKLES.art, null);
  assert.equal(by.BRASS_KNUCKLES.name, "The Brass Knuckles");
  assert.equal(by.OLD, undefined);
  assert.equal(JSON.stringify({ data, run }), input, "collection view is read only");

  const saved = { inventory: [], dice: [{ faces: [{ id: "GHOST_FACE" }] }] };
  const empty = setup({ start: false }).st.read();
  const faces = g.gbG4Collection(empty, { tab: "faces", catalog: [{ id: "GHOST_FACE", name: "GHOST" }], meta: {}, run: saved });
  assert.equal(faces.discovered, 0, "existing saved items are not backfilled");
  assert.equal(faces.entries[0].owned, true);
});

test("case 13 and 14: round, boss and terminal badges are awarded once", () => {
  const { st, mem } = setup();
  commit(st,
    { kind: "clear", settlementId: "clear-1", committed: true, cleared: false, handsAfterPlay: 0, bossId: "BOUNCER" },
    end("loss", "quota_loss", { round: 4 }));
  assert.deepEqual(copy(st.read().collections.bosses), {});
  assert.equal(st.read().badges.out_of_town, undefined);

  st.start({ personaId: "STREET_RAT" });
  commit(st, { kind: "clear", settlementId: "clear-2", committed: true, cleared: true, handsAfterPlay: 0, bossId: "BOUNCER" });
  assert.ok(st.read().collections.bosses.BOUNCER);
  assert.ok(st.read().badges.last_chance);
  assert.ok(st.read().badges.bad_company);
  commit(st, end("forfeit", "voluntary_forfeit"));
  assert.equal(st.read().badges.out_of_town, undefined);

  st.start({ personaId: "STREET_RAT" });
  const win = end("win", "victory");
  commit(st, win);
  const snapshot = mem.m.get(COS_KEY);
  commit(st, win);
  assert.equal(mem.m.get(COS_KEY), snapshot);
  assert.ok(st.read().badges.out_of_town);
  assert.equal(st.read().trophy.settlementId, "win");
  assert.equal(st.read().badges.clean_getaway, undefined, "deferred until final debt is proven");
});

test("P4: Back Alley Regular needs completed purchases in three distinct runs", () => {
  const { st } = setup();
  for (let i = 0; i < 3; i++) {
    if (i) st.start({ personaId: "STREET_RAT" });
    commit(st,
      { kind: "purchase", settlementId: "p" + i, committed: true, itemId: "ENGINE", hardware: true },
      { kind: "purchase", settlementId: "q" + i, committed: true, itemId: "BOOKENDS", hardware: true });
    assert.equal(!!st.read().badges.back_alley_regular, i === 2);
  }
});

test("case 12: old profiles start now; legacy cosmetic data migrates; writes are idempotent", () => {
  const meta = JSON.stringify({ version: 1, totalRuns: 4, unlockedFaceIds: ["GHOST_FACE"] });
  const old = setup({ initial: { [META_KEY]: meta, [RUN_KEY]: '{"version":2}' } });
  commit(old.st, hand("a"));
  assert.deepEqual(stored(old.mem).collections.faces, {});
  assert.equal(old.mem.m.get(META_KEY), meta);
  assert.equal(old.mem.m.get(RUN_KEY), '{"version":2}');

  const legacy = JSON.stringify({ discoveries: { chains: { ghost_echo: { firstSettlementId: "legacy", round: 2, notice: "shown" } } } });
  const m = setup({ initial: { [COS_KEY]: legacy }, start: false });
  assert.equal(m.st.read().version, 1);
  assert.equal(m.mem.m.get(COS_KEY), legacy, "migration waits for a checkpoint");
  m.st.start({ personaId: "STREET_RAT" });
  assert.deepEqual(commit(m.st, hand("new")).newDiscoveries, []);
  assert.equal(stored(m.mem).version, 1);
  assert.equal(stored(m.mem).collections.chains.ghost_echo.firstSettlementId, "legacy");
  const writes = m.mem.calls.filter((c) => c[0] === "set").length;
  m.st.flush();
  assert.equal(m.mem.calls.filter((c) => c[0] === "set").length, writes);
});

test("case 12: malformed, future, denied and full storage fall back without overwriting", () => {
  for (const raw of ["{broken", "[]", "null", '{"version":99,"collections":{}}']) {
    const { st, mem } = setup({ initial: { [COS_KEY]: raw } });
    const out = commit(st, hand("a"));
    assert.equal(out.degraded, true, raw);
    assert.deepEqual(out.newDiscoveries, [], "no lifetime-first claim");
    assert.equal(mem.m.get(COS_KEY), raw);
  }
  for (const mode of ["failRead", "failWrite"]) {
    const mem = memory();
    mem[mode] = true;
    const { st } = setup({ mem });
    let out;
    assert.doesNotThrow(() => { out = commit(st, hand("a")); });
    assert.equal(out.degraded, true, mode);
    assert.deepEqual(out.newDiscoveries, []);
    assert.ok(st.read().collections.chains.ghost_echo, "session memory remains available");
  }
  const g = pure();
  const denied = g.gbG4CreateStore({ enabled: true, storage: () => { throw new Error("SecurityError"); } });
  assert.doesNotThrow(() => { denied.start({ personaId: "STREET_RAT" }); denied.record(hand("a")); denied.flush(); });
  assert.equal(copy(denied.flush()).degraded, true);
});

test("P4: history is bounded without forgetting discoveries; reset removes cosmetic data only", () => {
  const { st, mem } = setup({ initial: { [RUN_KEY]: "run", [META_KEY]: "meta", [SETTINGS_KEY]: "settings" } });
  for (let i = 0; i < 130; i++) {
    commit(st, hand("h" + i, i === 0 ? ["ghost_echo"] : []),
      { kind: "carve", settlementId: "c" + i, committed: true, itemId: "GHOST_FACE" });
  }
  const d = stored(mem);
  assert.ok(d.processed.length <= 100);
  assert.ok(d.history.length <= 100);
  assert.deepEqual(commit(st, hand("later", ["ghost_echo"])).newDiscoveries, []);
  st.reset();
  assert.deepEqual(Object.fromEntries(mem.m), { [RUN_KEY]: "run", [META_KEY]: "meta", [SETTINGS_KEY]: "settings" });
});

test("case 16: build identity uses existing labels and hides uncertain builds", () => {
  const g = pure();
  const ui = { UNKNOWN: { label: "FORMING" }, BLOOD_RISK: { label: "BLOOD RISK" } };
  const base = { primaryBuild: "BLOOD_RISK", confidence: 0.8, ambiguous: false, support: "Blood 6", confirmed: true };
  assert.equal(g.gbG4Identity(base, ui), "BLOOD RISK · Blood 6");
  for (const change of [{ confirmed: false }, { confidence: 0.3 }, { ambiguous: true }, { support: null }, { primaryBuild: "UNKNOWN" }, { primaryBuild: "NEW" }])
    assert.equal(g.gbG4Identity({ ...base, ...change }, ui), null);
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
        for (const [k, v] of Object.entries(st)) rawSet.call(localStorage, k, k.includes(":cosmetic") ? v : JSON.stringify(v));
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
    await p.goto(origin + gb22GoldOff(gb22GoldOff("/index.html?layoutAudit=1" + (query ? "&" + query : ""))), { waitUntil: "domcontentloaded", timeout: 90000 });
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

test("browser case 18: off, other switches and production host write no cosmetic storage", async () => {
  for (const qa of [true, false]) {
    for (const opts of [
      { query: "" },
      { query: "goldDiscovery=0" },
      { query: "goldIdentity=1&goldProgress=1&goldFlavour=1" },
      // GOLD-22: coldforge.tech now honours goldDiscovery, so this "off" case turns discovery off explicitly.
      { query: ALL.replace("goldDiscovery=1", "goldDiscovery=0"), host: "coldforge.tech" },
    ]) {
      await withPage({ ...opts, qa, realCosmetic: '{"version":99}' }, async (p) => {
        await score(p);
        await p.reload({ waitUntil: "domcontentloaded" });
        await p.waitForFunction(() => window.__GB_LAYOUT_AUDIT__);
        await resume(p);
        assert.deepEqual(await notices(p), []);
        assert.deepEqual(await p.evaluate(() => window.__gbCosmeticAccess), []);
        const d = await dump(p);
        assert.equal(d[TEST_KEY], undefined);
        assert.equal(d[COS_KEY], '{"version":99}', "existing cosmetic data is retained unchanged");
        assert.equal(await p.locator(S("gold-cabinet-open")).count(), 0);
      });
    }
  }
  await withPage({ query: "" }, async (p) => {
    await score(p);
    const d = await dump(p);
    assert.equal(d[COS_KEY], undefined);
    assert.equal(d[TEST_KEY], undefined);
  });
});

for (const mobile of [false, true]) {
  test("browser case 11 and 12: first chain and reload on " + (mobile ? "phone" : "desktop"), async () => {
    await withPage({ mobile }, async (p) => {
      assert.equal((await cosmetics(p))?.collections?.chains?.ghost_echo, undefined, "preview records nothing");
      await score(p);
      await p.waitForFunction((k) => JSON.parse(localStorage.getItem(k) || "{}").collections?.chains?.ghost_echo, TEST_KEY);
      assert.deepEqual(await notices(p), ["New connection · Ghost Echo · 1 LINK"]);
      assert.ok(await p.locator(S("synergy-chain-overlay")).count() <= 1);
      assert.equal((await dump(p))[COS_KEY], undefined, "QA uses only the disposable key");

      const saved = await cosmetics(p);
      await p.reload({ waitUntil: "domcontentloaded" });
      await p.waitForFunction(() => window.__GB_LAYOUT_AUDIT__);
      await resume(p);
      assert.deepEqual(await notices(p), []);
      assert.deepEqual((await cosmetics(p)).collections, saved.collections);
      assert.equal((await cosmetics(p)).activeRun.id, saved.activeRun.id);
    });
  });
}

test("browser case 03 and 11: multiple chains on a quota clear", async () => {
  await withPage({
    faces: ["GHOST_FACE", "ECHO_FACE", "GOLD_FACE", "WIREBAG_FACE"],
    edit: (s) => { s.target = 10; },
  }, async (p) => {
    await score(p);
    await p.waitForFunction((k) => Object.keys(JSON.parse(localStorage.getItem(k) || "{}").collections?.chains || {}).length >= 2, TEST_KEY);
    const c = await cosmetics(p);
    assert.ok(c.collections.chains.ghost_echo);
    assert.ok(c.collections.chains.wire_feed);
    const nextJob = p.getByRole("button", { name: /NEXT JOB/ });
    for (let i = 0; i < 40 && !(await nextJob.first().isVisible().catch(() => false)); i++) {
      await p.waitForTimeout(400);
      await p.evaluate(() => {
        const a = window.__GB_LAYOUT_AUDIT__;
        if (a.isScoreOverlayVisible && a.isScoreOverlayVisible() && a.scoreOverlayCanDismiss && a.scoreOverlayCanDismiss()) a.dismissScoreOverlays();
      });
    }
    await nextJob.first().click();
    await advanceTo(p, ["SHOP", "GAMBLE"]);
    assert.equal(await p.locator("[data-gb-discovery]").count(), 0);
  });
});

test("browser case 13 and 15: bust, one newspaper strip, One More Run", async () => {
  await withPage({ ...loss, query: "goldDiscovery=1&goldDebrief=1&oneMoreRun=1" }, async (p) => {
    await score(p);
    await advanceTo(p, "RAP_SHEET");
    const c = await cosmetics(p);
    assert.ok(c.collections.chains.ghost_echo);
    assert.equal(c.badges.out_of_town, undefined);
    assert.equal(await p.locator(S("gold-newspaper-milestones")).count(), 1);
    assert.match(await p.locator(S("gold-newspaper-milestones")).innerText(), /New connection · Ghost Echo/);
    assert.match(await p.locator(S("gold-newspaper-milestones")).innerText(), /Cosmetic badge · Seeing Double/);

    await activate(p, p.locator(S("end-run-one-more")));
    await waitPhase(p, "PLAY");
    await p.waitForTimeout(1200);
    assert.equal(await p.locator("[data-gb-discovery]").count(), 0);
    const next = await cosmetics(p);
    assert.notEqual(next.activeRun.id, c.activeRun.id);
    assert.deepEqual(next.collections.chains, c.collections.chains);
  });
});

test("browser case 14 and 16: boss clear and victory record once", async () => {
  await withPage({ id: "gb1-boss", keepRound: true, chain: false, edit: (s) => { s.score = Math.ceil(s.target * 1.38) - 1; } }, async (p) => {
    const d = JSON.parse((await dump(p))[RUN_KEY]);
    await score(p);
    const c = await cosmetics(p);
    assert.ok(c.collections.bosses[d.activeBossId]);
    assert.ok(c.badges.bad_company);
  });
  await withPage({ id: "gb1-win", keepRound: true, chain: false, query: "goldDiscovery=1&goldDebrief=1" }, async (p) => {
    await score(p);
    await advanceTo(p, "VICTORY");
    const c = await cosmetics(p);
    assert.ok(c.badges.out_of_town);
    assert.ok(c.trophy);
    await p.waitForTimeout(1000);
    assert.deepEqual(await cosmetics(p), c);
  });
});

test("browser case 17: fixture and simulation modes never write the real cosmetic key", async () => {
  await withPage({ qa: false }, async (p) => {
    await score(p);
    const d = await dump(p);
    assert.equal(d[COS_KEY], undefined);
    assert.equal(d[TEST_KEY], undefined);
  });
  await withPage({ qa: true, simulation: true, muted: true }, async (p) => {
    await score(p);
    assert.equal((await dump(p))[COS_KEY], undefined);
    assert.equal((await cosmetics(p))?.collections?.chains?.ghost_echo, undefined);
    assert.deepEqual(await notices(p), []);
  });
  await withPage({ id: "gb1-tutorial", resume: false }, async (p) => {
    // case 01: opening the fresh-player flow records nothing.
    await activate(p, p.locator(S("title-play")));
    await p.waitForTimeout(1500);
    const d = await dump(p);
    assert.equal(d[COS_KEY], undefined);
    assert.equal(d[TEST_KEY], undefined);
  });
});

test("browser case 12: cosmetic storage failures do not block scoring or restart", async () => {
  for (const opts of [{ fail: "write" }, { fail: "all" }, { cosmetic: "{broken" }]) {
    await withPage({ ...opts, ...loss, query: "goldDiscovery=1&oneMoreRun=1" }, async (p) => {
      await score(p);
      await advanceTo(p, "RAP_SHEET");
      assert.deepEqual(await notices(p), []);
      if (opts.cosmetic) assert.equal((await dump(p))[TEST_KEY], "{broken");
      await activate(p, p.locator(S("end-run-one-more")));
      await waitPhase(p, "PLAY");
    });
  }
});

function fullCabinet() {
  const mk = (ids) => Object.fromEntries(ids.map((id) => [id, { firstSettlementId: "cr-1:hand:1:C", round: 1, notice: "shown" }]));
  return {
    version: 1, nextRun: 2, activeRun: null,
    collections: {
      faces: mk(Object.keys(GAME.FACE_DATABASE)),
      hardware: mk(Object.keys(GAME.DEVISES)),
      chains: mk(["blood_ripple", "ghost_echo", "fuse_spark", "wire_feed", "build_tag_link", "engine_link", "bookends_retrigger", "crowbar_cascade"]),
      bosses: mk(Object.keys(GAME.BOSSES)),
    },
    badges: { out_of_town: { firstSettlementId: "cr-1:end", runId: "cr-1" } },
    shopRuns: [], trophy: { runId: "cr-1", settlementId: "cr-1:end" }, processed: [], history: [],
  };
}

for (const viewport of [{ width: 1366, height: 768 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
  test("browser case 10 and 16: empty and complete cabinet at " + viewport.width + "x" + viewport.height, async () => {
    for (const complete of [false, true]) {
      const data = complete ? fullCabinet() : undefined;
      if (data) data.collections.hardware.RETIRED_ITEM = { firstSettlementId: "old", round: 1, notice: "shown" };
      await withPage({ id: "gb1-returning-player", resume: false, viewport, cosmetic: data }, async (p) => {
        await activate(p, p.locator(S("title-play")));
        await waitPhase(p, "LINEUP");
        await activate(p, p.locator(S("lineup-safehouse")));
        await waitPhase(p, "SAFEHOUSE");
        const beforeOpen = await dump(p);
        const opener = p.locator(S("gold-cabinet-open"));
        assert.equal(await opener.count(), 1);
        assert.match(await opener.innerText(), /FILE CABINET/);
        assert.equal(await p.locator(S("end-run-one-more")).count(), 0);
        await opener.focus();
        await p.keyboard.press("Enter");
        const cabinet = p.locator(S("gold-cabinet"));
        await cabinet.waitFor({ state: "visible" });

        for (const [tab, total] of [["faces", 12], ["hardware", 14], ["chains", 8], ["bosses", 6]]) {
          const t = p.locator('[data-gb-cabinet-tab="' + tab + '"]');
          await t.click();
          assert.equal(await t.getAttribute("aria-selected"), "true");
          assert.equal(await cabinet.locator("[data-gb-cabinet-entry]").count(), total, tab);
          assert.match(await cabinet.innerText(), new RegExp((complete ? total : 0) + " of " + total + " discovered"));
          if (!complete) {
            assert.equal(await cabinet.locator("[data-gb-cabinet-entry] img").count(), 0, "undiscovered art is not loaded");
            assert.match(await cabinet.innerText(), /UNDISCOVERED/);
            assert.doesNotMatch(await cabinet.innerText(), /THE BOUNCER|THE RAID/);
          } else if (tab === "hardware") {
            const knuckles = cabinet.locator('[data-gb-cabinet-entry="BRASS_KNUCKLES"]');
            assert.equal(await knuckles.locator("img").count(), 0);
            assert.match(await knuckles.innerText(), /BRASS KNUCKLES/i);
          }
        }
        assert.equal(await cabinet.getByText("FIRST ESCAPE", { exact: true }).count(), complete ? 1 : 0);
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
        await p.locator('[data-gb-cabinet-tab="bosses"]').focus();
        await p.keyboard.press("Home");
        assert.equal(await p.locator('[data-gb-cabinet-tab="faces"]').getAttribute("aria-selected"), "true");
        await p.keyboard.press("Escape");
        await cabinet.waitFor({ state: "hidden" });
        assert.equal(await phase(p), "SAFEHOUSE");
        assert.equal(await opener.evaluate((el) => el === document.activeElement), true);
        assert.deepEqual(await dump(p), beforeOpen, "viewing the cabinet writes nothing");
      });
    }
  });
}

test("browser case 09: buying hardware and carving record only completed actions", async () => {
  await withPage({
    chain: false,
    edit: (s) => {
      s.phase = "SHOP"; s.gold = 200;
      s.shopItems = [plain(GAME.DEVISES.ENGINE), plain(GAME.FACE_DATABASE.GHOST_FACE)];
    },
  }, async (p) => {
    await waitPhase(p, "SHOP");
    const card = (name) => p.locator(".shop-item-card").filter({ has: p.locator(".shop-item-card__title", { hasText: name }) });
    await card("The Engine").locator(S("shop-buy-button")).click();
    await p.waitForFunction((k) => JSON.parse(localStorage.getItem(k) || "{}").collections?.hardware?.ENGINE, TEST_KEY);
    await card("GHOST").locator(S("shop-buy-button")).click();
    await waitPhase(p, "CARVING");
    assert.equal((await cosmetics(p))?.collections?.faces?.GHOST_FACE, undefined);
    await p.getByText("BONE 3", { exact: true }).locator("xpath=ancestor::button[1]").click();
    await p.getByText("FACE 1", { exact: true }).locator("xpath=ancestor::button[1]").click();
    await p.waitForFunction((k) => JSON.parse(localStorage.getItem(k) || "{}").collections?.faces?.GHOST_FACE, TEST_KEY);
    assert.ok((await cosmetics(p)).badges.first_cut);
  });
});

test("browser case 04 and 18: first-round payout is the same with discovery off and on", async () => {
  const results = [];
  for (const query of ["", "goldDiscovery=1", ALL, "goldProgress=1"]) {
    await withPage({ query, edit: (s) => { s.round = 1; s.score = 0; s.target = 500; s.hands = 3; } }, async (p) => {
      await score(p);
      const d = await dump(p);
      for (const k of [RUN_KEY, META_KEY, SETTINGS_KEY]) assert.doesNotMatch(d[k] || "", /goldDiscovery|goldIdentity|goldProgress|goldFlavour/);
      const r = d[RUN_KEY] ? JSON.parse(d[RUN_KEY]) : null;
      results.push({
        meta: d[META_KEY] ? JSON.parse(d[META_KEY]) : null,
        run: r && { phase: r.phase, round: r.round, score: r.score, target: r.target, hands: r.hands, gold: r.gold, debt: r.debt,
          history: r.history.map(({ id, ...h }) => h), inventory: r.inventory, dice: r.dice },
      });
    });
  }
  for (const r of results.slice(1)) assert.deepEqual(r, results[0]);
});

test("static: G4 pure block does not call scoring, settlement or gameplay storage", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const a = html.indexOf("/* GB-G4-PURE-START */"), b = html.indexOf("/* GB-G4-PURE-END */");
  assert.ok(a >= 0 && b > a);
  assert.doesNotMatch(html.slice(a, b), /calculateScore\s*\(|saveMetaState\s*\(|updateMeta\s*\(|saveSavedRun\s*\(|awardLaunderedCash\s*\(|Math\.random\s*\(|sacrificeBonusRef|setTimeout\s*\(|setInterval\s*\(/);
  const start = html.indexOf('<script type="text/babel">');
  assert.ok(start >= 0 && a > start && b < html.indexOf("<\/script>", start), "G4 remains inside the approved block");
});
