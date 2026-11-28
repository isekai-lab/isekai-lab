# prerender-2d cycle 001

The initial technical cycle is complete. Candidate adoption is **deferred**: prepared-frame playback works, but the behind-pillar diagnostic visibly intersects the head, character lighting remains baked, and production/device budgets are unresolved. No global route was selected.

The candidate prepares 488 transparent 128×160 PNG frames offline from `humanoid-seed-v1`: idle/walk/wave, four canonical headings, both palette appearances, sampled at 12 fps. Runtime creates one unlit image plane; it does not instantiate a hidden humanoid or bake frames at startup. The shared generic host bundle can still contain its unused fixture fallback code. Noncanonical times/headings select the nearest prepared frame. The appearances prove palette switching only.

## Verification

All 13 frozen inputs matched before work and at final evaluation. [Source/artifact hashes](final-artifact-verification.json), [actual PNG verification](prepared-image-verification.json), and [provenance](provenance.json) fix the evaluated candidate. Every prepared PNG contains visible alpha pixels; no frame touches its image boundary. The idle/heading0 prepared image has alpha bounds `[42,30,86,130]`; the shared 96 CSS px target is a camera basis, not a claim of exact anatomy bounds.

Four [focused tests](qa/focused-tests.log) and the [lab typecheck](qa/typecheck.log) passed. The implementation owner ran `npm run character:build -- --track prerender-2d`; the parent verified the resulting HTML hash against the frozen source record. Tests cover quantized absolute time, loop/clamp boundaries, host transforms, appearance material settings, and repeated mount/dispose restoring mesh/texture/material/transform-node counts.

[Browser QA](browser-qa.json) records 74 final captures, desktop 1280×720 and portrait 390×844, identical pixel results after seeking away and back, visibly distinct palettes, one-shot endpoint clamping, zero page errors, zero HTTP(S) requests, and no horizontal overflow. These are local headless Chromium screenshots, not phone-device results. Canonical captures use the same times/headings in each palette group. The [fresh visual review](review/independent-visual-review.json), [targeted recheck](review/independent-visual-recheck.json), and [parent adjudication](review/parent-visual-adjudication.json) remain separate; no human review is claimed. The observer initially misread the changed-light pillar, then corrected it; its behind-pillar conclusion still disagrees with the raw evidence. Parent pixel checks confirm the head obstruction (for example `(500,280)` changes from brown `(69,40,23)` to gray `(217,217,217)`). Independent art-quality confirmation remains unavailable.

## Costs under these conditions

| Value | Result | Scope |
| --- | ---: | --- |
| Standalone HTML | 11,525,632 bytes | Measured file, embedded assets/engine/notices |
| Prepared PNG bytes | 1,434,019 bytes | Sum of 488 encoded payloads; 352 unique PNGs |
| Decoded texture estimate | 39,976,960 bytes | 488×128×160×4 RGBA; all variants; conservative logical estimate, not measured GPU allocation |
| Corrected bake subprocess | 14.981 s | Browser launch/render/PNG encode/raw JSON write; excludes esbuild/output assembly and failed attempts |
| Desktop ready wall time | 860 ms | Navigation through host readiness, including prepared texture decode |
| Portrait ready wall time | 697 ms | Same definition |
| Desktop / portrait frame interval p95 | 33.3 / 16.8 ms | 240 rAF intervals each, walk playing, variant-b, heading π/2, canonical light, no zoom/occluder |

Timing used Chromium 156.0.8078.4 with SwiftShader on a local arm64 Mac. Hardware model and complete process/GPU memory were not available. Texture cache reuse may share identical images; CPU strings, decoded image objects, driver overhead and host resources are outside the RGBA estimate. Single trials and software-renderer scheduling do not establish phone performance or a route ranking. Full end-to-end preparation duration remains unknown.

## Visual result and limits

The colored rigid humanoid, weapon and pose changes are readable. Broad-stride stills have weak ground-contact cues; they do not establish smoothness, planted feet or exact foot sliding. The common fixture has no foot locking, and the proxy does not establish finished-art fidelity, deformation, retargeting, geometry swaps or avatar fitting.

The sprite retains canonical source face shading. There is no ground-shadow proxy, no route shadow caster, no prepared self-shadow map and no dynamic character relighting. The changed-light test changes the host pillar while the character region remains **pixel-identical**, as [measured here](review/diagnostic-pixel-comparison.json). This is a limitation, not successful relighting.

The front pillar occludes the raster. In the behind-pillar capture, a pillar face cuts through the head despite the intended behind condition. A tilted camera-facing plane has no per-part body depth, so the two diagnostics cannot establish correct 3D occlusion. Inspect the [diagnostic contact sheet](review/diagnostics-contact-sheet.png) and original [front](raw/desktop-zoom-occlusion-front.png)/[behind](raw/desktop-zoom-occlusion-behind.png) captures.

Initial mechanical checks missed transparent bake output and later an upside-down black material. These failures were found visually, preserved in [failed attempt 1](failed-browser-attempt-001/) and [failed attempt 2](failed-browser-attempt-002/), and repaired within this one candidate. [Retry history](raw/retry-log.json) distinguishes environment failure, invalid output, corrected bake and final runtime verification. Invalid-run metrics are excluded from the results above.

## Next bounded work

Integration should assess the documented occlusion/cost limits and publish an approved common art basis. Then the prerender owner can start a **new cycle**, rebake the same 12 fps/four-heading bounded set, and repeat canonical/front/behind diagnostics before deciding whether auxiliary depth/normal data is worth its cost. Preserve cycle 001 and its failed evidence. The current bake helper targets cycle 001, so do not rerun it against these completed records without changing its destination for the new cycle.
