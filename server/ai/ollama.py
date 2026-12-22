"""A model on this computer through Ollama (https://ollama.com), using its native API.

Everything stays on this computer. `ollama pull <model>` first; the server runs at
http://127.0.0.1:11434 (OLLAMA_HOST to change it). The native API is used rather than Ollama's
OpenAI-compatible one because only it honours num_ctx (context size), keep_alive (how long the model
stays in memory) and a JSON schema for the review.
"""
import json
import os
import shlex
import subprocess
from urllib.parse import urlparse

from .base import Provider, ProviderError, REVIEW_SCHEMA, prompt
from .http import get, post


def _before_model(model):
    """Run the K101_BEFORE_MODEL command, if set, and wait for it, before a call that loads a model.

    A hook for a memory check of your own, for example a script that waits until enough memory is
    free. {model} in the command becomes the model name, which is also in K101_MODEL. A non-zero
    exit stops the call, with the command's message shown in the app.
    """
    cmd = os.environ.get('K101_BEFORE_MODEL', '').strip()
    if not cmd:
        return
    argv = [a.replace('{model}', model) for a in shlex.split(cmd)]
    try:
        r = subprocess.run(argv, env={**os.environ, 'K101_MODEL': model}, stdin=subprocess.DEVNULL,
                           capture_output=True, text=True)
    except OSError as e:
        raise ProviderError(f'K101_BEFORE_MODEL could not start: {e}') from e
    if r.returncode:
        raise ProviderError('K101_BEFORE_MODEL said not to load the model now: '
                            + (r.stderr or r.stdout or f'exit code {r.returncode}').strip()[-400:])


class OllamaProvider(Provider):
    kind = 'ollama'
    local = True

    def __init__(self, model=None, num_ctx=16384, keep_alive='5m', vision=None, **_):
        super().__init__(model or 'qwen3:8b')
        host = os.environ.get('OLLAMA_HOST', '127.0.0.1:11434')
        self.base = host if host.startswith('http') else 'http://' + host
        # "on this computer" only when Ollama really is here; OLLAMA_HOST may name another machine
        self.local = urlparse(self.base).hostname in ('127.0.0.1', 'localhost', '::1')
        self.num_ctx, self.keep_alive = int(num_ctx), keep_alive
        try:                                     # never unload a model someone else already had loaded
            self.was_loaded = any(m.get('name') == self.model or m.get('model') == self.model
                                  for m in get(self.base + '/api/ps', timeout=5).get('models', []))
        except Exception:                        # noqa: BLE001
            self.was_loaded = True
        if vision is None:                       # ask Ollama what the model can do
            try:
                caps = post(self.base + '/api/show', {'model': self.model}, timeout=10).get('capabilities') or []
                vision = 'vision' in caps
            except Exception:                    # noqa: BLE001 - reported on first real call instead
                vision = False
        self.vision = bool(vision)

    def _loaded(self):
        try:
            return any(m.get('name') == self.model or m.get('model') == self.model
                       for m in get(self.base + '/api/ps', timeout=5).get('models', []))
        except Exception:                        # noqa: BLE001
            return False

    @property
    def label(self):
        return f"Ollama {self.model} ({'on this computer' if self.local else 'at ' + self.base})"

    def _msgs(self, p, text, turns=()):
        user = {'role': 'user', 'content': text}
        raw = self.image_bytes(p) if self.vision else None
        if raw:
            user['images'] = [self.image(p)[1]]
        return ([{'role': 'system', 'content': prompt('interviewer')}, user]
                + [{'role': r, 'content': t} for r, t in turns])

    def _call(self, msgs, stream, fmt=None):
        if not self._loaded():                   # a model already in memory costs no new memory
            _before_model(self.model)
        body = {'model': self.model, 'messages': msgs, 'stream': stream, 'keep_alive': self.keep_alive,
                'options': {'num_ctx': self.num_ctx}}
        if fmt:
            body['format'] = fmt
        return post(self.base + '/api/chat', body, stream=stream)

    def _review_raw(self, p):
        r = self._call(self._msgs(p, self.review_prompt(p)), False, REVIEW_SCHEMA)
        return r.get('message', {}).get('content', '')

    def _chat_raw(self, p):
        turns = self.chat_turns(p)
        msgs = self._msgs(p, self.context(p) + '\n\n' + prompt('chat'),
                          [('assistant', 'Understood. I have the question, the points and their work.')] + turns)
        with self._call(msgs, True) as r:
            for line in r:
                if line.strip():
                    j = json.loads(line)
                    yield j.get('message', {}).get('content', '')
                    if j.get('done'):
                        break

    def close(self):
        if self.was_loaded:
            return
        try:
            post(self.base + '/api/chat', {'model': self.model, 'messages': [], 'keep_alive': 0}, timeout=30)
        except Exception:                        # noqa: BLE001
            pass
