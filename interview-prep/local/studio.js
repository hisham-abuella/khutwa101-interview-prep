// Shared controls for all three editions. Only question ids and aggregate scores
// are retained here. The progress list does not store answers, drawings or transcripts.
window.K101Studio = (() => {
  const $ = id => document.getElementById(id);
  const lang = document.documentElement.dataset.lang || 'en';
  const t = (en, ar, eg = ar) => lang === 'en' ? en : lang === 'eg' ? eg : ar;
  const read = key => {
    try { const list = JSON.parse(localStorage.getItem(key)); if (Array.isArray(list)) return list; } catch {}
    return [];
  };
  const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
  const insert = (el, html, where = 'beforeend') => el.insertAdjacentHTML(where, html);
  { const saved = read('k101-theme')[0]; if (['light','dark'].includes(saved)) document.documentElement.dataset.theme = saved; }   // before first paint: no theme flash
  const button = (id, label, cls = '') => `<button type="button" id="${id}" class="${cls}">${label}</button>`;
  const practice = t('Practice', 'تدريب', 'تدريب');
  const mock = t('Mock interview', 'مقابلة تجريبية');
  const weak = t('Practice weak topics', 'تدرّب على نقاط الضعف', 'اتدرّب على نقط الضعف');
  const home = t('All practice options', 'خيارات التدريب', 'اختيارات التدريب');
  const count = n => t(`${n} questions`, `عدد الأسئلة ${n}`);
  const estimate = n => t(`About ${n * 2} min`, `حوالي ${n * 2} د`);
  const saveLabel = saved => saved ? t('★ Saved', '★ محفوظ') : t('☆ Save', '☆ حفظ');
  const English = t('Answer in English. Use chat, voice, diagrams or code.', 'أجب بالإنجليزية. يمكنك الكتابة أو التحدث أو الرسم أو استخدام الكود.', 'جاوب بالإنجليزي. ممكن تكتب أو تتكلم أو ترسم أو تستخدم الكود.');
  const historyKey = 'k101-progress-v1', bookmarkKey = 'k101-bookmarks-v1';
  const bookmarks = new Set(read(bookmarkKey));
  const history = read(historyKey).filter(x => x && Array.isArray(x.weak));
  const state = () => window.K101.S;
  const bank = () => window.K101.D;
  // Per-question hints (en, ar, eg) and one outside reference: data/notes.json
  const notes = {};
  fetch(new URL('../../data/notes.json', document.currentScript.src), {cache: 'no-cache'})
    .then(r => r.ok ? r.json() : null).then(d => Object.assign(notes, d?.notes || {})).catch(() => {});
  const pick = list => {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  let actions, K;
  function launch(ids){
    const queue = ids.filter(id => Object.hasOwn(bank().qById, id)).map(id => ({kind:'bank', id}));
    if (!queue.length) return;
    if (state().phase === 'report') $('again').click();
    actions.launch(queue);
  }
  function topical(topic, exclude){
    const pool = bank().questions.filter(q => q.topic === topic && q.id !== exclude);
    return pick(pool).slice(0, 5).map(q => q.id);
  }
  function savedIds(){ return [...bookmarks].filter(id => Object.hasOwn(bank().qById, id)); }
  function toggle(id){
    if (bookmarks.has(id)) bookmarks.delete(id); else bookmarks.add(id);
    write(bookmarkKey, [...bookmarks]);
    markBank(); updateBookmark(); progress();
  }
  function markBank(){
    if ($('bs').value !== 'bank') return;
    for (const card of $('bankList').querySelectorAll('article[data-question]')) {
      const id = card.dataset.question;
      let b = card.querySelector('.bookmark');
      if (!b) {
        b = document.createElement('button'); b.type = 'button'; b.className = 'bookmark';
        b.onclick = () => toggle(id); card.append(b);
      }
      b.textContent = saveLabel(bookmarks.has(id));
      b.setAttribute('aria-pressed', String(bookmarks.has(id)));
    }
  }
  function updateBookmark(){
    const s = state(), item = s.queue[s.idx];
    $('bookmark').hidden = item?.kind !== 'bank';
    $('bookmark').textContent = saveLabel(bookmarks.has(item?.id));
    $('bookmark').setAttribute('aria-pressed', String(bookmarks.has(item?.id)));
  }
  function progress(){
    const recent = history.filter(x => x.role === $('role').value).slice(-5);
    const latest = recent.at(-1);
    $('recent').hidden = !latest;
    $('trend').textContent = recent.map(x => x.score + '%').join(' → ');
    $('lastWeak').hidden = !latest?.weak.some(id => Object.hasOwn(bank().qById,id));
    $('lastWeak').onclick = () => launch(latest.weak);
    $('savedRun').hidden = !savedIds().length;
    $('savedRun').textContent = t('Practice saved questions', 'تدرّب على الأسئلة المحفوظة') + ' (' + savedIds().length + ')';
    $('quickMeta').textContent = [actions.roleName($('role').value), $('level').selectedOptions[0]?.textContent, count(5), estimate(5)].join(' · ');
    $('quickAI').textContent = t('Quick practice uses browser grading. Choose Personalized interview for timed mocks or AI review.', 'التدريب السريع يستخدم تقييم المتصفح. اختر مقابلة مخصّصة للتدريب بمؤقّت أو للمراجعة بالذكاء الاصطناعي.');
  }
  function welcome(){
    insert($('panel'), `<section id="welcome" class="card">
      <h1>${t('Ready for your next interview?', 'هل أنت مستعد للمقابلة؟', 'جاهز للمقابلة؟')}</h1>
      <p class="lede">${English}</p>
      <div id="roleFields" class="grid2"></div>
      <button type="button" id="quick" class="primary route"><strong>${t('Quick practice', 'تدريب سريع')}</strong><span id="quickMeta"></span></button>
      <div class="grid2">
        <button type="button" id="custom" class="route"><strong>${t('Personalized interview', 'مقابلة مخصّصة', 'مقابلة على مقاسك')}</strong><span>${t('Choose a mode, add a job post or CV', 'اختر النمط وأضف إعلان الوظيفة أو سيرتك الذاتية', 'اختار الطريقة وضيف إعلان الوظيفة أو السيرة الذاتية')}</span></button>
        <button type="button" id="topics" class="route" aria-expanded="false" aria-controls="topicRun"><strong>${t('Topic practice', 'تدريب حسب الموضوع')}</strong><span>${t('Focus on one technical skill', 'ركّز على مهارة واحدة')}</span></button>
      </div>
      <div class="row" id="topicRun" hidden><select id="oneTopic" aria-label="${K.tr('All topics')}"></select>${button('topicStart', practice, 'primary')}</div>
      <div class="row">${button('daily', t('Daily challenge', 'تحدّي اليوم'))}${button('savedRun', '')}</div>
      <small id="quickAI"></small>
      <small class="privacy-note">${t('Runs on your device. Never type personal or private information.', 'يعمل على جهازك. لا تكتب أبداً معلومات شخصية أو سرية.', 'بيشتغل على جهازك. ماتكتبش أبداً معلومات شخصية أو سرية.')}</small>
      <div id="recent"><b>${t('Recent scores for this role', 'آخر نتائج هذه الوظيفة')}</b>
        <p id="trend" dir="ltr"></p>${button('lastWeak', weak)}
        ${button('clearProgress', t('Clear local scores', 'مسح النتائج المحلية'))}</div>
    </section>`, 'afterbegin');
    $('oneTopic').innerHTML = [...$('bt').options].slice(1).filter(o => bank().questions.some(q => q.topic === o.value)).map(o => o.outerHTML).join('');
    const role = $('role').closest('label'), level = $('level').closest('label'), grid = role.parentElement;
    insert($('journey'), button('backHome', home), 'beforebegin');
    function choose(on){
      (on ? $('roleFields') : grid).append(role, level);
      $('welcome').hidden = !on;
      document.body.classList.toggle('choosing', on);
      $('backHome').hidden = on;
      if (on) progress(); else actions.step(1);
    }
    $('custom').onclick = () => choose(false);
    document.addEventListener('k101:settings', () => {
      if (state().phase !== 'setup') return;
      choose(false); actions.step(3);
      $('settings').open = true;
    });
    $('backHome').onclick = () => choose(true);
    $('role').addEventListener('change', progress);
    $('level').addEventListener('change', progress);
    $('quick').onclick = () => actions.launch(actions.plan({role:$('role').value, level:$('level').value, count:5, topics:[]}));
    $('topics').onclick = () => {
      $('topicRun').hidden = !$('topicRun').hidden;
      $('topics').setAttribute('aria-expanded', String(!$('topicRun').hidden));
      if (!$('topicRun').hidden) $('oneTopic').focus();
    };
    $('topicStart').onclick = () => launch(topical($('oneTopic').value));
    $('daily').onclick = () => {
      const now = new Date(), day = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000;
      const role = bank().questions.filter(q => q.roles.includes($('role').value)), qs = role.length ? role : bank().questions;
      launch([qs[day % qs.length].id]);
    };
    $('savedRun').onclick = () => launch(pick(savedIds()).slice(0, 10));
    $('clearProgress').onclick = () => {
      if (!confirm(t('Clear scores for every role on this device?', 'هل تريد مسح نتائج كل الوظائف على هذا الجهاز؟'))) return;
      history.length = 0; write(historyKey, []); progress();
    };
    document.addEventListener('k101:phase', ({detail}) => {
      if (detail.phase === 'setup') choose(true);
      else { document.body.classList.remove('choosing'); $('welcome').hidden = $('backHome').hidden = true; }
    });
    if (state().phase !== 'setup') { $('welcome').hidden = $('backHome').hidden = true; return; }
    choose(!location.search.includes('q=') && state().phase === 'setup');
    $('caption').textContent = t('Choose how you want to practice.', 'اختر طريقة التدريب.', 'اختار طريقة التدريب.');
  }
  function setup(){
    const step = document.querySelector('[data-step="3"]');
    insert($('cv'), button('sample', t('Try a sample CV', 'جرّب سيرة ذاتية نموذجية', 'جرّب مثال لسيرة ذاتية')), 'afterend');
    $('sample').onclick = () => {
      if ($('cv').value && !confirm(t('Replace your CV with an example?', 'استبدال سيرتك الذاتية بالمثال؟'))) return;
      $('cv').value = 'Sample CV: Wireless systems engineer. Built an OFDM receiver in MATLAB and C: timing and frequency synchronization, LS/MMSE channel estimation, MIMO detection. Fixed-point implementation on a DSP.';
      $('cv').dispatchEvent(new Event('input', {bubbles:true}));
    };
    insert(step.querySelector('legend'), `<label>${t('Interview mode', 'نمط المقابلة')}<select id="mode">
      <option value="practice">${practice} · ${t('Feedback after each answer', 'تقييم بعد كل إجابة')}</option>
      <option value="mock">${mock} · ${t('Feedback at the end', 'التقييم في النهاية')}</option></select></label>
      <p id="modeNote" class="lede"></p>`, 'afterend');
    const ready = step.querySelector('.ready');
    ready.lastElementChild.remove();
    insert(ready, `<details id="settings"><summary>${t('Settings & AI', 'الإعدادات والذكاء الاصطناعي')} <span id="provider"></span></summary></details>`, 'beforebegin');
    $('settings').append(ready, $('device'));
    $('device').querySelector('summary span').textContent = t('Device requirements and local models', 'متطلبات الجهاز والنماذج المحلية');
    for (const id of ['lcSetup','lcByok']) if ($(id)) $('settings').append($(id));
    insert(step, '<p id="summary" class="lede" aria-live="polite"></p>');
    insert(step, `<p id="privacyNote" class="privacy-note">${t('Runs on your device: nothing is sent unless you turn on an AI. Never type personal or private information.',
      'يعمل على جهازك: لا يُرسَل شيء إلا إذا شغّلت ذكاءً اصطناعياً. لا تكتب أبداً معلومات شخصية أو سرية.',
      'بيشتغل على جهازك: مفيش حاجة بتتبعت إلا لو شغّلت ذكاء اصطناعي. ماتكتبش أبداً معلومات شخصية أو سرية.')}</p>`);
    function summary(){
      const n = +$('count').value;
      const topics = state().chosen.map(id => bank().topics[id]?.name).filter(Boolean);
      $('summary').textContent = [actions.roleName($('role').value), $('level').selectedOptions[0]?.textContent, count(n), estimate(n),
        topics.join(', ') || t('General interview', 'مقابلة عامة')].join(' · ');
      const test = $('mode').value === 'mock';
      $('settings').classList.toggle('browserOnly',test);
      $('modeNote').textContent = test ? t('Timed. Browser grading only. General interviews adapt to your answers. Reported questions are ungraded.', 'مقابلة بمؤقّت وتقييم في المتصفح فقط. تتغيّر صعوبة المقابلة العامة حسب إجاباتك. الأسئلة المنقولة بلا تقييم.') : English;
      $('provider').textContent = !test && window.K101Local?.isOn() ? $('lcOn')?.closest('label')?.querySelector('b')?.textContent || 'AI' : t('In browser', 'في المتصفح');
      progress();
    }
    new MutationObserver(summary).observe(step, {attributes:true, attributeFilter:['hidden']});
    $('setup').addEventListener('change', summary);
    document.addEventListener('k101:ai-changed', summary);
    summary();
    if (window.K101Local?.showSettings) document.dispatchEvent(new Event('k101:settings'));
  }
  function dialog(title, text, action, run){
    const box = $('sessionDialog');
    box.replaceChildren();
    const h = document.createElement('h2'); h.textContent = title; h.id = 'dialogTitle';
    box.append(h);
    for (const line of [].concat(text).filter(Boolean)) { const body = document.createElement('p'); body.textContent = line; body.dir = 'auto'; box.append(body); }
    insert(box, button('dismiss', t('Close', 'إغلاق')));
    if (action) { insert(box, button('accept', action, 'primary')); $('accept').onclick = () => { box.close(); run(); }; }
    $('dismiss').onclick = () => box.close();
    box.showModal();
  }
  const grade = (it, r) => r.skipped ? K.tr('Skipped') : it.kind === 'rep' ?
    (r.self == null ? t('Ungraded', 'بلا تقييم') : t('Self-assessment', 'تقييم ذاتي')) :
    r.byAI ? t('AI interviewer', 'المحاور الذكي') : r.ai ? t('Local AI', 'النموذج المحلي') : t('Keyword check', 'الكلمات المفتاحية');
  function review(i){
    const s = state(), it = s.queue[i], r = s.results[i], q = K.getQ(it);
    const lines = [r.skipped ? K.tr('Skipped') : r.answer];
    if (!s.setup.mock) {
      lines.push(grade(it,r), ...(q.a || []).map((a,j) => (r.hits[j] ? '✓ ' : '○ ') + a));
    }
    dialog(q.q, lines.join('\n\n'));
  }
  function session(){
    const shortcuts = t('Keyboard shortcuts', 'اختصارات لوحة المفاتيح');
    const transcript = t('Transcript', 'نص الحوار', 'نص الكلام');
    const pause = t('Pause', 'إيقاف مؤقت');
    const end = t('End interview', 'إنهاء المقابلة');
    insert(document.body, '<dialog id="sessionDialog" aria-labelledby="dialogTitle"></dialog>');
    insert($('room'), `<div id="sessionBar">
      <strong id="sessionMode"></strong><div id="steps"></div>
      ${button('mute','')}<select id="speed" aria-label="${t('Voice speed','سرعة الصوت')}"><option value="1">1×</option><option value="1.25">1.25×</option><option value="1.5">1.5×</option></select>
      ${button('silence',t('Stop voice', 'إيقاف الصوت'))}
      ${button('pauseSession',pause)}${button('finish',end)}
      <span id="busyMsg" role="status"></span>
    </div>`, 'beforebegin');
    $('sessionMode').after($('timer'));
    insert($('call').querySelector('.call-foot'), `<span id="activity" role="status"></span>${button('transcript', transcript)}${button('keys', '?')}`);
    $('keys').setAttribute('aria-label', shortcuts);
    $('keys').onclick = () => dialog(shortcuts, t('Alt + 1 / 2 / 3   Chat / Whiteboard / Code\nEnter   Send reply\nShift + Enter   New line\n⌘ / Ctrl + Enter   Finish answer\nSpace + drag   Pan whiteboard', 'Alt + 1 / 2 / 3   المحادثة / السبورة / الكود\nEnter   إرسال\nShift + Enter   سطر جديد\n⌘ / Ctrl + Enter   إنهاء الإجابة\nSpace + سحب   تحريك السبورة'));
    $('transcript').onclick = () => dialog(transcript, (state().transcript || []).slice(-20).join('\n\n') || $('qText').textContent);
    const sound = () => {
      $('mute').textContent = $('sound').checked ? t('Mute','كتم الصوت') : t('Unmute','تشغيل الصوت');
      write('k101-sound', [$('sound').checked]);
    };
    $('sound').checked = read('k101-sound')[0] !== false;
    $('sound').addEventListener('change',sound);
    $('mute').onclick = () => $('sound').click();
    $('speed').onchange = () => actions.speed(+$('speed').value);
    $('silence').onclick = actions.stopVoice.bind(null, true);
    function activity(){
      const speaking = $('call').classList.contains('talk');
      $('silence').hidden = !speaking;
      $('activity').textContent = speaking ? t('Speaking','يتحدث') : $('mic').classList.contains('on') ? t('Listening','يستمع') :
        state().phase === 'think' ? t('Reviewing…','يراجع الإجابة…') : state().phase === 'fb' ? t('Feedback','التقييم') : t('Your turn','دورك');
    }
    const watch = new MutationObserver(activity);
    for (const id of ['call','mic']) watch.observe($(id), {attributes:true,attributeFilter:['class']});
    watch.observe(document.body, {attributes:true, attributeFilter:['data-phase']});
    function ready(){
      if (!actions.busy()) return true;
      $('busyMsg').textContent = t('Finish recording or wait for grading.', 'أوقف التسجيل أو انتظر انتهاء التقييم.');
      setTimeout(() => { $('busyMsg').textContent = ''; }, 2500);
      return false;
    }
    $('pauseSession').onclick = () => {
      if (!ready()) return;
      actions.pauseSession(true);
      dialog(t('Interview paused','المقابلة متوقفة مؤقتًا'), $('timer').textContent);
      $('dismiss').textContent = t('Resume','متابعة');
      $('sessionDialog').addEventListener('close', () => actions.pauseSession(false), {once:true});
    };
    $('finish').onclick = () => {
      if (!ready()) return;
      dialog(end, t('Only submitted answers will be included. Any unfinished work will be lost.', 'يشمل التقرير الإجابات المرسلة فقط. ستفقد العمل غير المكتمل.'),
        state().results.length ? K.tr('See my report') : end, actions.finishEarly);
    };
    insert($('qTopic'), button('hint',t('Hint','تلميح')) + button('bookmark','') + button('wide', t('Expand','توسيع')), 'afterend');
    $('hint').onclick = () => {
      const q = K.getQ(state().queue[state().idx]);
      const prompts = {
        design: t('State the constraints, compare two designs and explain your trade-off.', 'اذكر القيود، وقارن بين تصميمين، واشرح المفاضلة بينهما.', 'قول القيود، وقارن بين تصميمين، واشرح ليه اخترت واحد.'),
        estimation: t('Write down your assumptions and units, then check the order of magnitude.', 'اكتب افتراضاتك ووحداتك، ثم تحقّق من رتبة المقدار.', 'اكتب افتراضاتك والوحدات، وبعدين اتأكد من رتبة الرقم.'),
        coding: t('Describe the inputs and outputs, then test an edge case.', 'صِف المدخلات والمخرجات، ثم اختبر حالة طرفية.', 'وصّف المدخلات والمخرجات، وبعدين جرّب حالة طرفية.'),
        behavioral: t('Describe the situation, your action and the measurable result.', 'صِف الموقف وما فعلته والنتيجة القابلة للقياس.', 'احكي الموقف، وعملت إيه، والنتيجة اللي تتقاس.'),
        debugging: t('Start with a symptom, propose a cause and describe a test that could rule it out.', 'ابدأ بعَرَض، واقترح سبباً، وصِف اختباراً يستبعده.', 'ابدأ بعَرَض، واقترح سبب، ووصّف اختبار يستبعده.'),
        derivation: t('Define the variables and assumptions before writing the first equation.', 'عرّف المتغيرات والافتراضات قبل كتابة أول معادلة.', 'عرّف المتغيرات والافتراضات قبل ما تكتب أول معادلة.')
      };
      const own = notes[q.id]?.hint, nudge = own && (own[lang] || own.en);
      dialog(K.tr(q.type || 'Question'), [nudge, prompts[q.type] || t('Start with the core idea, then give a concrete example and explain one limitation.', 'ابدأ بالفكرة الأساسية، ثم أعطِ مثالاً عملياً، واشرح حدّاً واحداً لها.', 'ابدأ بالفكرة الأساسية، وبعدين هات مثال عملي، واشرح عيب واحد فيها.')]);
    };
    $('bookmark').onclick = () => toggle(state().queue[state().idx].id);
    $('wide').onclick = () => {
      const wide = document.body.classList.toggle('expanded');
      $('wide').textContent = wide ? t('Restore','استعادة') : t('Expand','توسيع');
      $('wide').setAttribute('aria-pressed', String(wide));
      dispatchEvent(new Event('resize'));
    };
    insert($('qText'), '<p id="qHow" class="q-how" hidden><span></span> <button type="button" class="ghost" hidden></button></p>', 'afterend');
    // What each kind of question expects, and the tool to answer it in (code questions: the code pad; diagrams: the whiteboard)
    const HOW = {
      coding: ['code', t('This question expects code: Python, MATLAB/Octave or pseudocode. Explain it in chat too.', 'هذا السؤال يتوقع كوداً: Python أو MATLAB/Octave أو شبه كود. واشرحه في المحادثة أيضاً.', 'السؤال ده عايز كود: Python أو MATLAB/Octave أو pseudocode. واشرحه في الشات كمان.'), t('Open the code pad', 'افتح لوحة الكود', 'افتح لوحة الكود')],
      design: ['board', t('This question expects a block diagram on the whiteboard, with your trade-offs explained in chat.', 'هذا السؤال يتوقع مخططاً على السبورة، مع شرح المفاضلات في المحادثة.', 'السؤال ده عايز رسمة بلوكات على السبورة، واشرح اختياراتك في الشات.'), t('Open the whiteboard', 'افتح السبورة', 'افتح السبورة')],
      derivation: ['board', t('This question expects the steps of a derivation: on the whiteboard or in chat.', 'هذا السؤال يتوقع خطوات الاشتقاق: على السبورة أو في المحادثة.', 'السؤال ده عايز خطوات الاشتقاق: على السبورة أو في الشات.'), t('Open the whiteboard', 'افتح السبورة', 'افتح السبورة')],
      estimation: ['', t('This question expects a number with units, and the assumptions behind it.', 'هذا السؤال يتوقع رقماً بوحداته والافتراضات التي بُني عليها.', 'السؤال ده عايز رقم بالوحدات والافتراضات اللي بنيت عليها.')],
      debugging: ['', t('This question expects your debugging steps: what you would check first, and why.', 'هذا السؤال يتوقع خطوات تتبّع الخطأ: ماذا ستفحص أولاً ولماذا.', 'السؤال ده عايز خطوات تتبّع المشكلة: هتفحص إيه الأول وليه.')]
    };
    const how = () => {
      const q = K.getQ(state().queue[state().idx]), m = q && HOW[q.type], p = $('qHow'), b = p.querySelector('button');
      p.hidden = !m || state().phase !== 'ask'; if (!m) return;
      p.querySelector('span').textContent = m[1];
      b.hidden = !m[0]; b.textContent = m[2] || ''; b.dataset.open = m[0];
    };
    $('qHow').querySelector('button').onclick = e => {
      const want = e.currentTarget.dataset.open;
      const tabBtn = document.querySelector(`.wb-tabs [data-tab="${want}"]`);
      if (tabBtn) tabBtn.click(); else window.K101Board?.tab(want);
    };
    const tr = $('qTr');
    insert(tr, `<details id="translation"${lang === 'en' ? '' : ' open'}><summary>${t('Translation','الترجمة','الترجمة')}</summary></details>`, 'beforebegin');
    $('translation').append(tr);
    const translation = () => { $('translation').hidden = tr.hidden; };
    new MutationObserver(translation).observe(tr, {attributes:true,attributeFilter:['hidden']});
    insert($('submit'), '<small id="replies"></small>', 'beforebegin');
    insert($('fbScore'), '<span id="method" class="badge"></span>', 'afterend');
    insert($('next'), button('retry',t('Try again','أعد المحاولة','جرّب تاني')), 'beforebegin');
    $('retry').onclick = () => {
      window.K101Chat?.reset();
      delete window.K101Board.notes[state().idx];
      window.K101Board.reset?.(state().idx);
      document.dispatchEvent(new CustomEvent('k101:retry', {detail: state().idx}));
      actions.retry();
      $('qText').scrollIntoView({block:'center'});
    };
    insert($('qSrc'), button('exerciseToggle',t('Optional exercises','تمارين إضافية')), 'afterend');
    $('exerciseToggle').onclick = () => {
      const on = $('answerCard').classList.toggle('showExercises');
      $('exerciseToggle').setAttribute('aria-expanded', String(on));
    };
    addEventListener('beforeunload', e => {
      if (['ask','think','fb'].includes(state().phase)) { e.preventDefault(); e.returnValue = true; }
    });
    let previous = null;
    document.addEventListener('k101:phase', ({detail:{phase,idx}}) => {
      document.body.dataset.phase = phase;
      const s = state(), live = ['ask','think','fb'].includes(phase);
      document.body.classList.toggle('live',live);
      document.body.classList.toggle('mock',!!s.setup.mock && live);
      if (!live) {
        if (document.body.classList.contains('expanded')) $('wide').click();
        previous = null;
        if (phase === 'report') report();
        else $('caption').textContent = t('Choose how you want to practice.', 'اختر طريقة التدريب.', 'اختار طريقة التدريب.');
        return;
      }
      if (previous === null) scrollTo({top:0});
      if (previous !== idx) {
        $('answerCard').classList.remove('showExercises');
        $('exerciseToggle').setAttribute('aria-expanded','false');
        previous = idx;
        $('replies').textContent = '';
      }
      $('hint').hidden = s.setup.mock || phase !== 'ask';
      actions.speed(+$('speed').value);
      sound(); translation(); updateBookmark(); activity(); how();
      $('sessionMode').textContent = s.setup.mock ? mock : practice;
      if (phase === 'ask' && s.follow !== idx) $('submit').textContent = s.setup.mock ? t('Finish answer','إنهاء الإجابة') : t('Finish & grade','إنهاء وتقييم الإجابة');
      $('steps').innerHTML = s.queue.map((_,i) => `<button type="button" ${i >= idx ? 'disabled' : ''} ${i === idx ? 'aria-current="step"' : ''}>${i+1}</button>`).join('');
      [...$('steps').children].forEach((b,i) => {
        b.setAttribute('aria-label', K.tr('Question {i} of {n}', {i:i+1,n:s.queue.length}));
        b.onclick = () => review(i);
      });
      const current = $('steps').children[idx];
      if (current && $('steps').scrollWidth > $('steps').clientWidth) current.scrollIntoView({block:'nearest', inline:'center'});
    });
  }
  function replies(n,has){
    if (!$('replies')) return;
    $('replies').textContent = [n ? t(n === 1 ? '1 reply' : n + ' replies', 'الردود ' + n) : '',
      has.board && K.tr('Whiteboard'), has.code && K.tr('Code')].filter(Boolean).join(' · ');
  }
  function coach(it,r){
    if (!$('method')) return;
    $('method').textContent = grade(it,r);
    const list = $('fbPoints'), items = [...list.children];
    for (const hit of [true,false]) {
      const group = items.filter(li => li.classList.contains('hit') === hit);
      if (!group.length) continue;
      const heading = document.createElement('li'); heading.className = 'pointTitle';
      heading.textContent = hit ? t('What you covered','نقاط ذكرتها','اللي قلته') : t('Add these points next time','أضف هذه النقاط في المرة المقبلة','زوّد النقط دي المرة الجاية');
      list.append(heading,...group);
    }
    queueMicrotask(() => {                  // after the app has filled the lesson links
      const ref = it.kind === 'bank' && notes[it.id]?.ref, box = $('fbLearn');
      if (!ref || !box) return;
      const kind = {textbook: t('Textbook', 'كتاب', 'كتاب'), standard: t('Standard', 'معيار', 'معيار'), paper: t('Paper', 'بحث', 'بحث')}[ref.kind] || t('Reference', 'مرجع');
      insert(box, `<span class="lh">${t('Read further', 'للاستزادة', 'عشان تقرا أكتر')}</span><span class="lk ref" dir="ltr"><span></span></span>`);
      const el = box.lastElementChild; el.firstElementChild.textContent = kind; el.append(ref.text);
    });
  }
  function report(){
    const s = state(), scored = s.queue.map((_,i) => K.score(i)).filter(x => x != null);
    const missed = s.queue.filter((it,i) => it.kind === 'bank' && K.score(i) < .67).map(it => it.id);
    const skipped = s.results.filter(r => r.skipped).length;
    const stats = [
      [t('Answered','أجبت عن'), s.results.length - skipped],
      [K.tr('Skipped'), skipped],
      [t('Ungraded','بلا تقييم'), s.results.length - scored.length],
      [t('Duration','المدة'), $('timer').textContent]
    ];
    $('stats').innerHTML = stats.map(([k,v]) => `<div><strong>${v}</strong><span>${k}</span></div>`).join('');
    $('repScore').nextElementSibling.textContent = t('Average per graded question, including self-ratings. Skips count as zero.', 'متوسط الأسئلة المقيّمة بما فيها التقييم الذاتي. السؤال المتخطّى يُحسب صفرًا.');
    $('repAnswers').closest('details').open = !!s.setup.mock;
    $('practiceWeak').hidden = !missed.length;
    $('practiceWeak').onclick = () => launch(missed);
    $('again').classList.toggle('primary',!missed.length);
    $('repTitle').tabIndex = -1; $('repTitle').focus({preventScroll:true});
    $('copySummary').textContent = t('Copy summary','نسخ الملخّص');
    $('copySummary').onclick = async () => {
      const text = [actions.roleName(s.setup.role), $('repScore').textContent, ...stats.map(a => a.join(' ')), ...[...$('repBars').children].map(b => b.innerText)].join('\n');
      try { await navigator.clipboard.writeText(text); $('copySummary').textContent = t('Copied','تم النسخ'); }
      catch { dialog(t('Summary','الملخّص'), text); }
    };
    [...$('repAnswers').children].forEach((el,i) => {
      const it = s.queue[i], r = s.results[i], w = window.K101Board.work(i), score = K.score(i);
      const labels = [score != null && Math.round(score * 100) + '%',grade(it,r),
        (w.blocks.length || w.strokes.length) && K.tr('Whiteboard'), w.code.trim() && K.tr('Code')].filter(Boolean);
      const badge = document.createElement('span'); badge.className = 'badge'; badge.textContent = labels.join(' · '); el.prepend(badge);
      if (it.kind === 'bank') {
        const q = K.getQ(it);
        const missing = q.a.filter((_,j) => !r.hits[j]);
        if (missing.length && !r.skipped) {
          const tip = document.createElement('p');
          tip.textContent = t('Next time, include', 'في المرة القادمة أضف') + ' — ' + missing.join(' · ');
          el.append(tip);
        }
        const similar = topical(q.topic, q.id);
        if (similar.length) {
          const b = document.createElement('button'); b.textContent = t('Similar questions','أسئلة مشابهة');
          b.onclick = () => launch(similar); el.append(b);
        }
      }
    });
    if (scored.length && !s.recorded) {
      history.push({role:s.setup.role,score:parseInt($('repScore').textContent,10),weak:missed});
      write(historyKey,history.slice(-50)); s.recorded = true;
    }
    scrollTo({top:0});
  }
  function init(api){
    actions = api; K = window.K101;
    insert(document.querySelector('.top'), button('theme','◐'));
    const theme = $('theme');
    theme.title = t('Switch light or dark theme','تغيير المظهر الفاتح أو الداكن');
    theme.setAttribute('aria-label',theme.title);
    const saved = read('k101-theme')[0];
    if (['light','dark'].includes(saved)) document.documentElement.dataset.theme = saved;
    theme.onclick = () => {
      const root = document.documentElement;
      const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme:dark)').matches;
      root.dataset.theme = dark ? 'light' : 'dark'; write('k101-theme',[root.dataset.theme]);
      window.K101Board?.pro?.redraw();
    };
    insert($('repBars'), '<div id="stats"></div>', 'beforebegin');
    insert($('again'), button('practiceWeak',weak,'primary') + button('copySummary',''), 'beforebegin');
    welcome(); setup(); session(); markBank();
    new MutationObserver(markBank).observe($('bankList'), {childList:true});
  }
  return {init,coach,replies,t};
})();
