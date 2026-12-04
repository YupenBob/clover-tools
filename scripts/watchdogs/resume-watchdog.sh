#!/usr/bin/env bash
# Detached quota watchdog for the exam-clock pilot run.
#
# Waits until the Codex usage limit is expected to reset, probes quota with a
# cheap one-line call, and only on success resumes the paused pilot run
# (gates -> verifier -> publish). After publishing it waits for the Cloudflare
# Pages deploy and runs the deferred production verification (auto-revert on
# failure). Retries the probe every RETRY_SLEEP seconds so a later reset is
# still caught without anyone watching.
#
# Logs: .editorial/tool-runs/watchdog.log
set -u
REPO=/home/ubuntu/Clovertools
RUN=2026-11-15Tmanual-0900
cd "$REPO"
export HOME=/home/ubuntu
export PATH=/usr/local/bin:/usr/bin:/bin
export TOOL_PIPELINE_MAX_LOAD=100
CHROME="$(find "$REPO/.playwright-browsers" -maxdepth 3 -type f -name chrome 2>/dev/null | head -n 1 || true)"
[ -n "$CHROME" ] && export PLAYWRIGHT_EXECUTABLE_PATH="$CHROME"
LOG="$REPO/.editorial/tool-runs/watchdog.log"
exec >>"$LOG" 2>&1
echo "=== watchdog start $(date -Iseconds) ==="

PROBE_ATTEMPTS="${PROBE_ATTEMPTS:-12}"
RETRY_SLEEP="${RETRY_SLEEP:-1200}"

if [ "${WATCHDOG_NOWAIT:-0}" != "1" ]; then
  TARGET=$(date -u -d '2026-11-15 05:12:00' +%s)
  while [ "$(date -u +%s)" -lt "$TARGET" ]; do sleep 30; done
  echo "wait done $(date -Iseconds)"
fi

probe() {
  cd /tmp || return 1
  timeout 150 codex exec -m gpt-6.1-terra -c model_reasoning_effort=low \
    -s read-only --skip-git-repo-check - >/tmp/watchdog-probe.txt 2>&1 <<'PROBE'
Reply with OK only.
PROBE
}

attempt=1
while [ "$attempt" -le "$PROBE_ATTEMPTS" ]; do
  if probe; then
    echo "codex quota available (attempt $attempt, $(date -Iseconds))"
    break
  fi
  echo "attempt $attempt: codex quota still limited ($(date -Iseconds))"
  tail -2 /tmp/watchdog-probe.txt
  if [ "$attempt" -eq "$PROBE_ATTEMPTS" ]; then
    echo "giving up after $PROBE_ATTEMPTS attempts; nightly pipeline will retry later"
    exit 0
  fi
  sleep "$RETRY_SLEEP"
  attempt=$((attempt + 1))
done

cd "$REPO" || exit 1

# Never resume if another process already published the tool.
if grep -q "slug: 'exam-clock'" "$REPO/src/lib/tools.ts"; then
  echo "exam-clock already published; skipping resume"
else
  rm -f "$REPO/.editorial/tool-pipeline/PAUSED"
  echo "resume start $(date -Iseconds)"
  node scripts/tool-pipeline/tick.mjs --resume "$RUN"
  rc=$?
  echo "resume exit:$rc $(date -Iseconds)"
  if [ "$rc" -ne 0 ]; then
    echo "resume failed; worktree kept, see .editorial/tool-runs/$RUN/"
    exit 0
  fi
fi

# Deferred production verification: give Cloudflare Pages time to build, apply
# the parked pipeline improvement (main is clean again once the pilot is
# published), then poll CI + the live site until it settles (auto-revert on
# failure).
echo "waiting 300s for deploy $(date -Iseconds)"
sleep 300
bash "$REPO/scripts/watchdogs/apply-pipeline-improvements.sh"
echo "apply improvements exit:$? $(date -Iseconds)"
if [ -f "$REPO/scripts/tool-pipeline/verify-later.sh" ]; then
  bash "$REPO/scripts/tool-pipeline/verify-later.sh"
  echo "verify-later exit:$? $(date -Iseconds)"
else
  node scripts/tool-pipeline/tick.mjs --verify
  echo "verify exit:$? $(date -Iseconds)"
fi
node scripts/tool-pipeline/tick.mjs --report 2>/dev/null | head -n 40
echo "=== watchdog done $(date -Iseconds) ==="
