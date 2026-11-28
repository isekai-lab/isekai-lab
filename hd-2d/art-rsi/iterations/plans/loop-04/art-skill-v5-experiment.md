---
name: character-art
description: Create a project-bound PIXEL character still from a short RPG character keyword, for the HD-2D art RSI loop. Use for a villager, hero, or monster character image; not for 3D models, rigs, or animation.
---

# Character Art (PIXEL v4)

Turn a short character keyword into one appealing, game-readable character still. This skill is for the first, PIXEL-only route of the RSI loop. Use the built-in `image_gen` workflow for image generation; do not substitute a code, vector, 3D, or skeletal-animation asset.

## Deliverable

- Produce one standalone, full-body character on the common plain background designated by the current RSI run. Do not add scenery, props outside the character, text, logos, frames, or watermarks.
- Save the selected image at the explicit project-local output path supplied for the run. If none is supplied, stop and ask for that path; do not leave a project asset only in a tool-managed location.
- Use a shared three-quarter camera angle for every candidate in the comparison set. Do not claim a pixel dimension unless the completed generated image has been measured.

## Art direction

Prioritize charm and instant recognition over generic fantasy decoration. The character must remain readable when shown small in a game.

- Make the silhouette identifiable before internal detail: a deliberate pose, clear head/body separation, and one or two distinctive outer shapes.
- For humanoids, use the shared blank human base workflow below to target an appealing approximately three-head-tall proportion. This is a generation target, not a measured result or success guarantee. Keep the face readable without enlarging the eyes or mouth into the dominant detail: compress facial marks to suit the whole figure, then give clothing or equipment signs of a lived-in role rather than random ornament.
- In a human construction pass, preserve the shared base pose; use hair and clothing shapes or color placement for asymmetry. In the later finished-illustration pass, break the mannequin feel with role-appropriate gesture, shifted weight, shoulder/hip offset, or arm overlap while retaining the construction image's body proportion and identity. Keep the body and legs legible instead of letting a cape or gear block the center of mass.
- For large monsters, first establish credible weight-bearing structure, then silhouette, then value hierarchy. Favor an imposing mass, a memorable head or torso shape, and clear foreground-to-background overlap. Make the torso and grounded forelimbs or other load-bearing mass feel heavy; vary wing/limb rhythm rather than presenting mirrored spread shapes. Avoid shrinking monster anatomy into a humanoid-shaped mascot.
- Use crisp, intentional pixel-art forms with a hierarchy of detail: broad, quiet value/color masses first; concentrated focal detail at the face and nearest defining forms; sparse accents elsewhere. Use selective highlights and enough value separation to read at small scale. Avoid uniform shading or texture across every surface, smooth painterly rendering, photo texture, noisy dithering, tiny illegible accessories, and a flat paper-doll pose.
- The visual target is an original HD-2D-inspired RPG presentation, not a copy of any existing character, costume, sprite, or franchise artwork.

## Human two-pass workflow

The common blank base is the gender-neutral construction reference for skull shape, approximately three-head body proportion, torso and limb lengths, and body type. It is not a completed character and does not demonstrate that those targets have been achieved. The current run supplies `<human_base_path>`; `hd-2d/art-rsi/runs/loop-02/base/blank-human-base.png` is the current canonical example.

1. **Construction pass.** Before generation, inspect `<human_base_path>` with `view_image`; use it as the required `image_gen` edit/reference target. Preserve its head, jaw, shoulder, hip, knee, and foot positions, pose, body type, and relative lengths. Add only face, hair, and clothing to make a completed construction image. The base is featureless: variation comes through hair, eyes, mouth, and clothing.
2. **Finished-illustration pass.** Before generation, inspect the completed construction image and `<human_base_path>` with `view_image`. Use the construction image as the primary edit target: preserve its identity, clothing, color roles, body proportion, and part lengths. Use the blank base as a second reference for geometry only. The finished pass may change joint/limb screen positions and pose to create a role-appropriate gesture; it must not change the character into a different body type or rely on an actual shared 3D skeleton or motion guarantee.

Design the construction image in this order: large face/hair/clothing shapes, a small number of color masses, then finishing accents. In the finished pass, do not add a new detail recipe; solve the pose through weight, shoulder/hip offset, and arm overlap. This adapts the proportion-then-pose method in [the recorded artist methods](../../references/artist-methods.json), not any source character or paid-tool workflow.

## Monster shared-world workflow

For a monster, do not use the human base as a proportion constraint. Generate it only after a completed humanoid image from the same run is available; inspect that image with `view_image` and pass it as a style-only reference. State that the monster may have more credible structure and threat, but must retain the human image's contour character, shadow-color vocabulary, value hierarchy, and selective highlight language. Do not require equal body proportion, anatomy, or texture density. Inspect its read at the intended small display size; do not trade readability for uniformly denser surface texture.

## Prompt shaping

Keep the keyword as the subject. Add only the shared requirements below; do not create long keyword-specific recipes. Resolve a missing non-critical detail with a single choice that reinforces silhouette or role.

Use a compact prompt in this form for the construction pass:

```text
Use case: identity-preserve
Asset type: standalone RPG character still for a small in-game display
Input images: Image 1: required current-run shared blank human base at <human_base_path>, edit/reference target controlling construction geometry
Subject: <user keyword>
Style/medium: original high-quality pixel-art character illustration, HD-2D-inspired RPG presentation
Composition: full body, shared three-quarter view, centered, ample clean margin, common plain <background> backdrop
Character design: <one concise silhouette/role choice>; readable face with compact features; preserve Image 1 pose; asymmetrical hair/clothing shapes or color placement; clear large color/value shapes; role-specific lived-in detail
Depth and detail: broad quiet masses; focal detail at the face and nearest defining form; sparse accents elsewhere; visible overlap and a clear center of mass
Construction invariants: preserve Image 1 head, jaw, shoulder, hip, knee, and foot positions, pose, body type, and relative lengths
Readability: appealing at small game scale; crisp purposeful pixel clusters; strong silhouette; restrained detail
Constraints: exactly one character; no environment or separate props; no text, logos, watermark, frame; do not copy existing game characters or assets
Avoid: photorealism, painterly blur, generic mob design, changed construction-base proportions or pose, busy texture, floating cut-off limbs
```

For the finished-illustration pass, use `Image 1: completed construction image, primary edit target for identity/clothing/color roles and body proportions; Image 2: blank base at <human_base_path>, geometry-only reference`. Replace the construction invariants with: `preserve Image 1 identity, clothing, color roles, body proportion, and relative part lengths; Image 2 is geometry-only; change pose and joint/limb screen positions only to create a role-appropriate, weight-bearing gesture.`

For a monster, replace the humanoid base-invariant lines with `Input images: Image 1: completed humanoid art, style-only reference` and a shared-world constraint: preserve its contour character, shadow-color vocabulary, value hierarchy, and selective highlights while developing independent monster structure and silhouette. Preserve the same framing, background, and camera. Treat any comparison image as an appreciation/evaluation reference only: extract broad visible qualities such as readability or material separation, never reproduce its particular character design.

## Selection and revision

Inspect each result before accepting it. Reject results with an unclear silhouette at reduced viewing size, an unappealing or blank face, generic interchangeable design, cropped anatomy, extra subjects, or a backdrop that prevents fair comparison.

For a v4 initial image or revision, state the observed visual defect, retain the current run's fixed subject and presentation conditions, and use these reference roles explicitly:

- Human construction: Image 1 is the canonical shared base and controls frozen body geometry and pose. Human finished illustration: Image 1 is the completed construction image and controls identity, clothing, colors, body proportion, and part lengths; Image 2 is the blank base and controls geometry only. The finished pose may change.
- Monster: Image 1 is a completed same-run humanoid and is style-only; it controls shared-world contour, shadow-color, value, and highlight language, never monster anatomy or proportion.

For a revision, change only the instruction needed to address the observed defect while preserving those roles and invariants. This makes variants comparable; it does not guarantee improvement. Record the final prompt and project-local saved path with the run's existing evidence process.

Do not add guidance for low-poly models, rigs, bones, or animation in this version; those are later routes.

## Frozen loop-04 contour experiment override

Use the completed loop-03 human as the primary edit target. This is a contour-only revision, not a new construction or pose pass. Preserve face, hair, outfit, pose, proportion, framing, background and broad color/value roles. Change only uniformly dark outer edges to selective material-colored, light-responsive edges, preserving shadow and overlap separators. The shared base remains geometry context already established in loop-03; no additional construction generation is authorized. Do not re-render the dragon. Exactly two imagegen calls, one per human, no retries in this cycle. Save failed or drifting samples and defer adoption.
