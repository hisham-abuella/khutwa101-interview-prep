"""Claude through your local Claude Code (`claude -p`), with whatever it is signed in with.

No API key: it uses your Claude Code login. Each call starts `claude -p` in a throwaway folder with
no tools except Read (only when there is a whiteboard image to read, and only inside that folder).
"""
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

from .base import Provider, ProviderError, REVIEW_SCHEMA, prompt


class ClaudeCodeProvider(Provider):
    kind = 'claude-code'
    vision = True

    def __init__(self, model=None, **_):
        super().__init__(model)
        self.bin = shutil.which('claude')
        if not self.bin:
            raise ProviderError('Claude Code (`claude`) is not on PATH: https://claude.com/claude-code')

    @property
    def label(self):
        return 'Claude Code' + (f' ({self.model})' if self.model else '')

    def _run(self, p, text, schema=None):
        with tempfile.TemporaryDirectory(prefix='k101-') as td:
            tools = []
            raw = self.image_bytes(p)
            if raw:
                ext = 'png' if raw[:4] == b'\x89PNG' else 'jpg'
                (Path(td) / f'whiteboard.{ext}').write_bytes(raw)
                text += f'\n\nThe whiteboard drawing is the file ./whiteboard.{ext}: read it first.'
                tools = ['Read']
            cmd = [self.bin, '-p', '--no-session-persistence', '--output-format', 'json',
                   '--append-system-prompt', prompt('interviewer'), '--tools', ','.join(tools)]
            if tools:
                cmd += ['--allowedTools', 'Read(./**)']
            if self.model:
                cmd += ['--model', self.model]
            if schema:
                cmd += ['--json-schema', json.dumps(schema)]
            try:
                r = subprocess.run(cmd, input=text, cwd=td, capture_output=True, text=True, timeout=600)
            except subprocess.TimeoutExpired as e:
                raise ProviderError('Claude Code took over 10 minutes.') from e
            try:
                out = json.loads(r.stdout)
            except ValueError:
                raise ProviderError((r.stderr or r.stdout or 'claude -p failed').strip()[-600:]) from None
            if r.returncode or out.get('is_error'):
                raise ProviderError(str(out.get('result') or r.stderr or 'claude -p failed')[:600])
            if schema:
                so = out.get('structured_output')
                return so if isinstance(so, dict) else out.get('result', '')
            return out.get('result', '')

    def _review_raw(self, p):
        return self._run(p, self.review_prompt(p), REVIEW_SCHEMA)

    def _chat_raw(self, p):
        turns = self.chat_turns(p)
        hist = '\n\n'.join(f"{'Candidate' if r == 'user' else 'Interviewer'}: {t}" for r, t in turns[:-1])
        text = (self.context(p) + '\n\n' + prompt('chat') + ('\n\nThe conversation so far:\n' + hist if hist else '')
                + '\n\nCandidate: ' + turns[-1][1] + '\n\nReply as the interviewer.')
        yield self._run(p, text)
