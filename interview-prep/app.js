{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const url = u => /^https?:\/\//.test(u || '') ? esc(u) : '#';
const AUDIO = document.documentElement.dataset.audio || 'audio/';
// Language of the page around the interview: en, ar (formal Arabic) or eg (Egyptian). The questions,
// model answers and grading stay in English (interviews for these roles are in English); on ar/eg pages
// the interviewer asks the question aloud in Arabic when that recording exists, and the Arabic text
// shows under the English question. Strings come from i18n.js (loaded only on ar/eg pages); a missing
// one falls back to English.
const LANG = ['ar', 'eg'].includes(document.documentElement.dataset.lang) ? document.documentElement.dataset.lang : 'en';
const T = (window.K101_I18N || {})[LANG] || {};
const tr = (s, v) => (T[s] ?? s).replace(/\{(\w+)\}/g, (m, k) => v && k in v ? v[k] : m);
const HERE = new URL('./', document.currentScript?.src || location.href);   // this app's folder, shared by the ar/eg pages
const here = p => new URL(p, HERE).href;
const ROLE = {phy_algorithms:'PHY algorithms', modem_firmware:'Modem firmware', dsp_implementation:'DSP implementation', rf_systems:'RF systems'};
const roleName = id => ROLE[id] || (D?.roles?.[id] && D.roles[id] !== id ? D.roles[id].replace(/ engineer\b/i, '') : id);
const LEVEL = {L1:tr('New grad'), L2:tr('Engineer'), L3:tr('Senior')};
const STOP = new Set('the and for with that this from what when which into than then them they your have must should would there their about over under each more most less very also only such both like make made using used uses does into were been being its it\'s not can how why'.split(' '));

let D = null;          // data.json
let S = {phase:'setup', setup:{}, queue:[], idx:0, results:[], chosen:[]};
let audio = null, ctx = null, analyser = null, speakToken = 0, t0 = 0, tick = null;

/* ---------- voice ---------- */
let finishSpeech;
function playClip(key){
  return new Promise(res => {
    if (!audio) {
      audio = new Audio();
      try {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        const src = ctx.createMediaElementSource(audio);
        analyser = ctx.createAnalyser(); analyser.fftSize = 512;
        src.connect(analyser); analyser.connect(ctx.destination);
      } catch (e) { analyser = null; }
    }
    ctx?.resume?.();
    finishSpeech = () => res(true);
    audio.onended = () => res(true);
    audio.onerror = () => res(false);
    audio.src = AUDIO + key + '.mp3';
    audio.playbackRate = S.speed || 1;
    const token = speakToken;
    audio.play().then(() => { if (token === speakToken) talk(true); }).catch(() => res(false));
  });
}
function speakTTS(text){
  return new Promise(res => {
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US'; u.rate = S.speed || 1; finishSpeech = res;
      u.onend = () => res(); u.onerror = () => res();
      talk(true); $('call').style.setProperty('--lvl', .5);
      speechSynthesis.cancel(); speechSynthesis.speak(u);
    } catch (e) { res(); }
  });
}
const pause = ms => new Promise(r => setTimeout(r, ms));
const lastPick = {};
// One of a group's recorded variants ('fb-high', 'fb-high-2', ...), never the same one twice running.
const EXTRA_ONLY = new Set(['ack', 'listening', 'heard', 'fb-thanks', 'shared', 'followup']);   // optional: silent rather than a robot voice
const qKey = q => LANG !== 'en' && D.audio.has(`questions/${q.id}.${LANG}`) ? `questions/${q.id}.${LANG}` : `questions/${q.id}.en`;
const qSaid = q => (qKey(q).endsWith('.en') ? null : D.qtr?.[q.id]) || q.q;     // the caption matches what is heard
function line(group){
  let ks = Object.keys(D.lines).filter(k => k === group || (k.startsWith(group + '-') && /^\d+$/.test(k.slice(group.length + 1))));
  // only variants recorded in the owner's voice (and reviewed): a robot voice saying "Mm-hmm" breaks the spell
  const rec = ks.filter(k => D.audio.has(`lines/${k}.en`));
  if (rec.length || EXTRA_ONLY.has(group)) ks = rec;
  if (!ks.length) return null;
  const pool = ks.length > 1 ? ks.filter(k => k !== lastPick[group]) : ks;
  const k = pool[Math.floor(Math.random() * pool.length)]; lastPick[group] = k;
  return {key:`lines/${k}.en`, text:D.lines[k]};
}
// The interviewer "thinks": the mascot looks up and around, the caption shows dots.
async function think(ms){
  M.think(true);
  $('caption').innerHTML = '<span class="dots" aria-label="Thinking"><i></i><i></i><i></i></span>';
  await pause(ms);
  M.think(false);
}
/* items: [{key, text, ar}] — plays recorded clips in order, falls back to browser speech, shows captions */
async function say(items){
  const me = ++speakToken;
  stopVoice(false);
  for (const it of items) {
    if (me !== speakToken) return;
    if (S.paused) return;
    if (S.phase !== 'setup') (S.transcript ||= []).push(it.text);
    $('caption').innerHTML = it.ar ? `<span class="ar" lang="ar" dir="rtl">${esc(it.text)}</span>`
      : it.text.split(' ').map((w, i) => `<span class="w" style="--d:${(i * .045).toFixed(2)}s">${esc(w)}</span>`).join(' ');
    if (!$('sound').checked) { await pause(Math.min(2200, 300 + it.text.length * 25)); continue; }
    const has = it.key && D.audio.has(it.key);
    const ok = has ? await playClip(it.key) : false;
    if (!ok && !it.ar && me === speakToken) await speakTTS(it.speak || it.text);
    if (me !== speakToken) return;
    talk(false);
    await pause(180);
  }
}
function stopVoice(bump = true){
  if (bump) speakToken++;
  finishSpeech?.(); finishSpeech = null;
  try { audio?.pause(); } catch (e) {}
  try { speechSynthesis.cancel(); } catch (e) {}
  talk(false);
}

/* ---------- topics from CV ---------- */
function detect(text){
  const t = ' ' + text.toLowerCase() + ' ';
  const hits = [];
  for (const [id, tp] of Object.entries(D.topics)) {
    let n = 0;
    for (const k of tp.keywords) if (k.length > 2 && t.includes(k.toLowerCase())) n++;
    if (n) hits.push([id, n]);
  }
  return hits.sort((a, b) => b[1] - a[1]).slice(0, 8).map(x => x[0]);
}
function drawTopicChips(){
  const found = detect($('job').value + '\n' + $('cv').value);
  S.chosen = S.chosen.filter(x => found.includes(x) || S.manual?.includes(x));
  for (const f of found) if (!S.chosen.includes(f) && !(S.off || []).includes(f)) S.chosen.push(f);
  $('topicChips').innerHTML = found.length
    ? `<span class="count">${tr('Topics found:')}</span>` + found.map(id => `<button type="button" class="chip" data-t="${esc(id)}" aria-pressed="${S.chosen.includes(id)}">${esc(D.topics[id].name)}</button>`).join('')
    : '';
}


/* ---------- position: upload, analyse, suggest ---------- */
// Everything runs in this tab: the PDF is read locally and never uploaded.
// Tier 0 (always): keyword topics + BM25 over the bank. Tier 1 (optional, once the libraries are
// vendored and listed in data.json "ml"): PDF.js text extraction and a MiniLM embedding re-rank.
const ML = {pdf:null, embed:null};
const JOBWORDS = new Set('on in of to as at by or an is be it we a i years year experience engineer engineers engineering senior junior staff principal lead team teams work working knowledge skills skill strong ability plus preferred required requirements responsibilities role position candidate company job degree bachelor master phd will you our we us excellent good great new including etc within across develop development support related field opportunity apply'.split(' '));
const tok = t => (t.toLowerCase().match(/[a-z][a-z0-9+#./-]*[a-z0-9+#]|[a-z]|\d+(?:\.\d+)?/g) || []).filter(w => w.length > 1 && !STOP.has(w) && !JOBWORDS.has(w));
let IDX = null;
function index(){
  if (IDX) return IDX;
  const docs = D.questions.map(q => { const f = {}; for (const w of tok(q.q + ' ' + q.q + ' ' + q.a.join(' '))) f[w] = (f[w] || 0) + 1; let n = 0; for (const k in f) n += f[k]; return {f, n}; });
  const df = {}; for (const d of docs) for (const w in d.f) df[w] = (df[w] || 0) + 1;
  const N = docs.length, avg = docs.reduce((a, d) => a + d.n, 0) / N;
  const idf = w => Math.log(1 + (N - (df[w] || 0) + .5) / ((df[w] || 0) + .5));
  return IDX = {docs, idf, avg};
}
function seniority(t){
  t = t.toLowerCase();
  if (/\b(intern|internship|new grad|graduate|entry[- ]level|fresh|0-2 years|junior)\b/.test(t)) return 'L1';
  if (/\b(senior|staff|principal|lead|architect|10\+? years|[7-9]\+? years)\b/.test(t)) return 'L3';
  return /\b([2-6]\+? years|engineer ii|mid[- ]level)\b/.test(t) ? 'L2' : null;
}
function bm25(text){                                // relevance of every question to one text, 0..1
  const {docs, idf, avg} = index();
  const qf = {}; for (const w of tok(text)) qf[w] = (qf[w] || 0) + 1;
  const qw = Object.keys(qf).filter(w => idf(w) > 1.2);
  const tw = Object.fromEntries(detect(text).map((t, i, a) => [t, 1 - i / (a.length + 2)]));
  const raw = D.questions.map((q, i) => {
    const d = docs[i]; let s = 0; const hit = [];
    for (const w of qw) { const f = d.f[w]; if (!f) continue; s += idf(w) * f * 2.2 / (f + 1.2 * (.25 + .75 * d.n / avg)) * Math.min(2, qf[w]); hit.push(w); }
    return {s: s / (1 + qw.length * .02) + 4 * (tw[q.topic] || 0), hit};
  });
  const top = Math.max(1e-9, ...raw.map(x => x.s));
  return {sc: raw.map(x => ({s: x.s / top, hit: x.hit})), terms: qw.sort((x, y) => idf(y) - idf(x))};
}
// Rank questions against the job post AND the CV. With both: a question must fit the post;
// it is tagged "on your CV" when the CV backs it, or "gap" when the post asks and the CV is silent.
function suggest(job, cv, n = 10){
  const J = job.length >= 40 ? bm25(job) : null, C = cv.length >= 40 ? bm25(cv) : null;
  if (!J && !C) return {list:[]};
  const lvl = seniority(job) || seniority(cv) || $('level').value, ok = {L1:['L1'], L2:['L1','L2'], L3:['L2','L3']}[lvl];
  const sc = D.questions.map((q, i) => {
    const j = J?.sc[i].s ?? 0, c = C?.sc[i].s ?? 0;
    let s = J && C ? .65 * j + .35 * c + .25 * Math.min(j, c) : (J ? j : c);
    if (J && j < .22) s = 0;                       // must fit the position
    if (!J && c < .22) s = 0;
    if (!ok.includes(q.level)) s *= .6;
    if (q.topic === 'behavioral') s *= .4;
    const why = J && C ? (c >= .3 ? 'cv' : 'gap') : (J ? 'job' : 'cv');
    return {q, s, j, c, why, hit:[...new Set([...(J?.sc[i].hit || []), ...(C?.sc[i].hit || [])])]};
  }).filter(x => x.s > .18).sort((a, b) => b.s - a.s);
  const out = [], per = {};
  for (const x of sc) { if (out.length >= n) break; if ((per[x.q.topic] || 0) >= 3) continue; per[x.q.topic] = (per[x.q.topic] || 0) + 1; out.push(x); }
  const terms = J && C ? J.terms.filter(w => C.terms.includes(w)) : (J || C).terms;
  return {list:out, level:lvl, terms, both:!!(J && C)};
}
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const aiOn = () => !!D.ml?.embed && D.deviceOK !== false && $('useAI').checked;
const embedder = () => ML.embed ||= import(D.ml.embed).then(m => m.default()).catch(e => { ML.embed = null; throw e; });
// A point counts when a sentence of the answer is this close to it; on-topic answers get a lower bar.
// Tuned on paraphrased right answers (on-topic .53-.73) vs off-topic and empty ones (<= .26).
// MiniLM tells topic, not truth: at .55/.40 a confidently wrong answer on the right topic scored .71.
// Measured on 432 labelled answers (scripts/interview/grade_check.py, 2026-12-18): keywords plus the
// AI only when it is very sure gives the right feedback band 91% of the time; wrong answers .18.
const SEM = {sure:.75};
async function semHits(q, ans){                     // Tier 1 grading: MiniLM compares the answer with each point
  if (!aiOn() || ans.split(/\s+/).length < 5) return null;
  try {
    const em = await embedder();
    const parts = ans.split(/(?<=[.;!?])\s+|\n+|,\s+(?=(?:and|but|then|so|which|because|while)\b)/i)
      .map(x => x.trim()).filter(x => x.split(/\s+/).length >= 3).slice(0, 30);
    const all = [...parts, ...parts.slice(0, -1).map((p, i) => p + ' ' + parts[i + 1]), ans.slice(0, 1200)];
    const [av, pv] = await Promise.all([em.embed(all), em.embed(q.a)]);
    return pv.map(v => Math.max(...av.map(x => dot(x, v))) >= SEM.sure);
  } catch (e) { console.warn('local model off:', e.message); return null; }
}
/* ---------- spoken answers: Whisper base.en in a worker, microphone audio stays on this device ---------- */
const STT = {worker:null, ready:false, rec:null, pend:new Map(), seq:0, next:0, out:new Map(), busy:0};
const sttOn = () => aiOn() && !!D.ml?.stt && !!navigator.mediaDevices?.getUserMedia && typeof AudioWorkletNode === 'function';
function micState(t){ $('micState').hidden = !t; $('micState').textContent = t || ''; }
function sttWorker(){
  if (STT.worker) return STT.worker;
  const w = STT.worker = new Worker(D.ml.stt, {type:'module'});
  w.onmessage = ({data:m}) => {
    if (m.type === 'progress' && !STT.ready) micState(tr('Getting the speech model ready on your device (first time only): {pct}%', {pct: m.pct}));
    else if (m.type === 'ready') { STT.ready = true; if (STT.rec) micState(tr('Listening… speak naturally, pauses are fine.')); }
    else if (m.type === 'text' || m.type === 'error') {
      if (m.type === 'error') console.warn('speech model:', m.message);
      STT.out.set(m.id, m.type === 'text' ? m.text : ''); STT.busy--;
      while (STT.out.has(STT.next)) {                 // keep the parts in the order they were spoken
        const t = STT.out.get(STT.next); STT.out.delete(STT.next); STT.next++;
        if (t && !/^\[.*\]$|^\(.*\)$/.test(t) && !/^(you|thank you|thanks for watching|bye)[.!]?$/i.test(t.trim())) { const a = $('answer'); a.value = (a.value.trim() ? a.value.trimEnd() + ' ' : '') + t; S.typedAt = Date.now(); }
      }
      if (m.type === 'error' && !STT.ready) { micState(tr('The speech model could not start on this device. Please type your answer.')); stopRec(true); }
      else if (!STT.rec && !STT.busy) { micState(tr('Done. Read it over and fix any words it got wrong, then submit.')); if (STT.ended) { STT.ended = false; say([line('heard')].filter(Boolean)); } }
      STT.pend.get(m.id)?.(); STT.pend.delete(m.id);
    }
  };
  w.postMessage({type:'load'});
  return w;
}
function sendAudio(pcm){                              // 16 kHz mono Float32Array -> text, appended in order
  if (pcm.length < 16000 * .6) return Promise.resolve();
  const id = STT.seq++; STT.busy++;
  sttWorker().postMessage({type:'run', id, audio:pcm}, [pcm.buffer]);
  return new Promise(r => STT.pend.set(id, r));
}
// Silero VAD (ml/vad-worker.mjs): speech probability per 32 ms frame; until it is ready (or if it cannot load)
// the loudness detector in ml/vad.mjs decides on its own.
function vadWorker(){
  if (!D.ml?.vad) return null;
  if (STT.vw) return STT.vw;
  const V = STT.vw = {w: new Worker(D.ml.vad, {type:'module', name:'k101-vad'}), ready:false, failed:false};
  V.w.onmessage = ({data:m}) => {
    if (m.type === 'ready') V.ready = true;
    else if (m.type === 'probs') STT.rec?.vad.pushProbs(m.probs);
    else if (m.type === 'error') { V.failed = true; V.ready = false; console.warn('voice detector:', m.message); }
  };
  V.w.postMessage({type:'load'});
  return V;
}
async function startRec(){
  if (STT.rec) return;
  stopVoice();
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true, noiseSuppression:true, channelCount:1}}); }
  catch (e) { micState(tr('The microphone is blocked. Allow it in the browser bar, or type your answer.')); return; }
  const ctx = new AudioContext();
  await ctx.audioWorklet.addModule(here('ml/rec-worklet.js'));
  // speech start / pause / end on this device (ml/vad.mjs): cut audio at pauses, stop by itself when they finish
  const {createVad} = await import(here('ml/vad.mjs'));
  const vad = createVad({
    onStart: () => { if (STT.rec) micState(tr('Listening… pauses are fine, I stop when you finish.')); },
    onPause: () => { if (STT.rec && STT.rec.len >= 16000 * 4) flush('pause'); },
    onEnd: () => { if (STT.rec) stopRec(false, 'ended'); },
    onSilent: () => { if (STT.rec) micState('I can\'t hear you yet. Check that the right microphone is on and not muted.'); },
  });
  const src = ctx.createMediaStreamSource(stream), tap = new AudioWorkletNode(ctx, 'k101-tap');
  const VW = vadWorker(); if (VW?.ready) VW.w.postMessage({type:'reset'});
  const k = ctx.sampleRate / 16000, buf = [], R = STT.rec = {ctx, stream, src, tap, buf, len:0, t0:Date.now(), timer:null, vad, vq:[], vqLen:0};
  tap.port.onmessage = ({data:f}) => {                // average down to 16 kHz (a box filter is enough for speech)
    const n = Math.floor(f.length / k), o = new Float32Array(n);
    for (let i = 0; i < n; i++) { let s = 0; const a = Math.floor(i * k), b = Math.floor((i + 1) * k); for (let j = a; j < b; j++) s += f[j]; o[i] = s / (b - a); }
    buf.push(o); R.len += n;
    if (VW?.ready) {                                  // batch whole 512-sample frames to the Silero worker (~128 ms)
      R.vq.push(o); R.vqLen += n;
      if (R.vqLen >= 2048) { const all = new Float32Array(R.vqLen); let p = 0; for (const b of R.vq) { all.set(b, p); p += b.length; }
        const m = Math.floor(all.length / 512) * 512; R.vq = [all.slice(m)]; R.vqLen = all.length - m;
        const send = all.slice(0, m); VW.w.postMessage({type:'frames', audio:send}, [send.buffer]); }
    } else vad.push(o);
    if (R.len >= 16000 * 22) flush(false);            // long answer: transcribe what we have while they talk
  };
  src.connect(tap);
  $('mic').setAttribute('aria-pressed', 'true'); $('mic').classList.add('on'); $('micLabel').textContent = tr('Stop');
  micState(STT.ready ? tr('Listening… speak naturally, pauses are fine.') : tr('Listening… (the speech model is loading in the background)'));
  sttWorker();
  R.timer = setInterval(() => { if (STT.ready && STT.rec && vad.talking) micState(tr('Listening… {s} s · I stop when you finish', {s: Math.floor((Date.now() - R.t0) / 1000)})); }, 1000);
}
function flush(all){                                  // 'pause': cut inside the pause just heard; false: at the quietest moment of the last 6 s
  const R = STT.rec; if (!R || !R.len) return Promise.resolve();
  const pcm = new Float32Array(R.len); let o = 0; for (const b of R.buf) { pcm.set(b, o); o += b.length; }
  let cut = pcm.length;
  if (all === 'pause') cut = Math.max(0, pcm.length - 16000 * .25);
  else if (!all) {
    const W = 6400, from = Math.max(0, pcm.length - 16000 * 6); let best = Infinity;
    for (let i = from; i + W <= pcm.length; i += 1600) { let e = 0; for (let j = i; j < i + W; j += 4) e += pcm[j] * pcm[j]; if (e < best) { best = e; cut = i + W / 2; } }
  }
  const rest = pcm.slice(cut); R.buf.length = 0; R.len = 0; if (rest.length) { R.buf.push(rest); R.len = rest.length; }
  return sendAudio(pcm.slice(0, cut));
}
async function stopRec(quiet = false, why = ''){
  const R = STT.rec; if (!R) return;
  STT.ended = why === 'ended';
  if (why === 'ended') {                              // drop the silence after the last word (Whisper invents "you" in it)
    let drop = Math.min(R.len, 16000 * 2.2);
    while (drop > 0 && R.buf.length) { const b = R.buf[R.buf.length - 1]; if (b.length <= drop) { R.buf.pop(); R.len -= b.length; drop -= b.length; } else { R.buf[R.buf.length - 1] = b.slice(0, b.length - drop); R.len -= drop; drop = 0; } }
  }
  const last = flush(true);
  STT.rec = null; clearInterval(R.timer);
  R.src.disconnect(); R.tap.port.onmessage = null; R.stream.getTracks().forEach(t => t.stop()); R.ctx.close();
  $('mic').setAttribute('aria-pressed', 'false'); $('mic').classList.remove('on'); $('micLabel').textContent = tr('Speak your answer');
  if (!quiet && STT.busy) micState(why === 'ended' ? tr('You stopped speaking, so I stopped listening. Turning it into text… Press Speak to add more.') : tr('Turning your answer into text on this device…'));
  await last;
}
const sttIdle = (max = 120000) => new Promise(r => { const end = Date.now() + max; const t = setInterval(() => { if (!STT.busy || Date.now() > end) { clearInterval(t); r(); } }, 150); });   // never wait forever

async function rerank(job, cv, r){                  // Tier 1: local MiniLM (WASM) checks relatedness
  if (!D.ml?.embed || !r.list.length || D.deviceOK === false || !$('useAI').checked) return null;
  try {
    const em = await embedder();
    const chunks = t => t ? t.split(/\n\s*\n|(?<=[.;])\s+(?=[A-Z])/).map(x => x.trim()).filter(x => x.length > 25).slice(0, 40) : [];
    const jc = chunks(job), cc = chunks(cv);
    const [jv, cvv, qv] = await Promise.all([em.embed(jc), em.embed(cc), em.embed(r.list.map(x => x.q.q + ' ' + x.q.a.slice(0, 2).join(' ')))]);
    const best = (vs, v) => vs.length ? Math.max(...vs.map(x => dot(x, v))) : 0;   // closest sentence of the post / CV
    const list = r.list.map((x, i) => {
      const sj = best(jv, qv[i]), sc = best(cvv, qv[i]);
      const sem = r.both ? .65 * sj + .35 * sc : (jv.length ? sj : sc);
      const why = r.both ? (sc >= .35 ? 'cv' : 'gap') : x.why;
      return {...x, sj, sc, why, s: .45 * x.s + .55 * sem};
    }).filter(x => (jv.length ? x.sj : x.sc) >= .2)      // the model says it is unrelated: drop it
      .sort((a, b) => b.s - a.s);
    return list.length >= 3 ? list : r.list;
  } catch (e) { console.warn('local model off:', e.message); return null; }
}
async function pdfText(file){
  if (!D.ml?.pdf) throw new Error(tr('PDF reading is not switched on yet: paste the text instead.'));
  if (file.size > 8e6) throw new Error(tr('That PDF is over 8 MB: paste the text instead.'));
  ML.pdf ||= await import(D.ml.pdf).then(m => m.default());
  return ML.pdf.text(await file.arrayBuffer());
}
function roleFor(list){
  const c = {}; for (const {q} of list) for (const r of q.roles) c[r] = (c[r] || 0) + 1;
  return Object.entries(c).sort((a, b) => b[1] - a[1]).find(([r]) => [...$('role').options].some(o => o.value === r))?.[0];
}
let posT = 0;
const WHY = {cv:[tr('on your CV'), tr('Your CV shows this, so expect depth')], gap:[tr('gap'), tr('The post asks for it, your CV does not show it')], job:[tr('in the post'), tr('From the job post')]};
function analyse(now){
  clearTimeout(posT);
  posT = setTimeout(async () => {
    const job = $('job').value.trim(), cv = $('cv').value.trim(), box = $('fit');
    const r = suggest(job, cv);
    if (!r.list.length) { box.hidden = true; S.picked = []; return; }
    box.hidden = false;
    const draw = (list, how) => {
      if (!S.pickTouched) S.picked = list.slice(0, +$('count').value).map(x => x.q.id);
      else S.picked = (S.picked || []).filter(id => list.some(x => x.q.id === id));
      const role = roleFor(list);
      $('fitHead').innerHTML = `${esc(job.length >= 40 ? tr('Suggested for this position') : tr('Suggested for your CV'))} <span class="fit-how">${esc(how)}</span>`;
      $('fitMeta').innerHTML = [r.level && `${tr('Level:')} <b>${esc(LEVEL[r.level])}</b>`, role && `${tr('Closest role:')} <b>${esc(roleName(role))}</b>`, r.terms.length && `${r.both ? tr('In both') : tr('Skills matched')}: ${r.terms.slice(0, 8).map(esc).join(', ')}`].filter(Boolean).join(' · ')
        + ((role && role !== $('role').value) || (r.level && r.level !== $('level').value) ? ` <button type="button" class="linkish" id="fitApply" data-role="${esc(role || '')}" data-level="${esc(r.level || '')}">${tr('Use these settings')}</button>` : '');
      $('fitList').innerHTML = list.map(({q, hit, why}) => `<li><label><input type="checkbox" data-q="${esc(q.id)}"${S.picked.includes(q.id) ? ' checked' : ''}><span><span class="fit-q">${esc(q.q)}</span><span class="fit-tags"><span class="w-${esc(why)}" title="${esc(WHY[why][1])}">${esc(WHY[why][0])}</span><span>${esc(D.topics[q.topic]?.name || q.topic)}</span><span>${esc(LEVEL[q.level])}</span>${hit.slice(0, 3).map(w => `<span class="m">${esc(w)}</span>`).join('')}</span></span></label></li>`).join('');
      $('fitCount').textContent = S.picked.length ? tr('{n} ticked: the interview asks these first.', {n: S.picked.length}) : tr('Tick questions to ask them first.');
    };
    const own = job.length >= 40 || (cv.length >= 40 && !cv.startsWith('Sample CV:'));   // never fetch 38 MB for the sample text
    const ai = D.ml?.embed && $('useAI').checked && D.deviceOK !== false && own;
    draw(r.list, ai ? 'keywords; local model checking…' : 'matched on keywords, in your browser');
    if (ai) { const sem = await rerank(job, cv, r); if ($('job').value.trim() === job && $('cv').value.trim() === cv) draw(sem || r.list, sem ? 'checked by a local AI model (MiniLM, on this device)' : 'matched on keywords, in your browser'); }
  }, now ? 0 : 350);
}

/* ---------- can this device run the local models? ---------- */
async function deviceCheck(){
  const ok = (id, good, text) => { $(id).textContent = text; $(id).className = good === true ? 'ok' : good === false ? 'bad' : 'meh'; return good; };
  let simd = false;
  try { simd = WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11])); } catch (e) {}
  const wasm = ok('devWasm', typeof WebAssembly === 'object' && simd, typeof WebAssembly !== 'object' ? tr('No WebAssembly') : simd ? tr('Yes (with SIMD)') : tr('WebAssembly without SIMD: slow'));
  const cores = navigator.hardwareConcurrency || 0;
  const cpu = ok('devCpu', cores >= 8 ? true : cores >= 4 ? null : cores ? false : null, cores ? tr('{n} cores', {n: cores}) : tr('Not reported'));
  const mem = navigator.deviceMemory;              // Chrome/Edge only, capped at 8
  const ram = ok('devMem', mem == null ? null : mem >= 8 ? true : mem >= 4 ? null : false, mem == null ? tr('Not reported by this browser') : mem >= 8 ? tr('8 GB or more') : tr('about {n} GB', {n: mem}));
  let disk = null;
  try { const e = await navigator.storage?.estimate?.(); if (e?.quota) disk = ok('devDisk', e.quota - (e.usage || 0) > 100e6 ? true : false, tr('{n} MB free for this site', {n: Math.round((e.quota - (e.usage || 0)) / 1e6).toLocaleString()})); else ok('devDisk', null, tr('Not reported')); } catch (e) { ok('devDisk', null, tr('Not reported')); }
  const gpu = ok('devGpu', navigator.gpu ? true : null, navigator.gpu ? tr('WebGPU available') : tr('No WebGPU (fine, just slower)'));
  const bad = [wasm, cpu, ram, disk].includes(false);
  const great = wasm && cpu === true && ram !== false && ram !== null || wasm && cpu === true && mem == null;
  const v = !wasm ? ['bad', tr('Not enough for the local model: suggestions use keywords only.')]
    : bad ? ['meh', tr('It will work, but slowly: expect several seconds per check. Keyword suggestions appear first.')]
    : great ? ['ok', tr('Good: this device runs the local model comfortably (about a second per check).')]
    : ['meh', tr('Enough: the local model runs, a little slower than on a recent laptop.')];
  $('devBadge').textContent = tr({ok:'your device is ready', meh:'your device is OK', bad:'keyword mode on this device'}[v[0]]);
  $('devBadge').className = 'dev-badge ' + v[0];
  $('devVerdict').textContent = v[1]; $('devVerdict').className = 'dev-verdict ' + v[0];
  D.deviceOK = !!wasm;
  let pref = null; try { pref = JSON.parse(localStorage.getItem('k101-interview-ai')); } catch (e) {}
  $('useAI').checked = pref ?? (!!wasm && !bad);   // default off on weak devices: keyword mode instead
  $('useAI').disabled = !wasm;
  if (!D.ml?.embed) { $('useAI').checked = false; $('useAI').disabled = true; $('useAI').parentElement.title = tr('The local model is not switched on for this site yet'); }
}

/* ---------- interview plan ---------- */
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function plan(st){
  const lv = {L1:['L1'], L2:['L1','L2'], L3:['L2','L3']}[st.level];
  let pool = D.questions.filter(q => q.roles.includes(st.role) && lv.includes(q.level) && q.topic !== 'behavioral');
  if (pool.length < st.count * 3) pool = pool.concat(D.questions.filter(q => !pool.includes(q) && q.roles.includes(st.role) && q.topic !== 'behavioral'));
  const want = st.count;
  const out = [], used = new Set();
  const take = list => { for (const q of shuffle(list.slice())) { if (out.length >= want) return; if (!used.has(q.topic) || list.length < 3) { out.push({kind:'bank', id:q.id}); used.add(q.topic); } } };
  const rep = st.topics.length && want >= 3 ? shuffle(D.reported.filter(r => st.topics.includes(r.topic))).slice(0, 1) : [];   // no company names: reported questions come by topic
  const nBank = want - rep.length - (want >= 5 ? 1 : 0);
  for (const id of st.picked || []) if (out.length < nBank && D.qById[id]) { out.push({kind:'bank', id}); used.add(D.qById[id].topic); }
  const np = out.length;
  if (st.topics.length) take(pool.filter(q => st.topics.includes(q.topic) && !out.some(o => o.id === q.id)).slice(0, 999));
  out.splice(Math.max(np, Math.ceil(nBank * .7)));
  const rest = pool.filter(q => !out.some(o => o.id === q.id));
  for (const q of shuffle(rest)) { if (out.length >= nBank) break; if (!used.has(q.topic)) { out.push({kind:'bank', id:q.id}); used.add(q.topic); } }
  for (const q of shuffle(rest)) { if (out.length >= nBank) break; if (!out.some(o => o.id === q.id)) out.push({kind:'bank', id:q.id}); }
  rep.forEach((r, i) => out.splice(Math.min(out.length, 1 + i * 2), 0, {kind:'rep', id:r.id}));
  if (want >= 5) { const b = shuffle(D.questions.filter(q => q.topic === 'behavioral' && lv.includes(q.level)))[0]; if (b) out.push({kind:'bank', id:b.id}); }
  return out.slice(0, want);
}
const getQ = it => it.kind === 'bank' ? D.qById[it.id] : D.repById[it.id];

/* ---------- answer check ---------- */
const stem = w => w.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);
function terms(p){ return [...new Set((p.match(/[A-Za-z][A-Za-z0-9-]*|\d+(?:\.\d+)?/g) || []).filter(w => /\d/.test(w) || (w.length > 3 && !STOP.has(w.toLowerCase())) || /^[A-Z]{2,}$/.test(w)).map(stem))]; }
function covers(point, answer){
  const t = terms(point); if (!t.length) return false;
  const a = new Set((answer.match(/[A-Za-z][A-Za-z0-9-]*|\d+(?:\.\d+)?/g) || []).map(stem));
  const hit = t.filter(x => a.has(x)).length;
  return hit >= Math.max(1, Math.ceil(t.length * 0.5));
}

/* ---------- Khutwa101 links ---------- */
const KIND = {lesson:'Lesson', lab:'Lab', demo:'Demo'};
function learnFor(q){                       // per-question links, else the topic's own lessons
  const own = D.learn[q.id];
  if (own && own.length) return own;
  const tp = D.topics[q.topic];
  return [...(tp?.lessons || []).slice(0, 1).map(l => ({kind:'lesson', ...l})), ...(tp?.labs || []).slice(0, 1).map(l => ({kind:'lab', ...l}))];
}
const learnHTML = ls => ls.map(l => `<a class="lk" href="${url(l.url)}" rel="noopener" target="_blank"><span>${esc(KIND[l.kind] || 'Lesson')}${l.course ? ' · ' + esc(l.course) : ''}</span>${esc(l.title)}</a>`).join('');

/* ---------- flow ---------- */
function nameInfo(raw){
  const v = raw.trim(); if (!v) return null;
  const low = v.toLowerCase();
  return D.names.find(n => n.en.toLowerCase() === low || n.ar === v || n.slug === low) || {en:v, slug:null};
}
function startTimer(){
  t0 = Date.now();
  clearInterval(tick);
  $('timer').textContent = '00:00';
  tick = setInterval(() => { if (!S.paused) { updateTime(); nudge(); } }, 500);
}
function updateTime(){
  const s = Math.floor((Date.now() - t0) / 1000);
  $('timer').textContent = [Math.floor(s / 60), s % 60].map(v => String(v).padStart(2, '0')).join(':');
}
function pauseSession(on){
  if (on) { S.paused = Date.now(); stopVoice(); }
  else if (S.paused) { t0 += Date.now() - S.paused; S.paused = 0; S.typedAt = Date.now(); }
}
function finishEarly(){
  stopVoice();
  if (!S.results.length) { $('again').click(); return; }
  S.queue.length = S.results.length;
  S.idx = S.queue.length - 1;
  next();
}
// A gentle word if the candidate has been quiet for a while (never while the interviewer talks).
function nudge(){
  if (S.phase !== 'ask' || !S.askedAt || $('call').classList.contains('talk')) return;
  if (STT.rec || STT.busy || STT.starting) S.typedAt = Date.now();   // speaking (or being transcribed) is activity: never nudge over it
  const quiet = (Date.now() - Math.max(S.askedAt, S.typedAt || 0)) / 1000;
  if (S.nudged === 0 && quiet > 45) { S.nudged = 1; say([line('nudge-1') || line('nudge')].filter(Boolean)); }
  else if (S.nudged === 1 && quiet > 120) { S.nudged = 2; say([line('nudge-2')].filter(Boolean)); }
}

async function start(e, preset){
  e?.preventDefault();
  if (e?.type === 'submit' && jStep < 3) { step(jStep + 1); return; }      // Enter in a field moves on a step, it does not start
  if (S.phase !== 'setup') return;
  document.dispatchEvent(new Event('k101:start'));
  if (aiOn()) embedder().catch(() => {}); if (sttOn()) vadWorker();             // warm the model while the greeting plays
  const st = {name:$('name').value, role:$('role').value, level:$('level').value, count:+$('count').value, topics:S.chosen.slice(), picked:(S.picked || []).slice()};
  st.browserOnly = !!preset;
  st.mock = !preset && $('mode')?.value === 'mock';
  const queue = preset || plan(st);
  if (!queue.length) return;
  S = {...S, phase:'ask', setup:st, queue, idx:0, results:[], transcript:[], follow:null, paused:0, micFor:null, submitting:false};
  S.adaptive = st.mock && !st.picked.length && !st.topics.length;
  $('answer').value = '';
  save();
  const n = nameInfo(st.name);
  const greet = [];
  if (n?.slug) greet.push({key:`names/${n.slug}.ar`, text:`أهلاً يا ${n.ar}`, ar:true});
  else greet.push(n ? {key:'lines/hello.en', text:`Hi ${n.en}, and welcome.`, speak:`Hi ${n.en}, and welcome.`} : line('hello'));
  greet.push({key:'lines/generic-role.en', text:'Welcome to your mock interview for a wireless and DSP role.'});
  greet.push({key:'lines/intro.en', text:D.lines.intro});
  greet.push(line('first'));
  startTimer();
  M.react('delighted', 900);
  await ask(preset ? [greet[0], line('first')].filter(Boolean) : greet);   // quick sessions: a short hello; full welcome otherwise
}

function show(){
  $('setup').hidden = S.phase !== 'setup';
  $('answerCard').hidden = !['ask', 'think', 'fb'].includes(S.phase);
  $('report').hidden = S.phase !== 'report';
  const st = S.setup;
  $('callTitle').textContent = S.phase === 'setup' ? tr('Mock interview') : `Wireless & DSP · ${roleName(st.role)}`;
  $('callMeta').textContent = S.phase === 'setup' ? tr('Not started') : S.phase === 'report' ? tr('Finished') : tr('Question {i} of {n}', {i: S.idx + 1, n: S.queue.length});
  if (['ask', 'think', 'fb'].includes(S.phase)) drawQ();
  if (S.phase === 'report') drawReport();
  journey();
  document.dispatchEvent(new CustomEvent('k101:phase', {detail: {phase: S.phase, idx: S.idx}}));
}

// The setup is a short journey, one step at a time: 1 about you, 2 job and CV, 3 get ready;
// then 4 the interview and 5 the feedback. The bar on top shows where you are throughout.
let jStep = 1;
function journey(){
  const at = S.phase === 'setup' ? jStep : S.phase === 'report' ? 5 : 4;
  for (const li of document.querySelectorAll('#journey [data-j]')) {
    const j = +li.dataset.j; li.classList.toggle('done', j < at); li.classList.toggle('now', j === at);
    if (j === at) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    const b = li.querySelector('button'); if (b) b.disabled = S.phase !== 'setup' || j > 3;
  }
}
function step(n, focus = true){
  jStep = Math.max(1, Math.min(3, n));
  for (const f of document.querySelectorAll('#setup .step')) f.hidden = +f.dataset.step !== jStep;
  $('stepBack').hidden = jStep === 1;
  $('stepNext').hidden = jStep === 3; $('start').hidden = jStep !== 3;
  $('stepNext').textContent = jStep === 2 && !$('job').value.trim() && !$('cv').value.trim() ? tr('Skip this step') : tr('Next');
  journey();
  if (!focus) return;
  const lg = document.querySelector(`#setup .step[data-step="${jStep}"] legend`);
  lg.tabIndex = -1; lg.focus({preventScroll: true});
  const top = $('journey').getBoundingClientRect().top;
  if (top < 0 || top > innerHeight * .4) $('journey').scrollIntoView({block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
}

function drawQ(){
  const it = S.queue[S.idx], q = getQ(it), r = S.results[S.idx];
  $('qNum').textContent = `${tr('Question {i} of {n}', {i: S.idx + 1, n: S.queue.length})} · ${it.kind === 'rep' ? tr('Reported') : LEVEL[q.level] + ' · ' + tr(q.type)}`;
  $('qTopic').textContent = D.topics[q.topic]?.name || q.topic;
  $('qText').textContent = q.q;
  const qa = it.kind === 'bank' && D.qtr?.[q.id]; $('qTr').hidden = !qa; $('qTr').textContent = qa || '';
  $('qSrc').hidden = it.kind !== 'rep';
  if (it.kind === 'rep') $('qSrc').textContent = `${tr('Reported by a candidate')}${q.date ? ' (' + q.date + ')' : ''} · ${q.src}`;
  $('qChips').innerHTML = `<span class="chip">${esc(D.topics[q.topic]?.name || '')}</span>` + (it.kind === 'rep' ? `<span class="chip">${esc(tr('Reported'))}</span>` : `<span class="chip">${esc(LEVEL[q.level])}</span>`);
  $('answer').value = r?.answer ?? $('answer').value;
  $('answer').disabled = S.phase === 'fb';
  $('submit').hidden = $('skip').hidden = S.phase === 'fb';
  $('mic').hidden = S.phase !== 'ask' || !sttOn();
  $('feedback').hidden = S.phase !== 'fb';
  if (S.phase === 'fb') drawFb();
}

async function ask(pre = []){
  S.askedAt = 0; S.phase = 'ask'; S.follow = null; followUI(false); $('answer').value = ''; show(); save();
  const it = S.queue[S.idx], q = getQ(it);
  const lead = [];
  const half = S.queue.length >= 6 && S.idx === Math.floor(S.queue.length / 2);
  if (S.idx > 0) lead.push(S.idx === S.queue.length - 1 ? line('last') : half ? line('halfway') : line('next'));
  if (S.idx > 0 && it.kind === 'bank' && q.level === 'L3' && getQ(S.queue[S.idx - 1])?.level !== 'L3' && S.idx !== S.queue.length - 1) lead.push(line('hard'));
  if (it.kind === 'rep') lead.push(line('reported'));
  await say([...pre, ...lead.filter(Boolean), {key: it.kind === 'bank' ? qKey(q) : null, text: it.kind === 'bank' ? qSaid(q) : q.q}]);
  S.askedAt = Date.now(); S.nudged = 0;
  if (S.phase === 'ask' && !S.paused && !document.querySelector('dialog[open]') && matchMedia('(pointer:fine)').matches && !$('answer').hidden) $('answer').focus({preventScroll:true});
}

async function submit(skip = false){
  if (S.phase !== 'ask' || S.paused || STT.starting || S.submitting) return;
  S.submitting = true;
  try {
    if (STT.rec || STT.busy) {
      await stopRec(skip);
      if (!skip) { $('submit').disabled = true; await sttIdle(); $('submit').disabled = false; }   // Skip never waits for speech-to-text
      if (S.phase !== 'ask') return;
    }
  } catch (e) { console.warn('stop recording:', e); $('submit').disabled = false; }
  finally { S.submitting = false; }
  if (!skip) window.K101Chat?.gather();
  micState('');
  const it = S.queue[S.idx], q = getQ(it), fu = S.follow === S.idx ? S.results[S.idx]?.first : null;
  if (fu && skip) skip = false;                        // "That's all" after a follow-up: grade what they already said
  const ans = skip ? '' : $('answer').value.trim() || fu?.answer || '';
  const hits = it.kind === 'bank' ? q.a.map((p, i) => !skip && (covers(p, ans) || !!fu?.hits[i])) : [];
  const r = S.results[S.idx] = {answer:ans, hits, skipped:skip, self:null, ...(fu ? {first:fu, followed: ans !== fu.answer} : {})};
  if (fu) { S.follow = null; followUI(false); }
  if (!skip) {                                         // think out loud, then pause a moment, like a person would
    S.phase = 'think'; document.body.dataset.phase = 'think'; $('mic').hidden = true; $('answer').disabled = true; $('submit').hidden = $('skip').hidden = true;
    stopVoice();
    const semP = it.kind === 'bank' ? Promise.race([semHits(q, ans), pause(9000).then(() => null)]) : null;   // runs during the pause
    const r0 = Math.random();                          // a quick reaction, a thinking line, or both: never the same rhythm
    if ($('sound').checked) await say((r0 < .4 ? [line('ack')] : r0 < .8 ? [line('think')] : [line('ack'), line('think')]).filter(Boolean));
    await think($('sound').checked ? 950 : 180);
    const said = semP && await semP;
    if (said) { r.ai = true; r.hits = hits.map((h, i) => h || said[i]); }
    // One follow-up, like a real interviewer, when a real attempt misses points (never twice for one question)
    if (!S.setup.mock && it.kind === 'bank' && !fu && score(S.idx) < .67 && ans.split(/\s+/).length >= 4 && D.audio.has('lines/followup.en')) {
      r.first = {answer:ans, hits:r.hits.slice(), score:score(S.idx), ai:!!r.ai};
      S.follow = S.idx; S.phase = 'ask'; S.askedAt = Date.now(); S.nudged = 2;   // no "take your time" nudge on a follow-up
      show(); followUI(true);
      M.react('hmm', 1400);
      await say([line('followup')].filter(Boolean));
      if (S.phase === 'ask' && S.follow === S.idx) { const a = $('answer'); a.focus(); a.setSelectionRange(a.value.length, a.value.length); }
      return;
    }
  }
  const sc = score(S.idx);
  if (S.setup.mock) {
    stopVoice();
    // Only adjust an unpinned, general interview. Keep the scheduled topic and role.
    const upcoming = S.queue[S.idx + 1];
    if (S.adaptive && upcoming?.kind === 'bank' && it.kind === 'bank' && (sc < .34 || sc >= .8)) {
      const levels = ['L1', 'L2', 'L3'];
      const level = levels[levels.indexOf(q.level) + (sc >= .8 ? 1 : -1)];
      const choices = D.questions.filter(x => x.level === level && x.roles.includes(S.setup.role)
        && x.topic === getQ(upcoming).topic && !S.queue.some(a => a.id === x.id));
      if (choices.length) upcoming.id = shuffle(choices)[0].id;
    }
    return next();
  }
  S.phase = 'fb'; show(); save();
  const grp = skip ? 'skip' : it.kind === 'rep' ? null : sc >= .67 ? 'fb-high' : sc >= .34 ? 'fb-mid' : 'fb-low';
  M.react(skip ? 'encourage' : it.kind === 'rep' ? 'encourage' : sc >= .67 ? 'impressed' : sc >= .34 ? 'hmm' : 'concern', 2200); if (!skip && sc >= .34) M.nod();
  const prev = S.idx > 0 && S.queue[S.idx - 1].kind === 'bank' ? score(S.idx - 1) : 0;
  const out = [grp && line(grp), grp === 'fb-high' && prev >= .67 && line('streak')].filter(Boolean);
  if (out.length) say(out); else stopVoice();
}
function followUI(on){                              // the answer card during a follow-up
  $('followNote').hidden = !on;
  $('submit').textContent = on ? tr('Add to my answer') : tr('Submit answer');
  $('skip').textContent = on ? tr("That's all") : tr('Skip');
  if (on) { const a = $('answer'); if (a.value && !/\n$/.test(a.value)) a.value += '\n'; }
}
function score(i){
  const r = S.results[i], it = S.queue[i];
  if (!r) return 0;
  if (r.skipped) return 0;
  if (it.kind === 'rep') return r.self ?? null;
  return r.hits.length ? r.hits.filter(Boolean).length / r.hits.length : 0;
}
const shareText = () => (S.results[S.idx]?.answer || '').trim().slice(0, 2400);
function resetShare(){ const sh = $('share'); sh.open = false; sh.dataset.at = Date.now(); sh.hidden = !shareText();
  for (const x of ['shareOk', 'shareNote']) $(x).disabled = false; $('shareOk').checked = false; $('shareNote').value = ''; $('shareState').textContent = ''; $('shareSend').disabled = true; }
function drawFb(){
  if ($('betaFb').dataset.for !== String(S.idx)) { resetShare(); $('betaFb').dataset.for = S.idx; $('betaFb').classList.remove('done'); $('betaFb').firstElementChild.textContent = tr('Beta: was this question useful?'); }
  const it = S.queue[S.idx], q = getQ(it), r = S.results[S.idx], sc = score(S.idx);
  if (it.kind === 'bank') {
    $('fbScore').textContent = Math.round(sc * 100) + '%';
    $('fbLine').textContent = r.skipped ? tr('Skipped. Here is what a strong answer covers.') : tr(r.ai ? '{k} of {n} strong-answer points found, checked by the local AI model on your device.' : '{k} of {n} strong-answer points found by keywords.', {k: r.hits.filter(Boolean).length, n: r.hits.length}) + (r.followed ? ' ' + tr('({k} before the follow-up)', {k: r.first.hits.filter(Boolean).length}) : '') + ' ' + tr('Tick any you did cover.');
    $('fbPoints').innerHTML = q.a.map((p, i) => `<li class="${r.hits[i] ? 'hit' : ''}"><button type="button" data-p="${i}" ${r.skipped ? 'disabled' : ''} aria-pressed="${!!r.hits[i]}" aria-label="${esc(tr('Covered'))}">${r.hits[i] ? '✓' : ''}</button><span>${esc(p.replace(/\.$/, ''))}</span></li>`).join('');
    $('selfRate').hidden = true;
  } else {
    $('fbScore').textContent = sc == null ? '–' : Math.round(sc * 100) + '%';
    $('fbLine').textContent = tr('Reported questions have no model answer yet. Rate yourself.');
    $('fbPoints').innerHTML = '';
    $('selfRate').hidden = r.skipped;
    if (r.skipped) $('fbLine').textContent = tr('Skipped');
    for (const b of $('selfRate').querySelectorAll('button')) b.setAttribute('aria-pressed', String(r.self === +b.dataset.v));
  }
  window.K101Studio?.coach(it, r);
  const ls = learnFor(q);
  $('fbLearn').innerHTML = ls.length ? `<span class="lh">${esc(tr('Learn more on Khutwa101'))}</span>${learnHTML(ls)}` : `<span class="lh">${esc(tr('Khutwa101 lesson on this topic is coming.'))}</span>`;
  $('next').textContent = S.idx === S.queue.length - 1 ? tr('See my report') : tr('Next question');
}
async function next(){
  if (S.idx >= S.queue.length - 1) {
    stopVoice();
    clearInterval(tick);
    updateTime();
    S.phase = 'report';
    show();
    save();
    const all = S.queue.map((_, i) => score(i)).filter(x => x != null), avg = all.length ? all.reduce((x, y) => x + y, 0) / all.length : 0;
    M.react(avg >= .5 ? 'proud' : 'encourage', 2600);                      // the interviewer closes the session, as before
    await say([line('closing'), line(avg >= .67 ? 'end-high' : avg >= .4 ? 'end-mid' : 'end-low')].filter(Boolean));
    return;
  }
  S.idx++; await ask();
}

function drawReport(){
  const by = {};
  S.queue.forEach((it, i) => { const q = getQ(it), s = score(i); if (s == null) return; (by[q.topic] ||= []).push(s); });
  const rows = Object.entries(by).map(([t, a]) => [t, a.reduce((x, y) => x + y, 0) / a.length]).sort((a, b) => a[1] - b[1]);
  const scores = Object.values(by).flat();
  const all = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
  const n = nameInfo(S.setup.name);
  $('repTitle').textContent = n ? tr('{name}, here is how it went', {name: LANG === 'en' ? n.en : n.ar || n.en}) : tr('Here is how it went');
  $('repScore').textContent = all == null ? '—' : Math.round(all * 100) + '%';
  $('repBars').innerHTML = rows.map(([t, v]) => `<div class="bar ${v < .34 ? 'low' : ''}"><span>${esc(D.topics[t]?.name || t)}</span><i><b style="width:${Math.round(v * 100)}%"></b></i><span>${Math.round(v * 100)}%</span></div>`).join('');
  const weakQ = S.queue.map((it, i) => [getQ(it), score(i)]).filter(([q, sc]) => sc != null && sc < .67);
  const seen = new Set();
  $('repLearn').innerHTML = (weakQ.length ? weakQ : S.queue.map(it => [getQ(it), 0]).slice(0, 2)).map(([q]) => {
    const ls = learnFor(q).filter(l => !seen.has(l.url) && seen.add(l.url));
    return ls.length ? `<li><b>${esc(D.topics[q.topic]?.name || q.topic)}</b><span class="qq">${esc(q.q)}</span><div class="lks">${learnHTML(ls)}</div></li>` : '';
  }).join('') || `<li>${esc(tr('Nothing weak this time. Try a harder level.'))}</li>`;
  $('repAnswers').innerHTML = S.queue.map((it, i) => { const q = getQ(it), r = S.results[i] || {}; return `<div class="ans"><p><b>${esc(q.q)}</b></p><p class="you">${r.skipped ? esc(tr('Skipped')) : esc(r.answer || '')}</p>${it.kind === 'bank' ? `<p>${esc(tr('Strong answer:'))} ${esc(q.a.join('; '))}</p>` : ''}</div>`; }).join('');
}

/* ---------- bank browser ---------- */
let bankShown = 24;
function drawBank(){
  const qs = $('bq').value.trim().toLowerCase(), tp = $('bt').value, lv = $('bl').value, src = $('bs').value;
  const list = (src === 'bank' ? D.questions : D.reported).filter(q => (!tp || q.topic === tp) && (!lv || q.level === lv) && (!qs || q.q.toLowerCase().includes(qs)));
  $('bankCount').textContent = tr(list.length === 1 ? '1 question' : '{n} questions', {n: list.length});
  $('bankList').innerHTML = list.slice(0, bankShown).map(q => `<article class="q"><div class="meta"><b>${esc(D.topics[q.topic]?.name || q.topic)}</b><span>${src === 'bank' ? esc(LEVEL[q.level] + ' · ' + tr(q.type)) : esc(tr('Reported by a candidate') + (q.date ? ' · ' + q.date : ''))}</span></div><p>${esc(q.q)}</p>${src === 'bank' ? `<details><summary>${esc(tr('Strong answer'))}</summary><ul>${q.a.map(p => `<li>${esc(p)}</li>`).join('')}</ul><div class="lks">${learnHTML(learnFor(q))}</div></details>` : `<div class="meta">${esc(q.src)}</div>`}</article>`).join('');
  $('bankMore').hidden = list.length <= bankShown;
  document.querySelectorAll('#bankList article').forEach((el, i) => { el.dataset.question = list[i].id; });
}

/* ---------- mascot: mini Hisham in CSS 3D (sheets in mascot/) ---------- */
const M = (() => {
  const DIR = ['up-left','up','up-right','left','center','right','down-left','down','down-right'];
  const RE = ['blink','heart','sparkle','surprised','wink','bashful','sleepy','dizzy','delighted'];
  // Interview sheet (third 3x3): mouths for lip-sync and interviewer faces. Until it loads, each falls back.
  const EX = ['talk-a','talk-b','listen','think','impressed','hmm','encourage','concern','proud'];
  const FALL = {impressed:'sparkle', hmm:'surprised', encourage:'wink', concern:'bashful', proud:'delighted'};
  let hasX = false; const faces = () => { const im = new Image(); im.onload = () => { hasX = true; }; im.src = here('mascot/hisham-interview.webp'); };
  const RING = ['right','down-right','down','down-left','left','up-left','up','up-right'];
  const cell = (l, n) => { const i = l.indexOf(n); return (i % 3) * 50 + '% ' + Math.floor(i / 3) * 50 + '%'; };
  const box = $('m3d'), face = $('mFace'), react = $('mReact'), squash = $('mSquash'), call = $('call');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  let cur = {rx:0, ry:0}, ptr = null, dir = 'center', rTimer = null, held = null, boops = {n:0, at:0}, last = Date.now(), lvl = 0, thinking = false, spoke = {};
  const quip = g => { if (call.classList.contains('talk') || S.phase === 'think' || (spoke[g] && Date.now() - spoke[g] < 60000) || !$('sound').checked) return; spoke[g] = Date.now(); const l = line(g); if (l) say([l]); };
  const buf = new Uint8Array(512);
  const look = d => { if (d !== dir) { dir = d; face.style.backgroundPosition = cell(DIR, d); } };
  const paint = r => { const x = EX.includes(r); react.classList.toggle('x', x); react.style.backgroundPosition = x ? cell(EX, r) : cell(RE, r); };
  const show = (r, ms) => { clearTimeout(rTimer); if (r && EX.includes(r) && !hasX) r = FALL[r] || null; held = r; face.style.opacity = r ? 0 : 1; react.style.opacity = r ? 1 : 0; if (r) { paint(r); if (ms) rTimer = setTimeout(() => show(null), ms); } };
  let mouth = null;                       // lip-sync frame shown over the face while speaking
  const lip = m => { if (m === mouth) return; mouth = m; if (held) return; face.style.opacity = m ? 0 : 1; react.style.opacity = m ? 1 : 0; if (m) paint(m); };
  const bounce = () => { if (!still && squash.animate) squash.animate([{transform:'scale(1,1)'},{transform:'scale(1.08,.88)',offset:.2},{transform:'scale(.96,1.06)',offset:.5},{transform:'scale(1,1)'}], {duration:420, easing:'ease-out'}); };
  function target(){                      // where to look: listener while speaking, answer box while typing, else pointer
    if (call.classList.contains('talk')) return null;
    const a = document.activeElement;
    if (a && (a.id === 'answer' || a.id === 'cv')) { const r = a.getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + 30}; }
    return fine ? ptr : null;
  }
  function frame(t){
    if (analyser && call.classList.contains('talk')) {
      analyser.getByteTimeDomainData(buf);
      let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v - 128));
      lvl += (Math.min(1, m / 60) - lvl) * .35;
    } else lvl *= .85;
    call.style.setProperty('--lvl', lvl.toFixed(2));
    const b = box.getBoundingClientRect(), cx = b.left + b.width / 2, cy = b.top + b.height / 2;
    const tg = target();
    let want = {rx:0, ry:0};
    if (hasX && !held) lip(thinking ? 'think' : call.classList.contains('talk') ? (lvl > .42 ? 'talk-b' : lvl > .12 ? 'talk-a' : 'listen') : STT.rec || (S.phase === 'ask' && document.activeElement?.id === 'answer' && Date.now() - (S.typedAt || 0) < 1500) ? 'listen' : null);
    if (thinking) {                       // eyes up, drifting left and right, head tilted back a little
      const side = Math.sin(t / 900) > 0;
      if (!held && !hasX) look(side ? 'up-right' : 'up-left');
      want = {rx: 7, ry: side ? 9 : -9};
    } else if (tg) {
      const dx = tg.x - cx, dy = tg.y - cy;
      want = {ry: Math.max(-1, Math.min(1, dx / 420)) * 18, rx: -Math.max(-1, Math.min(1, dy / 420)) * 12};
      if (!held) look(Math.hypot(dx, dy) < 70 ? 'center' : RING[(Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8]);
    } else if (!held) look('center');
    if (!still) { want.rx += Math.sin(t / 140) * lvl * 7; want.ry += Math.sin(t / 2300) * 3; }
    cur.rx += (want.rx - cur.rx) * .12; cur.ry += (want.ry - cur.ry) * .12;
    box.style.setProperty('--rx', cur.rx.toFixed(2));
    box.style.setProperty('--ry', cur.ry.toFixed(2));
    box.style.setProperty('--fy', still ? 0 : (Math.sin(t / 1100) * 6 - lvl * 4).toFixed(2));
    if (S.phase === 'ask' && Date.now() - last > 30000 && !held) show('sleepy');
    requestAnimationFrame(frame);
  }
  const wake = () => { last = Date.now(); if (held === 'sleepy') { show(null); quip('wake'); } };
  addEventListener('pointermove', e => { ptr = {x: e.clientX, y: e.clientY}; wake(); }, {passive:true});
  addEventListener('keydown', wake, true);
  $('call').addEventListener('pointermove', e => { const r = $('call').getBoundingClientRect(); $('call').style.setProperty('--sx', (e.clientX - r.left) + 'px'); $('call').style.setProperty('--sy', (e.clientY - r.top - 50) + 'px'); }, {passive:true});
  $('mHead').addEventListener('click', () => {
    const now = Date.now(); boops.n = now - boops.at < 1600 ? boops.n + 1 : 1; boops.at = now; wake();
    if (boops.n >= 4) { boops.n = 0; show('dizzy', 1100); quip('dizzy'); }
    else { show('blink'); setTimeout(() => show(['heart','sparkle','delighted'][(boops.n - 1) % 3], 440), 120); if (boops.n === 1 && S.phase !== 'ask') quip('boop'); }
    bounce();
  });
  look('center'); show(null); requestAnimationFrame(frame);
  setInterval(() => { if (!held && !call.classList.contains('talk') && Math.random() < .5) show('blink', 160); }, 4200);
  return {react: (r, ms = 1600) => { wake(); show(r, ms); bounce(); }, nod: () => { if (!still && box.animate) box.animate([{transform:'translateY(0)'},{transform:'translateY(5px)',offset:.35},{transform:'translateY(0)'}], {duration:520, easing:'ease-in-out', iterations:2}); }, wake, think: on => { thinking = on; if (on) { last = Date.now(); show(null); } }, faces};
})();
function talk(on){ $('call').classList.toggle('talk', on); if (on) M.wake(); }
// Read-only hooks for add-ons (the open-source local app's Claude helper, whiteboard and code pad use them).
// Nothing on khutwa101.com listens: the 'k101:phase' event from show() goes nowhere there.
window.K101 = {get S(){ return S; }, get D(){ return D; }, getQ, score, drawFb, say, line, tr, esc, react: (r, ms) => M.react(r, ms), think: on => M.think(on)};

/* ---------- state ---------- */
function save(){ try { localStorage.setItem('k101-interview', JSON.stringify({setup:S.setup, cv:$('cv').value, job:$('job').value})); } catch (e) {} }
window.claude?.hot?.snapshot?.(() => ({S, answer:$('answer').value, cv:$('cv').value, job:$('job').value}));

/* ---------- boot ---------- */
async function boot(prev){
  const res = await fetch(here('data.json'));
  if (document.readyState === 'loading') await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, {once:true}));
  D = await res.json();
  for (const k in D.ml || {}) D.ml[k] = here(D.ml[k]);          // workers and imports resolve from this folder
  if (LANG !== 'en') try { D.qtr = await (await fetch(here(`q-${LANG}.json`))).json(); } catch (e) { D.qtr = {}; }
  if (D.faces) M.faces();
  D.audio = new Set(D.audio);
  D.qById = Object.fromEntries(D.questions.map(q => [q.id, q]));
  D.repById = Object.fromEntries(D.reported.map(q => [q.id, q]));
  $('role').innerHTML = Object.keys(D.roles).map(id => [id, D.questions.filter(q => q.roles.includes(id)).length]).filter(r => r[1] >= 10).sort((a, b) => b[1] - a[1]).map(([id, n]) => `<option value="${esc(id)}">${esc(roleName(id))} (${n})</option>`).join('');
  $('nameList').innerHTML = D.names.map(n => `<option value="${esc(n.en)}">${esc(n.ar)}</option>`).join('');
  $('bt').innerHTML = `<option value="">${esc(tr('All topics'))}</option>` + Object.entries(D.topics).map(([id, t]) => `<option value="${esc(id)}">${esc(t.name)}</option>`).join('');
  $('bankTitle').textContent = tr('{n} curated questions, {r} reported by candidates', {n: D.questions.length, r: D.reported.length});
  $('aboutFine').textContent = `${D.audio.size} recorded clips · ${Object.keys(D.topics).length} topics · ${D.names.length} Arabic first names.`;
  let saved = {}; try { saved = JSON.parse(localStorage.getItem('k101-interview') || '{}'); } catch (e) {}
  const st = prev?.S?.setup?.role ? prev.S.setup : saved.setup;
  if (saved.cv) $('cv').value = saved.cv;
  if (saved.job) $('job').value = saved.job;
  if (st?.role) { $('name').value = st.name || ''; $('role').value = st.role; $('level').value = st.level; $('count').value = String(st.count); }

  if (prev?.S) { S = prev.S; if (S.phase === 'think') S.phase = 'ask'; if (prev.cv != null) $('cv').value = prev.cv; if (prev.job != null) $('job').value = prev.job; }
  drawTopicChips(); drawBank(); analyse(true); deviceCheck();
  $('jobPdf').hidden = $('cvPdf').hidden = !D.ml?.pdf;

  window.K101Studio?.init({
    launch: queue => start(null, queue), step, plan, roleName, stopVoice, pauseSession, finishEarly,
    busy: () => S.phase === 'think' || S.submitting || STT.starting || STT.busy || STT.rec,
    speed: rate => { S.speed = rate; if (audio) audio.playbackRate = rate; },
    retry: () => { stopVoice(); S.results.length = S.idx; S.micFor = null; ask(); }
  });
  if (S.phase !== 'setup') {
    S.paused = 0;
    show();
    if (prev?.answer) $('answer').value = prev.answer;
    if (S.phase !== 'report') startTimer();
  }
  $('setup').addEventListener('submit', start);
  $('stepNext').addEventListener('click', () => step(jStep + 1));
  $('stepBack').addEventListener('click', () => step(jStep - 1));
  $('journey').addEventListener('click', e => { const b = e.target.closest('button'); if (b && !b.disabled) step(+b.closest('[data-j]').dataset.j); });
  for (const id of ['cv', 'job']) $(id).addEventListener('input', () => { if (jStep === 2) $('stepNext').textContent = !$('job').value.trim() && !$('cv').value.trim() ? tr('Skip this step') : tr('Next'); });
  step(1, false);
  $('useAI').addEventListener('change', () => { try { localStorage.setItem('k101-interview-ai', JSON.stringify($('useAI').checked)); } catch (e) {} analyse(true); });
  for (const id of ['cv', 'job']) $(id).addEventListener('input', () => { S.pickTouched = false; drawTopicChips(); save(); analyse(); });
  $('fitList').addEventListener('change', e => { const id = e.target.dataset.q; if (!id) return; S.pickTouched = true; S.picked = (S.picked || []).filter(x => x !== id); if (e.target.checked) S.picked.push(id); $('fitCount').textContent = S.picked.length ? tr('{n} ticked: the interview asks these first.', {n: S.picked.length}) : tr('Tick questions to ask them first.'); });
  $('fitMeta').addEventListener('click', e => { const b = e.target.closest('#fitApply'); if (!b) return; if (b.dataset.role) $('role').value = b.dataset.role; if (b.dataset.level) $('level').value = b.dataset.level; b.remove(); });
  $('count').addEventListener('change', () => { if (!S.pickTouched) analyse(true); });
  for (const k of ['job', 'cv']) {
    $(k + 'Pdf').addEventListener('click', () => $(k + 'File').click());
    $(k + 'File').addEventListener('change', async () => {
      const f = $(k + 'File').files[0]; $(k + 'File').value = ''; if (!f) return;
      const st = $(k + 'Status'); st.textContent = tr('Reading {f} on this device…', {f: f.name});
      try {
        const t = await pdfText(f);
        if (t.replace(/\s/g, '').length < 200) throw new Error(tr('This PDF has almost no text (a scan?). Paste the text instead.'));
        $(k).value = t; st.textContent = tr('Read {f}: {n} words. Nothing left your device.', {f: f.name, n: t.split(/\s+/).length});
        S.pickTouched = false; drawTopicChips(); save(); analyse(true);
      } catch (e) { st.textContent = e.message; }
    });
  }
  $('topicChips').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (!b) return; const t = b.dataset.t; S.off ||= []; if (S.chosen.includes(t)) { S.chosen = S.chosen.filter(x => x !== t); S.off.push(t); } else { S.chosen.push(t); S.off = S.off.filter(x => x !== t); } drawTopicChips(); });
  $('submit').addEventListener('click', () => submit(false));
  $('mic').addEventListener('click', async () => {
    if (S.phase !== 'ask' || S.paused || S.submitting) return;    // "Go ahead, I'm listening." first, then the mic opens (so it does not hear itself)
    if (STT.rec) return stopRec();
    if (STT.starting) return; STT.starting = true;
    try { if (S.micFor !== S.idx) { S.micFor = S.idx; const l = line('listening'); if (l) await say([l]); } await startRec(); } finally { STT.starting = false; }
  });
  $('skip').addEventListener('click', () => submit(true));
  $('repeat').addEventListener('click', () => { const it = S.queue[S.idx], q = getQ(it); say([line('repeat'), {key: it.kind === 'bank' ? qKey(q) : null, text: it.kind === 'bank' ? qSaid(q) : q.q}].filter(Boolean)); S.askedAt = Date.now(); });
  $('next').addEventListener('click', next);
  $('betaFb').addEventListener('click', e => {     // Beta feedback: question id + choice only, counted by GoatCounter
    const b = e.target.closest('[data-f]'); if (!b) return;
    const it = S.queue[S.idx], q = getQ(it), id = it.kind === 'bank' ? q.id : 'reported-' + q.id;
    const sent = JSON.parse(localStorage.getItem('k101-interview-fb') || '{}');
    if (!sent[id + b.dataset.f]) {
      try { window.goatcounter?.count?.({path: `interview-feedback/${b.dataset.f}/${id}`, title: `${b.dataset.f}: ${id}`, event: true}); } catch (err) {}
      sent[id + b.dataset.f] = 1; try { localStorage.setItem('k101-interview-fb', JSON.stringify(sent)); } catch (err) {}
    }
    $('betaFb').querySelector('details').open = false;
    $('betaFb').classList.add('done'); $('betaFb').firstElementChild.textContent = tr('Thanks, noted.'); say([line('fb-thanks')].filter(Boolean));
  });
  $('shareOk').addEventListener('change', () => { $('shareSend').disabled = !$('shareOk').checked || !shareText(); });
  $('share').addEventListener('toggle', () => { $('shareSend').disabled = !$('shareOk').checked || !shareText(); });
  $('shareSend').addEventListener('click', async () => {   // only on an explicit tick + click: answer TEXT and comment, never audio
    const it = S.queue[S.idx], q = getQ(it), ans = shareText(), note = $('shareNote').value.trim().slice(0, 600);
    if (!$('shareOk').checked || !ans) return;
    $('shareSend').disabled = true; $('shareState').textContent = tr('Sending…');
    const id = it.kind === 'bank' ? q.id : 'reported';
    const message = [`Question ${id}: ${(q.q || '').slice(0, 300)}`, `Score: ${Math.round(score(S.idx) * 100)}%`,
      note ? `Comment: ${note}` : 'Comment: (none)', '', 'Answer:', ans].join('\n').slice(0, 2990);
    try {
      const r = await fetch('/api/feedback', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({
        kind: 'Interview answer', message, url: location.origin + location.pathname, title: `Interview Prep · ${id}`, lang: LANG,
        website: $('shareHp').value, elapsed: Date.now() - (+$('share').dataset.at || Date.now())})});
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || r.status);
      $('shareState').textContent = tr('Sent. Thank you!'); say([line('shared')].filter(Boolean)); $('shareOk').disabled = true; $('shareNote').disabled = true;
    } catch (e) { $('shareState').textContent = e.message === 'rate' ? tr('Too many in a minute, please try again shortly.') : tr('Could not send it right now. Please try again later.'); $('shareSend').disabled = false; }
  });
  $('fbPoints').addEventListener('click', e => { const b = e.target.closest('[data-p]'); if (!b) return; const r = S.results[S.idx]; r.hits[+b.dataset.p] = !r.hits[+b.dataset.p]; drawFb(); });
  $('selfRate').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b) return; const first = S.results[S.idx].self == null; S.results[S.idx].self = +b.dataset.v; M.react(['concern','encourage','impressed'][Math.round(+b.dataset.v * 2)], 1200); drawFb(); if (first && !S.thanked) { S.thanked = true; say([line('selfrate')].filter(Boolean)); } });
  $('again').addEventListener('click', () => {
    clearInterval(tick);
    stopVoice();
    S = {phase:'setup', setup:S.setup, queue:[], idx:0, results:[], chosen:S.chosen, off:S.off};
    $('timer').textContent = '00:00';
    $('qChips').innerHTML = '';
    step(1, false);
    analyse(true);
    show();
    scrollTo({top:0});
  });
  $('sound').addEventListener('change', () => { if (!$('sound').checked) stopVoice(); });
  for (const id of ['bq', 'bt', 'bl', 'bs']) $(id).addEventListener('input', () => { bankShown = 24; drawBank(); });
  $('bankMore').addEventListener('click', () => { bankShown += 24; drawBank(); });
  $('answer').addEventListener('input', () => { S.typedAt = Date.now(); });
  $('answer').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(false); });
}
const h = window.claude?.hot;
h?.ready ? h.ready(d => boot(d)) : boot(h?.data);
}
