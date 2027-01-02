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
// GOLD-19: goldAmbient default-off parity and the five decorative alley layers.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), path = require("path"), os = require("os");
const H = require("./helpers/g5.cjs");
const ROOT = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const START = '<script>\n    /* GOLD-19: default-off living alley ambience */';
const END_MARK = "    /* GOLD-19 end */\n\n</script>\n";
const a = html.indexOf(START), b = html.indexOf(END_MARK, a);
assert.ok(a >= 0 && b > a, "GOLD-19 block exists");
const block = html.slice(a, b + END_MARK.length);
const stripped = html.slice(0, a) + html.slice(b + END_MARK.length);
// GOLD-22: compare against current main 23af101, which includes the Visuals CSS fixes from #189-#195.
const MAIN = "23af1018adad1029c2d744a93892215401037d5c";
const PREVIEW = "auditrelease-git-gb1-ambient-holmeslukej-2774s-projects.vercel.app";
const ALL = "oneMoreRun=1&goldDebrief=1&goldGuidance=1&goldReceipt=1&goldShopMatch=1&goldLayoutFixes=1";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const S = k => '[data-layout-key="' + k + '"]';
let e, base, mainBase = null, mainTmp = null;

before(async () => {
  e = await H.env(); base = await e.serve(ROOT);
  let mainHtml;
  try {
    mainHtml = require("child_process").execFileSync("git", ["show", MAIN + ":index.html"], { cwd: ROOT, maxBuffer: 20 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
  } catch (_) { return; }
  mainTmp = fs.mkdtempSync(path.join(os.tmpdir(), "gb-ambient-main-"));
  for (const name of fs.readdirSync(ROOT)) {
    if (name === "index.html" || name === ".git" || name === "node_modules") continue;
    fs.symlinkSync(path.join(ROOT, name), path.join(mainTmp, name));
  }
  fs.writeFileSync(path.join(mainTmp, "index.html"), mainHtml);
  mainBase = await e.serve(mainTmp);
});
after(async () => {
  if (e) await e.close();
  if (mainTmp) fs.rmSync(mainTmp, { recursive: true, force: true });
});

async function use(query, fn, opts = {}) {
  const width = opts.width || 1366, height = opts.height || 768;
  const st = H.fixture("gb1-saved-mid-run");
  if (st[H.SETTINGS]) st[H.SETTINGS].reducedMotionPref = !!opts.gameReduced;
  const mobile = width < 768 || height <= 500;
  const ctx = await e.browser.newContext({
    viewport: { width, height }, hasTouch: mobile, isMobile: mobile,
    reducedMotion: opts.reduced ? "reduce" : "no-preference", deviceScaleFactor: 1
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(15000);
  const errors = [];
  p.on("pageerror", err => errors.push(err.message));
  try {
    await p.addInitScript(({ st }) => {
      window.__GB_G4_TEST_PROFILE__ = true;
      let seed = 12345;
      window.__ambientTestDraws = 0;
      Math.random = () => { window.__ambientTestDraws++; seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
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
    await p.goto(origin + (opts.gb22Defaults ? "/index.html?layoutAudit=1" + (query ? "&" + query : "") : gb22GoldOff("/index.html?layoutAudit=1" + (query ? "&" + query : ""))), { waitUntil: "domcontentloaded", timeout: 90000 });
    await p.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, null, { timeout: 90000 });
    await sleep(300);
    await p.evaluate(() => window.__GB_LAYOUT_AUDIT__.resumeSavedRun());
    await sleep(1000);
    for (let i = 0; i < 4 && await p.locator('[aria-label="Story panel"]').count(); i++) {
      await p.keyboard.press("Space"); await sleep(300);
    }
    await p.waitForFunction(() => document.getElementById("root-gutterbones").getAttribute("data-phase") === "PLAY");
    await sleep(300);
    await fn(p);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
}

async function state(p) {
  return p.evaluate(() => {
    const root = document.getElementById("root-gutterbones");
    const layers = [...document.querySelectorAll(".gold-ambient")];
    const effects = [...document.querySelectorAll(".gold-ambient .ga-fx")];
    const animations = effects.flatMap(el => el.getAnimations()).filter(x => /^gal/.test(x.animationName || ""));
    return {
      flag: root.getAttribute("data-gold-ambient"),
      styles: !!document.getElementById("gb-ambient-styles"),
      layers: layers.length,
      effects: effects.length,
      visible: effects.filter(el => el.getClientRects().length && getComputedStyle(el).display !== "none" && getComputedStyle(el).visibility !== "hidden").length,
      animations: animations.map(x => x.animationName + ":" + x.playState)
    };
  });
}
async function absent(p, label) {
  const s = await state(p);
  assert.equal(s.layers, 0, label);
  assert.equal(s.effects, 0, label);
  assert.deepEqual(s.animations, [], label);
}
async function noneInjected(p, label) {
  await absent(p, label);
  const s = await state(p);
  assert.equal(s.flag, null, label);
  assert.equal(s.styles, false, label);
}

async function signature(p) {
  return p.evaluate(() => {
    const root = document.getElementById("root-gutterbones");
    const layout = [...root.querySelectorAll('[data-layout-key]')].flatMap(el => {
      const r = el.getBoundingClientRect(), c = getComputedStyle(el);
      if (r.width <= 1 || r.height <= 1 || c.visibility === "hidden") return [];
      return [{ key: el.getAttribute("data-layout-key"), rect: [r.left, r.top, r.width, r.height].map(Math.round), color: c.color, background: c.backgroundColor, display: c.display, position: c.position }];
    });
    const run = JSON.parse(localStorage.getItem("gutterbones1977:run:v1") || "null");
    return {
      phase: root.getAttribute("data-phase"), layout,
      run: run && { phase: run.phase, score: run.score, gold: run.gold, hands: run.hands, dice: run.dice.map(d => d.value) },
      storage: Object.keys(localStorage).sort()
    };
  });
}

const PROTECTED = [S("play-hud"), S("play-ledger-column"), S("play-dice-lane"), S("payout-receipt-popover"), S("gold-g2-receipt"), S("score-breakdown-overlay")].join(", ");
async function geometry(p) {
  return p.evaluate(sel => {
    const box = r => ({ x: r.x, y: r.y, right: r.right, bottom: r.bottom });
    const ui = [...document.querySelectorAll(sel)].flatMap(el => {
      const r = el.getBoundingClientRect(), c = getComputedStyle(el);
      if (!r.width || !r.height || c.visibility === "hidden" || c.display === "none" || Number(c.opacity) === 0) return [];
      return [{ name: el.getAttribute("data-layout-key"), ...box(r) }];
    });
    const layer = document.querySelector(".gold-ambient");
    const effects = [];
    if (layer) {
      // Sample the whole cycle, then restore every animation to where it was.
      const animations = layer.getAnimations({ subtree: true });
      const saved = animations.map(x => x.currentTime);
      const found = new Map();
      for (let step = 0; step <= 100; step++) {
        for (const x of animations) x.currentTime = Number(x.effect.getTiming().duration) * step / 100;
        for (const el of layer.querySelectorAll(".ga-fx")) {
          const c = getComputedStyle(el);
          if (!el.getClientRects().length || c.display === "none" || c.visibility === "hidden") continue;
          const r = el.getBoundingClientRect();
          let parts;
          if (c.clipPath && c.clipPath.startsWith("polygon")) {
            const pts = [...c.clipPath.matchAll(/([\d.]+)%\s+([\d.]+)%/g)].map(m => [Number(m[1]) / 100, Number(m[2]) / 100]);
            parts = [[Math.min(...pts.map(q => q[0])), Math.min(...pts.map(q => q[1])), Math.max(...pts.map(q => q[0])), Math.max(...pts.map(q => q[1]))]];
          } else if (el.classList.contains("ga-windows")) {
            // Only the three painted windows are an effect; the space between them is transparent.
            const sizes = c.backgroundSize.split(",").map(v => v.trim().split(/\s+/).map(parseFloat));
            const pos = c.backgroundPosition.split(",").map(v => v.trim().split(/\s+/).map(parseFloat));
            parts = sizes.map((sz, i) => {
              const w = sz[0] / 100, h = sz[1] / 100;
              const x = (1 - w) * pos[i][0] / 100, y = (1 - h) * pos[i][1] / 100;
              return [x, y, x + w, y + h];
            });
          } else parts = [[0, 0, 1, 1]];
          for (const q of parts) {
            const part = { x: r.left + q[0] * r.width, y: r.top + q[1] * r.height, right: r.left + q[2] * r.width, bottom: r.top + q[3] * r.height };
            const hits = ui.filter(u => Math.min(part.right, u.right) - Math.max(part.x, u.x) > 0.5 && Math.min(part.bottom, u.bottom) - Math.max(part.y, u.y) > 0.5).map(u => u.name);
            const name = el.className;
            if (!found.has(name)) found.set(name, { name, pointer: c.pointerEvents, hits: new Set(), first: part });
            for (const hit of hits) found.get(name).hits.add(hit);
          }
        }
      }
      animations.forEach((x, i) => { x.currentTime = saved[i]; });
      for (const v of found.values()) effects.push({ ...v, hits: [...v.hits] });
    }
    const parent = layer && layer.parentElement;
    return {
      ui, effects,
      parent: parent && parent.className,
      pointer: layer && getComputedStyle(layer).pointerEvents,
      aria: layer && layer.getAttribute("aria-hidden"),
      z: parent && getComputedStyle(parent).zIndex,
      diceZ: getComputedStyle(document.querySelector('[data-layout-key="play-dice-lane"]')).zIndex
    };
  }, PROTECTED);
}
function assertClear(g, label) {
  for (const need of ["play-hud", "play-ledger-column", "play-dice-lane"])
    assert.ok(g.ui.some(u => u.name === need), label + ": found " + need);
  assert.equal(g.parent, "look-and-feel-ambient", label);
  assert.equal(g.pointer, "none", label);
  assert.equal(g.aria, "true", label);
  assert.ok(Number(g.z) < Number(g.diceZ), label + ": behind the dice");
  for (const fx of g.effects) {
    assert.equal(fx.pointer, "none", label + " " + fx.name);
    assert.deepEqual(fx.hits, [], label + " " + fx.name);
  }
}

test("ambience is a standalone classic script outside every locked block and adds no game timing, RNG or storage", () => {
  const open = html.indexOf('<script type="text/babel">'), close = html.indexOf("<\/script>", open);
  // GOLD-20: the ambient code sits after the last locked block (text/babel) and before </body>.
  assert.ok(a > close, "ambient script starts after the text/babel block");
  assert.ok(b < html.lastIndexOf("</body>"), "ambient script ends before </body>");
  assert.ok(html.startsWith('<script>\n    /* GOLD-19', a));
  assert.doesNotMatch(html.slice(0, a) + html.slice(b + END_MARK.length), /GOLD-19|goldAmbient|gb-ambient-styles/);
  assert.doesNotMatch(html.slice(open, close), /GOLD-19|goldAmbient|gb-ambient/);
  assert.doesNotMatch(block, /gbG2Switch\(/);
  for (const token of ["calculateScore(", "sacrificeBonusRef", "Math.random", "setTimeout", "setInterval"])
    assert.equal(html.split(token).length, stripped.split(token).length, token);
  assert.doesNotMatch(block, /Math\.random|crypto\.getRandomValues|requestAnimationFrame|setTimeout|setInterval|localStorage|sessionStorage/);
});

test("off by default and switch off matches main", async t => {
  for (const [width, height] of [[1366, 768], [390, 844]]) {
    let expected;
    // Reduced motion makes the two snapshots stable; the enabled normal-motion checks are below.
    const stable = { width, height, reduced: true };
    if (mainBase) await use("", async p => { expected = await signature(p); }, { ...stable, main: true });
    else {
      t.diagnostic("Main commit is unavailable; comparing with the candidate without GOLD-19.");
      await use("", async p => { expected = await signature(p); }, { ...stable, stripped: true });
    }
    assert.ok(expected.layout.length > 0);
    // GOLD-22: goldAmbient=true is not an off override, so it now leaves the default (on). Only =0 turns it off.
    for (const q of ["", "goldAmbient=0"]) {
      await use(q, async p => {
        await noneInjected(p, q || "default");
        assert.deepEqual(await signature(p), expected, (q || "default") + " " + width);
      }, stable);
    }
  }
  await use("", async p => noneInjected(p, "normal motion, off by default"));
});

test("production hosts honour goldAmbient by default and goldAmbient=0 turns it off; branch previews honour it (GOLD-22)", async () => {
  // GOLD-22: goldAmbient is ON by default on production too. Updated from "production hosts ignore goldAmbient".
  for (const host of ["auditrelease.vercel.app", "coldforge.tech", "auditrelease-git-main-holmeslukej-2774s-projects.vercel.app"]) {
    await use("goldAmbient=0", async p => noneInjected(p, host), { host });
    // gb22Defaults: load the real default (no =0 added), which is what this check is about.
    await use("", async p => {
      const s = await state(p);
      assert.equal(s.layers, 1, host);
    }, { host, gb22Defaults: true });
  }
  await use("goldAmbient=1", async p => {
    const s = await state(p);
    assert.equal(s.layers, 1);
    assert.equal(s.effects, 5);
    assert.equal(s.animations.length, 5);
  }, { host: PREVIEW });
});

test("enabled desktop shows five CSS layers clear of dice, receipt, score sheet and HUD", async () => {
  for (const [width, height, query] of [[1366, 768, "goldAmbient=1"], [1920, 1080, "goldAmbient=1&" + ALL], [1024, 768, "goldAmbient=1"]]) {
    await use(query, async p => {
      const s = await state(p);
      assert.equal(s.layers, 1);
      assert.equal(s.effects, 5);
      if (width === 1024) {
        // At this narrower desktop size the paper would sit over the score sheet, so it is hidden.
        assert.equal(s.visible, 4, JSON.stringify(s));
        assert.equal(await p.locator(".ga-paper2").evaluate(el => getComputedStyle(el).visibility), "hidden");
      } else assert.equal(s.visible, 5, width + "x" + height + " " + JSON.stringify(s));
      assert.deepEqual(s.animations.slice().sort(), ["galLamp:running", "galNeon:running", "galSmoke:running", "galWind:running", "galWindows:running"]);
      const g = await geometry(p);
      assertClear(g, width + "x" + height);
      const props = await p.evaluate(() => [...new Set(document.querySelector(".gold-ambient").getAnimations({ subtree: true }).flatMap(x => x.effect.getKeyframes().flatMap(k => Object.keys(k))).filter(k => !["offset", "computedOffset", "easing", "composite"].includes(k)))].sort());
      assert.ok(props.every(k => k === "opacity" || k === "transform"), props.join(","));

      let receipts = 0;
      const desktopRows = p.locator(S("play-ledger-column") + ' button[data-payout-row]');
      for (let i = 0; i < Math.min(13, await desktopRows.count()); i++) {
        const row = desktopRows.nth(i);
        if (!(await row.isVisible())) continue;
        await row.hover({ timeout: 2000 }).catch(() => {});
        await sleep(150);
        const receipt = await p.locator(S("payout-receipt-popover") + ", " + S("gold-g2-receipt")).filter({ visible: true }).count();
        if (receipt) {
          receipts++;
          const g = await geometry(p);
          assert.ok(g.ui.some(u => u.name === "payout-receipt-popover" || u.name === "gold-g2-receipt"));
          assertClear(g, "receipt " + width + "x" + height);
          break;
        }
      }
      if (query.includes("goldReceipt=1")) assert.ok(receipts > 0, "a receipt opened");
      await p.mouse.move(0, 0);
      await p.evaluate(() => document.activeElement && document.activeElement.blur());

      // A stand-in receipt moved over the lamp hides that effect and releases it on removal.
      await p.evaluate(() => {
        const r = document.querySelector(".ga-lamp").getBoundingClientRect();
        const el = document.createElement("div");
        el.id = "ambient-test-receipt";
        el.setAttribute("data-layout-key", "payout-receipt-popover");
        el.style.cssText = "position:fixed;pointer-events:none;left:" + r.left + "px;top:" + r.top + "px;width:" + r.width + "px;height:" + r.height + "px";
        document.body.appendChild(el);
      });
      await sleep(100);
      assert.equal(await p.locator(".ga-lamp").evaluate(el => getComputedStyle(el).visibility), "hidden");
      await p.evaluate(() => document.getElementById("ambient-test-receipt").remove());
      await sleep(100);
      assert.notEqual(await p.locator(".ga-lamp").evaluate(el => getComputedStyle(el).visibility), "hidden");
    }, { width, height });
  }
});

test("reduced motion and phone widths show no layers", async () => {
  for (const opts of [
    { reduced: true },
    { gameReduced: true },
    { width: 390, height: 844 },
    { width: 767, height: 768 },
    { width: 844, height: 390 }
  ]) {
    await use("goldAmbient=1", async p => absent(p, JSON.stringify(opts)), opts);
  }
  await use("goldAmbient=1", async p => {
    assert.equal((await state(p)).layers, 1);
    await p.emulateMedia({ reducedMotion: "reduce" });
    await p.waitForFunction(() => !document.querySelector(".gold-ambient"));
    await absent(p, "changed to reduced motion");
    await p.emulateMedia({ reducedMotion: "no-preference" });
    await p.waitForFunction(() => !!document.querySelector(".gold-ambient"));
    await p.setViewportSize({ width: 700, height: 844 });
    await p.waitForFunction(() => !document.querySelector(".gold-ambient"));
    await absent(p, "resized to phone");
    await p.setViewportSize({ width: 1366, height: 768 });
    await p.waitForFunction(() => !!document.querySelector(".gold-ambient"));
  });
});

test("data-ambient-pause pauses and resumes every layer", async () => {
  await use("goldAmbient=1", async p => {
    const times = () => p.evaluate(() => document.querySelector(".gold-ambient").getAnimations({ subtree: true }).map(x => x.currentTime));
    const states = async () => (await state(p)).animations.map(x => x.split(":")[1]);
    assert.deepEqual(await states(), Array(5).fill("running"));

    for (const where of ["root", "child", "body"]) {
      await p.evaluate(where => {
        if (where === "root") document.getElementById("root-gutterbones").setAttribute("data-ambient-pause", "1");
        else if (where === "body") document.body.setAttribute("data-ambient-pause", "");
        else {
          const el = document.createElement("div");
          el.id = "ambient-test-pause";
          el.setAttribute("data-ambient-pause", "1");
          document.getElementById("root-gutterbones").appendChild(el);
        }
      }, where);
      await sleep(100);
      assert.deepEqual(await states(), Array(5).fill("paused"), where);
      const beforeTimes = await times();
      await sleep(200);
      assert.deepEqual(await times(), beforeTimes, where + " frozen");
      await p.evaluate(where => {
        if (where === "root") document.getElementById("root-gutterbones").setAttribute("data-ambient-pause", "0");
        else if (where === "body") document.body.removeAttribute("data-ambient-pause");
        else document.getElementById("ambient-test-pause").remove();
      }, where);
      await sleep(150);
      assert.deepEqual(await states(), Array(5).fill("running"), where + " resumed");
      const afterTimes = await times();
      assert.ok(afterTimes.every((v, i) => v > beforeTimes[i]), where + " continues");
    }

    // Scoring opens the breakdown: overlapping effects hide and every layer pauses.
    await p.locator('button[data-payout-row="C"]').first().evaluate(el => el.click());
    await p.waitForFunction(() => document.getElementById("root-gutterbones").getAttribute("data-ambient-pause") === "1");
    await sleep(300);
    assert.deepEqual(await states(), Array(5).fill("paused"), "scoring");
    assertClear(await geometry(p), "scoring");
  });
});
