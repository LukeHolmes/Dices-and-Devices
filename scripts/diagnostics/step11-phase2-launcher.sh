#!/usr/bin/env bash
# Orchestration-only launcher: tmux Phase 2 screen pipeline (harness 6eb7b18, rules 7411228).
set -euo pipefail

HARNESS_WT="${PHASE2_HARNESS_WORKTREE:-/tmp/gate-phase2-harness-5e3da54}"
MEASURE_ROOT="${RULES_MEASURE_ROOT:-/tmp/gate-7411228744ba}"
REPO_ROOT="${PHASE2_REPO_ROOT:-/agent/repos/Dices-and-Devices}"
HARNESS_PIN="${PHASE2_HARNESS_PIN:-6eb7b1800d3020bf2c853d972fb19fd6c342c075}"
SESSION="${STEP11_TMUX_SESSION:-step11-staged-phase2}"
LOG="${STEP11_PIPELINE_LOG:-/opt/cursor/artifacts/step11-staged-phase2-resume.log}"
TMUX=(tmux -f /exec-daemon/tmux.portal.conf)

export NODE_PATH="${NODE_PATH:-/agent/repos/Dices-and-Devices/node_modules}"
export SIM_CDN_FIXTURE_DIR="${SIM_CDN_FIXTURE_DIR:-$REPO_ROOT/diagnostics/tracking/cdn/fixture}"
export PHASE2_HARNESS_PIN="$HARNESS_PIN"
export PHASE2_HARNESS_WORKTREE="$HARNESS_WT"
export RULES_MEASURE_ROOT="$MEASURE_ROOT"
export GATE_HARNESS_PIN="$HARNESS_PIN"
export GATE_FROM_PIN_WORKTREE=1
export GATE_WORKTREE="$HARNESS_WT"
export STEP11_PARALLEL="${STEP11_PARALLEL:-6}"
export SIM_BATCH_CHECKPOINT=1
export SIM_BATCH_AUTO_RESUME=1
export SIM_STAGE_SPOT_REPLAY="${SIM_STAGE_SPOT_REPLAY:-0}"
export PHASE2_REPO_ROOT="$REPO_ROOT"
# Health gate on, but incomplete/stuck: write JSON, auto-retry once, do not abort (PIN/config still abort).
export SIM_STEP11_STRICT_HEALTH="${SIM_STEP11_STRICT_HEALTH:-1}"
export SIM_STEP11_HEALTH_POLICY="${SIM_STEP11_HEALTH_POLICY:-nonblocking_incomplete_v1}"

# Orchestration overlay onto harness worktree (HEAD still 6eb7b18; GATE_ORCHESTRATION_STAGE_GATES=1).
OVERLAY_JSON=$(node "$REPO_ROOT/scripts/diagnostics/step11-orchestration-overlay.cjs" --print-json)
export PHASE2_ORCHESTRATION_OVERLAY_ID=$(node -e "const d=JSON.parse(process.argv[1]);process.stdout.write(d.orchestration_overlay_id)" "$OVERLAY_JSON")
export PHASE2_ORCHESTRATION_SOURCE_COMMIT=$(node -e "const d=JSON.parse(process.argv[1]);process.stdout.write(d.source_commit)" "$OVERLAY_JSON")
cp "$REPO_ROOT/scripts/diagnostics/stage-gates.cjs" "$HARNESS_WT/scripts/diagnostics/stage-gates.cjs"
cp "$REPO_ROOT/scripts/diagnostics/gate-harness-pin.cjs" "$HARNESS_WT/scripts/diagnostics/gate-harness-pin.cjs"
export GATE_ORCHESTRATION_STAGE_GATES=1

if pgrep -f "step11-staged-screen-pipeline.cjs.*measure-root=$MEASURE_ROOT" >/dev/null 2>&1; then
  echo "step11 pipeline already running for measure root $MEASURE_ROOT" >&2
  exit 0
fi

"${TMUX[@]}" kill-session -t "$SESSION" 2>/dev/null || true

RUN_INLINE=$(cat <<EOF
export NODE_PATH='$NODE_PATH' SIM_CDN_FIXTURE_DIR='$SIM_CDN_FIXTURE_DIR'
export PHASE2_HARNESS_PIN='$HARNESS_PIN' PHASE2_HARNESS_WORKTREE='$HARNESS_WT' RULES_MEASURE_ROOT='$MEASURE_ROOT'
export GATE_HARNESS_PIN='$HARNESS_PIN' GATE_FROM_PIN_WORKTREE=1 GATE_WORKTREE='$HARNESS_WT'
export STEP11_PARALLEL='$STEP11_PARALLEL' SIM_BATCH_CHECKPOINT=1 SIM_BATCH_AUTO_RESUME=1 SIM_STAGE_SPOT_REPLAY='$SIM_STAGE_SPOT_REPLAY' SIM_STEP11_STRICT_HEALTH='$SIM_STEP11_STRICT_HEALTH' SIM_STEP11_HEALTH_POLICY='$SIM_STEP11_HEALTH_POLICY' PHASE2_REPO_ROOT='$REPO_ROOT' GATE_ORCHESTRATION_STAGE_GATES=1 PHASE2_ORCHESTRATION_OVERLAY_ID='$PHASE2_ORCHESTRATION_OVERLAY_ID' PHASE2_ORCHESTRATION_SOURCE_COMMIT='$PHASE2_ORCHESTRATION_SOURCE_COMMIT'
HARNESS_STEP11='$HARNESS_WT/diagnostics/tracking/step11'
MEASURE_STEP11='$MEASURE_ROOT/diagnostics/tracking/step11'
mkdir -p "\$MEASURE_STEP11"
(
  while true; do
    if ! pgrep -f step11-staged-screen-pipeline.cjs >/dev/null; then break; fi
    shopt -s nullglob
    for f in "\$HARNESS_STEP11"/step11-checkpoint-*.json; do mv -f "\$f" "\$MEASURE_STEP11/"; done
    shopt -u nullglob
    sleep 15
  done
) &
exec node scripts/diagnostics/step11-staged-screen-pipeline.cjs --measure-root='$MEASURE_ROOT' --skip-v4-gate >> '$LOG' 2>&1
EOF
)

"${TMUX[@]}" new-session -d -s "$SESSION" -c "$REPO_ROOT" -- bash -lc "$RUN_INLINE"
echo "started tmux session $SESSION"