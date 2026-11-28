#!/usr/bin/env python3
"""Build a human-readable report after an independent blind evaluation."""
from __future__ import annotations

import argparse
import html
import json
from pathlib import Path
import subprocess
import sys
from typing import Any

LABELS = {"villager": "村人", "hero": "勇者", "red-dragon": "レッドドラゴン"}
CRITERIA = {"appeal": "魅力", "octopathReferenceCloseness": "目標への近さ",
            "characterMonsterPersonality": "個性", "smallScaleAppeal": "小表示の魅力"}


def load_json(path: Path, default: Any = None) -> Any:
    return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else default


def relative_image(run: dict[str, Any], case: dict[str, Any], version: str, key: str) -> str:
    """Return a declared relative image path, falling back to the legacy layout."""
    for source in (case.get("imageRelativePaths"), case.get("images"), run.get("imageRelativePaths"), run.get("images")):
        if not isinstance(source, dict):
            continue
        value = source.get(version)
        if isinstance(value, str):
            return value
        if isinstance(value, dict) and isinstance(value.get(key), str):
            return value[key]
    return f"{version}/{key}.png"


def score_by_version(case: dict[str, Any], mapping: dict[str, Any]) -> dict[str, dict[str, Any]]:
    direct = case.get("scoreByVersion") or case.get("scoresByVersion")
    if isinstance(direct, dict):
        return direct
    result = {}
    for label, data in case.get("candidates", {}).items():
        version = mapping.get(case["id"], {}).get(label, label)
        if isinstance(data, dict):
            result[version] = data.get("scores", data)
    return result


def preferred_version(case: dict[str, Any], mapping: dict[str, Any]) -> str:
    preferred = case.get("preferredCandidateVersion") or case.get("overallPreferred") or "notEvaluated"
    if preferred in ("tie", "notEvaluated", "mixed", "unchanged", "improved", "regressed"):
        return str(preferred)
    return str(mapping.get(case["id"], {}).get(preferred, preferred))


def link_if_exists(root: Path, relative: str, label: str) -> str:
    return f'<a href="{html.escape(relative)}">{html.escape(label)}</a>' if (root / relative).is_file() else ""


def observation_text(case: dict[str, Any], parent_case: Any, parent: dict[str, Any], evaluation: dict[str, Any]) -> str:
    if isinstance(parent_case, dict) and parent_case.get("worldCohesion"):
        return str(parent_case["worldCohesion"])
    if parent.get("worldCohesion"):
        return str(parent["worldCohesion"])
    for name in ("worldCohesion", "worldCohesionObservation"):
        value = case.get(name)
        if isinstance(value, dict):
            return str(value.get("comment") or value.get("evidence") or "")
        if value:
            return str(value)
    for name in ("worldCohesion", "worldCohesionObservation"):
        value = evaluation.get(name)
        if isinstance(value, dict):
            return str(value.get("comment") or value.get("evidence") or "")
        if value:
            return str(value)
    return ""


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run-root", type=Path, default=Path(__file__).resolve().parents[1] / "runs/loop-01")
    args = parser.parse_args()
    root = args.run_root
    run = load_json(root / "run.json", {})
    evaluation = load_json(root / "evaluation-blind.json", {"cases": []})
    reported_cases = evaluation.get("cases", [])
    ids = [case.get("id") for case in reported_cases if isinstance(case, dict)]
    if len(ids) != len(LABELS) or set(ids) != set(LABELS):
        raise ValueError("A completed independent evaluation of all three cases is required")
    mapping = load_json(root / "review/blind-map.json", {})
    parent = load_json(root / "parent-review.json", {})
    versions = run.get("comparisonVersions", ["v1", "v2"])
    if not isinstance(versions, list) or not versions:
        raise ValueError("comparisonVersions must be a non-empty list")
    labels = {version: (run.get("versionLabels", {}).get(version) or
                        ("初版" if version == "v1" else "改訂版" if version == "v2" else version)) for version in versions}
    decisions, sections = [], []
    for case in evaluation.get("cases", []):
        key = case["id"]
        scores = score_by_version(case, mapping)
        preferred = preferred_version(case, mapping)
        parent_case = parent.get("cases", {}).get(key) if isinstance(parent.get("cases"), dict) else None
        reason = parent_case if isinstance(parent_case, str) else case.get("reason", "")
        decision = {"id": key, "preferredCandidateVersion": preferred, "blindPreference": case.get("overallPreferred"),
                    "reason": case.get("reason", ""), "scoresByVersion": scores, "nextChanges": case.get("nextChanges", [])}
        if case.get("pairwiseImprovementDecision") is not None:
            decision["pairwiseImprovementDecision"] = case["pairwiseImprovementDecision"]
        decisions.append(decision)
        figures = "".join(
            f'<figure><figcaption>{html.escape(str(version))} — {html.escape(str(labels[version]))}</figcaption>'
            f'<a href="{html.escape(relative_image(run, case, version, key))}"><img src="{html.escape(relative_image(run, case, version, key))}" alt="{html.escape(LABELS.get(key, key))} {html.escape(str(version))}"></a></figure>'
            for version in versions if (root / relative_image(run, case, version, key)).is_file())
        rows = []
        for criterion, title in CRITERIA.items():
            values = []
            for version in versions:
                entry = scores.get(version, {}).get(criterion, {})
                values.append(html.escape(str(entry.get("value", "notEvaluated")) if isinstance(entry, dict) else str(entry)))
            rows.append(f'<tr><th>{title}</th>{"".join(f"<td>{value}</td>" for value in values)}</tr>')
        columns = "".join(f'<th>{html.escape(str(version))} — {html.escape(str(labels[version]))}</th>' for version in versions)
        extras = []
        cohesion = observation_text(case, parent_case, parent, evaluation)
        if cohesion:
            extras.append(f'<p><strong>世界観のまとまり（得点外）:</strong> {html.escape(cohesion)}</p>')
        if case.get("humanProportion"):
            extras.append(f'<p><strong>人物比率（得点外）:</strong> {html.escape(str(case["humanProportion"]))}</p>')
        packet_link = link_if_exists(root, f"review/packets/pairs/{key}.png", "評価者が見たA/B比較画像")
        sections.append(f'<section><h2>{html.escape(LABELS.get(key, key))} <small>独立評価の選好: {html.escape(preferred)}</small></h2>'
                        f'<div class="art">{figures}</div><table><thead><tr><th>0–4 / エージェント評価</th>{columns}</tr></thead>'
                        f'<tbody>{"".join(rows)}</tbody></table><p>{html.escape(str(reason))}</p>{"".join(extras)}<p>{packet_link}</p></section>')
    base = run.get("referenceBase", run.get("humanBase"))
    base = base.get("path") if isinstance(base, dict) else base
    base_entries = []
    for entry in run.get("baseRevisionImages", []):
        if isinstance(entry, str):
            base_entries.append((entry, Path(entry).name))
        elif isinstance(entry, dict) and isinstance(entry.get("path"), str):
            base_entries.append((entry["path"], str(entry.get("label", Path(entry["path"]).name))))
    if not base_entries and isinstance(base, str):
        base_entries.append((base, Path(base).name))
    base_figures = "".join(f'<figure><figcaption>共有素体 — {html.escape(label)}</figcaption><a href="{html.escape(path)}"><img src="{html.escape(path)}" alt="共有素体"></a></figure>'
                           for path, label in base_entries if (root / path).is_file())
    base_section = f'<section><h2>共有素体</h2><div class="art">{base_figures}</div></section>' if base_figures else ""
    generation_summary = run.get("generationSummaryJa")
    if not generation_summary:
        generated = run.get("generatedImages", run.get("imagesGenerated", 6))
        calls = run.get("generationCalls", generated)
        generation_summary = f'村人・勇者・レッドドラゴンを各版1枚、合計{generated}枚制作。生成呼び出しは{calls}回で、選別・再試行・後処理は行っていません。'
    snapshot_links = []
    snapshots = run.get("skillSnapshots")
    if isinstance(snapshots, list):
        for snapshot in snapshots:
            if isinstance(snapshot, dict) and isinstance(snapshot.get("path"), str):
                link = link_if_exists(root, snapshot["path"], str(snapshot.get("label", snapshot["path"])))
                if link:
                    snapshot_links.append(link)
    else:
        for relative, label in (("art-skill-v1.md", "制作skill v1"), ("art-skill-v2.md", "制作skill v2"), ("judge-skill-v1.md", "固定した評価skill")):
            link = link_if_exists(root, relative, label)
            if link:
                snapshot_links.append(link)
    for relative, label in (("framework-review.json", "親による仕組みの改善記録"), ("verification.json", "検証記録")):
        link = link_if_exists(root, relative, label)
        if link:
            snapshot_links.append(link)
    cohesion_link = (link_if_exists(root, "review/packets/cohesion.png", "共通比較の世界観確認画像")
                     or link_if_exists(root, "review/packets/pairs/cohesion.png", "共通比較の世界観確認画像"))
    summary = {"runId": run.get("runId", root.name), "status": run.get("status", "completed-exploratory-loop"),
               "generatedImages": run.get("generatedImages", run.get("imagesGenerated")), "generationCalls": run.get("generationCalls"),
               "samplesPerCasePerVersion": run.get("samplesPerCasePerVersion", run.get("samplesPerOutput")), "decisions": decisions,
               "judge": "independent-agent; not user preference",
               "promotion": "Candidate-level recommendations only; do not total scores across changed skills or benchmarks.", "octopathSuperiority": "not established"}
    (root / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    title = "キャラクター美術 RSI 初回結果" if root.name == "loop-01" else f"キャラクター美術 RSI {html.escape(root.name)} 結果"
    content = ('<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
               f'<title>{title}</title><style>body{{margin:0;background:#151922;color:#eee9df;font:16px/1.7 system-ui,sans-serif}}main{{max-width:1040px;margin:auto;padding:32px 20px}}h1{{font-size:28px}}h2{{font-size:24px}}small{{display:block;font-size:15px;color:#c9b78e}}section{{border-top:1px solid #4e5260;margin-top:32px;padding-top:20px}}.art{{display:flex;gap:20px;flex-wrap:wrap}}figure{{margin:0;flex:1;min-width:220px}}figcaption{{padding:8px 0;color:#ddc38a}}img{{width:100%;height:420px;object-fit:contain;background:#242731}}a{{color:#b9dce6}}table{{border-collapse:collapse;width:100%;margin-top:16px}}th,td{{border-bottom:1px solid #414652;padding:8px;text-align:left}}td{{width:12%}}@media(max-width:600px){{img{{height:260px}}.art{{gap:8px}}main{{padding:20px 12px}}}}</style><main>'
               f'<h1>{title}</h1><p>{html.escape(str(run.get("dateJst", "")))} JST。独立した盲検比較の記録です。</p><p>{html.escape(str(generation_summary))}</p>'
               '<p>数値はエージェントの主観評価です。異なるskillまたは基準で得た得点を直接通算せず、今回の作例の比較として読みます。安定した改善、再現性、またはOctopathを超えたことを証明するものではありません。</p>'
               + (f'<p><strong>{html.escape(str(parent["conclusion"]))}</strong></p>' if parent.get("conclusion") else '') + base_section + ''.join(sections) + '<section><h2>残る研究課題</h2>'
               + (f'<p>{html.escape(str(parent["nextExperiment"]))}</p>' if parent.get("nextExperiment") else '')
               + (f'<p>{" · ".join(snapshot_links + ([cohesion_link] if cohesion_link else []))}</p>' if snapshot_links or cohesion_link else '')
               + '<p>比較参照: <a href="https://www.jp.square-enix.com/octopathtraveler/about/">Octopath公式</a>、<a href="https://www.famitsu.com/news/201808/24162845.html">戦闘スクリーンショット掲載記事</a>。参照画像は比較専用で、ゲーム素材や生成入力には使用していません。</p></section></main></html>')
    (root / "report.html").write_text(content, encoding="utf-8")
    index_script = Path(__file__).with_name("build-index.mjs")
    subprocess.run(["node", str(index_script), "--art-root", str(root.resolve().parents[1])], check=True)
    print("Built report.html and summary.json")


if __name__ == "__main__":
    main()
