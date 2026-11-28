# Character art RSI iterations

Run `npm run art:iterate -- start --plan <in-repo-plan.json>` to create a bounded run. The runner never generates images, scores art, or chooses adoption.

Run `npm run art:index` to rebuild the offline [run index](../index.html). It derives newest-first rows, report links, candidate thumbnails, and the recorded decision/adoption fields from each run's `run.json`, `plan.json`, `parent-review.json`, and state. It never edits run evidence. Completing a run also refreshes this index; rebuilding a per-run report refreshes it as well.

## Start plan schema

`version` must be `1`. Required fields are `run_id` (lowercase letters, digits, hyphens), `owner`, `question`, `decision_rule`, `baseline: { id, paths: [project-relative files] }`, `skills: { art, judge }`, `evaluation: { basis_id, cases: ["villager", "hero", "red-dragon"], criteria: ["appeal", "octopathReferenceCloseness", "characterMonsterPersonality", "smallScaleAppeal"] }`, `work: { bounded_action, limit }`, and `next: { owner, action }`.

An optional project-relative `protocol` path is copied byte-for-byte to run-root `protocol.json`; it must be prepared blind-safe by the owner. Without it the runner creates only a minimal blind-safe template. `start` atomically reserves `ACTIVE.json` and then the run directory before writing anything. It freezes the plan, two skill files, and baseline files under collision-free names, then writes SHA-256 receipts, `protocol.json`, `state.json`, and `handoff.json`. A failed start clears only its own active reservation and leaves an interrupted run directory visible instead of deleting partial evidence. The actual run-root `plan.json` and `protocol.json` must continue to match the frozen source receipts.

The independent judge must receive both explicit paths: run-root `protocol.json` and the applicable judge snapshot under `frozen/`. Do not infer that the protocol sits beside the snapshot. `status` validates completion receipts and reports source drift. `recover --run ID --owner OWNER --reason TEXT --next TEXT [--state active|waiting]` records a durable operation-history handoff only; it never reruns generation or evaluation. While `ACTIVE.json` exists, `--owner` must match its logical owner; recovery is not an arbitrary ownership takeover. `complete --run ID` checks evidence and hashes before clearing active state.

## Completion evidence

Keep the existing `evaluation-blind.json` layout used by `build-report.py`: three ordered cases (`villager`, `hero`, `red-dragon`), `A` and `B`, and the four score objects containing integer `value` from 0 through 4 plus non-empty `evidence`. Add a top-level receipt:

```json
"raw_review_capture": { "path": "review/raw-evidence.json", "sha256": "64 lowercase hex characters" }
```

Also add `measurement_evidence` for `review/measurements.json` with the same `{path, sha256}` form and a top-level `basis_id` matching the plan. Every measured case needs `overallPreferred` (`A`, `B`, or `tie`). The measurement receipt must identify and hash the six mapped baseline/candidate PNG originals.

`parent-review.json` retains its prose and owner-authored `measurement_summary`, `latest`, `best_comparable`, and `adopted` fields. It adds `candidate_decision` (`adopt`, `reject`, `defer`, or `unknown`), a non-empty `reason`, required `next: { "owner": "...", "action": "..." }`, `decode_mapping` for `review/blind-map.json`, and `verification_evidence` for a JSON manifest containing `files: [{ "path": "...", "sha256": "..." }]`. That manifest must cover the six original PNGs, blind map, measurements, raw capture manifest, and report-relevant packet/capture files. The controller verifies nested hashes and blind-map identities; it does not rank scores or rewrite the owner's fields.

If no admissible measurement exists, use `measurement_status: "unknown"` plus a non-empty `unknown_reason` in `evaluation-blind.json`, omit `cases` and raw/measurement receipts, and use `candidate_decision: "unknown"`. Do not insert zero scores. Completion writes `evidence-summary.json`; completed `status` rechecks every immutable receipt. The generated [SCORECARD.md](./SCORECARD.md) separates operational state from measurement, escapes table text, and publishes a verdict only after the completed evidence summary verifies.
## Restoring archived runs

Images and evaluation evidence are archived by run. Before rechecking an old run with `status` or starting a plan that uses its images, restore any missing `hd-2d/art-rsi/runs/<run-id>` directories. [Backup and restore](../../../docs/experiment-backups.md)

