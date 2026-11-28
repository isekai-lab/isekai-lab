#!/usr/bin/env python3
import unittest

import rounded_prior
import common


class RoundedPriorTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data, cls.plan = common.load_basis()

    def test_rounded_mesh_fits_marker_budget_and_is_closed(self):
        for hand in self.plan["hands"]:
            p = rounded_prior.compact_parameters(self.data, hand)
            outline, _ = rounded_prior.compact_outline(p)
            vertices, faces, metrics, centers = rounded_prior.rounded_extrusion(outline, p)
            self.assertLessEqual(len(faces), len(hand["replacement_indices"]))
            self.assertEqual(metrics["boundary_edges"], 0)
            self.assertEqual(metrics["nonmanifold_edges"], 0)
            self.assertEqual(metrics["euler_characteristic"], 2)
            self.assertGreater(metrics["signed_volume"], 0)
            self.assertTrue(metrics["rhs_outward_winding"])
            self.assertEqual(metrics["winding"]["after_edge_orientation_conflicts"], 0)
            self.assertEqual(metrics["winding"]["after_invalid_incidence_edges"], 0)
            self.assertEqual(metrics["winding"]["connected_face_components"], 1)
            self.assertGreater(metrics["centroid_height_max"], metrics["edge_half_height"] * 2)
            self.assertEqual(len(centers), metrics["planar_triangles"])


if __name__ == "__main__":
    unittest.main()
