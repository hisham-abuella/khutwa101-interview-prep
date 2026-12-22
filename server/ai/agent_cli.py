"""Any coding agent or AI command-line tool as the interviewer: you give the command, it gets the prompt.

    python3 server/serve.py --ai agent --agent-cmd "my-agent --print"             # prompt on stdin
    python3 server/serve.py --ai agent --agent-cmd "my-agent --file {prompt_file}"

The command is split like a shell line (no shell runs it) and started once per review or chat reply,
in a throwaway folder. The prompt reaches it in one of three ways:
  {prompt}        replaced by the whole prompt, as one argument (other users can see it in `ps`)
  {prompt_file}   replaced by the path of a file holding the prompt (./prompt.md in that folder)
  neither         the prompt is written to its standard input
Its standard output is the reply. For a review the prompt asks for a JSON object, and the JSON is
taken from the reply even with text or code fences around it.

With --vision, the whiteboard image is saved as ./whiteboard.png (or .jpg) in that folder and the
prompt asks the agent to read it; use it only with an agent that can open image files. Without
--vision the agent gets the block diagram as text, as other text-only models do.

The agent runs with its own sign-in and its own tool permissions. Give it a mode that does not edit
files or run commands where you can: the prompt holds the candidate's answer and code, and an agent
told to act on text could act on what is written there.
"""
import shlex
import shutil
import subprocess
import tempfile
from pathlib import Path

from .base import Provider, ProviderError, prompt


class AgentCLIProvider(Provider):
    kind = 'agent'

    def __init__(self, model=None, cmd=None, vision=None, local=None, timeout=600, **_):
        super().__init__(model)
        if not (cmd or '').strip():
            raise ProviderError('--ai agent needs the command to run: --agent-cmd "<command> {prompt}"')
        self.argv = shlex.split(cmd)
        if not shutil.which(self.argv[0]):
            raise ProviderError(f'The agent command "{self.argv[0]}" is not on PATH.')
        self.vision = bool(vision)
        self.local = bool(local)                  # True only for an agent whose model runs here
        self.timeout = timeout
        self.name = Path(self.argv[0]).name

    @property
    def label(self):
        return f'agent: {self.name}' + (f' ({self.model})' if self.model else '')

    def _run(self, text, p):
        with tempfile.TemporaryDirectory(prefix='k101-') as td:
            raw = self.image_bytes(p) if self.vision else None
            if raw:
                ext = 'png' if raw[:4] == b'\x89PNG' else 'jpg'
                (Path(td) / f'whiteboard.{ext}').write_bytes(raw)
                text += f'\n\nThe whiteboard drawing is the file ./whiteboard.{ext}: read it first.'
            text = prompt('interviewer') + '\n\n' + text
            pf = Path(td) / 'prompt.md'
            pf.write_text(text)
            argv, stdin = [], text
            for a in self.argv:
                if '{prompt}' in a or '{prompt_file}' in a:
                    stdin = None
                argv.append(a.replace('{prompt_file}', str(pf)).replace('{prompt}', text))
            try:
                r = subprocess.run(argv, input=stdin, cwd=td, capture_output=True, text=True,
                                   timeout=self.timeout, stdin=None if stdin is not None else subprocess.DEVNULL)
            except subprocess.TimeoutExpired as e:
                raise ProviderError(f'The agent ({self.name}) took over {self.timeout // 60} minutes.') from e
            except OSError as e:
                raise ProviderError(f'Could not start the agent ({self.name}): {e}') from e
            if r.returncode:
                raise ProviderError(f'The agent ({self.name}) failed: '
                                    + (r.stderr or r.stdout or f'exit code {r.returncode}').strip()[-600:])
            out = r.stdout.strip()
            if not out:
                raise ProviderError(f'The agent ({self.name}) printed nothing.')
            return out

    def _review_raw(self, p):
        return self._run(self.review_prompt(p), p)

    def _chat_raw(self, p):
        turns = self.chat_turns(p)
        hist = '\n\n'.join(f"{'Candidate' if r == 'user' else 'Interviewer'}: {t}" for r, t in turns[:-1])
        text = (self.context(p) + '\n\n' + prompt('chat') + ('\n\nThe conversation so far:\n' + hist if hist else '')
                + '\n\nCandidate: ' + turns[-1][1] + '\n\nReply as the interviewer, in plain text.')
        yield self._run(text, p)
