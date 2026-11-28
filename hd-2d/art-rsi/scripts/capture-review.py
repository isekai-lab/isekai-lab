#!/usr/bin/env python3
"""Capture locally rendered review packets without modifying source artwork."""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

from PIL import Image


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--review-root", type=Path,
                        default=Path(__file__).resolve().parents[1] / "runs/loop-01/review")
    parser.add_argument("--browser", default=None,
                        help="Chromium-compatible executable, or discover it on PATH")
    parser.add_argument("--stage", default="all",
                        help="Packet subdirectory, for example v1, baseline, pairs, or all")
    args = parser.parse_args()
    if args.stage != "all" and (not args.stage or not args.stage.replace("-", "").isalnum()):
        parser.error("Stage must be a single alphanumeric packet directory name")
    browser = args.browser or next((shutil.which(name) for name in
                                   ("google-chrome", "chromium", "chromium-browser")
                                   if shutil.which(name)), None)
    if not browser:
        parser.error("Provide --browser or put a Chromium-compatible browser on PATH")
    root = args.review_root.resolve()
    manifest = json.loads((root / "packet-manifest.json").read_text())
    entries = manifest["entries"]
    reports = []
    for entry in entries:
        if args.stage != "all" and not (
            entry["html"].startswith(f"packets/{args.stage}/")
            or entry["html"] == f"packets/{args.stage}.html"
        ):
            continue
        page = (root / entry["html"]).resolve()
        if not page.is_relative_to(root) or page.suffix != ".html":
            raise ValueError("Packet path must be an HTML file inside review root")
        width, height = entry["width"], entry["height"]
        if not (isinstance(width, int) and isinstance(height, int)
                and 1 <= width <= 4096 and 1 <= height <= 8192):
            raise ValueError("Invalid packet viewport")
        output = page.with_suffix(".png")
        output.unlink(missing_ok=True)
        started = time.monotonic()
        with tempfile.TemporaryDirectory(prefix="hd2d-art-rsi-browser-") as profile:
            command = [browser, "--headless", "--disable-gpu", "--no-first-run",
                       "--no-default-browser-check", "--disable-background-networking",
                       "--disable-component-update", "--disable-default-apps", "--disable-sync",
                       "--hide-scrollbars", "--force-device-scale-factor=1",
                       "--virtual-time-budget=1500", f"--window-size={width},{height}",
                       f"--user-data-dir={profile}", f"--screenshot={output}", page.as_uri()]
            try:
                result = subprocess.run(command, capture_output=True, timeout=45)
            except subprocess.TimeoutExpired as error:
                raise RuntimeError(f"Browser capture timed out: {entry['html']}") from error
        if not output.is_file():
            raise RuntimeError(f"Browser produced no screenshot: {entry['html']} (exit {result.returncode})")
        with Image.open(output) as captured:
            captured.load()
            if captured.size != (width, height):
                raise RuntimeError(f"Unexpected capture dimensions: {entry['html']}")
        reports.append({"html": entry["html"], "png": str(output.relative_to(root)),
                        "width": width, "height": height, "browserExitCode": result.returncode,
                        "htmlSha256": hashlib.sha256(page.read_bytes()).hexdigest(),
                        "pngSha256": hashlib.sha256(output.read_bytes()).hexdigest(),
                        "elapsedSeconds": round(time.monotonic() - started, 2)})
        print(f"Captured {entry['html']} ({width}x{height})", flush=True)
    (root / f"capture-{args.stage}.json").write_text(
        json.dumps({"backend": "local-headless-chromium", "sourceArtModified": False,
                    "captures": reports}, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    main()
