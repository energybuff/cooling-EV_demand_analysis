# UPSC Mains Explorer

Previous-year questions of the UPSC Civil Services (Main) examination, mapped to
**microthemes** — single lines of the official syllabus rather than broad
subjects — and served as a self-contained web app.

```
python3 tools/build.py
open dist/upsc-mains-explorer.html          # no server, no dependencies
```

For development, serve the `web/` folder instead (`python3 -m http.server 8000`
and open `web/index.html`); it reads `web/data.json` at runtime, so you can edit
`app.js`/`styles.css` and refresh without rebuilding.

## What's in it

| | |
|---|---|
| Questions | 656 (GS1–GS3 2013–2021, Essay 2014–2025) |
| Microthemes | 135, across GS1–GS4 and Essay |
| Dependencies | none — vanilla JS, Python 3 standard library |

**Browse** filters by paper, year, marks and microtheme, with full-text search
(`/` focuses it) and grouping by microtheme, year or paper.
**Themes** ranks microthemes by how often they have been asked — the weightage
map for whatever the current filter selects.
**Coverage** shows, per paper per year, how many questions the bank holds
against how many the Commission actually set.
**Practice** shuffles the current selection into a timed one-at-a-time drill.

Bookmarks, attempted-marks and theme choice persist in the browser's
`localStorage`. Any selection can be exported to Markdown.

## Where the questions come from

- **GS1–GS3, 2013–2021** — a community transcription of the papers,
  [amanbh2/UPSC-Star](https://github.com/amanbh2/UPSC-Star), vendored at
  `data/sources/upsc-star.json` and cleaned by `tools/import_upsc_star.py`:
  OCR artefacts repaired, trailing "(Answer in 150 words)" annotations lifted
  into structured `word_limit`/`marks` fields, exact duplicates dropped.
- **Essay, 2014–2025** — transcribed topic by topic and cross-checked against
  several independent publications of each year's paper.

Question text here is a transcription, not the Commission's PDF. For anything
that matters, check [upsc.gov.in](https://upsc.gov.in).

### Known gaps and defects

**GS4 (Ethics) and every paper from 2022 onwards are missing.** No usable
transcription of them was reachable, and nothing was invented to fill the hole:
a question bank whose entries might not be real questions is worse than a short
one. `tools/add_paper.py` makes filling a gap a two-minute job — see below.

**GS1 year labels drift.** The upstream dump files questions under adjacent
years; the Coverage view shows this as 2016 running short while 2018 and 2019
run over. The 22 questions belonging to GS1 2014 have been identified and put
back by `data/corrections.json`; they carry a *year corrected* badge in the app.
The remaining drift is left alone rather than guessed at. Paper attribution and
question text are unaffected.

## Adding a paper

Copy the text out of the official PDF (upsc.gov.in → Examination → Previous
Question Papers) into a `.txt` file, one numbered question per block, then:

```bash
python3 tools/add_paper.py --paper GS4 --year 2023 --file gs4-2023.txt   # dry run
python3 tools/add_paper.py --paper GS4 --year 2023 --file gs4-2023.txt --write
python3 tools/build.py
```

The parser handles `1.` / `Q1.` / `1)` numbering, keeps `(a)`/`(b)` sub-parts
with their parent question, and lifts trailing word-limit and marks annotations
into fields. Tagging happens automatically on the next build.

## How tagging works

`data/syllabus/*.json` is the taxonomy: each paper holds sections, each section
holds microthemes, and each microtheme carries the surface forms that mark it —
the syllabus text it comes from, plus the vocabulary UPSC actually uses when it
asks about that line.

`tools/build.py` scores every question against the microthemes **of its own
paper**. Longer phrases weigh more than single words, repeated hits count for a
little extra, and a question keeps its best match plus anything within 55% of it,
to a maximum of three. Questions nothing matches land in an **Unclassified**
bucket that is filterable in the app — that is the queue for improving the rules.

Two escape hatches:

- add vocabulary to a microtheme's `keywords` in `data/syllabus/*.json` — fixes
  the whole class of questions;
- pin one question in `data/overrides.json` (`"<question id>": ["<microtheme
  id>"]`) — beats the tagger for that question alone.

The Essay paper declares `fallback_microtheme`, so an aphorism that matches no
topical vocabulary lands under *Philosophical & Abstract* rather than nowhere.

## Layout

```
data/
  syllabus/*.json      taxonomy: papers -> sections -> microthemes (+ keywords)
  questions/*.json     the question bank, one file per source or paper-year
  sources/             vendored upstream dumps, unmodified
  corrections.json     year re-attributions applied to imported questions
  overrides.json       manual microtheme assignments
tools/
  import_upsc_star.py  clean the vendored dump -> data/questions/imported.json
  add_paper.py         pasted question paper -> dataset JSON
  build.py             tag everything -> web/data.json + dist/ single file
  validate.py          schema, duplicate and dangling-reference checks
web/                   the app (index.html, app.js, styles.css)
dist/                  generated single-file build
```

Run `python3 tools/validate.py` before `tools/build.py` when you have edited data
by hand.

## Licence and attribution

The question text is the property of the Union Public Service Commission and is
reproduced here for study. The upstream transcription of GS1–GS3 is
[amanbh2/UPSC-Star](https://github.com/amanbh2/UPSC-Star). The taxonomy, tooling
and app in this directory are original work.
