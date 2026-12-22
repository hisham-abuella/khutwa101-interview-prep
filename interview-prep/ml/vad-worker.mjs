// Speech probability per 32 ms frame with Silero VAD v6.3 (MIT, Silero Team) on ONNX Runtime Web
// 1.31.0-dev.20260914-8d85527a0 (MIT, Microsoft), both vendored and security-reviewed 2026-12-17.
// Runs in a module worker on the learner's device; the audio never leaves it.
// Lock-down (review conditions): same-origin files only, model fetched as bytes and checked by size and
// sha256 before use (fail closed), wasm execution provider only, one thread, no proxy worker.
// Do not name this worker "ort-wasm-proxy-worker" (ORT would take over its onmessage).
// Calling convention (Silero v5/v6): input [1, 64 + 512] = last 64 samples of the previous frame + the new
// frame (zeros at the start), state [2, 1, 128] fed back from stateN, sr int64 scalar 16000.
const V = new URL('../../vendor/', import.meta.url).href;
const ORT = V + 'ort-1.31.0-dev/';
const MODEL = V + 'models/silero-vad-v6.3/silero_vad_16k_op15.onnx';
const PIN = [1250932, '59892301a48e373121ff29ef512598b4e5ff7ebba1a461e05d490fb3c21b354b'];
const FRAME = 512, CTX = 64;

let ort, sess, state, ctx, sr, input;
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
function reset(){ state = new ort.Tensor('float32', new Float32Array(2 * 128), [2, 1, 128]); ctx = new Float32Array(CTX); }

async function load(){
  ort = await import(ORT + 'ort.wasm.min.mjs');
  ort.env.wasm.wasmPaths = ORT;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  const r = await fetch(MODEL, {credentials: 'same-origin'});
  if (!r.ok) throw new Error('model missing');
  const buf = await r.arrayBuffer();
  if (buf.byteLength !== PIN[0] || hex(await crypto.subtle.digest('SHA-256', buf)) !== PIN[1]) throw new Error('model failed its integrity check');
  sess = await ort.InferenceSession.create(new Uint8Array(buf), {executionProviders: ['wasm'], graphOptimizationLevel: 'all'});
  sr = new ort.Tensor('int64', BigInt64Array.from([16000n]), []);
  input = new Float32Array(CTX + FRAME);
  reset();
}

let busy = Promise.resolve();
self.onmessage = ({data: m}) => {
  busy = busy.then(async () => {
    try {
      if (m.type === 'load') { if (!sess) await load(); self.postMessage({type: 'ready'}); }
      else if (m.type === 'reset') { if (sess) reset(); }
      else if (m.type === 'frames') {                    // Float32Array, a multiple of 512 samples at 16 kHz
        const a = m.audio, n = Math.floor(a.length / FRAME), probs = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          input.set(ctx, 0); input.set(a.subarray(i * FRAME, (i + 1) * FRAME), CTX);
          const out = await sess.run({input: new ort.Tensor('float32', input.slice(), [1, CTX + FRAME]), state, sr});
          probs[i] = out.output.data[0]; state = out.stateN;
          ctx = a.slice((i + 1) * FRAME - CTX, (i + 1) * FRAME);
        }
        self.postMessage({type: 'probs', id: m.id, probs}, [probs.buffer]);
      }
    } catch (e) { self.postMessage({type: 'error', id: m.id, message: String(e && e.message || e)}); }
  });
};
