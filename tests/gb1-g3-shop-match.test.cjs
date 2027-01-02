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
/** GB1977 G3 — shop compatibility hints. Synthetic fixtures; fixed test seed 12345 only. */
const { createGame, plain } = require("./helpers/game.cjs");
const fx = require("./fixtures/runs.cjs");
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


const game = createGame(fx.snapshot());
const api = game.api;
const values = (db) => Array.isArray(db) ? db : Object.values(db);
const item = (id) => {
  const v = [...values(api.FACE_DATABASE), ...values(api.DEVISES)].find((x) => x.id === id);
  assert.ok(v, id);
  return plain(v);
};
function pure() {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const extract = (name, names) => {
    const a = html.indexOf("/* GB-" + name + "-PURE-START */");
    const b = html.indexOf("/* GB-" + name + "-PURE-END */");
    assert.ok(a >= 0 && b > a, name + " presentation functions exist");
    return html.slice(a, b);
  };
  const ctx = { URLSearchParams, WeakMap, Map, Set };
  vm.createContext(ctx);
  const src = extract("G2") + "\n" + extract("G3") + "\n;globalThis.api={gbG2Switch,gbG3Matches};";
  vm.runInContext(src, ctx);
  return ctx.api;
}
function state(cfg = {}) {
  const s = plain(api.normalizeSavedRun(fx.shop()));
  (cfg.carved || []).forEach((id, i) => {
    const f = item(id);
    s.dice[i].faces[5] = { id: f.id, value: f.value, type: f.type, label: f.label, style: f.style };
  });
  s.inventory = (cfg.inventory || []).map(item);
  s.shopItems = (cfg.offers || ["ECHO_FACE", "GOLD_FACE", "ENGINE", "MULT_FACE"]).map(item);
  s.gold = cfg.gold ?? 200;
  if (cfg.edit) cfg.edit(s);
  return plain(api.normalizeSavedRun(s));
}
const pairs = (s, id, extra = {}) => Array.from(pure().gbG3Matches(item(id), { dice: s.dice, inventory: s.inventory, sold: false, ...extra })).map((m) => m.pair);
const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
function assertWording(texts) {
  for (const t of texts) {
    assert.match(clean(t), /^[^:]+: compatible, when .+/);
    assert.doesNotMatch(t.replaceAll("+$2 CASH", "Gold"), /activated|guarantee|will (pay|give|earn)|\+\$|best buy/i);
  }
}

test("switch is on by default on every host and goldShopMatch=0 turns it off (GOLD-22)", () => {
  // GOLD-22: goldShopMatch is ON by default on every host, production included. Updated from "off by default".
  const g = pure();
  const on = (hostname, search) => g.gbG2Switch({ location: { hostname, search } }, "goldShopMatch");
  for (const h of ["localhost", "127.0.0.1", "::1", "", "auditrelease-git-gb1-g3-shop-match-team.vercel.app", "coldforge.tech", "auditrelease.vercel.app", "auditrelease-abc123.vercel.app", "x-git-y.vercel.app.example.com", "example.com"]) {
    assert.equal(on(h, "?goldShopMatch=1"), true, h);
    assert.equal(on(h, ""), true, h);
    assert.equal(on(h, "?goldShopMatch=0"), false, h);
    assert.equal(on(h, "?goldReceipt=1&goldGuidance=1"), true, h);
    assert.equal(on(h, "?goldReceipt=0&goldGuidance=0"), true, h);
  }
});

test("matches use carved faces and carried hardware in both directions", () => {
  assert.deepEqual(pairs(state({ carved: ["GHOST_FACE"] }), "ECHO_FACE"), ["ghost_echo"]);
  assert.deepEqual(pairs(state({ carved: ["ECHO_FACE"] }), "GHOST_FACE"), ["ghost_echo"]);
  assert.deepEqual(pairs(state({ carved: ["WIREBAG_FACE"] }), "GOLD_FACE"), ["wire_feed"]);
  assert.deepEqual(pairs(state({ carved: ["GOLD_FACE"] }), "WIREBAG_FACE"), ["wire_feed"]);
  for (const m of ["MULT_FACE", "GOLD_FACE", "FUSE_FACE", "MARK_FACE", "DOUBLE_DOWN_FACE"]) {
    assert.deepEqual(pairs(state({ carved: [m] }), "ENGINE"), ["engine_link"]);
    assert.deepEqual(pairs(state({ inventory: ["ENGINE"] }), m), ["engine_link"]);
  }
  assert.deepEqual(pairs(state({ carved: ["GOLD_FACE", "WIREBAG_FACE"], inventory: ["ENGINE"] }), "GOLD_FACE"), ["wire_feed", "engine_link"]);
  assert.deepEqual(pairs(state({ offers: ["GHOST_FACE", "ECHO_FACE"] }), "ECHO_FACE"), []);
  assert.deepEqual(pairs(state({ inventory: ["FUSE_BOX"] }), "ENGINE"), []);
  assert.deepEqual(pairs(state({ carved: ["GHOST_FACE"] }), "BOOKENDS"), []);
  assert.deepEqual(pairs(state({ carved: ["SHIV_FACE"] }), "BLOOD_6"), []);
  assert.deepEqual(pairs(state({ carved: ["BLOOD_6"] }), "SHIV_FACE"), []);
  const pending = state({ edit: (s) => { s.dice[0].faceId = "GHOST_FACE"; s.selectedItem = item("GHOST_FACE"); } });
  pending.selectedItem = item("GHOST_FACE");
  assert.deepEqual(pairs(pending, "ECHO_FACE"), []);
});

test("suppressed, sold and unknown states hide hints without mutating input", () => {
  const s = state({ carved: ["GHOST_FACE", "WIREBAG_FACE", "MULT_FACE"], inventory: ["ENGINE"] });
  const before = JSON.stringify(s);
  assert.deepEqual(pairs(s, "ECHO_FACE", { sold: true }), []);
  assert.deepEqual(pairs(s, "ECHO_FACE", { synergyEnabled: false }), []);
  assert.deepEqual(pairs(s, "MULT_FACE", { hardwareDisabled: true }), []);
  assert.deepEqual(pairs(s, "ENGINE", { hardwareDisabled: true }), []);
  assert.deepEqual(pairs(s, "ECHO_FACE", { hardwareDisabled: true }), ["ghost_echo"]);
  const g = pure();
  assert.deepEqual(Array.from(g.gbG3Matches(null, null)), []);
  assert.deepEqual(Array.from(g.gbG3Matches(item("ECHO_FACE"), { dice: null })), []);
  const all = [];
  for (const id of ["ECHO_FACE", "GOLD_FACE", "ENGINE", "MULT_FACE"]) {
    for (const m of g.gbG3Matches(item(id), { dice: s.dice, inventory: [...s.inventory, item("MIRROR_RIG")] })) all.push(m.card, m.detail);
  }
  assert.ok(all.length >= 8);
  assertWording(all);
  assert.equal(JSON.stringify(s), before);
  const engine = g.gbG3Matches(item("ENGINE"), { dice: s.dice, inventory: s.inventory })[0];
  assert.match(engine.card, /when/);
  assert.match(engine.detail, /slot 1/i);
});

test("pure rules confirm the advertised conditions; Mirror Rig defect is recorded only", () => {
  const F = {
    G: { faceId: "GHOST_FACE", type: "ethereal", value: 0 },
    E: { faceId: "ECHO_FACE", type: "adjacent", value: 0 },
    Au: { faceId: "GOLD_FACE", type: "modifier", value: 0 },
    W: { faceId: "WIREBAG_FACE", type: "parasite", value: 0 },
  };
  const chains = (spec, inv = []) => {
    const d = fx.diceWithFaces(spec.map((s) => typeof s === "number" ? { value: s } : F[s]));
    const out = api.GutterbonesRules.calculateScore("C", d, {
      handLevels: {}, flowStreak: 0, debt: 0, inventory: inv.map((id) => ({ id })), hardwareDisabled: false, activeBoss: null,
      CATEGORIES: api.CATEGORIES, HAND_MASTERY_TUNING: { baseLevel: 1, maxLevel: 8, chipPerLevel: 5 },
      getFlowMultiplier: api.getFlowMultiplier, getHandMasteryBonus: api.getHandMasteryBonus,
      synergyTuning: { enabled: true, chainLinkingEnabled: true, maxChainPasses: 8, maxChainBonusMultPerHand: 6 },
    });
    return (out.synergyEvents || []).map((e) => e.id);
  };
  for (const l of [["G", "E", 2, 3, 4], ["E", "G", 2, 3, 4]]) assert.ok(chains(l).includes("ghost_echo"));
  assert.ok(!chains(["G", 2, "E", 3, 4]).includes("ghost_echo"));
  for (const l of [["Au", "W", 2, 3, 4], ["W", "Au", 2, 3, 4]]) assert.ok(chains(l).includes("wire_feed"));
  assert.ok(!chains(["Au", 2, "W", 3, 4]).includes("wire_feed"));
  assert.ok(!chains(["G", "E", 2, 3, 4], ["MIRROR_RIG"]).includes("ghost_echo"), "known defect remains unchanged");
});

async function open(cfg = {}, opts = {}) {
  const st = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "gb1", "gb1-saved-mid-run.json"), "utf8")).storage;
  if (!opts.play) st[RUN_KEY] = state(cfg);
  const vp = opts.viewport || DESK;
  const mobile = vp.width < 768 || vp.height < 500;
  const ctx = await browser.newContext({ viewport: vp, hasTouch: mobile, isMobile: mobile, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.__ctx = ctx;
  page.__errors = [];
  page.__mobile = mobile;
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => page.__errors.push(e.message));
  await page.addInitScript((data) => {
    if (sessionStorage.getItem("gb1g3-seeded")) return;
    sessionStorage.setItem("gb1g3-seeded", "1");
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
  await page.goto(origin + gb22GoldOff(gb22GoldOff("/index.html?layoutAudit=1" + (opts.query ? "&" + opts.query : ""))), { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, null, { timeout: 90000 });
  await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.resumeSavedRun());
  await page.waitForTimeout(1200);
  for (let i = 0; i < 4; i++) {
    if (!(await page.locator('[aria-label="Story panel"]').count())) break;
    await page.keyboard.press("Space");
    await page.waitForTimeout(600);
  }
  if (!opts.play) await page.locator(".shop-item-card").first().waitFor({ state: "attached" });
  return page;
}
async function using(cfg, opts, fn) {
  const p = await open(cfg, opts);
  try { await fn(p); assert.deepEqual(p.__errors, [], "no page errors"); }
  finally { await p.__ctx.close(); }
}
const ON = { query: "goldShopMatch=1" };
const nameOf = (id) => { const v = item(id); return v.label || v.name; };
async function findCard(p, id) {
  const prev = p.locator('button[aria-label="Previous stock page"]');
  while (await prev.count() && await prev.isEnabled()) await prev.click();
  for (let i = 0; i < 10; i++) {
    const card = p.locator(".shop-item-card").filter({ has: p.locator(".shop-item-card__title", { hasText: nameOf(id) }) });
    const n = await card.count();
    for (let j = 0; j < n; j++) {
      if (clean(await card.nth(j).locator(".shop-item-card__title").textContent()) === nameOf(id)) return card.nth(j);
    }
    const next = p.locator('button[aria-label="Next stock page"]');
    if (!(await next.count()) || !(await next.isEnabled())) break;
    await next.click();
  }
  return null;
}
async function card(p, id) {
  const c = await findCard(p, id);
  assert.ok(c, "shop card " + id);
  return c;
}
const act = async (p, loc) => { if (p.__mobile) await loc.tap(); else await loc.click(); };
const hints = async (p) => (await p.locator("[data-gb-shop-match]").allTextContents()).map(clean);
const saved = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k)), RUN_KEY);
const MIXED = { carved: ["GHOST_FACE", "WIREBAG_FACE"], inventory: ["ENGINE"], offers: ["ECHO_FACE", "GOLD_FACE", "MULT_FACE", "BOOKENDS"] };

// GOLD-22: the loader sets goldShopMatch=0 unless the test names it, so {} and goldReceipt=1 here mean explicit off.
// Production hosts now honour goldShopMatch, so the old production cases moved to the GOLD-22 production check below.
test("explicit off keeps the ordinary shop", async () => {
  for (const opts of [{}, { query: "goldShopMatch=0" }, { query: "goldReceipt=1" }, { query: "goldShopMatch=0", host: "coldforge.tech" }, { query: "goldShopMatch=0", host: "auditrelease.vercel.app" }]) {
    await using(MIXED, opts, async (p) => {
      assert.deepEqual(await hints(p), []);
      const c = await card(p, "ECHO_FACE");
      assert.match(await c.locator(".shop-item-card__syn").innerText(), /^Synergy:/);
      await c.locator('[data-layout-key="shop-inspect-offer"]').click();
      await c.locator('[data-layout-key="shop-intel-button"]').click();
      assert.deepEqual(await hints(p), []);
    });
  }
  await using(MIXED, { query: "goldShopMatch=1", host: "auditrelease-git-gb1-g3-shop-match-team.vercel.app" }, async (p) => {
    assert.equal(await (await card(p, "ECHO_FACE")).locator("[data-gb-shop-match]").count(), 1);
  });
});

for (const vp of VIEWS) {
  test("shop cards and inspection at " + vp.width + "x" + vp.height, async () => {
    await using(MIXED, { ...ON, viewport: vp }, async (p) => {
      const expected = { ECHO_FACE: "ghost_echo", GOLD_FACE: "wire_feed", MULT_FACE: "engine_link" };
      for (const [id, pair] of Object.entries(expected)) {
        const c = await card(p, id);
        const h = c.locator("[data-gb-shop-match]");
        assert.equal(await h.count(), 1);
        assert.equal(await h.getAttribute("data-gb-shop-match"), pair);
        await h.scrollIntoViewIfNeeded();
        const info = await h.evaluate((e) => {
          const r = e.getBoundingClientRect(), c = e.closest(".shop-item-card").getBoundingClientRect();
          const buy = e.closest(".shop-item-card").querySelector('[data-layout-key="shop-buy-button"]');
          const b = buy.getBoundingClientRect(), cs = getComputedStyle(e);
          return { left: r.left - c.left, right: c.right - r.right, ratio: r.width / b.width, gap: b.top - r.bottom, height: r.height, size: parseFloat(cs.fontSize), color: cs.color, bg: cs.backgroundColor, buyW: b.width, buyH: b.height };
        });
        assert.ok(info.height > 0 && info.left >= -1 && info.right >= -1, JSON.stringify(info));
        assert.ok(info.ratio >= 0.95, "hint uses the full card width: " + JSON.stringify(info));
        assert.ok(info.gap >= -1, "hint does not overlap Buy: " + JSON.stringify(info));
        assert.ok(info.size >= 11 && info.buyW > 0 && info.buyH > 0, JSON.stringify(info));
        const lum = (s) => {
          const a = s.match(/[\d.]+/g).slice(0, 3).map(Number).map((v) => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
          return .2126 * a[0] + .7152 * a[1] + .0722 * a[2];
        };
        const l1 = lum(info.color), l2 = lum(info.bg);
        assert.ok((Math.max(l1, l2) + .05) / (Math.min(l1, l2) + .05) >= 4.5, JSON.stringify(info));
        assertWording(await hints(p));
      }
      const gold = await card(p, "GOLD_FACE");
      await act(p, gold.locator('[data-layout-key="shop-inspect-offer"]'));
      const strip = p.locator('[data-layout-key="shop-bone-inspection-strip"] [data-gb-shop-match]');
      assert.deepEqual(await strip.evaluateAll((es) => es.map((e) => e.getAttribute("data-gb-shop-match"))), ["wire_feed", "engine_link"]);
      await act(p, gold.locator('[data-layout-key="shop-intel-button"]'));
      const intel = p.locator('[data-layout-key="upgrade-intel-panel"]');
      assert.deepEqual(await intel.locator("[data-gb-shop-match]").evaluateAll((es) => es.map((e) => e.getAttribute("data-gb-shop-match"))), ["wire_feed", "engine_link"]);
      assert.ok(await intel.locator("[data-gb-shop-match]").first().isVisible());
      assertWording(await hints(p));
      await act(p, intel.locator('[data-layout-key="upgrade-intel-close"]'));
      const other = await card(p, "BOOKENDS");
      assert.equal(await other.locator("[data-gb-shop-match]").count(), 0);
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      assert.ok(!JSON.stringify(await saved(p)).includes("goldShopMatch"));
    });
  });
}

test("absent, pending, removed and deferred pairs keep ordinary cards", async () => {
  await using({ offers: ["GHOST_FACE", "ECHO_FACE", "BLOOD_6", "SHIV_FACE"], carved: ["SHIV_FACE", "BLOOD_6"] }, ON, async (p) => {
    assert.deepEqual(await hints(p), []);
    assert.equal(await (await card(p, "ECHO_FACE")).locator(".shop-item-card__syn").count(), 1);
  });
  const pending = state({ offers: ["ECHO_FACE", "ENGINE"] });
  pending.selectedItem = item("GHOST_FACE");
  pending.consumables = [item("GHOST_FACE")];
  assert.deepEqual(Array.from(pure().gbG3Matches(item("ECHO_FACE"), pending)), []);
  await using({
    carved: ["WIREBAG_FACE"], offers: ["GOLD_FACE", "ECHO_FACE"],
    edit: (s) => { s.dice[1].faceId = "GHOST_FACE"; },
  }, ON, async (p) => {
    assert.equal(await (await card(p, "ECHO_FACE")).locator("[data-gb-shop-match]").count(), 0);
  });
});

test("buying and selling hardware and carving a face update current hints", async () => {
  await using({ carved: ["MULT_FACE"], offers: ["ENGINE", "GOLD_FACE", "GHOST_FACE", "ECHO_FACE"] }, ON, async (p) => {
    assert.equal(await (await card(p, "GOLD_FACE")).locator("[data-gb-shop-match]").count(), 0);
    await (await card(p, "ENGINE")).locator('[data-layout-key="shop-intel-button"]').click();
    assert.match(await p.locator('[data-layout-key="upgrade-intel-panel"] [data-gb-shop-match]').innerText(), /compatible, when/);
    await p.locator('[data-layout-key="upgrade-intel-close"]').click();

    await (await card(p, "ENGINE")).locator('[data-layout-key="shop-buy-button"]').click();
    await (await card(p, "GOLD_FACE")).locator('[data-gb-shop-match="engine_link"]').waitFor();
    assert.equal(await findCard(p, "ENGINE"), null, "purchased offer is removed");

    const gold = await card(p, "GOLD_FACE");
    await gold.locator('[data-layout-key="shop-inspect-offer"]').click();
    await p.locator(".shop-options-fence").getByRole("button", { name: /SELL/ }).click();
    await p.waitForFunction(() => !document.querySelector('[data-gb-shop-match="engine_link"]'));
    assert.equal(await p.locator('[data-layout-key="shop-bone-inspection-strip"] [data-gb-shop-match]').count(), 0);

    await (await card(p, "GHOST_FACE")).locator('[data-layout-key="shop-buy-button"]').click();
    await p.waitForFunction(() => window.__GB_LAYOUT_AUDIT__.getPhase() === "CARVING");
    await p.getByText("BONE 3", { exact: true }).locator("xpath=ancestor::button[1]").click();
    await p.getByText("FACE 1", { exact: true }).locator("xpath=ancestor::button[1]").click();
    await p.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).dice[2].faces[0].id === "GHOST_FACE", RUN_KEY);
    if (await p.evaluate(() => window.__GB_LAYOUT_AUDIT__.getPhase()) !== "SHOP")
      await p.evaluate(() => window.__GB_LAYOUT_AUDIT__.returnFromCarvingToShop());
    await (await card(p, "ECHO_FACE")).locator('[data-gb-shop-match="ghost_echo"]').waitFor();

    await p.reload({ waitUntil: "domcontentloaded" });
    await p.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, null, { timeout: 90000 });
    await p.evaluate(() => window.__GB_LAYOUT_AUDIT__.resumeSavedRun());
    await p.locator(".shop-item-card").first().waitFor({ state: "attached" });
    await (await card(p, "ECHO_FACE")).locator('[data-gb-shop-match="ghost_echo"]').waitFor();
  });
});

test("insufficient funds keeps the existing loan button", async () => {
  await using({ carved: ["GHOST_FACE"], offers: ["ECHO_FACE"], gold: 0 }, ON, async (p) => {
    const c = await card(p, "ECHO_FACE");
    assert.equal(await c.locator("[data-gb-shop-match]").count(), 1);
    assert.equal(clean(await c.locator('[data-layout-key="shop-buy-button"]').innerText()), "LOAN $16 (debt)");
    assert.equal(await c.locator('[data-layout-key="shop-buy-button"]').isDisabled(), false);
  });
});

test("fixed seed: shop offers, order and prices are identical with the switch on and off", async () => {
  const run = async (query) => {
    let result;
    await using({ ...MIXED, edit: (s) => { s.routeModifiers = { ...(s.routeModifiers || {}), shopDiscount: 0 }; } }, { query }, async (p) => {
      const initial = await p.locator(".shop-item-card").evaluateAll((cs) => cs.map((c) => ({
        title: c.querySelector(".shop-item-card__title").textContent,
        price: c.querySelector(".shop-item-card__price-tag-wrap").textContent,
        buy: c.querySelector('[data-layout-key="shop-buy-button"]').textContent,
        disabled: c.querySelector('[data-layout-key="shop-buy-button"]').disabled,
      })));
      const rounds = [];
      for (let i = 0; i < 2; i++) {
        await p.evaluate(() => {
          let x = 12345;
          window.__g3Calls = 0;
          Math.random = () => { window.__g3Calls++; x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; };
        });
        await p.locator('[data-layout-key="shop-refresh-stock"]').click();
        await p.waitForFunction(({ k, n }) => JSON.parse(localStorage.getItem(k)).shopRefreshes === n, { k: RUN_KEY, n: i + 1 });
        const s = await saved(p);
        const cards = await p.locator(".shop-item-card").evaluateAll((cs) => cs.map((c) => [
          c.querySelector(".shop-item-card__title").textContent,
          c.querySelector(".shop-item-card__price-tag-wrap").textContent,
          c.querySelector('[data-layout-key="shop-buy-button"]').textContent,
        ]));
        rounds.push({ offers: s.shopItems, rendered: cards, gold: s.gold, refreshes: s.shopRefreshes, inventory: s.inventory, dice: s.dice, shopCalls: await p.evaluate(() => window.__g3Calls) });
        if (query) {
          const any = p.locator('.shop-item-card [data-layout-key="shop-intel-button"]').first();
          if (await any.count()) { await any.click(); await p.locator('[data-layout-key="upgrade-intel-close"]').click(); }
          for (const m of await hints(p)) assertWording([m]);
        }
      }
      result = { initial, rounds };
    });
    return result;
  };
  const off = await run("");
  const on = await run("goldShopMatch=1");
  assert.ok(off.rounds[0].offers.length > 0);
  assert.ok(off.rounds[0].shopCalls > 0, "fixed RNG was used to generate offers");
  // Other presentation timers may also call Math.random, so compare the generated results exactly.
  const strip = (r) => ({ initial: r.initial, rounds: r.rounds.map(({ shopCalls, ...rest }) => rest) });
  assert.deepEqual(strip(on), strip(off));
});

test("discounted shop prices are unchanged", async () => {
  const readPrices = async (query) => {
    let out;
    await using({ ...MIXED, edit: (s) => { s.routeModifiers = { shopDiscount: 0.2 }; } }, { query }, async (p) => {
      out = await p.locator(".shop-item-card").evaluateAll((cs) => cs.map((c) => c.querySelector(".shop-item-card__price-tag-wrap").textContent + " | " + c.querySelector('[data-layout-key="shop-buy-button"]').textContent));
    });
    return out;
  };
  const off = await readPrices("");
  assert.match(off[0], /\$/);
  assert.deepEqual(await readPrices("goldShopMatch=1"), off);
});

test("desktop receipt header keeps HAND VALUE above the artwork's red underline", async () => {
  for (const vp of [DESK, { width: 1093, height: 614 }]) {
    await using({}, { play: true, query: "goldReceipt=1", viewport: vp }, async (p) => {
      const info = await p.evaluate(() => {
        const head = document.querySelector('[data-layout-key="play-ledger-column"] .matchbook-compact-head');
        const label = head.querySelector(".gb-g2-head-label");
        const title = head.querySelector("h2");
        const h = head.getBoundingClientRect(), l = label.getBoundingClientRect();
        const range = document.createRange();
        range.setStart(title.firstChild, 0); range.setEnd(title.firstChild, title.firstChild.length);
        const t = range.getBoundingClientRect();
        return { head: h.toJSON(), label: l.toJSON(), title: t.toJSON(), display: getComputedStyle(label).display };
      });
      // The red stroke in label-backing-paper.webp begins at about 75% of the image height.
      const line = info.head.top + info.head.height * 0.75;
      assert.notEqual(info.display, "none");
      assert.ok(info.label.bottom <= line, JSON.stringify(info));
      const overlap = info.title.left < info.label.right && info.label.left < info.title.right && info.title.top < info.label.bottom && info.label.top < info.title.bottom;
      assert.ok(!overlap, "title and label are separate: " + JSON.stringify(info));
    });
  }
  await using({}, { play: true, query: "goldShopMatch=1" }, async (p) => {
    assert.equal(await p.locator(".gb-g2-head-label").count(), 0);
    assert.equal(await p.locator("[data-gb-g2-receipt]").count(), 0);
  });
});
