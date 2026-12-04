# `.editorial` production script migration

## Classification

| Files or contents | Class | Evidence and handling |
| --- | --- | --- |
| `.editorial/tool-runs/severe-watchdog.mjs` | Production | `clover-severe-watchdog.service` runs it every 10 minutes. Copied to `scripts/watchdogs/severe-watchdog.mjs`; the source stays in place pending systemd update and owner validation. |
| `.editorial/tool-runs/apply-pipeline-improvements.sh`, `resume-watchdog.sh`, `resume-watchdog-1010.sh` | Production | The resume scripts automate pipeline work and invoke the apply script. The two resume variants differ in retry count and target time, so both are retained. Copies are under `scripts/watchdogs/`; the apply script continues to read/write patches, run records and logs under `.editorial/tool-runs/`. |
| `.editorial/bin/chromium` | Executable support wrapper | Wrapper launches the locally installed Playwright headless shell. No direct reference was found in maintained files; copied to `scripts/bin/chromium` with the same relative target. |
| `.editorial/tools/decide-translate.mjs`, `precheck-i18n.mjs`, `precheck-zh.mjs`, `usage-report.mjs` | Production | `scripts/editorial/tick-driver.mjs` invokes these tools; `scripts/editorial/codex-worktree.mjs` also emits an instruction to run `precheck-zh`. Copies are under `scripts/editorial/tools/`, and maintained callers now point there. Their state paths still resolve through `scripts/editorial/lib/paths.mjs`. |
| `.editorial/tools/codex-run.mjs` | Inactive duplicate | No maintained caller points to this ignored copy; maintained code uses the tracked `scripts/editorial/codex-run.mjs`. Left untouched. |
| `.editorial/queue.json`, `state.json`, `config.json`, `tool-pipeline/{queue,state}.json`, watchdog state and `PAUSED` markers | Runtime state/configuration | Read or written by the pipeline and watchdog. Remain ignored. |
| `.editorial/runs/`, `drafts/`, `staging/`, `backups/`, `tool-runs/` records/logs, `tool-worktrees/`, `usage/`, `gsc/`, `topics/`, `suggest/`, `patches/`, `spikes/`, `prompts/` | Runtime or generated work products | Queue output, worktree snapshots, logs, generated evidence and operational prompts; remain ignored. The specific production scripts listed above are copied out, while their associated runtime files remain here. |
| `.editorial/locks/`, `secrets/`, `.chromium-profile/`, `watchdog/`, `tool-pipeline/`, `tools/` other than the four active tools above, and root `foreign-paths.json`, `last-prepare.json`, `queue-seed.log`, `watchdog-error.json`, `watchdog.log`, handoff/pending files and queue backups | Runtime/support state | Locks, credentials, browser profile, pipeline/watchdog state and logs, path/prepare metadata, operational handoff data, and queue snapshots; remain ignored. The only file in `.editorial/bin/` is the copied Chromium wrapper listed above. |

The repository ignore rule remains `.editorial/`, so runtime data stays excluded. Production copies are outside that directory and can be reviewed normally. Existing source files have not been removed. The systemd unit still points to the old watchdog path until an owner applies the change below.

## Validation performed

- `node --check` passed for the migrated watchdog and four active editorial tools, and the two edited callers.
- `bash -n` passed for the three migrated shell scripts; `sh -n` passed for the Chromium wrapper.
- `git check-ignore` confirmed `.editorial/queue.json`, `config.json`, `runs/latest.json`, `drafts/`, `locks/`, `secrets/`, and `prompts/` remain ignored.
- The watchdog was not executed because it writes `.editorial/watchdog/state.json` and may create or remove `SEVERE.json`; per the requested safe check, only syntax validation was run. The apply script was not executed because it can modify the worktree, commit, and push to `origin main`.
- No systemd unit, service, timer, or runtime state was changed.

## Owner action: systemd path update

After reviewing and deploying this branch, the owner can create a service drop-in with:

```sh
sudo systemctl edit clover-severe-watchdog.service
```

Set the drop-in contents to:

```ini
[Service]
ExecStart=
ExecStart=/usr/local/bin/node /home/ubuntu/Clovertools/scripts/watchdogs/severe-watchdog.mjs
```

Then run:

```sh
sudo systemctl daemon-reload
sudo systemctl cat clover-severe-watchdog.service
```

The first command reloads systemd's unit definitions; the second confirms the effective `ExecStart`. The existing timer will use the updated service on its next activation, so a restart is not required for this one-shot service.

## Rollback

For the repository changes before commit, restore the edited tracked files and remove only the newly created paths (`scripts/watchdogs/`, `scripts/editorial/tools/{decide-translate,precheck-i18n,precheck-zh,usage-report}.mjs`, `scripts/bin/chromium`, and this report). The old ignored source files remain available. If the migration has been committed, revert that migration commit.

To roll back the systemd drop-in, remove `/etc/systemd/system/clover-severe-watchdog.service.d/override.conf` with owner approval, then run `sudo systemctl daemon-reload`; the original unit again points to `.editorial/tool-runs/severe-watchdog.mjs`.
