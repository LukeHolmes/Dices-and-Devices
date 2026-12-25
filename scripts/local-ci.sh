#!/usr/bin/env bash
# Local CI for LukeHolmes/Dices-and-Devices (free replacement for GitHub Actions; see bot-lab LOCAL_CI_STANDARD.md).
# Mirrors .github/workflows:
#   baseline-checks.yml  baseline job: npm ci, playwright install chromium, npm run check:fast
#                        (PHONE_PORTRAIT_BLOCKING=0), npm run sim:50, npm run audit:known-issues
#   baseline-checks.yml  full-replay job (4 viewports, test:layout:shard): SKIPPED (heavy full-replay)
#   nightly-full-replay.yml: SKIPPED (heavy nightly full replay + 500-game sim)
#   tablet-matchbook.yml: branch/dispatch only; its commands are covered by check:fast
# Every step runs even if an earlier one fails; each result is recorded. Exit 0 only if every
# non-skipped step passed. Usage: bash scripts/local-ci.sh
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

record() { NAMES+=("$1"); RESULTS+=("$2"); }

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
run_step check-fast env PHONE_PORTRAIT_BLOCKING=0 npm run check:fast
run_step sim50 npm run sim:50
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

[ "$RESULT" = pass ]
