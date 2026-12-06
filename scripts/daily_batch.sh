#!/usr/bin/env bash
# Two-step daily flow for the maintainer's own Linux box (cron / systemd timer).
#
#   scripts/daily_batch.sh prepare   # fetch new NASA metadata, write pending/YYYY-MM-DD.json
#   ... the Grok Bot routine (created by the owner in Grok Bot) writes results/YYYY-MM-DD.json ...
#   scripts/daily_batch.sh merge     # validate + merge results, rebuild index, commit, pull --rebase, push
#   scripts/daily_batch.sh timelapse # optional: build the newest drive sol's timelapse (needs ffmpeg + Pillow), commit, push
#   scripts/daily_batch.sh soundscape # optional: measure new photos + weather for Mars Soundscape (needs Pillow + numpy), commit, push
#   TIMELAPSE=1 scripts/daily_batch.sh merge   # merge, then the timelapse step above (off by default; see docs/timelapse.md)
#
# After a successful merge+push, redeploy the static site to Vercel project
# prj_QZQXCebnaxxiA0PcBOmWBSfmikIZ (production). Git auto-deploy is not linked,
# so the Grok Bot / agent run that performs the daily merge should call the
# Vercel connector (user-Vercel create_deployment) for that project. Never print
# tokens. merge_results.py prints this reminder after a successful push.
#
# Env: PYTHON (default python3), NO_PUSH=1 (commit locally only), NO_FETCH=1 (prepare: skip NASA fetch),
#      DATE=YYYY-MM-DD (default: today UTC), MERGE_ALL=1 (merge every results file),
#      TIMELAPSE=1 (merge: also build the timelapse), TIMELAPSE_LOOKBACK=10 (sols to scan for a drive).
# No API key is used. A lock file stops overlapping runs; output is appended to logs/daily-YYYY-MM-DD.log.
set -euo pipefail

CMD="${1:-}"
case "$CMD" in prepare|merge|timelapse) ;; *) echo "usage: $0 prepare|merge|timelapse" >&2; exit 2;; esac

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
PY="${PYTHON:-python3}"
mkdir -p logs
LOG="logs/daily-$(date -u +%Y-%m-%d).log"
exec 9>logs/.daily_batch.lock
if ! flock -n 9; then echo "another daily_batch is running; exiting" >&2; exit 0; fi

# Build the newest drive sol's timelapse; commit only assets/timelapse + the sitemap, never fail the daily run.
timelapse_step() {
  if "$PY" scripts/make_timelapse.py --auto --lookback "${TIMELAPSE_LOOKBACK:-10}"; then
    "$PY" scripts/build_index.py >/dev/null 2>&1 || true
    git add assets/timelapse sitemap.xml
    if ! git diff --cached --quiet -- assets/timelapse; then
      git commit -q -m "Add timelapse clip(s) $(date -u +%F)" -- assets/timelapse sitemap.xml
      if [ -z "${NO_PUSH:-}" ]; then git pull --rebase -q && git push -q; echo "Timelapse pushed. Redeploy to Vercel (docs/timelapse.md)."; fi
    else
      echo "no new timelapse clip"
    fi
  else
    echo "timelapse step failed (ignored)" >&2
  fi
}

# Measure new photos and weather for Mars Soundscape; commit only data/soundscape, never fail the daily run.
soundscape_step() {
  if "$PY" scripts/soundscape_build.py; then
    git add data/soundscape
    if ! git diff --cached --quiet -- data/soundscape; then
      git commit -q -m "Soundscape data $(date -u +%F)" -- data/soundscape
      if [ -z "${NO_PUSH:-}" ]; then git pull --rebase -q && git push -q; echo "Soundscape data pushed. Redeploy to Vercel."; fi
    else
      echo "no new soundscape data"
    fi
  else
    echo "soundscape step failed (ignored; needs Pillow + numpy)" >&2
  fi
}

{
  echo "=== $(date -u +%FT%TZ) daily_batch $CMD start ==="
  if [ "$CMD" = "prepare" ]; then
    ARGS=()
    [ -n "${NO_FETCH:-}" ] && ARGS+=(--no-fetch)
    [ -n "${DATE:-}" ] && ARGS+=(--date "$DATE")
    "$PY" scripts/prepare_batch.py ${ARGS[@]+"${ARGS[@]}"}
  elif [ "$CMD" = "timelapse" ]; then
    timelapse_step
  elif [ "$CMD" = "soundscape" ]; then
    soundscape_step
  else
    ARGS=()
    if [ -n "${MERGE_ALL:-}" ]; then ARGS+=(--all); elif [ -n "${DATE:-}" ]; then ARGS+=(--date "$DATE"); fi
    [ -n "${NO_PUSH:-}" ] && ARGS+=(--no-push)
    "$PY" scripts/merge_results.py ${ARGS[@]+"${ARGS[@]}"}
    [ -n "${TIMELAPSE:-}" ] && timelapse_step
    [ -n "${SOUNDSCAPE:-}" ] && soundscape_step
  fi
  echo "=== $(date -u +%FT%TZ) daily_batch $CMD done ==="
} 2>&1 | tee -a "$LOG"
exit "${PIPESTATUS[0]}"
