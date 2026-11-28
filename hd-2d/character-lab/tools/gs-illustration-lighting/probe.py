"""Bounded browser probe for M011 state, invariants, compositor, and responsive UI."""
from __future__ import annotations

import argparse
import asyncio
import base64
import hashlib
import json
import os
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from PIL import Image
from playwright.async_api import async_playwright


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def diff(a: Path, b: Path) -> dict:
    aa, bb = np.asarray(Image.open(a).convert("RGB"), dtype=np.int16), np.asarray(Image.open(b).convert("RGB"), dtype=np.int16)
    if aa.shape != bb.shape:
        raise RuntimeError(f"image shape mismatch: {aa.shape} vs {bb.shape}")
    delta = np.abs(aa - bb)
    return {"meanAbsoluteChannelDifferenceRaw8": float(delta.mean()),
            "meanAbsoluteChannelDifference01": float(delta.mean() / 255),
            "maximumAbsoluteChannelDifferenceRaw8": int(delta.max()),
            "changedChannels": int(np.count_nonzero(delta))}


async def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--viewer", type=Path, required=True)
    p.add_argument("--out-dir", type=Path, required=True)
    p.add_argument("--m010-body", type=Path, required=True)
    args = p.parse_args()
    viewer, out = args.viewer.resolve(), args.out_dir.resolve()
    if out.exists():
        raise FileExistsError(out)
    out.mkdir(parents=True)
    receipt = {"status": "probe_started", "startedAt": datetime.now(timezone.utc).isoformat(),
               "viewerSha256": sha(viewer), "pageErrors": [], "externalRequests": [], "readbacks": [], "ui": []}
    exe = os.environ.get("CHARACTER_QA_BROWSER")
    candidates = sorted(Path.home().glob("Library/Caches/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-mac-arm64/chrome-headless-shell"))
    exe = exe or (str(candidates[-1]) if candidates else None)
    if not exe:
        raise RuntimeError("Set CHARACTER_QA_BROWSER")

    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=exe, headless=True, args=["--disable-background-networking", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        receipt["browserVersion"] = browser.version
        try:
            page = await browser.new_page(viewport={"width": 1280, "height": 900}, device_scale_factor=1)
            page.on("pageerror", lambda error: receipt["pageErrors"].append(str(error)))
            page.on("request", lambda request: receipt["externalRequests"].append(request.url) if request.url.startswith(("http:", "https:")) else None)
            await page.goto(viewer.as_uri(), wait_until="load")
            await page.wait_for_function("() => window.__gsInspect?.ready || window.__gsInspect?.snapshot().error", timeout=120000)
            initial = await page.evaluate("window.__gsInspect.snapshot()")
            if not initial["ready"]:
                raise RuntimeError(initial["error"])
            await page.evaluate("() => {const s=document.querySelector('.stage');s.style.cssText='width:512px;height:512px;min-height:0';window.dispatchEvent(new Event('resize'))}")
            await page.wait_for_timeout(150)

            async def capture(name: str, setup: str) -> tuple[Path, dict]:
                await page.evaluate(setup)
                barrier = await page.evaluate("() => window.__gsInspect.captureFrame()")
                raw = await page.evaluate("document.querySelector('#canvas').toDataURL('image/png').split(',')[1]")
                path = out / f"{name}.png"
                path.write_bytes(base64.b64decode(raw))
                receipt["readbacks"].append({"name": name, "path": path.name, "sha256": sha(path), "barrier": barrier})
                return path, barrier

            original, original_barrier = await capture("body-original", "async()=>{await window.__gsInspect.setMode('original');window.__gsInspect.setPose('body_az000')}")
            zero_edge, _ = await capture("body-transparent-compositor-zero-edge", "async()=>{await window.__gsInspect.setMode('outline');await window.__gsInspect.setOutlineStrength(0);window.__gsInspect.setPose('body_az000')}")
            amount_zero, amount_barrier = await capture("body-light-amount-zero", "async()=>{await window.__gsInspect.setOutlineStrength(1);await window.__gsInspect.setMode('lighting');await window.__gsInspect.setLight({amount:0});window.__gsInspect.setPose('body_az000')}")
            canonical, canonical_barrier = await capture("hand-canonical", "async()=>{await window.__gsInspect.setLight({azimuth:-38,elevation:42,amount:.52});await window.__gsInspect.setMode('combined');window.__gsInspect.setPose('hand_right_oblique_top')}")
            opposite, opposite_barrier = await capture("hand-opposite", "async()=>{await window.__gsInspect.setLight({azimuth:142,elevation:-42,amount:.52});await window.__gsInspect.setMode('combined');window.__gsInspect.setPose('hand_right_oblique_top')}")
            restored, restored_barrier = await capture("body-original-restored-after-modes", "async()=>{await window.__gsInspect.setMode('original');window.__gsInspect.setPose('body_az000')}")

            receipt["comparisons"] = {
                "originalVersusExistingM010": diff(original, args.m010_body.resolve()),
                "transparentZeroEdgeVersusOpaqueOriginal": diff(zero_edge, original),
                "amountZeroVersusOpaqueOriginal": diff(amount_zero, original),
                "fixedHandOppositeLight": diff(canonical, opposite),
                "originalRestoredAfterModes": diff(restored, original),
            }
            (out / "technical-checkpoint.json").write_text(json.dumps({"viewerSha256": receipt["viewerSha256"], "comparisons": receipt["comparisons"], "readbacks": receipt["readbacks"]}, indent=2) + "\n")
            # Exercise valid overlapping changes. Superseded updates must resolve without page errors.
            await page.evaluate("async()=>{const slider=document.querySelector('#azimuth');slider.value='70';slider.dispatchEvent(new Event('input'));await Promise.all([window.__gsInspect.setMode('lighting'),window.__gsInspect.setMode('outline'),window.__gsInspect.setMode('combined'),window.__gsInspect.setLight({azimuth:-20}),window.__gsInspect.setLight({azimuth:20})])}")
            await page.wait_for_timeout(100)
            rapid = await page.evaluate("window.__gsInspect.snapshot()")
            receipt["rapidValidChanges"] = rapid
            await page.set_viewport_size({"width":1280,"height":900})
            await page.evaluate("() => {document.querySelector('.stage').style.cssText='';window.dispatchEvent(new Event('resize'))}")
            desktop = out / "desktop.png"
            await page.screenshot(path=str(desktop), full_page=True)
            receipt["ui"].append({"label":"desktop","screenshot":desktop.name,"sha256":sha(desktop),
                                  "overflow":await page.evaluate("document.documentElement.scrollWidth > innerWidth"),
                                  "referenceVisible":await page.locator("img[alt^='Original illustrated hero']").is_visible()})
            for label, viewport, mobile in (("portrait-touch", {"width":390,"height":844}, True),):
                q = await browser.new_page(viewport=viewport, device_scale_factor=1, has_touch=mobile, is_mobile=mobile)
                q.on("pageerror", lambda error: receipt["pageErrors"].append(str(error)))
                q.on("request", lambda request: receipt["externalRequests"].append(request.url) if request.url.startswith(("http:", "https:")) else None)
                await q.goto(viewer.as_uri(), wait_until="load", timeout=120000)
                await q.wait_for_function("() => window.__gsInspect?.ready || window.__gsInspect?.snapshot().error", timeout=120000)
                screenshot = out / f"{label}.png"
                await q.screenshot(path=str(screenshot), full_page=True)
                receipt["ui"].append({"label": label, "screenshot": screenshot.name, "sha256": sha(screenshot),
                                      "overflow": await q.evaluate("document.documentElement.scrollWidth > innerWidth"),
                                      "referenceVisible": await q.locator("img[alt^='Original illustrated hero']").is_visible()})
                await q.close()
            invariants = [x["barrier"]["snapshot"]["appearance"] for x in receipt["readbacks"]]
            baseline = receipt["comparisons"]["originalVersusExistingM010"]
            compositor = receipt["comparisons"]["transparentZeroEdgeVersusOpaqueOriginal"]
            amount = receipt["comparisons"]["amountZeroVersusOpaqueOriginal"]
            reversal = receipt["comparisons"]["fixedHandOppositeLight"]
            restored_diff = receipt["comparisons"]["originalRestoredAfterModes"]
            good = (not receipt["pageErrors"] and not receipt["externalRequests"] and len(receipt["readbacks"]) == 6
                    and baseline["meanAbsoluteChannelDifferenceRaw8"] <= .5
                    and compositor["meanAbsoluteChannelDifferenceRaw8"] <= .5
                    and amount["maximumAbsoluteChannelDifferenceRaw8"] == 0
                    and restored_diff["meanAbsoluteChannelDifferenceRaw8"] <= .5
                    and reversal["changedChannels"] > 100
                    and all(x["alphaUsable"] and x["geometryAlphaInvariant"] and x["generation"] == x["settledGeneration"] for x in invariants)
                    and amount_barrier["snapshot"]["appearance"]["lastChangedRgbBytes"] == 0
                    and restored_barrier["snapshot"]["appearance"]["lastChangedRgbBytes"] == 0
                    and canonical_barrier["appearanceGeneration"] != opposite_barrier["appearanceGeneration"]
                    and not rapid["appearance"]["pendingDebounce"] and rapid["appearance"]["generation"] == rapid["appearance"]["settledGeneration"]
                    and all(not x["overflow"] and x["referenceVisible"] for x in receipt["ui"]))
            receipt["status"] = "passed" if good else "failed"
        finally:
            await browser.close()
    receipt["completedAt"] = datetime.now(timezone.utc).isoformat()
    (out / "probe-receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
    if receipt["status"] != "passed":
        raise RuntimeError("M011 browser probe failed; receipt preserved")
    print(json.dumps({"status": receipt["status"], "readbacks": len(receipt["readbacks"]), "comparisons": receipt["comparisons"]}, indent=2))


if __name__ == "__main__":
    asyncio.run(main())
