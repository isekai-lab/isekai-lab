"""Master-006 palette-only flat albedo separation on unchanged master-005 geometry."""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np

import common

SOURCE = common.ROOT / "hd-2d/character-lab/work/shared-art/master-005/surface-fit/initial-surface.ply"
SOURCE_SHA = "f61d5fcf074439312077e0a24398ff28ff1966832960bd6a58ca0411e88c363c"
MATERIAL = common.ROOT / "hd-2d/character-lab/work/shared-art/master-006/references/flat-material.json"
MATERIAL_SHA = "0a23d87f742ea98cce483c81681b1879488b724f8014a0e3380462e2302d96d2"
AUDIT = common.ROOT / "hd-2d/character-lab/work/shared-art/master-006/references/audit.json"
AUDIT_SHA = "97f5f022bc8590b47ec13027e80514c3b30b816b515287f36f629f34d70f0347"
SHEET = common.ROOT / "hd-2d/character-lab/work/shared-art/master-006/references/flat-albedo-sheet.png"
SHEET_SHA = "e2c0652ce54a85bd633a8b2ca4c4ec19db1ddbcde228a67f5dbc36e240da3a14"
AUTHORIZED = ("f_dc_0", "f_dc_1", "f_dc_2")


def validate_inputs():
    for path, expected in ((SOURCE, SOURCE_SHA), (MATERIAL, MATERIAL_SHA), (AUDIT, AUDIT_SHA), (SHEET, SHEET_SHA)):
        if common.sha256(path) != expected:
            raise common.ContractError(f"input drift: {path}")
    material, audit = json.loads(MATERIAL.read_text()), json.loads(AUDIT.read_text())
    if material.get("sourceSha256") != SHEET_SHA or material.get("role") != "flat_hand_albedo_palette_only_NOT_pixel_or_geometry_GT":
        raise common.ContractError("material role/source mismatch")
    decision = audit.get("decision", {})
    if not str(decision.get("gate", "")).startswith("B") or "palette" not in audit.get("scope", "").lower() or "palette" not in str(decision.get("reason", "")).lower():
        raise common.ContractError("palette audit not cleared")
    rgb = np.asarray(material["skinRGB"], dtype=np.float64)
    if rgb.shape != (3,) or np.any(rgb < 0) or np.any(rgb > 1):
        raise common.ContractError("invalid palette RGB")
    return material, audit, rgb


def make_candidate(source: np.ndarray, rows: np.ndarray, rgb: np.ndarray) -> np.ndarray:
    result = source.copy()
    for channel, field in enumerate(AUTHORIZED):
        result[field][rows] = (rgb[channel] - 0.5) / common.C0
    for field in source.dtype.names or ():
        if field not in AUTHORIZED and not np.array_equal(result[field], source[field]):
            raise common.ContractError(f"unauthorized field changed: {field}")
    return result


def command_run(args):
    out = args.output_dir.resolve()
    if out.exists():
        raise FileExistsError(out)
    material, audit, rgb = validate_inputs()
    source, _, _ = common.surface.read_ply(SOURCE)
    _, basis_plan = common.load_basis()
    rows = common.replacement_indices(basis_plan)
    out.mkdir(parents=True)
    plan = {"status": "frozen_before_candidate_generation", "cycle": "master-006", "method": "global_flat_hand_albedo_on_unchanged_master005_closed_surface", "source": {"path": str(SOURCE.relative_to(common.ROOT)), "sha256": SOURCE_SHA}, "palette_input": {"path": str(MATERIAL.relative_to(common.ROOT)), "sha256": MATERIAL_SHA, "audit_path": str(AUDIT.relative_to(common.ROOT)), "audit_sha256": AUDIT_SHA, "sheet_sha256": SHEET_SHA, "skin_rgb": rgb.tolist(), "role": material["role"]}, "authorized_changes": ["DC RGB on the frozen 1293 hand replacement rows"], "fixed": ["all positions", "all rotations", "all scales", "all opacity", "all 33073 nonhand rows", "row count/order"], "explicit_nonclaims": ["palette sheet is not pixel, silhouette, pose, camera, or geometry ground truth", "flat albedo compliance is not art adoption"], "optimization": "none; exact palette assignment isolates material from geometry", "quality_adopted": False}
    common.write_json(out / "frozen-plan.json", plan)
    candidate = make_candidate(source, rows, rgb)
    candidate_path = out / "candidate.ply"
    common.write_ply(candidate_path, candidate)
    unchanged_fields = [field for field in source.dtype.names or () if field not in AUTHORIZED and np.array_equal(source[field], candidate[field])]
    preservation = common.preservation_receipt(source, candidate, rows)
    receipt = {"status": "candidate_generated_pending_stable_capture", "plan_sha256": common.sha256(out / "frozen-plan.json"), "candidate": {"path": candidate_path.name, "sha256": common.sha256(candidate_path), "bytes": candidate_path.stat().st_size, "rows": len(candidate)}, "palette_rgb_requested": rgb.tolist(), "palette_rgb_roundtrip": common.surface.arrays(candidate)["rgb"][rows[0]].tolist(), "constant_hand_albedo": bool(np.all(common.surface.arrays(candidate)["rgb"][rows] == common.surface.arrays(candidate)["rgb"][rows[0]])), "unchanged_fields": unchanged_fields, "preservation": preservation, "quality_adopted": False}
    common.write_json(out / "receipt.json", receipt)
    print(json.dumps({"status": receipt["status"], "candidate_sha256": receipt["candidate"]["sha256"], "palette": receipt["palette_rgb_roundtrip"], "constant": receipt["constant_hand_albedo"]}))


def command_validate(args):
    out = args.output_dir.resolve()
    receipt = json.loads((out / "receipt.json").read_text())
    if common.sha256(out / receipt["candidate"]["path"]) != receipt["candidate"]["sha256"]:
        raise common.ContractError("candidate drift")
    if not receipt["constant_hand_albedo"] or not receipt["preservation"]["preserved_nonhand_bytes_bitwise"]:
        raise common.ContractError("flat/preservation invariant failed")
    expected_fixed = set(common.surface.FIELDS) - set(AUTHORIZED)
    if set(receipt["unchanged_fields"]) != expected_fixed:
        raise common.ContractError("geometry/opacity fixed fields mismatch")
    print(json.dumps({"status": "pass", "candidate_sha256": receipt["candidate"]["sha256"], "fixed_fields": len(expected_fixed), "nonhand_rows": receipt["preservation"]["preserved_nonhand_rows"]}))


def parser():
    result = argparse.ArgumentParser(description=__doc__)
    sub = result.add_subparsers(dest="command", required=True)
    for name, function in (("run", command_run), ("validate", command_validate)):
        command = sub.add_parser(name)
        command.add_argument("--output-dir", type=Path, required=True)
        command.set_defaults(func=function)
    return result


if __name__ == "__main__":
    args = parser().parse_args()
    args.func(args)
