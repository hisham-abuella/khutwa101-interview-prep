/* Local add-on: ask a question with other numbers (or another planted mistake) each time, so an answer
   cannot simply be remembered.
   data/variants/<topic>.json holds, for some questions, other versions checked offline (their answers
   and tests were worked out again for the new numbers):
     {"<id>": [{"q": "...", "ar": "...", "eg": "...", "a": ["..."],
                "exercise": {"diagram": {...}, "code": {...}, "scenario": {...}}}, ...]}
   It also holds window.K101Data, the loader the other add-ons share: data/exercises/index.json first,
   then the topic files (data/exercises/<topic>.json and data/variants/<topic>.json), the current
   interview's topics first and the rest in the background.
   When an interview starts, each question that has versions gets one at random (the original is one
   of the choices, and the one used last time is skipped). Its text, strong-answer points and
   exercises are swapped in for that interview only, and put back at setup. A swapped question is read
   by the browser's voice, since its recorded clip says the original numbers. Loaded by addon.js. */
(() => {
  const K = window.K101;
  if (!K) return;
  const HERE = document.currentScript.src;
  const LANG = document.documentElement.dataset.lang || 'en';
  const D = window.K101Data = (() => {
    const base = new URL('../../data/', HERE);
    const get = f => fetch(new URL(f, base), {cache: 'no-cache'}).then(r => r.ok ? r.json() : Promise.reject(new Error(r.status)));
    const ex = {}, va = {}, loaded = new Map(), subs = [];
    const topic = t => {
      if (!/^[a-z0-9_]+$/.test(t)) return Promise.resolve();
      if (!loaded.has(t)) loaded.set(t, Promise.all([get(`exercises/${t}.json`).catch(() => []), get(`variants/${t}.json`).catch(() => ({}))])
        .then(([e, v]) => { for (const x of Array.isArray(e) ? e : []) if (x?.id) ex[x.id] = x; for (const [k, x] of Object.entries(v || {})) if (Array.isArray(x)) va[k] = x; for (const f of subs) try { f(t); } catch (err) {} }));
      return loaded.get(t);
    };
    const index = get('exercises/index.json').catch(() => null);
    index.then(async ix => { for (const t of new Set(Object.values(ix?.exercises || {}))) await topic(t); });
    const want = async ts => { const have = new Set(Object.values((await index)?.exercises || {})); return Promise.all([...new Set(ts)].filter(t => have.has(t)).map(topic)); };
    return {index, ex, va, topic, want, onLoad: f => subs.push(f)};
  })();
  const V = D.va;
  const orig = {};            // id -> {q, a, qtr, clips}
  const chosen = {};          // id -> the version in use (null: the original)
  const LAST = 'k101-local-vary-last', NOW = 'k101-local-vary-now';
  let last = {}, now = {};       // last: per question, the version asked last time; now: this interview's
  try { last = JSON.parse(localStorage.getItem(LAST)) || {}; } catch (e) {}
  try { now = JSON.parse(sessionStorage.getItem(NOW)) || {}; } catch (e) {}

  function restore(){
    for (const [id, o] of Object.entries(orig)) {
      const q = K.D.qById[id]; if (!q) continue;
      q.q = o.q; q.a = o.a;
      if (K.D.qtr) { if (o.qtr == null) delete K.D.qtr[id]; else K.D.qtr[id] = o.qtr; }
      for (const c of o.clips) K.D.audio.add(c);
      delete orig[id];
    }
    for (const id of Object.keys(chosen)) delete chosen[id];
    now = {}; try { sessionStorage.removeItem(NOW); } catch (e) {}
  }

  function apply(id){
    const vs = V[id], q = K.D.qById[id];
    if (!vs?.length || !q || id in chosen) return;
    let pick = now[id];                                   // a reload keeps the numbers already asked
    if (!(Number.isInteger(pick) && pick < vs.length)) {
      const options = [-1, ...vs.keys()].filter(i => i !== last[id]);
      pick = options[Math.floor(Math.random() * options.length)];
      last[id] = now[id] = pick;
    }
    if (pick < 0) { chosen[id] = null; return; }
    const v = vs[pick];
    const clips = [...K.D.audio].filter(k => k.startsWith(`questions/${id}.`));
    orig[id] = {q: q.q, a: q.a, qtr: K.D.qtr?.[id], clips};
    if (v.q) { q.q = v.q; for (const c of clips) K.D.audio.delete(c); }
    if (Array.isArray(v.a) && v.a.length) q.a = v.a;
    if (K.D.qtr && LANG !== 'en') { const t = v[LANG]; if (t) K.D.qtr[id] = t; else if (v.q) delete K.D.qtr[id]; }
    chosen[id] = v;
  }

  const onPhase = e => {
    const {phase} = e.detail;
    if (phase === 'setup') { restore(); return; }
    if (!K.D || !K.S?.queue) return;
    for (const it of K.S.queue) if (it.kind === 'bank') apply(it.id);
    D.want(K.S.queue.filter(it => it.kind === 'bank').map(it => K.D.qById[it.id]?.topic).filter(Boolean));
    try { localStorage.setItem(LAST, JSON.stringify(last)); sessionStorage.setItem(NOW, JSON.stringify(now)); } catch (err) {}
    // the app drew the question just before this event, and reads it aloud just after: redraw the text
    const it = K.S.queue[K.S.idx], q = it?.kind === 'bank' && K.D.qById[it.id];
    if (q && chosen[it.id]) {
      const t = document.getElementById('qText'), tr = document.getElementById('qTr');
      if (t) t.textContent = q.q;
      if (tr) { const x = K.D.qtr?.[it.id]; tr.hidden = !x; tr.textContent = x || ''; }
    }
  };
  document.addEventListener('k101:phase', onPhase, true);   // capture: before the exercises are drawn

  window.K101Vary = {
    exercise: id => chosen[id]?.exercise || null,
    version: id => chosen[id] ? V[id].indexOf(chosen[id]) + 1 : 0,
    count: id => (V[id]?.length || 0) + 1,
  };

  // a topic that arrives during an interview: its questions not yet reached get their versions now
  D.onLoad(() => {
    if (!K.S?.queue || !['ask', 'think', 'fb'].includes(K.S.phase)) return;
    K.S.queue.forEach((it, i) => { if (it.kind === 'bank' && (i > K.S.idx || now[it.id] != null)) apply(it.id); });
    try { localStorage.setItem(LAST, JSON.stringify(last)); sessionStorage.setItem(NOW, JSON.stringify(now)); } catch (err) {}
  });

  (async () => {
    const ix = await D.index;
    if (!ix) return;
    if (K.S?.queue) await D.want(K.S.queue.filter(it => it.kind === 'bank').map(it => K.D.qById[it.id]?.topic).filter(Boolean));
    // an interview already under way (a reload) gets the versions it was asked with
    if (K.S && ['ask', 'think', 'fb'].includes(K.S.phase)) {
      onPhase({detail: {phase: K.S.phase, idx: K.S.idx}});
      document.dispatchEvent(new CustomEvent('k101:phase', {detail: {phase: K.S.phase, idx: K.S.idx}}));
    }
  })();
})();
