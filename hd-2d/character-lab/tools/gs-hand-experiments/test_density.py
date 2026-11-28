#!/usr/bin/env python3
import json
import unittest

import numpy as np

import common
import density


class DensityTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        root = common.ROOT / "hd-2d/character-lab/work/shared-art/master-009/implementation"
        cls.c4, _, _ = common.surface.read_ply(root / "candidate.ply")
        cls.mesh = json.loads((root / "rounded-hand-source.json").read_text())
        cls.receipt = json.loads((root / "receipt.json").read_text())

    def test_append_only_density_contract(self):
        result, hands = density.generate(self.c4, self.mesh, self.receipt)
        self.assertEqual(len(result), 38245)
        self.assertEqual(result[:len(self.c4)].tobytes(), self.c4.tobytes())
        self.assertEqual(sum(hand["extra_hand_gs"] for hand in hands), 3879)
        for hand in hands:
            self.assertEqual(hand["maximum_surface_reconstruction_error"], 0)
            self.assertGreaterEqual(hand["minimum_barycentric"], 0)
            self.assertLessEqual(hand["maximum_barycentric_sum_error"], 1e-15)
            self.assertEqual(sum(hand["region_sample_counts"].values()), hand["extra_hand_gs"])
            self.assertTrue(all(count > 0 for count in hand["region_sample_counts"].values()))
        self.assertTrue(all(np.isfinite(result[field]).all() for field in result.dtype.names or ()))


if __name__ == "__main__":
    unittest.main()
