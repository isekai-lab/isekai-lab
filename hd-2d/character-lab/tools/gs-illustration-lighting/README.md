# Illustrated GS runtime experiment

M011 renders only the fixed M010 Gaussian asset. It attaches trusted smooth hand normals from the offline M009 source surface, changes only the 5,172 hand RGB fields on runtime light changes, and evaluates a separate screen-alpha contour. The source surface is never drawn. The 33,073 body GS retain baked source appearance.

The public demo modes are Original, Hand light, Warm edge, and Together. Style targets and adoption criteria live in `work/shared-art/master-011/art-direction-audit.json`; a technical pass does not establish source-art recovery.

Use fresh output paths when reproducing. Do not rebuild into sealed M011 evidence.

```sh
mkdir /tmp/m011-replay
.local/character-master/gs-refine/venv/bin/python hd-2d/character-lab/tools/gs-illustration-lighting/generate_sidecar.py --out /tmp/m011-replay/hand-normals.json
node hd-2d/character-lab/tools/gs-illustration-lighting/build.mjs --ply hd-2d/character-lab/work/shared-art/master-010/implementation/densified-candidate.ply --sidecar /tmp/m011-replay/hand-normals.json --protocol hd-2d/character-lab/work/shared-art/master-011/protocol.json --art hd-2d/art-rsi/runs/loop-03/candidate/hero.png --out-dir /tmp/m011-replay
python3 hd-2d/character-lab/tools/gs-illustration-lighting/probe.py --viewer /tmp/m011-replay/viewer.html --out-dir /tmp/m011-replay/probe --m010-body hd-2d/character-lab/work/shared-art/hand-study-001/inspection/captures-c010-001/body_az000.png
```

Babylon 9.37.2 `ALPHA_COMBINE` adds source and destination alpha, so its transparent render-target alpha is not accumulated coverage. Contours use `ALPHA_LAYER_ACCUMULATE` for the GS pass, with identical RGB blend factors but coverage alpha. The postprocess composites premultiplied RGB onto beige and matches default-framebuffer MSAA. Verify a zero-contour-strength render against opaque Original before judging line quality. Rejected alpha variants are preserved in M011.

`window.__gsInspect` exposes the fixed-camera API, mode/light controls, and a capture barrier. It requires settled appearance generation, a new final-pose Gaussian sort request applied to the same camera, another rendered frame, and GPU finish. Original/zero-light buffer invariance and source hashes must remain valid.

This is a WebGL technical and art-direction prototype. Full-body albedo/normal separation, semantic drawn interior lines, cast shadows, animation, physical-phone performance and production frame rate remain unmeasured or unimplemented. No new dependencies, model downloads, image generation, or paid/cloud GPU resources were used.
