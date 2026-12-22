// Speech start/stop detector for spoken answers (runs in the page; audio never leaves the device).
// Feed it 16 kHz mono Float32 samples in any block size; it works on 32 ms frames (512 samples) and calls
//   onStart(tMs)            the learner started speaking (after `startMs` of steady voice)
//   onPause(tMs)            a short gap (>= `pauseMs`): a good place to cut audio for the speech model
//   onEnd(tMs)              stopped speaking for `endMs` after having spoken at least `minSpeechMs`
//   onSilent(tMs)           nothing heard for `noVoiceMs` from the start (mic muted or too far away)
// Detector: frame loudness (dB) against the room's noise floor, taken as a low percentile of the last 3 s
// of frames (speech always has quiet gaps between words, so the floor keeps tracking the room even while the
// learner talks), with hysteresis (on above floor + onDb, off below floor + offDb). The first 256 ms only
// measure the room. Browser echo cancellation and noise
// suppression run before it. With the Silero model ready (ml/vad-worker.mjs), feed its per-frame speech
// probabilities to pushProbs() instead: on at >= probOn, off below probOff (Silero's own 0.5 / 0.35).
export const FRAME = 512, RATE = 16000, FRAME_MS = FRAME / RATE * 1000;

export function createVad(o = {}) {
  const cfg = {onDb: 10, offDb: 6, startMs: 96, pauseMs: 500, endMs: 2500, minSpeechMs: 800, noVoiceMs: 8000,
    floorMin: -90, warmFrames: 8, histFrames: 94, pct: .1, probOn: .5, probOff: .35, ...o};
  const h = {onStart: o.onStart, onPause: o.onPause, onEnd: o.onEnd, onSilent: o.onSilent, onFrame: o.onFrame};
  const hist = new Float32Array(cfg.histFrames); let nh = 0;
  let floor = -60, frames = 0, run = 0, quiet = 0, talking = false, spokeMs = 0, heard = false,
      paused = false, ended = false, silentSent = false;
  const pend = new Float32Array(FRAME); let fill = 0;
  const t = () => frames * FRAME_MS;

  function score(f){                                 // returns {db, voice}
    let e = 0; for (let i = 0; i < f.length; i++) e += f[i] * f[i];
    const db = 10 * Math.log10(e / f.length + 1e-12);
    hist[nh++ % cfg.histFrames] = Math.max(cfg.floorMin, db);
    const n = Math.min(nh, cfg.histFrames), sorted = hist.slice(0, n).sort();
    floor = sorted[Math.floor((n - 1) * cfg.pct)];
    if (nh <= cfg.warmFrames) return {db, voice: false};          // still measuring the room
    const on = db > floor + cfg.onDb, off = db < floor + cfg.offDb;
    return {db, voice: talking ? !off : on};
  }
  function step(f){ const {db, voice} = score(f); decide(voice, db); }
  function decide(voice, db){
    frames++;
    if (voice) { run++; quiet = 0; } else { quiet++; run = 0; }
    if (!talking && run * FRAME_MS >= cfg.startMs) {
      talking = true; paused = false; ended = false; if (!heard) { heard = true; } h.onStart?.(t());
    }
    if (talking) {
      if (voice) spokeMs += FRAME_MS;
      const gap = quiet * FRAME_MS;
      if (!paused && gap >= cfg.pauseMs) { paused = true; h.onPause?.(t()); }
      if (gap >= cfg.endMs) {
        talking = false;
        if (spokeMs >= cfg.minSpeechMs && !ended) { ended = true; h.onEnd?.(t()); }
      }
      if (voice) paused = false;
    }
    if (!heard && !silentSent && t() >= cfg.noVoiceMs) { silentSent = true; h.onSilent?.(t()); }
    h.onFrame?.({t: t(), db, floor, voice, talking});
  }
  return {
    pushProbs(ps){ for (const q of ps) decide(talking ? q >= cfg.probOff : q >= cfg.probOn, q); },
    push(x){ for (let i = 0; i < x.length; i++) { pend[fill++] = x[i]; if (fill === FRAME) { step(pend); fill = 0; } } },
    get talking(){ return talking; }, get spokeMs(){ return spokeMs; }, get heard(){ return heard; },
    reset(){ nh = 0; floor = -60; frames = run = quiet = fill = 0; talking = paused = ended = heard = silentSent = false; spokeMs = 0; },
  };
}
