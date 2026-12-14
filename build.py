#!/usr/bin/env python3
"""Build the Topic Identification Tool into ONE self-contained HTML file.

Folder layout
  src/steps.json      step content: titles, inputs, decisions, checks, links between steps
  src/prompts/*.txt   one plain-text prompt per step (edit these to change a prompt)
  src/template.html   page structure
  src/style.css       red and white theme
  src/app.js          the tool's logic
  dist/               output: Topic_Identification_Tool.html

Usage
  python build.py            check and build
  python build.py --check    only check the content, do not write the file
  python build.py --serve    build, then open http://localhost:8765 for testing
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).parent
SRC = ROOT / "src"
OUT = ROOT / "dist" / "Topic_Identification_Tool.html"

TOKEN = re.compile(r"\{\{(\??/?\w+)\}\}")
EXTRA_TOKENS = {"ctx", "tool1", "tool2", "answer1", "answer2"}


def load():
    data = json.loads((SRC / "steps.json").read_text(encoding="utf-8"))
    prompts = {}
    for p in sorted((SRC / "prompts").glob("*.txt")):
        prompts[p.stem] = p.read_text(encoding="utf-8").strip("\n")
    data["prompts"] = prompts
    sp = SRC / "samples.json"
    if sp.exists():
        data["samples"] = json.loads(sp.read_text(encoding="utf-8"))
    return data


def check(data):
    """Return a list of problems. An empty list means the content is consistent."""
    problems = []
    steps = {s["id"]: s for s in data["steps"]}
    if len(steps) != len(data["steps"]):
        problems.append("Duplicate step ids")

    # every step id used in groups, trail and next/skip must exist
    for g in data["groups"]:
        for i in g["ids"]:
            if i not in steps:
                problems.append(f"Group '{g['title']}' lists unknown step '{i}'")
    for i in data["core"]:
        if i not in steps:
            problems.append(f"Core list has unknown step '{i}'")
    for s in data["steps"]:
        for k in ("next", "skip"):
            if s.get(k) and s[k] not in steps:
                problems.append(f"{s['id']}.{k} points to unknown step '{s[k]}'")

    def path_ok(path, where):
        parts = path.split(".")
        if parts[0] == "ctx":
            if parts[1] not in {f["key"] for f in data["ctxFields"]}:
                problems.append(f"{where}: unknown context field '{path}'")
            return
        sid, kind, key = parts
        if sid not in steps:
            problems.append(f"{where}: unknown step in '{path}'")
            return
        pool = steps[sid].get("decisions" if kind == "dec" else "inputs", [])
        if key not in {x["key"] for x in pool}:
            problems.append(f"{where}: '{path}' does not exist")

    for t in data["trail"]:
        for p in ([t["path"]] if isinstance(t["path"], str) else t["path"]):
            path_ok(p, "trail")

    for s in data["steps"]:
        sid = s["id"]
        input_keys = {i["key"] for i in s.get("inputs", [])}
        for i in s.get("inputs", []):
            auto = i.get("auto")
            if auto:
                for p in ([auto] if isinstance(auto, str) else auto):
                    path_ok(p, f"{sid}.{i['key']}.auto")
        # Steps that appear later must not be an auto source of an earlier step.
        # (Not an error, but a loop would break carry-forward.)
        if "inputs" in s:
            if sid not in data["prompts"] and s.get("module") not in ("card",):
                problems.append(f"No prompt file for step '{sid}' (src/prompts/{sid}.txt)")
        if sid in data["prompts"]:
            text = data["prompts"][sid]
            for tok in TOKEN.findall(text):
                name = tok.lstrip("?/")
                if name in input_keys or name in EXTRA_TOKENS:
                    continue
                problems.append(f"Prompt {sid}.txt uses {{{{{name}}}}} but step has no such input")
            # every input should be used by its prompt
            for k in input_keys:
                if "{{" + k + "}}" not in text and "{{?" + k + "}}" not in text:
                    if s.get("module") != "cmpsel":
                        problems.append(f"Input '{k}' of step {sid} is not used in its prompt")
            if "—" in text:
                problems.append(f"Prompt {sid}.txt contains an em dash")
            opens = len(re.findall(r"\{\{\?\w+\}\}", text))
            closes = len(re.findall(r"\{\{/\w+\}\}", text))
            if opens != closes:
                problems.append(f"Prompt {sid}.txt has unbalanced conditional blocks")
        # decisions: required keys must be unique
        dk = [d["key"] for d in s.get("decisions", [])]
        if len(dk) != len(set(dk)):
            problems.append(f"Step {sid} has duplicate decision keys")
        if s.get("compare") and s["compare"]["target"] not in dk:
            problems.append(f"Step {sid} compare target is not a decision")

    # sample topics
    if any(s.get("module") == "samples" for s in data["steps"]):
        sm = data.get("samples") or {}
        W = sm.get("weights", {})
        if abs(sum(W.values()) - 1) > 1e-9 or set(W) != set("nfdtj"):
            problems.append("samples: weights must be n,f,d,t,j and sum to 1")
        seen = set()
        for x in sm.get("samples", []):
            w = f"sample {x.get('id')}"
            if x["id"] in seen:
                problems.append(f"{w}: duplicate id")
            seen.add(x["id"])
            for k in ("area", "topic", "gap", "theory", "method", "data", "maturity", "saturation", "tip"):
                if not str(x.get(k, "")).strip():
                    problems.append(f"{w}: missing {k}")
            if not re.fullmatch(r"10\.\d{4,9}/\S+", x["paper"]["doi"]):
                problems.append(f"{w}: bad DOI")
            if x["data"] not in ("Easy", "Medium", "Hard"):
                problems.append(f"{w}: data must be Easy, Medium or Hard")
            if x["maturity"] not in ("Emerging", "Growing", "Crowded") or x["saturation"] not in ("Low", "Medium", "High"):
                problems.append(f"{w}: bad maturity or saturation")
            if set(x["r"]) != set("nfdtj") or not all(isinstance(v, int) and 1 <= v <= 5 for v in x["r"].values()):
                problems.append(f"{w}: ratings must be integers 1 to 5")
            if "\u2014" in json.dumps(x, ensure_ascii=False):
                problems.append(f"{w}: em dash")
        if len(seen) < 30:
            problems.append("samples: fewer than 30 topics")

    if "setup" not in data["prompts"]:
        problems.append("Missing src/prompts/setup.txt")
    return problems


def build(data):
    template = (SRC / "template.html").read_text(encoding="utf-8")
    css = (SRC / "style.css").read_text(encoding="utf-8")
    js = (SRC / "app.js").read_text(encoding="utf-8")
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    html = (template.replace("/*__CSS__*/", css)
                    .replace("/*__DATA__*/", payload)
                    .replace("/*__JS__*/", js))
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(html, encoding="utf-8")
    return len(html.encode("utf-8"))


def main():
    data = load()
    problems = check(data)
    if problems:
        print("Content problems found:")
        for p in problems:
            print("  -", p)
        sys.exit(1)
    print(f"Content check passed: {len(data['steps'])} steps, {len(data['prompts'])} prompts.")
    if "--check" in sys.argv:
        return
    size = build(data)
    print(f"Built {OUT} ({size/1024:.0f} KB, single file, no external files).")
    if "--serve" in sys.argv:
        import http.server
        import socketserver
        import os
        os.chdir(OUT.parent)
        with socketserver.TCPServer(("", 8765), http.server.SimpleHTTPRequestHandler) as srv:
            print("Open http://localhost:8765/Topic_Identification_Tool.html  (Ctrl+C to stop)")
            srv.serve_forever()


if __name__ == "__main__":
    main()
