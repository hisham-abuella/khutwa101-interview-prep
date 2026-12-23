#!/usr/bin/env python3
"""Copy the Interview Prep app, its data, audio and in-browser models from a Khutwa101 checkout.

    python3 tools/sync_from_khutwa101.py --src /path/to/khutwa101-checkout

The app in this repo is the same one that runs at https://khutwa101.com/interview-prep/, with the
same folder layout (interview-prep/, ar/interview-prep/, eg/interview-prep/, vendor/, audio/interview/,
assets/brand/), so its relative paths work unchanged. Two edits are made to the copied pages:
  * the GoatCounter page counter is removed (the local app makes no request to any other site), and
  * the local add-on (interview-prep/local/addon.css + addon.js: Claude, whiteboard, code pad) is linked.
It also writes data/ (the question bank as plain JSON, for the skill and for anyone building on it).

Files that live only in this repo (server/, skills/, interview-prep/local/, docs) are never touched.
Standard library only.
"""
import argparse
import json
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP_FILES = ['index.html', 'app.js', 'board.js', 'mlite-worker.js', 'app.css', 'i18n.js', 'data.json', 'q-ar.json', 'q-eg.json']
VENDOR_DIRS = ['ort-1.31.0-dev', 'transformers-4.3.2', 'pdfjs-6.5.438', 'models']
BRAND = ['assets/brand/mark.svg', 'assets/brand/favicon-16.png', 'assets/brand/favicon-32.png',
         'assets/brand/favicon-48.png', 'assets/brand/apple-touch-icon.png', 'assets/brand/icon-512.png',
         'assets/brand/og-image.png', 'logo.png', 'logo-light.png', 'favicon.ico']
PAGES = {'interview-prep/index.html': '../', 'ar/interview-prep/index.html': '../../',
         'eg/interview-prep/index.html': '../../'}
GOAT = re.compile(r'\s*<script data-goatcounter=[^>]*></script>')


def copy(src: Path, dst: Path):
    dst.parent.mkdir(parents=True, exist_ok=True)
    if not dst.exists() or dst.stat().st_size != src.stat().st_size or dst.read_bytes() != src.read_bytes():
        shutil.copy2(src, dst)
        return 1
    return 0


def patch_page(html: str, up: str) -> str:
    html, n = GOAT.subn('', html)
    css = f'<link rel="stylesheet" href="{up}interview-prep/local/addon.css">'
    js = f'<script src="{up}interview-prep/local/addon.js"></script>'
    if css not in html:
        html = html.replace('</head>', css + '\n</head>', 1)
    if js not in html:
        html = re.sub(r'(<script src="[^"]*app\.js"></script>)', lambda m: m.group(1) + '\n' + js, html, count=1)
    assert js in html and css in html, 'could not link the local add-on'
    return html


def export_data(src: Path):
    d = json.loads((src / 'interview-prep' / 'data.json').read_text())
    tr = json.loads((src / 'content' / 'interview' / 'questions-ar.json').read_text())
    out = ROOT / 'data'
    out.mkdir(exist_ok=True)
    qs = []
    for q in d['questions']:
        t = tr.get(q['id'], {})
        qs.append({**{k: q[k] for k in ('id', 'topic', 'level', 'type', 'roles', 'q', 'a')},
                   'ar': t.get('ar'), 'eg': t.get('eg'), 'learn': d['learn'].get(q['id'], [])})
    files = {'questions.json': qs, 'topics.json': d['topics'], 'roles.json': d['roles'],
             'reported.json': d['reported'], 'names.json': d['names'],
             'lines.json': d['lines']}
    for name, obj in files.items():
        (out / name).write_text(json.dumps(obj, ensure_ascii=False, indent=1) + '\n')
    return len(qs)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--src', required=True, type=Path, help='a Khutwa101 checkout')
    ap.add_argument('--no-audio', action='store_true', help='skip the recorded voice clips (~110 MB)')
    a = ap.parse_args()
    src = a.src.expanduser().resolve()
    if not (src / 'interview-prep' / 'app.js').exists():
        sys.exit(f'{src} is not a Khutwa101 checkout (no interview-prep/app.js)')
    # This repo names no companies (legal): no company list, picker, greetings or company-tagged questions.
    # Copying the app from a site that still has them would bring them back, so refuse until it does not.
    sd = json.loads((src / 'interview-prep' / 'data.json').read_text())
    if sd.get('companies') or any(r.get('company') or r.get('url') for r in sd.get('reported', [])) or "$('company')" in (src / 'interview-prep' / 'app.js').read_text():
        sys.exit('The site still names companies (data.json companies, reported company/url, or the app\'s company picker). '
                 'Remove them there first (TODO-website.md), or this sync would put them back here.')
    n = 0
    app = src / 'interview-prep'
    for f in APP_FILES:
        n += copy(app / f, ROOT / 'interview-prep' / f)
    for sub in ('mascot', 'ml'):
        for f in sorted((app / sub).iterdir()):
            if f.is_file():
                n += copy(f, ROOT / 'interview-prep' / sub / f.name)
    for page in PAGES:
        if page != 'interview-prep/index.html':
            n += copy(src / page, ROOT / page)
    for page, up in PAGES.items():                 # patch after copying, from the source each time
        p = ROOT / page
        p.write_text(patch_page((src / page).read_text(), up))
    # fonts: the one stylesheet the pages use, and the font files it names
    fonts = set()
    for page in PAGES:
        fonts |= set(re.findall(r'vendor/fonts/([^"]+\.css)', (src / page).read_text()))
    for css in fonts:
        n += copy(src / 'vendor' / 'fonts' / css, ROOT / 'vendor' / 'fonts' / css)
        for u in re.findall(r'url\(["\']?([^"\')]+)', (src / 'vendor' / 'fonts' / css).read_text()):
            n += copy(src / 'vendor' / 'fonts' / u, ROOT / 'vendor' / 'fonts' / u)
    for v in VENDOR_DIRS:
        for f in sorted((src / 'vendor' / v).rglob('*')):
            if f.is_file() and f.name != '.DS_Store':
                n += copy(f, ROOT / 'vendor' / f.relative_to(src / 'vendor'))
    for b in BRAND:
        if (src / b).exists():
            n += copy(src / b, ROOT / 'assets' / 'brand' / Path(b).name)
    audio = json.loads((app / 'data.json').read_text())['audio']
    extra = ROOT / 'audio' / 'interview' / 'extra.json'     # clips recorded in this repository: keep them listed
    if extra.exists():
        mine = ROOT / 'interview-prep' / 'data.json'           # this repository's copy, never the site's
        d = json.loads(mine.read_text()); have = set(d['audio'])
        d['audio'] += [k for k in json.loads(extra.read_text())['audio'] if k not in have and (ROOT / 'audio' / 'interview' / f'{k}.mp3').exists()]
        mine.write_text(json.dumps(d, ensure_ascii=False, separators=(',', ':')))
    missing = 0
    if not a.no_audio:
        for key in audio:                          # only clips that passed review are listed in data.json
            f = src / 'audio' / 'interview' / f'{key}.mp3'
            if f.exists():
                n += copy(f, ROOT / 'audio' / 'interview' / f'{key}.mp3')
            else:
                missing += 1
    q = export_data(src)
    import apply_overrides                         # this repository's corrections (data/overrides.json)
    apply_overrides.main()
    print(f'synced from {src}: {n} files changed, {q} questions, '
          + ('audio skipped (--no-audio)' if a.no_audio else f'{len(audio) - missing} audio clips')
          + (f', {missing} clips listed but missing in the source' if missing else ''))


if __name__ == '__main__':
    main()
