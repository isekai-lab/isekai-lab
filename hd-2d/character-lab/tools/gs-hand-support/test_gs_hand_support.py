#!/usr/bin/env python3
"""CPU-only invariants for the append-only hand support probe."""
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

import numpy as np

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[3]
SPEC=importlib.util.spec_from_file_location("gs_hand_support_under_test",HERE/"gs_hand_support.py")
assert SPEC and SPEC.loader
HS=importlib.util.module_from_spec(SPEC); SPEC.loader.exec_module(HS)
PLAN=ROOT/"hd-2d/character-lab/work/shared-art/master-004/hand-support/frozen-plan.json"
CANDIDATE=ROOT/"hd-2d/character-lab/work/shared-art/master-004/hand-support/candidate.ply"
RECEIPT=ROOT/"hd-2d/character-lab/work/shared-art/master-004/hand-support/receipt.json"


class HandSupportInvariantTest(unittest.TestCase):
    def test_frozen_plan_is_deterministic_and_bounded(self):
        expected=json.loads(PLAN.read_text())
        with tempfile.TemporaryDirectory() as directory:
            output=Path(directory)/"plan.json"
            HS.command_freeze(type("Args",(),{"baseline":HS.BASELINE,"output":output})())
            actual=json.loads(output.read_text())
            self.assertEqual(actual,expected)
            with self.assertRaises(FileExistsError):
                HS.command_freeze(type("Args",(),{"baseline":HS.BASELINE,"output":output})())
        self.assertEqual(expected["total_appended_rows"],71)
        self.assertLessEqual(expected["total_appended_rows"],384)

    def test_original_prefix_and_appended_rows_are_valid(self):
        plan=json.loads(PLAN.read_text()); original,payload=HS.read_ply(HS.BASELINE)
        specs=[row for hand in plan["hands"] for row in hand["appended_rows"]]
        added=np.array([HS.row_to_struct(row) for row in specs],dtype=HS.DTYPE)
        candidate=np.concatenate((original,added))
        self.assertEqual(candidate[:len(original)].tobytes(),payload)
        self.assertTrue(np.isfinite(candidate.view("<f4").reshape(len(candidate),-1)).all())
        quats=np.stack([added[name] for name in ("rot_0","rot_1","rot_2","rot_3")],1)
        self.assertTrue(np.allclose(np.linalg.norm(quats,axis=1),1,atol=1e-6))
        self.assertTrue((np.stack([added[name] for name in ("scale_0","scale_1","scale_2")],1)<0).all())
        for spec in specs:
            side=-1 if spec["hand"]=="left" else 1
            self.assertGreaterEqual(side*spec["mean_xyz"][0],.4)
            self.assertTrue(.145<=spec["mean_xyz"][1]<=.212)
            self.assertLessEqual(abs(spec["mean_xyz"][2]),.035)
            self.assertTrue(all(.3<=value<=1 for value in spec["rgb"]))

    def test_coverage_masks_are_local_and_disjoint(self):
        plan=json.loads(PLAN.read_text()); masks=[]
        for hand in plan["hands"]:
            local=np.asarray(hand["local_indices"]); skin=np.asarray(hand["skin_indices"])
            self.assertEqual(len(local),len(np.unique(local)))
            self.assertTrue(set(skin).issubset(set(local)))
            masks.append(set(local))
        self.assertFalse(masks[0]&masks[1])

    def test_stale_baseline_002_fails_atomic_render_gate(self):
        stale=ROOT/"hd-2d/character-lab/work/shared-art/master-004/inspection/captures-baseline-002/capture-receipt.json"
        with self.assertRaisesRegex(HS.ContractError,"GPU runtime attestation"):
            HS.validated_inspection(stale)

    def test_candidate_receipt_and_prefix_are_sealed(self):
        receipt=json.loads(RECEIPT.read_text()); original,payload=HS.read_ply(HS.BASELINE); candidate,_=HS.read_ply(CANDIDATE)
        self.assertEqual(receipt["candidate"]["sha256"],HS.sha256(CANDIDATE))
        self.assertEqual(receipt["tool"]["sha256"],HS.sha256(HERE/"gs_hand_support.py"))
        self.assertEqual(len(candidate),34437)
        self.assertEqual(candidate[:len(original)].tobytes(),payload)
        self.assertFalse(receipt["geometry_gate_pass"])
        self.assertFalse(receipt["quality_adopted"])

    def test_baseline_003_plus_attestation_pass_atomic_gate(self):
        receipt=ROOT/"hd-2d/character-lab/work/shared-art/master-004/inspection/captures-baseline-003/capture-receipt.json"
        attestation=ROOT/"hd-2d/character-lab/work/shared-art/master-004/inspection/gpu-attestation004.json"
        _,captures=HS.validated_inspection(receipt,attestation)
        self.assertEqual(len(captures),35)


if __name__=="__main__": unittest.main()
