"""Pick an AI provider from one short spec: "<provider>[:<model>]".

    anthropic[:model]       Claude via the Anthropic SDK          (ant auth login, or ANTHROPIC_API_KEY)
    claude-code[:model]     Claude via your local Claude Code      (its own login)
    ollama[:model]          a model on this computer via Ollama    (nothing leaves the computer)
    lmstudio:<model>        a model in LM Studio's local server
    llamacpp[:model]        llama.cpp's llama-server
    openai:<model>          OpenAI                                 (OPENAI_API_KEY)
    gemini:<model>          Google Gemini, OpenAI-compatible API   (GEMINI_API_KEY)
    openrouter:<model>      OpenRouter, many vendors' models       (OPENROUTER_API_KEY)
    groq:<model>            Groq                                   (GROQ_API_KEY)
    mistral:<model>         Mistral                                (MISTRAL_API_KEY)
    custom:<model>          any other OpenAI-compatible server     (--base-url, --key-env)
    agent                   any agent or AI command-line tool      (--agent-cmd "<command>")
    off                     no AI model: the app alone, as on khutwa101.com
    auto                    anthropic if signed in, else claude-code if installed, else off
"""
import os
import shutil
from pathlib import Path

from .anthropic_api import AnthropicProvider
from .agent_cli import AgentCLIProvider
from .base import ProviderError
from .claude_code import ClaudeCodeProvider
from .ollama import OllamaProvider
from .openai_compat import OpenAICompatProvider

# name: (base URL, env var with the key, runs on this computer)
COMPAT = {
    'lmstudio': ('http://127.0.0.1:1234/v1', None, True),
    'llamacpp': ('http://127.0.0.1:8080/v1', None, True),
    'openai': ('https://api.openai.com/v1', 'OPENAI_API_KEY', False),
    'gemini': ('https://generativelanguage.googleapis.com/v1beta/openai', 'GEMINI_API_KEY', False),
    'openrouter': ('https://openrouter.ai/api/v1', 'OPENROUTER_API_KEY', False),
    'groq': ('https://api.groq.com/openai/v1', 'GROQ_API_KEY', False),
    'mistral': ('https://api.mistral.ai/v1', 'MISTRAL_API_KEY', False),
}
NAMES = ['anthropic', 'claude-code', 'ollama', *COMPAT, 'custom', 'agent', 'off', 'auto']


def make(spec='auto', base_url=None, key_env=None, vision=None, local=None, effort='medium', agent_cmd=None):
    """-> (provider or None, reason it is None)."""
    kind, _, model = (spec or 'auto').partition(':')
    model = model or None
    if kind not in NAMES:
        raise ProviderError(f'Unknown provider "{kind}". One of: {", ".join(NAMES)}')
    if kind == 'off':
        return None, 'switched off (--ai off)'
    if kind == 'auto':
        return _auto(effort)
    if kind == 'anthropic':
        return AnthropicProvider(model, effort=effort), ''
    if kind == 'claude-code':
        return ClaudeCodeProvider(model), ''
    if kind == 'ollama':
        return OllamaProvider(model, vision=vision), ''
    if kind == 'agent':
        return AgentCLIProvider(model, cmd=agent_cmd, vision=vision, local=local), ''
    if kind == 'custom':
        return OpenAICompatProvider(model, base_url=base_url, key_env=key_env, local=bool(local),
                                    vision=bool(vision), name='custom'), ''
    url, env, is_local = COMPAT[kind]
    return OpenAICompatProvider(model, base_url=base_url or url, key_env=key_env or env,
                                local=is_local if local is None else local, vision=bool(vision), name=kind), ''


def _auto(effort):
    why = []
    signed_in = (os.environ.get('ANTHROPIC_API_KEY') or os.environ.get('ANTHROPIC_AUTH_TOKEN')
                 or (Path.home() / '.config' / 'anthropic').exists())
    if signed_in:
        try:
            return AnthropicProvider(None, effort=effort), ''
        except ProviderError as e:
            why.append(f'anthropic: {e}')
    else:
        why.append('anthropic: not signed in (ant auth login)')
    if shutil.which('claude'):
        return ClaudeCodeProvider(None), ''
    why.append('claude-code: not installed')
    why.append('a local model: start with --ai ollama:<model>')
    return None, '; '.join(why)
