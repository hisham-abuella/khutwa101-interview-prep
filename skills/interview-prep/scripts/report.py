#!/usr/bin/env python3
"""Turn a mock interview run in chat into a report to keep or share: HTML, and PDF when a Chromium
browser (Chrome, Edge, Chromium, Brave) is installed to print it.

    report.py session.json                       # -> session.html and session.pdf next to it
    report.py session.json --out ~/Desktop/my-interview.pdf

session.json (Claude writes it during the interview):
{
  "name": "Hala", "role": "PHY algorithms", "level": "Engineer",
  "questions": [
    {"id": "sampling-001",                      # optional: fills question, points and lessons from the bank
     "question": "...", "points": ["..."],       # needed when there is no id
     "answer": "what the candidate said",
     "covered": [true, false, ...],              # one per point
     "feedback": "...", "mistakes": ["..."], "follow_up": "...",
     "images": ["/path/to/whiteboard.png"],      # optional: drawings or block diagrams they shared
     "code": {"lang": "python", "text": "...", "output": "..."}}
  ]
}
Standard library only. The PDF uses the browser's own print engine (headless, no network).
"""
import argparse
import base64
import datetime
import html
import json
import mimetypes
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
BROWSERS = ['google-chrome', 'chrome', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser',
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
            '/Applications/Chromium.app/Contents/MacOS/Chromium',
            '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
            r'C:\Program Files\Google\Chrome\Application\chrome.exe',
            r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe']
CSS = """
@page{margin:16mm 14mm} body{font:11pt/1.45 -apple-system,'Segoe UI','Libre Franklin',sans-serif;color:#111;max-width:820px;margin:24px auto;padding:0 16px}
header{display:flex;align-items:center;gap:12px;border-bottom:2px solid #e8a838;padding-bottom:8px}
header img{width:40px;height:40px} header div{display:grid} header span{color:#555;font-size:10pt}
.score{margin-left:auto;font:700 22pt sans-serif;color:#0f1b2d}
h1{font-size:20pt;margin:12px 0 2px} .meta{color:#555;margin:0 0 10px}
section{border-top:1px solid #ddd;padding-top:10px;margin-top:14px}
h2{font-size:12pt;color:#926311;margin:0 0 4px} h3{font-size:10pt;text-transform:uppercase;letter-spacing:.04em;color:#555;margin:10px 0 2px}
.q{font-weight:600;margin:0} .ans{white-space:pre-wrap;margin:0}
img.board{width:100%;max-height:120mm;object-fit:contain;border:1px solid #ccc;border-radius:6px;break-inside:avoid;margin:4px 0}
pre{font:9pt/1.4 ui-monospace,Menlo,Consolas,monospace;background:#f5f5f2;border:1px solid #ddd;border-radius:6px;padding:6px 8px;white-space:pre-wrap;break-inside:avoid}
ul.pts{list-style:none;padding:0;margin:0} ul.pts li{margin:2px 0} ul.pts .hit{color:#2f6b55}
.note{margin-top:8px;padding:6px 10px;border-left:3px solid #e8a838;background:#faf6ec} .note p,.note ul{margin:4px 0}
footer{margin-top:18px;border-top:1px solid #ddd;padding-top:6px;color:#777;font-size:9pt}
a{color:#926311}
"""


def e(s):
    return html.escape(str(s or ''))


def data_url(path):
    p = Path(path).expanduser()
    if not p.is_file():
        return None
    mt = mimetypes.guess_type(p.name)[0] or 'image/png'
    if not mt.startswith('image/'):
        return None
    return f'data:{mt};base64,' + base64.b64encode(p.read_bytes()).decode()


def build(s):
    bank = {q['id']: q for q in json.loads((ROOT / 'data' / 'questions.json').read_text())}
    topics = json.loads((ROOT / 'data' / 'topics.json').read_text())
    secs, scores = [], []
    qs = s.get('questions') or []
    for i, x in enumerate(qs):
        b = bank.get(x.get('id') or '', {})
        pts = x.get('points') or b.get('a') or []
        cov = (list(x.get('covered') or []) + [False] * len(pts))[:len(pts)]
        sc = sum(map(bool, cov)) / len(pts) if pts else None
        if sc is not None:
            scores.append(sc)
        topic = topics.get(b.get('topic', ''), {}).get('name', x.get('topic', ''))
        imgs = ''.join(f'<img class="board" src="{u}" alt="Whiteboard">' for u in map(data_url, x.get('images') or []) if u)
        code = x.get('code') or {}
        links = b.get('learn') or []
        parts = [f"<h2>Question {i + 1} of {len(qs)}{' · ' + e(topic) if topic else ''}{f' · {round(sc * 100)}%' if sc is not None else ''}</h2>",
                 f"<p class=\"q\">{e(x.get('question') or b.get('q'))}</p>",
                 f"<h3>Your answer</h3><p class=\"ans\">{e(x.get('answer')) or '—'}</p>"]
        if imgs:
            parts.append(f'<h3>Whiteboard</h3>{imgs}')
        if (code.get('text') or '').strip():
            parts.append(f"<h3>Code ({e(code.get('lang') or 'code')})</h3><pre>{e(code['text'])}</pre>"
                         + (f"<pre>{e(code['output'])}</pre>" if code.get('output') else ''))
        if pts:
            parts.append('<h3>Strong-answer points</h3><ul class="pts">' + ''.join(
                f"<li class=\"{'hit' if c else ''}\">{'✓' if c else '○'} {e(p)}</li>" for p, c in zip(pts, cov)) + '</ul>')
        if x.get('feedback') or x.get('mistakes'):
            parts.append(f"<div class=\"note\"><b>Interviewer feedback</b><p>{e(x.get('feedback'))}</p>"
                         + (('<ul>' + ''.join(f'<li>{e(m)}</li>' for m in x['mistakes']) + '</ul>') if x.get('mistakes') else '') + '</div>')
        if x.get('follow_up'):
            parts.append(f"<div class=\"note\"><b>Follow-up</b><p>{e(x['follow_up'])}</p></div>")
        if links:
            parts.append('<h3>Learn more on Khutwa101</h3><p>' + ' · '.join(
                f"<a href=\"{e(l['url'])}\">{e(l.get('title'))}</a>" for l in links if str(l.get('url', '')).startswith('https://')) + '</p>')
        secs.append('<section>' + ''.join(parts) + '</section>')
    avg = round(sum(scores) / len(scores) * 100) if scores else 0
    mark = data_url(ROOT / 'assets' / 'brand' / 'mark.svg') or ''
    when = s.get('date') or datetime.date.today().strftime('%d %B %Y')
    name = s.get('name')
    meta = ' · '.join(e(v) for v in (s.get('role'), s.get('level')) if v)
    return f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Interview report{' · ' + e(name) if name else ''}</title>
<style>{CSS}</style></head><body>
<header>{f'<img src="{mark}" alt="">' if mark else ''}<div><b>Khutwa 101 · Interview Prep</b><span>{e(when)}</span></div><span class="score">{avg}%</span></header>
<h1>{e(name + ', here is how it went') if name else 'Here is how it went'}</h1><p class="meta">{meta}</p>
{''.join(secs)}
<footer>khutwa101.com/interview-prep · Free mock interviews for wireless and DSP roles</footer></body></html>"""


def browser():
    for b in BROWSERS:
        p = shutil.which(b) or (b if Path(b).exists() else None)
        if p:
            return p
    return None


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('session', type=Path)
    ap.add_argument('--out', type=Path, help='PDF path (default: next to session.json)')
    a = ap.parse_args()
    s = json.loads(a.session.read_text())
    pdf = (a.out or a.session.with_suffix('.pdf')).expanduser()
    page = pdf.with_suffix('.html')
    page.write_text(build(s))
    print(f'HTML: {page}')
    b = browser()
    if not b:
        print('No Chrome, Edge or Chromium found: open the HTML file and use Print > Save as PDF.')
        return
    with tempfile.TemporaryDirectory() as prof:
        r = subprocess.run([b, '--headless=new', '--disable-gpu', '--no-first-run', '--no-pdf-header-footer',
                            f'--user-data-dir={prof}', f'--print-to-pdf={pdf}', page.resolve().as_uri()],
                           capture_output=True, text=True, timeout=120)
    if pdf.exists() and pdf.stat().st_size > 0:
        print(f'PDF: {pdf}')
    else:
        sys.exit('The browser could not print the PDF: open the HTML file and use Print > Save as PDF.\n' + (r.stderr or '')[-400:])


if __name__ == '__main__':
    main()
