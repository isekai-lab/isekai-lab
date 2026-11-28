# parts-2d cycle-001

Completed one initial technical cycle. Adopt the candidate for the shared technical API fixture only. Production-art acceptance and global method selection remain deferred.

The candidate creates 12 original transparent canvas part images and a parent/child pivot hierarchy from `humanoid-seed-v1`. It samples the common absolute timeline and applies host placement/heading last. Signed `x + z` rotations map to in-plane turns; Y twist is omitted. Both appearances are palette variants on the same rig. No existing art, shared source, package files, background output, or provider revision was changed by this track.

## Validation and evidence

- Focused tests: 4/4 passed; [final raw log](checks/node-test-attempt-004.log). Parent actual-adapter check: three mount/seek/palette/dispose rounds passed; [log](checks/parent-runtime-contract.log). Node canvas stubs test lifecycle/transforms, not rendered pixels.
- Track build passed: [log](checks/build-attempt-003.log). Final lab typecheck passed: [log](checks/parent-final-lab-typecheck.log). The separate track typecheck also passed. Earlier failures and concurrent errors remain in `checks/`.
- [Capture receipt](raw/receipt.json): 70 fixed-condition screenshots, including 52 canonical frames, four headings, 2x/palette/light/pillar diagnostics, desktop and portrait UI, and seek-history repetition. Repeated canonical PNG bytes match; only the standalone document was requested, with zero browser errors.
- [Portrait interaction supplement](raw/portrait-controls.json): lower controls are reachable by scrolling; light/zoom/occlusion were operated and the selector was verified within the controls viewport.
- [Fresh independent observation](independent-review.json) saw permitted screenshots/conditions only. Parent source and screenshot review is labelled team self-review. Neither review establishes live smoothness or production-art fidelity.

## Observations and limits

The small humanoid, palette change, walk spread and raised arm are recognizable. Dark h0/h3 headings are harder to read than h1/h2. Gaps at joints and arm/weapon overlap remain visible, and ground contact is unclear. The edge-on pi/4 diagnostic has no discernible character. The same front artwork appears on both sides, depth order changes with heading, and no side/back reconstruction exists. Light changes affect the flat surfaces; front/back pillar depth works in the captured conditions.

Desktop was 1280×720 DPR1 (canvas 1000×720). Portrait was 393×852 DPR1 (canvas 393×528.234375 CSS px). The host target was 96 CSS px, with a separate 2x diagnostic; transparent art and projection mean this is not an exact opaque silhouette-height assertion. Portrait controls need vertical scrolling and have no horizontal overflow.

## Measurements

| Metric | Value | Conditions |
| --- | ---: | --- |
| Standalone HTML | 7,487,496 bytes | Includes common engine/host/notices |
| Decoded RGBA base levels | 786,432 bytes | 12 × 128² × 4; computed, no mipmaps; excludes other memory |
| Frame interval p95 | 33.3 ms | 180 RAF intervals after 30 warmup frames; desktop Chrome SwiftShader; common host included |
| Preparation wall time | unknown | Not instrumented; excluded from RAF sampling |
| Total GPU/heap / real-phone performance | unknown | Not measured |

The baseline is unknown. These measurements do not establish improvement or a winning route. [Evaluation](evaluation.json) retains full conditions, raw intervals, uncertainty and decision scope. [Final verification](final-verification.json) confirms all 13 common hashes and frozen source hashes still match.

## Next bounded plan

Owner: `parts-2d-session`. Test one proxy-only joint overlap-mask candidate on the same fixed basis, comparing shoulder/elbow/knee closure at the same timestamps. Keep this cycle immutable. Do not execute another cycle now. A production villager/hero split remains a separate art-preservation plan with immutable originals and explicit hidden-area/provenance work.

The provider remained at its recorded clean pin. Optional Japanese writing skills were unavailable as recorded by local setup; concise reporting guidance was read. Browser launch failures and all implementation/check retries are recorded in [environment attempts](environment-attempts.json), `checks/`, and the portrait attempt receipts. No independent art-quality score or route ranking was assigned.
