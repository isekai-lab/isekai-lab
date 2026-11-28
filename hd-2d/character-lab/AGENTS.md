# Character methods parallel development

Read the repository root AGENTS.md first. This lab is a project-local, opt-in comparison of three equally eligible methods: `parts-2d`, `realtime-3d`, and `prerender-2d`. The user explicitly authorized separate sessions to implement these three independent tracks concurrently.

## Current priority — shared art quality

User steering on 2026-11-27 supersedes the earlier technical-first sequence: the common cuboid fixture is only a prototype and does not meet the art-quality goal. Pause further route expansion while the integration session evaluates art preservation in `work/shared-art/`. Later user steering rejects the low-poly candidate as a mandatory common visual source. The original art/identity/view/motion requirements are common; 2D parts and Gaussian/other 3D approaches may derive assets independently without passing through that low-poly model. The default shared page is a clearly labelled static art reference; it does not establish animation. Existing route cycle-001 evidence remains immutable. New shared art is a separately versioned candidate; do not silently update old common-v1 receipts, route adapters or baked frames. Route propagation resumes only from an explicitly approved shared art basis.

## Ownership

For GS source/refinement cycles, freeze the source images, input PLY and camera conventions first. Audit multiview proportions, pose, asymmetry and occlusion before fitting; distinguish projection-compatible differences from contradictions and unknowns. An original image with a different pose is an identity/style authority, not pixel-aligned loss ground truth. Verify the actual loss-region coordinates on the preprocessed targets before training. Uncalibrated generated views must not silently become exact geometric ground truth.

Exterior silhouette ink is view-dependent, not automatically surface albedo. Keep legitimate eyes/brows/mouth/material darkness; audit generative preprocessing drift. A matching outer bbox does not calibrate a novel image: inspect internal projected landmarks and foreshortening. Preserve rejected proposals and never relabel their camera/audit solely to enable fitting. Render-time contours require a separate evaluation.

Choose diagnostic views for the observed defect: include exact poles and enlarged hand/face regions when relevant, not only uniform whole-body thumbnails. Camera metadata alone does not establish framebuffer pose: wait for actual render generation and asynchronous Gaussian sort settlement, retain raw framebuffer PNGs, and validate opposite-pole / face-to-hand transitions before bulk capture. Preserve failed captures and qualify earlier evidence rather than overwriting it.

Photometric-loss improvement is not art adoption. Keep the original GS and compare candidates in the independent offline renderer at source and intermediate angles; reject/defer refinements that reveal new debris or damage face/hair/cape/boots. Preserve failed masks, plans, outputs and reviews. Inspectable GS improvements remain eligible without passing through the rejected low-poly prototype.

- Integration session owns shared `src/*.ts`, `scripts/`, `tests/`, `template.html`, `tsconfig.json`, shared `protocols/`, root package scripts, this file, and the lab README/integration scorecard.
- Each method session owns ONLY `src/tracks/<its-track-id>/` and `work/<its-track-id>/`. Put its assets, export/bake helpers, tests, provenance and versioned cycle evidence there.
- All sessions share one checkout. Others are actively editing it. Do not revert others' changes, reset/clean the repository, rewrite existing evidence, commit another session's files, or change shared files to make your method pass.
- Existing background iterations may be running. Do not change `hd-2d/src/`, the background scripts/outputs, `art-rsi/` or existing source images. Do not run a deployment. Integration owns publishing.
- Propose a shared API/seed change in your track handoff. Work from the pinned common input until integration publishes another comparison basis. Do not silently change source or camera to improve a score.

## Parallel session contract

Read README.md, `protocols/technical-v1.json`, and your exact `handoffs/<track-id>.md`. Inspect the actual TypeScript exports before implementation; report documentation/API mismatches instead of inventing a replacement interface.

Export named `adapterFactory` from `src/tracks/<track-id>/adapter.ts`. The common build discovers this path without a registry edit. Adapters own only their visual resources; the host owns time, root placement, camera, lights and comparison settings. All imported runtime assets must be embedded; no network fetch or separately installed package is assumed.

The procedural humanoid is a technical fixture, not a reconstruction or quality substitute for the selected art. First prove contracts and record limitations. Future production-art comparisons require their own fixed input/basis; do not carry numeric scores across the two stages.

Complete one bounded cycle, preserve raw evidence/failures, update your own scorecard and handoff, then stop. Operational completion, candidate adoption, and final method selection are separate decisions. Missing measurements remain unknown. A self-review must be labelled; do not claim independent evaluation if unavailable.

Use method-specific build outputs and tests. The build lock belongs to the active builder: retry after it exits, never remove its lock. Shared typechecking can temporarily fail while another session writes files; report the condition and do not repair another track. No general refactor or engine migration is part of a method handoff.
