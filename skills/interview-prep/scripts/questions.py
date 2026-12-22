#!/usr/bin/env python3
"""Look up and pick questions from the Khutwa101 Interview Prep bank (1,407 wireless / DSP questions).

    questions.py topics                                  # topic ids, names and counts
    questions.py roles                                   # role ids and counts
    questions.py pick --role phy_algorithms --level L2 -n 5 [--topic ofdm,mimo] [--seed 3]
    questions.py pick --match "OFDM channel estimation MATLAB 5G"   # closest to these keywords
    questions.py pick --match-file job-post.txt          # closest to a job post or CV in a file (- = stdin)
    questions.py pick --ids ofdm-001,dft_fft-008 -n 5    # these first, then fill up as usual
    questions.py show sampling-001 [--lang ar|eg]       # the question, its points, lessons (and translation)
    questions.py show ofdm-001.v2                        # a question asked with other numbers (see below)
    questions.py search "aliasing"                       # questions whose text matches

Output is plain text for Claude to read; add --json for JSON. Standard library only.
Levels: L1 new grad / intern, L2 engineer (2-5 years), L3 senior / staff.

Some questions come in versions with other numbers (data/variants/<topic>.json), so an answer cannot just be
remembered. pick chooses one at random (add --no-vary for the originals) and names it <id>.v<n>; use
that name with show, so the points match the numbers that were asked.
"""
import argparse
import json
import math
import random
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
DATA = ROOT / 'data'
LEVELS = {'L1': ['L1'], 'L2': ['L1', 'L2'], 'L3': ['L2', 'L3']}


def load(name):
    return json.loads((DATA / f'{name}.json').read_text())


def words(t):
    return [w for w in re.findall(r'[a-z][a-z0-9+#./-]*[a-z0-9+#]|[a-z]', t.lower()) if len(w) > 2]


def rank(qs, text):
    """BM25 of every question against a job post / CV text (the site's matcher, simplified)."""
    docs = [Counter(words(q['q'] + ' ' + q['q'] + ' ' + ' '.join(q['a']))) for q in qs]
    df = Counter(w for d in docs for w in d)
    n, avg = len(docs), sum(sum(d.values()) for d in docs) / len(docs)
    qw = set(words(text))
    out = []
    for q, d in zip(qs, docs):
        L = sum(d.values()) or 1
        s = sum(math.log(1 + (n - df[w] + .5) / (df[w] + .5)) * d[w] * 2.2 / (d[w] + 1.2 * (.25 + .75 * L / avg))
                for w in qw if w in d)
        out.append((s, q))
    return [q for s, q in sorted(out, key=lambda x: -x[0]) if s > 0]


def _shards(folder):
    for f in sorted((DATA / folder).glob('*.json')) if (DATA / folder).is_dir() else []:
        if f.name != 'index.json':
            yield json.loads(f.read_text())


def variants():
    """{id: [version, ...]} from data/variants/<topic>.json."""
    out = {}
    for d in _shards('variants'):
        out.update(d)
    return out


def exercises():
    """{id: exercise} from data/exercises/<topic>.json."""
    return {e['id']: e for d in _shards('exercises') for e in d}


def version(q, n, vs):
    """Question q as its version n (1-based; 0 is the original), named <id>.v<n>."""
    v = (vs.get(q['id']) or [None] * n)[n - 1] if n else None
    if not v:
        return q
    out = dict(q, id=f"{q['id']}.v{n}")
    for k in ('q', 'a', 'ar', 'eg'):
        if v.get(k):
            out[k] = v[k]
    if v.get('q'):                       # a translation of the original would give the old numbers
        for k in ('ar', 'eg'):
            if not v.get(k):
                out.pop(k, None)
    return out


def fmt(q, topics, full=False, lang=None):
    t = topics.get(q['topic'], {}).get('name', q['topic'])
    lines = [f"[{q['id']}] {t} · {q['level']} · {q['type']}", f"Q: {q['q']}"]
    if lang and q.get(lang):
        lines.append(f'({lang}) {q[lang]}')
    if full:
        lines.append('Strong-answer points:')
        lines += [f'  {i + 1}. {p}' for i, p in enumerate(q['a'])]
        links = q.get('learn') or []
        if not links:
            tp = topics.get(q['topic'], {})
            links = [{'kind': 'lesson', **x} for x in (tp.get('lessons') or [])[:1]] + \
                    [{'kind': 'lab', **x} for x in (tp.get('labs') or [])[:1]]
        for l in links:
            lines.append(f"  Learn ({l.get('kind', 'lesson')}): {l.get('title')} {l.get('url')}")
    return '\n'.join(lines)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    sub.add_parser('topics'), sub.add_parser('roles')
    p = sub.add_parser('pick')
    p.add_argument('--role'), p.add_argument('--level', choices=list(LEVELS)), p.add_argument('--topic')
    p.add_argument('-n', type=int, default=5), p.add_argument('--seed', type=int), p.add_argument('--match')
    p.add_argument('--match-file', help='a file holding the job post or CV text (- reads stdin)')
    p.add_argument('--ids', help='question ids to ask first, comma-separated')
    p.add_argument('--behavioral', action='store_true', help='end with one behavioral question')
    p.add_argument('--no-vary', action='store_true', help='always the original numbers')
    s = sub.add_parser('show'); s.add_argument('ids', nargs='+'); s.add_argument('--lang', choices=['ar', 'eg'])
    f = sub.add_parser('search'); f.add_argument('text')
    for x in (p, s, f):
        x.add_argument('--json', action='store_true')
    a = ap.parse_args()
    qs, topics, roles = load('questions'), load('topics'), load('roles')
    if a.cmd == 'topics':
        c = Counter(q['topic'] for q in qs)
        for k, n in c.most_common():
            print(f"{k:<20} {n:>4}  {topics.get(k, {}).get('name', k)}")
        return
    if a.cmd == 'roles':
        c = Counter(r for q in qs for r in q['roles'])
        for k, n in c.most_common():
            print(f"{k:<22} {n:>4}  {roles.get(k, k)}")
        return
    if a.cmd == 'show':
        by, vs = {q['id']: q for q in qs}, variants()
        found, missing = [], []
        for i in a.ids:
            base, _, n = i.partition('.v')
            if base in by and (not n or (n.isdigit() and int(n) <= len(vs.get(base, [])))):
                found.append(version(by[base], int(n or 0), vs))
            else:
                missing.append(i)
        if a.json:
            print(json.dumps(found, ensure_ascii=False, indent=1))
        else:
            print('\n\n'.join(fmt(q, topics, True, a.lang) for q in found))
        if missing:
            sys.exit(f'not found: {", ".join(missing)}')
        return
    if a.cmd == 'search':
        t = a.text.lower()
        hits = [q for q in qs if t in q['q'].lower() or any(t in x.lower() for x in q['a'])]
        print(json.dumps(hits, ensure_ascii=False, indent=1) if a.json else '\n'.join(fmt(q, topics) for q in hits[:40]))
        return
    pool = [q for q in qs if q['topic'] != 'behavioral']
    if a.role:
        ids = {r for q in qs for r in q['roles']}
        if a.role not in ids:                    # accept a role title too ("RF engineer")
            words = set(re.findall(r'[a-z]+', a.role.lower())) - {'engineer', 'and', 'the'}
            best = max(ids, key=lambda k: len(words & set(re.findall(r'[a-z]+', (k + ' ' + str(roles.get(k, ''))).lower()))))
            if not words & set(re.findall(r'[a-z]+', (best + ' ' + str(roles.get(best, ''))).lower())):
                sys.exit(f"unknown role {a.role!r}; run `questions.py roles` for the ids")
            print(f"(role {a.role!r} -> {best})", file=sys.stderr)
            a.role = best
        pool = [q for q in pool if a.role in q['roles']]
    if a.level:
        pool = [q for q in pool if q['level'] in LEVELS[a.level]]
    if a.topic:
        want = set(a.topic.split(','))
        pool = [q for q in pool if q['topic'] in want]
    rnd = random.Random(a.seed)
    if a.match_file:
        a.match = (sys.stdin.read() if a.match_file == '-' else Path(a.match_file).read_text(errors='replace'))
    if a.match:
        ranked = rank(pool, a.match)
        out, per = [], Counter()
        for q in ranked:                         # at most 2 per topic, so one interview covers ground
            if per[q['topic']] < 2:
                out.append(q); per[q['topic']] += 1
            if len(out) >= a.n:
                break
    else:
        rnd.shuffle(pool)
        out, seen = [], set()
        for q in pool:                           # one per topic first, then fill
            if q['topic'] not in seen:
                out.append(q); seen.add(q['topic'])
            if len(out) >= a.n:
                break
        out += [q for q in pool if q not in out][:a.n - len(out)]
    if a.ids:
        by = {q['id']: q for q in qs}
        first = [by[i] for i in a.ids.split(',') if i.strip() in by]
        missing = [i for i in a.ids.split(',') if i.strip() not in by]
        if missing:
            print(f"(not found: {', '.join(missing)})", file=sys.stderr)
        out = first + [q for q in out if q not in first][:max(0, a.n - len(first))]
    if a.behavioral:
        b = [q for q in qs if q['topic'] == 'behavioral' and (not a.level or q['level'] in LEVELS[a.level])]
        if b:
            out.append(rnd.choice(b))
    vs = {} if a.no_vary else variants()
    out = [version(q, rnd.randint(0, len(vs[q['id']])), vs) if q['id'] in vs else q for q in out]
    print(json.dumps(out, ensure_ascii=False, indent=1) if a.json else '\n\n'.join(fmt(q, topics) for q in out))


if __name__ == '__main__':
    main()
