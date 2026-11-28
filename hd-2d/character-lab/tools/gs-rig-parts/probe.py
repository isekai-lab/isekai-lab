"""Read-only browser readiness and capture-barrier probe for one built viewer."""
import argparse
import asyncio
import json
import os
from pathlib import Path

from playwright.async_api import async_playwright


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--viewer", type=Path, required=True)
    args = parser.parse_args()
    candidates = sorted(Path.home().glob(
        "Library/Caches/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-mac-arm64/chrome-headless-shell"
    ))
    executable = os.environ.get("CHARACTER_QA_BROWSER") or (str(candidates[-1]) if candidates else None)
    if not executable:
        raise RuntimeError("No installed Chromium")
    result = {"pageErrors": [], "externalRequests": []}
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(
            executable_path=executable,
            headless=True,
            args=["--disable-background-networking", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
        )
        page = await browser.new_page(viewport={"width": 640, "height": 640})
        page.on("pageerror", lambda error: result["pageErrors"].append(str(error)))
        page.on("request", lambda request: result["externalRequests"].append(request.url)
                if request.url.startswith(("http:", "https:")) else None)
        await page.goto(args.viewer.resolve().as_uri(), wait_until="load", timeout=120_000)
        await page.wait_for_function("() => window.__gsRig?.snapshot().ready || window.__gsRig?.snapshot().error", timeout=120_000)
        await page.evaluate("() => { __gsRig.pause(); __gsRig.setClip('wave'); __gsRig.seek(.8); __gsRig.setCape(true); __gsRig.setHandMode('auto'); __gsRig.setIsolation('all'); }")
        barrier = await page.evaluate("() => __gsRig.captureFrame()")
        snapshot = await page.evaluate("() => __gsRig.snapshot()")
        result.update({"barrier": barrier, "snapshot": snapshot})
        await browser.close()
    print(json.dumps(result, ensure_ascii=False))
    if result["pageErrors"] or result["externalRequests"] or not snapshot["ready"] or snapshot["error"]:
        raise RuntimeError("browser probe failed")


if __name__ == "__main__":
    asyncio.run(main())
