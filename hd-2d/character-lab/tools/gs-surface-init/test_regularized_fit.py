#!/usr/bin/env python3
"""CPU invariants for the frozen regularized surface variant."""
import importlib.util
import json
import unittest
from pathlib import Path

import numpy as np
import torch

HERE = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location("regularized_fit_under_test", HERE / "regularized_fit.py")
assert SPEC and SPEC.loader
REG = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(REG)


class RegularizedFitTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.source_plan = json.loads((REG.SOURCE_RUN / "frozen-plan.json").read_text())
        cls.initial, _, _ = REG.surface.read_ply(REG.SOURCE_INITIAL)

    def test_graph_stays_same_hand_and_filters_normals(self):
        graph, metrics = REG.build_neighbor_graph(self.initial, self.source_plan)
        self.assertGreater(len(graph), 1293 * 2)
        self.assertEqual(metrics["cross_hand_edges"], 0)
        self.assertTrue(np.all(graph[:, 0] < graph[:, 1]))

    def test_color_parameterization_is_bounded(self):
        initial = torch.tensor([[0.05, 0.5, 0.95]])
        delta = torch.tensor([[-100.0, 0.0, 100.0]])
        colors = REG.colors_from_delta(initial, delta)
        self.assertTrue(torch.all(colors >= 0))
        self.assertTrue(torch.all(colors <= 1))
        self.assertLessEqual(float((colors - initial).abs().max()), REG.DELTA_LIMIT + 1e-7)


if __name__ == "__main__":
    unittest.main()
