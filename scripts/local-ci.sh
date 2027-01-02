#!/usr/bin/env bash
# © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
# Local CI for LukeHolmes/Dices-and-Devices (free replacement for GitHub Actions; see bot-lab LOCAL_CI_STANDARD.md).
# Mirrors .github/workflows:
#   baseline-checks.yml  baseline job: npm ci, playwright install chromium, npm run check:fast
#                        (PHONE_PORTRAIT_BLOCKING=0), npm run sim:50, npm run audit:known-issues
#   baseline-checks.yml  full-replay job (4 viewports, test:layout:shard): SKIPPED (heavy full-replay)
#   nightly-full-replay.yml: SKIPPED (heavy nightly full replay + 500-game sim)
#   tablet-matchbook.yml: branch/dispatch only; its commands are covered by check:fast
# Every step runs even if an earlier one fails; each result is recorded. Exit 0 only if every
# non-skipped step passed. Usage: bash scripts/local-ci.sh
#
# Timeout retry (T-20261226-01): if check-fast fails and EVERY failing test is a timeout
# (Playwright "Timeout <n>ms exceeded" / TimeoutError, or node --test "test timed out after <n>ms" /
# "Test timeout of"), each timed-out test file is rerun ONCE with the same --test-timeout, then the
# remaining check:fast stages run as usual. If sim:50 fails and EVERY failed game is a timeout
# (failure detail contains TimeoutError / "Timeout <n>ms exceeded"), each timed-out game (same rid,
# seed and viewport) is rerun ONCE. Assertion failures, stuck/budget_exhausted games and crashes are
# never retried. Timeouts are not increased. Retries are recorded in the step result, e.g.
# "pass (retried: tests/foo.test.cjs)" or "fail (exit 1; retried: rid=14 seed=110866, retry failed)".
set -uo pipefail
# Use the checkout the script is run from (so the branch copy can test a main checkout); fall back to the script's repo.
ROOT=$(git rev-parse --show-toplevel 2>/dev/null || true)
if [ -z "$ROOT" ]; then ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd); fi
cd "$ROOT"

REPO="LukeHolmes/Dices-and-Devices"
REPO_SHORT="Dices-and-Devices"
NOTE="mirrors baseline-checks.yml baseline job"
START=$(date +%s)
declare -a NAMES=() RESULTS=()
FAILED=0
TMPD=$(mktemp -d)

record() { NAMES+=("$1"); RESULTS+=("$2"); }

# run_logged <logfile> <cmd...>: run, showing output live and saving a copy to <logfile>.
run_logged() {
  local log="$1"; shift
  "$@" 2>&1 | tee "$log"
  return "${PIPESTATUS[0]}"
}

run_step() {
  local name="$1"; shift
  echo ""
  echo "=== [$name] $* ==="
  if "$@"; then
    record "$name" "pass"; echo "--- [$name] PASS"
  else
    local code=$?
    record "$name" "fail (exit $code)"; FAILED=1; echo "--- [$name] FAIL (exit $code)"
  fi
}

skip_step() {
  record "$1" "skipped: $2"
  echo ""
  echo "=== [$1] SKIPPED: $2 ==="
}

join_list() { local IFS=", "; echo "$*"; }

# ---------- check:fast with one timeout retry per timed-out test file ----------
# Stages of scripts/check-fast-report.cjs, in order: key | header text | phone-report env | command.
# check:fast stops at the first failing stage, so after a successful retry the later stages are run here.
CF_KEYS=(test-fast r13 overlay laf assets option-c matchbook shop-plate shop-footer polish5 smoke)
CF_HDRS=("test:fast" "repro-r13 softlocks" "hand-roll overlay" "LAF reduced motion" "index.html asset paths" "option C play layout" "matchbook payout row labels" "shop plate / NEXT JOB labels" "shop footer overlap" "polish step5 layout" "stuck-game smoke")
CF_PHONE=(0 0 0 0 0 0 0 0 0 1 1)
CF_TIMEOUT=(180000 420000 180000 120000 0 300000 600000 300000 300000 1200000 720000)
cf_cmd() {
  case "$1" in
    test-fast)   echo "npm run test:fast" ;;
    r13)         echo "node --test --test-timeout=420000 tests/repro-r13-softlocks.test.cjs" ;;
    overlay)     echo "node --test --test-timeout=180000 tests/hand-roll-overlay.test.cjs" ;;
    laf)         echo "node --test --test-timeout=120000 tests/laf-reduced-motion.test.cjs" ;;
    assets)      echo "node scripts/check-index-assets.cjs" ;;
    option-c)    echo "node --test --test-timeout=300000 tests/option-c-play-layout.test.cjs" ;;
    matchbook)   echo "node --test --test-timeout=600000 tests/matchbook-payout-labels.test.cjs" ;;
    shop-plate)  echo "node --test --test-timeout=300000 tests/shop-plate-labels.test.cjs" ;;
    shop-footer) echo "node --test --test-timeout=300000 tests/shop-footer-overlap.test.cjs" ;;
    polish5)     echo "node --test --test-timeout=1200000 tests/polish-step5-layout.test.cjs" ;;
    smoke)       echo "node --test --test-timeout=720000 tests/polish-step5-stuck-smoke.test.cjs" ;;
  esac
}

# cf_analyse <logfile>: prints "timeout|<stage key>|<files...>" if every failing test is a timeout,
# otherwise "other|<stage key>|". Stage = last check:fast header printed.
cf_analyse() {
  node -e '
    const fs = require("fs");
    const text = fs.readFileSync(process.argv[1], "utf8");
    const keys = process.argv[2].split("|"), hdrs = process.argv[3].split("|");
    let stage = "";
    for (const line of text.split("\n")) {
      if (!line.startsWith("=== check:fast")) continue;
      hdrs.forEach((h, i) => { if (line.includes(h)) stage = keys[i]; });
    }
    const idx = text.lastIndexOf("failing tests:");
    const out = (kind, files) => console.log(kind + "|" + stage + "|" + files.join(" "));
    if (idx < 0) { out("other", []); process.exit(0); }
    const blocks = text.slice(idx).split(/\n(?=test at )/).slice(1);
    const isTimeout = (b) => /TimeoutError|Timeout \d+\s*ms exceeded|test timed out after \d+\s*ms|Test timeout of/.test(b);
    const files = [];
    let ok = blocks.length > 0;
    for (const b of blocks) {
      const m = b.match(/^test at (.+?):\d+:\d+/);
      if (!m || /AssertionError/.test(b) || !isTimeout(b)) { ok = false; continue; }
      let f = m[1]; const root = process.cwd() + "/";
      if (f.startsWith(root)) f = f.slice(root.length);
      if (!files.includes(f)) files.push(f);
    }
    out(ok && files.length ? "timeout" : "other", files);
  ' "$1" "$(join_bars CF_KEYS)" "$(join_bars CF_HDRS)"
}
join_bars() { local n="$1[@]" out="" v; for v in "${!n}"; do out="${out:+$out|}$v"; done; echo "$out"; }

# cf_stage <index>: run one check:fast stage; returns its exit code.
cf_stage() {
  local i="$1" key="${CF_KEYS[$1]}"
  echo ""
  echo "=== check:fast (continued after retry) — ${CF_HDRS[$i]} ==="
  # shellcheck disable=SC2046
  CHECK_FAST_PRINT_PHONE_REPORT="${CF_PHONE[$i]}" run_logged "$TMPD/cf-stage.log" $(cf_cmd "$key")
}

# Try to recover a failed check:fast. Sets CF_RESULT and CF_CODE.
recover_check_fast() {
  local log="$1" code="$2"
  CF_RESULT="fail (exit $code)"; CF_CODE=$code
  local info kind stage files
  info=$(cf_analyse "$log")
  IFS="|" read -r kind stage files <<< "$info"
  if [ "$kind" != timeout ] || [ -z "$stage" ]; then
    echo "--- [check-fast] failure is not timeout-only; no retry"
    return
  fi
  local -a retried=()
  local stage_idx=-1 i
  for i in "${!CF_KEYS[@]}"; do [ "${CF_KEYS[$i]}" = "$stage" ] && stage_idx=$i; done
  # Retry the timed-out files of the failed stage, then each later stage (which may itself time out once).
  while :; do
    local f rc=0
    for f in $files; do
      echo ""
      echo "=== RETRY $f ==="
      retried+=("$f")
      CHECK_FAST_PRINT_PHONE_REPORT="${CF_PHONE[$stage_idx]}" run_logged "$TMPD/retry.log" node --test --test-timeout="${CF_TIMEOUT[$stage_idx]}" "$f"
      rc=$?
      if [ "$rc" -ne 0 ]; then
        echo "--- [check-fast] RETRY $f FAIL (exit $rc)"
        CF_RESULT="fail (exit $code; retried: $(join_list "${retried[@]}"), retry failed)"; CF_CODE=$rc
        return
      fi
      echo "--- [check-fast] RETRY $f PASS"
    done
    # Continue with the stages after the failed one.
    local next=$((stage_idx + 1))
    while [ "$next" -lt "${#CF_KEYS[@]}" ]; do
      local sc
      cf_stage "$next"; sc=$?
      if [ "$sc" -eq 0 ]; then next=$((next + 1)); continue; fi
      info=$(cf_analyse "$TMPD/cf-stage.log")
      IFS="|" read -r kind stage files <<< "$info"
      if [ "$kind" = timeout ]; then stage_idx=$next; break; fi
      echo "--- [check-fast] continued stage ${CF_KEYS[$next]} FAIL (exit $sc), not timeout-only"
      CF_RESULT="fail (exit $sc; retried: $(join_list "${retried[@]}"), retry passed)"; CF_CODE=$sc
      return
    done
    if [ "$next" -ge "${#CF_KEYS[@]}" ]; then
      node -e 'require("./tests/helpers/phone-portrait.cjs").printPhonePortraitReport()' 2>/dev/null || true
      CF_RESULT="pass (retried: $(join_list "${retried[@]}"))"; CF_CODE=0
      return
    fi
  done
}

run_check_fast() {
  local name=check-fast code
  echo ""
  echo "=== [$name] env PHONE_PORTRAIT_BLOCKING=0 npm run check:fast ==="
  run_logged "$TMPD/check-fast.log" env PHONE_PORTRAIT_BLOCKING=0 npm run check:fast
  code=$?
  if [ "$code" -eq 0 ]; then
    record "$name" "pass"; echo "--- [$name] PASS"; return
  fi
  echo "--- [$name] first attempt FAIL (exit $code)"
  recover_check_fast "$TMPD/check-fast.log" "$code"
  record "$name" "$CF_RESULT"
  if [ "$CF_CODE" -eq 0 ]; then echo "--- [$name] PASS $CF_RESULT"; else FAILED=1; echo "--- [$name] FAIL $CF_RESULT"; fi
}

# ---------- sim:50 with one timeout retry per timed-out game ----------
# sim_analyse <logfile>: prints "timeout|<rid>:<seed> ..." if every failed game is a timeout, else "other|".
sim_analyse() {
  node -e '
    const fs = require("fs");
    const text = fs.readFileSync(process.argv[1], "utf8");
    const g = text.lastIndexOf("\n  \"games\"");
    const start = g >= 0 ? text.lastIndexOf("{", g) : -1;
    let summary = null;
    if (start >= 0) {
      const end = text.indexOf("\n}", g);
      try { summary = JSON.parse(text.slice(start, end + 2)); } catch { summary = null; }
    }
    const fails = summary && Array.isArray(summary.failures) ? summary.failures : [];
    const isTimeout = (f) => /TimeoutError|Timeout \d+\s*ms exceeded|timed out/i.test(String(f.detail || "") + " " + String(f.reason || ""));
    if (!fails.length || !fails.every(isTimeout)) { console.log("other|"); process.exit(0); }
    console.log("timeout|" + fails.map((f) => f.rid + ":" + f.seed).join(" "));
  ' "$1"
}

run_sim50() {
  local name=sim50 code
  echo ""
  echo "=== [$name] npm run sim:50 ==="
  run_logged "$TMPD/sim50.log" npm run sim:50
  code=$?
  if [ "$code" -eq 0 ]; then
    record "$name" "pass"; echo "--- [$name] PASS"; return
  fi
  echo "--- [$name] first attempt FAIL (exit $code)"
  local info kind games
  info=$(sim_analyse "$TMPD/sim50.log")
  IFS="|" read -r kind games <<< "$info"
  if [ "$kind" != timeout ]; then
    echo "--- [$name] failure is not timeout-only; no retry"
    record "$name" "fail (exit $code)"; FAILED=1; echo "--- [$name] FAIL (exit $code)"; return
  fi
  local -a retried=()
  local g rid seed rc
  for g in $games; do
    rid=${g%%:*}; seed=${g##*:}
    echo ""
    echo "=== RETRY sim game rid=$rid seed=$seed ==="
    retried+=("rid=$rid seed=$seed")
    # Same rid => same seed (rid*7919), strategy and viewport; same max-steps as sim:50.
    WP2_RID_OFFSET="$rid" run_logged "$TMPD/sim-retry.log" node tests/sim/run.cjs --games=1 --max-steps=12000 --parallel=1 --viewports=blocking
    rc=$?
    if [ "$rc" -ne 0 ]; then
      echo "--- [$name] RETRY rid=$rid FAIL (exit $rc)"
      record "$name" "fail (exit $code; retried: $(join_list "${retried[@]}"), retry failed)"; FAILED=1
      echo "--- [$name] FAIL (exit $code; retried, retry failed)"; return
    fi
    echo "--- [$name] RETRY rid=$rid PASS"
  done
  record "$name" "pass (retried: $(join_list "${retried[@]}"))"
  echo "--- [$name] PASS (retried: $(join_list "${retried[@]}"))"
}

# Result log (LOCAL_CI_STANDARD.md section 2). Override the file with CI_RESULTS_FILE.
# Default: /workspace/bot-lab/ci-results/<repo>.jsonl if that directory exists, else the line is printed.
write_result() {
  local line
  line=$(node -e '
    const [repo, branch, sha, result, steps, dur, note] = process.argv.slice(1);
    const ts = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().replace(/\.\d{3}Z$/, "") +
      (() => { const o = -new Date().getTimezoneOffset(); const s = o >= 0 ? "+" : "-"; const a = Math.abs(o); return s + String(Math.floor(a/60)).padStart(2,"0") + ":" + String(a%60).padStart(2,"0"); })();
    process.stdout.write(JSON.stringify({ ts, repo, branch, sha, bot: "Coldforge Dev", result, steps: JSON.parse(steps), duration_s: Number(dur), note }));
  ' "$REPO" "$BRANCH" "$SHA" "$RESULT" "$STEPS_JSON" "$DUR" "$NOTE")
  local target="${CI_RESULTS_FILE:-}"
  if [ -z "$target" ] && [ -d /workspace/bot-lab/ci-results ]; then
    target="/workspace/bot-lab/ci-results/$REPO_SHORT.jsonl"
  fi
  if [ -n "$target" ]; then
    mkdir -p "$(dirname "$target")"
    printf '%s\n' "$line" >> "$target"
    echo "result logged to $target"
  else
    echo "result (no ci-results dir; set CI_RESULTS_FILE to log):"
  fi
  printf '%s\n' "$line"
}

git_info() {
  SHA=$(git rev-parse HEAD)
  BRANCH=$(git branch --show-current || true)
  if [ -z "$BRANCH" ]; then
    BRANCH="detached@$(git rev-parse --short HEAD)"
    if [ "$(git rev-parse HEAD)" = "$(git rev-parse -q --verify origin/main 2>/dev/null || echo none)" ]; then BRANCH="main"; fi
  fi
  if [ -n "$(git status --porcelain --untracked-files=no)" ]; then NOTE="$NOTE; working tree has uncommitted changes"; fi
}

git_info

run_step install npm ci
run_step playwright-chromium npx playwright install chromium
run_check_fast
run_sim50
run_step audit-known-issues npm run audit:known-issues
skip_step full-replay "heavy full-replay Playwright layout replay (test:layout:shard x 768x1024, 1024x768, 1366x768, 1920x1080); excluded from local CI"
skip_step nightly-full-replay "nightly heavy full replay (4 layout shards + sim:nightly 500 games); excluded from local CI"
skip_step tablet-matchbook "workflow_dispatch / fix branch only; its commands (polish-step5-layout @ 768x1024, option-c-play-layout) are covered by check:fast"

if [ "$FAILED" -eq 0 ]; then RESULT=pass; else RESULT=fail; fi
DUR=$(( $(date +%s) - START ))

STEPS_JSON=$(for i in "${!NAMES[@]}"; do printf '%s\t%s\n' "${NAMES[$i]}" "${RESULTS[$i]}"; done | node -e '
  const o = {};
  for (const l of require("fs").readFileSync(0, "utf8").split("\n")) {
    if (!l) continue; const t = l.indexOf("\t"); o[l.slice(0, t)] = l.slice(t + 1);
  }
  process.stdout.write(JSON.stringify(o));
')

echo ""
echo "=== local CI summary ($REPO $BRANCH $SHA) ==="
for i in "${!NAMES[@]}"; do printf '  %-22s %s\n' "${NAMES[$i]}" "${RESULTS[$i]}"; done
echo "  result: $RESULT  duration: ${DUR}s"
write_result
rm -rf "$TMPD"

[ "$RESULT" = pass ]
