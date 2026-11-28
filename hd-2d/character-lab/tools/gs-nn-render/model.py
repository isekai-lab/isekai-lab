"""Small shared pixel-space residual CNN for the frozen GS render dataset."""
from __future__ import annotations

import torch
from torch import nn


class ResidualBlock(nn.Module):
    def __init__(self, channels: int) -> None:
        super().__init__()
        self.layers = nn.Sequential(nn.Conv2d(channels, channels, 3, padding=1), nn.ReLU(), nn.Conv2d(channels, channels, 3, padding=1))

    def forward(self, value: torch.Tensor) -> torch.Tensor:
        return torch.relu(value + self.layers(value))


def canonical_fourier(xyz: torch.Tensor) -> torch.Tensor:
    """Surface-coordinate features only; deliberately no image/screen coordinates."""
    values = [xyz]
    for frequency in (1, 2, 4, 8, 16, 32, 64):
        values.extend((torch.sin(2 * torch.pi * frequency * xyz), torch.cos(2 * torch.pi * frequency * xyz)))
    return torch.cat(values, dim=1)


class RenderCNN(nn.Module):
    """No coordinate channels: every view/pixel uses one shared 4->3 network."""
    def __init__(self, features: bool = False) -> None:
        super().__init__()
        self.features = features
        channels = 49 if features else 4
        self.stem = nn.Sequential(nn.Conv2d(channels, 16, 3, padding=1), nn.ReLU(), ResidualBlock(16), nn.Conv2d(16, 32, 3, padding=1), nn.ReLU(), ResidualBlock(32), nn.Conv2d(32, 3, 3, padding=1))

    def forward(self, value: torch.Tensor) -> torch.Tensor:
        # Learn a bounded correction over the frozen RGB input, preserving
        # unmodified white/background regions without coordinate shortcuts.
        if self.features:
            if value.shape[1] != 7: raise ValueError("feature model expects RGB+alpha+canonical XYZ")
            network_input = torch.cat((value[:, :4], canonical_fourier(value[:, 4:])), dim=1)
        else:
            if value.shape[1] != 4: raise ValueError("baseline model expects RGB+alpha")
            network_input = value
        return (value[:, :3] + .5 * torch.tanh(self.stem(network_input))).clamp(0, 1)
