"""Any service or local server that speaks the OpenAI-style chat-completions API.

That covers local servers (LM Studio, llama.cpp's llama-server, vLLM, Jan) and hosted ones (OpenAI,
Google Gemini's OpenAI-compatible endpoint, OpenRouter, Groq, Mistral, Together, DeepSeek, ...).
Presets in registry.py fill in the address and the environment variable that holds the key.
"""
import json
import os

from .base import Provider, ProviderError, REVIEW_SCHEMA, prompt
from .http import HttpError, post


class OpenAICompatProvider(Provider):
    kind = 'openai-compatible'

    def __init__(self, model=None, base_url=None, key_env=None, local=False, vision=False, name=None, **_):
        if not model:
            raise ProviderError(f'Name a model for {name or "this provider"}, e.g. --ai {name or "openai"}:<model>')
        if not base_url:
            raise ProviderError('No base URL: pass --base-url')
        super().__init__(model)
        self.kind = name or self.kind
        self.base = base_url.rstrip('/')
        self.key = os.environ.get(key_env, '') if key_env else ''
        if key_env and not self.key and not local:
            raise ProviderError(f'Set {key_env} in the terminal that starts the server.')
        self.local, self.vision = bool(local), bool(vision)
        self.fmt = 'json_schema'                 # downgraded once if the server refuses it

    @property
    def label(self):
        return f'{self.kind}: {self.model}' + (' (on this computer)' if self.local else '')

    def _headers(self):
        return {'Authorization': f'Bearer {self.key}'} if self.key else {}

    def _user(self, p, text):
        im = self.image(p) if self.vision else None
        if not im:
            return text
        return [{'type': 'text', 'text': text},
                {'type': 'image_url', 'image_url': {'url': f'data:{im[0]};base64,{im[1]}'}}]

    def _review_raw(self, p):
        msgs = [{'role': 'system', 'content': prompt('interviewer')},
                {'role': 'user', 'content': self._user(p, self.review_prompt(p))}]
        for fmt in [f for f in ('json_schema', 'json_object', None) if self._at_or_below(f)]:
            body = {'model': self.model, 'messages': msgs}
            if fmt == 'json_schema':
                body['response_format'] = {'type': 'json_schema',
                                           'json_schema': {'name': 'review', 'schema': REVIEW_SCHEMA, 'strict': True}}
            elif fmt == 'json_object':
                body['response_format'] = {'type': 'json_object'}
            try:
                r = post(self.base + '/chat/completions', body, self._headers())
            except HttpError as e:
                if e.code in (400, 422) and fmt:     # this server does not take that response_format
                    self.fmt = 'json_object' if fmt == 'json_schema' else None
                    continue
                raise
            self.fmt = fmt
            ch = (r.get('choices') or [{}])[0]
            return (ch.get('message') or {}).get('content') or ''
        raise ProviderError('The server refused every request format.')

    def _at_or_below(self, f):
        order = ['json_schema', 'json_object', None]
        return order.index(f) >= order.index(self.fmt)

    def _chat_raw(self, p):
        msgs = [{'role': 'system', 'content': prompt('interviewer')},
                {'role': 'user', 'content': self._user(p, self.context(p) + '\n\n' + prompt('chat'))},
                {'role': 'assistant', 'content': 'Understood. I have the question, the points and their work.'}]
        msgs += [{'role': r, 'content': t} for r, t in self.chat_turns(p)]
        with post(self.base + '/chat/completions', {'model': self.model, 'messages': msgs, 'stream': True},
                  self._headers(), stream=True) as r:
            for line in r:
                line = line.decode(errors='replace').strip()
                if not line.startswith('data:'):
                    continue
                data = line[5:].strip()
                if data == '[DONE]':
                    break
                try:
                    ch = (json.loads(data).get('choices') or [{}])[0]
                except ValueError:
                    continue
                piece = (ch.get('delta') or {}).get('content')
                if piece:
                    yield piece
