#!/usr/bin/env python3
"""CANCELED, unexecuted runtime-mesh research retained only as a record."""
import unittest

import hybrid_export
import rounded_prior
import common


@unittest.skip("canceled by user steering: runtime mesh mixing is forbidden")
class HybridExportTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data, cls.plan = common.load_basis()

    def test_exact_c4_mesh_builds_outward_normals_and_hashes(self):
        for hand in self.plan["hands"]:
            parameters = rounded_prior.compact_parameters(self.data, hand)
            outline, _ = rounded_prior.compact_outline(parameters)
            vertices, faces, geometry, _ = rounded_prior.rounded_extrusion(outline, parameters)
            source = {"name": hand["name"], "positions_world_xyz": vertices.tolist(),
                      "triangle_indices_rhs_outward": faces.tolist(),
                      "palette_rgb": rounded_prior.PALETTE.tolist(), "parameters": parameters,
                      "geometry": geometry,
                      "array_sha256_float64_positions_then_int32_indices": rounded_prior.mesh_array_hash(vertices, faces)}
            payload = hybrid_export.build_hand_payload(source)
            self.assertGreater(payload["geometry"]["signed_volume"], 0)
            self.assertEqual(payload["geometry"]["edge_orientation_conflicts"], 0)
            self.assertTrue(payload["geometry"]["rhs_outward_winding"])
            self.assertEqual(len(payload["positions_world_xyz"]), len(payload["vertex_normals_world_xyz_outward_area_weighted"]))


if __name__ == "__main__":
    unittest.main()
