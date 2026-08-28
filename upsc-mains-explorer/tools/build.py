"""Build the question bank the app reads.

Pipeline
--------
1. Load the syllabus taxonomy (data/syllabus/*.json) - papers -> sections ->
   microthemes, each microtheme carrying the keyword surface forms that mark it.
2. Load every question file in data/questions/.
3. Apply data/corrections.json (year re-attributions for the imported dump).
4. Tag each question against the microthemes of its own paper, with
   data/overrides.json winning over the automatic tagger.
5. Emit web/data.json and dist/upsc-mains-explorer.html (single file, offline).
"""

import html
import json
import pathlib
import re
import sys
from collections import Counter, defaultdict
from datetime import date

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
WEB = ROOT / "web"
DIST = ROOT / "dist"

# Questions the Commission actually set, per paper per year - used by the
# coverage view so gaps in the bank are visible rather than silent.
EXPECTED = {
    "GS1": lambda y: 25 if y <= 2014 else 20,
    "GS2": lambda y: 25 if y <= 2013 else 20,
    "GS3": lambda y: 25 if y <= 2013 else 20,
    "GS4": lambda y: 12,
    "ESSAY": lambda y: 8,
}
FIRST_YEAR, LAST_YEAR = 2014, 2025


def load_syllabus():
    papers = []
    for paper_id in ("GS1", "GS2", "GS3", "GS4", "ESSAY"):
        papers.append(json.loads((DATA / "syllabus" / f"{paper_id.lower()}.json").read_text()))
    return papers


def load_questions():
    questions = []
    for path in sorted((DATA / "questions").glob("*.json")):
        rows = json.loads(path.read_text())
        for row in rows:
            row.setdefault("source_file", path.name)
            questions.append(row)
    return questions


def apply_corrections(questions):
    fixes = json.loads((DATA / "corrections.json").read_text())["year_fixes"]
    applied = 0
    for fix in fixes:
        needle = norm(fix["match"])
        hit = False
        for q in questions:
            if q["paper"] == fix["paper"] and needle in norm(q["text"]):
                if q["year"] != fix["year"]:
                    q["year_source"] = q["year"]
                    q["year"] = fix["year"]
                    q["year_corrected"] = True
                    applied += 1
                hit = True
        if not hit:
            print(f"  ! correction matched nothing: {fix['match']!r}", file=sys.stderr)
    return applied


def norm(text):
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]+", " ", text.lower())).strip()


def build_matchers(papers):
    """Compile one keyword matcher per microtheme, grouped by paper."""
    matchers = defaultdict(list)
    index = {}
    for paper in papers:
        for section in paper["sections"]:
            for micro in section["microthemes"]:
                index[micro["id"]] = {
                    "id": micro["id"],
                    "name": micro["name"],
                    "syllabus": micro["syllabus"],
                    "paper": paper["id"],
                    "section": section["id"],
                    "section_name": section["name"],
                }
                terms = []
                for kw in micro["keywords"]:
                    # Longer, more specific phrases outweigh single words.
                    weight = 1.0 + 0.6 * (len(kw.split()) - 1)
                    pattern = re.compile(r"\b" + re.escape(norm(kw).strip()).replace(r"\ ", r"\s+"))
                    terms.append((pattern, weight, kw))
                matchers[paper["id"]].append((micro["id"], terms))
    return matchers, index


def tag(question, matchers, fallbacks):
    text = norm(question["text"])
    scores = {}
    hits = {}
    for micro_id, terms in matchers.get(question["paper"], []):
        score = 0.0
        matched = []
        for pattern, weight, kw in terms:
            n = len(pattern.findall(text))
            if n:
                score += weight * (1 + 0.25 * (n - 1))
                matched.append(kw)
        if score:
            scores[micro_id] = round(score, 2)
            hits[micro_id] = matched
    if not scores:
        fb = fallbacks.get(question["paper"])
        return ([fb] if fb else []), {}, 0.0
    best = max(scores.values())
    ranked = sorted(scores, key=lambda m: (-scores[m], m))
    chosen = [m for m in ranked if scores[m] >= max(best * 0.55, 1.0)][:3]
    return chosen, {m: hits[m] for m in chosen}, best


def main():
    papers = load_syllabus()
    matchers, micro_index = build_matchers(papers)
    fallbacks = {p["id"]: p["fallback_microtheme"] for p in papers if p.get("fallback_microtheme")}
    questions = load_questions()
    print(f"loaded {len(questions)} questions")
    print(f"applied {apply_corrections(questions)} year corrections")

    overrides = json.loads((DATA / "overrides.json").read_text())["microthemes"]

    untagged = 0
    for q in questions:
        auto, hits, best = tag(q, matchers, fallbacks)
        manual = overrides.get(q["id"])
        q["microthemes"] = manual if manual else auto
        q["tagged_by"] = "manual" if manual else ("auto" if best else ("fallback" if auto else "none"))
        q["match_strength"] = round(best, 2)
        q["matched_terms"] = [] if manual else sorted({t for terms in hits.values() for t in terms})
        if not q["microthemes"]:
            untagged += 1
        q.pop("source_file", None)
    print(f"{len(questions) - untagged} tagged, {untagged} unclassified")

    questions.sort(key=lambda q: (q["paper"], -q["year"], q.get("qno") or 0, q["id"]))

    counts = Counter()
    for q in questions:
        counts[(q["paper"], q["year"])] += 1
    coverage = []
    for paper_id, expected_fn in EXPECTED.items():
        for year in range(FIRST_YEAR, LAST_YEAR + 1):
            coverage.append({
                "paper": paper_id,
                "year": year,
                "have": counts.get((paper_id, year), 0),
                "expected": expected_fn(year),
            })

    micro_counts = Counter()
    for q in questions:
        for m in q["microthemes"]:
            micro_counts[m] += 1

    bundle = {
        "generated": date.today().isoformat(),
        "papers": papers,
        "questions": questions,
        "coverage": coverage,
        "microtheme_counts": dict(micro_counts),
        "years": sorted({q["year"] for q in questions}),
    }

    WEB.mkdir(exist_ok=True)
    (WEB / "data.json").write_text(json.dumps(bundle, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"wrote web/data.json ({(WEB / 'data.json').stat().st_size // 1024} KB)")

    # Single-file offline build: inline CSS, JS and the data bundle.
    template = (WEB / "index.html").read_text()
    css = (WEB / "styles.css").read_text()
    js = (WEB / "app.js").read_text()
    page = template.replace(
        '<link rel="stylesheet" href="styles.css">', f"<style>\n{css}\n</style>"
    ).replace(
        '<script id="app-data" type="application/json">null</script>',
        '<script id="app-data" type="application/json">'
        + json.dumps(bundle, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
        + "</script>",
    ).replace(
        '<script src="app.js"></script>', f"<script>\n{js}\n</script>"
    )
    DIST.mkdir(exist_ok=True)
    (DIST / "upsc-mains-explorer.html").write_text(page)
    print(f"wrote dist/upsc-mains-explorer.html ({len(page) // 1024} KB)")

    # Body-only variant for hosts that supply their own document skeleton.
    body = re.search(r"<body>(.*)</body>", page, re.S).group(1).strip()
    title = re.search(r"<title>(.*?)</title>", template).group(1)
    fragment = f"<title>{title}</title>\n<style>\n{css}\n</style>\n{body}\n"
    (DIST / "artifact.html").write_text(fragment)
    print(f"wrote dist/artifact.html ({len(fragment) // 1024} KB)")

    for paper_id in EXPECTED:
        have = sum(c["have"] for c in coverage if c["paper"] == paper_id)
        want = sum(c["expected"] for c in coverage if c["paper"] == paper_id)
        print(f"  {paper_id:6s} {have:4d} / {want:4d} questions for {FIRST_YEAR}-{LAST_YEAR}")


if __name__ == "__main__":
    main()
