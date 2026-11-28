# Runtime 3D — cycle 001

Cycle 001 is operationally complete; adopt the limited technical candidate. It wraps the frozen shared rigid-part fixture, with no private model, camera, shader, light, or clock. Candidate acceptance applies to this technical reference only; the final display route remains undecided.

## Evidence and behavior

- [Plan](plan.json), [common input verification](input-hashes.json), and [evaluation inputs](evaluation-inputs.json) identify the fixed comparison basis and artifacts. All 13 published common hashes matched before implementation.
- The adapter applies absolute sampled local pose before host world position and heading, exposes the 12 visible meshes as shadow casters, changes the two shared palettes in place, and disposes its resources idempotently. [Adapter](../../../src/tracks/realtime-3d/adapter.ts).
- [Browser receipt](browser-qa.json): standalone file opened at 1280×720 and 390×844, DPR 1; canvas sizes 1000×720 and 390×523. No horizontal overflow, page errors, or external requests. After changing clips, times, heading, and palette, restoring the original pose produced byte-identical screenshots at both widths. Lower portrait controls occupy a scrollable panel.
- [Canonical sheet](canonical-sheet.png): all three clips, all four shared headings, and both palettes, using fixed times idle 0.5 s / walk 0.25 s / wave 1 s. [Temporal sheet](temporal-sheet.png) covers the planned absolute samples. Sheets are cropped from raw canvas screenshots and enlarged exactly 2× with nearest-neighbor sampling for inspection; raw native-size captures remain in [captures](captures/).
- [Diagnostic sheet](diagnostic-sheet.png) shows actor shading and cast shadows changing with the host light, plus front/behind pillar occlusion. [2× diagnostic](captures/diagnostic-zoom.png) is a separate host zoom condition.

## Mechanical verification

Focused tests passed 4/4, including all shared clips/headings, mixed-clip backward seeking against a fresh adapter, unchanged canonical geometry and palettes, and three create/dispose repetitions that restore meshes, materials, transform nodes, geometries and textures while preserving host resources. [Raw focused log](focused-test.log), [validation receipt](implementation-validation.json).

The method build passed in 1.030 s ([log](build.log)); this preparation timing is separate from runtime measurements. Full `npm run character:typecheck` failed in concurrently edited `parts-2d` (`ICanvasRenderingContext.bezierCurveTo`) and `prerender-2d` (missing baked module / declaration) files. [Raw full-lab diagnostics](typecheck.log). The [route-only configuration](tsconfig.route.json), including this track's tests and imported shared modules, passed TypeScript with exit code 0 ([log](typecheck-route.log)). Other tracks were not changed; the full-lab check needs integration rerun after those tracks stabilize.

## Parent self-review

Reviewer: parent agent `/root`; implementation-aware self-review, not independent. Viewed the three sheets and native desktop/portrait controls plus the diagnostic zoom.

The humanoid silhouette and blue/purple palette differences are legible at the target size. The narrow held object is visible, but face detail and production character identity are absent. Walk samples show alternating limbs; idle movement is subtle; the wave is harder to recognize where the arm overlaps the torso or points away from the camera. The rigid cuboids expose gaps and intersections around hips, shoulders, and elbows. The walk feet change height while the root remains fixed; convincing planted contact and foot sliding prevention are unproven. These limits belong to the unchanged common fixture and clip basis, and are not evidence of a production-route failure.

The changed light substantially darkens the visible body faces while altering the cast shadow. The white host floor remains bright. The front pillar hides part of the body and held object; the behind pillar is covered by the actor where their projections overlap. This establishes technical light/depth participation under these conditions, not production lighting quality.

## Fresh observer

A separate fresh-context `terra_worker` saw only the permitted rendered captures and browser receipt, without implementation source or parent review. Its [independent review](independent-review.json) recommends adopting this limited technical fixture candidate. It finds the humanoid/tool and sampled poses readable, while flagging crossed/foreshortened leg separation and deferring production-art/performance conclusions. It saw no obvious floor penetration in the supplied frames; parent self-review retains uncertainty about planted contact. This is an independent agent review, not human approval or continuous-motion inspection.

## Measurements and limits

The standalone HTML is 7,484,290 bytes, including the shared engine, host, and notices; this is not incremental adapter cost. On headless Chromium 156.0.8078.4 with SwiftShader on an arm64 Mac, the 120 requestAnimationFrame intervals after 500 ms warmup gave p95 49.9 ms at desktop width and 16.8 ms at portrait width. Each sample used only this route's page, playing walk with day light, heading 0, variant-a and 96 CSS px target. The raw samples are preserved in the browser receipt. Other system workloads were not controlled. These are scheduling/frame intervals, not isolated renderer CPU/GPU durations or real-phone results; the two viewport conditions are separate groups.

No route-owned texture assets are used. Host shadow-map and total GPU/process memory are separate and unmeasured. Preparation, test/build, and capture work is excluded from runtime frame measurement. Total human/agent preparation time is unknown; command timings and retries are recorded separately where available.

The sandbox browser launch failed with a macOS MachPort permission error: [first receipt](browser-qa-attempt-001.json), [raw failure](capture-attempt-001.log). The same capture script passed when run with normal launch permissions; no visual candidate retry or optimization was performed. No shared foundation export was missing, and no shared code was edited for this track.

## Decision boundary

See [evaluation](evaluation.json) for the final candidate decision, focused verification evidence, and fresh observer review. This cycle does not establish art-faithful reconstruction, skeleton/skin deformation, garment/geometry swapping, production avatar fitting, or motion retargeting. The next bounded plan belongs to integration: publish one approved art-faithful humanoid source with a fixed pose set and input hashes for a later runtime-3D deformation/ground-contact experiment. The current fixture measurements must not be carried over as art-quality scores. Stop here after this single cycle.
