// Speech to text on this device: Whisper base.en (int8, onnx-community, pinned revision) with the
// vendored Transformers.js 4.3.2 + ONNX Runtime Web (WASM, one thread), in this module worker so the
// page stays smooth. Same lockdown as embed.mjs: the "remote host" is this site's vendor/models/.
// The 51 MB decoder is stored as 3 parts under the 25 MiB static-file limit (name.onnx.part0..2) and
// joined here, in memory, then checked against its pinned SHA-256 before Transformers.js reads it.
// Audio arrives as 16 kHz mono Float32Array from the page and never leaves the browser.
const V = new URL('../../vendor/', import.meta.url).href;
const MODEL = 'onnx-community/whisper-base.en';
let asr = null, loading = null;

// Security review 2026-12-16 (ref/interview/vendor-review.md): serve only this fixed list of same-origin
// files; the split decoder must add up to the pinned size and SHA-256 or it is refused (fail closed).
const BASE = V + 'models/' + MODEL + '/';
const FILES = new Set(['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json',
  'tokenizer_config.json', 'special_tokens_map.json', 'added_tokens.json', 'normalizer.json', 'onnx/encoder_model_quantized.onnx']);
const PIN = {
  'onnx/encoder_model_quantized.onnx': [23201320, '6e8001198c490bbae018c0044f630c2915efb826bad957006ce36152d0ab2a10'],
  'onnx/decoder_model_merged_quantized.onnx': [53692803, 'dd4761a3f7add26afda3512abff4706920404c2517e85a9f2ff090b0c0987909', 3],
};
const refuse = why => new Response(null, { status: 403, statusText: why });
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function checked(name, buf) {
  const [size, sha] = PIN[name];
  return buf.byteLength === size && hex(await crypto.subtle.digest('SHA-256', buf)) === sha;
}
async function joined(url, init) {                      // the library's only way to the network
  const u = String(typeof url === 'string' ? url : url.url);
  if (!u.startsWith(BASE)) return refuse('not an allowed model file');
  const name = u.slice(BASE.length).split('?')[0];
  const pin = PIN[name], probe = new Headers(init?.headers).get('Range') === 'bytes=0-0';
  if (!FILES.has(name) && !(pin && pin[2])) return refuse('not an allowed model file');
  if (probe) {                                           // "does it exist" probe: answer from the pin
    if (pin) return new Response(new Uint8Array(1), { status: 206, headers: { 'Content-Range': `bytes 0-0/${pin[0]}`, 'Content-Length': '1' } });
    return fetch(u, { headers: { Range: 'bytes=0-0' }, cache: 'no-store' });
  }
  let buf;
  if (pin && pin[2]) {                                   // stored as name.part0..partN-1, each under 25 MiB
    const bufs = [];
    for (let i = 0; i < pin[2]; i++) { const r = await fetch(u + '.part' + i); if (!r.ok) return refuse('model part missing'); bufs.push(await r.arrayBuffer()); }
    buf = await new Blob(bufs).arrayBuffer();
  } else {
    const r = await fetch(u); if (!r.ok || !pin) return r;
    buf = await r.arrayBuffer();
  }
  if (!(await checked(name, buf))) return refuse('model file does not match its pinned hash');
  return new Response(buf, { status: 200, headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(buf.byteLength) } });
}

async function load() {
  const { env, pipeline } = await import(V + 'transformers-4.3.2/transformers.min.js');
  env.allowLocalModels = false;
  env.allowRemoteModels = true;
  env.remoteHost = V + 'models/';
  env.remotePathTemplate = '{model}/';
  env.useWasmCache = false;
  env.useBrowserCache = true;
  env.fetch = joined;
  env.backends.onnx.wasm.wasmPaths = { mjs: V + 'ort-1.31.0-dev/ort-wasm-simd-threaded.mjs', wasm: V + 'ort-1.31.0-dev/ort-wasm-simd-threaded.wasm' };
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.proxy = false;
  const seen = {};
  asr = await pipeline('automatic-speech-recognition', MODEL, {
    device: 'wasm', dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' },
    progress_callback: p => {
      if (p.status !== 'progress' || !p.total) return;
      seen[p.file] = [p.loaded, p.total];
      const v = Object.values(seen), done = v.reduce((a, x) => a + x[0], 0), all = v.reduce((a, x) => a + x[1], 0);
      postMessage({ type: 'progress', pct: Math.round(100 * done / all) });
    },
  });
}

onmessage = async ({ data }) => {
  try {
    if (data.type === 'load') {
      await (loading ||= load());
      postMessage({ type: 'ready' });
    } else if (data.type === 'run') {
      await (loading ||= load());
      const t0 = performance.now();
      const out = await asr(data.audio, { chunk_length_s: 30, stride_length_s: 4 });   // .en model: no language flag
      postMessage({ type: 'text', id: data.id, text: (out.text || '').trim(), ms: Math.round(performance.now() - t0) });
    }
  } catch (e) {
    loading = null;
    postMessage({ type: 'error', id: data.id, message: String(e?.message || e) });
  }
};
