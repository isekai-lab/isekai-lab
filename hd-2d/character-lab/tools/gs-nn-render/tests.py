import tempfile
import unittest
from pathlib import Path
import torch
from PIL import Image
from model import RenderCNN, canonical_fourier
from gallery import write_gallery


class RenderTests(unittest.TestCase):
    def test_network_shape_range_and_residual_identity(self):
        net = RenderCNN()
        for parameter in net.parameters(): parameter.data.zero_()
        source = torch.rand(2, 4, 256, 256)
        value = net(source)
        self.assertEqual(value.shape, (2, 3, 256, 256))
        self.assertTrue(torch.all((value >= 0) & (value <= 1)))
        self.assertTrue(torch.allclose(value, source[:, :3]))

    def test_gallery_embeds_images(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp); image = root / "x.png"; Image.new("RGB", (1, 1)).save(image)
            page = root / "gallery.html"; write_gallery(page, [dict(id="x", azimuth=0, split="train", raw=image, teacher=image, prediction=image, comparison=image)])
            text = page.read_text()
            self.assertIn("data:image/png;base64,", text)
            self.assertNotIn('src="x.png"', text)

    def test_feature_model_has_no_screen_coordinates(self):
        model = RenderCNN(features=True)
        self.assertLess(sum(p.numel() for p in model.parameters()), 50000)
        xyz = torch.zeros(1, 3, 2, 2)
        self.assertEqual(canonical_fourier(xyz).shape[1], 45)
        value = model(torch.zeros(1, 7, 8, 8)); value.mean().backward()
        self.assertEqual(value.shape, (1, 3, 8, 8))
        self.assertTrue(any(p.grad is not None for p in model.parameters()))
        with self.assertRaises(ValueError): model(torch.zeros(1, 4, 2, 2))
        with self.assertRaises(ValueError): RenderCNN()(torch.zeros(1, 7, 2, 2))


if __name__ == "__main__": unittest.main()
