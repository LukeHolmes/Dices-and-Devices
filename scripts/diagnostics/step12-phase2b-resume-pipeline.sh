#!/usr/bin/env bash
# After an in-flight arm completes (or failure), continue sealed pipeline from next arm.
set -euo pipefail
REPO_ROOT="${REPO_ROOT:-$(cd "$(dirname "$0")/../.." && pwd)}"
cd "$REPO_ROOT"
WT_DIR="${PHASE2_HARNESS_WORKTREE:-$REPO_ROOT/.worktrees/phase2b-pin-2a59bbdc2207}"
PIN="$(git -C "$WT_DIR" rev-parse HEAD)"
export PHASE2_HARNESS_WORKTREE="$WT_DIR"
export RULES_MEASURE_ROOT="$REPO_ROOT"
export GATE_HARNESS_PIN="$PIN"
export PHASE2_HARNESS_PIN="$PIN"
export GATE_FROM_PIN_WORKTREE=1
export GATE_WORKTREE="$WT_DIR"
START="${1:-Q5}"
exec node scripts/diagnostics/step12-phase2b-pipeline.cjs --measure-root="$REPO_ROOT" --start-arm="$START"