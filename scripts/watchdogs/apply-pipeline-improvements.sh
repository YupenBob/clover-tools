#!/usr/bin/env bash
# Apply the deferred-verification pipeline improvement once the pilot publish is
# done and main is clean again.
#
# While the exam-clock pilot worktree is waiting to be published, main must stay
# pristine at the pilot base SHA, so this improvement is parked as a patch and
# applied by the quota watchdog *after* the pilot run is published. Runs the
# unit test suite before committing and pushing.
set -u
REPO=/home/ubuntu/Clovertools
SELF_DIR="$REPO/.editorial/tool-runs"
PATCH="$SELF_DIR/pipeline-improvements.patch"
RUN_JSON="$REPO/.editorial/tool-runs/2026-11-15Tmanual-0900/run.json"
cd "$REPO" || exit 1
export HOME=/home/ubuntu
export PATH=/usr/local/bin:/usr/bin:/bin
LOG="$SELF_DIR/apply-improvements.log"
exec >>"$LOG" 2>&1
echo "=== apply improvements start $(date -Iseconds) ==="

if [ -f "$REPO/scripts/tool-pipeline/verify-later.sh" ]; then
  echo "already applied; nothing to do"
  exit 0
fi
if [ ! -f "$PATCH" ]; then
  echo "patch missing: $PATCH"
  exit 1
fi

status="$(node -e "try{const r=JSON.parse(require('fs').readFileSync('$RUN_JSON','utf8'));process.stdout.write(r.status||'')}catch(e){process.stdout.write('')}" 2>/dev/null)"
echo "pilot run status: ${status:-unknown}"
case "$status" in
  published|verified) ;;
  *)
    echo "pilot not published yet; leaving main untouched"
    exit 0
    ;;
esac

if [ -n "$(git status --porcelain)" ]; then
  echo "main checkout is dirty; not applying patch"
  git status --porcelain
  exit 1
fi

if ! git apply --check "$PATCH"; then
  echo "patch does not apply cleanly; leaving main untouched"
  exit 1
fi
git apply "$PATCH" || exit 1
chmod +x "$REPO/scripts/tool-pipeline/verify-later.sh"
echo "patch applied; running npm test"
npm test >"$SELF_DIR/apply-improvements-test.log" 2>&1
rc=$?
echo "npm test exit:$rc"
tail -5 "$SELF_DIR/apply-improvements-test.log"
if [ "$rc" -ne 0 ]; then
  echo "tests failed; reverting working tree"
  git apply -R "$PATCH" || true
  rm -f "$REPO/scripts/tool-pipeline/verify-later.sh"
  exit 1
fi

git add -- scripts/tool-pipeline/verify-later.sh scripts/tool-pipeline/nightly.sh scripts/tool-pipeline/lib/verify-deploy.mjs scripts/tests/tool-pipeline.test.mjs docs/TOOL-PIPELINE.md
git -c user.name="CloverTools Tool Bot" -c user.email="tool-bot@clovertools.cn" \
  commit -m "feat(pipeline): verify CI and production after publishing" \
  -- scripts/tool-pipeline/verify-later.sh scripts/tool-pipeline/nightly.sh scripts/tool-pipeline/lib/verify-deploy.mjs scripts/tests/tool-pipeline.test.mjs docs/TOOL-PIPELINE.md
rc=$?
echo "commit exit:$rc"
if [ "$rc" -ne 0 ]; then
  echo "commit failed; leaving changes in the working tree"
  exit 1
fi
git push origin main
echo "push exit:$? head:$(git rev-parse --short HEAD)"
echo "=== apply improvements done $(date -Iseconds) ==="
