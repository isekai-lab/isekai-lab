"""Enlarge the facial region from the same fixed-camera frames for visual comparison."""

import argparse
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps


FACE_CROPS = {
    "boy": (66, 21, 177, 111),
    "cat": (60, 17, 183, 109),
    "anya": (69, 20, 185, 120),
    "hero": (76, 0, 182, 93),
}
ROWS = (
    ("Front / input", "input-front"),
    ("Front / GS", "native-front"),
    ("-35 degrees / GS", "minus-35"),
    ("-60 degrees / GS", "minus-60"),
    ("-X / input", "input-minus-x"),
    ("-X / GS", "native-minus-x"),
    ("+35 degrees / GS", "plus-35"),
    ("+X / GS", "native-plus-x"),
)


def run(directory):
    width, height, header = 268, 215, 24
    output = Image.new("RGB", (len(FACE_CROPS) * width, len(ROWS) * (height + header)), "#263341")
    draw = ImageDraw.Draw(output)
    font = ImageFont.load_default(size=13)
    for row, (heading, kind) in enumerate(ROWS):
        for column, (name, crop) in enumerate(FACE_CROPS.items()):
            model = "baseline" if name == "hero" else "local"
            prefix = name if kind.startswith("input-") else f"{name}-{model}"
            with Image.open(directory / f"{prefix}-{kind}.png") as frame:
                tile = ImageOps.contain(frame.crop(crop).convert("RGB"), (width, height),
                                        Image.Resampling.LANCZOS)
            x, y = column * width, row * (height + header)
            draw.text((x + 7, y + 5), f"{name} | {heading}", fill="white", font=font)
            draw.rectangle((x, y + header, x + width - 1, y + header + height - 1), fill="white")
            output.paste(tile, (x + (width - tile.width) // 2,
                                y + header + (height - tile.height) // 2))
    with (directory / "faces-same-cameras.png").open("xb") as handle:
        output.save(handle, format="PNG", compress_level=2)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    run(parser.parse_args().directory)
