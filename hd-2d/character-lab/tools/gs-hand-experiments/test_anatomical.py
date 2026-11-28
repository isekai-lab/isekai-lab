#!/usr/bin/env python3
import unittest

import numpy as np

import anatomical
import common


class AnatomicalHandTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data, cls.plan = common.load_basis()

    def test_each_hand_is_connected_watertight_and_anatomical(self):
        for hand in self.plan["hands"]:
            parameters = anatomical.derive_parameters(self.data, hand)
            outline, components = anatomical.hand_outline(parameters)
            vertices, faces, metrics = anatomical.extrude_outline(outline, parameters)
            names = {item["name"] for item in components}
            self.assertEqual(names, {"wrist_overlap", "palm", "finger_1", "finger_2", "finger_3", "finger_4", "thumb"})
            self.assertGreater(parameters["thumb"]["end_w"], 0)
            self.assertEqual(metrics["connected_components"], 1)
            self.assertEqual(metrics["boundary_edges"], 0)
            self.assertEqual(metrics["nonmanifold_edges"], 0)
            self.assertEqual(metrics["euler_characteristic"], 2)
            self.assertGreater(np.ptp(vertices[:, 1]), 0.01)
            self.assertGreater(len(faces), 50)

    def test_surface_sampling_marks_every_face(self):
        hand = self.plan["hands"][0]
        parameters = anatomical.derive_parameters(self.data, hand)
        outline, _ = anatomical.hand_outline(parameters)
        vertices, faces, _ = anatomical.extrude_outline(outline, parameters)
        samples, frames, face_ids, metrics = common.sample_mesh_with_coverage(vertices, faces, len(hand["replacement_indices"]))
        self.assertEqual(len(samples), len(hand["replacement_indices"]))
        self.assertEqual(len(frames), len(samples))
        self.assertEqual(len(np.unique(face_ids)), len(faces))
        self.assertEqual(metrics["source_face_coverage_fraction"], 1)


if __name__ == "__main__":
    unittest.main()
