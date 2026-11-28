#!/usr/bin/env python3
"""CPU-only invariants for the bounded closed-hand surface initializer."""
import importlib.util
import tempfile
import unittest
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location("gs_surface_init_under_test", HERE / "gs_surface_init.py")
assert SPEC and SPEC.loader
SURFACE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SURFACE)


class SurfaceInitTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.source, _, _ = SURFACE.read_ply(SURFACE.BASELINE)
        cls.candidate, cls.hands, cls.meshes = SURFACE.initialize_surface(cls.source)

    def test_exact_roi_and_nonhand_rows(self):
        counts = {hand["name"]: len(hand["replacement_indices"]) for hand in self.hands}
        self.assertEqual(counts, {"left": 629, "right": 664})
        replaced = np.asarray(sorted(index for hand in self.hands for index in hand["replacement_indices"]))
        receipt = SURFACE.row_preservation(self.source, self.candidate, replaced)
        self.assertTrue(receipt["preserved_nonhand_bytes_bitwise"])
        self.assertEqual(receipt["preserved_nonhand_rows"], 34366 - 1293)

    def test_mesh_is_watertight_and_samples_are_dense(self):
        for hand, (_, vertices, faces) in zip(self.hands, self.meshes):
            metrics = SURFACE.mesh_metrics(vertices, faces)
            self.assertEqual(metrics["boundary_edges"], 0)
            self.assertEqual(metrics["nonmanifold_edges"], 0)
            self.assertEqual(metrics["euler_characteristic"], 2)
            self.assertEqual(hand["sampling"]["samples"], len(hand["replacement_indices"]))
            self.assertGreater(hand["sampling"]["tangent_scale"], hand["sampling"]["normal_scale"])

    def test_export_refuses_overwrite(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "candidate.ply"
            SURFACE.write_ply(path, self.candidate)
            with self.assertRaises(FileExistsError):
                SURFACE.write_ply(path, self.candidate)


if __name__ == "__main__":
    unittest.main()
