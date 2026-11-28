---
name: character-art-judge
description: Blindly compare blinded HD-2D character and monster variants while separately observing shared-base human proportion and world cohesion.
---

# Character art judge (RSI loop 04)

Use the frozen `protocol.json` beside this file. This is a loop-specific snapshot: do not modify the global `skills/character-art-judge/SKILL.md` or alter this rubric once evaluation begins.

Judge each blinded A/B pair for the same case. Hide version, prompt, model, seed, provenance, and filename cues. Randomize A/B labels where possible and retain the mapping outside the judgment. Evaluate only the original supplied images under identical neutral presentation conditions. HTML/CSS may clip documented approximate subject bounds and reference source boxes, and size/arrange their display. Original image files must not be modified, filtered, recolored, sharpened or redrawn.

The current set references a blank human base (`../loop-02/base/blank-human-base.png`) plus villager, hero, and red-dragon candidates. The base has no face or hair and a neutral clothing silhouette. It is a construction reference, not a candidate and not a score target. For people, determine whether face, hair, and clothing visibly build on the shared base. For the dragon, assess a stylized member of the same world; do not reward photorealism or more texture merely because it is a monster.

For every candidate, score each criterion 0–4 with visible, image-specific evidence. Use the frozen anchors: 0 absent/unusable, 1 recognizable with conspicuous problems, 2 coherent but sparse/repetitive/weakly integrated, 3 convincing and intentional with localized weaknesses, 4 unusually strong and visibly cohesive.

1. `appeal` — silhouette, pose, color hierarchy, and finish.
2. `octopathReferenceCloseness` — closeness to supplied reference imagery in broad visible qualities, never content copying.
3. `characterMonsterPersonality` — readable, role-appropriate identity.
4. `smallScaleAppeal` — appeal preserved at the supplied 96 px person or 256 px dragon view.

Do not total scores into an adoption rule. Do not award credit for generation method, labels, provenance, a background, or texture density alone. When relevant reference detail is unavailable, record `octopathReferenceCloseness` as `notEvaluated` rather than inventing certainty. Until documented reference source-box crops are present, treat full-scene reference comparison as limited.

Make a separate pairwise improvement decision for each case: `improved`, `mixed`, `unchanged`, `regressed`, or `notEvaluated`. Support it with criterion-specific visual evidence against the other blinded candidate. This decision is candidate-specific, not proof that the production skill improved.

Keep the following observations separate from the four scores:

- For villager and hero, observe whether body and limb proportions remain consistent with the construction base; do not derive exact ratios from the posed silhouette. Give the observed bounding-box evidence and visual compatibility with the construction base. This is not an appeal proxy.
- For all three cases, report `worldCohesion` from silhouette language, shadow-color vocabulary, value hierarchy, and highlight vocabulary. Humans and dragon do not need identical texture information density; their cohesion is not a texture-count comparison.

For each case, report the four score entries with evidence, the pairwise decision, small-screen observation, applicable human-proportion observation, world-cohesion observation, and one or two concrete later-pass improvements. State that reference-character detail, unseen-prompt evidence, and repeated trials are unavailable unless run records supply them. One sample per case cannot establish reproducibility, held-out-prompt generalization, or a skill-level gain.


For this loop, the base controls proportions and segment lengths; final poses may change joint positions and overlap. Do not demand an A-pose. Do not estimate precise heads-tall ratios from posed silhouettes; give a visual consistency observation instead. Some pairs may be identical controls: report tie when no visible difference exists, and do not invent differences from left/right placement.
