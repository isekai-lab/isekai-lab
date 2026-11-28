#!/usr/bin/env python3
"""Fetch or verify the exact official assets used by lgm_mps.py.

This script never installs Python packages and never replaces an existing
checkout, checkpoint, or partial download.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
MODEL_ROOT = ROOT / ".local/character-master/lgm"
UPSTREAM = MODEL_ROOT / "upstream"
CHECKPOINT = MODEL_ROOT / "model_fp16_fixrot.safetensors"
PART = MODEL_ROOT / "model_fp16_fixrot.safetensors.part"

SOURCE_URL = "https://github.com/3DTopia/LGM.git"
SOURCE_REV = "fe8d12cff8c827df7bb77a3c8e8b37408cb6fe4c"
MODEL_REV = "bc0097d24ffc5efc2e6a216edd579128f85f53ab"
WEIGHT_URL = f"https://huggingface.co/ashawkey/LGM/resolve/{MODEL_REV}/model_fp16_fixrot.safetensors"
WEIGHT_BYTES = 830_126_160
WEIGHT_SHA256 = "744d6324656342c64f871308e73db97f0eb51858d94329b30090e986a6d050ab"
EXTRA_FREE_BYTES = 3 * 1024**3
MODULES = ("torch", "numpy", "PIL", "safetensors")


class SetupFailure(RuntimeError):
    pass


def run_git(arguments: list[str], cwd: Path | None = None) -> str:
    try:
        completed = subprocess.run(
            ["git", *arguments], cwd=cwd, check=True, text=True,
            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )
    except (OSError, subprocess.CalledProcessError) as error:
        detail = getattr(error, "stderr", None) or str(error)
        raise SetupFailure(f"git command failed: {detail.strip()}") from error
    return completed.stdout.strip()


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        while chunk := stream.read(8 * 1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def dependency_report() -> dict[str, list[str]]:
    existing, missing = [], []
    for name in MODULES:
        (existing if importlib.util.find_spec(name) is not None else missing).append(name)
    return {"existing_modules": existing, "missing_modules": missing}


def verify_source() -> dict[str, object]:
    if not UPSTREAM.exists():
        raise SetupFailure(f"source checkout is absent: {UPSTREAM}")
    if not UPSTREAM.is_dir() or not (UPSTREAM / ".git").exists():
        raise SetupFailure(f"existing source path is not a Git checkout; preserved unchanged: {UPSTREAM}")
    revision = run_git(["rev-parse", "HEAD"], cwd=UPSTREAM)
    dirty = run_git(["status", "--porcelain"], cwd=UPSTREAM)
    if revision != SOURCE_REV:
        raise SetupFailure(f"existing source revision {revision} != pinned {SOURCE_REV}; preserved unchanged")
    if dirty:
        raise SetupFailure(f"existing source checkout is dirty; preserved unchanged:\n{dirty}")
    return {"path": str(UPSTREAM.relative_to(ROOT)), "revision": revision, "clean": True}


def verify_weight() -> dict[str, object]:
    if not CHECKPOINT.exists():
        raise SetupFailure(f"checkpoint is absent: {CHECKPOINT}")
    if not CHECKPOINT.is_file():
        raise SetupFailure(f"existing checkpoint path is not a file; preserved unchanged: {CHECKPOINT}")
    size = CHECKPOINT.stat().st_size
    observed = sha256(CHECKPOINT)
    if size != WEIGHT_BYTES or observed != WEIGHT_SHA256:
        raise SetupFailure(
            f"existing checkpoint mismatch; preserved unchanged: bytes={size}, sha256={observed}"
        )
    return {"path": str(CHECKPOINT.relative_to(ROOT)), "bytes": size, "sha256": observed}


def free_space_preflight() -> dict[str, int]:
    MODEL_ROOT.mkdir(parents=True, exist_ok=True)
    free = shutil.disk_usage(MODEL_ROOT).free
    required = WEIGHT_BYTES + EXTRA_FREE_BYTES
    if free < required:
        raise SetupFailure(
            f"insufficient free disk: {free} bytes; require at least {required} "
            f"({WEIGHT_BYTES} checkpoint + {EXTRA_FREE_BYTES} safety margin)"
        )
    return {"free_bytes": free, "required_bytes": required, "safety_margin_bytes": EXTRA_FREE_BYTES}


def fetch_source() -> dict[str, object]:
    if UPSTREAM.exists():
        return verify_source()
    MODEL_ROOT.mkdir(parents=True, exist_ok=True)
    staging_root = Path(tempfile.mkdtemp(prefix=".lgm-source-part-", dir=MODEL_ROOT))
    staging = staging_root / "upstream"
    try:
        run_git(["clone", "--no-checkout", SOURCE_URL, str(staging)])
        run_git(["checkout", "--detach", SOURCE_REV], cwd=staging)
        revision = run_git(["rev-parse", "HEAD"], cwd=staging)
        dirty = run_git(["status", "--porcelain"], cwd=staging)
        if revision != SOURCE_REV or dirty:
            raise SetupFailure("new source checkout failed exact-revision/clean verification")
        if UPSTREAM.exists():
            raise SetupFailure(f"source destination appeared concurrently; preserved: {UPSTREAM}")
        os.replace(staging, UPSTREAM)
        staging_root.rmdir()
    except Exception:
        # Remove only the uniquely named staging directory created by this process.
        shutil.rmtree(staging_root, ignore_errors=True)
        raise
    return verify_source()


def fetch_weight() -> dict[str, object]:
    if CHECKPOINT.exists():
        return verify_weight()
    if PART.exists():
        raise SetupFailure(f"partial path already exists and was preserved: {PART}")
    free_space_preflight()
    digest = hashlib.sha256()
    count = 0
    try:
        request = urllib.request.Request(WEIGHT_URL, headers={"User-Agent": "isekai-lab-lgm-pinned-setup/1"})
        with urllib.request.urlopen(request, timeout=60) as response, PART.open("xb") as output:
            while chunk := response.read(8 * 1024 * 1024):
                output.write(chunk)
                digest.update(chunk)
                count += len(chunk)
            output.flush()
            os.fsync(output.fileno())
        observed = digest.hexdigest()
        if count != WEIGHT_BYTES or observed != WEIGHT_SHA256:
            raise SetupFailure(f"download verification failed; .part preserved: bytes={count}, sha256={observed}")
        if CHECKPOINT.exists():
            raise SetupFailure(f"checkpoint destination appeared concurrently; .part preserved: {PART}")
        os.replace(PART, CHECKPOINT)
    except SetupFailure:
        raise
    except Exception as error:
        raise SetupFailure(f"download failed; any .part file was preserved: {error}") from error
    return verify_weight()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check-only", action="store_true", help="verify local assets without network or writes")
    args = parser.parse_args()
    report: dict[str, object] = {"mode": "check-only" if args.check_only else "setup", **dependency_report()}
    try:
        if args.check_only:
            report["source"] = verify_source()
            report["checkpoint"] = verify_weight()
        else:
            # Validate every existing target before performing any network/write action.
            if UPSTREAM.exists(): report["source"] = verify_source()
            if CHECKPOINT.exists(): report["checkpoint"] = verify_weight()
            report["disk_preflight"] = free_space_preflight() if not CHECKPOINT.exists() else "not needed; checkpoint exists"
            if "source" not in report: report["source"] = fetch_source()
            if "checkpoint" not in report: report["checkpoint"] = fetch_weight()
        report["status"] = "ok"
        print(json.dumps(report, indent=2))
        return 0
    except SetupFailure as error:
        report.update({"status": "error", "error": str(error)})
        print(json.dumps(report, indent=2), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
