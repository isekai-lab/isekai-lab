# GS NN renderer

Run from the repository root; every output directory must be fresh. `dataset-001/feature-001` are the audited training basis; `002` is the completed replay, so the example below uses `003`. Replaying adapters does not silently rebind teacher manifests: the training commands keep the original audited `001` data. MPS rendering/training requires a normal local Mac process; a sandbox may report MPS unavailable. CPU inference is also supported.

```sh
.local/character-master/gs-refine/venv/bin/python hd-2d/character-lab/tools/gs-nn-render/export_dataset.py --output-dir hd-2d/character-lab/work/nn-render/cycle-001/dataset-003
.local/character-master/gs-refine/venv/bin/python hd-2d/character-lab/tools/gs-nn-render/export_features.py --dataset-metadata hd-2d/character-lab/work/nn-render/cycle-001/dataset-003/metadata.json --output-dir hd-2d/character-lab/work/nn-render/cycle-001/feature-003
```

Baseline is RGB+alpha (4 channels). Feature mode is RGB+alpha+fixed native XYZ (7 channels): `(xyz + 1) / 2`, no bbox normalization and no screen XY. XYZ is precomputed with the same Gaussian visibility as alpha; no learned/back-propagated GS feature gradient is implemented.

```sh
# S0, fresh output
.local/character-master/gs-refine/venv/bin/python hd-2d/character-lab/tools/gs-nn-render/train.py hd-2d/character-lab/work/nn-render/cycle-001/teacher/manifest-s0.json --features hd-2d/character-lab/work/nn-render/cycle-001/feature-001/feature-manifest.json --output-dir hd-2d/character-lab/work/nn-render/cycle-001/train-s0-feature-002 --device mps --steps 2000
# S1: four cardinal train, four diagonal heldout, fresh output
.local/character-master/gs-refine/venv/bin/python hd-2d/character-lab/tools/gs-nn-render/train.py hd-2d/character-lab/work/nn-render/cycle-001/teacher/manifest-s1.json --features hd-2d/character-lab/work/nn-render/cycle-001/feature-001/feature-manifest.json --output-dir hd-2d/character-lab/work/nn-render/cycle-001/train-s1-feature-001 --device mps --steps 1500
.local/character-master/gs-refine/venv/bin/python hd-2d/character-lab/tools/gs-nn-render/infer.py hd-2d/character-lab/work/nn-render/cycle-001/teacher/manifest-s0.json hd-2d/character-lab/work/nn-render/cycle-001/train-s0-feature-002/model.pt --features hd-2d/character-lab/work/nn-render/cycle-001/feature-001/feature-manifest.json --output-dir hd-2d/character-lab/work/nn-render/cycle-001/infer-s0-feature-002 --device mps
.local/character-master/gs-refine/venv/bin/python hd-2d/character-lab/tools/gs-nn-render/infer.py hd-2d/character-lab/work/nn-render/cycle-001/teacher/manifest-s1.json hd-2d/character-lab/work/nn-render/cycle-001/train-s1-feature-001/model.pt --features hd-2d/character-lab/work/nn-render/cycle-001/feature-001/feature-manifest.json --output-dir hd-2d/character-lab/work/nn-render/cycle-001/infer-s1-feature-002 --device mps
.local/character-master/gs-refine/venv/bin/python hd-2d/character-lab/tools/gs-nn-render/tests.py
```

Inference outputs PNGs and a static, precomputed embedded HTML gallery, not a browser runtime renderer. Native coordinates are centered, RH/Y-up, and unnormalized for foot/height. No depth map is exported; near/far convention is unknown.
