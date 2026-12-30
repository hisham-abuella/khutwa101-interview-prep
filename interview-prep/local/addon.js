/* Local add-on for Khutwa101 Interview Prep: when server/serve.py runs with an AI model (Claude, a
   local Ollama model, or any OpenAI-compatible one), an AI interviewer reviews each answer together
   with the whiteboard and code (the app's board.js), asks a follow-up and talks it through; and with
   --allow-run the code pad runs Python on this computer. The in-browser models (speech, voice
   detection, PDF, point matching) keep running in the page as on khutwa101.com.

   It only uses the read-only hooks the app exposes (window.K101 and the 'k101:phase' event), so the
   app itself stays identical to https://khutwa101.com/interview-prep/. Nothing here talks to any
   site but the local server it was served from. */
(() => {
  const K = window.K101;
  if (!K) return;
  const $ = id => document.getElementById(id);
  const esc = K.esc;
  const t = window.K101Studio?.t || (en => en);
  const el = (tag, attrs = {}, html = '') => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.innerHTML = html; return e; };
  const C = {status: null, on: false, reviewed: {}, chat: {}};
  const B = () => window.K101Board;
  // Consent belongs to one AI: switching it on for the local server's AI does not switch on your own
  // provider (local/byok.js), or another model of it. Your own AI's consent lasts for this tab only.
  const OK_SERVER = 'k101-local-ai', OK_OWN = 'k101-local-ai-own';
  const ident = m => m ? [window.K101AI?.active() ? 'own' : 'server', m.kind, m.model || m.label, m.local ? 'local' : 'online'].join('|') : '';
  const granted = () => { try { return (window.K101AI?.active() ? sessionStorage.getItem(OK_OWN) : localStorage.getItem(OK_SERVER)) || ''; } catch (e) { return ''; } };
  const grant = yes => { const m = C.status?.ai, own = !!window.K101AI?.active(), v = yes && m ? ident(m) : '';
    try { if (own) { v ? sessionStorage.setItem(OK_OWN, v) : sessionStorage.removeItem(OK_OWN); } else { v ? localStorage.setItem(OK_SERVER, v) : localStorage.removeItem(OK_SERVER); } } catch (e) {}
    C.on = !!v; };
  document.documentElement.dataset.local = '1';

  /* ---------- server ---------- */
  async function status(){
    try { const r = await fetch('/api/status', {cache: 'no-store'}); if (r.ok) C.status = await r.json(); } catch (e) {}
    C.server = C.status?.ai || null;
    if (window.K101AI?.active()) C.status = {...(C.status || {}), ai: window.K101AI.info()};   // your own AI (local/byok.js)
    return C.status;
  }
  // The key for /api calls: the server writes it into this page when the browser opens it (never for a
  // script's fetch, so code run in the code pad's workers cannot get it). It is kept nowhere else.
  const TOKEN = document.querySelector('meta[name="k101-token"]')?.content || '';
  const api = (path, body) => (path === '/api/ai/review' || path === '/api/ai/chat') && window.K101AI?.active()
    ? window.K101AI.fetch(path, body)           // your own AI, called from this page (local/byok.js)
    : fetch(path, {method: 'POST', headers: {'content-type': 'application/json', 'x-k101-token': TOKEN}, body: JSON.stringify(body)});
  const aiOn = () => !!(C.status?.ai && granted() === ident(C.status.ai));
  const who = () => C.status?.ai?.kind?.startsWith('claude') || C.status?.ai?.kind === 'anthropic' ? 'Claude' : 'The AI interviewer';

  /* ---------- setup card: AI interviewer on/off, and what it sends where ---------- */
  function setupCard(){
    const box = el('section', {class: 'lc-setup', id: 'lcSetup'});
    const s = C.status, m = s?.ai;
    const where = m?.local ? 'to the model on this computer (nothing leaves it)' : 'to ' + esc(m?.label || '') + ' online';
    box.innerHTML = m
      ? `<label class="check"><input type="checkbox" id="lcOn"${aiOn() ? ' checked' : ''}> <span>AI interviewer: <b>${esc(m.label)}</b> reviews my answers, asks follow-ups and answers my questions</span></label>
         <p class="lc-fine">When this is on, each answer you submit sends <b>the question, its strong-answer points, your answer text, your whiteboard (its blocks, arrows and notes as text${m.vision ? ', and the drawing as an image' : ''}) and your code</b> ${where}. Your CV, the job post and your voice are never sent: speech is turned into text in this browser. ${m.vision ? '' : 'This model receives whiteboard text only. '}Off: everything stays on this computer, as on khutwa101.com.</p>`
      : `<p class="lc-fine"><b>No AI interviewer</b>${s ? '' : ' (this page is not served by server/serve.py)'}. The whiteboard and code pad still work, and the in-browser models still grade by points. To add one, start the app with <code>python3 server/serve.py --ai ollama:&lt;model&gt;</code> (on this computer), <code>--ai anthropic</code> or <code>--ai claude-code</code> (Claude), or any provider in docs/ai-models.md.${s?.why ? ' <span class="lc-why">(' + esc(s.why) + ')</span>' : ''}</p>`;
    if (document.documentElement.dir === 'rtl') {
      const target = m?.local ? 'إلى النموذج على جهازك' : 'عبر الإنترنت إلى ' + esc(m?.label);
      box.innerHTML = m
        ? `<label class="check"><input type="checkbox" id="lcOn"${aiOn() ? ' checked' : ''}> <span>المحاور الذكي <b>${esc(m.label)}</b> يراجع إجاباتي ويطرح أسئلة متابعة</span></label>
           <p class="lc-fine">عند التفعيل يُرسل السؤال ونقاط الإجابة ونص إجابتك والكود ونص السبورة بما فيه المربعات والأسهم والملاحظات${m.vision ? ' وصورة الرسم' : ''} ${target} مع كل إجابة. لا يُرسل صوتك أو سيرتك الذاتية أو إعلان الوظيفة. يتحوّل الكلام إلى نص في متصفحك.</p>`
        : '<p class="lc-fine"><b>لا يوجد محاور ذكي متصل.</b> يمكنك استخدام السبورة ومحرر الكود والتقييم في المتصفح. اختر نموذجًا أدناه أو راجع <code>docs/ai-models.md</code>.</p>';
    }
    $('device').after(box);
    document.dispatchEvent(new Event('k101:ai-changed'));
    $('lcOn')?.addEventListener('change', e => grant(e.target.checked));
  }

  /* ---------- the code pad runs Python here when the server allows it ---------- */
  function pythonRunner(){
    if (!C.status?.run_python || !B()) return;
    const via = lang => async code => {
      // code the AI put in the pad runs on this computer only after the person has read it (one more press of Run,
      // or of Run tests: the tests are appended after the pad's code)
      const w = B().work();
      if (w.fromAI && code.startsWith(w.fromAI)) { w.fromAI = null; return 'This code came from the AI interviewer and runs on this computer, outside the browser. Read it first; press Run again to run it.'; }
      const r = await (await api('/api/run', {lang, code})).json();
      return r.error || ((r.stdout || '') + (r.stderr ? '\n' + r.stderr : '') + `\n[exit ${r.code}, ${r.ms} ms]`).trim();
    };
    B().runners.python = via('python');
    if (C.status.run_octave) B().runners.octave = via('octave');      // real GNU Octave beats the built-in subset
    B().refreshRun();
  }

  /* ---------- the AI interviewer's review after each answer ---------- */
  function payload(i){
    const S = K.S, it = S.queue[i], q = K.getQ(it), r = S.results[i] || {}, w = B().work(i);
    return {qid: q.id || 'reported', question: q.q, points: it.kind === 'bank' ? q.a : [], topic: K.D.topics[q.topic]?.name || q.topic,
      role: $('role').selectedOptions[0]?.textContent.replace(/\s*\(\d+\)$/, ''), level: $('level').selectedOptions[0]?.textContent,
      answer: r.answer || '', diagram: B().diagram(i), image: C.status?.ai?.vision ? B().png(i) : null, code: w.code.trim() ? {lang: w.lang, text: w.code, output: (w.out || '').slice(-8000)} : null,
      exercise: it.kind === 'bank' ? window.K101Ex?.context(q.id) || null : null};
  }
  function panel(){
    let p = $('lcReview');
    if (!p) { p = el('section', {class: 'lc-review', id: 'lcReview', 'aria-live': 'polite'}); $('fbLearn').before(p); }
    return p;
  }
  async function review(i){
    if (C.reviewed[i]) return drawReview(i);
    const p = panel(), it = K.S.queue[i], name = who() === 'Claude' ? 'Claude is' : 'The interviewer is';
    const r = K.S.results[i]; if (!r || r.skipped) { p.hidden = true; return; }
    p.hidden = false; p.innerHTML = '<p class="lc-wait"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span> ' + name + ' reading your answer' + (B().png(i, 64) ? ', whiteboard' : '') + (B().work(i).code.trim() ? ' and code' : '') + '…</p>';
    if (document.documentElement.dir === 'rtl') p.textContent = 'جارٍ مراجعة إجابتك…';
    K.think(true);
    try {
      const res = await api('/api/ai/review', payload(i));
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || res.status);
      if (K.S.results[i] !== r || K.S.phase === 'report') return;
      C.reviewed[i] = j;
      r.review = {feedback: String(j.feedback ?? '').slice(0, 4000), follow_up: String(j.follow_up ?? '').slice(0, 1000)};   // kept with the answer (the site's history.js saves it)
      notes(i);
      window.K101Agent?.fromReview(i, j);    // local/agent.js: the review's marks go on the whiteboard's AI layer
      if (it.kind === 'bank' && j.covered_ok && Array.isArray(j.covered) && j.covered.length === r.hits.length) {
        r.localHits = r.hits.slice(); r.hits = j.covered.map(Boolean); r.byAI = true;
        if (K.S.idx === i && K.S.phase === 'fb') K.drawFb();
      }
      const sc = K.score(i); K.react(sc >= .67 ? 'impressed' : sc >= .34 ? 'hmm' : 'concern', 1800);
    } catch (e) { if (K.S.results[i] !== r || K.S.idx !== i || K.S.phase !== 'fb') return; C.reviewed[i] = null; p.innerHTML = `<p class="lc-err">${esc(who())} could not review this answer: ${esc(e.message)}</p><button type="button" class="ghost" id="lcRetry">${t('Try again', 'أعد المحاولة')}</button>`; $('lcRetry').onclick = () => review(i); return; }
    finally { K.think(false); }
    if (K.S.idx === i && K.S.phase === 'fb') drawReview(i);
  }
  function drawReview(i){
    const j = C.reviewed[i], p = panel(); if (!j) return;
    p.hidden = false;
    p.innerHTML = `<h3>${esc(t('Your interviewer', 'المحاور الذكي') + ' (' + C.status.ai.label + ')')}</h3>${rich(j.feedback)}`
      + (j.mistakes?.length ? `<div class="lc-mistakes"><b>${t('Corrections', 'تصحيحات')}</b><ul>${j.mistakes.map(m => `<li>${inline(m)}</li>`).join('')}</ul></div>` : '')
      + `<div class="lc-follow"><b>${t('Follow-up', 'سؤال متابعة')}</b><p>${inline(j.follow_up)}</p></div>`
      + `<div class="lc-chat" id="lcChat"></div><div class="lc-ask"><label for="lcMsg" class="sr">${t('Reply to the interviewer', 'الرد على المحاور')}</label><textarea id="lcMsg" rows="3" placeholder="${t('Answer the follow-up, ask for a hint, or ask for an explanation or code…', 'أجب عن السؤال أو اطلب تلميحًا أو شرحًا أو كودًا…')}"></textarea><div class="row"><button type="button" class="primary" id="lcSend">${t('Send', 'إرسال')}</button><button type="button" id="lcSpeak">${t('Read feedback aloud', 'قراءة التقييم بصوت عالٍ')}</button><span class="lc-fine">${t('Each message includes code and whiteboard text.', 'تتضمّن كل رسالة الكود ونص السبورة.')} ${C.status.ai.vision ? t('The drawing is included too.', 'تُرسَل صورة الرسم أيضًا.') : ''}</span></div></div>`;
    window.K101Math?.renderIn(p);
    drawChat(i);
    $('lcSend').onclick = () => send(i);
    $('lcMsg').onkeydown = e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send(i); };
    $('lcSpeak').onclick = () => { try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(j.feedback + ' ' + j.follow_up); u.lang = 'en-US'; speechSynthesis.speak(u); } catch (e) {} };
    fbLine(i);
  }
  function fbLine(i){                                     // the app's line says "by keywords": say who judged it
    const r = K.S.results[i]; if (!r?.byAI || K.S.idx !== i) return;
    const k = r.hits.filter(Boolean).length, t = `${k} of ${r.hits.length} strong-answer points covered, judged by ${C.status.ai.label}. Tick or untick any you disagree with.`;
    const text = document.documentElement.dir === 'rtl' ? `رصد ${C.status.ai.label} عدد ${k} من ${r.hits.length} نقاط. يمكنك تعديل العلامات.` : t;
    if ($('fbLine').textContent !== text) $('fbLine').textContent = text;
  }
  function notes(i){                                     // what the PDF report shows for this question
    const j = C.reviewed[i]; if (!j || !B()) return;
    const by = who() === 'Claude' ? 'Claude' : C.status.ai.label;
    B().notes[i] = [{title: `Interviewer feedback (${by})`, text: j.feedback, list: j.mistakes},
      {title: 'Follow-up', text: j.follow_up},
      ...(C.chat[i] || []).filter(m => m.text.trim()).map(m => ({title: m.role === 'user' ? 'You' : 'Interviewer', text: m.text}))];
  }
  function drawChat(i){
    const box = $('lcChat'); if (!box) return;
    box.innerHTML = (C.chat[i] || []).map(m => `<div class="lc-msg ${m.role}"><b>${m.role === 'user' ? 'You' : esc(who() === 'Claude' ? 'Claude' : 'Interviewer')}</b>${rich(m.text)}</div>`).join('');
    window.K101Math?.renderIn(box);
    for (const b of box.querySelectorAll('pre[data-code]')) {
      const btn = el('button', {type: 'button', class: 'ghost lc-put'}, t('Put in code pad','نقل إلى محرر الكود')); b.after(btn);
      btn.onclick = () => {                              // into the pad, editable even after the answer is in
        const w = B().work(); w.code = b.textContent; w.fromAI = w.code; w.out = ''; if (b.dataset.lang && $('wbLang').querySelector(`option[value="${CSS.escape(b.dataset.lang)}"]`)) w.lang = b.dataset.lang;
        $('wbSrc').value = w.code; $('wbLang').value = w.lang; $('wbOut').hidden = true; $('wbSrc').readOnly = false; B().refreshRun(); B().tab('code'); $('wbSrc').focus(); };
    }
  }
  async function send(i){
    const msg = $('lcMsg').value.trim(); if (!msg) return;
    const hist = C.chat[i] ||= [];
    const body = {...payload(i), history: hist.slice(-12), message: msg};
    hist.push({role: 'user', text: msg}); const a = {role: 'assistant', text: ''}; hist.push(a);
    $('lcMsg').value = ''; $('lcSend').disabled = true; drawChat(i);
    try {
      const res = await api('/api/ai/chat', body);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.status);
      const rd = res.body.getReader(), dec = new TextDecoder(); let buf = '';
      for (;;) {
        const {value, done} = await rd.read(); if (done) break;
        buf += dec.decode(value, {stream: true}); let k;
        while ((k = buf.indexOf('\n\n')) >= 0) {
          const ev = buf.slice(0, k); buf = buf.slice(k + 2);
          const type = (ev.match(/^event: (.*)$/m) || [])[1] || 'message', data = (ev.match(/^data: (.*)$/m) || [])[1];
          if (type === 'message' && data) { a.text += JSON.parse(data); drawChat(i); }
          if (type === 'error') throw new Error(JSON.parse(data));
        }
      }
    } catch (e) { a.text += (a.text ? '\n\n' : '') + '(Could not reach the AI model: ' + e.message + ')'; }
    a.text = drawFrom(i, a.text);                // a ```board block in the reply: its drawing steps go on the whiteboard
    $('lcSend').disabled = false; drawChat(i); notes(i);
  }
  // The interviewer can draw on the whiteboard's AI layer: steps in the review's "board" list, or in a
  // ```board fenced block at the end of a chat reply (taken out of the text that is shown)
  function drawFrom(i, text){
    const m = String(text || '').match(/```board\s*\n([\s\S]*?)```/);
    if (!m) return text;
    try { const ops = JSON.parse(m[1]); B().pro?.ai?.apply(i, Array.isArray(ops) ? ops : ops.ops || []); } catch (e) {}
    return text.replace(m[0], '').trim() + (B().pro?.ai ? '\n\n(I drew on the whiteboard: see the purple and red marks.)' : '');
  }
  // The model's text is shown as text: paragraphs, `code` and fenced code blocks, nothing else.
  const inline = s => esc(s || '').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  function rich(s){
    return String(s || '').split(/```/).map((part, k) => {
      if (k % 2) { const nl = part.indexOf('\n'), lang = nl > 0 ? part.slice(0, nl).trim().toLowerCase() : ''; const code = nl >= 0 ? part.slice(nl + 1) : part;
        return `<pre data-code data-lang="${esc({py: 'python', js: 'javascript', matlab: 'octave', m: 'octave'}[lang] || lang)}"><code>${esc(code.replace(/\n$/, ''))}</code></pre>`; }
      return part.split(/\n{2,}/).map(p => p.trim()).filter(Boolean).map(p => /^[-*] /m.test(p)
        ? `<ul>${p.split(/\n(?=[-*] )/).map(li => `<li>${inline(li.replace(/^[-*] /, ''))}</li>`).join('')}</ul>` : `<p>${inline(p).replace(/\n/g, '<br>')}</p>`).join('');
    }).join('');
  }

  /* ---------- follow the app ---------- */
  document.addEventListener('k101:phase', e => {
    const {phase, idx} = e.detail, p = $('lcReview');
    if (phase === 'setup') { C.reviewed = {}; C.chat = {}; }
    if (phase === 'ask' && !K.S.results[idx]) { delete C.reviewed[idx]; delete C.chat[idx]; }
    if (phase === 'fb' && !K.S.setup.browserOnly && !K.S.setup.mock && aiOn()) review(idx);
    else if (p) p.hidden = true;
  });
  new MutationObserver(() => fbLine(K.S.idx)).observe($('fbLine'), {childList: true, characterData: true, subtree: true});

  async function boot(){
    for (let n = 0; !K.D && n < 200; n++) await new Promise(r => setTimeout(r, 50));   // wait for the app's data
    for (let n = 0; !B() && n < 100; n++) await new Promise(r => setTimeout(r, 50));
    await status();
    setupCard(); pythonRunner();
  }
  // local/byok.js calls this when you connect or disconnect your own AI: redraw the setup card
  // on: true when you have just connected or chosen it (consent for that AI), false to switch off, else unchanged
  window.K101Local = {isOn: () => aiOn(), refresh: async on => {
    await status(); if (on != null) grant(on); C.on = aiOn();
    $('lcSetup')?.remove(); setupCard();
  }};
  boot();
})();

/* Local layout: a wider whiteboard and code pad while one is open, and the question bank behind a
   button. Watches only the page's own elements; the app's files stay identical to the website's. */
(() => {
  const $ = id => document.getElementById(id);
  const L = document.documentElement.dataset.lang;
  const T = {
    ar: {open: 'تصفّح بنك الأسئلة وابحث فيه', close: 'إخفاء بنك الأسئلة', hint: 'كل الأسئلة، مع البحث والتصفية حسب الموضوع والمستوى.'},
    eg: {open: 'اتفرّج على بنك الأسئلة ودوّر فيه', close: 'اخفي بنك الأسئلة', hint: 'كل الأسئلة، وتقدر تدوّر وتفلتر بالموضوع والمستوى.'},
  }[L] || {open: 'Browse and search the question bank', close: 'Hide the question bank',
           hint: 'Every question, with search and filters by topic and level.'};

  // 1. Chat, whiteboard and code pad: give the answer panel most of the width while a question is
  //    open, on every tab, so moving between them never changes the layout (local/chat.js keeps the
  //    tabs where they are on screen when they switch).
  const room = $('room');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const TOP = 72;                                // the sticky header (the page's own scroll-padding-top)
  let wide = null, seen = false;
  const open = e => !!e && !e.hidden && e.offsetParent !== null;      // shown, and so is the card around it
  function layout(){
    const b = $('wbBoard'), c = $('wbCode');
    if (b && c && !seen) { seen = true; finder.disconnect(); for (const e of [b, c, $('answer'), $('answerCard')].filter(Boolean)) new MutationObserver(layout).observe(e, {attributes: true, attributeFilter: ['hidden']}); }
    const on = open(b) || open(c) || open($('lcCx')) || open($('answer'));
    if (!room || on === wide) return;
    const first = wide === null;
    wide = on;
    room.classList.toggle('lc-wide', on);
    dispatchEvent(new Event('resize'));          // board.js refits the canvas to its new width
  }
  const finder = new MutationObserver(layout);   // until board.js has built its tabs
  finder.observe(document.body, {subtree: true, childList: true});
  // A new question starts in view: Start and Next sit low on a long card, and the page stays scrolled
  // there after the card changes, which can leave the question above the window.
  let asked = -1, shown = -1;
  document.addEventListener('k101:phase', e => setTimeout(() => {
    layout();
    const {phase, idx} = e.detail || {};
    const smooth = {behavior: calm.matches ? 'auto' : 'smooth'};
    room?.classList.toggle('lc-fb', phase === 'fb');       // feedback: the code pad gives its height back
    if (phase === 'setup') asked = -1;
    if (phase === 'fb' && idx !== shown) {                 // the score, when a tall board or code pad hides it
      shown = idx;
      const sc = $('fbScore')?.parentElement, r = sc && sc.offsetParent !== null && sc.getBoundingClientRect();
      if (r && r.bottom > innerHeight - 40) sc.scrollIntoView({block: 'center', ...smooth});
    }
    if (phase !== 'fb') shown = -1;
    if (phase !== 'ask' || idx === asked) return;
    asked = idx;
    const q = $('qText'), r = q && q.offsetParent !== null && q.getBoundingClientRect();
    if (r && (r.top < TOP || r.bottom > innerHeight)) $('panel').scrollIntoView({block: 'start', ...smooth});
  }, 0));
  layout();

  // 2. The question bank: closed until asked for, then search and browse as before.
  const bank = $('bank'), title = $('bankTitle');
  if (!bank || !title) return;
  const body = document.createElement('div');
  body.id = 'bankBody'; body.hidden = true;
  while (title.nextSibling) body.append(title.nextSibling);
  const hint = document.createElement('p');
  hint.className = 'lc-bank-hint'; hint.textContent = T.hint;
  const btn = document.createElement('button');
  btn.type = 'button'; btn.id = 'bankToggle'; btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', 'bankBody');
  btn.textContent = T.open;
  const head = document.createElement('div');   // one block, so it lines up with the section's heading
  head.className = 'lc-bank-head'; head.append(hint, btn);
  title.after(head, body);
  const show = (on, focus) => {
    body.hidden = !on; hint.hidden = on; btn.setAttribute('aria-expanded', String(on));
    btn.textContent = on ? T.close : T.open;
    if (on && focus) $('bq')?.focus({preventScroll: true});
  };
  btn.addEventListener('click', () => show(body.hidden, true));
  // A link to #bank (the top menu) opens it
  const fromHash = () => { if (location.hash === '#bank') show(true, false); };
  addEventListener('hashchange', fromHash); fromHash();
  document.addEventListener('click', e => { if (e.target.closest('a[href$="#bank"]')) show(true, false); });
})();

/* More local add-ons: questions asked with other numbers each time (local/vary.js), the two practice
   phases for questions that have them (local/exercises.js) and choosing which questions are asked
   first (local/pick.js), and answering in a chat (local/chat.js) */
(() => {
  const me = document.querySelector('script[src$="local/addon.js"]');
  if (!me) return;
  for (const f of ['vary.js', 'exercises.js', 'pick.js', 'chat.js', 'board-pro.js', 'agent.js', 'ai-prompts.js', 'byok.js']) {
    if (document.querySelector(`script[src$="local/${f}"]`)) continue;
    const s = document.createElement('script');
    s.async = false;
    s.src = new URL(f, me.src).href;
    document.body.append(s);
  }
})();
