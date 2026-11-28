"""Compose mask projections with the non-registered source style sheet and legend."""
from __future__ import annotations
import argparse, json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from generate_fields import MATERIALS
ROOT=Path(__file__).resolve().parents[4]
STYLE=ROOT/"hd-2d/character-lab/work/shared-art/master-001/candidate-002/hero-tpose-views-v2.png"
def fit(path,size):
 im=Image.open(path).convert('RGB');im.thumbnail(size,Image.Resampling.LANCZOS);return im
def main():
 ap=argparse.ArgumentParser();ap.add_argument('--implementation',type=Path,required=True);a=ap.parse_args();root=a.implementation.resolve();receipt=json.loads((root/'mask-normal-receipt.json').read_text());font=ImageFont.load_default();canvas=Image.new('RGB',(1400,2050),(239,234,224));d=ImageDraw.Draw(canvas)
 d.text((30,20),'M012 MASK GATE — source is style/context only, not registered pixel truth',fill=(35,29,35),font=font)
 style=fit(STYLE,(1340,510));canvas.paste(style,((1400-style.width)//2,48));y=48+style.height+25
 for x,name in ((30,'whole-front.png'),(710,'whole-back.png')):
  im=fit(root/'mask-diagnostics'/name,(650,650));canvas.paste(im,(x,y))
 y+=675
 for x,name in ((30,'close-face-front.png'),(470,'close-left-wrist-front.png'),(910,'close-right-wrist-front.png')):
  im=fit(root/'mask-diagnostics'/name,(420,420));canvas.paste(im,(x,y))
 y+=445;d.text((30,y),'Legend (black center dots = protected semantic/detail rows)',fill=(35,29,35),font=font);y+=26
 for idx,(key,(name,color)) in enumerate(MATERIALS.items()):
  col=idx%3;row=idx//3;x=30+col*450;yy=y+row*42;d.rectangle((x,yy,x+28,yy+28),fill=color,outline=(30,25,30));count=receipt['materialStats'][name]['sourceRgb8']['count'];d.text((x+38,yy+7),f'{key}: {name} — {count} rows',fill=(35,29,35),font=font)
 y+=5*42+12;d.text((30,y),'Masks are heuristic. Unknown/protected rows are not silently treated as cloth or skin.',fill=(35,29,35),font=font)
 canvas.save(root/'mask-review-sheet.png');print(root/'mask-review-sheet.png')
if __name__=='__main__':main()
