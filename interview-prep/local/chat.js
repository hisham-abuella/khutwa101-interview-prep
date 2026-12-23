/* Local add-on: answer in a chat with the interviewer, and move smoothly between Chat, Whiteboard and
   Code.
   - The Answer tab becomes a chat. The interviewer's first message is the question; you reply, and a
     simulated interviewer (in this browser, no AI needed) reacts: it asks for more detail, probes a
     part you have not covered yet (without giving the answer away), or tells you that you have
     covered it. Submit grades everything you said, as before. The app's follow-up and feedback also
     show up in the chat. The AI interviewer, when one is connected, still reviews after you submit.
   - Open on chat unless the question explicitly requests a drawing.
   - Switching tabs: the page keeps its place, the panel fades in, each tab shows a dot when it holds
     work, the arrow keys move between tabs, and Alt+1 / Alt+2 / Alt+3 jump to Chat / Whiteboard / Code.
   The app's own answer box is the chat's message box, so speech to text and Ctrl+Enter keep working.
   Loaded by addon.js. */
(() => {
  const K = window.K101;
  if (!K) return;
  const $ = id => document.getElementById(id);
  const B = () => window.K101Board;
  const LANG = document.documentElement.dataset.lang || 'en';
  const STR = {
    en: {chat: 'Chat', you: 'You', them: 'Interviewer', send: 'Send', ph: 'Reply to the interviewer… (Enter sends, Shift+Enter for a new line)',
      log: 'Conversation with the interviewer', more: 'Can you walk me through that in more detail? Start with the key idea.',
      done: 'Good, that covers the main points. Add anything else, or press Finish & grade when you are ready.',
      cue: 'Good. What part does “{cue}” play here?', cue2: 'And where does “{cue}” come in?',
      enough: 'Thanks. Press Finish & grade when you are ready, or add anything you left out.',
      graded: 'Thanks. You covered {k} of {n} points: the feedback is below.', gradedRep: 'Thanks. The feedback is below.',
      skipped: 'No problem, we can move on.', follow: 'Before we move on: is there anything you would add?',
      probe: {concept: 'Why does that matter in practice?', design: 'What trade-offs would you weigh, and which would you pick?',
        debugging: 'How would you confirm that is the cause?', estimation: 'What numbers would you plug in, and what do you get?',
        coding: 'How would you implement and test that?', derivation: 'Can you show the key step of the maths?',
        behavioral: 'What was the result, and what did you learn from it?'}},
    ar: {chat: 'المحادثة', you: 'أنت', them: 'المحاور', send: 'أرسل', ph: 'اكتب ردّك على المحاور… (Enter للإرسال، Shift+Enter لسطر جديد)',
      log: 'المحادثة مع المحاور'},
    eg: {chat: 'الشات', you: 'إنت', them: 'المحاور', send: 'ابعت', ph: 'اكتب ردّك على المحاور… (Enter يبعت، Shift+Enter سطر جديد)',
      log: 'الكلام مع المحاور'},
  };
  // The interview itself is in English (the questions and answers are), so the interviewer's lines stay English
  const T = k => (STR[LANG] || STR.en)[k] ?? STR.en[k];
  const fill = (s, v) => s.replace(/\{(\w+)\}/g, (m, x) => x in v ? v[x] : m);

  /* ---------- coverage, as the app judges it (a light copy of its keyword check) ---------- */
  const STOP = new Set('the and for with that this from what when which into than then them they your have must should would there their about over under each more most less very also only such both like make made using used uses does were been being its not can how why'.split(' '));
  const stem = w => w.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);
  const words = t => t.match(/[A-Za-z][A-Za-z0-9-]*|\d+(?:\.\d+)?/g) || [];
  const terms = p => [...new Set(words(p).filter(w => /\d/.test(w) || (w.length > 3 && !STOP.has(w.toLowerCase())) || /^[A-Z]{2,}$/.test(w)))];
  const covers = (p, said) => { const t = terms(p).map(stem); if (!t.length) return false; return t.filter(x => said.has(x)).length >= Math.max(1, Math.ceil(t.length * .5)); };

  /* ---------- state: one conversation per question ---------- */
  const KEY = 'k101-local-chat';
  let st = {};
  try { st = JSON.parse(sessionStorage.getItem(KEY)) || {}; } catch (e) {}
  const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} };
  const item = () => K.S.queue?.[K.S.idx];
  const keyOf = () => { const it = item(); return it ? `${K.S.idx}:${it.id}` : null; };
  const conv = () => { const k = keyOf(); return k ? (st[k] ||= {msgs: [], probes: 0, follow: false, graded: false}) : null; };

  /* ---------- the chat panel, built around the app's answer box ---------- */
  let wrap, log, send, typing = null;
  function build(){
    const ans = $('answer');
    if (!ans || $('lcCx')) return !!$('lcCx');
    wrap = document.createElement('div'); wrap.id = 'lcCx'; wrap.className = 'lc-cx';
    log = document.createElement('div'); log.className = 'lc-cx-log'; log.setAttribute('role', 'log'); log.setAttribute('aria-live', 'polite'); log.setAttribute('aria-label', T('log'));
    const box = document.createElement('div'); box.className = 'lc-cx-box';
    send = document.createElement('button'); send.type = 'button'; send.className = 'lc-cx-send'; send.textContent = T('send');
    ans.before(wrap);
    box.append(ans, $('mic'), send);
    wrap.append(log, box);
    ans.rows = 3; ans.placeholder = T('ph');
    // board.js shows and hides the answer box when tabs change: the whole chat follows it
    const sync = () => {
      // Keep a compact composer below the diagram or editor.
      wrap.classList.toggle('docked', ans.hidden);
      wrap.hidden = ans.hidden && K.S.phase !== 'ask';
    };
    new MutationObserver(sync).observe(ans, {attributes: true, attributeFilter: ['hidden']});
    sync();
    send.addEventListener('click', post);
    ans.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.isComposing) { e.preventDefault(); post(); } });
    ans.addEventListener('input', badges);
    return true;
  }

  function bubble(m){
    const d = document.createElement('div'); d.className = 'lc-cx-msg ' + m.who;
    const b = document.createElement('b'); b.textContent = m.who === 'me' ? T('you') : T('them');
    const p = document.createElement('p'); p.textContent = m.text; p.dir = 'auto';
    d.append(b, p); return d;
  }
  function draw(){
    if (!log) return;
    const c = conv(); log.replaceChildren(...(c ? c.msgs.map(bubble) : []));
    if (typing) log.append(typing);
    window.K101Math?.renderIn(log);
    log.scrollTop = log.scrollHeight;
    const fb = K.S.phase === 'fb' || K.S.phase === 'think';
    wrap?.classList.toggle('lc-cx-closed', fb);
    if (wrap) wrap.hidden = $('answer').hidden && fb;
    if (send) send.disabled = fb;
    badges();
  }
  function say(c, text){ c.msgs.push({who: 'ai', text}); save(); }

  /* ---------- the simulated interviewer ---------- */
  function reply(c){
    const it = item(), q = it && K.getQ(it);
    if (!q) return T('enough');
    const mine = c.msgs.filter(m => m.who === 'me').map(m => m.text).join(' ');
    if (mine.split(/\s+/).length < 8 && c.probes === 0) { c.probes++; return T('more'); }
    const said = new Set(words(mine).map(stem));
    const points = it.kind === 'bank' ? q.a : [];
    const open = points.filter(p => !covers(p, said));
    if (points.length && open.length <= points.length / 4) return T('done');
    if (c.probes >= 3) return T('enough');
    c.probes++;
    if (c.probes === 1 || !open.length) return (STR.en.probe[q.type] || STR.en.probe.concept);
    // name the area of a point not covered yet, never its numbers or its conclusion
    const p = open[(c.probes - 2) % open.length];
    const cue = terms(p).filter(w => !/\d/.test(w) && !said.has(stem(w))).sort((a, b) => b.length - a.length)[0];
    return cue ? fill(c.probes === 2 ? STR.en.cue : STR.en.cue2, {cue}) : STR.en.probe[q.type] || STR.en.probe.concept;
  }
  function post(){
    const ans = $('answer'), c = conv();
    if (!c || K.S.phase !== 'ask' || ans.disabled) return;
    const text = ans.value.trim();
    if (!text) return;
    c.msgs.push({who: 'me', text}); ans.value = ''; save();
    K.S.typedAt = Date.now();
    if (K.S.setup.mock) { draw(); ans.focus(); return; }
    const r = reply(c); save();
    typing = document.createElement('div'); typing.className = 'lc-cx-msg ai typing';
    typing.innerHTML = '<span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>';
    draw();
    try { K.react?.('listen', 700); } catch (e) {}
    const k = keyOf(), pending = typing;
    setTimeout(() => {
      if (pending !== typing) return;
      typing = null;
      if (keyOf() === k && conv() === c && K.S.phase === 'ask') { say(c, r); draw(); }
    }, 650 + Math.min(900, r.length * 12));
    ans.focus();
  }

  // Submit grades the whole conversation: put everything said (and any unsent text) in the answer box
  function gather(){
    const ans = $('answer'), c = conv();
    if (!c || K.S.phase !== 'ask') return;
    const draft = ans.value.trim();
    if (draft) { c.msgs.push({who: 'me', text: draft}); save(); }
    const all = c.msgs.filter(m => m.who === 'me').map(m => m.text).join('\n\n');
    if (all) ans.value = all;
  }
  /* ---------- smoother tabs ---------- */
  const TABS = ['text', 'board', 'code'];
  const panel = name => ({text: $('lcCx'), board: $('wbBoard'), code: $('wbCode')}[name]);
  function go(name, focus){
    const bar = document.querySelector('.wb-tabs'); if (!bar || !B()) return;
    const top = bar.getBoundingClientRect().top;
    B().tab(name);
    if (wrap) wrap.hidden = $('answer').hidden && K.S.phase !== 'ask';                // now, not after the observer: focus needs it shown
    const p = panel(name);
    if (p) { p.classList.remove('lc-in'); void p.offsetWidth; p.classList.add('lc-in'); }
    const dy = bar.getBoundingClientRect().top - top;          // keep the tabs where they were on screen
    if (Math.abs(dy) > 2) window.scrollBy({top: dy, behavior: 'instant'});
    if (focus) document.querySelector(`.wb-tabs [data-tab="${name}"]`)?.focus();
    if (name === 'text') { log && (log.scrollTop = log.scrollHeight); }
    badges();
  }
  function current(){ return document.querySelector('.wb-tabs [aria-selected="true"]')?.dataset.tab || 'text'; }
  function badges(){
    const bar = document.querySelector('.wb-tabs'); if (!bar) return;
    const i = K.S.idx, w = B()?.work?.(i), c = conv();
    const has = {text: !!(c?.msgs.some(m => m.who === 'me') || $('answer')?.value.trim()), board: !!(w && ((w.blocks || []).length || (w.strokes || []).some(x => !x.erase))), code: !!w?.code?.trim()};
    const count = c?.msgs.filter(m => m.who === 'me').length || 0;
    window.K101Studio?.replies(count, has);
    for (const b of bar.querySelectorAll('[data-tab]')) b.toggleAttribute('data-has', !!has[b.dataset.tab]);
  }
  function wireTabs(){
    const bar = document.querySelector('.wb-tabs');
    if (!bar || bar.dataset.lcSmooth) return !!bar;
    bar.dataset.lcSmooth = '1';
    const t = bar.querySelector('[data-tab="text"]'); if (t) t.textContent = T('chat');
    // our own handler runs first and does the switching, so the page does not jump
    bar.addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (!b) return; e.stopImmediatePropagation(); go(b.dataset.tab); }, true);
    bar.addEventListener('keydown', e => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) || !e.target.closest('[data-tab]')) return;
      e.preventDefault();
      const rtl = getComputedStyle(bar).direction === 'rtl', i = TABS.indexOf(current());
      const step = (e.key === 'ArrowRight') !== rtl ? 1 : -1;
      go(e.key === 'Home' ? TABS[0] : e.key === 'End' ? TABS[2] : TABS[(i + step + 3) % 3], true);
    });
    for (const b of bar.querySelectorAll('[data-tab]')) b.tabIndex = b.getAttribute('aria-selected') === 'true' ? 0 : -1;
    new MutationObserver(() => { for (const b of bar.querySelectorAll('[data-tab]')) b.tabIndex = b.getAttribute('aria-selected') === 'true' ? 0 : -1; })
      .observe(bar, {subtree: true, attributes: true, attributeFilter: ['aria-selected']});
    return true;
  }
  document.addEventListener('keydown', e => {
    if (!e.altKey || e.ctrlKey || e.metaKey || !['ask', 'think', 'fb'].includes(K.S.phase)) return;
    const n = {Digit1: 'text', Digit2: 'board', Digit3: 'code'}[e.code];
    if (n) { e.preventDefault(); go(n, true); if (n === 'text') $('answer')?.focus(); }
  });
  B()?.onChange?.(badges);

  // For other add-ons (an AI agent working with the app, local/agent.js): read the conversation, add a message
  window.K101Chat = {
    gather,
    reset: () => { delete st[keyOf()]; lastKey = null; typing = null; save(); },
    messages: () => (conv()?.msgs || []).map(m => ({who: m.who === 'me' ? 'candidate' : 'interviewer', text: m.text})),
    say: text => { const c = conv(); if (!c || !text) return false; build(); say(c, String(text).slice(0, 4000)); draw(); return true; },
  };

  /* ---------- follow the interview ---------- */
  // Both the launcher and the personalized wizard begin a fresh conversation.
  document.addEventListener('k101:start', () => { st = {}; typing = null; save(); });
  let lastKey = null;
  document.addEventListener('k101:phase', e => {
    const {phase} = e.detail;
    if (phase !== 'ask' || keyOf() !== lastKey) typing = null;
    if (!['ask', 'think', 'fb'].includes(phase)) { lastKey = null; if (phase === 'setup') { st = {}; save(); } return; }
    if (!build() || !wireTabs()) return;
    const c = conv(), it = item(), q = it && K.getQ(it);
    if (!c || !q) return;
    if (!c.msgs.length) say(c, q.q);                         // the question opens the conversation
    else if (c.msgs[0].who === 'ai' && c.msgs[0].text !== q.q && !c.msgs.some(m => m.who === 'me')) c.msgs[0].text = q.q;
    const k = keyOf();
    if (phase === 'ask') {
      if (K.S.follow === K.S.idx) {                            // the app's follow-up: ask it in the chat
        if (!c.follow) { c.follow = true; say(c, K.line?.('followup')?.text || T('follow')); }
        $('answer').value = '';                                // the app put the first answer back in the box
        go('text');
      } else if (k !== lastKey && !c.msgs.some(m => m.who === 'me')) {
        go(/\b(draw|sketch|illustrate|block diagram)\b/i.test(q.q) ? 'board' : 'text');
      }
    }
    if (phase === 'fb' && !c.graded) {
      c.graded = true;
      const r = K.S.results[K.S.idx] || {};
      if (r.skipped) say(c, T('skipped'));
      else if (it.kind === 'bank') say(c, fill(STR.en.graded, {k: (r.hits || []).filter(Boolean).length, n: q.a.length}));
      else say(c, T('gradedRep'));
    }
    lastKey = k; save(); draw();
  });
})();
