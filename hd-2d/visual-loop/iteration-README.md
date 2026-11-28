# HD2D bounded iteration controller

This records one deliberate cycle. It never builds, captures, evaluates, deploys, or starts another cycle automatically.

```sh
npm run hd2d:iterate -- start --plan hd-2d/visual-loop/cycle-plan.example.json
npm run hd2d:iterate -- status
npm run hd2d:iterate -- halt --state waiting --reason "Reviewer unavailable" --next "Run the fixed packet"
npm run hd2d:iterate -- resume --owner visual-reviewer
```

`resume` records and prints the explicit owner/operation handoff only; no tools are launched.

Finish requires the active `cycleId` and records `operation`, verified `evidence`, optional `measurement`, plus optional `nextAction`, `owner`, `uncertainty`, `baselineId`, `candidateId`, and human-provided `bestComparable`.

```json
{
  "schemaVersion": 1,
  "cycleId": "loop-example-01",
  "operation": { "status": "completed", "summary": "Captured and reviewed fixed conditions." },
  "baselineId": "baseline-content-id",
  "candidateId": "candidate-content-id",
  "uncertainty": "One evaluation does not estimate judge variance.",
  "nextAction": "Human source review.",
  "evidence": [{ "path": "hd-2d/results/example/comparison.json", "sha256": "64-lowercase-hex-digest" }],
  "measurement": { "metrics": { "meanDelta": 5, "blockingVisualDefects": [] }, "judgment": "defer", "rationale": "Human review remains required." }
}
```

```sh
npm run hd2d:iterate -- finish --record hd-2d/visual-loop/finish-record.json
```

Measurement judgments are `adopt`, `reject`, or `defer`; omitting measurement records `unknown`. Evidence paths are repository-relative regular files whose hashes must match at completion. Records live in `hd-2d/iterations/`: state, immutable plans/decisions/events, and a regenerated scorecard. Different evaluation bases are separate comparison groups. The scorecard never infers a best result.

Mutations use `hd-2d/iterations/.iteration.lock`. If a lock remains after interruption, inspect state and immutable records before removing it; do not blindly rerun capture or evaluation.

## Offline progress page

`npm run hd2d:progress` regenerates `hd-2d/iterations/index.html` and per-cycle `reports/*.html` for offline `file://` review. Successful tracked lifecycle mutations regenerate it best-effort; a rendering warning never changes authoritative state or a recorded decision. The page treats absent captures and absent measurements as unknown, and does not compare different evaluation bases.
