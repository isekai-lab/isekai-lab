"""Run the official Idol demo on the already public LGM illustration."""

import argparse
import hashlib
import json
from pathlib import Path
import sys

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "lgm-public-repro-001"))
from fetch_official import save_response

SPACE = "https://speridlabs-idol.hf.space"
SOURCE = ("https://raw.githubusercontent.com/3DTopia/LGM/"
          "fe8d12cff8c827df7bb77a3c8e8b37408cb6fe4c/data_test/anya_rgba.png")


def run(output):
    output.mkdir(parents=True, exist_ok=False)
    with requests.Session() as session:
        revision = session.get("https://huggingface.co/api/spaces/speridlabs/idol", timeout=20)
        revision.raise_for_status()
        with session.get(SOURCE, timeout=20, stream=True) as response:
            source = save_response(response, output / "source.png")
        upload_path = f"{SPACE}/gradio_api/upload"
        with (output / "source.png").open("rb") as handle:
            upload = session.post(upload_path, files={"files": ("anya_rgba.png", handle, "image/png")}, timeout=30)
        upload.raise_for_status()
        file_data = {"path": upload.json()[0], "orig_name": "anya_rgba.png",
                     "meta": {"_type": "gradio.FileData"}}
        params = ["Synthetic", 10, 3., 3., 42, False, "65,536"]
        api = f"{SPACE}/gradio_api/call/run"
        request = session.post(api, json={"data": [file_data, *params]}, timeout=30)
        request.raise_for_status()
        event_id = request.json()["event_id"]
        print(f"Public Idol control submitted: {event_id}", flush=True)
        items = None
        with session.get(f"{api}/{event_id}", timeout=(20, 60), stream=True) as response, (
            output / "events.log"
        ).open("x") as log:
            response.raise_for_status()
            kind = ""
            for line in response.iter_lines(decode_unicode=True):
                log.write(line + "\n")
                log.flush()
                if line.startswith("event:"):
                    kind = line.split(":", 1)[1].strip()
                if line.startswith("data:") and kind in {"complete", "error"}:
                    items = json.loads(line.split(":", 1)[1])
                    if kind == "error":
                        raise RuntimeError(f"Official Idol demo: {items}")
                    break
        if not items or not isinstance(items[0], dict):
            raise ValueError("The demo returned no PLY")
        url = items[0]["url"]
        if not url.startswith(SPACE + "/"):
            raise ValueError("The returned PLY URL points outside the public demo")
        with session.get(url, timeout=30, stream=True) as response:
            artifact = save_response(response, output / "idol-public.ply")
        record = {"source_url": SOURCE, "source": source, "official_space": SPACE,
                  "space_revision": revision.json()["sha"], "steps": 10, "seed": 42,
                  "num_gaussians": 65536, "mode": "Synthetic",
                  "cfg": 3., "time_shift": 3., "ply": artifact}
        (output / "receipt.json").write_text(json.dumps(record, indent=2) + "\n")
        print(json.dumps(record))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    run(parser.parse_args().output)
