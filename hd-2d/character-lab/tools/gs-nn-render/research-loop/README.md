# NN render research loop

`runner.mjs` is the only outer controller. It owns `.local/nn-render-research/`; each child writes a pinned, immutable interval directory under `work/nn-render/research/cycles/interval-NNNNNN/`. The controller, this harness, `policy.json`, and `task.md` are read-only to research children; neural-quality work cannot weaken its own gates.

From this directory use `node runner.mjs run`, `node runner.mjs status`, `node runner.mjs stop --reason "..."`, or `node runner.mjs resume`. `node runner.mjs index` rebuilds the offline index without launching a child. `--max-intervals N` is optional; without it the controller continues until a waiting/failed result or a graceful stop. A stop never kills the active child. An interrupted receipt is never replayed: inspect it and resume with `--acknowledge-incomplete ID --reason ... --next ...`.

Before every launch the frozen policy asset is hash-checked. `baselineReference` and `candidateReference` are repository-relative regular artifact files, never URLs, directories, or symlinks. Results require a fresh current-cycle plan, evaluation, review, report, and—when measured—a positive-size PNG plus candidate artifact. Receipts pin hashes for those records, the baseline, candidate, and images.

The Japanese offline registry at `work/nn-render/index.html` is rebuilt after state transitions and includes seed history, incomplete/waiting receipts, actual thumbnails, cadence/research state, and comparison groups. An index failure does not invalidate a valid research receipt or retrain it, but it stops the controller before another costly interval; run `node runner.mjs index`, then `resume`.

While a child is active, the existing runner refreshes the same offline registry every 30 seconds. The current panel reads at most 64 KiB from the newest current-interval training log and event log, keeps recorded state separate from fingerprinted process status, and labels elapsed/loss as training diagnostics rather than art evidence. The page reload toggle defaults on and works from `file://`; no daemon or network request is used.

The first trial uses the existing frozen R4 environment. A later fundamental replan may introduce an official/licensed dependency or weight only when its reason, hash, size, and isolated NN-local environment/cache are planned and recorded. It must not alter shared environments, global settings, paid services, or accounts.

## Interval artifact contract

Write `plan.json` before experiment work. For the interval supplied in the prompt,
`evaluation.json` has this shape (replace the example paths and findings with
real evidence; this is not a recorded experiment):

```json
{
  "basisId": "fixed-camera-masks-metric-v1",
  "trainingSetId": "cardinal4-v1",
  "hypothesis": "The bounded scientific question",
  "directionId": "descriptor-spatial-regularization-v1",
  "adoption": "reject",
  "measured": true,
  "metrics": [{"name": "train-valid-fg-L1", "value": null, "unit": "RGB0-1", "direction": "min"}],
  "observations": ["Actual PNG observations, including development-angle defects"],
  "baselineReference": "repository-relative/existing-baseline-receipt.json",
  "candidateReference": "current-interval/fresh-inference-receipt.json",
  "images": ["current-interval/fresh-candidate.png"],
  "uncertainty": "Self-review; teacher-free views have no GT error",
  "nextPlan": {
    "directionId": "next-bounded-direction",
    "action": "Concrete next experiment",
    "changes": ["What changes and why"]
  }
}
```

`metrics` may be empty for a qualitative image comparison. Missing values stay
`null`, never zero. A measured result needs a fresh candidate artifact and at
least one fresh positive-size PNG inside its current interval; an `improved`
research outcome also requires `adoption: "adopt"`. This is a research-candidate
decision, separate from final all-angle art acceptance.

`loop-review.json` requires `completedOrdinal`, `reviewDue`, `stagnation`
(`improving`, `stagnant`, `uncertain`), nonempty `observations`, `comparedCycles`,
`researchPath` (null or a current-interval path), and the same `nextPlan` as the
evaluation. At a due review, `comparedCycles` must list the two supplied previous
IDs in order, followed by the current ID. Stagnation or three outcomes without
improvement requires fresh research before completing and continuing: save
`searchQueries` and opened `sources` with `url`, ISO `openedAt`, `technique`,
`decision`, and `reason`. Include that file in `freshEvidence`, and choose a
different next direction. When search is externally blocked, save available
artifacts and return `waiting` with the exact blocker; it does not consume cadence.

The final result schema is written to `.local/nn-render-research/child-result.schema.json`.
All four artifact paths must be inside the current interval and included in
`freshEvidence`. `hardBlocker` is nonempty only for `waiting`, otherwise null.
Use `researchOutcome` improved/rejected/diagnostic/unknown; use
`controllerOutcome` completed/waiting/failed. The report is Japanese, offline HTML.
