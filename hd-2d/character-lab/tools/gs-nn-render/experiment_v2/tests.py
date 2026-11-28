#!/usr/bin/env python3
"""Executable integrity tests using the real cycle-002 fixture."""
from __future__ import annotations

import copy
import json
import tempfile
import unittest
from pathlib import Path

import torch
import torch.nn.functional as F

from infer import evaluation, tag
from model import build, encode_input
from train import load, losses, make_input, sha

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[4]
CYCLE = ROOT / "hd-2d/character-lab/work/nn-render/cycle-002"
BASIS = CYCLE / "basis-001/metadata.json"
TRAIN = CYCLE / "teacher/manifest-train.json"
EVAL = CYCLE / "teacher/manifest-eval.json"


def small(sample: dict, size: int = 32) -> dict:
    result = dict(sample)
    for key in ("raw", "alpha", "pre", "teacher"):
        result[key] = F.interpolate(sample[key][None], size=(size, size), mode="bilinear", align_corners=False)[0]
    for key in ("coverage", "valid"):
        result[key] = F.interpolate(sample[key][None], size=(size, size), mode="nearest")[0]
    # Reassert the exact support invariant after bilinear feature resampling.
    result["pre"] = result["pre"] * result["coverage"]
    return result


class IntegrityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        torch.set_num_threads(4)
        cls.manifest, cls.metadata, cls.rows = load(TRAIN, BASIS)

    def test_real_fixture_b4_loss_and_backward_both_architectures(self):
        torch.manual_seed(1)
        rows = [small(row) for row in self.rows]
        for architecture, feature_mode in (("cnn", "post64"), ("unet", "pre64")):
            with self.subTest(architecture=architecture):
                net = build(architecture)
                inputs = torch.cat([make_input(row, feature_mode, 64) for row in rows])
                self.assertEqual(inputs.shape, (4, 49, 32, 32))
                coverage = torch.stack([r["coverage"] for r in rows])
                self.assertEqual(int(torch.count_nonzero(inputs[:, 4:] * (1 - coverage))), 0)
                expected_rgba = torch.stack([torch.cat((r["raw"], r["alpha"])) for r in rows])
                self.assertTrue(torch.equal(inputs[:, :4], expected_rgba))
                prediction = net(inputs)
                total = torch.stack([losses(prediction[i:i + 1], row, 0.005, 0.0)[0] for i, row in enumerate(rows)]).mean()
                total.backward()
                gradients = [parameter.grad for parameter in net.parameters()]
                self.assertTrue(all(gradient is not None and torch.isfinite(gradient).all() for gradient in gradients))
                self.assertGreater(sum(float(gradient.abs().sum()) for gradient in gradients), 0)

    def test_feature_projection_order_one_point_and_mixture(self):
        point = torch.tensor([[[[0.2]], [[0.3]], [[0.4]]]])
        rgba = torch.ones(1, 4, 1, 1)
        post_one = encode_input(torch.cat((rgba, point), 1), 64)[:, 4:]
        expected_one = torch.cat((point, *[band for frequency in (1, 2, 4, 8, 16, 32, 64) for band in (torch.sin(2 * torch.pi * frequency * point), torch.cos(2 * torch.pi * frequency * point))]), 1)
        self.assertTrue(torch.allclose(post_one, expected_one))
        points = torch.tensor([0.2, 0.8]); weights = torch.tensor([0.25, 0.75])
        pre = (weights * torch.sin(2 * torch.pi * points)).sum()
        post = torch.sin(2 * torch.pi * (weights * points).sum())
        self.assertFalse(torch.allclose(pre, post))

    def test_surface_support_zeros_only_45_surface_channels(self):
        value = torch.rand(1, 7, 2, 2)
        coverage = torch.tensor([[[[1.0, 0.0], [0.0, 1.0]]]])
        encoded = encode_input(value, 64, coverage)
        self.assertEqual(encoded.shape[1], 49)
        self.assertTrue(torch.equal(encoded[:, :4], value[:, :4]))
        self.assertEqual(int(torch.count_nonzero(encoded[:, 4:] * (1 - coverage))), 0)

    def test_zero_network_is_exact_raw_rgb_everywhere_both_modes_and_architectures(self):
        rows = [small(row) for row in self.rows]
        expected = torch.stack([row["raw"] for row in rows])
        for architecture in ("cnn", "unet"):
            for feature_mode in ("post64", "pre64"):
                with self.subTest(architecture=architecture, feature_mode=feature_mode):
                    net = build(architecture)
                    for parameter in net.parameters():
                        parameter.data.zero_()
                    inputs = torch.cat([make_input(row, feature_mode, 64) for row in rows])
                    prediction = net(inputs)
                    self.assertTrue(torch.equal(prediction, expected))
                    background = torch.stack([row["coverage"] == 0 for row in rows]).expand_as(prediction)
                    self.assertTrue(torch.equal(prediction[background], expected[background]))

    def test_valid_background_is_still_raw_supervised(self):
        raw = torch.ones(3, 4, 4)
        alpha = torch.zeros(1, 4, 4); alpha[:, 1:3, 1:3] = 1
        teacher = raw.clone(); teacher[:, 1:3, 1:3] = 0
        prediction = teacher.clone(); prediction[:, alpha[0] == 0] = 0.5
        sample = {"raw": raw, "alpha": alpha, "teacher": teacher, "valid": torch.ones(1, 4, 4)}
        total, metrics = losses(prediction[None], sample, 0.0, 0.0)
        self.assertEqual(metrics["supervised_l1"], 0.0)
        self.assertEqual(metrics["invalid_foreground_raw_l1"], 0.0)
        self.assertAlmostEqual(metrics["background_raw_l1"], 0.5)
        self.assertGreater(float(total), 0.0)

    def _absolute_manifest(self) -> dict:
        manifest = copy.deepcopy(self.manifest)
        manifest["basis_metadata"] = str(BASIS)
        for sample in manifest["samples"]:
            for key in ("teacher", "audit", "validity_mask"):
                sample[key] = str((TRAIN.parent / sample[key]).resolve())
        return manifest

    def _write(self, directory: Path, name: str, value: dict) -> Path:
        path = directory / name
        path.write_text(json.dumps(value))
        return path

    def test_hash_split_and_uniqueness_guards(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            bad_hash = self._absolute_manifest(); bad_hash["samples"][0]["teacher_sha256"] = "0" * 64
            with self.assertRaisesRegex(ValueError, "teacher artifact hash mismatch"):
                load(self._write(directory, "bad-hash.json", bad_hash), BASIS)
            bad_split = self._absolute_manifest(); bad_split["samples"][0]["split"] = "regression_test"
            with self.assertRaisesRegex(ValueError, "train-only"):
                load(self._write(directory, "bad-split.json", bad_split), BASIS)
            duplicate = self._absolute_manifest(); duplicate["samples"][1]["azimuth"] = 0
            with self.assertRaisesRegex(ValueError, "unique IDs and cardinal angles"):
                load(self._write(directory, "duplicate.json", duplicate), BASIS)

    def test_evaluation_preserves_fractional_novel_angles(self):
        rows = evaluation(EVAL, BASIS, sha(TRAIN))
        novel = [row for row in rows if row["role"] == "novel"]
        self.assertEqual([row["azimuth"] for row in novel], [22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5])
        self.assertEqual(tag(22.5), "022p5")
        self.assertTrue(all(row["teacher"] is None and row["valid"] is None for row in novel))

    def test_architecture_parameter_receipts(self):
        self.assertEqual(sum(p.numel() for p in build("cnn").parameters()), 35715)
        self.assertGreater(sum(p.numel() for p in build("unet").parameters()), 35715)


if __name__ == "__main__":
    unittest.main(verbosity=2)
