#!/usr/bin/env python3
"""Run Khutwa101 Interview Prep on your own computer, with an AI model as the interviewer.

    python3 server/serve.py                              # auto: Claude if available, else the app alone
    python3 server/serve.py --ai ollama:qwen3:8b         # a model on this computer: nothing leaves it
    python3 server/serve.py --ai anthropic               # Claude (ant auth login, or ANTHROPIC_API_KEY)
    python3 server/serve.py --ai claude-code             # Claude through your Claude Code login
    python3 server/serve.py --ai openai:<model>          # or gemini:, openrouter:, groq:, lmstudio:, ...
    python3 server/serve.py --ai agent --agent-cmd "<command>"   # any agent or AI CLI (prompt on stdin)
    python3 server/serve.py --ai off                     # the app alone, exactly as on khutwa101.com
    python3 server/serve.py --allow-run                  # also let the code pad run Python (and Octave, if installed) here

The in-browser (WASM) models keep doing their jobs on the learner's device: speech to text, voice
detection, PDF reading and point matching. The AI model adds what they cannot: judging whether an
answer is right, reading the whiteboard and code, asking a follow-up and talking it through. Every
provider is listed in server/ai/registry.py; docs/ai-models.md says which to pick, and
server/bench.py measures any of them on the labelled answers in server/bench/.

Safety: listens on 127.0.0.1 only, refuses requests whose Host is not this address (so a web page
cannot reach it through DNS rebinding), and every /api call needs a token. The server writes it into the app's page
only when the browser opens that page itself (a top-level navigation, which the browser marks in
Sec-Fetch headers that no script can set), so neither another website nor code run in the code pad's
workers can obtain it. It is kept in a private file (~/.config/khutwa101-interview-prep/token, mode
600) so open tabs keep working after a restart; --new-token makes a new one. An old start link with
#k101=… also still works. Nothing goes to an AI model until you switch it on in the app,
which lists what is sent. Code runs (--allow-run) are off by default, time- and memory-limited, in a
throwaway folder, and on macOS in a sandbox (see run_code); elsewhere they need --allow-run-unsandboxed.
Standard library only, plus the provider's own package where one is needed (anthropic).
"""
import argparse
import http.server
import json
import mimetypes
import re
import os
import secrets
import signal
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ai  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
MAX_BODY = 8 * 1024 * 1024
CSP = ("default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; "
       "font-src 'self' data:; img-src 'self' data: blob:; connect-src 'self' https://openrouter.ai https://api.anthropic.com http://127.0.0.1:11434 http://localhost:11434; media-src 'self' blob:; "
       "worker-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'")
mimetypes.add_type('text/javascript', '.mjs')
mimetypes.add_type('application/wasm', '.wasm')
mimetypes.add_type('image/webp', '.webp')
mimetypes.add_type('font/ttf', '.ttf')
mimetypes.add_type('font/woff2', '.woff2')


# ---------------------------------------------------------------- code pad: run Python or Octave (opt-in)
OCTAVE = shutil.which('octave-cli') or shutil.which('octave')
RUN = {'python': ('main.py', lambda: [sys.executable, '-I', 'main.py']),
       'octave': ('main.m', lambda: [OCTAVE, '--no-gui', '--no-window-system', '--norc', '--quiet', 'main.m'])}


# On macOS, code from the pad runs in a sandbox (sandbox-exec): no network or local sockets; no writing outside its
# own folder; no reading the home folder, other volumes or other apps' temporary files (only its folder and the
# interpreter's own files); no starting other programs or processes, no messages to apps or system services, no
# signals to other processes, no reading terminals. Memory is watched, and the run is stopped above 2 GB.
# Elsewhere there is no sandbox: --allow-run then also needs --allow-run-unsandboxed.
SANDBOX = '/usr/bin/sandbox-exec' if sys.platform == 'darwin' and os.path.exists('/usr/bin/sandbox-exec') else None
MAX_RSS_KB = 2 * 1024 * 1024


def _profile(fork):
    return ('(version 1)(allow default)'
            '(deny network*)'
            '(deny file-write* (require-not (subpath (param "WORK"))))'
            '(allow file-write* (literal "/dev/null"))'
            '(deny file-read* (subpath (param "HOME")) (subpath "/Volumes") (subpath "/private/var/folders"))'
            '(allow file-read* (subpath (param "WORK")) (subpath (param "PREFIX")) (subpath (param "BASE")))'
            '(allow file-read-metadata (subpath (param "HOME")) (subpath "/private/var/folders"))'
            '(deny file-read* (regex #"^/dev/(tty|pty)"))'
            '(deny signal (target others))'
            '(deny mach-lookup)(deny appleevent-send)(deny user-preference-write)'
            + ('' if fork else '(deny process-fork)'))


def _prefixes(lang):
    if lang == 'octave' and OCTAVE:
        b = Path(os.path.realpath(OCTAVE)).parent.parent
        return str(b), str(b)
    return os.path.realpath(sys.prefix), os.path.realpath(sys.base_prefix)


def run_code(lang, code):
    name, cmd = RUN[lang]
    with tempfile.TemporaryDirectory(prefix='k101-run-') as td:
        td = os.path.realpath(td)
        (Path(td) / name).write_text(code)
        argv = cmd()
        posix = os.name == 'posix'
        if posix:   # files and output ~50 MB at most, 20 s of CPU
            argv = ['/bin/sh', '-c', 'ulimit -f 100000 -t 20 2>/dev/null; exec "$@"', 'sh', *argv]
        if SANDBOX:
            pre, base = _prefixes(lang)
            argv = [SANDBOX, '-p', _profile(fork=lang == 'octave'), '-D', f'WORK={td}', '-D', f'HOME={os.path.realpath(Path.home())}',
                    '-D', f'PREFIX={pre}', '-D', f'BASE={base}', *argv]
        env = {'PATH': os.environ.get('PATH', ''), 'MPLBACKEND': 'Agg', 'HOME': td, 'TMPDIR': td, 'MPLCONFIGDIR': td}
        t0 = time.monotonic()
        # its own process group, so anything it starts in the background is stopped with it
        # output goes to files (outside the sandbox's folder), so a process left running cannot hold the run open
        with tempfile.TemporaryFile() as fo, tempfile.TemporaryFile() as fe:
            pr = subprocess.Popen(argv, cwd=td, stdin=subprocess.DEVNULL, stdout=fo, stderr=fe, env=env, start_new_session=posix)
            rc, note, end = None, '', time.monotonic() + 15
            while rc is None:                       # wait, watching the time and the memory it uses
                try:
                    rc = pr.wait(timeout=0.25)
                except subprocess.TimeoutExpired:
                    if time.monotonic() > end:
                        rc, note = -1, '\nStopped after 15 seconds.'
                    elif _rss_kb(pr.pid) > MAX_RSS_KB:
                        rc, note = -1, '\nStopped: it used more than 2 GB of memory.'
            _kill_group(pr)
            pr.wait()
            out, err = (_tail(f, 20000) for f in (fo, fe))
        return {'stdout': out, 'stderr': (err + note)[-8000:], 'code': rc, 'ms': round((time.monotonic() - t0) * 1000)}


def _tail(f, n):
    f.seek(0, 2); size = f.tell(); f.seek(max(0, size - n * 4))
    return f.read().decode('utf-8', 'replace')[-n:]


def _kill_group(pr):
    try:
        os.killpg(pr.pid, signal.SIGKILL) if os.name == 'posix' else pr.kill()
    except (ProcessLookupError, PermissionError, OSError):
        pass


def _rss_kb(pid):
    try:
        return int(subprocess.run(['ps', '-o', 'rss=', '-p', str(pid)], capture_output=True, text=True, timeout=2).stdout.strip() or 0)
    except (OSError, ValueError, subprocess.SubprocessError):
        return 0


# ---------------------------------------------------------------- HTTP
TOKEN_FILE = Path.home() / '.config' / 'khutwa101-interview-prep' / 'token'


def token(new=False):
    """The key the app's page sends with every /api call, kept between runs in a file only you can read."""
    try:
        if not new and TOKEN_FILE.is_file() and not TOKEN_FILE.is_symlink() and TOKEN_FILE.stat().st_uid == os.getuid() and TOKEN_FILE.stat().st_mode & 0o077 == 0:
            t = TOKEN_FILE.read_text().strip()
            if len(t) >= 32 and t.replace('-', '').replace('_', '').isalnum():
                return t
        TOKEN_FILE.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        t = secrets.token_urlsafe(32)
        tmp = TOKEN_FILE.with_name(f'.token-{secrets.token_hex(4)}')   # private from the first byte
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, 'O_NOFOLLOW', 0), 0o600)
        with os.fdopen(fd, 'w') as f:
            f.write(t)
        os.replace(tmp, TOKEN_FILE)
        return t
    except OSError:
        return secrets.token_urlsafe(32)          # no writable home: a key for this run only


class Handler(http.server.SimpleHTTPRequestHandler):
    server_version = 'k101-interview'
    sys_version = ''

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(ROOT), **kw)

    def log_message(self, fmt, *args):
        if (self.path.startswith('/api/') and not self.path.startswith('/api/board/sync')) or getattr(self, '_status', 200) >= 400:
            sys.stderr.write('%s %s\n' % (self.log_date_time_string(), fmt % args))

    def send_response(self, code, message=None):
        self._status = code
        super().send_response(code, message)

    def end_headers(self):
        self.send_header('Content-Security-Policy', CSP)
        self.send_header('Permissions-Policy', 'camera=(), microphone=(self), geolocation=(), payment=(), usb=()')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        if self.path.startswith('/api/'):
            self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def _host_ok(self):
        host = self.headers.get('Host', '')
        return host in self.server.hosts

    def _json(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if not self._host_ok():
            return self.send_error(421, 'Use http://127.0.0.1 or http://localhost')
        path = urllib.parse.urlsplit(self.path).path
        if path in ('/', '/index.html'):
            return self._redirect('/interview-prep/')
        if path in ('/ar/', '/ar/index.html', '/eg/', '/eg/index.html'):
            return self._redirect(path[:4] + 'interview-prep/')
        if path == '/api/status':
            eng = self.server.engine
            return self._json(200, {'ai': eng.info() if eng else None, 'why': self.server.why,
                                    'run_python': self.server.allow_run, 'run_sandboxed': bool(SANDBOX), 'run_octave': bool(self.server.allow_run and OCTAVE)})
        if path.startswith('/api/'):
            return self.send_error(404)
        # check the file that would actually be served (after %-decoding and ..), not the raw URL
        try:
            rel = Path(self.translate_path(self.path)).resolve().relative_to(ROOT)
        except ValueError:
            return self.send_error(404)
        if rel.parts and (rel.parts[0].lower() in ('server', 'tools', 'skills')
                          or rel.parts[0].lower().startswith('interview-session')   # the skill's session files
                          or any(p.startswith('.') for p in rel.parts)):
            return self.send_error(404)
        page = ROOT / rel / 'index.html' if (ROOT / rel).is_dir() else ROOT / rel
        if (path.endswith('/') or path.endswith('/index.html')) and page.name == 'index.html' and page.parent.name == 'interview-prep' and page.is_file() and self._navigation():
            return self._page_with_token(page)
        return super().do_GET()

    do_HEAD = do_GET

    def _navigation(self):
        """The browser itself is opening this page in a tab: scripts cannot set these headers, and a
        fetch() from a page or worker sends Sec-Fetch-Mode cors/same-origin, not navigate."""
        h = self.headers
        if h.get('Sec-Fetch-Mode') != 'navigate' or h.get('Sec-Fetch-Dest') != 'document':
            return False
        site = h.get('Sec-Fetch-Site')
        if site in ('none', 'same-origin'):
            return True
        # Coming back from the OpenRouter sign-in (?code=&state=), or the 127.0.0.1 -> localhost step
        # before it (?k101-or=): a navigation from another site. The page then only finishes or
        # offers the sign-in (local/byok.js); other sites still cannot read the page or its token.
        q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
        return site in ('cross-site', 'same-site') and (('code' in q and 'state' in q) or 'k101-or' in q)

    def _page_with_token(self, page):
        meta = f'<meta name="k101-token" content="{self.server.token}">'.encode()
        body = page.read_bytes().replace(b'<head>', b'<head>' + meta, 1)
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def _redirect(self, to):
        self.send_response(302)
        self.send_header('Location', to)
        self.send_header('Content-Length', '0')
        self.end_headers()

    def do_POST(self):
        if not self._host_ok():
            return self.send_error(421)
        origin = self.headers.get('Origin')
        if origin and urllib.parse.urlsplit(origin).netloc not in self.server.hosts:
            return self._json(403, {'error': 'cross-site request refused'})
        if not secrets.compare_digest(self.headers.get('X-K101-Token', '').encode('utf-8', 'replace'), self.server.token.encode()):
            return self._json(403, {'error': 'missing or wrong token: reload the page (open it in the browser, not through a script)'})
        n = int(self.headers.get('Content-Length') or 0)
        if n > MAX_BODY:
            return self._json(413, {'error': 'too large (whiteboard image or code over 8 MB)'})
        try:
            p = json.loads(self.rfile.read(n) or b'{}')
        except ValueError:
            return self._json(400, {'error': 'bad JSON'})
        if not isinstance(p, dict):
            return self._json(400, {'error': 'expected a JSON object'})
        path = urllib.parse.urlsplit(self.path).path
        if path == '/api/run':
            if not self.server.allow_run:
                return self._json(403, {'error': 'Code runs are off. Start the server with --allow-run.'})
            lang = p.get('lang')
            if lang not in RUN or (lang == 'octave' and not OCTAVE):
                return self._json(400, {'error': 'Python runs here; Octave too when it is installed'})
            return self._json(200, run_code(lang, str(p.get('code') or '')[:200000]))
        if path == '/api/model/before':
            # The page is about to call Ollama itself (local/byok.js): run the K101_BEFORE_MODEL memory
            # check first, as the server does before its own model calls. Waits as long as the hook does.
            model = str(p.get('model') or '')
            if not re.fullmatch(r'[A-Za-z0-9][\w.:/-]{0,119}', model):
                return self._json(400, {'error': 'bad model name'})
            try:
                from ai.ollama import _before_model
                _before_model(model)
            except Exception as e:               # noqa: BLE001 - the hook's own message goes back to the page
                return self._json(409, {'error': explain(e)})
            return self._json(200, {'ok': True})
        if path.startswith('/api/agent/') or path == '/api/board/sync':
            return self._agent(path, p)
        eng = self.server.engine
        if path in ('/api/ai/review', '/api/ai/chat') and not eng:
            return self._json(503, {'error': 'No AI model on this server. ' + (self.server.why or '')})
        try:
            if path == '/api/ai/review':
                with self.server.lock:           # one review at a time: local models share one machine
                    return self._json(200, eng.review(p))
            if path == '/api/ai/chat':
                return self._stream(eng.chat(p))
        except Exception as e:                   # noqa: BLE001 - show the reason in the app
            return self._json(502, {'error': explain(e)})
        return self._json(404, {'error': 'no such endpoint'})

    # ---- an AI agent working with the open app (server/mcp_server.py's whiteboard and app tools) ----
    # The page sends what is on screen every couple of seconds (/api/board/sync) and picks up what the
    # agent asked for; the agent reads that state (/api/agent/read) and sends drawing steps or chat
    # messages (/api/agent/act). Both sides need the token, so only this app's page and programs that
    # can read the token file can take part.
    AGENT_OPS = {'block', 'arrow', 'mark', 'note', 'clear', 'say'}

    def _agent(self, path, p):
        A, now = self.server.agent, time.time()
        if path == '/api/board/sync':
            with A['cv']:
                if isinstance(p.get('state'), dict):
                    A['state'], A['at'] = p['state'], now
                if isinstance(p.get('image'), str) and p['image'].startswith('data:image/png;base64,'):
                    A['image'], A['image_at'] = p['image'], now
                A['want_image'] = A['want_image'] and not p.get('image')
                for k, v in (p.get('results') or {}).items():
                    if str(k).isdigit():
                        A['results'][int(k)] = v
                A['results'] = {k: v for k, v in A['results'].items() if k > A['seq'] - 50}
                seen = p.get('seen')
                if not isinstance(seen, int) or seen < 0:      # a page just opened: only steps sent from now on
                    A['cv'].notify_all()
                    return self._json(200, {'ops': [], 'seq': A['seq'], 'want_image': A['want_image']})
                A['seen'] = max(A['seen'], seen)
                A['cv'].notify_all()
                return self._json(200, {'ops': [o for o in A['ops'] if o['seq'] > seen], 'seq': A['seq'], 'want_image': A['want_image']})
        if not A['at'] or now - A['at'] > 10:
            return self._json(409, {'error': 'The app is not open: start an interview at http://127.0.0.1:'
                                             f'{self.server.server_address[1]}/interview-prep/ and keep the tab open.'})
        if path == '/api/agent/read':
            with A['cv']:
                if p.get('image'):
                    A['want_image'] = True
                    A['cv'].wait_for(lambda: A['image_at'] and A['image_at'] > now, timeout=6)
                out = {'state': A['state'], 'age_s': round(now - A['at'], 1)}
                if p.get('image') and A['image_at'] and A['image_at'] > now:
                    out['image'] = A['image']
                return self._json(200, out)
        if path == '/api/agent/act':
            ops = p.get('ops')
            if not isinstance(ops, list) or not ops or len(ops) > 40:
                return self._json(400, {'error': 'ops must be a list of 1 to 40 steps'})
            if len(json.dumps(ops)) > 20000:
                return self._json(400, {'error': 'steps too long'})
            clean = []
            for o in ops:
                if not isinstance(o, dict) or o.get('op') not in self.AGENT_OPS:
                    return self._json(400, {'error': f'unknown step {o!r:.80}; use one of {sorted(self.AGENT_OPS)}'})
                clean.append({k: v for k, v in o.items() if isinstance(v, (str, int, float)) and len(str(v)) <= 2000})
            with A['cv']:
                A['seq'] += 1
                seq = A['seq']
                A['ops'] = [o for o in A['ops'] if o['seq'] > seq - 50] + [{'seq': seq, 'steps': clean}]
                A['cv'].wait_for(lambda: A['seen'] >= seq, timeout=8)
                res = A['results'].get(seq)
            if res is None:
                return self._json(202, {'queued': True, 'note': 'sent; the app has not confirmed it yet'})
            return self._json(200, res)
        return self._json(404, {'error': 'no such endpoint'})

    def _stream(self, chunks):
        """Server-sent events: one 'data:' line per text piece, then 'event: done'."""
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        try:
            for c in chunks:
                if c:
                    self.wfile.write(b'data: ' + json.dumps(c).encode() + b'\n\n')
                    self.wfile.flush()
            self.wfile.write(b'event: done\ndata: {}\n\n')
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception as e:                   # noqa: BLE001
            self.wfile.write(b'event: error\ndata: ' + json.dumps(explain(e)).encode() + b'\n\n')


def explain(e):
    name = type(e).__name__
    msg = str(e)
    if isinstance(e, ai.ProviderError):
        return msg
    if name == 'AuthenticationError':
        return ('Claude could not sign in. Run `ant auth login` (or set ANTHROPIC_API_KEY) in the terminal '
                'where you start the server, then restart it.')
    if name == 'RateLimitError':
        return 'Claude is rate limited right now. Wait a minute and try again.'
    if 'credit balance' in msg:
        return 'That Claude Console account has no API credits left (Billing in the Console).'
    return f'{name}: {msg[:400]}'


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--port', type=int, default=8101)
    ap.add_argument('--ai', default='auto', metavar='PROVIDER[:MODEL]',
                    help='one of: ' + ', '.join(ai.NAMES) + ' (see server/ai/registry.py)')
    ap.add_argument('--base-url', help='custom or overridden OpenAI-compatible address, e.g. http://127.0.0.1:8000/v1')
    ap.add_argument('--key-env', help='environment variable holding the API key (custom servers)')
    ap.add_argument('--agent-cmd', help='with --ai agent: the command to run, prompt on stdin, or '
                    '{prompt_file} / {prompt} in the command')
    ap.add_argument('--vision', action=argparse.BooleanOptionalAction, default=None,
                    help='the model can read images (whiteboard); Ollama is asked, Claude always can')
    ap.add_argument('--local', action=argparse.BooleanOptionalAction, default=None,
                    help='a custom server runs on this computer (changes what the app says is sent where)')
    ap.add_argument('--effort', choices=['low', 'medium', 'high'], default='medium', help='Claude via anthropic only')
    ap.add_argument('--allow-run', action='store_true', help='let the code pad run Python on this computer (sandboxed on macOS)')
    ap.add_argument('--allow-run-unsandboxed', action='store_true', help='where there is no sandbox (not macOS), run code anyway, with your full access')
    ap.add_argument('--open', action='store_true', help='open the app in the browser')
    ap.add_argument('--new-token', action='store_true', help='replace the saved key the app uses to call this server')
    a = ap.parse_args()
    try:
        engine, why = ai.make(a.ai, base_url=a.base_url, key_env=a.key_env, vision=a.vision, local=a.local,
                              effort=a.effort, agent_cmd=a.agent_cmd)
    except ai.ProviderError as e:
        sys.exit(f'AI provider: {e}')
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', a.port), Handler)
    srv.engine, srv.why = engine, why
    srv.lock = threading.Lock()
    srv.token = token(a.new_token)
    srv.agent = {'cv': threading.Condition(), 'state': None, 'at': 0, 'image': None, 'image_at': 0, 'want_image': False,
                 'ops': [], 'seq': 0, 'seen': 0, 'results': {}}
    if a.allow_run and not SANDBOX and not a.allow_run_unsandboxed:
        sys.exit('--allow-run: there is no sandbox on this system, so code from the pad would run with your full access '
                 '(files, network). Add --allow-run-unsandboxed if you accept that.')
    srv.allow_run = a.allow_run
    srv.hosts = {f'127.0.0.1:{a.port}', f'localhost:{a.port}'}
    url = f'http://127.0.0.1:{a.port}/interview-prep/'
    print(f'Interview Prep: {url}')
    if engine:
        i = engine.info()
        print(f"AI interviewer: {i['label']} ({'on this computer' if i['local'] else 'online'}; "
              f"whiteboard {'read' if i['vision'] else 'not readable by this model'})")
    else:
        print(f'AI interviewer: off ({why})')
    print(f'Python runs from the code pad: {"ON" if a.allow_run else "off (--allow-run to enable)"}'
          + (('; sandboxed: no network, no writes outside its folder, no private folders' if SANDBOX else
              '; NOT sandboxed on this system: it can read your files and use the network') if a.allow_run else ''))
    if a.allow_run:
        print(f'Octave from the code pad: {"real Octave, " + OCTAVE if OCTAVE else "the built-in subset (install GNU Octave to run the real thing)"}')
    if not (ROOT / 'vendor' / 'transformers-4.3.2' / 'transformers.min.js').exists():
        print('Note: run `python3 tools/fetch_vendor.py` once to fetch Transformers.js; until then the in-browser models are off.')
    if not (ROOT / 'vendor' / 'models').exists():
        print('Note: vendor/models is missing, so the in-browser models (speech, grading) are off.')
    if a.open:
        import webbrowser
        webbrowser.open(url)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        if engine:
            engine.close()


if __name__ == '__main__':
    main()
