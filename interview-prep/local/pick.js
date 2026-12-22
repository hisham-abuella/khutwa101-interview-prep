/* Local add-on: choose exactly which questions the interview asks first.
   - "Ask me this" on every card in the question bank,
   - a "Questions asked first" row in setup step 3, with a list of the questions that have practice
     exercises, and
   - a link: /interview-prep/?q=ofdm-001,dft_fft-008
   The app already asks S.picked first (its job-post matcher fills it); this sets it just before the
   interview starts, so the matcher cannot drop a question chosen here. Loaded by addon.js. */
(() => {
  const K = window.K101;
  if (!K) return;
  const $ = id => document.getElementById(id);
  const HERE = document.currentScript.src;
  const STR = {
    en: {ask: 'Ask me this', added: 'Added ✓', first: 'Questions asked first', none: 'None chosen: the interview picks for you. Use "Ask me this" in the question bank, or add one here.',
      withEx: '+ Add a question with practice exercises…', remove: 'Remove {id}', more: 'The interview asks {n} questions: raise "Questions" to include all {m}.'},
    ar: {ask: 'اسألني هذا', added: 'أُضيف ✓', first: 'أسئلة تُطرح أولًا', none: 'لم تختر شيئًا: تختار المقابلة لك. استخدم «اسألني هذا» في بنك الأسئلة، أو أضف سؤالًا هنا.',
      withEx: '+ أضف سؤالًا له تمارين تطبيقية…', remove: 'احذف {id}', more: 'تطرح المقابلة {n} أسئلة: زِد «الأسئلة» لتشمل الـ {m} كلها.'},
    eg: {ask: 'اسألني ده', added: 'اتضاف ✓', first: 'أسئلة تتسأل الأول', none: 'ما اخترتش حاجة: المقابلة هتختار لك. استخدم «اسألني ده» في بنك الأسئلة، أو ضيف سؤال هنا.',
      withEx: '+ ضيف سؤال ليه تمارين عملي…', remove: 'شيل {id}', more: 'المقابلة فيها {n} أسئلة: زوّد «الأسئلة» عشان تشمل الـ {m} كلهم.'},
  };
  const T = STR[document.documentElement.dataset.lang] || STR.en;
  const tx = (k, v) => (T[k] ?? STR.en[k]).replace(/\{(\w+)\}/g, (m, x) => v && x in v ? v[x] : m);
  const KEY = 'k101-local-forced';
  let forced = [];
  try { forced = JSON.parse(sessionStorage.getItem(KEY)) || []; } catch (e) {}
  const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(forced)); } catch (e) {} draw(); marks(); };
  const add = id => { if (K.D?.qById && Object.hasOwn(K.D.qById, id) && !forced.includes(id)) { forced.push(id); save(); } };
  const drop = id => { forced = forced.filter(x => x !== id); save(); };
  let exIds = [];

  /* setup step 3: the chosen questions, and a quick way to add one with exercises */
  function draw(){
    const step = document.querySelector('#setup [data-step="3"]');
    if (!step || !K.D) return;
    let box = $('lcForced');
    if (!box) {
      box = document.createElement('div'); box.id = 'lcForced'; box.className = 'lc-forced';
      (step.querySelector('.grid2') || step.querySelector('legend')).after(box);
    }
    box.replaceChildren();
    const h = document.createElement('b'); h.textContent = tx('first'); box.append(h);
    const list = document.createElement('ul'); list.className = 'lc-forced-list';
    for (const id of forced) {
      const q = K.D.qById[id]; if (!q) continue;
      const li = document.createElement('li');
      const s = document.createElement('span'); s.textContent = q.q; s.dir = 'ltr'; s.title = id;
      const x = document.createElement('button'); x.type = 'button'; x.className = 'ghost'; x.textContent = '×';
      x.setAttribute('aria-label', tx('remove', {id})); x.addEventListener('click', () => drop(id));
      li.append(s, x); list.append(li);
    }
    if (forced.length) box.append(list);
    else { const p = document.createElement('p'); p.className = 'lc-fine'; p.textContent = tx('none'); box.append(p); }
    const avail = exIds.filter(id => K.D.qById[id] && !forced.includes(id));
    if (avail.length) {
      const sel = document.createElement('select'); sel.setAttribute('aria-label', tx('withEx'));
      const o0 = document.createElement('option'); o0.value = ''; o0.textContent = tx('withEx'); sel.append(o0);
      for (const id of avail) { const q = K.D.qById[id], o = document.createElement('option'); o.value = id; o.textContent = `${K.D.topics[q.topic]?.name || q.topic}: ${q.q.length > 70 ? q.q.slice(0, 68) + '…' : q.q}`; sel.append(o); }
      sel.addEventListener('change', () => { if (sel.value) add(sel.value); });
      box.append(sel);
    }
    const count = +($('count')?.value || 5);
    if (forced.length > count) {
      const opt = [...$('count').options].map(o => +o.value).find(v => v >= forced.length);
      if (opt) $('count').value = String(opt);
      else { const p = document.createElement('p'); p.className = 'lc-fine'; p.textContent = tx('more', {n: count, m: forced.length}); box.append(p); }
    }
  }

  /* the question bank: an "Ask me this" button on every curated card */
  function marks(){
    if (!K.D || $('bs')?.value !== 'bank') return;
    const byText = new Map(K.D.questions.map(q => [q.q, q.id]));
    for (const card of document.querySelectorAll('#bankList article.q')) {
      const id = byText.get(card.querySelector('p')?.textContent);
      if (!id) continue;
      let b = card.querySelector('.lc-askme');
      if (!b) { b = document.createElement('button'); b.type = 'button'; b.className = 'lc-askme'; b.dataset.q = id; card.append(b); }
      const on = forced.includes(id);
      b.textContent = on ? tx('added') : tx('ask'); b.setAttribute('aria-pressed', String(on));
    }
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('.lc-askme'); if (!b) return;
    forced.includes(b.dataset.q) ? drop(b.dataset.q) : add(b.dataset.q);
  });

  // Just before the interview starts, put the chosen questions first
  const before = () => {
    if (!forced.length) return;
    const S = K.S;
    S.picked = [...forced, ...(S.picked || []).filter(id => !forced.includes(id))];
  };
  document.addEventListener('click', e => { if (e.target.closest('#start')) before(); }, true);
  document.addEventListener('submit', e => { if (e.target.id === 'setup') before(); }, true);

  (async () => {
    // the Arabic pages publish K101.D before its question index is built: wait for that too
    for (let n = 0; !K.D?.qById && n < 400; n++) await new Promise(r => setTimeout(r, 50));
    if (!K.D?.qById) return;
    const fromLink = (new URLSearchParams(location.search).get('q') || '').split(',').map(s => s.trim()).filter(id => Object.hasOwn(K.D.qById, id));
    for (const id of fromLink) if (!forced.includes(id)) forced.push(id);
    try { exIds = Object.keys((await window.K101Data?.index)?.exercises || {}); } catch (e) {}
    save();
    const list = $('bankList');
    if (list) new MutationObserver(marks).observe(list, {childList: true});
    $('count')?.addEventListener('change', draw);
    document.addEventListener('k101:phase', e => { if (e.detail.phase === 'setup') draw(); });
  })();
})();
