#!/usr/bin/env bash
# Supervise v4 gate: rolling compare every WATCH_SEC; exit loudly on mismatch or completion.
set -euo pipefail
PIN="${GATE_HARNESS_PIN:?set GATE_HARNESS_PIN}"
WT="${GATE_WORKTREE:?set GATE_WORKTREE}"
RUN_TS="${GATE_RUN_TS:?set GATE_RUN_TS}"
WATCH_SEC="${V4_WATCH_SEC:-900}"
REPO_ROOT="${REPO_ROOT:-$(cd "$(dirname "$0")/../.." && pwd)}"
WATCH="$REPO_ROOT/scripts/diagnostics/step10-phase1-repro-v4-rolling-watch.cjs"

while true; do
  code=0
  node "$WATCH" --run-ts="$RUN_TS" --pin="$PIN" --root="$WT" || code=$?
  if [[ "$code" -eq 10 || "$code" -eq 11 ]]; then
  echo "[v4-supervise] STOP code=$code at $(date -u +%Y-%m-%dT%H:%M:%SZ)" >&2
    exit "$code"
  fi
  if [[ "$code" -eq 12 ]]; then
    echo "[v4-supervise] gate_complete at $(date -u +%Y-%m-%dT%H:%M:%SZ)" >&2
    exit 0
  fi
  sleep "$WATCH_SEC"
done