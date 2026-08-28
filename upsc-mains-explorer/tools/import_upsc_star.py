"""Import and clean the vendored UPSC-Star question dump.

Source: https://github.com/amanbh2/UPSC-Star  (data/sources/upsc-star.json)

The dump is a community transcription of UPSC Civil Services (Main) question
papers.  It is useful but noisy: OCR artefacts, trailing word-limit
annotations baked into the question text, exact duplicates, and a handful of
questions filed under the wrong year.  This script normalises what can be
normalised mechanically and records everything else as provenance so the app
can show the user what is trustworthy.

Output: data/questions/imported.json
"""

import json
import pathlib
import re
import unicodedata

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "data" / "sources" / "upsc-star.json"
OUT = ROOT / "data" / "questions" / "imported.json"

PAPER_KEY = {"GSI": "GS1", "GSII": "GS2", "GSIII": "GS3", "GSIV": "GS4"}

# Trailing instruction the Commission prints after each question.
WORD_LIMIT_RE = re.compile(
    r"\s*[\(\[]\s*(?:answer\s+in\s+)?(\d{3})\s*words?\s*[\)\]]\s*\.?\s*$", re.I
)
MARKS_RE = re.compile(r"\s*[\(\[]\s*(\d{1,2}(?:\.\d)?)\s*(?:marks?)?\s*[\)\]]\s*$", re.I)

# OCR mis-capitalisation: these words are never capitalised mid-sentence in the
# original papers, so an upper-case form after a lower-case word is an artefact.
OCR_CAPS = ["Of", "With", "Was", "Were", "Are", "Is", "The Following"]

# Stray glyphs the OCR sprinkled through the dump.
STRAY = re.compile(r"[\u2022\u00b7\u25cf\u25aa\|\^~_]+")
# Words the OCR shouted; none of them is an acronym in these papers.
SHOUTED = ["HOW", "WHAT", "WHY", "WHICH", "DISCUSS", "EXAMINE", "EXPLAIN", "COMMENT", "DO", "IS", "ARE"]

QUOTES = {
    "‘": "'", "’": "'", "“": '"', "”": '"',
    "–": "-", "—": "-", "…": "...", " ": " ",
}


def clean_text(text):
    text = unicodedata.normalize("NFKC", text)
    for bad, good in QUOTES.items():
        text = text.replace(bad, good)
    text = STRAY.sub(" ", text)
    for word in SHOUTED:
        text = re.sub(r"\b" + word + r"\b", word.capitalize(), text)
    for word in OCR_CAPS:
        text = re.sub(r"(?<=[a-z,;] )" + word + r"(?= )", word.lower(), text)
    text = re.sub(r"\s+", " ", text).strip()
    text = text.replace(" ,", ",").replace(" .", ".").replace("- ", "-", 0)
    # A stray dash where a full stop belongs is a frequent OCR slip.
    text = re.sub(r"\s+-\s*$", ".", text)
    if text and text[-1] not in ".?!\"'":
        text += "."
    return text


def split_annotations(text):
    """Peel the trailing '(Answer in 150 words)' / '(10)' markers off a question."""
    words = marks = None
    for _ in range(3):
        m = WORD_LIMIT_RE.search(text)
        if m:
            words = int(m.group(1))
            text = text[: m.start()].strip()
            continue
        m = MARKS_RE.search(text)
        if m and float(m.group(1)) in (10, 12.5, 15, 20, 25, 125, 250):
            value = float(m.group(1))
            if value in (10, 12.5, 15, 20, 25):
                marks = value
                text = text[: m.start()].strip()
                continue
        break
    return text, words, marks


def marks_for(year, words, source_marks):
    """Infer marks from the word limit using the pattern in force that year."""
    if words == 150:
        return 10
    if words == 250:
        return 15
    if words == 200:
        return 10 if year <= 2014 else 12.5
    if source_marks in (10, 12.5, 15, 20, 25):
        return float(source_marks)
    return None


def norm_key(text):
    return re.sub(r"[^a-z0-9]+", "", text.lower())


def main():
    raw = json.loads(SRC.read_text())
    seen = {}
    out = []
    dropped = 0

    for src_key, paper in PAPER_KEY.items():
        for row in raw.get(src_key, []):
            text, words, marks = split_annotations(clean_text(row["Question"]))
            if len(text) < 25:
                dropped += 1
                continue
            year = int(row["Year"])
            key = (paper, norm_key(text))
            if key in seen:
                # Keep the copy that carries a word-limit annotation.
                prev = seen[key]
                if words and not prev.get("word_limit"):
                    prev["word_limit"] = words
                    prev["marks"] = marks_for(year, words, row.get("Marks"))
                dropped += 1
                continue
            if words is None and row.get("WordLimit") in (150, 200, 250):
                words = int(row["WordLimit"])
            record = {
                "id": f"{paper}-{year}-s{row['Id']}",
                "paper": paper,
                "year": year,
                "text": text,
                "word_limit": words,
                "marks": marks if marks is not None else marks_for(year, words, row.get("Marks")),
                "source": "upsc-star",
                "verified": False,
            }
            seen[key] = record
            out.append(record)

    out.sort(key=lambda q: (q["paper"], q["year"], q["id"]))
    OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
    print(f"imported {len(out)} questions, dropped {dropped} duplicates/fragments")
    by_paper = {}
    for q in out:
        by_paper.setdefault(q["paper"], {}).setdefault(q["year"], 0)
        by_paper[q["paper"]][q["year"]] += 1
    for paper in sorted(by_paper):
        print(" ", paper, dict(sorted(by_paper[paper].items())))


if __name__ == "__main__":
    main()
