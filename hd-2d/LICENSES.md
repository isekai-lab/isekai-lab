# HD-2D experiment notices

- Scene placement data, procedural 64px material textures, UI, and source code in `hd-2d/src/` are original work for this repository. Geometry is original except for the CC0 Poly Haven rock module described below. No third-party game assets are used.
- The manual cave study under `src/cave-study/` uses original authored geometry, materials, lighting, and a small traveler made for scale reference. No reference screenshot pixels are used as textures or as a rendered backdrop.
- `src/cave-study/assets/slate-albedo-v1.png` is an original rock albedo generated with the built-in image generation tool from a text-only prompt. Its prompt, dimensions, hash, and usage are recorded in `results/2026-11-27/manual-cave-01/asset-provenance.json` and `imagegen-prompt.txt`. It is used on the study's 3D rock meshes, not as a background illustration.
- `src/cave-study/assets/cave-floor-albedo-v1.png` is an original cave-floor albedo generated with the built-in image generation tool from a text-only prompt. Its provenance and prompt are retained in `results/2026-11-27/manual-cave-02-floor/`; it is mapped onto the existing horizontal floor meshes.
- `src/cave-study/assets/worn-step-stone-albedo-v1.png` is an original worked-stone albedo generated with the built-in image generation tool from a text-only prompt. Its provenance and prompt are retained in `results/2026-11-27/manual-cave-03-stairs/`; it is mapped onto the existing stair and landing boxes.
- These three original cave-study materials are also embedded into the standard cave map through browser-provided image URLs. The actual-map integration and original source provenance are recorded in `results/2026-11-27/manual-cave-04-map/`. No reference screenshot pixels or additional third-party assets were introduced.
- `@babylonjs/core` 9.37.2 is bundled into the distribution. Copyright BabylonJS contributors; Apache-2.0. Its bundled license notice is retained by esbuild.
- `esbuild` 0.28.2 is used only to build the distribution; MIT.
- Visual-review reference screenshots are copyrighted by their respective owners and are used locally for comparison only. Their sources and hashes are recorded in `visual-loop/references.json`; their bitmaps are not part of the background source, committed background results, or game distribution.
## Cave rock module — Poly Haven

The cave uses **Rock Face 01** by **Dario Barresi / Poly Haven**, licensed under
[CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/).
Original source: <https://polyhaven.com/a/rock_face_01>.
The source glTF, binary and 1K diffuse/normal/ORM maps are retained under
`src/maps/assets/polyhaven-rock-face-01/`. Any generated static mesh module is
a coordinate/format conversion of that asset. It is not taken from Octopath
Traveler. Download integrity and usage are recorded in the cave study results.


## Closed cave rock volume — Poly Haven

The unlit cave form study adds **Boulder 01** by **Rico Cilliers / Poly Haven**,
licensed under [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/).
Source: <https://polyhaven.com/a/boulder_01> and <https://polyhaven.com/license>.
The original glTF, binary geometry and matching 1K diffuse map are retained in
`src/maps/assets/polyhaven-boulder-01/`. Publisher MD5 and SHA-256 checksums,
node transforms and closed-manifold topology were verified in
`results/2026-11-28/cave-form-depth-01/volume-asset-check.json`.
Any generated numeric module is a coordinate/format conversion of this source.
No original-game asset is included. Normal/AO maps are not used in this raw stage.

## Original cave surface materials — 2026-11-28

`src/maps/assets/cave-surface/paving-v1.png`, `masonry-v1.png`, and
`wood-v2.png` are original raster materials made with the built-in image
generation tool for the fixed-layout cave surface study. `wood-v1.png` is a
preserved rejected first version. Exact prompts, input lineage and SHA-256
identities are in `results/2026-11-28/cave-surface-02/image-prompts.json`,
`asset-provenance.json`, and the asset-directory `PROVENANCE.json`.
No proprietary game texture or research article image is used as an asset.
These textures contain authored/baked material marks and are not claimed to
be physically pure albedo. The existing CC0 scanned rocks remain unchanged.
