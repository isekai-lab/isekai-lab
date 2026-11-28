---
name: character-art-judge
description: Blindly evaluate HD-2D character and monster art against the selected run's frozen visual criteria, including individual appeal and shared-world coherence. Use for art comparison, not image creation.
---

# Character art judge

## Select the frozen run contract

When a run directory is supplied, read its `protocol.json` and its explicitly supplied `judge-skill-*.md` snapshot, then use that contract instead of the legacy first-loop rules below. If there is only one such snapshot in the run, it is the matching one; if there are multiple, ask the supervising agent which frozen snapshot applies. Do not inspect `run.json`, blind maps, generation metadata, or production skills to choose a version, since they may reveal candidate identity or controls.

Keep appeal separate from construction compliance and world coherence. Do not derive precise anatomical measurements from scaled review screenshots; use a separate documented native-coordinate audit when needed. When candidates are visually identical, report a tie rather than inventing differences. Do not change a frozen rubric during evaluation.

The following fallback applies only to the original first-loop benchmark when no later run contract was supplied.

## Legacy first-loop contract

Judge the supplied candidates as a blinded A/B comparison. Do not inspect or use candidate age, version labels, the generating skill, prompt, seed, model, filename cues, or other provenance. Randomize labels when possible and keep the mapping outside the judgment. Compare only candidates presented under the same neutral viewing conditions.

When only the initial candidate exists, evaluate it independently and propose revisions; do not invent a comparison partner. The later A/B pass must use a fresh evaluator context.

Use `../../benchmark.json` as the frozen v1 case contract. This initial loop evaluates pixel-art candidates only:

- villagers and heroes are about three heads tall; the red dragon is a large monster;
- show a full body in 3/4 view on the shared plain background;
- inspect both the supplied presentation size and the declared small-screen view. A missing small-screen view is a limitation, not a reason to invent a score.

For every candidate, assign an integer 0–4 and visible, image-specific evidence for each independent criterion:

1. `appeal` — silhouette, posing, color hierarchy, and finish.
2. `octopathReferenceCloseness` — visual closeness to the provided Octopath reference image(s), not content copying.
3. `characterMonsterPersonality` — distinct readable identity appropriate to the villager, hero, or monster.
4. `smallScaleAppeal` — how much appeal survives the declared reduced view.

Use the shared anchors: 0 absent/unusable, 1 recognizable prototype with conspicuous problems, 2 coherent but sparse or inconsistent, 3 convincing and intentional with localized weaknesses, 4 unusually strong, cohesive, and visibly evidenced. Choose the lower score when uncertain. Do not use the score total as an adoption rule: describe the trade-off and make a criterion-by-criterion decision.

Do not give credit for a model, a generation method, an attractive background, or a label. The background is only a neutral inspection surface. If no relevant reference was supplied, mark `octopathReferenceCloseness` as `notEvaluated`; do not claim closeness to, or superiority over, the reference. A claim that a candidate is more beautiful than the reference needs an explicit criterion and visible evidence; otherwise leave it unclaimed.

This is an exploratory first pass: report observed candidate-level preferences, but one sample per case and version cannot establish repeatable skill-level improvement, reproducibility, or superiority over a reference. Report that limitation. For each case, name one or two concrete things to improve, then give a generalized revision proposal that could be applied in a later, separately evaluated pass. Keep this scoring skill and its criteria fixed for the complete evaluation round; record concerns about the skill itself separately after the round rather than changing it mid-round.

Record actual measured pixel height separately from the presentation targets (people 96 px, monster 256 px). Do not treat a target as a measurement.

## Loop-05 calibration contract

Use supplied protocol. Before scores, localize outer contour observations for A and B separately: lit upper-left edge, shadow edge, overlap separator. Describe differences even when scores tie. If none are visible, say so. Never infer identical file bytes from visual similarity. A fresh judge must see only blinded packets and this contract; no mapping or prior judgment. One review, no image generation.
