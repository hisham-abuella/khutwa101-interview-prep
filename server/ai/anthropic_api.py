"""Claude through the official Anthropic Python SDK (`pip install anthropic`).

Credentials: `ant auth login` (browser sign-in to a Claude Console account, no key to copy), or the
ANTHROPIC_API_KEY environment variable. Billed to that Console organization.
"""
import json

from .base import Provider, ProviderError, REVIEW_SCHEMA, prompt


class AnthropicProvider(Provider):
    kind = 'anthropic'
    vision = True

    def __init__(self, model=None, effort='medium', **_):
        super().__init__(model or 'claude-opus-5-5')
        try:
            import anthropic
        except ImportError as e:
            raise ProviderError('The anthropic package is not installed: pip install anthropic') from e
        self.anthropic = anthropic
        self.client = anthropic.Anthropic()        # ANTHROPIC_API_KEY, or the `ant auth login` profile
        self.effort = effort
        self.system = [{'type': 'text', 'text': prompt('interviewer'), 'cache_control': {'type': 'ephemeral'}}]

    def _common(self):
        # If a safety classifier declines, the API re-runs the request on the model Anthropic
        # recommends for that case, inside the same call.
        return dict(model=self.model, system=self.system, betas=['server-side-fallback-2026-07-01'],
                    fallbacks='default')

    def _user(self, p, text):
        im = self.image(p)
        img = [{'type': 'image', 'source': {'type': 'base64', 'media_type': im[0], 'data': im[1]}}] if im else []
        return img + [{'type': 'text', 'text': text}]

    def _review_raw(self, p):
        r = self.client.beta.messages.create(
            **self._common(), max_tokens=16000,
            output_config={'effort': self.effort, 'format': {'type': 'json_schema', 'schema': REVIEW_SCHEMA}},
            messages=[{'role': 'user', 'content': self._user(p, self.review_prompt(p))}])
        if r.stop_reason == 'refusal':
            raise ProviderError('Claude declined to review this answer.')
        if r.stop_reason == 'max_tokens':
            raise ProviderError('The review was cut off. Try again.')
        return json.loads(next(b.text for b in r.content if b.type == 'text'))

    def _chat_raw(self, p):
        msgs = [{'role': 'user', 'content': self._user(p, self.context(p) + '\n\n' + prompt('chat'))},
                {'role': 'assistant', 'content': 'Understood. I have the question, the points and their work.'}]
        msgs += [{'role': r, 'content': t} for r, t in self.chat_turns(p)]
        with self.client.beta.messages.stream(**self._common(), max_tokens=64000,
                                              output_config={'effort': self.effort}, messages=msgs) as s:
            yield from s.text_stream
            if s.get_final_message().stop_reason == 'refusal':
                yield '\n\n(Claude declined to continue this.)'
