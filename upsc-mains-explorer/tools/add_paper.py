"""Turn a pasted question paper into dataset JSON.

The bank is short of GS4 and of every paper from 2022 onwards.  Rather than
guess at those questions, this script makes adding a real one cheap: copy the
text out of the Commission's PDF (upsc.gov.in -> Examination -> Previous
Question Papers), drop it in a .txt file, and run

    python3 tools/add_paper.py --paper GS4 --year 2023 --file gs4-2023.txt
    python3 tools/add_paper.py --paper GS4 --year 2023 --file gs4-2023.txt --write

The first form is a dry run and prints what it parsed; the second writes
data/questions/GS4-2023.json.  Run tools/build.py afterwards to tag and
rebuild the app.

Expected shape of the text file - one question per block, numbered:

    1. Discuss the ... (Answer in 150 words) 10
    2. (a) What do you understand by ...
       (b) ...

Sub-parts marked (a)/(b) stay with their parent question, which is how the
Commission marks them.
"""

import argparse
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
PAPERS = ("GS1", "GS2", "GS3", "GS4", "ESSAY")

# "1." / "1)" / "Q1." / "Q.1" at the start of a line begins a new question.
START = re.compile(r"^\s*(?:Q\.?\s*)?(\d{1,2})\s*[.)]\s+", re.M)
WORDS = re.compile(r"[\(\[]?\s*(?:Answer\s+in\s+)?(\d{3})\s*words?\s*[\)\]]?\s*\.?\s*$", re.I)
MARKS = re.compile(r"[\(\[]?\s*(\d{1,3}(?:\.\d)?)\s*(?:marks?)?\s*[\)\]]?\s*$", re.I)


def split_questions(text):
    text = text.replace("\r\n", "\n")
    marks = list(START.finditer(text))
    if not marks:
        sys.exit("No numbered questions found. Each question must start with '1.', 'Q1.' or similar.")
    blocks = []
    for i, m in enumerate(marks):
        end = marks[i + 1].start() if i + 1 < len(marks) else len(text)
        body = text[m.end():end].strip()
        blocks.append((int(m.group(1)), re.sub(r"\s*\n\s*", " ", body).strip()))
    return blocks


def peel(body):
    """Pull the trailing word limit and marks off a question body."""
    words = marks = None
    for _ in range(3):
        m = WORDS.search(body)
        if m and m.group(1) in ("150", "200", "250"):
            words = int(m.group(1))
            body = body[: m.start()].rstrip(" .;,()[]")
            continue
        m = MARKS.search(body)
        if m and float(m.group(1)) in (10, 12.5, 15, 20, 25, 125, 250):
            marks = float(m.group(1))
            body = body[: m.start()].rstrip(" .;,()[]")
            continue
        break
    if marks is None:
        marks = {150: 10, 250: 15}.get(words)
    if not body.endswith((".", "?", "!", '"', "'")):
        body += "."
    return body.strip(), words, marks


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--paper", required=True, choices=PAPERS)
    ap.add_argument("--year", required=True, type=int)
    ap.add_argument("--file", required=True, type=pathlib.Path)
    ap.add_argument("--source", default="official-pdf",
                    help="provenance recorded on every question (default: official-pdf)")
    ap.add_argument("--write", action="store_true", help="write the file instead of a dry run")
    args = ap.parse_args()

    blocks = split_questions(args.file.read_text())
    out = []
    for qno, body in blocks:
        text, words, marks = peel(body)
        if len(text) < 20:
            print(f"  skipped Q{qno}: too short ({text!r})", file=sys.stderr)
            continue
        out.append({
            "id": f"{args.paper}-{args.year}-q{qno}",
            "paper": args.paper,
            "year": args.year,
            "qno": qno,
            "text": text,
            "word_limit": words,
            "marks": marks,
            "source": args.source,
            "verified": True,
        })

    for q in out:
        print(f"  Q{q['qno']:<3} {str(q['marks'] or '?'):>5}m {str(q['word_limit'] or '?'):>4}w  {q['text'][:88]}")
    print(f"\n{len(out)} questions parsed from {args.file}")

    target = ROOT / "data" / "questions" / f"{args.paper}-{args.year}.json"
    if not args.write:
        print(f"dry run - re-run with --write to create {target.relative_to(ROOT)}")
        return
    if target.exists():
        sys.exit(f"{target} already exists; delete it first if you mean to replace it.")
    target.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
    print(f"wrote {target.relative_to(ROOT)} - now run: python3 tools/build.py")


if __name__ == "__main__":
    main()
