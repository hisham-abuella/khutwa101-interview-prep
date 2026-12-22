// Sentence embeddings on this device: all-MiniLM-L6-v2 (int8) with Transformers.js 4.3.2 on the
// ONNX Runtime WASM backend, all vendored and security-reviewed 2026-12-16. Locked down so that
// nothing loads from huggingface.co or a CDN: the library's "remote host" IS this site's
// vendor/models/ (with allowRemoteModels=false 4.3.2 never probes local URLs for tokenizer files,
// so the tokenizer silently fails to load), explicit wasm paths, no wasm cache (it would re-import
// from blob:), one thread (no worker), no proxy worker. CSP connect-src 'self' backs this up.
// Needs CSP 'wasm-unsafe-eval' (set for /interview-prep/* in _headers).
const V = new URL('../../vendor/', import.meta.url).href;
export default async function () {
  const { env, pipeline } = await import(V + 'transformers-4.3.2/transformers.min.js');
  env.allowLocalModels = false;
  env.allowRemoteModels = true;
  env.remoteHost = V + 'models/';                                       // same origin, not huggingface.co
  env.remotePathTemplate = '{model}/';
  env.useWasmCache = false;
  env.useBrowserCache = true;                                           // Cache Storage, same origin
  env.backends.onnx.wasm.wasmPaths = { mjs: V + 'ort-1.31.0-dev/ort-wasm-simd-threaded.mjs', wasm: V + 'ort-1.31.0-dev/ort-wasm-simd-threaded.wasm' };
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.proxy = false;
  const fe = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', { device: 'wasm', dtype: 'q8' });
  return {
    async embed(texts) {
      if (!texts.length) return [];
      const out = [];
      for (let i = 0; i < texts.length; i += 16) {                     // small batches keep memory low
        const t = await fe(texts.slice(i, i + 16), { pooling: 'mean', normalize: true });
        out.push(...t.tolist());
      }
      return out;
    },
  };
}
