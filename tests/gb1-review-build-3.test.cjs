const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const names = ["oneMoreRun", "goldDebrief", "goldGuidance", "goldReceipt", "goldShopMatch", "goldDiscovery", "goldIdentity", "goldProgress", "goldFlavour", "goldLayoutFixes", "goldCleanGetaway"];

function extract(start, end) {
  const a = html.indexOf(start);
  assert.notEqual(a, -1, start);
  const b = html.indexOf(end, a);
  assert.notEqual(b, -1, end);
  return html.slice(a, b + end.length);
}
const ending = "} catch (_) {";
function helper(start) {
  const a = html.indexOf(start);
  assert.notEqual(a, -1, start);
  const c = html.indexOf(ending, a);
  const close = html.indexOf("\n", html.indexOf("return false;", c));
  const next = html.indexOf("\n", close + 1);
  return html.slice(a, next);
}

function evaluate(name, hostname, search, missing = false) {
  let h;
  if (name === "oneMoreRun") h = helper("const gbOneMoreRunEnabled") + "\n})();\n;globalThis.result=gbOneMoreRunEnabled;";
  else if (name === "goldDebrief") h = helper("const gbGoldSwitch") + "\n};\n;globalThis.result=gbGoldSwitch(window);";
  else if (name === "goldIdentity" || name === "goldCleanGetaway") {
    const key = name === "goldIdentity" ? "gbGoldIdentityEnabled" : "gbGoldCleanGetawayEnabled";
    h = helper("const gbGoldExtraSwitch") + "\n};\n;globalThis.result=gbGoldExtraSwitch(window, " + JSON.stringify(name) + ", " + JSON.stringify(key) + ");";
  }
  else h = helper("const gbG2Switch") + "\n};\n;globalThis.result=gbG2Switch(window, " + JSON.stringify(name) + ");";
  const window = missing ? null : { location: { hostname, search }, localStorage: { getItem: () => null } };
  if (missing && name === "oneMoreRun") {
    const ctx = { URLSearchParams };
    vm.runInNewContext(h, ctx);
    return ctx.result;
  }
  const ctx = { URLSearchParams, window };
  vm.runInNewContext(h, ctx);
  return ctx.result;
}

// GOLD-22 (Luke, 2 Jan 2027, "All Gold features"): oneMoreRun and the Gold presentation switches are ON by
// default on every host, production included; ?<name>=0 is the per-switch rollback. goldIdentity and
// goldCleanGetaway stay opt-in and review-host gated, exactly as before.
const DEFAULT_ON = names.filter(n => n !== "goldIdentity" && n !== "goldCleanGetaway");
const OPT_IN = ["goldIdentity", "goldCleanGetaway"];

test("review build 3: default-on switches are on by default on every host; opt-in extras stay off by default (GOLD-22)", () => {
  const all = "?" + names.map(n => n + "=1").join("&");
  const allowed = ["localhost", "127.0.0.1", "::1", "", "auditrelease-git-gb1-review-build-3-holmeslukej-2774s-projects.vercel.app"];
  const denied = ["auditrelease.vercel.app", "auditrelease-holmeslukej-2774s-projects.vercel.app", "auditrelease-git-main-holmeslukej-2774s-projects.vercel.app", "coldforge.tech", "lukeholmes.github.io", "auditrelease-abc123.vercel.app", "x-git-y.vercel.app.example.com", "example.com"];
  for (const name of DEFAULT_ON) {
    for (const host of allowed.concat(denied)) {
      assert.equal(evaluate(name, host, ""), true, name + " default " + host);
      assert.equal(evaluate(name, host, "?" + name + "=0"), false, name + " =0 " + host);
      assert.equal(evaluate(name, host, "?" + name + "=true"), true, name + " " + host);
      assert.equal(evaluate(name, host, "?" + name + "=1"), true, name + " " + host);
      assert.equal(evaluate(name, host, all), true, name + " all " + host);
      for (const other of names.filter(n => n !== name)) {
        assert.equal(evaluate(name, host, "?" + other + "=1"), true, name + " independent of " + other);
        assert.equal(evaluate(name, host, "?" + other + "=0"), true, name + " independent of " + other + "=0");
      }
    }
    assert.equal(evaluate(name, "", "", true), false);
  }
  for (const name of OPT_IN) {
    for (const host of allowed) {
      assert.equal(evaluate(name, host, ""), false, name + " default " + host);
      assert.equal(evaluate(name, host, "?" + name + "=0"), false);
      assert.equal(evaluate(name, host, "?" + name + "=true"), false);
      assert.equal(evaluate(name, host, "?" + name + "=1"), true, name + " " + host);
      assert.equal(evaluate(name, host, all), true, name + " all " + host);
      for (const other of names.filter(n => n !== name))
        assert.equal(evaluate(name, host, "?" + other + "=1"), false, name + " independent of " + other);
    }
    for (const host of denied) assert.equal(evaluate(name, host, all), false, name + " denied " + host);
    assert.equal(evaluate(name, "", "", true), false);
  }
});

test("review build 3: selective rollback with =0 leaves every other switch as it was (GOLD-22)", () => {
  const hosts = ["localhost", "127.0.0.1", "auditrelease-git-gb1-review-build-3-holmeslukej-2774s-projects.vercel.app", "auditrelease.vercel.app"];
  for (const host of hosts) {
    for (const removed of names) {
      const omitted = "?" + names.filter(n => n !== removed).map(n => n + "=1").join("&");
      const zero = "?" + names.map(n => n + "=" + (n === removed ? "0" : "1")).join("&");
      for (const name of names) {
        // Omitting a default-on switch no longer turns it off; only =0 does.
        let omittedExpected = name !== removed || DEFAULT_ON.includes(name);
        let zeroExpected = name !== removed;
        // GOLD-22: goldIdentity and goldCleanGetaway stay review-host gated, so on production they are off whatever the query says.
        if (OPT_IN.includes(name) && host === "auditrelease.vercel.app") { omittedExpected = false; zeroExpected = false; }
        assert.equal(evaluate(name, host, omitted), omittedExpected, host + " omitted " + removed + ": " + name);
        assert.equal(evaluate(name, host, zero), zeroExpected, host + " disabled " + removed + ": " + name);
      }
    }
  }
});

test("review build 3: every feature switch reads the gated helpers", () => {
  const bindings = {
    gbG2GuidanceOn: "goldGuidance",
    gbG2ReceiptOn: "goldReceipt",
    gbG2DebriefOn: "goldDebrief",
    gbGoldShopMatchEnabled: "goldShopMatch",
    gbG5ProgressOn: "goldProgress",
    gbG5FlavourOn: "goldFlavour",
    gbGoldDiscoveryEnabled: "goldDiscovery",
    gbGoldProgressEnabled: "goldProgress",
  };
  for (const [binding, name] of Object.entries(bindings)) {
    const line = html.split("\n").find(l => l.trim().startsWith("const " + binding + " ="));
    assert.ok(line, binding);
    assert.ok(line.includes("gbG2Switch(") && line.includes("'" + name + "'"), binding);
  }
  assert.ok(html.includes("const gbGoldIdentityEnabled = gbGoldDiscoveryEnabled && typeof gbGoldExtraSwitch === 'function' && gbGoldExtraSwitch(typeof window !== 'undefined' ? window : null, 'goldIdentity', 'gbGoldIdentityEnabled');"));
  assert.ok(html.includes("const gbGoldCleanGetawayEnabled = gbGoldDiscoveryEnabled && typeof gbGoldExtraSwitch === 'function' && gbGoldExtraSwitch(typeof window !== 'undefined' ? window : null, 'goldCleanGetaway', 'gbGoldCleanGetawayEnabled');"));
});

test("review build 3: goldLayoutFixes reads the shared gated helper", () => {
  assert.ok(html.includes("const enabled = gbG2Switch(window, 'goldLayoutFixes');"));
});
