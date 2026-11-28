# Material color direction — 2026-11-28

## Accepted direction

User wording: 「うるさすぎず、静かすぎず。この石畳の床みたいなのを今後の方針にしていこう。」

The user adopts the floor study as the working direction for the whole background: enrich intrinsic material color in coherent stone/face-sized groups, while balancing lively areas with quiet areas. Preserve the checkpoint before the next study: `a00d490`.

The immediate visual anchor is the same-layout generated reference at `results/2026-11-28/cave-material-sandwich-01/current-material-paintover-v1.png`. It is a palette/material target containing painted shading, not pure albedo or a physically correct lighting solution.

## What the actual images taught us

- [Stone colors01](../results/2026-11-28/cave-stone-colors-01/index.html): off-white, gray and ochre assigned to individual photographed stones remain readable in landscape and portrait under the same light. Adopt this color-authoring basis. Fine photographic detail also changes slightly during image generation; do not claim a pixel-exact color-only operation.
- [Floor relief01](../results/2026-11-28/cave-floor-relief-01/index.html): matched normals and height did not provide enough whole-map plane/joint relief; defer beauty promotion and POM. This does not mean normals never help, only that feature activation and increased intensity did not solve this material deficit.
- [Normal contrast01](../results/2026-11-28/cave-normal-contrast-01/index.html): fixed standard light and shape normals already made rocks/stairs/bridge faces clearer. Keep that light fixed while judging color; do not attribute the new color gain to a new lighting setup.

## Quiet and rich must coexist

1. Establish a broad, quiet material family first. Add medium-sized value and warm/cool differences, then a small number of accents. More colors are not automatically better.
2. Change color at meaningful units: a stone, a rock cleavage face, a wooden plank/cut end. Pixel noise, uniform stains or a global warm filter cannot substitute for these units.
3. Let neighboring units sometimes share a color group. Do not force every stone to differ from every neighbor, alternate colors in a checkerboard, or distribute every accent evenly. Such rules turn variation into confetti or a decorative pattern.
4. Keep quieter planes and routes so the actor, lamps and useful edges retain attention. Do not give floor, cliff, rock, wood and distant surfaces maximum contrast at the same time.
5. Test both hue and value: inspect the color view and grayscale, at the actual actor scale. A texture closeup is supporting evidence, not the art verdict.
6. Inspect tiling. A finite tile still repeats; stronger color can expose repeated motifs. Do not claim that a varied tile removes repetition completely.

## Next material families

- Floor: preserve the accepted off-white/gray/ochre study as a fixed comparison basis (`floorStudy=palette`, build5c68eb70e1e91d1f). No further broad color increase in this pass.
- Rock: dominant coherent gray with selected brown mineral/face groups and limited lighter broken faces. Preserve the existing UV atlas islands, cuts, silhouette and scale. Avoid painting every crack or every face with the same bright brown edge.
- Cliff sides and masonry: carry the same restrained gray/brown relationship after the rock comparison, with quieter broad regions and selected readable joints.
- Wood: grouped plank/cut-end variation later; no gloss escalation. Water/metal are separate future candidates for reflections.

## Working contract

Keep geometry, object placement/count, UV buffers, actor, camera and light fixed during a material comparison. Leave NN, map-editor work, outlines, fog, DoF, parallax and gloss outside this color study. Use original project-generated assets or provenance-verified photo inputs, not proprietary game textures or research artwork as texture assets.

Change one material family at a time; preserve before/after native images, input lineage, complete prompts, source/HTML identities and an explicit adopt/reject/defer decision. Allow at most one evidence-directed visual repair per bounded study. Do not turn a failed color choice into endless intensity/noise tuning. Keep the existing automatic runner stopped until a separate updated contract is deliberately chosen.

Current evidence establishes a local floor result and user preference, not general target parity or a validated universal palette recipe. Whole-scene balance remains the next visual test.

## First extension: rocks

[Rock colors01](../results/2026-11-28/cave-rock-colors-01/index.html) adopts quiet gray planes with selected coherent brown faces, preserving the accepted floor. The first attempt was too close in gray/brown value and temperature at native scale; one repair strengthened only selected brown groups. Keep rock color units broader and less frequent than floor stones. Repeated model/UV instances repeat the same colored faces; this remains a limitation. This is a local parent visual judgment, not a general skill or target-parity score.

## Built-part study: construction is necessary, not sufficient

[Crafted parts01](../results/2026-11-28/cave-crafted-parts-01/index.html) preserves the cave layout and accepted floor/rocks, replacing only existing artificial bodies. Wood member end/side planes and grain aligned to the long axis read more clearly; tiny fixed-end warp is a secondary cue. Stone top/side joints and block-sized value groups expose construction, but regular coursing still dominates and convincing aged stone is not established. Overall beauty adoption is deferred after one stone-only repair. Do not promote bevelled boxes plus stronger colors as a proven stone recipe.

- Derive dimensions, source parent transforms and support depths from existing parts; avoid duplicate hardcoded dimensions. Measure output support bounds and top heights.
- A masonry sheet must not repeat a whole brick wall on each modeled stone. Sample coherent stone interiors, accounting for its actual texture transform.
- Keep wood grain along each member, with distinct side/end UVs. Hold join locations while adding tiny lengthwise warp. This is a local construction experiment, not validated reuse on another map.
- Validate winding AND stored normals against the engine's built-in primitive under the actual handedness/material. Closed physical geometry alone missed a visibility defect; actual native images are mandatory.
- Next stone study should test medium face/edge shapes and actor-relative block proportions on one representative part before distributing it through a scene. Do not continue color/bevel intensity tuning on this candidate.

## User review — 2026-11-29

The user calls crafted-parts01 a good overall trial, strongly likes the rear masonry, and finds wood surface quality insufficient. Preserve that masonry result as the working direction. This overrides the parent's blanket defer for the rear wall; it does not imply a new judgment on the stairs or general target parity. Do not apply the old irregular-stone critique to keep changing a component the user likes.

Next material study: hold current wood form/layout, rear masonry, accepted floor/rocks and light fixed; focus on wood surface appearance. The exact successful masonry mechanism has not been isolated. Original feedback is recorded in [the additive human-feedback record](../results/2026-11-28/cave-crafted-parts-01/user-feedback-2026-11-29.json); closed evaluation files are preserved.

## Aged wood trial — 2026-11-29

[Aged wood01](../results/2026-11-29/cave-aged-wood-01/index.html) follows the user's diagnosis that vivid new-looking orange wood feels cheap. The actual landscape candidate uses muted gray-brown fibers with value variation, broad flat faces and straight worked members. Small two-segment corner rounding is supporting detail; color is the dominant native-view change. Adopt this local wood direction while preserving user-approved rear masonry. Portrait shows only part of the bridge, so do not overstate its coverage.

Preserve construction axes, supporting dimensions and join locations while aging a material. Use a bridge-owned diffuse binding so unrelated wood remains unchanged; keep no-gloss/fixed-light comparison. The material is a built-in imagegen edit of project-owned wood-v2, copied unchanged. A gray surface still needs value/temperature variation and readable fibers; no global darkening or additional warp is required. The result is not a universal weathering model, physically pure albedo or proven reuse on a second map.
