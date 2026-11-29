"""Run and record one public example from the official LGM Space."""

import argparse
import hashlib
import json
from pathlib import Path
import urllib.parse

import requests


SPACE = "https://ashawkey-lgm.hf.space"
REPO = "https://huggingface.co/spaces/ashawkey/LGM"
EXAMPLES = ("boy.jpg", "cat_statue.jpg", "frog_sweater.jpg", "bird.jpg", "anya_rgba.png")
UPSTREAM_REVISION = "fe8d12cff8c827df7bb77a3c8e8b37408cb6fe4c"


def save_response(response, destination):
    response.raise_for_status()
    digest = hashlib.sha256()
    with destination.open("xb") as handle:
        for block in response.iter_content(1024 * 1024):
            digest.update(block)
            handle.write(block)
    return {"sha256": digest.hexdigest(), "bytes": destination.stat().st_size,
            "content_type": response.headers.get("content-type")}


def result(session, url, destination):
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme != "https" or parsed.netloc != urllib.parse.urlparse(SPACE).netloc:
        raise ValueError(f"Unexpected output host {parsed.netloc}")
    with session.get(url, timeout=(15, 65), stream=True) as response:
        return save_response(response, destination)


def run(example, output):
    output.mkdir(parents=True, exist_ok=False)
    with requests.Session() as session:
        meta = session.get("https://huggingface.co/api/spaces/ashawkey/LGM", timeout=25)
        meta.raise_for_status()
        revision = meta.json()["sha"]
        config = session.get(f"{SPACE}/config", timeout=25)
        config.raise_for_status()
        if not any(x.get("api_name") == "process" for x in config.json()["dependencies"]):
            raise RuntimeError("The public example endpoint has changed")
        suffix = Path(example).suffix
        source = (f"https://raw.githubusercontent.com/3DTopia/LGM/{UPSTREAM_REVISION}/data_test/{example}"
                  if suffix == ".png" else f"{REPO}/resolve/{revision}/data_test/{example}")
        input_file = output / f"source{suffix}"
        content_type = {".jpg": "image/jpeg", ".png": "image/png"}[suffix]
        with session.get(source, timeout=25, stream=True) as response:
            input_receipt = save_response(response, input_file)
        with input_file.open("rb") as handle:
            upload = session.post(f"{SPACE}/gradio_api/upload",
                                  files={"files": (example, handle, content_type)}, timeout=30)
        upload.raise_for_status()
        uploaded = upload.json()[0]
        # Example settings are the defaults of process(), used by gr.Examples.
        settings = ["", "", 0, 30, 42]
        file_data = {"path": uploaded, "orig_name": example,
                     "meta": {"_type": "gradio.FileData"}}
        api = f"{SPACE}/gradio_api/call/process"
        event = session.post(api, json={"data": [file_data, *settings]}, timeout=30)
        event.raise_for_status()
        event_id = event.json()["event_id"]
        print(f"{example}: submitted {event_id}", flush=True)
        response = session.get(f"{api}/{event_id}", timeout=(20, 55), stream=True)
        response.raise_for_status()
        value = None
        with response, (output / "events.log").open("x") as log:
            status = ""
            for raw_line in response.iter_lines(decode_unicode=True):
                line = raw_line or ""
                log.write(line + "\n")
                log.flush()
                if line.startswith("event:"):
                    status = line.removeprefix("event:").strip()
                if line.startswith("data:") and status in {"complete", "error"}:
                    value = json.loads(line.removeprefix("data:"))
                    if status == "error":
                        raise RuntimeError(f"Official example failed: {value}")
                    break
        if not isinstance(value, list) or len(value) != 3:
            raise RuntimeError("Official example returned no complete output")
        saved = {}
        for name, entry in (("view-grid", value[0]), ("official-orbit", value[1]["video"]),
                            ("official", value[2])):
            suffix = Path(entry.get("orig_name") or entry["path"]).suffix.lower()
            destination = output / f"{name}{suffix}"
            saved[destination.name] = result(session, entry["url"], destination)
        receipt = {"space_revision": revision, "gradio_version": config.json()["version"],
                   "source_url": source, "source": input_receipt,
                   "prompt": "", "negative_prompt": "", "elevation_degrees": 0,
                   "diffusion_steps": 30, "seed": 42, "files": saved}
        (output / "official-receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
        print(json.dumps(receipt, ensure_ascii=False))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("example", choices=EXAMPLES)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    run(args.example, args.output)
