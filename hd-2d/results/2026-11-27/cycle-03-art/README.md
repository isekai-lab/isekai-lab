# Cycle 03 art — Japanese research, cave trial, and continuous operation

2026-11-27 JST. **Reject the cave candidate; retain selected content `974ba74f8e1dd6de`.** A passing build and a changed image did not establish the requested artistic advance. The unbounded outer runner is now prepared to continue from this rejection rather than repeating the same texture idea.

## Artistic input

The user prioritized existing map art toward the fixed Octopath benchmark over expanding to a new village. [Research](research.json) inspected Japanese primary creator/developer explanations and official making-of pages. [Character transfer assessment](art-gap-assessment.json) translated the character pipeline's construction→finished expression, weight-bearing silhouette, quiet value masses and concentrated detail into map hypotheses. Character artifacts were read-only; its loop-04 deferral was retained as a limitation.

[Plan](plan.json) fixed the existing six views, cameras, routes, lighting layout and rubric. The baseline was the original cycle-02 accepted capture/review, reused with its original timestamps; no fresh baseline measurement is claimed. The first candidate used [skill v0.3](skill-before/SKILL.md). Its oversized rectangular floor patterns were rejected before independent evaluation ([pre-review](pre-review-01.json), [two preserved images/reports](rejected-pre-review-01/manifest.json), [source patch](pre-review-01.patch)).

A fresh [Japanese rock-painting search](research-repair.json) and that visible failure informed [skill v0.4](skill-repair/SKILL.md): macro form must not be simulated by enlarging tiled texture. The repair kept supported wall-foot masses and a faceted arch, added irregular cave-only material marks, separated the floor material, and corrected wall-face texture spans. [Final candidate patch](candidate.patch); evaluated content `650f036a3c631305`.

## Fixed evaluation and rejection

| Map | View | Baseline | Candidate |
| --- | --- | ---: | ---: |
| Town | Landscape | 50 | 50 |
| Town | Portrait | 45 | 45 |
| Forest | Landscape | 50 | 50 |
| Forest | Portrait | 50 | 45 |
| Cave | Landscape | 45 | 45 |
| Cave | Portrait | 40 | 40 |
| Mean | Six views | 46.67 | 45.83 |

[Raw judgment](candidate.review.json), [audit](candidate.review.json.manifest.json), [comparison](comparison.json), and [measurements](measurements.json) are preserved. Cave composition/material criteria did not improve; material remained 1/4 in both views. No blocking visual defect was reported, but the artistic target was unmet. The reviewer still identified repeated floor/cliff motifs, loosely connected formations, compressed dark planes, an exposed floor edge, and large empty portrait margins. Do not count corrected texture mapping or extra geometry as reference-level art improvement.

Town and forest PNGs are byte-identical to baseline. The forest portrait's -5 is a changed judgment of an identical image, not a rendered regression. Scores are subjective ordinal judgments, not quality percentages or a reliable causal improvement estimate. No score-seeking rerun was made.

Parent reviewed both cave views and the unchanged-image hashes, rejected the evaluated candidate, and restored **only** `world.ts` and `materials.ts` from their exact pre-implementation snapshots after verifying no intervening change. The prior accepted path-UV correction and all other sessions' work remain. Candidate patches/images and failed pre-review remain inspectable.

- Cave [landscape baseline](baseline/cave-standard-landscape.png) / [candidate](candidate/cave-standard-landscape.png)
- Cave [portrait baseline](baseline/cave-light-portrait.png) / [candidate](candidate/cave-light-portrait.png)
- HTML candidate: +1,934 bytes. Landscape triangles 4,840→5,968; draw calls48→50. These costs bought no measured criterion gain.
- Software frame/CPU timings and samples are retained, but reused baseline measurements and uncontrolled load do not support GPU/device or causal speed claims.

## Next art hypothesis

Do not repeat a texture-only pass. The next bounded experiment should author the cave's foreground enclosure, continuous middle route and focal chamber/threshold; use a deliberate framing change as a separately declared comparison basis if needed. Define the permitted camera variable explicitly and preserve the old score series. Keep the scene navigable and original. The old village queue stays deferred. A substantial coherent composition/form/light pass is allowed; another generic prop scatter is not the goal.

## Continuous runner

[Runner instructions](../../../visual-loop/continuous-README.md) provide `run`, `status`, `stop`, and `resume`. Default operation has no interval-count limit. Each child reads the current skill and handoff, performs fresh Japanese-centered research during ideation/skill improvement, uses the project Terra/Sol rules, and leaves fresh evidence and a next art hypothesis. Controller activity and art improvement remain separate. A stop waits for the active interval; ambiguous interruption or an external blocker becomes a visible waiting state rather than blindly repeating evaluation.

[Actual live smoke](runner-live-smoke.json) launched a separate read-only Codex process and successfully searched/opened Japanese making-of pages. It reported named Terra/Sol tool support, without instantiating those roles. It did not edit maps or claim art improvement. Isolated invariant tests cover owner/PID reuse, competing stale reclaimers, startup/graceful stop, orphan child preservation, receipt recovery, incomplete-work acknowledgement, evidence requirements and structured-output schema types.

[Validation](validation.json): both builds/typechecks, HD-2D40/40, existing tests42/42, distribution/auth11/11 passed. Final selected HTML is checked against the frozen baseline after restoration. No deployment or commit was made. The evaluated candidate and the selected version are deliberately distinct.
