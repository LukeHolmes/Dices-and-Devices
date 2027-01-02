#!/usr/bin/env bash
# Poll in-flight arm meta; when present with 150 valid, continue pipeline from next arm.
set -euo pipefail
REPO_ROOT="${REPO_ROOT:-$(cd "$(dirname "$0")/../.." && pwd)}"
cd "$REPO_ROOT"
WT_DIR="${PHASE2_HARNESS_WORKTREE:-$REPO_ROOT/.worktrees/phase2b-pin-2a59bbdc2207}"
export PHASE2_HARNESS_WORKTREE="$WT_DIR"
export RULES_MEASURE_ROOT="$REPO_ROOT"
INTERVAL="${PHASE2B_POLL_SEC:-120}"
ARM="${1:-Q0}"
NEXT_ARM="${2:-}"
while true; do
  node scripts/diagnostics/step12-phase2b-progress-poll.cjs >/dev/null
  META="$REPO_ROOT/diagnostics/tracking/step12/phase2b-arm-${ARM}-meta.json"
  if [[ -f "$META" ]]; then
  VALID="$(node -e "const m=require(process.argv[1]);const {parseCsv}=require('./scripts/exp-report-common.cjs');const {measurementCompleteRids}=require('./scripts/diagnostics/stage-gates.cjs');const fs=require('fs');const p=require('path');const csv=p.join(process.argv[2],'diagnostics/tracking/runs',m.batch_id+'.csv');if(!fs.existsSync(csv))process.exit(2);console.log(measurementCompleteRids(parseCsv(fs.readFileSync(csv,'utf8'))).size)" "$META" "$REPO_ROOT")"
    if [[ "$VALID" -ge 150 ]]; then
      break
    fi
  fi
  sleep "$INTERVAL"
done
if [[ -z "$NEXT_ARM" ]]; then
  case "$ARM" in
    Q0) NEXT_ARM=Q5 ;;
    Q5) NEXT_ARM=Q8 ;;
    Q8) NEXT_ARM=Q10 ;;
    Q10) NEXT_ARM=Q15 ;;
    Q15) NEXT_ARM=Q15 ;;
  esac
fi
if [[ "$ARM" == "Q0" && "$NEXT_ARM" == "Q5" ]]; then
  exec node scripts/diagnostics/step12-phase2b-pre-q5-gate.cjs
fi
exec bash scripts/diagnostics/step12-phase2b-resume-pipeline.sh "$NEXT_ARM"