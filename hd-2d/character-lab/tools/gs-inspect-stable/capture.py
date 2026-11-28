import argparse, asyncio, base64, hashlib, json, os
from datetime import datetime, timezone
from pathlib import Path
from PIL import Image
from playwright.async_api import async_playwright
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
async def main():
 p=argparse.ArgumentParser();p.add_argument('--viewer',type=Path,required=True);p.add_argument('--out-dir',type=Path,required=True);p.add_argument('--source-ply',type=Path,required=True);p.add_argument('--variant',choices=['baseline','candidate'],default='baseline');p.add_argument('--only',help='comma-separated frozen pose IDs for a short render-barrier probe');p.add_argument('--repeat',type=int,default=1,help='repeat every selected pose, preserving each raw framebuffer');p.add_argument('--order-prefix',help='capture traversal only; protocol values/order remain unchanged');a=p.parse_args(); viewer=a.viewer.resolve();out=a.out_dir.resolve()
 if out.exists(): raise RuntimeError(f'Refusing existing output path: {out}')
 protocol=json.loads((viewer.parent/'protocol.json').read_text()); build=json.loads((viewer.parent/'build-receipt.json').read_text()); selected=protocol['poses'] if not a.only else [next(p for p in protocol['poses'] if p['id']==x) for x in a.only.split(',')]; selected=([x for x in selected if x['id'].startswith(a.order_prefix)]+[x for x in selected if not x['id'].startswith(a.order_prefix)]) if a.order_prefix else selected; out.mkdir(parents=True)
 expected=build[a.variant];
 if not expected: raise RuntimeError(f'Viewer has no {a.variant} input')
 receipt={'tool':'gs-inspect','variant':a.variant,'startedAt':datetime.now(timezone.utc).isoformat(),'viewerSha256':sha(viewer),'protocol':protocol,'sourcePly':{'sha256':sha(a.source_ply.resolve()),'bytes':a.source_ply.stat().st_size,'matchesViewerVariant':sha(a.source_ply.resolve())==expected['sha256']},'captures':[],'pageErrors':[],'externalRequests':[],'uiChecks':[],'physicalPhoneTested':False}
 exe=os.environ.get('CHARACTER_QA_BROWSER'); candidates=sorted(Path.home().glob('Library/Caches/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-mac-arm64/chrome-headless-shell')); exe=exe or (str(candidates[-1]) if candidates else None)
 if not exe: raise RuntimeError('Set CHARACTER_QA_BROWSER')
 try:
  async with async_playwright() as p:
   b=await p.chromium.launch(executable_path=exe,headless=True,args=['--disable-background-networking','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']);receipt['browserVersion']=b.version
   try:
    page=await b.new_page(viewport={'width':1280,'height':900},device_scale_factor=1);page.on('pageerror',lambda e:receipt['pageErrors'].append(str(e)));page.on('request',lambda r:receipt['externalRequests'].append(r.url) if r.url.startswith(('http:','https:')) else None);await page.goto(viewer.as_uri(),wait_until='load');await page.wait_for_function('() => window.__gsInspect?.ready || window.__gsInspect?.snapshot().error',timeout=120000)
    if not (await page.evaluate('window.__gsInspect.snapshot()'))['ready']:raise RuntimeError('viewer not ready')
    await page.evaluate('(variant)=>window.__gsInspect.setVariant(variant)',a.variant)
    await page.evaluate("() => {let s=document.querySelector('.stage');s.style.cssText='width:512px;height:512px;min-height:0';window.dispatchEvent(new Event('resize'))}");await page.wait_for_timeout(150); canvas=page.locator('#canvas')
    for pose in selected:
     for repeat_index in range(1,a.repeat+1):
      await page.evaluate('(id)=>window.__gsInspect.setPose(id)',pose['id']);barrier=await page.evaluate('() => window.__gsInspect.captureFrame()');path=out/(pose['id']+('' if repeat_index==1 else f'-repeat{repeat_index}')+'.png'); raw=await page.evaluate("document.querySelector('#canvas').toDataURL('image/png').split(',')[1]");path.write_bytes(base64.b64decode(raw));snap=await page.evaluate('window.__gsInspect.snapshot()');receipt['captures'].append({'id':pose['id'],'repeatIndex':repeat_index,'purpose':pose['purpose'],'path':path.name,'sha256':sha(path),'pixelSize':list(Image.open(path).size),'barrier':barrier,'snapshot':snap,'canvasBox':await canvas.bounding_box()})
    await page.close()
    # Remove the capture-only 512 CSS override before checking the actual responsive page.
    for label,vp in [('desktop',{'width':1280,'height':900}),('portrait-touch',{'width':390,'height':844})]:
     q=await b.new_page(viewport=vp,device_scale_factor=1,has_touch=label=='portrait-touch',is_mobile=label=='portrait-touch');q.on('pageerror',lambda e:receipt['pageErrors'].append(str(e)));q.on('request',lambda r:receipt['externalRequests'].append(r.url) if r.url.startswith(('http:','https:')) else None);await q.goto(viewer.as_uri(),wait_until='load');await q.wait_for_function('() => window.__gsInspect?.ready || window.__gsInspect?.snapshot().error',timeout=120000); await q.screenshot(path=str(out/(label+'.png')),full_page=True);receipt['uiChecks'].append({'label':label,'overflow':await q.evaluate('document.documentElement.scrollWidth > innerWidth'),'screenshot':label+'.png'});await q.close()
   finally: await b.close()
 except Exception as e: receipt['pageErrors'].append('capture exception: '+str(e))
 receipt['completedAt']=datetime.now(timezone.utc).isoformat();(out/'capture-receipt.json').write_text(json.dumps(receipt,ensure_ascii=False,indent=2)+'\n')
 good=len(receipt['captures'])==len(selected)*a.repeat and not receipt['pageErrors'] and not receipt['externalRequests'] and receipt['sourcePly']['matchesViewerVariant'] and all(not x['overflow'] for x in receipt['uiChecks']) and all(x['barrier']['gpuComplete'] is True and x['barrier'].get('perCameraSortProven') is True and x['barrier']['sortRequestedId'] > x['barrier']['sortRequestBefore'] and x['barrier']['sortAppliedId'] == x['barrier']['sortRequestedId'] and x['barrier']['afterRenderFrames']>=2 and x['barrier']['snapshot']['pose']['id']==x['id'] and x['snapshot']['camera']['maxPositionError']<.0001 and x['snapshot']['camera']['forwardDotTarget']>.99999 and x['pixelSize']==[512,512] for x in receipt['captures'])
 if not good: raise RuntimeError('Inspection QA failed; receipt preserved')
 print(json.dumps({'captures':len(receipt['captures']),'pass':good}))
asyncio.run(main())
