#!/usr/bin/env bash
# Two-step daily flow for the maintainer's own Linux box (cron / systemd timer).
#
#   scripts/daily_batch.sh prepare   # fetch new NASA metadata, write pending/YYYY-MM-DD.json
#   ... the Grok Bot routine (created by the owner in Grok Bot) writes results/YYYY-MM-DD.json ...
#   scripts/daily_batch.sh merge     # validate + merge results, rebuild index, commit, pull --rebase, push
#
# After a successful merge+push, redeploy the static site to Vercel project
# prj_QZQXCebnaxxiA0PcBOmWBSfmikIZ (production). Git auto-deploy is not linked,
# so the Grok Bot / agent run that performs the daily merge should call the
# Vercel connector (user-Vercel create_deployment) for that project. Never print
# tokens. merge_results.py prints this reminder after a successful push.
#
# Env: PYTHON (default python3), NO_PUSH=1 (commit locally only), NO_FETCH=1 (prepare: skip NASA fetch),
#      DATE=YYYY-MM-DD (default: today UTC), MERGE_ALL=1 (merge every results file).
# No API key is used. A lock file stops overlapping runs; output is appended to logs/daily-YYYY-MM-DD.log.
set -euo pipefail

CMD="${1:-}"
case "$CMD" in prepare|merge) ;; *) echo "usage: $0 prepare|merge" >&2; exit 2;; esac

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
PY="${PYTHON:-python3}"
mkdir -p logs
LOG="logs/daily-$(date -u +%Y-%m-%d).log"
exec 9>logs/.daily_batch.lock
if ! flock -n 9; then echo "another daily_batch is running; exiting" >&2; exit 0; fi

{
  echo "=== $(date -u +%FT%TZ) daily_batch $CMD start ==="
  if [ "$CMD" = "prepare" ]; then
    ARGS=()
    [ -n "${NO_FETCH:-}" ] && ARGS+=(--no-fetch)
    [ -n "${DATE:-}" ] && ARGS+=(--date "$DATE")
    "$PY" scripts/prepare_batch.py ${ARGS[@]+"${ARGS[@]}"}
  else
    ARGS=()
    if [ -n "${MERGE_ALL:-}" ]; then ARGS+=(--all); elif [ -n "${DATE:-}" ]; then ARGS+=(--date "$DATE"); fi
    [ -n "${NO_PUSH:-}" ] && ARGS+=(--no-push)
    "$PY" scripts/merge_results.py ${ARGS[@]+"${ARGS[@]}"}
  fi
  echo "=== $(date -u +%FT%TZ) daily_batch $CMD done ==="
} 2>&1 | tee -a "$LOG"
exit "${PIPESTATUS[0]}"
