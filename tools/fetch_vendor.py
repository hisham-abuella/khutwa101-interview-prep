#!/usr/bin/env python3
"""Fetch the one vendored library file that is not stored in this repo, and check it.

vendor/transformers-4.3.2/transformers.min.js is Hugging Face Transformers.js 4.3.2, unchanged
(npm package @huggingface/transformers, dist/transformers.min.js, Apache-2.0). It is left out of
git only because GitHub's secret scanner mistakes a class name inside it for an API key.
The file is accepted only if its SHA-256 matches the copy Khutwa101 reviewed and serves.

    python3 tools/fetch_vendor.py
Standard library only.
"""
import hashlib
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / 'vendor' / 'transformers-4.3.2' / 'transformers.min.js'
SHA256 = '8b5a3171f8876bab2b1820a7d65eb87628e3d30bb5ea85b9dd398e76eb34decb'
SIZE = 587917
URLS = [  # the same npm file, from two npm mirrors
    'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js',
    'https://unpkg.com/@huggingface/transformers@4.3.2/dist/transformers.min.js',
]


def ok(data: bytes) -> bool:
    return len(data) == SIZE and hashlib.sha256(data).hexdigest() == SHA256


def main() -> int:
    if DEST.exists() and ok(DEST.read_bytes()):
        print(f'ok: {DEST.relative_to(ROOT)} is already here and checks out')
        return 0
    for url in URLS:
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'khutwa101-interview-prep'})
            with urllib.request.urlopen(req, timeout=60) as r:
                data = r.read(SIZE + 1)
        except OSError as e:
            print(f'could not fetch {url}: {e}', file=sys.stderr)
            continue
        if not ok(data):
            print(f'{url}: wrong size or SHA-256, not used', file=sys.stderr)
            continue
        DEST.parent.mkdir(parents=True, exist_ok=True)
        DEST.write_bytes(data)
        print(f'fetched and checked: {DEST.relative_to(ROOT)}')
        return 0
    print('failed: the in-browser models (CV reading, question matching, speech) stay off', file=sys.stderr)
    return 1


if __name__ == '__main__':
    sys.exit(main())
