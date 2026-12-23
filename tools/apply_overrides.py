#!/usr/bin/env python3
"""Apply this repository's corrections to the question bank, on top of what the sync copied.

    python3 tools/apply_overrides.py

The questions themselves come from the Khutwa101 site (tools/sync_from_khutwa101.py copies them),
so a correction made here would be lost at the next sync. Corrections live in data/overrides.json
instead, and the sync runs this script at its end:

    {"note": "...", "questions": {"<id>": {"q": "...", "a": ["..."], "type": "...", "level": "...",
                                           "ar": "...", "eg": "..."}}}

Every field is optional; only the ones given change. They are written into
  * interview-prep/data.json (q, a, type, level), q-ar.json (ar) and q-eg.json (eg): the app, and
  * data/questions.json: the plain bank the skill reads.
When a question's English text changes, its recorded clip (which says the old text) is taken off
the clip list, so the app reads the new text with the browser's voice until a new clip is recorded.
Running it twice changes nothing the second time. Standard library only.
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / 'interview-prep'


def load(p):
    return json.loads(p.read_text())


def main():
    src = ROOT / 'data' / 'overrides.json'
    if not src.exists():
        return print('no data/overrides.json: nothing to apply')
    fix = load(src)['questions']
    d = load(APP / 'data.json')
    tr = {lang: load(APP / f'q-{lang}.json') for lang in ('ar', 'eg')}
    bank = load(ROOT / 'data' / 'questions.json')
    byid = {q['id']: q for q in d['questions']}
    plain = {q['id']: q for q in bank}
    missing = [i for i in fix if i not in byid]
    if missing:
        raise SystemExit(f'overrides name questions the bank does not have: {missing}')
    stale = set()
    changed = 0
    for i, f in fix.items():
        for k in ('q', 'a', 'type', 'level'):
            if k in f and byid[i][k] != f[k]:
                if k == 'q':
                    stale.add(f'questions/{i}.en')
                byid[i][k] = f[k]
                changed += 1
            if k in f:
                plain[i][k] = f[k]
        for lang in ('ar', 'eg'):
            if lang in f:
                if tr[lang].get(i) != f[lang]:
                    changed += 1
                tr[lang][i] = plain[i][lang] = f[lang]
    # a clip is stale if it was recorded for text other than the current one: keep a list of the
    # keys taken off for that reason, so a later sync (which brings the site's list back) drops them again
    off = ROOT / 'audio' / 'interview' / 'stale.json'
    gone = set(load(off)['audio']) if off.exists() else set()
    gone |= stale
    d['audio'] = [k for k in d['audio'] if k not in gone]
    off.write_text(json.dumps({'note': 'Clips that say an older text of a question corrected in data/overrides.json. '
                               'They are kept off the clip list until re-recorded.', 'audio': sorted(gone)}, indent=1) + '\n')
    (APP / 'data.json').write_text(json.dumps(d, ensure_ascii=False, separators=(',', ':')))
    for lang, t in tr.items():
        (APP / f'q-{lang}.json').write_text(json.dumps(t, ensure_ascii=False, separators=(',', ':')))
    (ROOT / 'data' / 'questions.json').write_text(json.dumps(bank, ensure_ascii=False, indent=1) + '\n')
    print(f'{len(fix)} questions corrected ({changed} fields changed now), {len(gone)} clips off the list until re-recorded')


if __name__ == '__main__':
    main()
