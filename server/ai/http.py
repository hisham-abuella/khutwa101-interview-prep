"""Tiny JSON-over-HTTP helpers (standard library only), with errors in plain words."""
import json
import urllib.error
import urllib.request

from .base import ProviderError


def post(url, body, headers=None, timeout=600, stream=False):
    req = urllib.request.Request(url, data=json.dumps(body).encode(), method='POST',
                                 headers={'Content-Type': 'application/json', **(headers or {})})
    try:
        r = urllib.request.urlopen(req, timeout=timeout)
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors='replace')[:500]
        raise HttpError(e.code, detail) from None
    except urllib.error.URLError as e:
        raise ProviderError(f'Could not reach {url.split("/v1")[0].split("/api/")[0]}: {e.reason}. Is the server running?') from None
    if stream:
        return r
    with r:
        return json.loads(r.read())


class HttpError(ProviderError):
    def __init__(self, code, detail):
        self.code, self.detail = code, detail
        hint = {401: 'the API key is missing or wrong', 403: 'the key may not use this model',
                404: 'the model or endpoint was not found', 429: 'rate limited: wait and retry'}.get(code, '')
        super().__init__(f'HTTP {code}{": " + hint if hint else ""}. {detail}')


def get(url, timeout=10):
    try:
        with urllib.request.urlopen(url, timeout=timeout) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        raise HttpError(e.code, e.read().decode(errors='replace')[:300]) from None
    except urllib.error.URLError as e:
        raise ProviderError(f'Could not reach {url}: {e.reason}') from None
