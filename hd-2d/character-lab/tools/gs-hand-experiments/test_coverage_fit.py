#!/usr/bin/env python3
import unittest

import coverage_fit


class CoverageFitTest(unittest.TestCase):
    def test_manifest_and_masks(self):
        manifest, _ = coverage_fit.validate_manifest()
        for ref in manifest["references"]:
            mask, metrics = coverage_fit.process_mask(ref)
            self.assertEqual(mask.shape, (512, 512))
            self.assertGreater(metrics["positive_intersection_pixels"], 1000)
            self.assertLessEqual(metrics["positive_intersection_pixels"], metrics["guide_support_pixels"])
            self.assertLessEqual(metrics["positive_intersection_pixels"], metrics["eroded_pixels"])


if __name__ == "__main__":
    unittest.main()
