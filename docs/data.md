# The data

All files are JSON (UTF-8) under `data/`, licensed **CC BY 4.0**: use them, change them and share them, and credit "Khutwa101 Interview Prep (khutwa101.com/interview-prep)".

## `questions.json`: 1,407 curated questions

```json
{"id": "sampling-001", "topic": "sampling", "level": "L1", "type": "concept",
 "roles": ["phy_algorithms", "dsp_implementation"],
 "q": "State the sampling theorem and explain what happens when a 7 kHz tone is sampled at 10 kHz.",
 "a": ["Fs must exceed twice the highest frequency for a lowpass signal", "7 kHz folds to |7-10| = 3 kHz", "..."],
 "ar": "…formal Arabic…", "eg": "…Egyptian Arabic…",
 "learn": [{"kind": "lesson", "title": "The Sampling Theorem", "url": "https://khutwa101.com/..."}]}
```

| Field | Meaning |
|---|---|
| `id` | stable: `<topic>-NNN`. Audio and links use it, so never rename one |
| `topic` | a key in `topics.json` |
| `level` | `L1` new grad / intern, `L2` engineer (2–5 years), `L3` senior / staff |
| `type` | concept, derivation, design, estimation, debugging, coding, behavioral… |
| `roles` | keys in `roles.json` |
| `q` | the question, in English (interviews for these roles are in English) |
| `a` | strong-answer points: what a good answer covers, one idea each |
| `ar`, `eg` | the question in formal Arabic and in Egyptian Arabic, for understanding; answers stay in English |
| `learn` | Khutwa101 lessons, labs and demos for this question |

## Other files

| File | Contents |
|---|---|
| `topics.json` | topic → name, area, matching keywords, Khutwa101 lessons and labs |
| `roles.json` | role id → name |
| `reported.json` | 190 questions reported by candidates on public sites, reworded: topic, the site's name and the date. No company is named |
| `names.json` | 200 common Arabic first names (slug, Arabic, English, gender) for the greeting |
| `lines.json` | 187 interviewer lines: greetings, acknowledgements, "let me think" sounds, transitions |
| `exercises/<topic>.json` | practice exercises per question: `diagram` (build one, or find the planted mistakes), `code` (pseudocode, find the bug, fill in the blanks, or code with tests) and, for debugging questions, a debugging case `scenario` |
| `variants/<topic>.json` | per question, other versions with new numbers or another planted mistake or root cause; each holds only what changes (`q`, `ar`, `eg`, `a`, `exercise`) |
| `exercises/index.json` | which questions have exercises, a debugging case and versions; the app reads it first and loads only the topics it needs |

### The debugging case (`scenario`)

The candidate reads `setup` (the symptom), picks `checks` one at a time and sees each `result`, then states the root cause. Each check is `{ask, result, value, minutes, note}`: `value` is `key` (points to the cause), `useful` (rules something out) or `waste` (low value here); `minutes` is the time it would take; `note` explains it after the case. The key also has `root_cause`, `fix`, `confirm` and `points` on the debugging approach. There is no score: the key shows the path taken.

Add or replace exercises with `python3 tools/merge_exercises.py batch.json` (`{"exercises": [...], "variants": {...}}`); it rewrites the topic files and the index.

## Add questions

Copy an existing entry, give it the next free id for its topic, and write:
- 3–6 points that each name **one** checkable idea;
- the numbers where they matter.

Then run `python3 skills/interview-prep/scripts/questions.py show <id>` to check it. Pull requests are welcome; please add questions as they would actually be asked.
