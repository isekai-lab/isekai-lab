"""Self-contained responsive comparison gallery."""
from __future__ import annotations
import base64
from io import BytesIO
from pathlib import Path
from PIL import Image

def data_uri(path: Path) -> str:
    return "data:image/png;base64," + base64.b64encode(path.read_bytes()).decode("ascii")

def write_gallery(path: Path, rows: list[dict]) -> None:
    cards=[]
    for row in rows:
        pairs=[("raw","Raw"),("teacher","Teacher"),("prediction","NN"),("comparison","Raw / Teacher / NN comparison")]
        if row.get("mask"): pairs.append(("mask","Validity mask"))
        images="".join(f'<figure><img src="{data_uri(row[key])}"><figcaption>{label}</figcaption></figure>' for key,label in pairs)
        cards.append(f'<section><h2>{row["id"]} · {row["azimuth"]}° · {row["split"]}</h2><div>{images}</div></section>')
    path.write_text('<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>GS NN inference</title><style>body{font:14px system-ui;margin:20px;color:#222}section{margin:24px 0}section>div{display:flex;flex-wrap:wrap;gap:12px}figure{margin:0}img{width:256px;max-width:90vw;display:block}figcaption{padding:5px 0}@media(max-width:560px){body{margin:12px}}</style><h1>Offline Raw / Teacher / NN gallery</h1><p>Static, precomputed NN outputs. Teacher images are audited targets, not geometry; validity masks limit S1 supervision.</p>'+''.join(cards),encoding='utf-8')
