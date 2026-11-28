# Cycle 02 — production skill and a complete improvement loop

2026-11-27 JST. **Adopt the local path-texture repair; overall art improvement remains unconfirmed.** The cycle completed plan → implementation → fixed-condition evaluation → decision/scorecard → next bounded plan. Nothing was deployed.

The long-term product is a background-map production skill accepting scene prompts. Keywords are the initial input. This cycle deliberately established continuity and tested a small existing-map correction; it did not claim arbitrary prompt-to-map generation.

## Plan and candidate

The [frozen plan](plan.md) and [brief](brief.json) preceded candidate implementation. The accepted loop-01 content `8d4c2320406df1a9` was recaptured and freshly reviewed. All six new baseline PNGs exactly match the prior accepted PNG hashes; [recapture checks](baseline-recapture.json) retain that result.

The implementation worker used [skill v0.1](skill-before/SKILL.md), derived from the [primary artist source synthesis](skill-before/references/artist-methods.md). It replaced index-based path UVs with physical X/Z coordinates at 1.25 world units per tile, compensating existing material transforms. The [candidate patch](candidate.patch) changes path mapping only. Geometry, camera, lighting, materials, preset, and characters were held fixed. Candidate content: `974ba74f8e1dd6de`.

## Fixed evaluation and results

Three maps × landscape 1280×720 standard / portrait 393×852 light, DPR1, preset2, static0. Capture protocol, image protocol, browser version, renderer, and six condition hashes match. Reference anchors and rubric hashes also match. [Measurements](measurements.json), [baseline judgment](baseline.review.json), [candidate judgment](candidate.review.json), and [comparison](comparison.json) retain raw evidence.

| Map | View | Baseline | Candidate | Difference |
| --- | --- | ---: | ---: | ---: |
| Town | Landscape | 50 | 50 | 0 |
| Town | Portrait | 45 | 45 | 0 |
| Forest | Landscape | 50 | 50 | 0 |
| Forest | Portrait | 50 | 50 | 0 |
| Cave | Landscape | 40 | 45 | +5 |
| Cave | Portrait | 35 | 40 | +5 |
| Mean | Six views | 45.00 | 46.67 | +1.67 |

These are subjective ordinal judgments mapped to 0–100, not objective quality percentages. No criterion decreased and no blocking defect was reported. `reviewRequired` remains true because four totals are unchanged. Material scores did not improve. The entire numerical gain is in cave lighting, although no illumination code changed.

The exact same baseline images scored 46.67 in loop-01 and 45.00 in this fresh evaluation ([repeat comparison](recapture-rescore.comparison.json)). The observed repeat difference is the same magnitude as this candidate's mean gain. Model identity is unreported in both CLI manifests; no tool use was detected. Therefore this is neither a reliable ranking nor evidence of causal or statistically established art improvement. No extra judgment was run to seek a higher result.

## Decision and remaining defects

Parent source/image review covered all six before/after pairs. Town street detail is visibly less compressed and closer to plaza stone scale; forest and cave path marks use stable physical spacing. Existing route silhouettes and supporting surfaces were retained. Accept this bounded correction for that visible local reason, separately from the noisy total score. It does not resolve the forest ruin's hidden upper destination, town bridge/stair material scale, cave geology/darkness, or portrait empty margins.

| Before / after | Baseline | Candidate |
| --- | --- | --- |
| Town landscape | [PNG](baseline/town-standard-landscape.png) | [PNG](candidate/town-standard-landscape.png) |
| Town portrait | [PNG](baseline/town-light-portrait.png) | [PNG](candidate/town-light-portrait.png) |
| Forest landscape | [PNG](baseline/forest-standard-landscape.png) | [PNG](candidate/forest-standard-landscape.png) |
| Forest portrait | [PNG](baseline/forest-light-portrait.png) | [PNG](candidate/forest-light-portrait.png) |
| Cave landscape | [PNG](baseline/cave-standard-landscape.png) | [PNG](candidate/cave-standard-landscape.png) |
| Cave portrait | [PNG](baseline/cave-light-portrait.png) | [PNG](candidate/cave-light-portrait.png) |

Scene triangles, draw calls, and active meshes are unchanged in all six cases. HTML: 7,536,561 → 7,536,659 bytes (+98). Frame-interval and CPU-render p50/p95 and sample counts are retained per view in `measurements.json`; SwiftShader timing, uncontrolled OS load, and overlapping checks do not permit a hardware-performance inference. No real-phone measurement was made.

## Skill revision and continuity

The [independent planning-only forward check](skill-forward-check.json) used `村、雪解け、渡し場` without cycle judgments. It produced three compositions and a concrete new-map integration scope, without implementing or rendering that village. Its observed ambiguities led to [v0.2](skill-after/SKILL.md): respect an explicitly planning-only request, and separate background landmarks from unrequested game mechanics. The [revision rationale](skill-update.md) distinguishes that feedback from map scores. v0.2 has not yet produced a new rendered map; skill improvement and prompt generalization remain unmeasured.

The controller stores owner, operation state, fixed basis, immutable plan/decision, hashed evidence, and a next action. It refuses overlapping cycles and overwrites, preserves stopped/waiting/failed handoffs, and treats missing measurement as unknown. It launches no automatic build, evaluation, deployment, or next cycle. Read [the scorecard](../../../iterations/SCORECARD.md) or run `npm run hd2d:iterate -- status` to continue.

Next owner: parent Codex for scope/selection, then one Terra implementation worker. Next bounded task: a gray blockout of the ferry village with its own identity and two aspect ratios, based on [the queued plan](../../../visual-loop/plan-cycle-03.json). Treat its current proposal as exposed development input, not a holdout. Preserve the current three-map regression set and establish a separate new-map basis.

## Validation

[Validation receipt](validation.json) and [full final distribution-check log](validation-cf-check.log): existing tests 42/42; HD-2D 25/25; distribution/auth/infrastructure 11/11; both builds and typechecks pass. Skill structure validation passed before/after. An initial exact floating-point assertion failed when actual material scales were added; a 1e-12 tolerance fixed the assertion, and the complete check passed afterward. The production candidate did not change during that repair. The final built HTML hash equals the frozen captured candidate.

Raw HTML snapshots and evaluator event logs remain local. Public records contain source-content IDs, bundle hashes, raw PNGs/reports, source patch, skill snapshots, and provenance; no copyrighted reference bitmaps are bundled. Unrelated character-art work and other preexisting edits were preserved. No commit or deployment was performed by this cycle.
