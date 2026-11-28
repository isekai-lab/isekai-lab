# Manual cave study 01

User-requested composition-first production study. The automatic background runner stays stopped. This study does not resume, replace, or silently close `interval-000003` and its pending independent measurement.

## Review surfaces

- `index.html`: offline visual review, three initial compositions, historical background, final landscape and portrait.
- `scene.html`: frozen standalone interactive 3D scene. Drag to orbit, wheel to zoom, reset to restore the authored view. No new gameplay is claimed.
- `candidate/`: selected final PNGs and capture provenance.
- `selection.json`: parent composition selection and rejected alternatives.
- `parent-review.json`: parent observations and remaining limits; no independent ordinal score.
- `validation.json` and `browser-qa.json`: technical checks, separately from art preference.

The comparison with the old cave is across deliberately different geometry, camera, and lighting. It illustrates the production approach; it is not a controlled old-basis score comparison. Original accepted map sources remain unchanged, verified against `source-freeze.json`.

## Process and preserved failures

1. `blockouts/`: first framing attempt, rejected because large near rocks hid the route and destination.
2. `blockouts-v2/`: three repaired blockouts; the direct alcove route was selected. Its exact standalone HTML is preserved alongside the images. These are the actual images used for selection, including their known portrait/overlay defects.
3. `final-precheck-01/`: the first detail pass added oversized boulders that buried the stairs. Rejected; see `final-precheck-01-review.json`.
4. `final-precheck-02/`: coordinated route/rock rewrite improved visibility, but incorrect riser heights and a missing material finish required a finite repair. See `final-precheck-02-review.json`.
5. `final-precheck-03/`: route and stair heights were corrected; the remaining primitive material appearance motivated one generated albedo experiment.
6. `final-precheck-04/`: the original generated slate material improved surface readability, but the actual camera revealed a rock-face culling defect. See `final-precheck-04-review.json`.

Fresh Japanese-centered primary-source research and actual image observations are in `research.json`. No reference bitmap was used in the game. New cave meshes, surface marks, lighting and the small scale traveler are original.

The original slate albedo was generated once with the built-in image generation tool from `imagegen-prompt.txt`, using no local project images. Its source asset, dimensions and hash are in `asset-provenance.json`; it is mapped onto actual cave meshes, not used as a scene backdrop.

## Rebuild

From the repository root:

```sh
npm run hd2d:cave-study:build
npm run hd2d:preview
npm run hd2d:cave-study:capture -- --layout alcove --detail final --output .local/cave-study-capture
node hd-2d/results/2026-11-27/manual-cave-01/build-review.mjs
```

The scene builder writes `hd-2d/dist/cave-study.html`. The review builder freezes that HTML as `scene.html`; preserve the recorded candidate before deliberately rebuilding an evaluated artifact. Playwright is supplied by the local capture environment, not by the standalone page.

## Handoff

Keep the automatic loop stopped. The next decision is user preference on the final image. Do not claim that one manually selected scene proves a general-purpose background skill, benchmark parity, or repeatable self-improvement. A later transfer test must use a different composition and keep this evidence intact.
