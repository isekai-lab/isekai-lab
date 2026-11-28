#!/usr/bin/env python3
import unittest

import numpy as np

import common
import flat_material


class FlatMaterialTest(unittest.TestCase):
    def test_only_dc_rgb_changes(self):
        _, _, rgb = flat_material.validate_inputs()
        source, _, _ = common.surface.read_ply(flat_material.SOURCE)
        _, plan = common.load_basis()
        rows = common.replacement_indices(plan)
        candidate = flat_material.make_candidate(source, rows, rgb)
        for field in source.dtype.names or ():
            if field not in flat_material.AUTHORIZED:
                self.assertTrue(np.array_equal(source[field], candidate[field]), field)
        self.assertEqual(common.preservation_receipt(source, candidate, rows)["preserved_nonhand_rows"], 33073)


if __name__ == "__main__":
    unittest.main()
