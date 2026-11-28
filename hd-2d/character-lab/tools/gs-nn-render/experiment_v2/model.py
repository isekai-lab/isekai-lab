"""Experiment v2 renderers: a controlled local CNN and a small multiscale U-Net."""
from __future__ import annotations

import torch
from torch import nn

FREQUENCIES = (1, 2, 4, 8, 16, 32, 64)
ENCODED_CHANNELS = 49  # RGB, alpha, XYZ, and all seven xyz sin/cos bands.


def encode_input(value: torch.Tensor, max_frequency: int = 64, coverage: torch.Tensor | None = None) -> torch.Tensor:
    """Encode RGB/alpha/XYZ into exactly 49 channels; unused bands are zero.

    Keeping the tensor width fixed makes frequency ablations capacity controlled.
    """
    if value.ndim != 4 or value.shape[1] != 7:
        raise ValueError("expects Bx7xHxW RGB+alpha+XYZ")
    if max_frequency not in (0, 4, 64):
        raise ValueError("max_frequency must be 0, 4, or 64")
    xyz = value[:, 4:]
    parts = [value]
    for freq in FREQUENCIES:
        if freq <= max_frequency:
            parts += [torch.sin(2 * torch.pi * freq * xyz), torch.cos(2 * torch.pi * freq * xyz)]
        else:
            parts += [torch.zeros_like(xyz), torch.zeros_like(xyz)]
    encoded=torch.cat(parts, dim=1)
    if coverage is not None:
        if coverage.shape != encoded[:, :1].shape: raise ValueError("coverage must be Bx1xHxW")
        # RGB/alpha remain the complete Raw render so the residual skip can
        # reproduce its white background. Only the 45 surface channels are
        # undefined and therefore zero outside Gaussian coverage.
        encoded=torch.cat((encoded[:, :4], encoded[:, 4:] * coverage), dim=1)
    return encoded


class Residual(nn.Module):
    def __init__(self, channels: int) -> None:
        super().__init__()
        self.net = nn.Sequential(nn.Conv2d(channels, channels, 3, padding=1), nn.ReLU(), nn.Conv2d(channels, channels, 3, padding=1))

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return torch.relu(x + self.net(x))


class RenderCNN(nn.Module):
    """The seven-convolution 49-input reference architecture."""
    def __init__(self) -> None:
        super().__init__()
        self.net = nn.Sequential(
            nn.Conv2d(ENCODED_CHANNELS, 16, 3, padding=1), nn.ReLU(), Residual(16),
            nn.Conv2d(16, 32, 3, padding=1), nn.ReLU(), Residual(32), nn.Conv2d(32, 3, 3, padding=1),
        )

    def forward(self, encoded: torch.Tensor) -> torch.Tensor:
        return (encoded[:, :3] + .5 * torch.tanh(self.net(encoded))).clamp(0, 1)


class RenderUNet(nn.Module):
    """Small RGB/alpha/XYZ residual U-Net (12/24/48/64 channels)."""
    def __init__(self) -> None:
        super().__init__()
        self.e1 = nn.Sequential(nn.Conv2d(49, 12, 3, padding=1), nn.ReLU(), Residual(12))
        self.e2 = nn.Sequential(nn.Conv2d(12, 24, 3, stride=2, padding=1), nn.ReLU(), Residual(24))
        self.e3 = nn.Sequential(nn.Conv2d(24, 48, 3, stride=2, padding=1), nn.ReLU(), Residual(48))
        self.mid = nn.Sequential(nn.Conv2d(48, 64, 3, stride=2, padding=1), nn.ReLU(), Residual(64))
        self.d3 = nn.Sequential(nn.Conv2d(64 + 48, 48, 3, padding=1), nn.ReLU(), Residual(48))
        self.d2 = nn.Sequential(nn.Conv2d(48 + 24, 24, 3, padding=1), nn.ReLU(), Residual(24))
        self.d1 = nn.Sequential(nn.Conv2d(24 + 12, 12, 3, padding=1), nn.ReLU(), nn.Conv2d(12, 3, 3, padding=1))

    @staticmethod
    def up(x: torch.Tensor, like: torch.Tensor) -> torch.Tensor:
        return torch.nn.functional.interpolate(x, size=like.shape[-2:], mode="bilinear", align_corners=False)

    def forward(self, encoded: torch.Tensor) -> torch.Tensor:
        a = self.e1(encoded); b = self.e2(a); c = self.e3(b); d = self.mid(c)
        d = self.d3(torch.cat((self.up(d, c), c), 1))
        d = self.d2(torch.cat((self.up(d, b), b), 1))
        correction = self.d1(torch.cat((self.up(d, a), a), 1))
        return (encoded[:, :3] + .5 * torch.tanh(correction)).clamp(0, 1)


def build(architecture: str) -> nn.Module:
    if architecture == "cnn": return RenderCNN()
    if architecture == "unet": return RenderUNet()
    raise ValueError(f"unknown architecture: {architecture}")
