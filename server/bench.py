#!/usr/bin/env python3
"""Measure how well an AI model grades interview answers, before you trust it as your interviewer.

    python3 server/bench.py --ai ollama:qwen3:8b               # 24 questions x 3 answers = 72 reviews
    python3 server/bench.py --ai anthropic --limit 8           # a quick look (paid models ask first)
    python3 server/bench.py --ai claude-code --kinds wrong     # only the confidently wrong answers
    python3 server/bench.py --compare                          # the table of every run saved so far

Test set: server/bench/grade_set.json. For each question it holds three answers written in a
candidate's voice, never copied from the points:
  strong   covers every strong-answer point          (expected: all points covered)
  partial  covers the points listed in "partial"     (expected: exactly those)
  wrong    on topic, fluent and confidently wrong    (expected: none, and mistakes found)
The wrong answers are what the in-browser model (MiniLM) cannot catch: it measures topic, not
truth. That is the main thing an AI interviewer adds, so it is weighted most in the verdict.

Measured, per model:
  point accuracy   share of points judged the same way as the labels
  right band       share of answers whose score lands in the right feedback band (>=67%, 34-66%, <34%)
  wrong caught     share of wrong answers scored under 34% with at least one mistake named
  strong credited  share of strong answers scored 67% or more
  bad output       share of reviews that were not valid JSON or had the wrong number of points
  seconds          median time per review
The same answers through the site's keyword check (no AI) are the baseline line in the table.
Results are saved in server/bench/results/<provider>-<model>.json.
"""
import argparse
import json
import random
import re
import statistics
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
import ai  # noqa: E402

RESULTS = HERE / 'bench' / 'results'
STOP = set(('the and for with that this from what when which into than then them they your have must should would '
            'there their about over under each more most less very also only such both like make made using used '
            "uses does into were been being its it's not can how why").split())


def band(x):
    return 'high' if x >= .67 else 'mid' if x >= .34 else 'low'


# ---- the site's keyword check (interview-prep/app.js covers()), as the no-AI baseline
def _stem(w):
    return re.sub(r'[^a-z0-9]', '', w.lower())[:5]


def _terms(p):
    ws = re.findall(r'[A-Za-z][A-Za-z0-9-]*|\d+(?:\.\d+)?', p)
    keep = [w for w in ws if re.search(r'\d', w) or (len(w) > 3 and w.lower() not in STOP) or re.fullmatch(r'[A-Z]{2,}', w)]
    return list(dict.fromkeys(_stem(w) for w in keep))


def keyword_covers(point, answer):
    t = _terms(point)
    if not t:
        return False
    a = {_stem(w) for w in re.findall(r'[A-Za-z][A-Za-z0-9-]*|\d+(?:\.\d+)?', answer)}
    return sum(x in a for x in t) >= max(1, -(-len(t) // 2))


def cases(limit, kinds, seed):
    qs = {q['id']: q for q in json.loads((ROOT / 'data' / 'questions.json').read_text())}
    items = [x for x in json.loads((HERE / 'bench' / 'grade_set.json').read_text()) if x['id'] in qs]
    random.Random(seed).shuffle(items)
    out = []
    for x in items[:limit]:
        q = qs[x['id']]
        n = len(q['a'])
        lab = {'strong': [True] * n, 'partial': [i in x['partial'] for i in range(n)], 'wrong': [False] * n}
        text = {'strong': x['strong'], 'partial': x['partial_text'], 'wrong': x['wrong']}
        for k in kinds:
            out.append({'id': q['id'], 'kind': k, 'labels': lab[k], 'q': q, 'answer': text[k]})
    return out


def score(rows):
    if not rows:
        return {}
    pts = [(a == b) for r in rows if r.get('covered') for a, b in zip(r['covered'], r['labels'])]
    sc = lambda r: sum(r['covered']) / len(r['covered']) if r.get('covered') else 0   # noqa: E731
    exp = lambda r: sum(r['labels']) / len(r['labels'])                               # noqa: E731
    wrong = [r for r in rows if r['kind'] == 'wrong']
    strong = [r for r in rows if r['kind'] == 'strong']
    ok = [r for r in rows if r.get('covered') is not None]
    secs = [r['secs'] for r in rows if r.get('secs') is not None]
    return {
        'n': len(rows),
        'point_accuracy': round(sum(pts) / len(pts), 3) if pts else None,
        'right_band': round(sum(band(sc(r)) == band(exp(r)) for r in ok) / len(ok), 3) if ok else None,
        'wrong_caught': round(sum(bool(sc(r) < .34 and (r.get('mistakes') or r.get('baseline'))) for r in wrong) / len(wrong), 3) if wrong else None,
        'strong_credited': round(sum(sc(r) >= .67 for r in strong) / len(strong), 3) if strong else None,
        'bad_output': round(sum(not r.get('valid') for r in rows) / len(rows), 3),
        'seconds': round(statistics.median(secs), 1) if secs else None,
    }


def verdict(s):
    if not s or s.get('right_band') is None:
        return 'no result'
    if s['bad_output'] > .1:
        return 'not reliable: too many broken reviews'
    if (s.get('wrong_caught') or 0) >= .85 and s['right_band'] >= .8:
        return 'good interviewer'
    if (s.get('wrong_caught') or 0) >= .6 and s['right_band'] >= .65:
        return 'usable: check its grading now and then'
    return 'weak: use it for chat and hints, not for grading'


def table(runs):
    cols = ['point_accuracy', 'right_band', 'wrong_caught', 'strong_credited', 'bad_output', 'seconds']
    head = f"{'model':38} {'n':>3} " + ' '.join(f'{c.replace("_", " "):>15}' for c in cols) + '  verdict'
    print(head)
    print('-' * len(head))
    for name, s in runs:
        v = lambda c: '' if s.get(c) is None else (f'{s[c]:.0%}' if c != 'seconds' else f'{s[c]:.1f}')  # noqa: E731
        print(f"{name[:38]:38} {s.get('n', 0):>3} " + ' '.join(f'{v(c):>15}' for c in cols) + '  ' + (verdict(s) if name != 'baseline: keywords (no AI)' else ''))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--ai', help='provider[:model], as for serve.py')
    ap.add_argument('--base-url'), ap.add_argument('--key-env'), ap.add_argument('--agent-cmd')
    ap.add_argument('--limit', type=int, default=24, help='questions to use (3 reviews each by default)')
    ap.add_argument('--kinds', default='strong,partial,wrong')
    ap.add_argument('--seed', type=int, default=7, help='same seed, same questions: runs stay comparable')
    ap.add_argument('--yes', action='store_true', help="don't ask before using a paid online model")
    ap.add_argument('--compare', action='store_true', help='print the table of saved runs and stop')
    a = ap.parse_args()
    if a.compare or not a.ai:
        runs = [(f"{d['provider']}", d['summary']) for d in
                (json.loads(f.read_text()) for f in sorted(RESULTS.glob('*.json')))] if RESULTS.exists() else []
        if not runs:
            sys.exit('No saved runs yet. Start with: python3 server/bench.py --ai <provider>[:<model>]')
        table(runs)
        return
    kinds = [k for k in a.kinds.split(',') if k in ('strong', 'partial', 'wrong')]
    todo = cases(a.limit, kinds, a.seed)
    try:
        prov, why = ai.make(a.ai, base_url=a.base_url, key_env=a.key_env, agent_cmd=a.agent_cmd)
    except ai.ProviderError as e:
        sys.exit(f'AI provider: {e}')
    if not prov:
        sys.exit(f'No provider: {why}')
    if not prov.local and not a.yes:
        if input(f'{len(todo)} reviews with {prov.label} (online, billed to your account if paid). Go ahead? [y/N] ').strip().lower() != 'y':
            sys.exit('Stopped.')
    base = [{**c, 'covered': [keyword_covers(p, c['answer']) for p in c['q']['a']], 'valid': True, 'baseline': True, 'secs': None}
            for c in todo]
    rows = []
    print(f'{prov.label}: {len(todo)} reviews', flush=True)
    try:
        for i, c in enumerate(todo, 1):
            p = {'question': c['q']['q'], 'points': c['q']['a'], 'topic': c['q']['topic'], 'level': c['q']['level'],
                 'answer': c['answer']}
            t0 = time.monotonic()
            try:
                r = prov.review(p)
                row = {**c, 'covered': r['covered'], 'valid': r['covered_ok'], 'mistakes': r['mistakes'],
                       'secs': time.monotonic() - t0}
            except Exception as e:                # noqa: BLE001  (a timeout or a broken reply counts as a failed review)
                row = {**c, 'covered': None, 'valid': False, 'error': str(e)[:200], 'secs': time.monotonic() - t0}
            rows.append(row)
            got = '' if row['covered'] is None else ''.join('x' if v else '.' for v in row['covered'])
            want = ''.join('x' if v else '.' for v in c['labels'])
            print(f"[{i}/{len(todo)}] {c['id']:<18} {c['kind']:<7} got {got or 'ERROR':<8} want {want:<8} {row['secs']:.1f}s", flush=True)
    except KeyboardInterrupt:
        print('stopped early; scoring what ran')
    finally:
        prov.close()
    s, b = score(rows), score(base[:len(rows)])
    RESULTS.mkdir(parents=True, exist_ok=True)
    name = re.sub(r'[^A-Za-z0-9._-]+', '-', f'{prov.kind}-{prov.model or "default"}')
    (RESULTS / f'{name}.json').write_text(json.dumps({'provider': prov.label, 'when': time.strftime('%Y-%m-%d'),
        'seed': a.seed, 'summary': s, 'rows': [{k: r.get(k) for k in ('id', 'kind', 'labels', 'covered', 'mistakes', 'secs', 'error')} for r in rows]}, indent=1))
    print()
    table([('baseline: keywords (no AI)', b), (prov.label, s)])
    print(f'\nVerdict for {prov.label}: {verdict(s)}. Saved to {RESULTS / (name + ".json")}')


if __name__ == '__main__':
    main()
