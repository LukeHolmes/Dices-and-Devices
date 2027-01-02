"use strict";
/**
 * Headless seeded bot sim (Playwright + in-page bot loop).
 * Usage: node tests/sim/run.cjs [--games=150] [--max-steps=12000] [--parallel=6] [--viewports=blocking|all]
 */
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const { resolveFinalGoldFromRun } = require("../../scripts/telem-final-gold.cjs");
const BOT_FN = fs.readFileSync(path.join(__dirname, "in-page-bot.js"), "utf8");
const HARNESS_SHIM = fs.readFileSync(path.join(__dirname, "harness-determinism-shim.js"), "utf8");
const {
  clockModeActive,
  ensurePlaywrightClock,
  installDeterministicNetwork,
  runBotEvaluateWithClock,
  prepareSimRunStart,
  gotoWithClock,
  reloadWithClock,
  waitForPredicateWithClock,
} = require("./run-paced-bot.cjs");
function buildSimHarnessQueryExtra() {
  const step12 = (process.env.SIM_STEP12_QUOTA || "").trim().toUpperCase();
  if (!step12 && process.env.SIM_PHASE2B_HARNESS !== "1") return "";
  const simPolicy = process.env.SIM_POLICY_REVISION || "2026-11-11-phase-b-v1";
  const { buildPhase2BHarnessSearchParams, loadExecutionManifest } = require("../../scripts/diagnostics/gb1977-phase2b-harness.cjs");
  const params = buildPhase2BHarnessSearchParams({
    manifest: loadExecutionManifest(),
    step12QuotaId: step12 || "Q0",
    simPolicy,
  });
  let extra = "";
  for (const [k, v] of params) {
    if (k === "e2e" || k === "simPolicy") continue;
    extra += `&${encodeURIComponent(k)}=${encodeURIComponent(v)}`;
  }
  return extra;
}

const VIEWPORTS_ALL = [
  { name: "360x640", width: 360, height: 640 },
  { name: "390x844", width: 390, height: 844 },
  { name: "412x915", width: 412, height: 915 },
  { name: "844x390", width: 844, height: 390 },
  { name: "768x1024", width: 768, height: 1024 },
  { name: "1024x768", width: 1024, height: 768 },
  { name: "1366x768", width: 1366, height: 768 },
  { name: "1920x1080", width: 1920, height: 1080 },
];
const VIEWPORTS_BLOCKING = VIEWPORTS_ALL.filter((v) =>
  ["768x1024", "1024x768", "1366x768", "1920x1080"].includes(v.name),
);
const STRATEGIES = ["builder", "builder", "builder", "builder"];

function median(nums) {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function parseArgs(argv) {
  const out = {
    games: 150,
    maxSteps: 12_000,
    port: 0,
    parallel: 8,
    viewports: "blocking",
    root: ROOT,
  };
  for (const arg of argv) {
    if (arg.startsWith("--games=")) out.games = Number(arg.slice(8)) || out.games;
    else if (arg.startsWith("--max-steps=")) out.maxSteps = Number(arg.slice(12)) || out.maxSteps;
    else if (arg.startsWith("--port=")) out.port = Number(arg.slice(7)) || 0;
    else if (arg.startsWith("--parallel=")) out.parallel = Math.max(1, Number(arg.slice(11)) || 1);
    else if (arg.startsWith("--base-url=")) out.baseUrl = arg.slice(11);
    else if (arg.startsWith("--viewports=")) out.viewports = arg.slice(12) || out.viewports;
    else if (arg.startsWith("--root=")) out.root = path.resolve(arg.slice(7));
  }
  return out;
}

function pickViewports(mode) {
  if (mode === "all") return VIEWPORTS_ALL;
  return VIEWPORTS_BLOCKING;
}

async function ensureHarnessDeterminism(page) {
  if (process.env.SIM_SEED_GAME !== "1") return;
  if (page.__gbHarnessShimInstalled) return;
  await page.addInitScript(HARNESS_SHIM);
  await page.addInitScript(() => {
    if (typeof window.__GB_SIM_APPLY_BASE_STORAGE__ === "function") {
      window.__GB_SIM_APPLY_BASE_STORAGE__();
    }
    const runVisual = () => {
      if (typeof window.__GB_SIM_INSTALL_VISUAL_DETERMINISM__ === "function") {
        window.__GB_SIM_INSTALL_VISUAL_DETERMINISM__();
      }
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", runVisual, { once: true });
    } else {
      runVisual();
    }
    if (window.__GB_SIM_DECISION_PROBE_FLAG__) {
      if (typeof window.__GB_SIM_INSTALL_DECISION_PROBE__ === "function") {
        window.__GB_SIM_INSTALL_DECISION_PROBE__();
      }
    }
  });
  if (process.env.SIM_DECISION_PROBE === "1") {
    await page.addInitScript(() => {
      window.__GB_SIM_DECISION_PROBE_FLAG__ = true;
    });
  }
  page.__gbHarnessShimInstalled = true;
}

function startServer(port, root) {
  const absRoot = path.resolve(root);
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
      const rel = urlPath === "/" ? "/index.html" : urlPath;
      const filePath = path.resolve(absRoot, rel.replace(/^\//, ""));
      if (!filePath.startsWith(absRoot + path.sep) && filePath !== absRoot) {
        res.statusCode = 404;
        res.end("Not found");
        return;
      }
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.statusCode = 404;
        res.end("Not found");
        return;
      }
      const ext = path.extname(filePath);
      const types = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".css": "text/css" };
      res.setHeader("Content-Type", types[ext] || "application/octet-stream");
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

async function bootPage(page, baseUrl, viewport) {
  page.setDefaultTimeout(120_000);
  const mobile = viewport.width < 700 || viewport.height < 500;
  if (process.env.SIM_STREET_RAT_PROFILE === "1") {
    await page.addInitScript(() => {
      window.__GB_SIM_STREET_RAT__ = true;
    });
  }
  await page.setViewportSize({ width: viewport.width, height: viewport.height });
  const simPolicy = process.env.SIM_POLICY_REVISION || "2026-11-11-phase-b-v1";
  const observerQ = process.env.SIM_POLICY_OBSERVER === "1" ? "&balanceObserver=1" : "";
  const linkQ = process.env.SIM_LINK_OBSERVER === "1" ? "&linkObserver=1" : "";
  const ruleExp = process.env.SIM_RULE_EXPERIMENTS || "";
  const ruleQ = ruleExp ? `&ruleExp=${encodeURIComponent(ruleExp)}` : "";
  const step11Arm = process.env.SIM_STEP11_ARM || "";
  const step11Q = step11Arm ? `&step11Arm=${encodeURIComponent(step11Arm)}` : "";
  const phase2bQ = buildSimHarnessQueryExtra();
  const navOpts = { waitUntil: "domcontentloaded", timeout: 120_000 };
  const entryUrl = `${baseUrl}/index.html?e2e=1&simPolicy=${encodeURIComponent(simPolicy)}${observerQ}${linkQ}${ruleQ}${step11Q}${phase2bQ}`;
  if (clockModeActive()) {
    await gotoWithClock(page, entryUrl, navOpts);
    await waitForPredicateWithClock(page, "!!window.__GB_E2E__", { timeoutMs: 120_000 });
    await page.evaluate(() => {
      if (typeof window.__GB_SIM_APPLY_BASE_STORAGE__ === "function") {
        window.__GB_SIM_APPLY_BASE_STORAGE__();
      }
    });
    await reloadWithClock(page, navOpts);
    await waitForPredicateWithClock(page, "!!window.__GB_E2E__", { timeoutMs: 90_000 });
  } else {
    await page.goto(entryUrl, navOpts);
    await page.waitForFunction(() => window.__GB_E2E__, { timeout: 120_000 });
    await page.evaluate(() => {
      localStorage.setItem(
        "gutterbones1977:settings:v1",
        JSON.stringify({
          pacing: "fast",
          reducedMotionPref: true,
          tutorialCompleted: true,
          skippedAlleyIntro: true,
        }),
      );
      try {
        localStorage.setItem(
          "gutterbones1977:meta:v1",
          JSON.stringify({
            totalRuns: 12,
            victories: 2,
            unlockedPersonaIds: ["STREET_RAT", "HUSTLER", "ENFORCER", "CARD_COUNTER", "GRINDER"],
            unlockedFaceIds: [
              "MULT_FACE",
              "GOLD_FACE",
              "BLOOD_6",
              "WILD_FACE",
              "ECHO_FACE",
              "GHOST_FACE",
              "SHIV_FACE",
              "WIREBAG_FACE",
              "MAGNET_FACE",
              "MARK_FACE",
              "FUSE_FACE",
              "DOUBLE_DOWN_FACE",
            ],
            unlockedHardwareIds: [
              "BOOKENDS",
              "LOADED_DIE",
              "BRASS_KNUCKLES",
              "BLACK_BOOK",
              "BURNER_PHONE",
              "CROWBAR",
              "ENGINE",
              "FUSE_BOX",
              "MIRROR_RIG",
              "DEBT_COLLECTOR",
              "HOT_STREAK_COIL",
              "CENTERPIECE",
            ],
            purchasedUpgradeIds: ["rig-shop", "rare-faces", "danger-faces", "chain-manual"],
          }),
        );
      } catch (_) {
        /* ignore */
      }
      localStorage.removeItem("gutterbones1977:run:v1");
    });
    await page.reload({ waitUntil: "domcontentloaded", timeout: 90_000 });
    await page.waitForFunction(() => window.__GB_E2E__, { timeout: 60_000 });
  }
  await page.evaluate((rev) => {
    window.__GB_SIM_POLICY__ = Object.freeze({ revision: rev });
  }, simPolicy);
  if (mobile) {
    await page.context().addInitScript(() => {
      Object.defineProperty(navigator, "maxTouchPoints", { value: 1 });
    });
  }
}

async function installScoringVariant(page) {
  const variant = process.env.SIM_SCORING_VARIANT || "";
  if (!variant) return;
  if (page.__gbScoringVariantInstalled === variant) return;
  await page.addInitScript((v) => {
    window.__GB_SIM_SCORING_VARIANT__ = v;
  }, variant);
  page.__gbScoringVariantInstalled = variant;
}

async function ensureSimTelem(page) {
  await page.waitForFunction(() => window.__GB_E2E__, { timeout: 120_000 });
  await page.evaluate(() => {
    const telem = window.__GB_SIM_TELEM__;
    if (telem?.recordRoundEvent && !telem.__quotaAbortTargetWrap) {
      const orig = telem.recordRoundEvent.bind(telem);
      telem.recordRoundEvent = function quotaAbortTargetWrap(entry) {
        const row = { ...(entry || {}) };
        if (row.kind === "shop_advance_abort") {
          const st = window.__GB_E2E__?.getState?.();
          if (st?.target != null) row.target = st.target;
        }
        return orig(row);
      };
      telem.__quotaAbortTargetWrap = true;
    }
    if (typeof window.__GB_SIM_TELEM__?.record === "function") return;
    window.__GB_SIM_TELEM__ = {
      hands: [],
      roundEvents: [],
      shopPolicySteps: [],
      record(entry) {
        this.hands.push({ ...entry, at: this.hands.length });
      },
      recordRoundEvent(entry) {
        this.roundEvents.push({ ...entry, at: this.roundEvents.length });
      },
      recordShopPolicyStep(entry) {
        this.shopPolicySteps = this.shopPolicySteps || [];
        this.shopPolicySteps.push({ ...entry, at: this.shopPolicySteps.length });
      },
      reset() {
        this.hands.length = 0;
        this.roundEvents.length = 0;
        this.shopPolicySteps = [];
      },
    };
  });
}

async function installGameSeedBeforeNav(page, seed) {
  await installScoringVariant(page);
  if (process.env.SIM_SEED_GAME !== "1") return;
  await ensureHarnessDeterminism(page);
  await page.addInitScript((gameSeed) => {
    if (typeof window.__GB_SIM_INSTALL_GAME_SEED__ === "function") {
      window.__GB_SIM_INSTALL_GAME_SEED__(gameSeed);
    }
  }, seed);
}

async function runOneGame(
  page,
  { rid, seed, strategy, viewport, maxSteps, booted: bootedRef, stuckThreshold = 48, maxFallbacks = 36 },
) {
  page.setDefaultTimeout(120_000);
  await installGameSeedBeforeNav(page, seed);
  await ensurePlaywrightClock(page.context());
  const booted = bootedRef || { value: false };
  if (!booted.value) {
    await bootPage(page, page.__baseUrl, viewport);
    booted.value = true;
  } else {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const simPolicy = process.env.SIM_POLICY_REVISION || "2026-11-11-phase-b-v1";
    const linkQ = process.env.SIM_LINK_OBSERVER === "1" ? "&linkObserver=1" : "";
    const step11ArmRe = process.env.SIM_STEP11_ARM || "";
    const step11QRe = step11ArmRe ? `&step11Arm=${encodeURIComponent(step11ArmRe)}` : "";
    const phase2bQRe = buildSimHarnessQueryExtra();
    const reentryUrl = `${page.__baseUrl}/index.html?e2e=1&simPolicy=${encodeURIComponent(simPolicy)}${linkQ}${step11QRe}${phase2bQRe}`;
    const reNav = { waitUntil: "domcontentloaded", timeout: 90_000 };
    if (clockModeActive()) {
      await gotoWithClock(page, reentryUrl, reNav);
      await waitForPredicateWithClock(page, "!!window.__GB_E2E__", { timeoutMs: 60_000 });
    } else {
      await page.goto(reentryUrl, reNav);
      await page.waitForFunction(() => window.__GB_E2E__, { timeout: 60_000 });
    }
    await page.evaluate((rev) => {
      window.__GB_SIM_POLICY__ = Object.freeze({ revision: rev });
    }, simPolicy);
    if (clockModeActive()) {
      await page.evaluate(() => {
        if (typeof window.__GB_SIM_APPLY_BASE_STORAGE__ === "function") {
          window.__GB_SIM_APPLY_BASE_STORAGE__();
        }
      });
      await reloadWithClock(page, reNav);
      await waitForPredicateWithClock(page, "!!window.__GB_E2E__", { timeoutMs: 60_000 });
    } else {
      await page.evaluate(() => {
        localStorage.setItem(
          "gutterbones1977:settings:v1",
          JSON.stringify({
            pacing: "fast",
            reducedMotionPref: true,
            tutorialCompleted: true,
            skippedAlleyIntro: true,
          }),
        );
        try {
          localStorage.setItem(
            "gutterbones1977:meta:v1",
            JSON.stringify({
              totalRuns: 12,
              victories: 2,
              unlockedPersonaIds: ["STREET_RAT", "HUSTLER", "ENFORCER", "CARD_COUNTER", "GRINDER"],
              unlockedFaceIds: [
                "MULT_FACE",
                "GOLD_FACE",
                "BLOOD_6",
                "WILD_FACE",
                "ECHO_FACE",
                "GHOST_FACE",
                "SHIV_FACE",
                "WIREBAG_FACE",
                "MAGNET_FACE",
                "MARK_FACE",
                "FUSE_FACE",
                "DOUBLE_DOWN_FACE",
              ],
              unlockedHardwareIds: [
                "BOOKENDS",
                "LOADED_DIE",
                "BRASS_KNUCKLES",
                "BLACK_BOOK",
                "BURNER_PHONE",
                "CROWBAR",
                "ENGINE",
                "FUSE_BOX",
                "MIRROR_RIG",
                "DEBT_COLLECTOR",
                "HOT_STREAK_COIL",
                "CENTERPIECE",
              ],
              purchasedUpgradeIds: ["rig-shop", "rare-faces", "danger-faces", "chain-manual"],
            }),
          );
        } catch (_) {
          /* ignore */
        }
        localStorage.removeItem("gutterbones1977:run:v1");
      });
      await page.reload({ waitUntil: "domcontentloaded", timeout: 90_000 });
      await page.waitForFunction(() => window.__GB_E2E__, { timeout: 60_000 });
    }
    await page.evaluate((rev) => {
      window.__GB_SIM_POLICY__ = Object.freeze({ revision: rev });
    }, simPolicy);
  }
  const linkObs = process.env.SIM_LINK_OBSERVER === "1";
  const simPolicyRev = process.env.SIM_POLICY_REVISION || "2026-11-11-phase-b-v1";
  const traceReplay = process.env.SIM_TRACE_REPLAY === "1";
  const seedGame = process.env.SIM_SEED_GAME === "1";
  const evaluatePayload = {
    botSource: BOT_FN,
    opts: {
      maxSteps,
      seed,
      strategy,
      stuckThreshold,
      maxFallbacks,
    },
    linkObs,
    policyRev: simPolicyRev,
    seedGame,
    traceReplay,
  };
  await prepareSimRunStart(page, seed);
  await ensureSimTelem(page);
  const useClock = clockModeActive();
  const result = useClock
    ? await runBotEvaluateWithClock(page, evaluatePayload)
    : await page.evaluate(
        async ({
          botSource,
          opts,
          linkObs: linkObsFlag,
          policyRev,
          seedGame: seedGameFlag,
          traceReplay: traceReplayFlag,
        }) => {
          if (linkObsFlag && typeof GutterbonesSimLinkObserver !== "undefined") {
            const telem = window.__GB_SIM_TELEM__;
            if (telem && typeof telem.record === "function" && !telem.linkObserver) {
              telem.linkObserver = GutterbonesSimLinkObserver.create({
                enabled: true,
                policyRevision: policyRev,
              });
            }
          }
          // eslint-disable-next-line no-eval
          const play = eval("(" + botSource + ")");
          if (seedGameFlag) {
            if (typeof window.__GB_SIM_INSTALL_GAME_SEED__ === "function") {
              window.__GB_SIM_INSTALL_GAME_SEED__(opts.seed);
            } else if (typeof GutterbonesReplay !== "undefined" && GutterbonesReplay.mulberry32) {
              window.__GB_SIM_STEP_SYNC__ = true;
              const gameRandom = GutterbonesReplay.mulberry32(opts.seed);
              const cosmetic = GutterbonesReplay.mulberry32(opts.seed + 1);
              window.__GB_SIM_GAME_RANDOM__ = () => gameRandom();
              Math.random = () => cosmetic();
            }
          }
          if (traceReplayFlag) {
            window.__GB_SIM_TELEM__ = window.__GB_SIM_TELEM__ || {
              hands: [],
              roundEvents: [],
              shopPolicySteps: [],
              record(entry) {
                this.hands.push({ ...entry, at: this.hands.length });
              },
              recordRoundEvent(entry) {
                this.roundEvents.push({ ...entry, at: this.roundEvents.length });
              },
              recordShopPolicyStep(entry) {
                this.shopPolicySteps.push({ ...entry, at: this.shopPolicySteps.length });
              },
            };
            const telem = window.__GB_SIM_TELEM__;
            telem.replayEvents = [];
            for (const kind of ["record", "recordRoundEvent", "recordShopPolicyStep"]) {
              const record = telem[kind];
              telem[kind] = function replayWrapped(entry) {
                telem.replayEvents.push({ kind, entry });
                return record.call(this, entry);
              };
            }
          }
          try {
            return await play(opts);
          } finally {
            if (seedGameFlag) {
              delete window.__GB_SIM_GAME_RANDOM__;
              delete window.__GB_SIM_STEP_SYNC__;
            }
          }
        },
        evaluatePayload,
      );
  const stepTrace = useClock
    ? await page.evaluate(() => window.__GB_SIM_STEP_TRACE__ || [])
    : [];
  const gameDrawLog = useClock
    ? await page.evaluate(() => (window.__GB_SIM_GAME_DRAW_LOG__ || []).slice())
    : [];
  let profile = useClock
    ? await page.evaluate(() => window.__GB_SIM_PROFILE__ || null)
    : null;
  if (profile && page.__gbClockAdvances) {
    profile = { ...profile, clockAdvances: page.__gbClockAdvances };
  }
  const telem = await page.evaluate(() => {
    const st = window.__GB_E2E__?.getState?.() || {};
    const hands = (window.__GB_SIM_TELEM__ && window.__GB_SIM_TELEM__.hands) || [];
    const roundEvents = (window.__GB_SIM_TELEM__ && window.__GB_SIM_TELEM__.roundEvents) || [];
    const build = window.__GB_E2E__?.getBuildProfile?.() || null;
    return {
      hands,
      gold: st.gold,
      score: st.score,
      target: st.target,
      build,
      roundEvents,
      laneSetup: window.__GB_SIM_TELEM__?.laneSetup || null,
      laneKit: window.__GB_SIM_TELEM__?.laneKit || null,
      kitAcquired: window.__GB_SIM_TELEM__?.kitAcquired || null,
      shopPolicySteps: window.__GB_SIM_TELEM__?.shopPolicySteps || [],
      linkObserver: window.__GB_SIM_TELEM__?.linkObserver?.summarize?.() || null,
      upperBonusActivation: window.__GB_SIM_TELEM__?.upperBonusActivation || null,
      gambleChoices: window.__GB_SIM_TELEM__?.gambleChoices || [],
      earlyDebtEvents: window.__GB_SIM_TELEM__?.earlyDebtEvents || [],
      bossClears: window.__GB_SIM_TELEM__?.bossClears || {},
      bossEnters: window.__GB_SIM_TELEM__?.bossEnters || {},
    };
  });
  const runPayload = { rid, viewport: viewport.name, ...result, telem, stepTrace, gameDrawLog, profile };
  const resolvedGold = resolveFinalGoldFromRun(runPayload);
  if (resolvedGold.gold != null) {
    telem.gold = resolvedGold.gold;
    telem.final_gold_source = resolvedGold.source;
  }
  return runPayload;
}

function classifyFailures(results, maxSteps) {
  const terminal = results.filter((r) => r.outcome === "WIN" || r.outcome === "BUST");
  const stepCounts = terminal.map((r) => r.steps || 0);
  const medSteps = median(stepCounts);
  const generousCap = Math.max(maxSteps, Math.ceil(medSteps * 10));
  const failures = [];
  for (const r of results) {
    if (r.outcome === "WIN" || r.outcome === "BUST") continue;
    const exhausted = (r.steps || 0) >= maxSteps;
    const capGenerous = maxSteps >= Math.max(1000, medSteps * 10);
    if (r.stuck || r.reason === "incomplete") {
      if (capGenerous || exhausted) failures.push(r);
      else failures.push({ ...r, reason: r.reason || "incomplete", detail: (r.detail || "") + ";cap_not_generous" });
    } else if (String(r.outcome || "").startsWith("INCOMPLETE")) {
      failures.push({ ...r, stuck: true, reason: "incomplete" });
    }
  }
  return { medSteps, generousCap, failures, terminal };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const viewports = pickViewports(args.viewports);
  const t0 = Date.now();
  let server;
  let baseUrl = args.baseUrl;
  if (!baseUrl) {
    server = await startServer(args.port || 0, args.root);
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  }

  const { chromium } = require("playwright");
  const browser = await chromium.launch({ headless: true });
  const results = [];

  const jobs = [];
  const offset = Number(process.env.WP2_RID_OFFSET || 0);
  if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("Invalid WP2_RID_OFFSET");
  for (let i = 0; i < args.games; i++) {
    const rid = offset + i;
    jobs.push({
      rid,
      seed: rid * 7919,
      strategy: STRATEGIES[rid % 4],
      viewport: viewports[(rid >> 2) % viewports.length],
    });
  }

  const parallel = Math.min(args.parallel, jobs.length);
  let cursor = 0;

  async function worker() {
    const context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(120_000);
    page.__baseUrl = baseUrl;
    const booted = { value: false };
    while (true) {
      const job = jobs[cursor++];
      if (!job) break;
      try {
        const r = await runOneGame(page, { ...job, maxSteps: args.maxSteps, booted });
        results.push(r);
        process.stderr.write(
          `sim ${results.length}/${args.games} rid=${r.rid} outcome=${r.outcome || r.reason} steps=${r.steps} maxRound=${r.maxRound}\n`,
        );
      } catch (e) {
        results.push({
          rid: job.rid,
          seed: job.seed,
          strategy: job.strategy,
          viewport: job.viewport.name,
          stuck: true,
          reason: "exception",
          detail: String(e).slice(0, 240),
          steps: 0,
          maxRound: 0,
        });
      }
    }
    await context.close();
  }

  await Promise.all(Array.from({ length: parallel }, () => worker()));
  await browser.close();
  if (server) await new Promise((r) => server.close(r));

  const { medSteps, generousCap, failures, terminal } = classifyFailures(results, args.maxSteps);
  const allSteps = results.map((r) => r.steps || 0);
  const maxStepsUsed = allSteps.length ? Math.max(...allSteps) : 0;
  const maxRoundReached = results.length ? Math.max(...results.map((r) => r.maxRound || 0)) : 0;
  const rounds = results.map((r) => r.maxRound || 0);
  const medMaxRound = median(rounds);

  const LINK_KEYS = [
    "blood_ripple→fuse_spark",
    "blood_ripple→ghost_echo",
    "fuse_spark→engine_link",
    "ghost_echo→bookends_retrigger",
    "ghost_echo→engine_link",
    "wire_feed→crowbar_cascade",
  ];
  const linkCounts = Object.fromEntries(LINK_KEYS.map((k) => [k, 0]));
  let chainMultCapHits = 0;
  let debtCapHits = 0;
  const depthHist = {};
  let handsWithChain = 0;
  const buildWins = {};
  const buildBusts = {};
  let crookedCopStarts = 0;
  let crookedCopClears = 0;
  const sinkGoldBefore = [];
  const sinkAmounts = [];
  for (const r of results) {
    for (const ev of r.telem?.roundEvents || []) {
      if (ev.kind === "round_play_start" && ev.bossId === "CROOKED_COP") crookedCopStarts += 1;
      if (ev.kind === "round_cleared" && ev.bossId === "CROOKED_COP") crookedCopClears += 1;
      if (ev.kind === "shop_advance_sink" && ev.sink > 0) {
        sinkGoldBefore.push(ev.goldBefore);
        sinkAmounts.push(ev.sink);
      }
    }
    const hands = r.telem?.hands || [];
    for (const h of hands) {
      if ((h.chainDepth || 0) > 0 || (h.synergyChainIds || []).length) handsWithChain += 1;
      const d = h.chainDepth || 0;
      depthHist[d] = (depthHist[d] || 0) + 1;
      if (h.chainMultCapHit) chainMultCapHits += 1;
      if (h.debtCollectorCapped) debtCapHits += 1;
      for (const l of h.chainLinks || []) {
        const key = `${l.from}→${l.to}`;
        if (key in linkCounts) linkCounts[key] += 1;
      }
    }
    const arch = r.telem?.build?.primaryBuild || r.telem?.build?.archetype || "unknown";
    const bucket = r.outcome === "WIN" ? buildWins : buildBusts;
    bucket[arch] = (bucket[arch] || 0) + 1;
  }
  const winRate = results.length ? results.filter((r) => r.outcome === "WIN").length / results.length : 0;

  let laneKitEligibleRuns = 0;
  let laneSetupAttempts = 0;
  const laneSetupUnfulfilled = {};
  let fullKitRuns = 0;
  const kitAcquireRounds = [];
  for (const r of results) {
    if ((r.telem?.laneKit?.eligibleHands || 0) > 0) laneKitEligibleRuns += 1;
    const setup = r.telem?.laneSetup;
    if (setup) {
      laneSetupAttempts += setup.attempts || 0;
      for (const [k, v] of Object.entries(setup.unfulfilled || {})) {
        laneSetupUnfulfilled[k] = (laneSetupUnfulfilled[k] || 0) + v;
      }
    }
    if (r.telem?.kitAcquired?.round != null) {
      fullKitRuns += 1;
      kitAcquireRounds.push(r.telem.kitAcquired.round);
    }
  }

  let linkObserverByRid;
  if (process.env.SIM_LINK_OBSERVER === "1") {
    linkObserverByRid = Object.fromEntries(
      results.map((r) => [r.rid, (r.telem && r.telem.linkObserver) || null]),
    );
  }

  let shopPolicyExportPath;
  if (process.env.SIM_EXPORT_SHOP_STEPS === "1") {
    const shopPolicyByRid = Object.fromEntries(
      results.map((r) => [r.rid, (r.telem && r.telem.shopPolicySteps) || []]),
    );
    shopPolicyExportPath =
      process.env.SIM_SHOP_STEPS_PATH
      || path.join(ROOT, ".tmp-shop-policy-steps.json");
    fs.writeFileSync(shopPolicyExportPath, JSON.stringify(shopPolicyByRid));
  }

  const summary = {
    games: args.games,
    maxSteps: args.maxSteps,
    viewports: args.viewports,
    parallel,
    durationMs: Date.now() - t0,
    completed: results.length,
    wins: results.filter((r) => r.outcome === "WIN").length,
    busts: results.filter((r) => r.outcome === "BUST").length,
    winRate,
    terminal: terminal.length,
    failureCount: failures.length,
    stepsMedian: medSteps,
    stepsMax: maxStepsUsed,
    maxRoundMedian: medMaxRound,
    maxRoundReached,
    avgMaxRound:
      results.length ? results.reduce((s, r) => s + (r.maxRound || 0), 0) / results.length : 0,
    generousStepCap: generousCap,
    synergy: { linkCounts, depthHist, handsWithChain, chainMultCapHits, debtCapHits },
    buildOutcomes: { wins: buildWins, busts: buildBusts },
    laneTelemetry: {
      kitEligibleRuns: laneKitEligibleRuns,
      setupAttempts: laneSetupAttempts,
      setupUnfulfilled: laneSetupUnfulfilled,
      fullKitRuns,
      kitAcquireRounds,
      kitAcquireRoundMedian: kitAcquireRounds.length ? median(kitAcquireRounds) : 0,
    },
    telemetry: {
      crookedCop: {
        roundStarts: crookedCopStarts,
        roundsCleared: crookedCopClears,
        survivalRate: crookedCopStarts ? crookedCopClears / crookedCopStarts : 0,
      },
      shopAdvanceSink: {
        events: sinkAmounts.length,
        medianGoldBefore: median(sinkGoldBefore),
        medianSink: median(sinkAmounts),
      },
    },
    failures: failures.map((g) => ({
      rid: g.rid,
      seed: g.seed,
      strategy: g.strategy,
      viewport: g.viewport,
      reason: g.reason,
      detail: g.detail,
      maxRound: g.maxRound,
      phase: g.phase,
      steps: g.steps,
    })),
    ...(shopPolicyExportPath ? { shopPolicyExportPath } : {}),
    ...(linkObserverByRid ? { linkObserverByRid } : {}),
  };

  console.log(JSON.stringify(summary, null, 2));
  if (failures.length) {
    for (const f of failures.slice(0, 20)) {
      console.error(`SIM FAILURE seed=${f.seed} rid=${f.rid} viewport=${f.viewport} reason=${f.reason} steps=${f.steps} maxRound=${f.maxRound} phase=${f.phase}`);
    }
    process.exit(1);
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = {
  runOneGame,
  VIEWPORTS: VIEWPORTS_ALL,
  VIEWPORTS_BLOCKING,
  bootPage,
  BOT_FN,
  classifyFailures,
  startServer,
  parseArgs,
  pickViewports,
};
