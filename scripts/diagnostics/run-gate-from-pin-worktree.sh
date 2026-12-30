#!/usr/bin/env bash
# Run measurement gates from a clean git worktree at PIN (never from the editable dev checkout).
set -euo pipefail

REPO_ROOT="${REPO_ROOT:-$(cd "$(dirname "$0")/../.." && pwd)}"
PIN_FULL="${1:?usage: run-gate-from-pin-worktree.sh <40-char-PIN> [worktree-dir] [gate-command...]}"
WT_DIR="${2:-/tmp/gate-${PIN_FULL:0:12}}"
shift 2 || true
if [[ $# -eq 0 ]]; then
  set -- node scripts/diagnostics/step10-phase1-repro-50x3.cjs \
    --concurrent-passes \
    --check-out=phase1-repro-50x3-check-v4.json \
    --progress-out=phase1-repro-50x3-progress-v4.json \
    --gate-version=v4
fi

cd "$REPO_ROOT"
PIN_RESOLVED="$(git rev-parse "$PIN_FULL")"

if [[ ! -d "$WT_DIR/.git" && ! -f "$WT_DIR/.git" ]]; then
  git worktree add --detach "$WT_DIR" "$PIN_RESOLVED"
fi

WT_HEAD="$(git -C "$WT_DIR" rev-parse HEAD)"
if [[ "$WT_HEAD" != "$PIN_RESOLVED" ]]; then
  echo "worktree HEAD $WT_HEAD != PIN $PIN_RESOLVED" >&2
  exit 1
fi
if [[ -n "$(git -C "$WT_DIR" status --porcelain | grep -vE '^.. node_modules/|^\?\? node_modules/|^\?\? diagnostics/tracking/runs/' || true)" ]]; then
  if git -C "$WT_DIR" status --porcelain | grep -qvE '^.. node_modules/|^\?\? node_modules/|^\?\? diagnostics/tracking/runs/|^\?\? diagnostics/tracking/step10/gate-probe-traces-'; then
    git -C "$WT_DIR" status --porcelain >&2
    echo "refuse: gate worktree $WT_DIR has disallowed changes" >&2
    exit 1
  fi
fi

if [[ ! -d "$WT_DIR/node_modules/playwright" ]]; then
  echo "Installing devDependencies in gate worktree (playwright)…" >&2
  (cd "$WT_DIR" && npm ci --no-audit --no-fund)
fi

export GATE_HARNESS_PIN="$PIN_RESOLVED"
export GATE_FROM_PIN_WORKTREE=1
export SIM_REQUIRE_GATE_PIN=1

cd "$WT_DIR"
exec "$@"