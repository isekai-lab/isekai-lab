"""Capture the immutable fixed GS orbit protocol from a locally-built HTML viewer."""
import argparse, asyncio, base64, hashlib, json, os
from datetime import datetime, timezone
from pathlib import Path
from playwright.async_api import async_playwright

def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest()
def data_url(path): return "data:image/png;base64," + base64.b64encode(path.read_bytes()).decode("ascii")

async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--viewer", required=True, type=Path)
    parser.add_argument("--out-dir", required=True, type=Path)
    parser.add_argument("--source-ply", required=True, type=Path)
    args = parser.parse_args()
    viewer, output, source_ply = args.viewer.resolve(), args.out_dir.resolve(), args.source_ply.resolve()
    if output.exists(): raise RuntimeError(f"Refusing to overwrite existing capture path: {output}")
    protocol = json.loads((viewer.parent / "protocol.json").read_text())
    output.mkdir(parents=True)
    build_receipt = json.loads((viewer.parent / "build-receipt.json").read_text())
    source_hash = sha(source_ply)
    receipt = {"tool":"gs-orbit", "startedAt":datetime.now(timezone.utc).isoformat(), "viewer":viewer.name, "viewerSha256":sha(viewer), "protocol":protocol, "captures":[], "uiChecks":[], "errors":[], "externalRequests":[], "sourcePly": {"path":source_ply.name, "sha256":source_hash, "bytes":source_ply.stat().st_size, "unchangedFromBuiltBaseline":source_hash == build_receipt["baseline"]["sha256"]}, "physicalPhoneTested":False}
    executable = os.environ.get("CHARACTER_QA_BROWSER")
    if not executable:
        candidates = sorted(Path.home().glob("Library/Caches/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-mac-arm64/chrome-headless-shell"))
        if not candidates: raise RuntimeError("Set CHARACTER_QA_BROWSER to installed Chromium")
        executable = str(candidates[-1])
    try:
      async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=executable, headless=True, args=["--disable-background-networking", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        receipt["browserVersion"] = browser.version
        try:
            page = await browser.new_page(viewport={"width":1280,"height":900}, device_scale_factor=1)
            page.on("pageerror", lambda error: receipt["errors"].append(str(error)))
            page.on("request", lambda request: receipt["externalRequests"].append(request.url) if request.url.startswith(("http:", "https:")) else None)
            await page.goto(viewer.as_uri(), wait_until="load")
            await page.wait_for_function("() => window.__gsOrbit?.ready || window.__gsOrbit?.snapshot().error", timeout=120000)
            initial = await page.evaluate("window.__gsOrbit.snapshot()")
            if not initial["ready"]: raise RuntimeError(initial)
            await page.evaluate("() => { const stage=document.querySelector('.stage'); stage.style.cssText='width:384px;height:384px;min-height:0'; window.dispatchEvent(new Event('resize')); }")
            await page.wait_for_timeout(150)
            canvas = page.locator("#canvas")
            for pose in protocol["poses"]:
                await page.evaluate("id => window.__gsOrbit.setPose(id)", pose["id"])
                await page.evaluate("() => new Promise(requestAnimationFrame)")
                await page.wait_for_timeout(500)
                image = output / f"{pose['id']}.png"
                # Export the actual framebuffer, excluding DOM labels and CSS rounded corners.
                encoded = await canvas.evaluate("canvas => canvas.toDataURL('image/png')")
                image.write_bytes(base64.b64decode(encoded.split(",", 1)[1]))
                snapshot = await page.evaluate("window.__gsOrbit.snapshot()")
                receipt["captures"].append({"id":pose["id"], "role":pose["role"], "path":image.name, "sha256":sha(image), "bytes":image.stat().st_size, "snapshot":snapshot, "canvasBox":await canvas.bounding_box()})
            await page.evaluate("() => { document.querySelector('.stage').removeAttribute('style'); window.dispatchEvent(new Event('resize')); }")
            for name, viewport in [("desktop-ui", {"width":1280,"height":900}), ("portrait-ui", {"width":390,"height":844})]:
                await page.set_viewport_size(viewport)
                await page.wait_for_timeout(250)
                path = output / f"{name}.png"
                await page.screenshot(path=str(path), full_page=True)
                receipt["uiChecks"].append({"path":path.name, "viewport":viewport, "sha256":sha(path), "horizontalOverflow":await page.evaluate("document.documentElement.scrollWidth > innerWidth")})
            await page.close()
        finally:
            await browser.close()
    except Exception as exc:
        receipt["errors"].append(f"capture exception: {exc}")
    finally:
        receipt["completedAt"] = datetime.now(timezone.utc).isoformat()
        (output / "capture-receipt.json").write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + "\n")
    receipt_path = output / "capture-receipt.json"
    if len(receipt["captures"]) != 40 or receipt["errors"] or receipt["externalRequests"] or not receipt["sourcePly"]["unchangedFromBuiltBaseline"] or any(check["horizontalOverflow"] for check in receipt["uiChecks"]) or any(round(c["canvasBox"]["width"]) != 384 or round(c["canvasBox"]["height"]) != 384 or c["snapshot"]["camera"]["maxPositionError"] >= 0.0001 for c in receipt["captures"]):
        raise RuntimeError(f"Capture QA failed; preserved evidence in {receipt_path}")
    cards = "".join(f'<figure data-role="{c["role"]}"><img src="{data_url(output / c["path"])}"><figcaption>{c["id"]} · {c["role"]}<br>cam {", ".join(f"{v:.4f}" for v in c["snapshot"]["camera"]["actual"])}</figcaption></figure>' for c in receipt["captures"])
    (output / "contact-sheet.html").write_text(f'<!doctype html><meta charset="utf-8"><title>GS orbit contact sheet</title><style>body{{font:13px system-ui;background:#20252d;color:#eee;margin:16px}}main{{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:10px}}figure{{margin:0;padding:7px;background:#303946;border-radius:6px}}img{{width:100%;image-rendering:auto;background:#d6d1c5}}figcaption{{padding-top:4px;font-size:11px}}[data-role="new-reference-candidate"]{{outline:2px solid #e7b85d}}</style><h1>GS fixed spherical orbit — 40 real Babylon canvas captures</h1><p>Each image embeds its full-resolution capture. Highlight: proposed new reference slot only; no art-adoption claim.</p><main>{cards}</main>')
    print(json.dumps({"captures":len(receipt["captures"]), "receipt":str(receipt_path), "errors":receipt["errors"], "externalRequests":receipt["externalRequests"]}))

asyncio.run(main())
