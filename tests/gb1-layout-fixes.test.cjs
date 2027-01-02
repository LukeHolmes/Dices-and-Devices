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
// GOLD-16: goldLayoutFixes default-off parity and checks for each layout fix.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), path = require("path"), vm = require("vm");
const H = require("./helpers/g5.cjs");
const fx = require("./fixtures/runs.cjs");
const { createGame, plain } = require("./helpers/game.cjs");
const ROOT = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const START = "\n    /* GOLD-16: default-off presentation fixes */";
const END_MARK = "    /* GOLD-16 end */\n\n";
const a = html.indexOf(START), b = html.indexOf(END_MARK, a);
assert.ok(a >= 0 && b > a, "GOLD-16 block exists");
const block = html.slice(a, b + END_MARK.length);
const stripped = html.slice(0, a) + html.slice(b + END_MARK.length);
const ALL = "oneMoreRun=1&goldDebrief=1&goldGuidance=1&goldReceipt=1&goldShopMatch=1&goldDiscovery=1&goldProgress=1&goldFlavour=1";
const ON = ALL + "&goldLayoutFixes=1";
const api = createGame(fx.snapshot()).api;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let e, base;
// Main 23af101 is available in local full clones. The stripped candidate is always checked too.
// GOLD-22: compare against current main 23af101, which includes the Visuals CSS fixes from #189-#195.
const MAIN = "23af1018adad1029c2d744a93892215401037d5c";
let mainBase = null, mainTmp = null;
before(async () => {
  e = await H.env(); base = await e.serve(ROOT);
  let mainHtml;
  try {
    mainHtml = require("child_process").execFileSync("git", ["show", MAIN + ":index.html"], { cwd: ROOT, maxBuffer: 20 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
  } catch (_) { return; }
  mainTmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "gb-layout-main-"));
  for (const name of fs.readdirSync(ROOT)) {
    if (name === "index.html" || name === ".git" || name === "node_modules") continue;
    fs.symlinkSync(path.join(ROOT, name), path.join(mainTmp, name));
  }
  fs.writeFileSync(path.join(mainTmp, "index.html"), mainHtml);
  mainBase = await e.serve(mainTmp);
});
after(async () => { if (e) await e.close(); });


after(() => { if (mainTmp) fs.rmSync(mainTmp, { recursive: true, force: true }); });

function fixture(kind) {
  if (kind === "safehouse") return H.fixture("gb1-returning-player");
  if (kind === "bust") return H.fixture("gb1-ordinary-loss");
  const st = H.fixture("gb1-saved-mid-run");
  if (kind === "shop") {
    const s = plain(api.normalizeSavedRun(fx.shop()));
    const list = Array.isArray(api.FACE_DATABASE) ? api.FACE_DATABASE : Object.values(api.FACE_DATABASE);
    s.shopItems = ["ECHO_FACE", "GOLD_FACE", "MULT_FACE"].map(id => plain(list.find(x => x.id === id)));
    s.gold = 45;
    st[H.RUN] = plain(api.normalizeSavedRun(s));
  }
  return st;
}

async function use(kind, query, width, height, fn, opts = {}) {
  const st = fixture(kind);
  if (st[H.SETTINGS]) st[H.SETTINGS].reducedMotionPref = true;
  if (opts.shopTip && st[H.SETTINGS]) Object.assign(st[H.SETTINGS], { skippedAlleyIntro: false, tutorialCompleted: false, skippedTips: false, tipSeenShop: false });
  const mobile = width < 600 || height < 450;
  const ctx = await e.browser.newContext({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile, reducedMotion: "reduce", deviceScaleFactor: opts.zoom ? 2 : 1 });
  const p = await ctx.newPage();
  p.setDefaultTimeout(15000);
  const errors = [];
  p.on("pageerror", err => errors.push(err.message));
  try {
    await p.addInitScript(({ st }) => {
      window.__GB_G4_TEST_PROFILE__ = true;
      let seed = 12345;
      Math.random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
      for (const [k, v] of Object.entries(st)) localStorage.setItem(k, JSON.stringify(v));
    }, { st });
    let origin = base;
    if (opts.main) origin = mainBase;
    else if (opts.host || opts.stripped) {
      origin = opts.host ? "https://" + opts.host : base;
      await p.route(url => url.pathname === "/index.html", async route => {
        const response = await route.fetch({ url: base + "/index.html" });
        await route.fulfill({ response, ...(opts.stripped ? { body: stripped } : {}) });
      });
    }
    await p.goto(origin + gb22GoldOff("/index.html?layoutAudit=1" + (query ? "&" + query : "")), { waitUntil: "domcontentloaded", timeout: 90000 });
    await p.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, null, { timeout: 90000 });
    await sleep(300);
    if (kind === "safehouse") {
      await p.locator('[data-layout-key="title-play"]').click();
      await p.locator('[data-layout-key="lineup-safehouse"]').click();
      await p.locator('[data-layout-key="safehouse-card"]').waitFor();
    } else await p.evaluate(() => window.__GB_LAYOUT_AUDIT__.resumeSavedRun());
    await sleep(1000);
    for (let i = 0; i < 4 && await p.locator('[aria-label="Story panel"]').count(); i++) {
      await p.keyboard.press("Space"); await sleep(300);
    }
    if (kind === "sheet" || kind === "bust") {
      const o = p.locator('[data-layout-key="mobile-score-sheet-open"]');
      if (await o.count() && await o.first().isVisible()) await o.first().click();
      await sleep(400);
    }
    if (kind === "bust") {
      await p.locator('button[data-payout-row="C"]').first().evaluate(el => el.click());
      const until = Date.now() + 30000;
      while (Date.now() < until) {
        const s = await p.evaluate(() => ({
          phase: document.getElementById("root-gutterbones").getAttribute("data-phase"),
          story: !!document.querySelector('[aria-label="Story panel"]'),
          can: !!window.__GB_LAYOUT_AUDIT__.scoreOverlayCanDismiss?.()
        }));
        if (s.phase === "RAP_SHEET" && !s.story) break;
        if (s.story) await p.keyboard.press("Space");
        else if (s.can) await p.evaluate(() => window.__GB_LAYOUT_AUDIT__.dismissScoreOverlays());
        await sleep(350);
      }
      await sleep(1500);
      const gate = p.locator('[data-layout-key="rap-reveal-gate"]');
      for (let i = 0; i < 20 && await gate.count(); i++) {
        if (/TAP TO CONTINUE/.test(await gate.innerText())) await p.mouse.click(30, 30);
        await sleep(300);
      }
      await sleep(600);
    }
    await fn(p);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
}

async function get(p, selector, clip = false) {
  return await p.evaluate(({ selector, clip }) => [...document.querySelectorAll(selector)].flatMap(el => {
    const r = el.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1 || getComputedStyle(el).visibility === "hidden") return [];
    let x = r.left, y = r.top, right = r.right, bottom = r.bottom;
    if (clip) {
      x = Math.max(0, x); y = Math.max(0, y); right = Math.min(innerWidth, right); bottom = Math.min(innerHeight, bottom);
      for (let child = el, parent = el.parentElement; parent; child = parent, parent = parent.parentElement) {
        if (getComputedStyle(child).position === "fixed") break;
        const s = getComputedStyle(parent), pr = parent.getBoundingClientRect();
        if (s.overflowX !== "visible") { x = Math.max(x, pr.left); right = Math.min(right, pr.right); }
        if (s.overflowY !== "visible") { y = Math.max(y, pr.top); bottom = Math.min(bottom, pr.bottom); }
      }
      if (right - x <= 1 || bottom - y <= 1) return [];
    }
    return [{ x, y, right, bottom, w: right - x, h: bottom - y, text: (el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 70) }];
  }), { selector, clip });
}
const overlap = (a, b) => !!(a && b && Math.min(a.right, b.right) - Math.max(a.x, b.x) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y) > 1);
const S = k => '[data-layout-key="' + k + '"]';

async function contrasts(p, selector) {
  return await p.evaluate(selector => [...document.querySelectorAll(selector)].flatMap(el => {
    const r = el.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1) return [];
    const rgba = c => {
      const m = (c || "").match(/rgba?\(([^)]+)\)/);
      if (!m) return [0, 0, 0, 0];
      const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      return [v[0], v[1], v[2], v.length > 3 ? v[3] : 1];
    };
    const layers = [];
    let opacity = 1;
    for (let n = el; n; n = n.parentElement) {
      const s = getComputedStyle(n);
      opacity *= Number(s.opacity);
      const c = rgba(s.backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] === 1) break;
    }
    let bg = [18, 17, 19];
    for (const c of layers.reverse()) bg = bg.map((v, i) => c[i] * c[3] + v * (1 - c[3]));
    const s = getComputedStyle(el), f = rgba(s.webkitTextFillColor || s.color);
    const alpha = f[3] * opacity;
    const fg = bg.map((v, i) => f[i] * alpha + v * (1 - alpha));
    const lum = c => c.map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
    const l1 = lum(fg), l2 = lum(bg);
    return [{ text: (el.innerText || "").slice(0, 50), ratio: +((Math.max(l1, l2) + .05) / (Math.min(l1, l2) + .05)).toFixed(2), size: parseFloat(s.fontSize) }];
  }), selector);
}

test("goldLayoutFixes is on by default on every host and goldLayoutFixes=0 turns it off (GOLD-22)", () => {
  // GOLD-22: goldLayoutFixes is ON by default on every host, production included. Updated from "off by default".
  const check = (hostname, search) => {
    const attrs = {};
    const root = { setAttribute: (k, v) => { attrs[k] = v; }, style: { getPropertyValue: () => "", setProperty() {} }, querySelector: () => null };
    let added = 0;
    const win = { location: { hostname, search }, innerHeight: 800, addEventListener() {}, matchMedia: () => ({ matches: false }) };
    class Obs { observe() {} disconnect() {} }
    const doc = { getElementById: id => id === "root-gutterbones" ? root : null, createElement: () => ({}), head: { appendChild() { added++; } } };
    const g2 = html.indexOf("    const gbG2Switch = ");
    const g2end = html.indexOf("    const gbG2Num = ", g2);
    assert.ok(g2 >= 0 && g2end > g2);
    vm.runInNewContext(html.slice(g2, g2end) + "\n" + block, { window: win, document: doc, URLSearchParams, MutationObserver: Obs, ResizeObserver: Obs });
    return added === 1 && attrs["data-gb-layout-fixes"] === "1";
  };
  for (const h of ["localhost", "127.0.0.1", "auditrelease-git-gb1-layout-fixes-team.vercel.app"]) {
    assert.equal(check(h, "?goldLayoutFixes=1"), true, h);
    for (const q of ["", "?goldLayoutFixes=true", "?" + ALL]) assert.equal(check(h, q), true, h + q);
    assert.equal(check(h, "?goldLayoutFixes=0"), false, h);
  }
  for (const h of ["coldforge.tech", "auditrelease.vercel.app", "auditrelease-git-main-holmeslukej-2774s-projects.vercel.app", "example.com"]) {
    assert.equal(check(h, "?goldLayoutFixes=1"), true, h);
    assert.equal(check(h, ""), true, h);
    assert.equal(check(h, "?goldLayoutFixes=0"), false, h);
  }
  const head = html.slice(0, html.indexOf('<script type="text/babel">'));
  assert.equal(head.includes("goldLayoutFixes") || head.includes("data-gb-layout-fixes"), false);
  assert.doesNotMatch(block, /Math\.random\s*\(|localStorage|sessionStorage/);
});


async function signature(p) {
  return await p.evaluate(() => {
    const root = document.getElementById("root-gutterbones");
    const run = JSON.parse(localStorage.getItem("gutterbones1977:run:v1") || "null");
    const layout = [...root.querySelectorAll('[data-layout-key]')].flatMap(el => {
      const r = el.getBoundingClientRect(), c = getComputedStyle(el);
      if (r.width <= 1 || r.height <= 1 || c.visibility === "hidden") return [];
      return [{ key: el.getAttribute("data-layout-key"), rect: [r.left, r.top, r.width, r.height].map(Math.round), color: c.color, background: c.backgroundColor, display: c.display, position: c.position }];
    });
    return {
      injected: !!document.getElementById("gb-layout-fixes-styles") || root.hasAttribute("data-gb-layout-fixes") || (root.getAttribute("style") || "").includes("--gb-layout-"),
      phase: root.getAttribute("data-phase"),
      layout,
      run: run && { phase: run.phase, score: run.score, gold: run.gold, hands: run.hands, dice: run.dice.map(d => d.value), shop: (run.shopItems || []).map(i => [i.id, i.cost]) },
      storage: Object.keys(localStorage).sort()
    };
  });
}

for (const [kind, w, h] of [["sheet", 390, 844], ["shop", 768, 1024]]) {
  test("off by default: " + kind + " matches main and the build without layout fixes", async t => {
    let expected;
    if (mainBase) await use(kind, "", w, h, async p => { expected = await signature(p); }, { main: true });
    else {
      t.diagnostic("Main commit is unavailable in this checkout; comparing with the candidate with the GOLD-16 block removed.");
      await use(kind, "", w, h, async p => { expected = await signature(p); }, { stripped: true });
    }
    assert.equal(expected.injected, false);
    assert.ok(expected.layout.length > 0);
    for (const [query, opts] of [["", {}], ["goldLayoutFixes=0", {}], ["goldLayoutFixes=0", { host: "auditrelease.vercel.app" }]]) {
      await use(kind, query, w, h, async p => {
        const actual = await signature(p);
        assert.equal(actual.injected, false);
        assert.deepEqual(actual, expected, query || "default");
      }, opts);
    }
  });
}

test("layout fixes are injected from text/babel and add no game timing, RNG or storage", () => {
  const open = html.indexOf('<script type="text/babel">'), close = html.indexOf("<\/script>", open);
  assert.ok(a > open && b < close);
  assert.doesNotMatch(html.slice(0, open) + html.slice(close), /GOLD-16|gb-layout-fixes-styles/);
  for (const token of ["calculateScore(", "sacrificeBonusRef", "Math.random", "setTimeout", "setInterval"])
    assert.equal(html.split(token).length, stripped.split(token).length, token);
  assert.doesNotMatch(block, /requestAnimationFrame|setTimeout|setInterval/);
});

test("#1 phone cash and side-bet text have readable contrast", async () => {
  for (const [w, h] of [[360, 640], [390, 844]]) await use("play", ON, w, h, async p => {
    const cash = await contrasts(p, ".play-status-segment--cash, .play-status-segment--cash *");
    assert.ok(cash.length > 0, "cash is visible");
    for (const c of cash) {
      assert.ok(c.ratio >= 4.5, JSON.stringify(c));
      assert.ok(c.size >= 14, JSON.stringify(c));
    }
    const side = await contrasts(p, S("side-wager-row") + " button");
    for (const c of side) assert.ok(c.ratio >= 4.5, JSON.stringify(c));
  });
  await use("play", ON, 768, 1024, async p => {
    const c = await contrasts(p, S("side-wager-row"));
    assert.equal(c.length, 1);
    assert.ok(c[0].ratio >= 4.5, JSON.stringify(c));
  });
});

test("#2 ROLL 'EM stays below the phone score sheet and every row can scroll into view", async () => {
  for (const [w, h] of [[390, 844], [360, 640]]) await use("sheet", ON, w, h, async p => {
    const result = await p.evaluate(() => {
      const sheet = document.querySelector('[data-layout-key="play-mobile-score-sheet"]');
      const roll = document.querySelector('[data-layout-key="play-roll-btn"]');
      const rows = [...sheet.querySelectorAll('[data-layout-key^="payout-row-"]')].filter(el => el.getAttribute('data-payout-row') !== 'more');
      const box = sheet.querySelector(".payout-sheet-rows");
      const r = roll.getBoundingClientRect();
      const hits = [];
      for (const row of rows) {
        row.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
        const a = row.getBoundingClientRect(), b = box.getBoundingClientRect();
        const hit = document.elementFromPoint(a.left + a.width / 2, a.top + a.height / 2);
        hits.push({ row: row.getAttribute("data-layout-key"), top: a.top, bottom: a.bottom, inside: a.height > 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1, hit: !!hit && row.contains(hit) });
      }
      return { sheetBottom: sheet.getBoundingClientRect().bottom, rollTop: r.top, padding: parseFloat(getComputedStyle(box).scrollPaddingBottom), hits };
    });
    assert.ok(result.sheetBottom <= result.rollTop + 1, JSON.stringify(result));
    assert.ok(result.padding >= 20);
    assert.ok(result.hits.length >= 6, JSON.stringify(result));
    assert.ok(result.hits.some(x => x.row === "payout-row-TOK"));
    for (const x of result.hits) {
      assert.ok(x.bottom <= result.rollTop + 1 && x.inside && x.hit, JSON.stringify(x));
    }
  });
});

async function openInspect(p) {
  const button = p.locator(S("shop-inspect-offer")).first();
  await button.waitFor({ state: "attached" });
  await button.evaluate(el => el.click());
  await p.locator(S("shop-bone-inspection-strip")).waitFor({ state: "visible" });
  await sleep(300);
}
async function inspection(p) {
  return await p.evaluate(() => {
    const el = document.querySelector('[data-layout-key="shop-bone-inspection-strip"]');
    const r = el.getBoundingClientRect();
    const bones = [...el.querySelectorAll('[data-layout-key^="shop-inspect-bone-"]')];
    return {
      top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height,
      focused: document.activeElement === el, tabindex: el.getAttribute("tabindex"),
      bones: bones.map(b => {
        const q = b.getBoundingClientRect(), hit = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
        return { key: b.getAttribute("data-layout-key"), hit: !!hit && b.contains(hit) };
      })
    };
  });
}

test("#4 shop routes do not cover Inspect at 768x1024", async () => {
  await use("shop", ON, 768, 1024, async p => {
    await openInspect(p);
    const inspect = (await get(p, S("shop-bone-inspection-strip")))[0];
    const routes = (await get(p, S("shop-routes-panel"), true))[0];
    assert.ok(inspect, "Inspect is present");
    assert.equal(overlap(inspect, routes), false, JSON.stringify({ inspect, routes }));
    const info = await inspection(p);
    assert.equal(info.bones.length, 5);
    assert.ok(info.bones.every(b => b.hit), JSON.stringify(info));
  });
});

test("#9 ROLL 'EM does not cover the dice at 844x390", async () => {
  await use("play", ON, 844, 390, async p => {
    const roll = (await get(p, S("play-roll-btn")))[0];
    const dice = await get(p, S("play-dice-lane") + " .bone-die-btn");
    assert.ok(roll);
    assert.equal(dice.length, 5);
    for (const d of dice) assert.equal(overlap(roll, d), false, JSON.stringify({ roll, d }));
    assert.ok(roll.y >= 0 && roll.bottom <= 391, JSON.stringify(roll));
    for (const d of dice) assert.ok(d.y >= 0 && d.bottom <= 391, JSON.stringify(d));
  });
});

test("#11 the tablet ledger is wider and keeps hand names on one line", async () => {
  for (const w of [768, 1023]) {
    let before;
    await use("play", "", w, 1024, async p => { before = (await get(p, S("play-ledger-column")))[0]; });
    await use("play", ON, w, 1024, async p => {
      const ledger = (await get(p, S("play-ledger-column")))[0];
      const alley = (await get(p, S("play-alley")))[0];
      assert.ok(ledger && before && ledger.w >= 270 && ledger.w > before.w, JSON.stringify({ before, ledger }));
      assert.equal(overlap(ledger, alley), false);
      const names = await p.locator(S("play-ledger-column") + " .score-row-name").evaluateAll(els => els.filter(el => el.getBoundingClientRect().width > 0).map(el => {
        const range = document.createRange(); range.selectNodeContents(el);
        return { text: el.textContent, lines: [...range.getClientRects()].filter(r => r.width > 0).length, overflow: el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).display !== "inline" };
      }));
      assert.ok(names.length > 0);
      for (const n of names) assert.ok(n.lines <= 1 && !n.overflow, JSON.stringify(n));
    });
  }
});

test("#13 with only goldLayoutFixes on, the original bust record is readable", async () => {
  for (const [w, h] of [[390, 844], [1366, 768]]) await use("bust", "goldLayoutFixes=1", w, h, async p => {
    assert.equal(await p.locator(S("gold-newspaper")).count(), 0);
    const c = await contrasts(p, [S("rap-sheet-header"), S("rap-sheet-stat-row"), S("rap-sheet-run-summary"), S("rap-sheet-archetype")].join(","));
    assert.ok(c.length >= 5, JSON.stringify(c));
    for (const x of c) assert.ok(x.ratio >= 4.5, JSON.stringify(x));
    // The separate unlock notification can cover the header; dismiss it before checking the record.
    const dismiss = p.locator('[data-layout-key="unlock-toast"] [data-layout-key="toast-dismiss"]');
    if (await dismiss.count()) {
      await dismiss.click();
      await dismiss.waitFor({ state: "detached" });
    }
    const hit = await p.locator(S("rap-sheet-header")).evaluate(el => {
      const r = el.getBoundingClientRect(), h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!h && !!h.closest('[data-layout-key="rap-sheet"]');
    });
    assert.equal(hit, true, "the record is above the underlying scene");
  });
  await use("bust", ON, 390, 844, async p => {
    assert.equal(await p.locator(S("gold-newspaper")).count(), 1);
  });
});

test("#14 Safehouse scrolls as a whole at 200% zoom", async () => {
  for (const [w, h] of [[195, 422], [683, 384]]) await use("safehouse", ON, w, h, async p => {
    const r = await p.evaluate(() => {
      const screen = document.querySelector(".safehouse-screen"), card = document.querySelector('[data-layout-key="safehouse-card"]');
      const items = [...card.querySelectorAll(".paper-card")];
      screen.scrollTop = 0;
      const top = card.getBoundingClientRect().top;
      screen.scrollTop = screen.scrollHeight;
      const end = card.getBoundingClientRect().bottom;
      return {
        overflow: getComputedStyle(screen).overflowY, scroll: screen.scrollHeight, client: screen.clientHeight,
        horizontal: screen.scrollWidth - screen.clientWidth, top, end, viewport: innerHeight,
        items: items.map(el => ({ height: el.clientHeight, overflow: el.scrollHeight - el.clientHeight, cardsOverlap: false })),
        overlaps: items.some((el, i) => items.slice(i + 1).some(other => {
          const a = el.getBoundingClientRect(), b = other.getBoundingClientRect();
          return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
        }))
      };
    });
    assert.equal(r.overflow, "auto", JSON.stringify(r));
    assert.ok(r.scroll > r.client, JSON.stringify(r));
    assert.ok(r.horizontal <= 1 && !r.overlaps, JSON.stringify(r));
    assert.ok(r.end <= r.viewport + 1, "the bottom of Safehouse is reachable: " + JSON.stringify(r));
    assert.ok(r.items.length > 0);
    for (const i of r.items) assert.ok(i.height > 0 && i.overflow <= 1, JSON.stringify(i));
  }, { zoom: true });
});

test("#15 Inspect opens inside the viewport and receives focus", async () => {
  for (const [w, h] of [[360, 640], [390, 844], [844, 390]]) await use("shop", ON, w, h, async p => {
    await openInspect(p);
    const i = await inspection(p);
    assert.equal(i.focused, true, JSON.stringify(i));
    assert.equal(i.tabindex, "-1");
    assert.ok(i.top >= -1 && i.left >= -1 && i.right <= w + 1, JSON.stringify(i));
    assert.ok(i.bottom <= h + 1 || (i.height > h && i.top <= 16), JSON.stringify(i));
    assert.ok(i.bones.every(b => b.hit), JSON.stringify(i));
  });
});

test("#16 the shop introductory banner is in normal flow above the shop", async () => {
  for (const [w, h] of [[1366, 768], [390, 844], [844, 390]]) await use("shop", ON, w, h, async p => {
    await p.locator(S("mechanic-toast")).waitFor({ state: "visible" });
    const r = await p.evaluate(() => {
      const stack = document.querySelector(".toast-stack-root");
      const shell = stack.parentElement.querySelector(":scope > .gb-app-shell");
      return { position: getComputedStyle(stack).position, bottom: stack.getBoundingClientRect().bottom, top: stack.getBoundingClientRect().top, shopTop: shell.getBoundingClientRect().top };
    });
    assert.equal(r.position, "relative");
    assert.ok(r.top >= 0 && r.bottom <= r.shopTop + 1, JSON.stringify(r));
    const banners = await get(p, ".toast-stack-root > *", true);
    const content = await get(p, S("shop-layout") + ", .shop-item-card", true);
    assert.ok(banners.length && content.length);
    for (const b of banners) for (const c of content) assert.equal(overlap(b, c), false, JSON.stringify({ b, c }));
  }, { shopTip: true });
});

test("#9 landscape sign, rolls indicator and pill tray are separate and readable", async () => {
  for (const [w, h] of [[844, 390], [768, 360], [1024, 500]]) await use("play", ON, w, h, async p => {
    const selector = S("play-alley") + " > div.top-5.font-marker";
    const sign = (await get(p, selector))[0];
    const alley = (await get(p, S("play-alley")))[0];
    const rolls = (await get(p, S("play-rolls-pips")))[0];
    const pill = (await get(p, S("play-pill-tray")))[0];
    const roll = (await get(p, S("play-roll-btn")))[0];
    assert.ok(sign && alley && rolls && pill && roll, w + "x" + h);
    assert.equal(overlap(sign, rolls), false, JSON.stringify({ w, h, sign, rolls }));
    assert.ok(sign.x >= alley.x && sign.right <= alley.right && sign.y >= alley.y && sign.bottom <= alley.bottom);
    const text = await p.locator(selector).evaluate(el => {
      const r = document.createRange(); r.selectNodeContents(el);
      const b = r.getBoundingClientRect();
      return { x: b.left, y: b.top, right: b.right, bottom: b.bottom };
    });
    assert.equal(overlap(text, rolls), false, JSON.stringify({ text, rolls }));
    assert.ok(text.x >= sign.x - 1 && text.right <= sign.right + 1, JSON.stringify({ text, sign }));
    assert.equal(overlap(pill, roll), false);
    for (const d of await get(p, S("play-dice-lane") + " .bone-die-btn")) {
      assert.equal(overlap(pill, d), false);
      assert.equal(overlap(rolls, d), false);
    }
    const backgrounds = await p.evaluate(() => [
      '[data-layout-key="play-pill-tray-row"]', '[data-layout-key="play-pill-tray"]'
    ].map(q => getComputedStyle(document.querySelector(q)).backgroundColor));
    for (const bg of backgrounds) assert.equal(bg, "rgb(7, 20, 27)");
    const hit = await p.locator(S("play-pill-tray")).evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    });
    assert.ok(hit);
  });
  // Main #189 gives the landscape pill tray row its own dark background, even with Gold layout fixes off.
  // With the switch off, the candidate must inject no layout fixes and exactly match current main.
  const pillBackground = p => p.locator(S("play-pill-tray-row")).evaluate(el => getComputedStyle(el).backgroundColor);
  let expectedPillBackground;
  await use("play", "", 844, 390, async p => { expectedPillBackground = await pillBackground(p); }, mainBase ? { main: true } : { stripped: true });
  assert.equal(expectedPillBackground, "rgb(7, 20, 27)");
  await use("play", "", 844, 390, async p => {
    assert.equal(await p.locator("#gb-layout-fixes-styles").count(), 0);
    assert.equal(await pillBackground(p), expectedPillBackground);
  });
});
