# HD-2D continuous outer runner

This foreground controller starts one bounded `codex exec` interval at a time and carries its durable handoff into the next interval. With no limit it continues until a graceful stop, hard blocker, explicit child failure, or repeated execution failure. It does not decide that art improved, edit the tracked `hd-2d/iterations/` performance record, deploy, or commit.

## Paused for new contrast basis

The finite `cave-normal-contrast-01` study now provides opt-in fixed-light/normal comparisons and preserves exact raw output. The older raw-only material policy below remains stopped. Its viewer hash is historical; do not silently refresh it or restart the old objective. See latest art-priority and the new comparison report before defining any next continuous contract.

## Active material-only policy (2026-11-28)

The user conditionally authorized unlimited surface improvement after one successful fixed-layout trial. `cave-surface-02` is the accepted paving/masonry/wood checkpoint (`7772d41a9124fe24`); see its report for the actual limited gain and remaining target gap. The fixed target is the generated **same-layout** material reference, not the older full-scene enclosure target. Map-editor work belongs to another session. `cave-loop-policy.json` records the hashes, starting checkpoint and new policy ID; old receipts remain immutable.

Only the cave surface material helper and new versioned texture assets can change. Geometry, object presence/placement, camera, walk data, raw rendering, viewer/guard and controller are frozen. A runtime before/after material-binding geometry proof complements source hashes. Frozen-file drift causes waiting without restoring another session's work. No light/fog/DoF/NN work or geometry coverage tricks. Keep ordinary preview at the accepted HTML while inspecting a frozen candidate. Each interval saves actual before/target/after, a Japanese report and the cumulative progress index.

Every three completed policy intervals review visual stagnation, using fresh Japanese-centered primary-source research. **Three consecutive completed outcomes without adopted improvement automatically pause before the fourth attempt**; explicit resume permits one more attempt. This is unlimited in total count, with evidence-based stopping. Parent actual-image review is qualitative; the old denied external independent review is not retried. Details and immutable file boundary are in `continuous-task.md`.

## Commands

```sh
npm run hd2d:continuous -- run
npm run hd2d:continuous -- run --max-intervals 1
npm run hd2d:continuous -- status
npm run hd2d:continuous -- stop --reason "Pause for visual review"
npm run hd2d:continuous -- resume
```

`run` is only for a new state directory. Use `resume` after stopped, waiting, or failed state. `--max-intervals N` is an isolated smoke/maintenance bound; the default has no arbitrary cycle count.

The runner stays in the foreground. `stop` writes a session-targeted request and never sends a signal or kills the controller/child. The active child finishes, its receipt is saved, and the controller stops before starting another interval. `status` shows the operating state, owner liveness, and stop request; visual performance remains in the existing tracked scorecard. The derived offline progress page is `hd-2d/iterations/index.html`; run `npm run hd2d:progress` to rebuild it manually. State transitions attempt that rebuild best-effort, but a renderer warning never alters receipts, controller state, or art verdicts.

## State, receipts, and recovery

All outer-controller artifacts are local-only under `.local/hd2d-continuous/`:

- `state.json`: active/waiting/failed/stopped, last operation, reason, and next action.
- `owner.lock/owner.json`: atomic single-owner lock with session UUID, PID, and OS process-start fingerprint.
- `intervals/interval-NNNNNN/receipt.json`: launch identity, child identity, execution result, separate controller/art outcomes, and hashes of fresh evidence.
- per-interval `events.jsonl`, `stderr.log`, and schema-validated `result.json`.

These outer-controller files are read-only to the art child. That boundary does not cover the tracked art-iteration state: each art interval uses the supported `npm run hd2d:iterate -- status/start/halt/resume/finish` workflow and its generated `hd-2d/iterations/` state and scorecard. Prior tracked evidence remains immutable, including when a new cycle reuses a waiting interval's frozen inputs.

A live owner with the same PID fingerprint blocks overlap. A dead PID or reused PID fingerprint permits stale-lock recovery. If a platform cannot identify a still-live process, the controller conservatively keeps the lock. Stop never uses PID-based killing.

Stale reclaimers serialize through `owner-recovery.lock` and re-read the owner before renaming it. If that recovery claim survives a crash, inspect controller/child state before removing it; it is not automatically discarded. A completed receipt published just before a crash restores its saved handoff without replaying the interval. Stopping a dead controller preserves any pending child identity, so resume cannot silently bypass it. Stop requests arriving during startup are retained.

Before launch, a receipt is written as `launched`. If the controller crashes, `resume` checks both controller and child process identities. It refuses overlap while the original child is live. An interrupted receipt without a usable completion is changed to `waiting` and is not rerun. After inspecting its logs and any costly evaluation, explicitly reconcile it:

```sh
npm run hd2d:continuous -- resume \
  --acknowledge-incomplete interval-000003 \
  --reason "Child ended before a result; capture output is incomplete" \
  --next "Reuse the valid baseline and recapture only the missing cave portrait"
```

This acknowledgement closes the old receipt as incomplete and starts a new bounded interval with the stated handoff. It does not claim the old work failed artistically.

For a live connectivity/search smoke, place a bounded instruction in a repository-relative local file and use a separate operations root. `--task` is one-shot, defaults to a read-only child sandbox, and never continues into the default art loop:

```sh
npm run hd2d:continuous -- run --root .local/hd2d-connectivity-smoke --task .local/hd2d-connectivity-smoke/task.md
```

For the real project, an alternate `--root` requires `--task`: the default art loop has one project-wide operations root and owner. This prevents a second art loop bypassing ownership by choosing another log directory.

## Child safety and continuity

The invocation uses the current Codex authentication and default model and enables live web search. The art child uses `--approve-for-me`, which supplies the supported workspace-write sandbox and routes only required escalation requests through automatic review. This lets approved localhost preview, browser, and native capture operations proceed while retaining sandbox and review enforcement. Do not combine it with `--sandbox workspace-write`: those CLI modes conflict. A one-shot read-only `--task` instead keeps `--sandbox read-only` and does not enable automatic approval. The runner never changes global approval/sandbox configuration and never uses a model override, a network-access override, or `--dangerously-bypass-approvals-and-sandbox`.

A first sandbox `EPERM`, browser `SIGABRT`, or process-signal denial is a request for one narrow auto-reviewed escalation, not yet a hard blocker. A delegated worker that cannot obtain approval reports the exact failed command to its interval parent; the interval parent owns the narrow preview/Chrome attempt. If automatic review explicitly denies the request or is unavailable, preserve that exact reason and wait. Never broaden permissions, use an unsafe bypass, or blindly repeat a denied, aborted, or costly operation. The child reads `continuous-task.md`; that contract limits it to existing background-map quality, requires fresh Japanese-centered primary-source research during ideation/skill improvement, and keeps character-art evidence read-only.

Schema validation requires a fresh same-interval durable artifact for every completed art outcome, including repair or rejection. Hard blockers become `waiting`. Only a demonstrable pre-launch failure uses 5-second then 30-second backoff; the third consecutive pre-launch failure becomes `failed`. A nonzero exit or invalid result after launch may follow edits or costly evaluation, so it becomes an incomplete `waiting` interval requiring explicit reconciliation and is never automatically retried. A child-reported failure stops immediately. Completed art stagnation is not a controller failure: the next handoff must change the art hypothesis.

The controller does not set a timeout because capture/evaluation cost varies. Consequently a graceful stop can take as long as the current interval. Use `CODEX_EXECUTABLE` only to select a compatible Codex binary (or an isolated fake in tests).
