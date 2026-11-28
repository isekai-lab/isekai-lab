# gs-avatar

Deterministic independent Gaussian-splat swords for the fixed M013 A1 native coordinate frame. Their grip is `[0,0,0]`, blade axis is `+Y`, and attachment metadata references the live `hand.R` and `pelvis` bones.

```sh
node hd-2d/character-lab/tools/gs-avatar/generate.mjs --out-dir /tmp/gs-avatar-assets
node hd-2d/character-lab/tools/gs-avatar/build.mjs --out-dir hd-2d/character-lab/work/shared-art/avatar-001/implementation/rebuild-001
node --test hd-2d/character-lab/tools/gs-avatar/tests/*.test.ts
./node_modules/.bin/tsc --project hd-2d/character-lab/tools/gs-avatar/tsconfig.json
```

Choose a fresh output directory on every run; both generator and builder refuse existing destinations. The parent directory must exist. The checked assembly is [modular-v1](../../work/shared-art/avatar-001/implementation/modular-v1/viewer.html).

`--body-ply` replaces the default pinned A1 body; `--cape-ply` is optional. Both use the same explicit source-to-rig identity transform. `rigToAvatar [0,.5185546875,0]` is a scene-wide optional lift for all body/cape/bone/sword parts, not normalization. Sword v2 designs use a fixed authored scale of 0.6. Shared `src/attachment.ts` drives the metadata and preview: the hand preserves the grip origin; the hip points the blade down with a 180-degree Z rotation.

The material preview keeps the body static and uses the existing `gs-rig` evaluator for a local wrist diagnostic. Seek varies that wrist angle; T-pose reset restores its rest transform. This is not a full-body animation demo. The cape toggle reveals the separately reconstructed complete tunic back. Its few-bone weights and offline sway proof are in [the material handoff](../../work/shared-art/avatar-001/handoff.json); runtime body/cape deformation remains owned by rig integration.
