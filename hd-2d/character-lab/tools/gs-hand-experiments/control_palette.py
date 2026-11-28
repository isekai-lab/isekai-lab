"""Additive master-007 controlled-palette candidate for geometry-only comparison."""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np

import common

SOURCE_SHA = "ba25be0ea8357361caf83d985c1565d2998f1beb11134980a40a58ff8a27a2c3"
C1_RECEIPT = common.ROOT / "hd-2d/character-lab/work/shared-art/master-006/implementation/receipt.json"
C1_RECEIPT_SHA = ""
AUTHORIZED = ("f_dc_0", "f_dc_1", "f_dc_2")


def command_run(args):
    source = args.source.resolve()
    output = args.output.resolve()
    addendum = args.addendum.resolve()
    if output.exists() or addendum.exists():
        raise FileExistsError(output if output.exists() else addendum)
    if common.sha256(source) != SOURCE_SHA:
        raise common.ContractError("master-007 v1 candidate drift")
    c1 = json.loads(C1_RECEIPT.read_text())
    if c1.get("candidate", {}).get("sha256") != "a01dc41de08fa408d861f11f1ee1e5fdfc2e3b61aa18fef3081a3bace4558b00" or not c1.get("constant_hand_albedo"):
        raise common.ContractError("C1 palette receipt mismatch")
    rgb = np.asarray(c1["palette_rgb_requested"], dtype=np.float64)
    data, _, _ = common.surface.read_ply(source)
    _, plan = common.load_basis()
    rows = common.replacement_indices(plan)
    candidate = data.copy()
    for channel, field in enumerate(AUTHORIZED):
        candidate[field][rows] = (rgb[channel] - 0.5) / common.C0
    for field in data.dtype.names or ():
        if field not in AUTHORIZED and not np.array_equal(data[field], candidate[field]):
            raise common.ContractError(f"geometry/control field changed: {field}")
    common.write_ply(output, candidate)
    receipt = {"status": "controlled_candidate_generated", "reason": "C2 geometry isolation requires the exact C1 audited flat palette; original C2 v1 remains preserved.", "source_v1": {"path": source.name, "sha256": SOURCE_SHA}, "c1_receipt": {"path": str(C1_RECEIPT.relative_to(common.ROOT)), "sha256": common.sha256(C1_RECEIPT)}, "palette_rgb": rgb.tolist(), "output": {"path": output.name, "sha256": common.sha256(output), "bytes": output.stat().st_size}, "authorized_changes_from_v1": list(AUTHORIZED), "fixed_from_v1": [field for field in data.dtype.names or () if field not in AUTHORIZED], "geometry_identical_to_v1": True, "nonhand_preserved": common.preservation_receipt(data, candidate, rows), "quality_adopted": False}
    common.write_json(addendum, receipt)
    print(json.dumps({"status": receipt["status"], "output": str(output), "sha256": receipt["output"]["sha256"], "palette": receipt["palette_rgb"]}))


def parser():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--source", type=Path, required=True)
    p.add_argument("--output", type=Path, required=True)
    p.add_argument("--addendum", type=Path, required=True)
    return p


if __name__ == "__main__":
    arguments = parser().parse_args()
    command_run(arguments)
