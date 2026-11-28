#!/usr/bin/env python3
"""Bounded 8-frame browser/API probe for the final M013 viewer."""
import argparse, asyncio, base64, hashlib, json, os
from pathlib import Path
from playwright.async_api import async_playwright

def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest()

async def wait_ready(page):
    for _ in range(1200):
        if await page.evaluate("() => Boolean(window.__gsCompare?.ready)"): return
        await asyncio.sleep(.1)
    raise RuntimeError("viewer ready timeout")

async def main():
    p=argparse.ArgumentParser();p.add_argument("--viewer",type=Path,required=True);p.add_argument("--out-dir",type=Path,required=True);a=p.parse_args()
    viewer=a.viewer.resolve();out=a.out_dir.resolve();out.mkdir(parents=True)
    receipt={"status":"started","viewerSha256":sha(viewer),"captures":[],"ui":[],"pageErrors":[],"consoleErrors":[],"externalRequests":[],"interaction":{}}
    executable=os.environ.get("CHARACTER_QA_BROWSER");choices=sorted(Path.home().glob("Library/Caches/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-mac-arm64/chrome-headless-shell"));executable=executable or(str(choices[-1])if choices else None)
    cases=[*((v,"raw","body_az000") for v in ("original","flat-reconstruct","fixed-geometry-colorfit")),*((v,"gray","body_az000") for v in ("original","flat-reconstruct","fixed-geometry-colorfit")),("flat-reconstruct","raw","face_control_az+00_el+00"),("fixed-geometry-colorfit","raw","hand_right_front")]
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(headless=True,executable_path=executable,args=["--allow-file-access-from-files","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"])
        context=await browser.new_context(viewport={"width":1280,"height":900},device_scale_factor=1);page=await context.new_page()
        page.on("pageerror",lambda e:receipt["pageErrors"].append(str(e)));page.on("console",lambda m:receipt["consoleErrors"].append(m.text) if m.type=="error" else None);page.on("request",lambda r:receipt["externalRequests"].append(r.url) if not r.url.startswith(("file:","blob:","data:")) else None)
        await page.goto(viewer.as_uri(),timeout=120000);await wait_ready(page)
        await page.evaluate("() => {const s=document.querySelector('.stage');s.style.width='512px';s.style.height='512px';s.style.minHeight='512px';dispatchEvent(new Event('resize'))}");await asyncio.sleep(.2)
        canvas=page.locator("#canvas");box=await canvas.bounding_box();x,y=box["x"]+box["width"]*.5,box["y"]+box["height"]*.5
        await page.evaluate("() => __gsCompare.setPose('body_az000')");before=await page.evaluate("() => __gsCompare.snapshot()")
        await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+55,y+18,steps=4);await page.mouse.up();after_drag=await page.evaluate("() => __gsCompare.snapshot()")
        await page.mouse.wheel(0,70);after_wheel=await page.evaluate("() => __gsCompare.snapshot()")
        cdp=await context.new_cdp_session(page)
        await cdp.send("Input.dispatchTouchEvent",{"type":"touchStart","touchPoints":[{"x":x-30,"y":y},{"x":x+30,"y":y}]});await cdp.send("Input.dispatchTouchEvent",{"type":"touchMove","touchPoints":[{"x":x-50,"y":y},{"x":x+50,"y":y}]});await cdp.send("Input.dispatchTouchEvent",{"type":"touchEnd","touchPoints":[]});after_pinch=await page.evaluate("() => __gsCompare.snapshot()")
        receipt["interaction"]={"before":before,"afterDrag":after_drag,"afterWheel":after_wheel,"afterPinch":after_pinch}
        for index,(variant,mode,pose) in enumerate(cases,1):
            barrier=await page.evaluate("async x => {__gsCompare.setVariant(x.variant);__gsCompare.setMode(x.mode);__gsCompare.setPose(x.pose);return __gsCompare.captureFrame()}",{"variant":variant,"mode":mode,"pose":pose})
            encoded=await page.evaluate("() => document.querySelector('#canvas').toDataURL('image/png').split(',')[1]");path=out/f"{index:02d}-{variant}-{mode}-{pose}.png";path.write_bytes(base64.b64decode(encoded));receipt["captures"].append({"index":index,"variant":variant,"mode":mode,"pose":pose,"path":path.name,"sha256":sha(path),"barrier":barrier})
        desktop=out/"ui-desktop.png";await page.screenshot(path=str(desktop),full_page=True);receipt["ui"].append({"viewport":[1280,900],"path":desktop.name,"sha256":sha(desktop),"scrollWidth":await page.evaluate("() => document.documentElement.scrollWidth"),"clientWidth":await page.evaluate("() => document.documentElement.clientWidth")})
        await page.close();await context.close()
        mobile=await browser.new_context(viewport={"width":390,"height":844},device_scale_factor=1);mp=await mobile.new_page();mp.on("pageerror",lambda e:receipt["pageErrors"].append(str(e)));mp.on("console",lambda m:receipt["consoleErrors"].append(m.text) if m.type=="error" else None);mp.on("request",lambda r:receipt["externalRequests"].append(r.url) if not r.url.startswith(("file:","blob:","data:")) else None)
        await mp.goto(viewer.as_uri(),timeout=120000);await wait_ready(mp);mobile_png=out/"ui-mobile-390.png";await mp.screenshot(path=str(mobile_png),full_page=True);receipt["ui"].append({"viewport":[390,844],"path":mobile_png.name,"sha256":sha(mobile_png),"scrollWidth":await mp.evaluate("() => document.documentElement.scrollWidth"),"clientWidth":await mp.evaluate("() => document.documentElement.clientWidth")});await mp.close();await mobile.close();await browser.close()
    i=receipt["interaction"];drag=max(abs(x-y) for x,y in zip(i["before"]["camera"]["actual"],i["afterDrag"]["camera"]["actual"]));wheel=abs(i["afterDrag"]["orbit"]["radius"]-i["afterWheel"]["orbit"]["radius"]);pinch=abs(i["afterWheel"]["orbit"]["radius"]-i["afterPinch"]["orbit"]["radius"])
    barriers=all(c["barrier"]["currentCameraSortProven"]and c["barrier"]["postExtraFrameRecheck"]and c["barrier"]["sortAppliedId"]==c["barrier"]["sortRequestedId"]>c["barrier"]["sortRequestBefore"]and c["barrier"]["idle"]and not c["barrier"]["sortIsDirty"]and not c["barrier"]["forcedSortPending"]and c["barrier"]["enabledWholeModelsBefore"]==c["barrier"]["enabledWholeModelsAfter"]and len(c["barrier"]["enabledWholeModelsAfter"])==1 and c["barrier"]["snapshot"]["camera"]["forwardDotTarget"]>.99999 for c in receipt["captures"])
    good=len(receipt["captures"])==8 and not receipt["pageErrors"]and not receipt["consoleErrors"]and not receipt["externalRequests"]and barriers and drag>.01 and wheel>.01 and pinch>.01 and all(x["scrollWidth"]<=x["clientWidth"] for x in receipt["ui"])
    receipt["derivedChecks"]={"strictActiveSort":barriers,"dragPositionDelta":drag,"wheelRadiusDelta":wheel,"pinchRadiusDelta":pinch,"technicalFrames":len(receipt["captures"]),"technicalFrameBudget":16,"remainingFrameBudget":8};receipt["status"]="passed"if good else"failed";(out/"probe-receipt.json").write_text(json.dumps(receipt,indent=2)+"\n");print(json.dumps({"status":receipt["status"],"captures":len(receipt["captures"]),"checks":receipt["derivedChecks"]}));raise SystemExit(0 if good else 1)

if __name__=="__main__":asyncio.run(main())
