"""Run the pinned Idol SDK with bounded-memory attention on Apple Silicon."""

import argparse
import hashlib
import importlib.metadata
import json
from pathlib import Path
import sys
import time

import torch
import torch.nn.functional as F


SDK_REVISION = "52e558a77b8a4d5a59c68dcf1472a3b4f9ecd11a"
MODELS = {
    "idol": ("speridlabs/idol", "2731c2291fc65a797c5cb627a5e5526fc1490902"),
    "dino": ("LibreYOLO/LibreDINOv3vith16plus", "e849a3492905c6dabc89758042bf1402770fb4e6"),
    "flux": ("black-forest-labs/FLUX.2-klein-4B", "e7b7dc27f91deacad38e78976d1f2b499d76a294"),
}


def chunked_attention(query, key, value, chunk_size):
    # This attention is noncausal. Each query keeps every key and value, so
    # partitioning query rows changes only the size of the temporary matrix.
    result = torch.empty_like(query)
    for start in range(0, query.shape[-2], chunk_size):
        rows = slice(start, start + chunk_size)
        result[:, :, rows] = F.scaled_dot_product_attention(query[:, :, rows], key, value)
    return result


def install_attention(layers, chunk_size):
    original = layers.scaled_dot_product_attention

    def bounded(*args):
        q, k, v = args[0].unbind(dim=2) if len(args) == 1 else args
        if q.device.type != "mps" or q.shape[1] <= chunk_size:
            return original(*args)
        q, k, v = (tensor.transpose(1, 2) for tensor in (q, k, v))
        return chunked_attention(q, k, v, chunk_size).transpose(1, 2)

    layers.scaled_dot_product_attention = bounded


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def run(args):
    sdk = args.runtime / "sdk"
    git = sdk / ".git"
    head = (git / "HEAD").read_text().strip()
    if head.startswith("ref: "):
        head = (git / head.removeprefix("ref: ")).read_text().strip()
    if head != SDK_REVISION:
        raise ValueError(f"Expected Idol SDK {SDK_REVISION}, found {head}")
    sys.path.insert(0, str(sdk.resolve()))
    from idol import IdolPipeline
    from idol.models import layers

    snapshots = {key: args.runtime / "hf" / "hub" / f"models--{repo.replace('/', '--')}" / "snapshots" / revision
                 for key, (repo, revision) in MODELS.items()}
    args.output.mkdir(parents=True, exist_ok=False)
    install_attention(layers, args.query_chunk)
    print(f"Loading SDK and weights on MPS, {args.query_chunk} query rows per attention block", flush=True)
    started = time.monotonic()
    pipeline = IdolPipeline.from_pretrained(
        str(snapshots["idol"]), device="mps", dinov3_dtype="bf16",
        image_encoders={"dinov3": str(snapshots["dino"]), "flux2_vae": str(snapshots["flux"])},
    )
    print(f"Running Idol with seed {args.seed}, {args.steps} steps and {args.gaussians:,} splats", flush=True)
    output = pipeline(str(args.input), mode="synthetic", seed=args.seed, steps=args.steps,
                      num_gaussians=args.gaussians, verbose=True)
    torch.mps.synchronize()
    ply = args.output / "hero.ply"
    output.gaussian.save_ply(ply)
    output.preprocessed_image.save(args.output / "idol-input.png")
    (args.output / "camera.json").write_text(json.dumps(output.camera, indent=2) + "\n")
    receipt = {
        "sdk_revision": head, "snapshots": MODELS, "device": "mps", "dinov3_dtype": "bf16",
        "python_packages": {name: importlib.metadata.version(name) for name in
                            ("torch", "torchvision", "transformers", "diffusers", "tensordict")},
        "mode": "synthetic", "steps": args.steps, "num_gaussians": args.gaussians, "seed": args.seed,
        "query_rows_per_attention_block": args.query_chunk, "cfg_strength": 3.0, "rescale_t": 3.0,
        "original_input_sha256": sha(args.input), "elapsed_seconds": time.monotonic() - started,
        "files": {path.name: sha(path) for path in sorted(args.output.iterdir()) if path.is_file()},
    }
    (args.output / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print(f"Wrote {ply}", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--runtime", type=Path, default=Path(".local/character-master/idol"))
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--steps", type=int, default=10)
    parser.add_argument("--gaussians", type=int, default=65536)
    parser.add_argument("--query-chunk", type=int, default=512)
    run(parser.parse_args())
