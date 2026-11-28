"""Capture a bounded five-second renderer-readiness diagnostic without art readbacks."""
from __future__ import annotations

import argparse
import asyncio
import json
import os
from datetime import datetime, timezone
from pathlib import Path

from playwright.async_api import async_playwright


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--viewer", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    if args.out.exists():
        raise FileExistsError(args.out)
    executable = os.environ.get("CHARACTER_QA_BROWSER")
    cached = sorted(Path.home().glob("Library/Caches/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-mac-arm64/chrome-headless-shell"))
    executable = executable or (str(cached[-1]) if cached else None)
    if not executable:
        raise RuntimeError("Set CHARACTER_QA_BROWSER")
    result = {"recordedAt": datetime.now(timezone.utc).isoformat(), "durationSeconds": 5, "console": [], "pageErrors": []}
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(executable_path=executable, headless=True, args=["--disable-background-networking", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        try:
            page = await browser.new_page(viewport={"width": 1280, "height": 900})
            page.on("console", lambda message: result["console"].append({"type": message.type, "text": message.text}))
            page.on("pageerror", lambda error: result["pageErrors"].append(str(error)))
            await page.goto(args.viewer.resolve().as_uri(), wait_until="load", timeout=30_000)
            await page.wait_for_timeout(5_000)
            result["snapshot"] = await page.evaluate("window.__gsInspect?.snapshot() ?? null")
        finally:
            await browser.close()
    args.out.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    asyncio.run(main())
