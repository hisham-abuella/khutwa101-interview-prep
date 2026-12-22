#!/usr/bin/env python3
"""Draw an interviewer expression sheet (a 3x3 WebP) from one neutral face, with a local image-edit model.

Khutwa101 used it for interview-prep/mascot/hisham-interview.webp; for your own mascot set
MASCOT_SRC (a 3x3 directions sheet whose centre cell is the neutral face, or one neutral image),
MASCOT_OUT, MASCOT_MODEL and MASCOT_CLI, and MASCOT_LOOK to describe your character (hair, face, clothes).

A 3x3 sheet in the same style and framing as the mascot sheets in interview-prep/mascot/:
  talk-a  talk-b  listen
  think   impressed  hmm
  encourage  concern  proud
(order = EX in interview-prep/app.js; keep them in step).

Each frame is an edit of the neutral face (centre cell of hisham-directions.webp) with the local
Qwen Image Edit 2511 model in Draw Things, on a green background that is keyed out afterwards.
Frames are matched to the reference's head size and position so the sheets swap without a jump.

    tools/mascot_sheet.py              # draw missing frames, then build the sheet
    tools/mascot_sheet.py --only think --seed 7   # re-roll one frame
    tools/mascot_sheet.py --build      # rebuild the sheet from the frames on disk

Memory: draws one frame at a time; run it on its own, never beside a voice model or a large
language model. Needs Pillow (pip install pillow) and Draw Things with its CLI (draw-things-cli).
"""
import argparse, os, pathlib, subprocess, sys
from PIL import Image, ImageFilter

ROOT = pathlib.Path(__file__).resolve().parents[1]
SRC = pathlib.Path(os.environ.get('MASCOT_SRC', ROOT / 'interview-prep' / 'mascot' / 'hisham-directions.webp'))
OUT = pathlib.Path(os.environ.get('MASCOT_OUT', ROOT / 'interview-prep' / 'mascot' / 'my-interview.webp'))
WORK = pathlib.Path(os.environ.get('MASCOT_WORK', pathlib.Path.home() / '.cache' / 'k101-mascot'))
CLI = os.environ.get('MASCOT_CLI', 'draw-things-cli')
MODEL = os.environ.get('MASCOT_MODEL', 'qwen_image_edit_2511_q8p.ckpt')
GREEN = (0, 255, 0)
CELL = 360

LOOK = os.environ.get('MASCOT_LOOK', 'the same hair, face, glasses and clothes')   # describe your character
KEEP = ('Edit this cartoon avatar. Keep exactly the same person and drawing: same art style, thick dark '
        'outlines, flat colours, ' + LOOK + ', same '
        'size and position, facing the viewer, plain solid bright green background. Change only the facial '
        'expression{extra}: ')
EX = [
    ('talk-a', 'mouth half open in the middle of a word, as if talking, relaxed friendly eyes looking at the viewer'),
    ('talk-b', 'mouth open wider saying "ah", talking clearly, friendly eyes looking at the viewer'),
    ('listen', 'listening attentively, soft closed-mouth smile, eyebrows slightly raised, eyes on the viewer'),
    ('think', 'thinking hard, eyes looking up and to the side, lips pressed together, one hand touching the chin'),
    ('impressed', 'impressed, eyebrows raised high, bright eyes, small open smile, as if saying "nice!"'),
    ('hmm', 'a doubtful "hmm", one eyebrow raised, mouth pulled to one side'),
    ('encourage', 'warm encouraging smile, gentle eyes, head tilted slightly'),
    ('concern', 'kind and concerned, eyebrows tilted up in the middle, small sympathetic smile'),
    ('proud', 'proud and happy, big smile, giving a thumbs up with one hand'),
]
HANDS = {'think', 'proud'}


def key(im):
    """Green screen -> alpha, with despill on the soft edge."""
    im = im.convert('RGB'); px = im.load(); w, h = im.size
    out = Image.new('RGBA', im.size); po = out.load()
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            d = g - max(r, b)                 # how green this pixel is
            a = 255 if d < 40 else 0 if d > 110 else int(255 * (110 - d) / 70)
            if a and d > 0: g = max(r, b) + min(d, 10)
            po[x, y] = (r, g, b, a)
    a = out.getchannel('A').filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(.6))
    out.putalpha(a)
    return out


def reference():
    WORK.mkdir(parents=True, exist_ok=True)
    ref = WORK / 'ref.png'
    cell = Image.open(SRC).convert('RGBA').crop((CELL, CELL, 2 * CELL, 2 * CELL))   # the "center" gaze
    bg = Image.new('RGBA', cell.size, GREEN + (255,)); bg.alpha_composite(cell)
    bg.convert('RGB').resize((1024, 1024), Image.LANCZOS).save(ref)
    return ref, cell.getchannel('A').getbbox()


def draw(name, prompt, ref, seed):
    out = WORK / f'{name}.png'
    extra = ' and add the hand described' if name in HANDS else ''
    cmd = [CLI, 'generate', '--local', '--offline', '--model', MODEL, '--image', str(ref), '--width', '1024',
           '--height', '1024', '--seed', str(seed), '--prompt', KEEP.format(extra=extra) + prompt, '--output', str(out)]
    print(f'[{name}] drawing (seed {seed})', flush=True)
    subprocess.run(cmd, check=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
    return out


def fit(frame, box):
    """Scale and place a keyed frame so its head matches the reference cell's bounding box."""
    k = key(Image.open(frame).resize((CELL * 2, CELL * 2), Image.LANCZOS))
    fb = k.getchannel('A').point(lambda v: 255 if v > 128 else 0).getbbox()
    k = k.crop(fb)
    s = (box[2] - box[0]) / k.width                       # match width (hair to hair): hands can add height
    k = k.resize((max(1, round(k.width * s)), max(1, round(k.height * s))), Image.LANCZOS)
    cell = Image.new('RGBA', (CELL, CELL))
    cell.alpha_composite(k, (box[0], min(box[1], CELL - k.height)) if k.height <= CELL else (box[0], 0))
    return cell


def build(box):
    sheet = Image.new('RGBA', (CELL * 3, CELL * 3))
    for i, (name, _) in enumerate(EX):
        f = WORK / f'{name}.png'
        if not f.exists(): sys.exit(f'missing frame {f}; draw it first')
        sheet.alpha_composite(fit(f, box), ((i % 3) * CELL, (i // 3) * CELL))
    sheet.save(OUT, 'WEBP', quality=86, method=6)
    sheet.save(WORK / 'sheet-preview.png')
    print(f'{OUT.relative_to(ROOT)}: {OUT.stat().st_size // 1024} KB  (preview {WORK / "sheet-preview.png"})')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--only', nargs='*'); ap.add_argument('--seed', type=int, default=1101)
    ap.add_argument('--build', action='store_true', help='only rebuild the sheet from frames on disk')
    a = ap.parse_args()
    ref, box = reference()
    if not a.build:
        for name, prompt in EX:
            if a.only and name not in a.only: continue
            if not a.only and (WORK / f'{name}.png').exists(): continue
            draw(name, prompt, ref, a.seed)
    build(box)


if __name__ == '__main__':
    main()
