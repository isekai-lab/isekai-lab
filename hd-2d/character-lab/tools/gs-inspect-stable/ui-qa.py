import argparse, asyncio, hashlib, json, os
from pathlib import Path
from playwright.async_api import async_playwright
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
async def main():
 p=argparse.ArgumentParser();p.add_argument('--viewer',type=Path,required=True);p.add_argument('--out-dir',type=Path,required=True);a=p.parse_args();out=a.out_dir.resolve()
 if out.exists():raise RuntimeError('Refusing existing output path')
 out.mkdir(parents=True); r={'viewerSha256':sha(a.viewer),'checks':[],'pageErrors':[],'externalRequests':[]}
 exe=os.environ.get('CHARACTER_QA_BROWSER') or str(sorted(Path.home().glob('Library/Caches/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-mac-arm64/chrome-headless-shell'))[-1])
 async with async_playwright() as p:
  b=await p.chromium.launch(executable_path=exe,headless=True,args=['--disable-background-networking','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
  try:
   for label,vp in [('desktop',{'width':1280,'height':900}),('portrait-touch',{'width':390,'height':844})]:
    q=await b.new_page(viewport=vp,device_scale_factor=1,has_touch=label=='portrait-touch',is_mobile=label=='portrait-touch');q.on('pageerror',lambda e:r['pageErrors'].append(str(e)));q.on('request',lambda x:r['externalRequests'].append(x.url) if x.url.startswith(('http:','https:')) else None);await q.goto(a.viewer.resolve().as_uri(),wait_until='load');await q.wait_for_function('() => window.__gsInspect?.ready || window.__gsInspect?.snapshot().error',timeout=120000);await q.evaluate("() => {window.__gsInspect.setVariant('baseline');window.__gsInspect.setPose('body_top_90')}");base=await q.evaluate('window.__gsInspect.snapshot()');await q.screenshot(path=str(out/(label+'.png')),full_page=True);r['checks'].append({'label':label,'overflow':await q.evaluate('document.documentElement.scrollWidth > innerWidth'),'snapshot':base,'screenshot':label+'.png'});await q.close()
  finally:await b.close()
 r['pass']=not r['pageErrors'] and not r['externalRequests'] and all(not x['overflow'] and x['snapshot']['camera']['forwardDotTarget']>.99999 for x in r['checks']);(out/'receipt.json').write_text(json.dumps(r,indent=2)+'\n');
 if not r['pass']:raise RuntimeError('UI QA failed; receipt preserved')
 print(json.dumps({'pass':True}))
asyncio.run(main())
