"""What every AI provider does for Interview Prep, and the parts they share.

The in-browser (WASM) models do the work that must stay on the learner's device and be instant:
speech to text (Whisper), when the candidate starts and stops talking (Silero VAD), reading a PDF
(pdf.js) and matching an answer to the strong-answer points (MiniLM embeddings). They cannot tell a
right answer from a confident wrong one on the same topic, read a whiteboard, or ask a follow-up.
That is the AI provider's job, through two calls:

  review(p) -> {"covered": [bool per point], "mistakes": [str], "feedback": str, "follow_up": str}
  chat(p)   -> an iterator of text pieces (the interviewer's reply, streamed)

`p` is the payload the app sends (question, points, answer, optional whiteboard PNG and code).
A provider subclass implements `_review_raw` and `_chat_raw`; everything else is shared here so
all providers see the same prompts and return the same, validated shape.
"""
import base64
import binascii
import json
import re
from pathlib import Path

PROMPTS = Path(__file__).resolve().parents[1] / 'prompts'
REVIEW_SCHEMA = {
    'type': 'object',
    'properties': {
        'covered': {'type': 'array', 'items': {'type': 'boolean'},
                    'description': 'one entry per strong-answer point, in order'},
        'mistakes': {'type': 'array', 'items': {'type': 'string'}},
        'feedback': {'type': 'string'},
        'follow_up': {'type': 'string'},
        'board_marks': {'type': 'array', 'description': 'blocks on their whiteboard that are wrong',
                        'items': {'type': 'object', 'additionalProperties': False, 'required': ['block', 'note'],
                                  'properties': {'block': {'type': 'string'}, 'note': {'type': 'string'}}}},
        'board_missing': {'type': 'array', 'description': 'blocks their whiteboard diagram should have but does not',
                          'items': {'type': 'object', 'additionalProperties': False, 'required': ['label', 'after'],
                                    'properties': {'label': {'type': 'string'}, 'after': {'type': 'string'}}}},
    },
    'required': ['covered', 'mistakes', 'feedback', 'follow_up', 'board_marks', 'board_missing'],
    'additionalProperties': False,
}


def prompt(name):
    return (PROMPTS / f'{name}.md').read_text()


class ProviderError(RuntimeError):
    """A failure to show the learner as is (already in plain words)."""


class Provider:
    kind = 'base'          # registry name: anthropic, claude-code, ollama, openai, ...
    local = False          # True when the model runs on this computer (nothing leaves it)
    vision = False         # True when the model can read the whiteboard image

    def __init__(self, model):
        self.model = model

    @property
    def label(self):
        return f'{self.kind}: {self.model}' if self.model else self.kind

    def info(self):
        return {'kind': self.kind, 'model': self.model, 'label': self.label, 'local': self.local,
                'vision': self.vision}

    # ---- shared prompt building
    def context(self, p):
        pts = '\n'.join(f'{i + 1}. {x}' for i, x in enumerate(p.get('points') or []))
        out = [f"Role: {p.get('role') or 'wireless / DSP engineer'}; level: {p.get('level') or 'not given'}",
               f"Topic: {p.get('topic') or ''}", f"Question: {p.get('question') or ''}",
               'Strong-answer points (from the question bank):\n'
               + (pts or '(none: a question reported by a candidate; judge it yourself)'),
               "Candidate's answer (typed, or transcribed from speech on their device):\n"
               + ((p.get('answer') or '').strip() or '(no written answer)')]
        code = p.get('code') or {}
        if (code.get('text') or '').strip():
            out.append(f"Candidate's code ({code.get('lang') or 'code'}):\n```\n{code['text'][:20000]}\n```")
            if (code.get('output') or '').strip():
                out.append(f"Output when they ran it:\n```\n{code['output'][:4000]}\n```")
        if (p.get('diagram') or '').strip():
            out.append("Candidate's block diagram on the whiteboard (blocks and arrows, as text):\n" + p['diagram'][:3000])
        ex = p.get('exercise') if isinstance(p.get('exercise'), dict) else None
        if ex:
            out.append('The practice exercises shown with this question, and their answer keys (judge any diagram or '
                       'code the candidate made for them against these. If there is a debugging "scenario", also judge '
                       'their approach from "picked_in_order", the checks they chose in order: did they start with cheap, '
                       'informative checks, split the problem, and avoid the low-value ones? Say so in the feedback, without a score):\n'
                       + json.dumps(ex, ensure_ascii=False)[:12000])
        if p.get('image'):
            out.append('The candidate also drew on a whiteboard: the image is attached.' if self.vision else
                       'The candidate drew on a whiteboard, but this model cannot see images: judge the rest.')
        return '\n\n'.join(out)

    def review_prompt(self, p):
        n = len(p.get('points') or [])
        return (self.context(p) + '\n\n' + prompt('review')
                + f'\n\nReturn only a JSON object with the keys covered ({n} booleans), mistakes, feedback, follow_up, board_marks, board_missing.')

    def chat_turns(self, p):
        """[(role, text)] after the context: earlier turns, then the new message."""
        turns = [(m['role'], m['text'][:8000]) for m in p.get('history') or []
                 if m.get('role') in ('user', 'assistant') and (m.get('text') or '').strip()]
        turns.append(('user', (p.get('message') or '').strip()[:8000] or 'Go on.'))
        return turns

    @staticmethod
    def image(p):
        """(media_type, base64) of the whiteboard, or None. Validated."""
        u = p.get('image')
        if not u:
            return None
        head, _, b64 = u.partition(',')
        if head not in ('data:image/png;base64', 'data:image/jpeg;base64'):
            raise ProviderError('The whiteboard image must be a PNG or JPEG.')
        try:
            binascii.a2b_base64(b64)
        except binascii.Error as e:
            raise ProviderError('The whiteboard image is damaged.') from e
        return head[5:-7], b64

    @staticmethod
    def image_bytes(p):
        im = Provider.image(p)
        return base64.b64decode(im[1]) if im else None

    # ---- the two calls
    def review(self, p):
        n = len(p.get('points') or [])
        raw = self._review_raw(p)
        obj = raw if isinstance(raw, dict) else parse_json(raw)
        return validate_review(obj, n)

    def chat(self, p):
        yield from self._chat_raw(p)

    def _review_raw(self, p):                    # -> dict, or text holding a JSON object
        raise NotImplementedError

    def _chat_raw(self, p):                      # -> iterator of str
        raise NotImplementedError

    def close(self):                             # free what the provider holds (e.g. unload a local model)
        pass


def parse_json(text):
    """The JSON object in a model's reply, tolerating code fences and text around it."""
    if not isinstance(text, str):
        raise ProviderError('The model returned no text.')
    t = re.sub(r'^```(?:json)?\s*|\s*```$', '', text.strip())
    try:
        return json.loads(t)
    except ValueError:
        pass
    m = re.search(r'\{.*\}', text, re.S)
    if m:
        try:
            return json.loads(m.group(0))
        except ValueError:
            pass
    raise ProviderError('The model did not return valid JSON for the review. A larger model, or one with '
                        'structured output, does better: see docs/ai-models.md.')


def validate_review(obj, n):
    if not isinstance(obj, dict):
        raise ProviderError('The review was not a JSON object.')
    cov = obj.get('covered')
    if not isinstance(cov, list):
        cov = []
    cov = [bool(x) if not isinstance(x, str) else x.strip().lower() in ('true', 'yes', '1') for x in cov]
    ok = len(cov) == n
    cov = (cov + [False] * n)[:n]
    mis = obj.get('mistakes') if isinstance(obj.get('mistakes'), list) else []
    return {'covered': cov, 'covered_ok': ok,
            'mistakes': [str(m)[:600] for m in mis if str(m).strip()][:8],
            'feedback': str(obj.get('feedback') or '')[:4000],
            'follow_up': str(obj.get('follow_up') or '')[:600],
            'board_marks': _pairs(obj.get('board_marks'), 'block', 'note'),
            'board_missing': _pairs(obj.get('board_missing'), 'label', 'after')}


def _pairs(v, a, b):
    """The review's whiteboard notes: a short list of {a, b} strings, anything else dropped."""
    out = []
    for x in v if isinstance(v, list) else []:
        if isinstance(x, dict) and str(x.get(a) or '').strip():
            out.append({a: str(x[a])[:60], b: str(x.get(b) or '')[:140]})
    return out[:8]
