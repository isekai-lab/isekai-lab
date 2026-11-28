# LGM MPS inference

This isolated wrapper runs the official LGM `big` Gaussian predictor on MPS,
CUDA, or CPU and exports true anisotropic Gaussian attributes without importing
the CUDA-only rasterizer. Attention uses PyTorch SDPA instead of xFormers.

Pinned artifacts:

- LGM source `fe8d12cff8c827df7bb77a3c8e8b37408cb6fe4c` (MIT)
- HF model repo `bc0097d24ffc5efc2e6a216edd579128f85f53ab` (MIT card)
- `model_fp16_fixrot.safetensors`: 830126160 bytes, SHA-256
  `744d6324656342c64f871308e73db97f0eb51858d94329b30090e986a6d050ab`

The clean official clone and weight live in `.local/character-master/lgm/`.

## Initial setup

No Python package is installed by this setup. It prints which required modules
already exist or are missing, downloads only the pinned source and fp16 fixed-
rotation checkpoint, and refuses to alter an existing mismatched or dirty path.
Before a checkpoint download it requires the 830,126,160-byte payload plus a
3 GiB free-space safety margin. The download is written exclusively to a new
`.part`, SHA-256 verified, and atomically renamed.

```sh
python3 hd-2d/character-lab/tools/lgm-mps/setup.py
python3 hd-2d/character-lab/tools/lgm-mps/setup.py --check-only
```

Inference requires existing `torch`, `numpy`, `Pillow` (`PIL`), and
`safetensors` modules. The validated Mac run used Python 3.11.9, torch 2.9.1,
numpy 2.3.5, Pillow 11.2.1, and safetensors 0.7.0. Setup does not attempt to
install or upgrade them.

Primary sources and licenses:

- [Official LGM source](https://github.com/3DTopia/LGM) — repository MIT license
- [Official LGM model card and weights](https://huggingface.co/ashawkey/LGM) — model card MIT license
- The upstream `core/attention.py` carries Meta's Apache License 2.0 notice;
  this wrapper imports that pinned file unmodified and replaces only its
  attention method at runtime.

```sh
python3 hd-2d/character-lab/tools/lgm-mps/lgm_mps.py preflight --load-state --device mps
python3 hd-2d/character-lab/tools/lgm-mps/lgm_mps.py infer \
 --sheet hd-2d/character-lab/work/shared-art/master-001/hero-tpose-views-v1.png \
 --output hd-2d/character-lab/tools/lgm-mps/output/hero-tpose-lgm-big-fixrot.ply --device mps
```

Separate inputs use all of `--front --right --back --left`; CUDA follow-up uses
`--device cuda`. Sheet order is TL front, TR hero-right camera, BL back, BR
hero-left camera, mapped to LGM azimuths 0/90/180/270 degrees. Authoritative
camera positions are +Z, +X, -Z, -X: at +X the profile nose points screen-left,
and at -X it points screen-right. For the supplied
1254-square sheet the crops are `(0,0,627,627)`, `(627,0,1254,627)`,
`(0,627,627,1254)`, `(627,627,1254,1254)` and exist only in memory.

Preprocessing matches official `infer.py`: alpha is composited onto white,
RGB is scaled to `[0,1]`, then resized with 256-square bilinear
resize with `align_corners=False`, ImageNet normalization, and Plucker rays at
elevation 0, radius 1.5, FOV 49.1. The binary little-endian PLY matches official
`core/gs.py`: `x y z`, `f_dc_0..2`, `opacity`, `scale_0..2`, `rot_0..3`, inverse
activations, and opacity pruning at 0.005. The receipt records exact evidence.
Export success is not a visual-quality claim.

PLY and receipt destinations are write-once candidate evidence. Inference
fails before model work if either path already exists, and final writes use
exclusive creation. Choose fresh paths for every candidate; the tool never
overwrites an earlier PLY or receipt.
