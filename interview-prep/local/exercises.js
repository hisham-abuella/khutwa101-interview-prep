/* Local add-on: practice phases for each question that has them in data/exercises/<topic>.json.
   Phase 1, a diagram: build one from scratch, or find the mistakes in a prebuilt block diagram or plot.
   Phase 2, code: pseudocode, find the bug, fill in the blanks, or code checked by tests.
   Phase 3, for debugging questions, a debugging case: the symptom, then checks picked one at a time
   (each shows its result and costs lab time), then the root cause in the answer. The key shows which
   checks mattered and the path taken; there is no score.
   Prebuilt diagrams load onto the app's whiteboard and starter code into its code pad (window.K101Board);
   tests run with the code pad's own runners. The answer key stays hidden until asked for, or until the
   answer is submitted. window.K101Ex.context(id) gives the AI interviewer the exercises and their keys.
   Loaded by addon.js; reads only same-site files. */
(() => {
  const K = window.K101;
  if (!K) return;
  const $ = id => document.getElementById(id);
  const B = () => window.K101Board;
  const HERE = document.currentScript.src;
  const L = document.documentElement.dataset.lang;
  const STR = {
    en: {title: 'Practice exercises', p1: 'Phase 1 · Diagram', p2: 'Phase 2 · Code',
      build: 'Build it', fix: 'Find the mistakes', pseudocode: 'Pseudocode', bug: 'Find the bug', blanks: 'Fill in the blanks', tests: 'Code with tests',
      openBoard: 'Open the whiteboard', loadBoard: 'Put this diagram on the whiteboard', loadCode: 'Put the starter code in the code pad',
      again: 'Click again to replace what you have', runTests: 'Run tests', running: 'Running…', key: 'Show the answer key', hideKey: 'Hide the answer key',
      solution: 'Reference solution', mistakes: 'The planted mistakes', bugs: 'The planted bugs', points: 'A strong answer covers',
      passed: '{n} of {t} tests passed', noRun: 'This language does not run here. Python runs when the local server starts with --allow-run.',
      plotNote: 'Look at this plot. Write what is wrong in your answer, or mark it on the whiteboard.',
      tryFirst: 'Try it first: the key is shown with your feedback too.', line: 'line',
      noTests: 'The tests did not run. The code stopped first:',
      p3: 'Phase 3 · Debug case', debug: 'Debugging case', dbgHow: 'Pick checks one at a time, as you would in the lab; each takes time. When you know the cause, write in your answer: the root cause, the fix, and how you would confirm it.',
      checks: 'Checks you can make', done: 'What you found', min: '{n} min', total: 'Checks: {n} · {m} min so far', none: 'No checks yet.',
      cause: 'Root cause', fixIt: 'Fix', confirm: 'How to confirm', path: 'Your path: {n} checks, {m} min. You made {k} of the {t} checks that point to the cause{f}.', first: '; the first one at step {i}',
      vkey: 'points to the cause', vuseful: 'rules something out', vwaste: 'low value here', allChecks: 'Every check'},
    ar: {title: 'تمارين تطبيقية', p1: 'المرحلة الأولى · مخطط', p2: 'المرحلة الثانية · برمجة',
      build: 'ارسمه', fix: 'اكتشف الأخطاء', pseudocode: 'شيفرة وصفية', bug: 'اكتشف العلّة', blanks: 'أكمل الفراغات', tests: 'برمجة مع اختبارات',
      openBoard: 'افتح السبورة', loadBoard: 'ضع هذا المخطط على السبورة', loadCode: 'ضع شيفرة البداية في محرر الشيفرة',
      again: 'انقر مرة أخرى لاستبدال ما كتبته', runTests: 'شغّل الاختبارات', running: 'جارٍ التشغيل…', key: 'اعرض الحل', hideKey: 'أخفِ الحل',
      solution: 'الحل المرجعي', mistakes: 'الأخطاء المزروعة', bugs: 'العلل المزروعة', points: 'الإجابة القوية تغطي',
      passed: 'نجح {n} من {t} اختبارات', noRun: 'هذه اللغة لا تعمل هنا. تعمل Python عند تشغيل الخادم المحلي مع ‎--allow-run.',
      plotNote: 'انظر إلى هذا الرسم. اكتب ما الخطأ فيه في إجابتك، أو حدّده على السبورة.',
      tryFirst: 'حاول أولًا: الحل يظهر أيضًا مع التقييم.', line: 'السطر',
      noTests: 'لم تعمل الاختبارات. توقفت الشيفرة قبلها:',
      p3: 'المرحلة الثالثة · حالة تتبّع عطل', debug: 'حالة تتبّع عطل', dbgHow: 'اختر الفحوص واحدًا تلو الآخر كما تفعل في المختبر؛ كل فحص يأخذ وقتًا. حين تعرف السبب اكتب في إجابتك: السبب الجذري، والإصلاح، وكيف تتأكد منه.',
      checks: 'فحوص يمكنك إجراؤها', done: 'ما وجدته', min: '{n} دقيقة', total: '{n} فحوص · {m} دقيقة حتى الآن', none: 'لا فحوص بعد.',
      cause: 'السبب الجذري', fixIt: 'الإصلاح', confirm: 'كيف تتأكد', path: 'مسارك: {n} فحوص، {m} دقيقة. أجريت {k} من {t} فحوص تشير إلى السبب{f}.', first: '؛ أولها في الخطوة {i}',
      vkey: 'يشير إلى السبب', vuseful: 'يستبعد احتمالًا', vwaste: 'قليل الفائدة هنا', allChecks: 'كل الفحوص'},
    eg: {title: 'تمارين عملي', p1: 'المرحلة الأولى · رسمة', p2: 'المرحلة التانية · كود',
      build: 'ارسمها', fix: 'طلّع الغلطات', pseudocode: 'كود وصفي', bug: 'طلّع الـ bug', blanks: 'كمّل الناقص', tests: 'كود باختبارات',
      openBoard: 'افتح السبورة', loadBoard: 'حط الرسمة دي على السبورة', loadCode: 'حط كود البداية في الـ code pad',
      again: 'دوس تاني عشان تستبدل اللي عملته', runTests: 'شغّل الاختبارات', running: 'بيشتغل…', key: 'وريني الحل', hideKey: 'اخفي الحل',
      solution: 'الحل المرجعي', mistakes: 'الغلطات المتحطوطة', bugs: 'الـ bugs المتحطوطة', points: 'الإجابة القوية بتغطي',
      passed: 'نجح {n} من {t} اختبارات', noRun: 'اللغة دي مش بتشتغل هنا. Python بتشتغل لما السيرفر المحلي يشتغل بـ ‎--allow-run.',
      plotNote: 'بص على الرسم ده. اكتب إيه الغلط فيه في إجابتك، أو علّم عليه على السبورة.',
      tryFirst: 'جرّب الأول: الحل بيظهر كمان مع التقييم.', line: 'سطر',
      noTests: 'الاختبارات ما اشتغلتش. الكود وقف قبلها:',
      p3: 'المرحلة التالتة · حالة debug', debug: 'حالة debug', dbgHow: 'اختار الفحوصات واحد واحد زي ما بتعمل في المعمل؛ كل فحص بياخد وقت. لما تعرف السبب اكتب في إجابتك: السبب الأساسي، والحل، وإزاي تتأكد.',
      checks: 'فحوصات تقدر تعملها', done: 'اللي لقيته', min: '{n} دقيقة', total: '{n} فحوصات · {m} دقيقة لحد دلوقتي', none: 'لسه مفيش فحوصات.',
      cause: 'السبب الأساسي', fixIt: 'الحل', confirm: 'إزاي تتأكد', path: 'طريقك: {n} فحوصات، {m} دقيقة. عملت {k} من {t} فحوصات بتشاور على السبب{f}.', first: '؛ أولهم في الخطوة {i}',
      vkey: 'بيشاور على السبب', vuseful: 'بيستبعد احتمال', vwaste: 'فايدته قليلة هنا', allChecks: 'كل الفحوصات'},
  };
  const T = STR[L] || STR.en;
  const tx = (k, v) => ((Object.hasOwn(T, k) ? T[k] : null) ?? (Object.hasOwn(STR.en, k) ? STR.en[k] : k)).replace(/\{(\w+)\}/g, (m, x) => v && x in v ? v[x] : m);
  let EX = window.K101Data?.ex || {};            // filled topic by topic by the loader in local/vary.js
  const st = {};                                // per question (index and id): {tab, key, arm, tests, plot}
  const S = () => { const it = K.S.queue[K.S.idx] || {}; return st[K.S.idx + ':' + it.id] ||= {tab: 'diagram', key: false, arm: null, tests: null, plot: null, picked: [], splot: null}; };

  /* ---------- maths: LaTeX between \( \) or \[ \], typeset with the vendored KaTeX ----------
     Until KaTeX loads (or if it cannot), the LaTeX source shows as it is. */
  const KATEX = new URL('../../vendor/katex-0.19.1/', HERE);
  const MATH = /\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]/g;
  let katexReady = null;
  function loadKatex(){
    if (window.katex) return Promise.resolve(true);
    return katexReady ||= new Promise(res => {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = new URL('katex.min.css', KATEX).href; document.head.append(css);
      const s = document.createElement('script'); s.src = new URL('katex.min.js', KATEX).href;
      s.onload = () => res(true); s.onerror = () => res(false); document.head.append(s);
    });
  }
  function renderIn(root){                       // typeset every \( \) and \[ \] in root's text
    if (!root) return;
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {acceptNode: n =>
      n.parentElement?.closest('pre, code, textarea, .katex, script, style') || !/\\[(\[]/.test(n.nodeValue) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT});
    const nodes = []; for (let n; (n = walk.nextNode());) nodes.push(n);
    if (!nodes.length) return;
    if (!window.katex) { loadKatex().then(ok => ok && renderIn(root)); return; }
    for (const n of nodes) {
      const f = document.createDocumentFragment(), t = n.nodeValue;
      let last = 0;
      for (const m of t.matchAll(MATH)) {
        if (m.index > last) f.append(t.slice(last, m.index));
        const span = document.createElement('span');
        try { window.katex.render(m[1] ?? m[2], span, {throwOnError: false, displayMode: m[2] != null, output: 'htmlAndMathml'}); }
        catch (e) { span.textContent = m[0]; }
        span.className = 'lc-math'; span.dir = 'ltr'; f.append(span);
        last = m.index + m[0].length;
      }
      if (last < t.length) f.append(t.slice(last));
      n.replaceWith(f);
    }
  }
  window.K101Math = {renderIn, load: loadKatex};

  /* ---------- drawing helpers (SVG, no innerHTML from data) ---------- */
  const NS = 'http://www.w3.org/2000/svg';
  const svg = (tag, a = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };
  function diagramSVG(d, label){
    const W = 1600, H = 900, BW = .13 * W, BH = .13 * H;
    // crop to the blocks, so the labels stay readable in the narrow panel
    const xs = d.blocks.map(b => b.x * W), ys = d.blocks.map(b => b.y * H), m = 40;
    const vx = Math.max(0, Math.min(...xs) - BW / 2 - m), vy = Math.max(0, Math.min(...ys) - BH / 2 - m);
    const vw = Math.min(W, Math.max(...xs) + BW / 2 + m) - vx, vh = Math.min(H, Math.max(...ys) + BH / 2 + m) - vy;
    const s = svg('svg', {viewBox: `${vx} ${vy} ${vw} ${vh}`, class: 'lc-ex-svg', role: 'img', 'aria-label': label});
    const defs = svg('defs'), mk = svg('marker', {id: 'lcArrow' + (++diagramSVG.n), viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 9, markerHeight: 9, orient: 'auto-start-reverse'});
    mk.append(svg('path', {d: 'M0,0 L10,5 L0,10 z', class: 'lc-ex-arrow'})); defs.append(mk); s.append(defs);
    const by = Object.fromEntries(d.blocks.map(b => [b.id, b]));
    const round = b => ['×', 'Σ', '+'].includes(b.label);
    const edge = (b, tx2, ty2) => {
      const cx = b.x * W, cy = b.y * H, dx = tx2 - cx, dy = ty2 - cy;
      if (round(b)) { const r = Math.min(BW, BH) / 2, n = Math.hypot(dx, dy) || 1; return [cx + dx / n * r, cy + dy / n * r]; }
      const k = Math.min(Math.abs(BW / 2 / (dx || 1e-9)), Math.abs(BH / 2 / (dy || 1e-9)));
      return [cx + dx * k, cy + dy * k];
    };
    for (const l of d.links) {
      const a = by[l.from], b = by[l.to];
      if (!a || !b) continue;
      const [x1, y1] = edge(a, b.x * W, b.y * H), [x2, y2] = edge(b, a.x * W, a.y * H);
      s.append(svg('line', {x1, y1, x2, y2, class: 'lc-ex-link', 'marker-end': `url(#${mk.id})`}));
    }
    for (const b of d.blocks) {
      const g = svg('g'), cx = b.x * W, cy = b.y * H;
      g.append(round(b) ? svg('circle', {cx, cy, r: Math.min(BW, BH) / 2, class: 'lc-ex-block'})
                        : svg('rect', {x: cx - BW / 2, y: cy - BH / 2, width: BW, height: BH, rx: 14, class: 'lc-ex-block'}));
      const txt = svg('text', {x: cx, y: cy, class: 'lc-ex-label', 'font-size': Math.min(40, BW * 1.7 / Math.max(4, b.label.length))});
      txt.textContent = b.label; g.append(txt); s.append(g);
    }
    return s;
  }
  diagramSVG.n = 0;

  function plotSVG(p){
    const W = 720, H = 380, Lm = 64, R = 18, Tm = p.title ? 34 : 14, Bm = p.xlabel ? 52 : 34;
    const lx = p.xscale === 'log', ly = p.yscale === 'log', fx = v => lx ? (v > 0 ? Math.log10(v) : NaN) : v, fy = v => ly ? (v > 0 ? Math.log10(v) : NaN) : v;
    const ser = p.series.map(s => ({...s, x: s.x.map(fx), y: s.y.map(fy), kind: s.kind || p.kind}));
    const stems = ser.some(s => s.kind === 'stem');
    const xs = ser.flatMap(s => s.x).filter(Number.isFinite), ys = ser.flatMap(s => s.y).filter(Number.isFinite);
    let [x0, x1] = p.xlim ? p.xlim.map(fx) : [Math.min(...xs), Math.max(...xs)];
    let [y0, y1] = p.ylim ? p.ylim.map(fy) : [Math.min(...ys, stems && !ly ? 0 : Infinity), Math.max(...ys, stems && !ly ? 0 : -Infinity)];
    if (!(x1 > x0)) { x0 -= 1; x1 += 1; } if (!(y1 > y0)) { y0 -= 1; y1 += 1; }
    if (!p.ylim) { const d = (y1 - y0) * .06; y0 -= d; y1 += d; }
    const X = x => Lm + (x - x0) / (x1 - x0) * (W - Lm - R), Y = y => Tm + (1 - (y - y0) / (y1 - y0)) * (H - Tm - Bm);
    const nice = (a, b) => { const s0 = Math.pow(10, Math.floor(Math.log10((b - a) / 5))), m = [1, 2, 5, 10].find(k => (b - a) / (s0 * k) <= 6) * s0, o = []; for (let v = Math.ceil(a / m) * m; v <= b + 1e-9 * m; v += m) o.push(+v.toPrecision(12)); return o; };
    const f0 = v => Math.abs(v) >= 1e4 || (Math.abs(v) < 1e-3 && v) ? v.toExponential(1) : String(+v.toPrecision(4));
    const s = svg('svg', {viewBox: `0 0 ${W} ${H}`, class: 'lc-ex-plot', role: 'img', 'aria-label': p.title || 'Plot'});
    s.append(svg('rect', {x: 0, y: 0, width: W, height: H, fill: '#fff'}));
    const text = (x, y, str, a = {}) => { const e = svg('text', {x, y, ...a}); e.textContent = str; s.append(e); };
    for (const v of nice(x0, x1)) { s.append(svg('line', {x1: X(v), y1: Tm, x2: X(v), y2: H - Bm, class: 'lc-ex-grid'})); text(X(v), H - Bm + 16, (lx ? '1e' : '') + f0(v), {'text-anchor': 'middle', class: 'lc-ex-tick'}); }
    for (const v of nice(y0, y1)) { s.append(svg('line', {x1: Lm, y1: Y(v), x2: W - R, y2: Y(v), class: 'lc-ex-grid'})); text(Lm - 6, Y(v) + 4, (ly ? '1e' : '') + f0(v), {'text-anchor': 'end', class: 'lc-ex-tick'}); }
    s.append(svg('rect', {x: Lm, y: Tm, width: W - Lm - R, height: H - Tm - Bm, fill: 'none', stroke: '#888'}));
    const COL = {b: '#2563eb', r: '#c0392b', g: '#2f8f5b', k: '#0f1b2d', m: '#9b3fb5', c: '#0e8fa3', y: '#a86f10'}, AUTO = ['#2563eb', '#c0392b', '#2f8f5b', '#a86f10', '#9b3fb5'];
    const clip = svg('clipPath', {id: 'lcClip' + (++plotSVG.n)}); clip.append(svg('rect', {x: Lm, y: Tm, width: W - Lm - R, height: H - Tm - Bm})); s.append(clip);
    const g = svg('g', {'clip-path': `url(#${clip.id})`}); s.append(g);
    ser.forEach((q, i) => {
      const col = COL[(q.style || '').match(/[brgkmcy]/)?.[0]] || AUTO[i % AUTO.length];
      const dash = /--/.test(q.style) ? '7 5' : /:/.test(q.style) ? '2 4' : /-\./.test(q.style) ? '8 4 2 4' : '';
      const marks = /[o*x+.s]/.test((q.style || '').replace(/-\./, '')) && !/-/.test(q.style || '');
      if (q.kind === 'stem') q.x.forEach((x, k) => { if (!Number.isFinite(q.y[k])) return; g.append(svg('line', {x1: X(x), y1: Y(0), x2: X(x), y2: Y(q.y[k]), stroke: col, 'stroke-width': 2})); g.append(svg('circle', {cx: X(x), cy: Y(q.y[k]), r: 3.5, fill: 'none', stroke: col, 'stroke-width': 2})); });
      else if (marks || q.kind === 'scatter') q.x.forEach((x, k) => { if (Number.isFinite(q.y[k])) g.append(svg('circle', {cx: X(x), cy: Y(q.y[k]), r: 3, fill: col})); });
      else {
        let d = '', up = false;
        q.x.forEach((x, k) => { const y = q.y[k]; if (!Number.isFinite(y) || !Number.isFinite(x)) { up = false; return; } d += (up ? 'L' : 'M') + X(x).toFixed(1) + ',' + Y(y).toFixed(1); up = true; });
        g.append(svg('path', {d, fill: 'none', stroke: col, 'stroke-width': 2, 'stroke-dasharray': dash}));
      }
    });
    const named = ser.map((q, i) => [q, i]).filter(([q]) => q.label);
    named.forEach(([q, i], k) => {
      const col = COL[(q.style || '').match(/[brgkmcy]/)?.[0]] || AUTO[i % AUTO.length];
      s.append(svg('line', {x1: W - R - 200, y1: Tm + 16 + k * 18, x2: W - R - 178, y2: Tm + 16 + k * 18, stroke: col, 'stroke-width': 2}));
      text(W - R - 172, Tm + 20 + k * 18, q.label, {class: 'lc-ex-tick'});
    });
    if (p.title) text((Lm + W - R) / 2, 22, p.title, {'text-anchor': 'middle', class: 'lc-ex-title'});
    if (p.xlabel) text((Lm + W - R) / 2, H - 12, p.xlabel, {'text-anchor': 'middle', class: 'lc-ex-tick'});
    if (p.ylabel) text(14, (Tm + H - Bm) / 2, p.ylabel, {'text-anchor': 'middle', class: 'lc-ex-tick', transform: `rotate(-90 14 ${(Tm + H - Bm) / 2})`});
    return s;
  }
  plotSVG.n = 0;

  // The built-in Octave subset, for drawing a prebuilt plot (the code pad's own runner may be real Octave)
  function octavePlots(code){
    return new Promise(res => {
      let w;
      try { w = new Worker(new URL('../mlite-worker.js', HERE)); } catch (e) { return res([]); }
      const done = r => { clearTimeout(timer); w.terminate(); res(r); };
      const timer = setTimeout(() => done([]), 5000);
      w.onmessage = e => done((e.data && e.data.plots) || []);
      w.onerror = e => { e.preventDefault(); done([]); };
      w.postMessage({code});
    });
  }

  /* ---------- the panel ---------- */
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const btn = (label, fn, cls = '') => { const b = el('button', cls, label); b.type = 'button'; b.addEventListener('click', fn); return b; };
  // A question asked with other numbers (local/vary.js) brings its own version of the exercises
  const get = id => { const x = EX[id]; const v = window.K101Vary?.exercise(id); if (!x || !v) return x;
    return {...x, diagram: v.diagram ? {...x.diagram, ...v.diagram} : x.diagram, code: v.code ? {...x.code, ...v.code} : x.code, scenario: v.scenario || x.scenario}; };
  const cur = () => { const it = K.S.queue[K.S.idx]; return it && it.kind === 'bank' ? get(it.id) : null; };

  function hasWork(kind){
    const w = B()?.work();
    if (!w) return false;
    return kind === 'board' ? (w.blocks.length > 0 || w.strokes.some(x => !x.erase)) : !!w.code.trim();
  }
  function armOrDo(kind, fn){                    // replacing their own work takes a second click
    const s = S();
    if (hasWork(kind) && s.arm !== kind) { s.arm = kind; render(); return; }
    s.arm = null; fn(); render();
  }
  function loadBoard(d){
    const w = B().work();
    w.strokes = [];
    w.blocks = d.blocks.map(b => ({id: 'x' + b.id, label: b.label, x: b.x, y: b.y}));
    w.links = d.links.map((l, i) => ({id: 'xl' + i, from: 'x' + l.from, to: 'x' + l.to}));
    B().tab('board');
  }
  function loadCode(c){
    const src = $('wbSrc'), lang = $('wbLang');
    if (!src || !lang) return;
    if ([...lang.options].some(o => o.value === c.lang)) { lang.value = c.lang; lang.dispatchEvent(new Event('change')); }
    src.value = c.starter; src.dispatchEvent(new Event('input'));
    B().tab('code');
  }
  async function runTests(c){
    const s = S(), run = B()?.runners?.[c.lang];
    if (!run) { s.tests = {note: tx('noRun')}; return render(); }
    s.tests = {busy: true}; render();
    let out = '';
    try { const r = await run(($('wbSrc')?.value || '') + '\n' + c.tests); out = typeof r === 'string' ? r : (r.out || ''); }
    catch (e) { out = 'Error: ' + e.message; }
    const lines = out.split('\n').filter(l => /^(PASS|FAIL) /.test(l));
    s.tests = {lines, extra: lines.length ? '' : out.trim().slice(0, 600)};
    render();
  }

  function keyBlock(part, x){
    const box = el('div', 'lc-ex-key');
    if (part === 'diagram') {
      if (x.mistakes?.length) {
        box.append(el('h4', '', tx('mistakes')));
        const ul = el('ul'); for (const m of x.mistakes) { const li = el('li'); li.append(el('b', '', m.what + ' '), el('span', '', m.why + ' '), el('i', '', '→ ' + m.fix)); ul.append(li); } box.append(ul);
      }
      if (x.solution?.blocks?.length) { box.append(el('h4', '', tx('solution')), diagramSVG(x.solution, tx('solution'))); }
    } else {
      if (x.bugs?.length) {
        box.append(el('h4', '', tx('bugs')));
        const ul = el('ul'); for (const b of x.bugs) { const li = el('li'); li.append(el('b', '', `${tx('line')} ${b.line}: `), el('span', '', b.what + ' '), el('i', '', '→ ' + b.fix)); ul.append(li); } box.append(ul);
      }
      box.append(el('h4', '', tx('solution')));
      const pre = el('pre', 'lc-ex-code', x.solution); pre.dir = 'ltr'; box.append(pre);
    }
    if (x.points?.length) { box.append(el('h4', '', tx('points'))); const ul = el('ul'); for (const p of x.points) ul.append(el('li', '', p)); box.append(ul); }
    box.querySelectorAll('li, span, i, b').forEach(n => n.dir = 'auto');
    return box;
  }

  async function render(){
    const card = $('answerCard'), anchor = $('qSrc');
    let p = $('lcEx');
    const x = cur(), ph = K.S.phase;
    if (!x || !['ask', 'think', 'fb'].includes(ph) || !B()) { if (p) p.hidden = true; return; }
    if (!p) { p = el('section', 'lc-ex'); p.id = 'lcEx'; p.setAttribute('aria-label', tx('title')); (anchor || card.firstChild).after(p); }
    p.hidden = false;
    const s = S();
    if (ph === 'fb') s.key = true;
    p.replaceChildren();
    const head = el('div', 'lc-ex-head');
    head.append(el('h3', '', tx('title')));
    const tabs = el('div', 'lc-ex-tabs'); tabs.setAttribute('role', 'tablist');
    if (s.tab === 'debug' && !x.scenario) s.tab = 'diagram';
    for (const [k, lab] of [['diagram', tx('p1')], ['code', tx('p2')], ...(x.scenario ? [['debug', tx('p3')]] : [])]) {
      const b = btn(lab, () => { s.tab = k; s.arm = null; render(); });
      b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(s.tab === k)); b.setAttribute('aria-controls', 'lcExBody');
      tabs.append(b);
    }
    head.append(tabs); p.append(head);
    const body = el('div', 'lc-ex-body'); body.id = 'lcExBody'; body.setAttribute('role', 'tabpanel'); p.append(body);
    const part = s.tab, ex = part === 'debug' ? x.scenario : x[part];
    if (part === 'debug') { debugCase(body, ex, s, ph === 'fb'); renderIn(body); return; }
    body.append(el('span', 'lc-ex-mode', tx(ex.mode)));
    const task = el('p', 'lc-ex-task', ex.task); task.dir = 'ltr'; task.lang = 'en'; body.append(task);
    const row = el('div', 'lc-ex-row');
    const locked = ph === 'fb';
    if (part === 'diagram') {
      if (ex.kind === 'plot' && ex.plot_octave) {
        const fig = el('div', 'lc-ex-fig');
        if (!s.plot) { s.plot = 'busy'; octavePlots(ex.plot_octave).then(ps => { s.plot = ps; render(); }); }
        if (Array.isArray(s.plot)) for (const pl of s.plot.filter(q => q.series?.length)) fig.append(plotSVG(pl));
        body.append(fig, el('p', 'lc-ex-note', tx('plotNote')));
        if (!locked) row.append(btn(tx('openBoard'), () => B().tab('board')));
      } else if (ex.mode === 'fix' && ex.given) {
        body.append(diagramSVG(ex.given, ex.task));
        if (!locked) row.append(btn(s.arm === 'board' ? tx('again') : tx('loadBoard'), () => armOrDo('board', () => loadBoard(ex.given)), 'primary-ish'));
      } else if (!locked) row.append(btn(tx('openBoard'), () => B().tab('board'), 'primary-ish'));
    } else {
      if (!locked) row.append(btn(s.arm === 'code' ? tx('again') : tx('loadCode'), () => armOrDo('code', () => loadCode(ex)), 'primary-ish'));
      if (ex.mode === 'tests' && ex.tests) row.append(btn(s.tests?.busy ? tx('running') : tx('runTests'), () => runTests(ex)));
    }
    row.append(btn(s.key ? tx('hideKey') : tx('key'), () => { s.key = !s.key; render(); }, 'ghost'));
    body.append(row);
    if (part === 'code' && s.tests && !s.tests.busy) {
      const r = el('div', 'lc-ex-tests'); r.setAttribute('aria-live', 'polite');
      if (s.tests.note) r.append(el('p', 'lc-ex-note', s.tests.note));
      else if (!s.tests.lines.length) {
        r.append(el('p', 'lc-ex-bad', tx('noTests')));
        if (s.tests.extra) { const pre = el('pre', 'lc-ex-code', s.tests.extra); pre.dir = 'ltr'; r.append(pre); }
      } else {
        const pass = s.tests.lines.filter(l => l.startsWith('PASS')).length;
        r.append(el('p', pass === s.tests.lines.length && pass ? 'lc-ex-ok' : 'lc-ex-bad', tx('passed', {n: pass, t: s.tests.lines.length})));
        const ul = el('ul'); for (const l of s.tests.lines) ul.append(el('li', l.startsWith('PASS') ? 'pass' : 'fail', (l.startsWith('PASS') ? '✓ ' : '✗ ') + l.slice(5))); r.append(ul);
        if (s.tests.extra) { const pre = el('pre', 'lc-ex-code', s.tests.extra); pre.dir = 'ltr'; r.append(pre); }
      }
      body.append(r);
    }
    if (s.key) body.append(keyBlock(part, ex));
    else body.append(el('p', 'lc-ex-fine', tx('tryFirst')));
    renderIn(body);
  }

  // Phase 3: the debugging case. Checks are listed in a fixed shuffled order (so the key ones are not first)
  const order = (sc, id) => { let h = 0; for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return sc.checks.map((_, i) => i).sort((a, b) => ((a * 2654435761 ^ h) >>> 0) % 997 - ((b * 2654435761 ^ h) >>> 0) % 997); };
  function debugCase(body, sc, s, locked){
    const id = K.S.queue[K.S.idx].id, ks = sc.checks;
    body.append(el('span', 'lc-ex-mode', tx('debug')));
    const setup = el('p', 'lc-ex-task', sc.setup); setup.dir = 'ltr'; setup.lang = 'en'; body.append(setup);
    if (sc.plot_octave) {
      const fig = el('div', 'lc-ex-fig');
      if (!s.splot) { s.splot = 'busy'; octavePlots(sc.plot_octave).then(ps => { s.splot = ps; render(); }); }
      if (Array.isArray(s.splot)) for (const pl of s.splot.filter(q => q.series?.length)) fig.append(plotSVG(pl));
      body.append(fig);
    }
    body.append(el('p', 'lc-ex-note', tx('dbgHow')));
    const mins = s.picked.reduce((t, i) => t + (ks[i]?.minutes || 0), 0);
    const log = el('div', 'lc-dbg-log'); log.setAttribute('aria-live', 'polite');
    log.append(el('h4', '', tx('done')), el('p', 'lc-ex-fine', s.picked.length ? tx('total', {n: s.picked.length, m: mins}) : tx('none')));
    const ol = el('ol');
    for (const i of s.picked) { const c = ks[i]; if (!c) continue; const li = el('li');
      const q = el('b', '', c.ask), r = el('span', '', c.result); q.dir = r.dir = 'ltr'; li.append(q, el('small', '', ' · ' + tx('min', {n: c.minutes})), r); ol.append(li); }
    if (s.picked.length) log.append(ol);
    if (!locked && s.picked.length < ks.length) {
      const pick = el('div', 'lc-dbg-pick'); pick.append(el('h4', '', tx('checks')));
      for (const i of order(sc, id)) { if (s.picked.includes(i)) continue; const c = ks[i];
        const b = btn('', () => { s.picked.push(i); render(); }, 'lc-dbg-btn'); const a = el('span', '', c.ask); a.dir = 'ltr';
        b.append(a, el('small', '', tx('min', {n: c.minutes}))); pick.append(b); }
      body.append(pick);
    }
    body.append(log);
    const row = el('div', 'lc-ex-row'); row.append(btn(s.key ? tx('hideKey') : tx('key'), () => { s.key = !s.key; render(); }, 'ghost')); body.append(row);
    if (!s.key) { body.append(el('p', 'lc-ex-fine', tx('tryFirst'))); return; }
    const box = el('div', 'lc-ex-key');
    const keys = ks.map((c, i) => c.value === 'key' ? i : -1).filter(i => i >= 0), made = keys.filter(i => s.picked.includes(i));
    const firstAt = s.picked.findIndex(i => ks[i]?.value === 'key');
    if (s.picked.length) box.append(el('p', '', tx('path', {n: s.picked.length, m: mins, k: made.length, t: keys.length, f: firstAt >= 0 ? tx('first', {i: firstAt + 1}) : ''})));
    for (const [h, t] of [['cause', sc.root_cause], ['fixIt', sc.fix], ['confirm', sc.confirm]]) { box.append(el('h4', '', tx(h))); const p = el('p', '', t); p.dir = 'ltr'; box.append(p); }
    box.append(el('h4', '', tx('allChecks')));
    const ul = el('ul');
    for (const c of ks) { const li = el('li', 'lc-dbg-' + c.value); const a = el('b', '', c.ask + ' '), n = el('span', '', c.note); a.dir = n.dir = 'ltr';
      li.append(a, el('em', '', '(' + tx('v' + c.value) + ') '), n); ul.append(li); }
    box.append(ul);
    if (sc.points?.length) { box.append(el('h4', '', tx('points'))); const u = el('ul'); for (const p of sc.points) { const li = el('li', '', p); li.dir = 'auto'; u.append(li); } box.append(u); }
    body.append(box);
  }

  // For the AI interviewer: what the candidate was given, and the key to judge it by
  window.K101Ex = {
    context(id){
      const x = get(id);
      if (!x) return null;
      const d = x.diagram, c = x.code;
      const dtext = g => g ? g.blocks.map(b => b.label).join(', ') + ' | ' + g.links.map(l => `${(g.blocks.find(b => b.id === l.from) || {}).label} -> ${(g.blocks.find(b => b.id === l.to) || {}).label}`).join('; ') : '';
      return {
        diagram: {mode: d.mode, kind: d.kind, task: d.task, given: dtext(d.given), plot_octave: d.plot_octave || '',
                  solution: dtext(d.solution), mistakes: d.mistakes || [], points: d.points || []},
        code: {mode: c.mode, lang: c.lang, task: c.task, starter: c.starter, solution: c.solution, bugs: c.bugs || [], points: c.points || []},
        ...(x.scenario ? {scenario: {setup: x.scenario.setup, root_cause: x.scenario.root_cause, fix: x.scenario.fix, confirm: x.scenario.confirm, points: x.scenario.points || [],
          checks: x.scenario.checks.map(k => ({ask: k.ask, value: k.value, note: k.note})),
          picked_in_order: (st[K.S.idx + ':' + id]?.picked || []).map(i => x.scenario.checks[i]?.ask).filter(Boolean)}} : {}),
      };
    },
  };

  (async () => {
    if (!window.K101Data || !(await window.K101Data.index)) return;   // no exercises here (as on the website): nothing to add
    window.K101Data.onLoad(() => setTimeout(render, 0));
    for (const k of Object.keys(st)) delete st[k];
    document.addEventListener('k101:phase', e => { if (e.detail.phase === 'setup') for (const k of Object.keys(st)) delete st[k]; setTimeout(render, 0); });
    for (let n = 0; !B() && n < 200; n++) await new Promise(r => setTimeout(r, 50));
    render();
  })();
})();
