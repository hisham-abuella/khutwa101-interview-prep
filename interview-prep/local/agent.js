/* The AI works with you on the whiteboard (local add-on).
   - The interviewer's review marks your board: red circles on wrong blocks, purple dashed blocks
     where something is missing (from the review's board_marks / board_missing).
   - An AI agent connected through the MCP server (server/mcp_server.py: read_app, draw_on_board,
     say_in_chat) sees what is on screen and draws on its own layer or writes in the chat. The page
     tells the local server what is on screen every two seconds and picks up the agent's steps.
   - A bar on the board shows the AI layer: show or hide it, put its suggestions into your drawing,
     or clear it.
   Your drawing itself is never changed by the AI: only its own layer is. */
(() => {
  'use strict';
  const K = window.K101, B = () => window.K101Board, $ = id => document.getElementById(id);
  if (!K || !B()) return;
  const TOKEN = document.querySelector('meta[name="k101-token"]')?.content || '';
  const T = {
    en: {}, ar: {'AI on the board': 'الذكاء الاصطناعي على السبورة', Show: 'إظهار', Hide: 'إخفاء', 'Use its suggestions': 'استخدم اقتراحاته', Clear: 'مسح',
      'The interviewer marked your board.': 'وضع المحاوِر علامات على سبورتك.', 'drew on your board.': 'رسم على سبورتك.', 'An AI agent': 'وكيل ذكاء اصطناعي'},
    eg: {'AI on the board': 'الذكاء الاصطناعي على السبورة', Show: 'اظهر', Hide: 'اخفي', 'Use its suggestions': 'خد اقتراحاته', Clear: 'امسح',
      'The interviewer marked your board.': 'المحاوِر علّم على السبورة بتاعتك.', 'drew on your board.': 'رسم على السبورة بتاعتك.', 'An AI agent': 'وكيل ذكاء اصطناعي'},
  };
  const lang = document.documentElement.lang?.startsWith('ar') ? (location.pathname.includes('/eg/') ? 'eg' : 'ar') : 'en';
  const t = s => T[lang]?.[s] || s;
  const pro = () => B().pro?.ai;

  /* ---------- the AI layer bar ---------- */
  let bar = null;
  function drawBar(){
    const ai = pro(); if (!ai) return;
    const host = $('bp'); if (!host) return;
    if (!bar) {
      bar = document.createElement('div'); bar.className = 'lc-ai-bar'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', t('AI on the board'));
      bar.innerHTML = `<span class="lc-ai-dot" aria-hidden="true"></span><b>${t('AI on the board')}</b><span class="lc-ai-n"></span>
        <button type="button" class="ghost" data-a="show"></button><button type="button" class="ghost" data-a="accept">${t('Use its suggestions')}</button><button type="button" class="ghost" data-a="clear">${t('Clear')}</button>`;
      bar.addEventListener('click', e => {
        const a = e.target.closest('button')?.dataset.a; if (!a) return;
        if (a === 'show') ai.shown(!ai.shown());
        if (a === 'accept') ai.accept();
        if (a === 'clear') ai.clear();
        drawBar();
      });
      host.prepend(bar);
    }
    const n = ai.count(), locked = K.S.phase === 'fb';
    bar.hidden = !n;
    bar.querySelector('.lc-ai-n').textContent = n ? `(${n})` : '';
    bar.querySelector('[data-a=show]').textContent = ai.shown() ? t('Hide') : t('Show');
    bar.querySelector('[data-a=accept]').hidden = locked || !(B().work().ai?.blocks || []).some(b => b.role === 'suggest');
    bar.querySelector('[data-a=clear]').hidden = locked;
  }
  document.addEventListener('k101:board-ai', drawBar);
  document.addEventListener('k101:phase', () => setTimeout(drawBar));

  /* ---------- the interviewer's review marks the board ---------- */
  const marked = new Set();
  document.addEventListener('k101:retry', e => marked.delete(e.detail));   // a retried question can be marked again
  function fromReview(i, j){
    const ai = pro(); if (!ai || !j || marked.has(i)) return;
    const marks = Array.isArray(j.board_marks) ? j.board_marks : [], miss = Array.isArray(j.board_missing) ? j.board_missing : [];
    const w = B().work(i); if (!w.blocks?.length || (!marks.length && !miss.length)) return;
    marked.add(i);
    const ops = marks.map(m => ({op: 'mark', target: m.block, note: m.note}));
    const find = l => w.blocks.find(b => b.label.trim().toLowerCase() === String(l || '').trim().toLowerCase());
    const maxY = Math.max(...w.blocks.map(b => b.y));
    miss.forEach((m, k) => {
      const after = find(m.after), x = after ? Math.min(.92, after.x + .08) : .12 + k * .2, y = after ? Math.min(.94, after.y + .17) : Math.min(.94, maxY + .2);
      ops.push({op: 'block', label: m.label, x, y});
      if (after) ops.push({op: 'arrow', from: after.id, to: m.label});
    });
    const r = ai.apply(i, ops);
    if (r.applied) window.K101Chat?.say(t('The interviewer marked your board.'));
  }
  window.K101Agent = {fromReview};

  /* ---------- an AI agent through the MCP server ---------- */
  let seen = null, busy = false, last = 0;
  function state(){
    const S = K.S, it = S.queue?.[S.idx];
    if (!it || S.phase === 'setup') return {phase: S.phase || 'setup', note: 'no interview is running yet'};
    const q = K.getQ(it), w = B().work(), snap = B().pro?.snapshot?.() || {};
    return {phase: S.phase, question_number: S.idx + 1, of: S.queue.length, question_id: q.id || 'reported', question: q.q,
      tab: document.querySelector('.wb-tabs [aria-selected=true]')?.textContent.trim() || null,
      chat: window.K101Chat?.messages() || [], answer_draft: $('answer')?.value || '',
      submitted_answer: S.results?.[S.idx]?.answer || null,
      whiteboard: snap, code: w.code ? {lang: w.lang, text: w.code.slice(0, 20000), output: (w.out || '').slice(0, 4000)} : null};
  }
  function run(steps){
    const ai = pro(), draw = steps.filter(s => s.op !== 'say'), said = steps.filter(s => s.op === 'say');
    const res = {applied: 0, skipped: []};
    if (draw.length) {
      if (!ai) res.skipped.push('this page has no whiteboard');
      else { const r = ai.apply(K.S.idx, draw); res.applied += r.applied; res.skipped.push(...r.skipped); }
    }
    for (const s of said) { if (window.K101Chat?.say(s.text)) res.applied++; else res.skipped.push('no question is open, so there is no chat'); }
    return res;
  }
  async function sync(){
    if (busy || !TOKEN || (document.hidden && Date.now() - last < 8000)) return;
    busy = true; last = Date.now();
    let again = false;
    try {
      const ok = !!window.K101Local?.isOn?.();            // answer, chat, board and code leave the page only with AI consent
      const body = {state: ok ? state() : null, seen};
      if (sync.wantImage) { body.image = ok ? B().png?.() || null : null; sync.wantImage = false; }
      if (sync.results) { body.results = sync.results; sync.results = null; }
      const res = await fetch('/api/board/sync', {method: 'POST', headers: {'content-type': 'application/json', 'x-k101-token': TOKEN}, body: JSON.stringify(body)});
      if (!res.ok) return;
      const j = await res.json();
      if (seen == null) { seen = j.seq || 0; return; }
      const results = {};
      for (const o of j.ops || []) if (o.seq > seen) { results[o.seq] = run(o.steps || []); seen = o.seq; }
      if (Object.keys(results).length) { sync.results = results; again = true; }
      if (j.want_image) { sync.wantImage = true; again = true; }
    } catch (e) { /* the server is not there: stay quiet */ }
    finally { busy = false; }
    if (again) sync();
  }
  if (TOKEN) { setInterval(sync, 2000); sync(); }
})();
