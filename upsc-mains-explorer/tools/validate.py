"""Check the question bank for structural problems before a build."""

import json
import pathlib
import re
import sys
from collections import Counter

ROOT = pathlib.Path(__file__).resolve().parent.parent
PAPERS = {"GS1", "GS2", "GS3", "GS4", "ESSAY"}
REQUIRED = {"id", "paper", "year", "text", "source"}

problems = []


def check(condition, message):
    if not condition:
        problems.append(message)


micro_ids = set()
for path in sorted((ROOT / "data" / "syllabus").glob("*.json")):
    doc = json.loads(path.read_text())
    check(doc["id"] in PAPERS, f"{path.name}: unknown paper id {doc['id']}")
    for section in doc["sections"]:
        for micro in section["microthemes"]:
            check(micro["id"] not in micro_ids, f"duplicate microtheme id {micro['id']}")
            check(bool(micro["keywords"]), f"{micro['id']} has no keywords")
            micro_ids.add(micro["id"])
    fb = doc.get("fallback_microtheme")
    check(fb is None or fb in micro_ids, f"{path.name}: fallback {fb} is not a known microtheme")

questions = []
for path in sorted((ROOT / "data" / "questions").glob("*.json")):
    rows = json.loads(path.read_text())
    check(isinstance(rows, list), f"{path.name}: expected a list of questions")
    for row in rows:
        missing = REQUIRED - set(row)
        check(not missing, f"{path.name}: {row.get('id', '?')} missing {sorted(missing)}")
        check(row.get("paper") in PAPERS, f"{path.name}: {row.get('id')} bad paper {row.get('paper')}")
        check(2013 <= row.get("year", 0) <= 2030, f"{path.name}: {row.get('id')} bad year {row.get('year')}")
        floor = 12 if row.get("paper") == "ESSAY" else 20
        check(len(row.get("text", "")) >= floor, f"{path.name}: {row.get('id')} text too short")
        questions.append(row)

dupe_ids = [i for i, n in Counter(q["id"] for q in questions).items() if n > 1]
check(not dupe_ids, f"duplicate question ids: {dupe_ids[:5]}")

norm = lambda t: re.sub(r"[^a-z0-9]+", "", t.lower())
dupe_text = [t for t, n in Counter((q["paper"], norm(q["text"])) for q in questions).items() if n > 1]
check(not dupe_text, f"{len(dupe_text)} duplicate question texts within a paper")

overrides = json.loads((ROOT / "data" / "overrides.json").read_text())["microthemes"]
ids = {q["id"] for q in questions}
for qid, themes in overrides.items():
    check(qid in ids, f"override for unknown question {qid}")
    for t in themes:
        check(t in micro_ids, f"override {qid} names unknown microtheme {t}")

for fix in json.loads((ROOT / "data" / "corrections.json").read_text())["year_fixes"]:
    needle = re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]+", " ", fix["match"].lower())).strip()
    hit = any(q["paper"] == fix["paper"] and needle in
              re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]+", " ", q["text"].lower())).strip()
              for q in questions)
    check(hit, f"correction matches nothing: {fix['match']!r}")

print(f"{len(questions)} questions, {len(micro_ids)} microthemes")
if problems:
    for p in problems:
        print("FAIL", p)
    sys.exit(1)
print("ok")
