"use strict";
/**
 * GB1977 Gold G5/P6: job progress and sparse flavour (T-20261231-GOLD-11).
 * Disposable browser contexts; no seeds or run IDs.
 */
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const H = require("./helpers/g5.cjs");

const ROOT = path.join(__dirname, "..");
const S = (k) => '[data-layout-key="' + k + '"]';
let e, base;
before(async () => { e = await H.env(); base = await e.serve(ROOT); });
after(async () => { if (e) await e.close(); });

function pure() {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const ex = (n) => {
    const a = html.indexOf("/* GB-" + n + "-PURE-START */"), b = html.indexOf("/* GB-" + n + "-PURE-END */");
    assert.ok(a >= 0 && b > a);
    return html.slice(a, b);
  };
  const ctx = { URLSearchParams };
  vm.createContext(ctx);
  vm.runInContext(ex("G2") + ex("G5") + ";globalThis.api={gbG2Switch,gbG5JobLabel,gbG5ClearedLabel,GB_G5_FLAVOUR_CAP,GB_G5_BOSS_LINES,gbG5BossLine,gbG5Hash,gbG5ClearSpace,gbG5CreateFlavour,gbG5Candidates};", ctx);
  return ctx.api;
}
const plain = (v) => JSON.parse(JSON.stringify(v));
async function use(p, fn) {
  try { await fn(p.p); assert.deepEqual(p.p.errors, [], "no page errors"); }
  finally { await p.ctx.close(); }
}
const bossArrival = (g, id) => g.gbG5Candidates({ lost: false, cleared: [], discovery: false }, "arrival", { confirmed: true, bossId: id });

test("G5: switches are independent, on by default on every host, and =0 turns each off (GOLD-22)", () => {
  // GOLD-22: goldProgress and goldFlavour are ON by default on every host. Updated from "off by default".
  const g = pure();
  for (const name of ["goldProgress", "goldFlavour"]) {
    const other = name === "goldProgress" ? "goldFlavour" : "goldProgress";
    const on = (hostname, search) => g.gbG2Switch({ location: { hostname, search } }, name);
    for (const h of ["localhost", "coldforge.tech", "auditrelease.vercel.app", "preview-git-gb1.vercel.app"]) {
      for (const q of ["", "?" + name + "=true", "?goldDiscovery=1", "?" + other + "=0"]) assert.equal(on(h, q), true, h + q);
      assert.equal(on(h, "?" + name + "=0"), false, h);
      assert.equal(on(h, "?" + name + "=1"), true, h);
    }
  }
});

test("G5: job labels use raw rounds and cleared counts are never inferred", () => {
  const g = pure();
  for (let n = 1; n <= 10; n++) assert.equal(g.gbG5JobLabel(n), "Job " + n + " of 10");
  assert.equal(g.gbG5JobLabel(11), "Job 11");
  for (const v of [undefined, null, 0, -1, 1.5, NaN, Infinity, "3", "", {}]) assert.equal(g.gbG5JobLabel(v), null);
  assert.equal(g.gbG5ClearedLabel({ roundsCleared: 0 }), "0 jobs cleared");
  assert.equal(g.gbG5ClearedLabel({ roundsCleared: 1 }), "1 job cleared");
  assert.equal(g.gbG5ClearedLabel({ roundsCleared: 6 }), "6 jobs cleared");
  for (const v of [null, {}, { roundsCleared: -1 }, { roundsCleared: "2" }, { roundsCleared: NaN }]) assert.equal(g.gbG5ClearedLabel(v), null);
});

test("P6: all six bosses have short copy; unknown or unconfirmed facts produce nothing", () => {
  const g = pure();
  assert.deepEqual(Object.keys(g.GB_G5_BOSS_LINES).sort(), ["BOUNCER", "CROOKED_COP", "INFORMANT", "JUNKIE", "LOAN_SHARK", "THE_RAID"]);
  for (const lines of Object.values(g.GB_G5_BOSS_LINES)) for (const t of Object.values(lines)) assert.ok(t.length < 45, t);
  for (const id of [undefined, "UNKNOWN", "__proto__", "constructor"]) assert.equal(g.gbG5BossLine(id, "arrival"), null);
  const f = g.gbG5CreateFlavour(true); f.start();
  assert.deepEqual(plain(g.gbG5Candidates(f.state(), "arrival", { confirmed: false, bossId: "BOUNCER" })), []);
  assert.deepEqual(plain(g.gbG5Candidates(f.state(), "clear", { round: 4 })), []);
  assert.deepEqual(plain(g.gbG5Candidates(f.state(), "end", { settled: true })), []);
  assert.equal(g.gbG5Hash("arrival:4"), g.gbG5Hash("arrival:4"));
  assert.equal(g.gbG5ClearSpace(360, 640), false);
  assert.equal(g.gbG5ClearSpace(844, 390), false);
  assert.equal(g.gbG5ClearSpace(390, 844), false);
  assert.equal(g.gbG5ClearSpace(768, 1024), true);
});

test("P6: one stable line per pause, no repeats, cap of four, and a fresh run resets", () => {
  const g = pure();
  const f = g.gbG5CreateFlavour(true);
  assert.equal(f.choose("initial", bossArrival(g, "BOUNCER")), null, "unknown run starts silent");
  f.start();
  const first = f.choose("a", bossArrival(g, "BOUNCER"));
  assert.equal(first, "You got a name on the list?");
  assert.equal(f.choose("a", bossArrival(g, "JUNKIE")), first);
  assert.equal(f.state().used.length, 1);
  assert.equal(f.choose("again", bossArrival(g, "BOUNCER")), null, "no repeated line");
  assert.equal(f.choose("suppressed", bossArrival(g, "JUNKIE"), { suppressed: true }), null);
  assert.equal(f.choose("suppressed", bossArrival(g, "JUNKIE")), null, "dropped line is not queued");
  assert.ok(f.choose("b", bossArrival(g, "JUNKIE")));
  assert.ok(f.choose("c", bossArrival(g, "LOAN_SHARK")));
  assert.ok(f.choose("d", bossArrival(g, "INFORMANT")));
  assert.equal(f.choose("e", bossArrival(g, "THE_RAID")), null);
  assert.equal(f.state().used.length, g.GB_G5_FLAVOUR_CAP);
  f.resume();
  assert.equal(f.choose("after-reload", bossArrival(g, "THE_RAID")), null);
  f.start();
  assert.equal(f.choose("a", bossArrival(g, "BOUNCER")), first);
  f.start({ excluded: true });
  assert.equal(f.choose("tutorial", bossArrival(g, "BOUNCER")), null);
  const off = g.gbG5CreateFlavour(false); off.start();
  assert.equal(off.choose("a", bossArrival(g, "BOUNCER")), null);
});

test("P6: final outcome, verified records and discoveries follow priority; forfeits get no defeat line", () => {
  const g = pure();
  const f = g.gbG5CreateFlavour(true); f.start();
  f.clear(4, "BOUNCER"); f.clear(4, "BOUNCER");
  assert.equal(f.state().cleared.length, 1);
  f.discovered();
  assert.equal(f.choose("c4", g.gbG5Candidates(f.state(), "clear", { round: 4, discoveryRecorded: true })), "Fine. You're on tonight.");
  f.clear(5, null);
  assert.deepEqual(plain(g.gbG5Candidates(f.state(), "clear", { round: 5 })), []);
  assert.equal(f.choose("c5", g.gbG5Candidates(f.state(), "clear", { round: 5, discoveryRecorded: true })), "Word's getting around.");
  f.end("quota_loss", 6, "LOAN_SHARK");
  const records = { reliable: true, saved: true, excluded: false, heat: 120, previousHeat: 100, round: 6, previousRound: 5 };
  assert.deepEqual(plain(g.gbG5Candidates(f.state(), "end", { settled: false, records })), []);
  const c = g.gbG5Candidates(f.state(), "end", { settled: true, records, discoveryRecorded: true });
  assert.equal(f.choose("end", c), "The meter's still running.");

  const n = g.gbG5CreateFlavour(true); n.start(); n.end("quota_loss", 3, null);
  for (const bad of [{ ...records, saved: false }, { ...records, reliable: false }, { ...records, excluded: true }, { ...records, heat: 100, round: 5 }]) {
    assert.deepEqual(plain(n.gbG5Candidates || g.gbG5Candidates(n.state(), "end", { settled: true, records: bad })), []);
  }
  assert.equal(n.choose("end", g.gbG5Candidates(n.state(), "end", { settled: true, records })), "The whole block heard that.");

  const q = g.gbG5CreateFlavour(true); q.start(); q.end("voluntary_forfeit", 6, "LOAN_SHARK");
  assert.deepEqual(plain(g.gbG5Candidates(q.state(), "end", { settled: true })), []);
  const u = g.gbG5CreateFlavour(true); u.start(); u.end("unknown", 6, "LOAN_SHARK");
  assert.deepEqual(plain(g.gbG5Candidates(u.state(), "end", { settled: true, records })), []);
  const v = g.gbG5CreateFlavour(true); v.start(); v.clear(10, "THE_RAID"); v.end("victory", 10, "THE_RAID");
  assert.equal(v.choose("end", g.gbG5Candidates(v.state(), "end", { settled: true })), "He's gone!");

  // At least one completed job between non-boss lines.
  const m = g.gbG5CreateFlavour(true); m.start();
  const line = (text) => [{ text, priority: 4, boss: false }];
  assert.equal(m.choose("1", line("one")), "one");
  assert.equal(m.choose("2", line("two")), null);
  m.clear(1, null);
  assert.equal(m.choose("3", line("two")), "two");
});

test("browser G5: default and unrelated switches keep the original indicator", async () => {
  for (const query of ["", "goldProgress=0&goldFlavour=0", "goldIdentity=1", "goldFlavour=1"]) {
    await use(await e.open(base, { query }), async (p) => {
      const seg = p.locator(".play-status-segment--round");
      assert.equal((await seg.innerText()).trim(), "R3");
      assert.equal(await seg.getAttribute("title"), "Round");
      assert.equal(await p.locator(".play-hud-round-line").textContent(), "Round 3");
      assert.equal(await p.locator("[data-gb-g5-progress],[data-gb-g5-fit],[data-gb-g5-cleared],[data-gb-g5-flavour]").count(), 0);
      assert.equal(await p.locator("#gb-g5-styles").count(), query === "goldFlavour=1" ? 1 : 0);
    });
  }
});

test("browser G5 desktop: existing indicator, title, screen-reader text and cleared breakdown", async () => {
  const cases = [
    { round: 1, cleared: 0, label: "Job 1 of 10", clearedText: "0 jobs cleared" },
    { round: 7, cleared: 2, label: "Job 7 of 10", clearedText: "2 jobs cleared" },
    { round: 10, cleared: undefined, label: "Job 10 of 10", clearedText: null },
    { round: 11, cleared: 1, label: "Job 11", clearedText: "1 job cleared" },
    { round: -2, cleared: undefined, label: null, clearedText: null },
  ];
  for (const c of cases) {
    await use(await e.open(base, { query: "goldProgress=1", edit: (s) => {
      s.round = c.round;
      if (c.cleared === undefined) delete s.runStats.roundsCleared; else s.runStats.roundsCleared = c.cleared;
    } }), async (p) => {
      const seg = p.locator(".play-status-segment--round");
      assert.equal(await seg.count(), 1);
      assert.equal((await seg.textContent()).trim(), c.label || "");
      assert.equal(await seg.getAttribute("title"), c.label);
      assert.equal(await p.locator(".play-hud-round-line").textContent(), c.label || "");
      if (c.label) assert.equal(await seg.locator("img").isVisible(), true, "desktop keeps the HUD icon");
      await p.locator(S("play-status-bar")).click();
      const cleared = p.locator(S("play-status-breakdown") + " [data-gb-g5-cleared]");
      assert.equal(await cleared.count(), c.clearedText ? 1 : 0);
      if (c.clearedText) assert.equal(await cleared.innerText(), c.clearedText);
      const saved = await p.evaluate(() => JSON.stringify(localStorage));
      assert.doesNotMatch(saved, /goldProgress|goldFlavour|gbG5/);
    });
  }
});

test("browser G5 phones: drop the decorative icon first, then wrap without shrinking other values", async () => {
  for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 640 }, { width: 844, height: 390 }]) {
    const edit = (s) => { s.round = 10; if (viewport.width === 360) { s.gold = 12345; s.debt = 1234; s.score = 1234; s.target = 2000; } };
    const measure = (p) => p.evaluate(() => {
      const bar = document.querySelector(".play-status-bar");
      const b = bar.getBoundingClientRect();
      const segs = [...bar.querySelectorAll(".play-status-segment")].map((el) => {
        const r = el.getBoundingClientRect();
        return { cls: el.className, text: el.textContent.trim(), font: parseFloat(getComputedStyle(el).fontSize), x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width };
      });
      const img = bar.querySelector(".play-status-segment--round img");
      return { cls: bar.className + (bar.hasAttribute("data-gb-g5-wrapped") ? " data-gb-g5-wrapped" : ""), bar: { x: b.x, y: b.y, right: b.right, bottom: b.bottom }, segs, icon: !!img && getComputedStyle(img).display !== "none",
        overflow: document.documentElement.scrollWidth > innerWidth + 1 };
    });
    let original;
    await use(await e.open(base, { viewport, query: "", edit }), async (p) => { original = await measure(p); });
    await use(await e.open(base, { viewport, query: "goldProgress=1", edit }), async (p) => {
      const m = await measure(p);
      const job = m.segs.find((s) => s.cls.includes("--round"));
      assert.equal(job.text, "Job 10 of 10");
      assert.ok(job.font >= 14);
      assert.equal(m.overflow, false);
      if (m.cls.includes("data-gb-g5-wrapped")) assert.equal(m.icon, false, "wrapping happens only after removing the icon");
      if (viewport.width === 360) assert.ok(m.cls.includes("data-gb-g5-wrapped"), JSON.stringify(m));
      for (const s of m.segs) {
        assert.ok(s.x >= m.bar.x - 1 && s.right <= m.bar.right + 1, JSON.stringify(m));
        assert.ok(s.x >= -1 && s.right <= viewport.width + 1, JSON.stringify(m));
      }
      const extra = await p.evaluate(() => {
        const bar = document.querySelector(".play-status-bar");
        const segs = [...bar.querySelectorAll(":scope > .play-status-segment")];
        const overlaps = [];
        for (let i = 1; i < segs.length; i++) {
          const a = segs[i - 1].getBoundingClientRect(), b = segs[i].getBoundingClientRect();
          const vertical = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          const nums = segs[i - 1].querySelector(".play-status-quota-nums");
          let right = a.right;
          if (nums) { const r = document.createRange(); r.selectNodeContents(nums); right = Math.max(right, r.getBoundingClientRect().right); }
          if (vertical > 4 && b.left < right - 1) overlaps.push([segs[i - 1].textContent, segs[i].textContent]);
        }
        return overlaps;
      });
      assert.deepEqual(extra, [], "status segments do not overlap");
      for (const k of ["--cash", "--debt", "--pill"]) {
        const a = original.segs.find((s) => s.cls.includes(k)), b = m.segs.find((s) => s.cls.includes(k));
        assert.equal(b.font, a.font, k + " font size unchanged");
        assert.equal(b.text, a.text);
      }
    });
  }
});

test("browser P6 desktop: real boss arrival and clear, cap of four across a full run", async () => {
  await use(await H.openRun(e, base), async (p) => {
    const g = pure();
    let s = await H.until(p, (x) => x.intro);
    const boss = s.boss;
    assert.ok(boss);
    await p.locator(S("boss-intro-continue")).waitFor({ state: "visible" });
    const card = p.locator(".boss-intro-card");
    assert.deepEqual((await H.state(p)).flavour, ["arrival: " + g.gbG5BossLine(boss, "arrival")]);
    assert.match(await card.innerText(), /Quota:/);
    assert.equal(await card.locator(".boss-intro-desc").count(), 1);
    assert.equal(await p.locator("#boss-intro-name").count(), 1);
    await H.dismissBoss(p);

    s = await H.until(p, (x) => x.clear);
    await p.waitForTimeout(200);
    const line = p.locator('[data-gb-g5-flavour="clear"]');
    assert.equal(await line.innerText(), g.gbG5BossLine(boss, "clear"));
    assert.equal(await line.evaluate((el) => el.nextElementSibling && el.nextElementSibling.getAttribute("data-layout-key")), "round-clear-continue");
    const box = await p.locator(S("round-clear-card")).boundingBox();
    assert.ok(box.y >= 0 && box.y + box.height <= 768, "round-clear card stays in view");

    s = await H.until(p, (x) => x.phase === "VICTORY" || x.phase === "RAP_SHEET");
    assert.equal(s.phase, "VICTORY");
    const d = await H.endDetails(p);
    const seen = await p.evaluate(() => window.__g5Seen);
    assert.ok(seen.length >= 3 && seen.length <= 4, JSON.stringify(seen));
    assert.equal(new Set(seen.map((x) => x.t.split(": ").slice(1).join(": "))).size, seen.length);
    const endLine = d.locator('[data-gb-g5-flavour="end"]');
    const earlier = seen.filter((x) => !x.t.startsWith("end:"));
    if (earlier.length === 4) assert.equal(await endLine.count(), 0, "cap reached before the end");
    else {
      assert.equal(await endLine.count(), 1);
      assert.equal(await d.evaluate((el) => el.querySelector(".gold-detail-content").lastElementChild.getAttribute("data-gb-g5-flavour")), "end");
    }
    assert.doesNotMatch(await p.evaluate(() => JSON.stringify(localStorage)), /goldProgress|goldFlavour|gbG5/);
  });
});

test("browser P6 phone: boss arrival replaces the caption; phone round-clear card has no flavour", async () => {
  await use(await H.openRun(e, base, { viewport: { width: 390, height: 844 } }), async (p) => {
    const g = pure();
    let s = await H.until(p, (x) => x.intro);
    const boss = s.boss;
    await p.locator(S("boss-intro-continue")).waitFor({ state: "visible" });
    assert.deepEqual((await H.state(p)).flavour, ["arrival: " + g.gbG5BossLine(boss, "arrival")]);
    const card = await p.locator(".boss-intro-card").boundingBox();
    assert.ok(card.x >= 0 && card.x + card.width <= 391);
    await H.dismissBoss(p);
    s = await H.until(p, (x) => x.clear);
    await p.waitForTimeout(300);
    assert.equal(await p.locator('[data-gb-g5-flavour="clear"]').count(), 0);
  });
});

test("browser P6: boss loss, forfeit, reload and One More Run", async () => {
  await use(await H.openRun(e, base), async (p) => {
    const g = pure();
    const intro = await H.until(p, (x) => x.intro);
    await H.dismissBoss(p);
    const end = await H.until(p, (x) => x.phase === "RAP_SHEET", { loseAt: () => true });
    assert.equal(end.phase, "RAP_SHEET");
    const d = await H.endDetails(p);
    assert.equal(await d.locator('[data-gb-g5-flavour="end"]').innerText(), g.gbG5BossLine(intro.boss, "loss"));
    assert.equal(await d.evaluate((el) => el.querySelector(".gold-detail-content").lastElementChild.getAttribute("data-gb-g5-flavour")), "end");
    const again = p.locator(S("end-run-one-more") + ":visible").first();
    await again.scrollIntoViewIfNeeded();
    const bb = await again.boundingBox();
    assert.ok(bb);
    await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
    await p.waitForFunction(() => window.__GB_E2E__.getState().phase === "PLAY" && window.__GB_E2E__.getState().round === 1);
    assert.equal(await p.locator("[data-gb-g5-flavour]").count(), 0);
    const next = await H.until(p, (x) => x.intro);
    assert.deepEqual((await H.state(p)).flavour, ["arrival: " + g.gbG5BossLine(next.boss, "arrival")], "new run has a fresh allowance");

    await p.reload({ waitUntil: "domcontentloaded" });
    await p.waitForFunction(() => window.__GB_LAYOUT_AUDIT__ && window.__GB_E2E__);
    await p.evaluate(() => window.__GB_LAYOUT_AUDIT__.resumeSavedRun());
    await p.waitForTimeout(1200);
    assert.equal(await p.locator("[data-gb-g5-flavour]").count(), 0);
    const after = await H.until(p, (x) => x.phase === "RAP_SHEET", { loseAt: () => true });
    assert.equal(after.phase, "RAP_SHEET");
    const restored = await H.endDetails(p);
    assert.equal(await restored.locator("[data-gb-g5-flavour]").count(), 0, "resumed run shows no flavour");
  });

  await use(await H.openRun(e, base), async (p) => {
    await H.until(p, (x) => x.intro);
    await H.dismissBoss(p);
    await p.evaluate(() => window.__GB_E2E__.forceForfeitRun());
    const d = await H.endDetails(p);
    assert.equal(await d.locator("[data-gb-g5-flavour]").count(), 0, "forfeit has no boss defeat line");
  });
});

test("browser P6: open system menu suppresses flavour; closing it allows the final victory line", async () => {
  await use(await H.openRun(e, base), async (p) => {
    const g = pure();
    await p.evaluate(() => window.__GB_LAYOUT_AUDIT__.openSystemMenu());
    await p.waitForTimeout(200);
    let bosses = 0;
    for (let i = 0; i < 30; i++) {
      const s = await H.until(p, (x) => x.intro || x.clear || (x.round === 10 && x.phase === "PLAY" && !x.intro), { keepMenu: true });
      if (s.round === 10 && !s.intro && !s.clear) break;
      await p.waitForTimeout(150);
      if (s.intro) bosses++;
      assert.equal(await p.locator("[data-gb-g5-flavour]").count(), 0, "suppressed while the system menu is open");
      if (s.intro) await H.dismissBoss(p);
      else {
        await p.locator(S("round-clear-continue") + ":not([disabled])").waitFor();
        await p.locator(S("round-clear-continue")).click({ force: true });
        await p.waitForTimeout(600);
      }
    }
    assert.ok(bosses > 0, "encountered real bosses");
    await p.getByRole("button", { name: /RESUME HUSTLE/i }).click();
    const final = await H.state(p);
    assert.equal(final.round, 10);
    assert.equal(await p.locator("[data-gb-g5-flavour]").count(), 0, "dropped lines do not reappear");
    const end = await H.until(p, (x) => x.phase === "VICTORY" || x.phase === "RAP_SHEET");
    assert.equal(end.phase, "VICTORY");
    const d = await H.endDetails(p);
    const seen = await p.evaluate(() => window.__g5Seen);
    if (final.boss) {
      assert.equal(await d.locator('[data-gb-g5-flavour="end"]').innerText(), g.gbG5BossLine(final.boss, "clear"));
      assert.equal(await d.evaluate((el) => el.querySelector(".gold-detail-content").lastElementChild.getAttribute("data-gb-g5-flavour")), "end");
    } else {
      // No boss on the final job and no earlier record beaten: nothing to claim.
      assert.equal(await d.locator('[data-gb-g5-flavour="end"]').count(), 0);
    }
    assert.deepEqual(seen.filter((x) => !x.t.startsWith("end:")), []);
  });

  await use(await e.open(base, {
    id: "gb1-boss", query: "e2e=1&goldFlavour=1&goldDebrief=1",
    edit: (s) => { s.score = Math.ceil(s.target * 1.6) - 1; },
  }), async (p) => {
    await p.locator('button[data-payout-row="C"]').first().evaluate((el) => el.click());
    await p.locator(S("round-clear-card")).waitFor({ state: "visible", timeout: 15000 });
    await p.waitForTimeout(300);
    assert.equal(await p.locator("[data-gb-g5-flavour]").count(), 0, "a resumed boss run stays silent");
  });
});

test("browser G4: FILE CABINET phone button is at least 44 px and stays gated by goldDiscovery", async () => {
  for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 640 }, { width: 844, height: 390 }]) {
    for (const query of ["goldDiscovery=1", "goldProgress=1&goldFlavour=1"]) {
      if (query !== "goldDiscovery=1" && viewport.width !== 390) continue;
      await use(await e.open(base, { id: "gb1-returning-player", resume: false, viewport, query }), async (p) => {
        await p.locator(S("title-play")).click();
        await p.locator(S("lineup-safehouse")).click();
        await p.waitForFunction(() => document.getElementById("root-gutterbones").getAttribute("data-phase") === "SAFEHOUSE");
        await p.waitForTimeout(500);
        const b = p.locator(S("gold-cabinet-open"));
        if (query === "goldDiscovery=1") {
          const box = await b.boundingBox();
          assert.ok(box && box.height >= 44, JSON.stringify(box));
        } else assert.equal(await b.count(), 0);
      });
    }
  }
});

test("static G5: presentation helpers do not score, use gameplay RNG, save or add timers", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const a = html.indexOf("/* GB-G5-PURE-START */"), b = html.indexOf("/* GB-G5-PURE-END */");
  assert.ok(a >= 0 && b > a);
  assert.doesNotMatch(html.slice(a, b), /calculateScore\s*\(|Math\.random\s*\(|localStorage|sessionStorage|setTimeout\s*\(|setInterval\s*\(|saveSavedRun\s*\(/);
  const start = html.indexOf('<script type="text/babel">');
  assert.ok(a > start && b < html.indexOf("<\/script>", start));
});
