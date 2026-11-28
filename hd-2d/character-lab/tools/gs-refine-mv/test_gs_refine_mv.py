#!/usr/bin/env python3
"""CPU-only contract tests for the bounded multiview wrapper."""
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

import torch

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[3]
SPEC=importlib.util.spec_from_file_location("gs_refine_mv_under_test",HERE/"gs_refine_mv.py")
assert SPEC and SPEC.loader
MV=importlib.util.module_from_spec(SPEC); SPEC.loader.exec_module(MV)


class MultiviewContractTest(unittest.TestCase):
    def test_camera_elevation_is_positive_above(self):
        base={"id":"test","azimuth_degrees":0,"radius":2.6,"fovy_degrees":49.1}
        above=MV.camera({**base,"elevation_degrees":30})
        below=MV.camera({**base,"elevation_degrees":-30})
        self.assertGreater(above["position"][1],0)
        self.assertLess(below["position"][1],0)
        self.assertAlmostEqual(above["position"][2],below["position"][2],places=6)

    def test_placeholder_and_negated_approval_do_not_clear_gate(self):
        example=HERE/"manifest.example.json"
        with self.assertRaisesRegex(MV.ManifestError,"audit not cleared"):
            MV.validate_manifest(example)
        data=json.loads(example.read_text())
        data["references"][-1]["audit_decision"]="not_approved"
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/"manifest.json"; path.write_text(json.dumps(data))
            with self.assertRaisesRegex(MV.ManifestError,"audit not cleared"):
                MV.validate_manifest(path)

    def test_frozen_plan_and_gradient_receipt_are_pinned(self):
        self.assertEqual(MV.sha256(MV.PLAN),MV.PLAN_SHA)
        self.assertEqual(
            MV.sha256(ROOT/"hd-2d/character-lab/work/shared-art/master-003/orbit/protocol.json"),
            MV.EVAL_PROTOCOL_SHA)
        accepted=MV.checked_gradient_receipt(
            ROOT/"hd-2d/character-lab/work/shared-art/master-003/multiview-fit/gradient-validation-v2.json")
        self.assertEqual(accepted["result"]["objective_version"],"fit_loss_terms_v1")
        with self.assertRaisesRegex(RuntimeError,"fit loss terms"):
            MV.checked_gradient_receipt(
                ROOT/"hd-2d/character-lab/work/shared-art/master-003/multiview-fit/gradient-validation.json")

    def test_export_changes_only_authorized_fields(self):
        baseline=ROOT/"hd-2d/character-lab/work/shared-art/master-003/outline-input/hero-no-exterior-ink.ply"
        splats,raw=MV.old.load_splats(baseline,torch.device("cpu"))
        with tempfile.TemporaryDirectory() as directory:
            output=Path(directory)/"candidate.ply"
            receipt=MV.export_candidate(output,raw,splats["initial_logits"],splats["colors"])
            self.assertEqual(receipt["rows"],34854)
            self.assertEqual(receipt["fixed_fields_bitwise"],list(MV.FIXED_FIELDS))
            self.assertFalse(receipt["pruned"])
            with self.assertRaises(FileExistsError):
                MV.export_candidate(output,raw,splats["initial_logits"],splats["colors"])


if __name__=="__main__": unittest.main()
