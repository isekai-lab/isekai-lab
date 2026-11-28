# Actual cave map checkpoint

The user authorized finishing stages 2 (rock silhouette) and 3 (light grouping), with visible changes to the actual map. This bounded manual cycle is complete. The unlimited runner remains stopped. Do not resume it or restore an old baseline merely to produce a formal score.

The current ordinary viewer is `hd-2d/dist/maps.html?map=cave`, content ID `77dd1fd53328b654`. `index.html` compares the actual viewer's baseline, shape stage and final capture. `maps.html` is the frozen final viewer. Source hashes and snapshot copies are available here; `candidate.patch` describes the complete change relative to the captured baseline.

Implementation changes belong to world.ts, materials.ts, definitions.ts, common/viewer.ts and scripts/build.mjs. Seven connected unequal ledged rock masses replace the repeated cave-wall strips. Existing original slate, floor and worn-step PNGs from the approved material studies are embedded by the browser viewer and injected as typed optional assets. Geometry modules remain Node-compatible without importing PNG files. This fixes the recorded path-UV integration regression without changing tests or image loaders for tests.

The raised crystal is the main cyan light; the foreground crystal is subdued; only the approach lantern casts a smaller warm pool. Broad cool fill reveals rock planes. Original route, bridge, stairs, actor, camera targets, walking contracts and other map definitions are preserved. All four town/forest PNG controls are pixel-identical. The portrait's existing left-edge crop remains; headless SwiftShader captures do not establish real-device performance.

No images were generated this cycle. Study source and its three original PNG assets are hash-identical to the initial freeze. Prior provenance and prompts remain in the earlier manual study results. Japanese primary research and its application are recorded in research.json. No reference screenshots were copied into production assets.

No external independent model image review was invoked, and the earlier external-payload approval denial was not retried or bypassed. Parent visual review selected the current working source; old independent scores and historical waiting states remain untouched. Future visual work should start from this checkpoint, preserving the original evidence and unrelated character changes.

Rebuild current viewer: `npm run hd2d:build`. Regenerate this comparison after checking the intended source identity: `node hd-2d/results/2026-11-27/manual-cave-04-map/build-review.mjs`. Regenerate progress links: `npm run hd2d:progress`. Verification scripts and JSON reports are retained alongside the images. Do not overwrite the frozen historical captures when making the next candidate.
