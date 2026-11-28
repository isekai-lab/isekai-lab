#!/usr/bin/env python3
"""Output-ownership invariants; no model or accelerator required."""
import importlib.util
import tempfile
import unittest
from argparse import Namespace
from pathlib import Path

import torch

SCRIPT=Path(__file__).with_name("lgm_mps.py")
SPEC=importlib.util.spec_from_file_location("lgm_mps_under_test",SCRIPT)
assert SPEC and SPEC.loader
LGM=importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(LGM)


class OutputOwnershipTest(unittest.TestCase):
    def test_existing_ply_fails_before_artifact_or_model_work(self):
        with tempfile.TemporaryDirectory() as directory:
            output=Path(directory)/"candidate.ply"; output.write_bytes(b"owned")
            with self.assertRaises(FileExistsError):
                LGM.infer(Namespace(output=output,receipt=None))
            self.assertEqual(output.read_bytes(),b"owned")

    def test_existing_receipt_fails_before_artifact_or_model_work(self):
        with tempfile.TemporaryDirectory() as directory:
            output=Path(directory)/"candidate.ply"
            receipt=Path(directory)/"candidate.receipt.json"; receipt.write_text("owned")
            with self.assertRaises(FileExistsError):
                LGM.infer(Namespace(output=output,receipt=receipt))
            self.assertFalse(output.exists())
            self.assertEqual(receipt.read_text(),"owned")

    def test_fresh_exclusive_writers_work_once(self):
        with tempfile.TemporaryDirectory() as directory:
            output=Path(directory)/"candidate.ply"; receipt=Path(directory)/"candidate.json"
            gaussian=torch.tensor([[[0,0,0,.5,.1,.1,.1,1,0,0,0,.5,.5,.5]]],dtype=torch.float32)
            result=LGM.save_ply(gaussian,output)
            LGM.write_receipt(receipt,{"status":"test"})
            self.assertEqual(result["gaussians_after_prune"],1)
            self.assertTrue(output.read_bytes().startswith(b"ply\n"))
            with self.assertRaises(FileExistsError): LGM.save_ply(gaussian,output)
            with self.assertRaises(FileExistsError): LGM.write_receipt(receipt,{})


if __name__ == "__main__": unittest.main()
