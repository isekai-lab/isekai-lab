import asyncio, hashlib, json, os
from pathlib import Path
from playwright.async_api import async_playwright
import sys
gallery=Path(sys.argv[1]).resolve();out=gallery/'ui-qa-002'
if out.exists():raise RuntimeError('Refusing existing gallery QA path')
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
async def main():
 out.mkdir();r={'gallerySha256':sha(gallery/'comparison.html'),'errors':[],'externalRequests':[],'checks':[]};exe=os.environ.get('CHARACTER_QA_BROWSER') or str(sorted(Path.home().glob('Library/Caches/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-mac-arm64/chrome-headless-shell'))[-1])
 async with async_playwright() as p:
  b=await p.chromium.launch(executable_path=exe,headless=True,args=['--disable-background-networking','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
  try:
   for name,vp in [('desktop',{'width':1280,'height':900}),('portrait',{'width':390,'height':844})]:
    q=await b.new_page(viewport=vp,device_scale_factor=1);q.on('pageerror',lambda e:r['errors'].append(str(e)));q.on('request',lambda x:r['externalRequests'].append(x.url) if x.url.startswith(('http:','https:')) else None);await q.goto((gallery/'comparison.html').as_uri(),wait_until='load');a=q.locator('section').first.locator('article').first;await a.locator('[data-toggle]').click();toggle=await a.evaluate("x=>x.classList.contains('single')");await a.locator('img').first.click();opened=await q.locator('dialog').evaluate('x=>x.open');await q.locator('#close').click();closed=not await q.locator('dialog').evaluate('x=>x.open');shot=out/(name+'.png');await q.screenshot(path=str(shot));r['checks'].append({'name':name,'overflow':await q.evaluate('document.documentElement.scrollWidth>innerWidth'),'toggle':toggle,'opened':opened,'closed':closed,'screenshot':shot.name,'sha256':sha(shot)});await q.close()
  finally:await b.close()
 r['pass']=not r['errors'] and not r['externalRequests'] and all(not x['overflow'] and x['toggle'] and x['opened'] and x['closed'] for x in r['checks']);(out/'receipt.json').write_text(json.dumps(r,indent=2)+'\n');
 if not r['pass']:raise RuntimeError('gallery QA failed')
 print(json.dumps({'pass':True}))
asyncio.run(main())
