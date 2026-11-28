#!/usr/bin/env python3
"""Write-once output invariants; no Metal device or model weights required."""
import importlib.util, tempfile, unittest
from pathlib import Path
import numpy as np, torch

SCRIPT=Path(__file__).with_name("gs_refine.py")
SPEC=importlib.util.spec_from_file_location("gs_refine_under_test",SCRIPT)
assert SPEC and SPEC.loader
GS=importlib.util.module_from_spec(SPEC); SPEC.loader.exec_module(GS)


class OutputOwnershipTest(unittest.TestCase):
    def test_existing_output_directory_is_preserved(self):
        with tempfile.TemporaryDirectory() as parent:
            path=Path(parent)/"owned"; path.mkdir(); marker=path/"marker"; marker.write_text("keep")
            with self.assertRaises(FileExistsError): GS.fresh_dir(path)
            self.assertEqual(marker.read_text(),"keep")

    def test_ply_writer_is_exclusive(self):
        names=("x","y","z","f_dc_0","f_dc_1","f_dc_2","opacity","scale_0","scale_1","scale_2","rot_0","rot_1","rot_2","rot_3")
        raw=np.zeros(1,dtype=np.dtype([(name,"<f4") for name in names])); logits=torch.tensor([0.0])
        with tempfile.TemporaryDirectory() as parent:
            path=Path(parent)/"candidate.ply"; GS.export_ply(path,raw,logits)
            before=path.read_bytes()
            with self.assertRaises(FileExistsError): GS.export_ply(path,raw,logits)
            self.assertEqual(path.read_bytes(),before)


if __name__=="__main__": unittest.main()
