#!/usr/bin/env bash
# Phase 2B campaign launcher — detached worktree at FROZEN pin + tmux pipeline.
set -euo pipefail
REPO_ROOT="${REPO_ROOT:-$(cd "$(dirname "$0")/../.." && pwd)}"
cd "$REPO_ROOT"
MANIFEST="$REPO_ROOT/diagnostics/tracking/step12/PHASE2B-EXECUTION-MANIFEST.FROZEN.json"
if [[ ! -f "$MANIFEST" ]]; then
  echo "missing FROZEN manifest — run step12-freeze-phase2b.cjs first" >&2
  exit 2
fi
MANIFEST_PIN="$(node -e "const m=require(process.argv[1]);console.log(m.code_pin_sha||m.harness.pin_commit)" "$MANIFEST")"
WT_DIR="${PHASE2B_WORKTREE:-$REPO_ROOT/.worktrees/phase2b-pin-${MANIFEST_PIN:0:12}}"
if [[ ! -d "$WT_DIR/.git" && ! -f "$WT_DIR/.git" ]]; then
  mkdir -p "$(dirname "$WT_DIR")"
  git worktree add --detach "$WT_DIR" "$MANIFEST_PIN"
fi
PIN="$(git -C "$WT_DIR" rev-parse HEAD)"
if [[ "$PIN" != "$MANIFEST_PIN" ]]; then
  echo "note: worktree HEAD $PIN (harness pin); manifest lists $MANIFEST_PIN" >&2
fi
if [[ ! -d "$WT_DIR/node_modules/playwright" ]]; then
  (cd "$WT_DIR" && npm ci --no-audit --no-fund)
fi
# Orchestration reads FROZEN manifest from RULES_MEASURE_ROOT; keep pin-worktree copy aligned (pin fields only).
STEP12_WT="$WT_DIR/diagnostics/tracking/step12"
STEP12_REPO="$REPO_ROOT/diagnostics/tracking/step12"
mkdir -p "$STEP12_WT"
for f in PHASE2B-EXECUTION-MANIFEST.FROZEN.json PHASE2B-SCREEN-SEED-LIST.json PHASE2B-QA-SEED-LIST.json GB1977-SEED-REGISTER.json SHA256SUMS; do
  if [[ -f "$STEP12_REPO/$f" ]]; then
    cp -a "$STEP12_REPO/$f" "$STEP12_WT/$f"
  fi
done
export PHASE2_HARNESS_WORKTREE="$WT_DIR"
export RULES_MEASURE_ROOT="$REPO_ROOT"
export GATE_HARNESS_PIN="$PIN"
export PHASE2_HARNESS_PIN="$PIN"
export GATE_FROM_PIN_WORKTREE=1
export GATE_WORKTREE="$WT_DIR"
SESSION="${PHASE2B_TMUX_SESSION:-phase2b-campaign}"
START_ARM="${1:-Q0}"
tmux -f /exec-daemon/tmux.portal.conf has-session -t "=$SESSION" 2>/dev/null \
  || tmux -f /exec-daemon/tmux.portal.conf new-session -d -s "$SESSION" -c "$REPO_ROOT" -- "${SHELL:-bash}" -l
tmux -f /exec-daemon/tmux.portal.conf send-keys -t "$SESSION:0.0" \
  "cd \"$REPO_ROOT\" && PHASE2_HARNESS_WORKTREE=\"$WT_DIR\" RULES_MEASURE_ROOT=\"$REPO_ROOT\" GATE_HARNESS_PIN=\"$PIN\" node scripts/diagnostics/step12-phase2b-pipeline.cjs --measure-root=\"$REPO_ROOT\" --start-arm=\"$START_ARM\" 2>&1 | tee diagnostics/tracking/step12/PHASE2B-CAMPAIGN.log" C-m
echo "started Phase 2B pipeline in tmux session $SESSION (pin ${PIN:0:12})"