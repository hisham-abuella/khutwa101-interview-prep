#!/usr/bin/env python3
"""Merge checked exercise batches into the per-topic data files.

    python3 tools/merge_exercises.py BATCH.json [...]      # add or replace these questions
    python3 tools/merge_exercises.py --migrate             # split old data/exercises.json and data/variants.json

A batch is {"exercises": [{id, diagram, code, scenario?}], "variants": {"<id>": [variant, ...]}}.
Writes data/exercises/<topic>.json (a list), data/variants/<topic>.json ({"<id>": [...]}) and
data/exercises/index.json ({"exercises": {"<id>": "<topic>"}, "debug": [ids with a debugging case],
"variants": {"<id>": n}}), which the app reads first so it loads only the topics it needs.
Standard library only.
"""
import json
import sys
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / 'data'
EXD, VAD = DATA / 'exercises', DATA / 'variants'
TOPIC = {q['id']: q['topic'] for q in json.loads((DATA / 'questions.json').read_text())}


def load():
    ex, va = {}, {}
    for f in sorted(EXD.glob('*.json')):
        if f.name != 'index.json':
            ex.update({e['id']: e for e in json.loads(f.read_text())})
    for f in sorted(VAD.glob('*.json')):
        va.update(json.loads(f.read_text()))
    return ex, va


def save(ex, va):
    EXD.mkdir(exist_ok=True)
    VAD.mkdir(exist_ok=True)
    by = {}
    for i, e in ex.items():
        by.setdefault(TOPIC[i], {'ex': [], 'va': {}})['ex'].append(e)
    for i, v in va.items():
        by.setdefault(TOPIC[i], {'ex': [], 'va': {}})['va'][i] = v
    order = {q: n for n, q in enumerate(TOPIC)}
    for t, d in by.items():
        d['ex'].sort(key=lambda e: order[e['id']])
        (EXD / f'{t}.json').write_text(json.dumps(d['ex'], ensure_ascii=False, separators=(',', ':')) + '\n')
        (VAD / f'{t}.json').write_text(json.dumps(dict(sorted(d['va'].items(), key=lambda kv: order[kv[0]])),
                                                  ensure_ascii=False, separators=(',', ':')) + '\n')
    ids = sorted(ex, key=order.get)
    index = {'version': 1,
             'note': 'Which questions have practice exercises (data/exercises/<topic>.json), a debugging case, '
                     'and versions with other numbers (data/variants/<topic>.json).',
             'exercises': {i: TOPIC[i] for i in ids},
             'debug': [i for i in ids if ex[i].get('scenario')],
             'variants': {i: len(va[i]) for i in sorted(va, key=order.get)}}
    (EXD / 'index.json').write_text(json.dumps(index, ensure_ascii=False, indent=1) + '\n')
    return index


def main(argv):
    ex, va = load()
    if argv == ['--migrate']:
        ex.update({e['id']: e for e in json.loads((DATA / 'exercises.json').read_text())})
        va.update(json.loads((DATA / 'variants.json').read_text()).get('questions', {}))
    elif not argv or any(a.startswith('-') for a in argv):
        sys.exit(__doc__)
    for f in argv if argv != ['--migrate'] else []:
        b = json.loads(Path(f).read_text())
        for e in b.get('exercises', []):
            if e['id'] not in TOPIC:
                sys.exit(f'{f}: unknown question id {e["id"]}')
            ex[e['id']] = e
        for i, v in (b.get('variants') or {}).items():
            if i not in ex:
                sys.exit(f'{f}: versions for {i}, which has no exercise')
            va[i] = v
    index = save(ex, va)
    print(f"{len(index['exercises'])} questions with exercises, {len(index['debug'])} with a debugging case, "
          f"{sum(index['variants'].values())} versions with other numbers, in {len({*index['exercises'].values()})} topics")


if __name__ == '__main__':
    main(sys.argv[1:])
