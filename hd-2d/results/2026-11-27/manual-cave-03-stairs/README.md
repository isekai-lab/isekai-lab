# Cave study 03: stair and landing material

Current manual-study selection: `b42cb7e64a238aec`. Staged lineage: liked rock `78a22acb8bc9308c` -> floor `f7f9bf7f21ca0a70` -> stone stairs/landing `b42cb7e64a238aec`. Each step keeps geometry, camera, lights and prior selected materials fixed.

## Review

Open `index.html` offline. The slider compares the floor-only baseline with this stair-material stage; the three-stage gallery shows the cumulative material progression. `scene.html` is the frozen standalone current view; `baseline/scene.html` retains the floor-only view. Drag, wheel zoom and reset are supported. No new walking/gameplay feature is claimed.

Fresh original captures are in `candidate-01/`; selected `candidate/` PNGs are byte-identical copies. Baseline PNGs are reused source/hash-verified evidence, not recaptures. `candidate.patch` changes only the worked-stone image import, stair-box UV mapping and tread/riser material. All positions, dimensions, indices/normals, camera, lighting, floor and rock remain unchanged. See `invariants.json`.

The two new assets use built-in image generation from text-only prompts. Exact prompts and saved asset paths are collected in `assets-and-prompts.json`; no local project screenshot was transmitted to generation or to an independent reviewer. The original background review denial was not retried or bypassed. No reference bitmap pixels are used in the scene.

## Build

From repository root, `npm run hd2d:cave-study:build` builds the latest source to `hd-2d/dist/cave-study.html`. Existing preview/capture commands remain available. This result's `build-review.mjs` freezes that latest build; deliberately rebuilding an already evaluated snapshot requires preserving its prior identity.

## Decision and limits

Parent selected the material pass after both actual orientations. It preserves tread/front readability and gives the stairs a worked-stone surface. User preference for these new stages is not yet measured. No independent ordinal score or old-series benchmark adoption is claimed. Angular silhouettes and simple water remain; texture does not create chipped geometry.

Keep the automatic runner stopped. Next bounded manual hypothesis should change only rock silhouette/overlap OR focal lighting, preserving these material successes and route visibility. Make cheap shape/value studies before geometry changes. Do not restart an unlimited loop or alter old pending evaluations.
