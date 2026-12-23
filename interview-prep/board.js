/* Interview Prep: a whiteboard and a code pad beside every answer, like a real technical interview.
   Each question keeps its own drawing and code. Runs entirely in this tab: nothing is sent anywhere.
   JavaScript runs in a throwaway Worker (5 s limit); other languages are for writing, not running here.
   The finished interview can be saved as a PDF (the browser's own print to PDF: questions, answers,
   drawings, code, points and any add-on's notes), and any drawing as a PNG.
   Uses only the app's read-only hooks (window.K101, the 'k101:phase' event) and exposes
   window.K101Board = {png(i), work(i), tab(name), onChange(fn), runners, notes} for add-ons. */
(() => {
  const MARK = new URL('../assets/brand/mark.svg', document.currentScript.src).href;
  const K = window.K101;
  if (!K) return;
  const $ = id => document.getElementById(id);
  const tr = (s, v) => K.tr(s, v);
  const W = {}, subs = [];
  // Common blocks of a radio / DSP chain ('×' mixer and 'Σ' adder are drawn round)
  const BLOCKS = ['Antenna', 'LNA', 'PA', '×', 'Σ', 'LO', 'BPF', 'LPF', 'HPF', 'ADC', 'DAC', 'AGC', 'Sync', 'CFO', 'FFT', 'IFFT', 'Add CP', 'Remove CP', 'Channel est.', 'Equalizer', 'Demapper', 'Mapper', 'Decoder', 'Encoder', 'Interleaver', 'PLL', 'NCO', 'Decimate ↓M', 'Interpolate ↑L', 'FIR', 'Channel', 'Noise'];
  const work = (i = K.S.idx) => W[i] ||= {strokes: [], blocks: [], links: [], code: '', lang: 'python', out: ''};
  const drawn = w => w.strokes.some(x => !x.erase) || w.blocks.length > 0;
  const changed = () => { attached(); for (const f of subs) try { f(K.S.idx); } catch (e) {} };
  const el = (tag, attrs, html) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.innerHTML = html; return e; };

  function build(){
    const ans = $('answer');
    const tabs = el('div', {class: 'wb-tabs', role: 'tablist', 'aria-label': tr('Answer tools')},
      `<button type="button" role="tab" data-tab="text" aria-selected="true">${tr('Answer')}</button><button type="button" role="tab" data-tab="board" aria-selected="false">${tr('Whiteboard')}</button><button type="button" role="tab" data-tab="code" aria-selected="false">${tr('Code')}</button><span class="wb-attached" id="wbAttached"></span>`);
    const pens = [['#0f1b2d', tr('Ink')], ['#a86f10', tr('Amber')], ['#c0392b', tr('Red')], ['#2563eb', tr('Blue')]];
    const board = el('div', {class: 'wb-board', id: 'wbBoard', hidden: ''},
      `<div class="wb-bar"><span class="wb-pens">${pens.map(([c, n], i) => `<button type="button" class="wb-pen" data-c="${c}" aria-label="${K.esc(n)}" aria-pressed="${!i}" style="--c:${c}"></button>`).join('')}</span>
       <select id="wbSize" aria-label="${K.esc(tr('Pen size'))}"><option value="2">${tr('Fine')}</option><option value="4" selected>${tr('Medium')}</option><option value="9">${tr('Thick')}</option></select>
       <button type="button" id="wbErase" class="wb-mode" data-mode="erase" aria-pressed="false">${tr('Eraser')}</button></div>
       <div class="wb-bar"><select id="wbAdd" aria-label="${K.esc(tr('Add a block'))}"><option value="">${tr('+ Add block')}</option>${BLOCKS.map(b => `<option value="${K.esc(b)}">${K.esc(b)}</option>`).join('')}<option value="?">${tr('Your own label…')}</option></select>
       <button type="button" class="wb-mode" data-mode="move" aria-pressed="false" title="${K.esc(tr('Drag blocks; double-click one to rename it'))}">${tr('Move')}</button>
       <button type="button" class="wb-mode" data-mode="connect" aria-pressed="false" title="${K.esc(tr('Click a block, then the block it feeds'))}">${tr('Connect')}</button>
       <button type="button" id="wbDel" disabled>${tr('Delete')}</button>
       <button type="button" id="wbUndo">${tr('Undo')}</button><button type="button" id="wbClear">${tr('Clear')}</button><button type="button" id="wbSave">${tr('Save image')}</button>
       <label class="check wb-grid"><input type="checkbox" id="wbGrid" checked> ${tr('Grid')}</label></div>
       <div class="wb-stage"><canvas id="wbCanvas" aria-label="${K.esc(tr('Whiteboard: draw with the mouse, a pen or a finger'))}"></canvas><input id="wbLabel" class="wb-label" hidden aria-label="${K.esc(tr('Block label'))}" maxlength="24"></div>
       <p class="wb-note" id="wbNote">${tr('Add blocks and connect them, or draw freehand. A new block is fed by the one picked before it.')}</p>`);
    const code = el('div', {class: 'wb-code', id: 'wbCode', hidden: ''},
      `<div class="wb-bar"><select id="wbLang" aria-label="${K.esc(tr('Language'))}"><option value="python">Python</option><option value="javascript">JavaScript</option><option value="octave">Octave</option><option value="c">C / C++</option><option value="verilog">Verilog / VHDL</option><option value="text">${tr('Pseudocode')}</option></select>
       <button type="button" id="wbRun">${tr('Run')}</button><span class="wb-runnote" id="wbRunNote"></span></div>
       <textarea id="wbSrc" rows="12" spellcheck="false" dir="ltr" lang="en" aria-label="${K.esc(tr('Code'))}" placeholder="# ${K.esc(tr('Write code as you would in the interview. Tab indents.'))}"></textarea>
       <pre class="wb-out" id="wbOut" dir="ltr" hidden></pre><div class="wb-plots" id="wbPlots"></div>`);
    ans.before(tabs); ans.after(code); ans.after(board);
    tabs.addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) tab(b.dataset.tab); });
    pad.init();
    $('wbSrc').addEventListener('keydown', e => {
      if (e.key !== 'Tab' || e.shiftKey) return;
      e.preventDefault(); const t = e.target; t.setRangeText('    ', t.selectionStart, t.selectionEnd, 'end'); work().code = t.value; changed();
    });
    $('wbSrc').addEventListener('input', () => { work().code = $('wbSrc').value; K.S.typedAt = Date.now(); changed(); });
    $('wbLang').addEventListener('change', () => { work().lang = $('wbLang').value; runState(); });
    $('wbRun').addEventListener('click', run);
    runState();
  }
  function tab(name){
    for (const b of document.querySelectorAll('.wb-tabs [data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === name));
    $('answer').hidden = name !== 'text'; $('wbBoard').hidden = name !== 'board'; $('wbCode').hidden = name !== 'code';
    if (name === 'board') pad.fit();
  }
  function attached(){
    const w = work(), parts = [drawn(w) && tr('whiteboard'), w.code.trim() && tr('code')].filter(Boolean);
    $('wbAttached').textContent = parts.length ? tr('Also: your {what}', {what: parts.join(' + ')}) : '';
  }
  // Runners an add-on can register: K101Board.runners.python = async code => 'output'
  const runners = {javascript: runJS};
  function runState(){
    const lang = $('wbLang').value, can = !!runners[lang];
    $('wbRun').disabled = !can;
    $('wbRunNote').textContent = lang === 'javascript' ? tr('Runs in this browser, 5 s limit.') : can ? tr('Runs on this computer.') : tr('Write it here; it does not run in the browser.');
  }
  async function run(){
    const w = work(), lang = $('wbLang').value, out = $('wbOut');
    out.hidden = false; out.textContent = tr('Running…'); $('wbRun').disabled = true;
    w.plots = [];
    try { const r = await runners[lang]($('wbSrc').value); if (typeof r === 'string') w.out = r.slice(0, 200000); else { w.out = String(r?.out || '').slice(0, 200000); w.plots = safePlots(r?.plots); } }
    catch (e) { w.out = tr('Could not run:') + ' ' + e.message; }
    out.textContent = w.out || (w.plots.length ? '' : tr('(no output)')); out.hidden = !out.textContent; drawPlots(w); runState(); changed();
  }
  function runJS(src){                                   // the code is the worker's own script: no eval
    return new Promise(res => {
      // no network or storage for code from the pad: remove those calls from every level before it runs
      const cut = "(function(g){const gp=Object.getPrototypeOf;for(const n of ['fetch','XMLHttpRequest','WebSocket','WebSocketStream','EventSource','WebTransport','importScripts','Worker','SharedWorker','indexedDB','caches','BroadcastChannel','RTCPeerConnection','navigator','webkitRequestFileSystem','webkitResolveLocalFileSystemURL','Notification'])for(let o=g;o;o=gp(o))try{delete o[n]}catch(e){}}).call(this,this);\n";
      const pre = cut + "const __o=[];const __f=(...a)=>a.map(x=>typeof x==='string'?x:JSON.stringify(x)).join(' ');console.log=(...a)=>__o.push(__f(...a));console.error=console.warn=(...a)=>__o.push('! '+__f(...a));try{\n";
      const post = "\n}catch(e){__o.push('Error: '+e.message)}postMessage(__o.join('\\n'));";
      const u = URL.createObjectURL(new Blob([pre + src + post], {type: 'text/javascript'}));
      const w = new Worker(u), done = t => { clearTimeout(timer); w.terminate(); URL.revokeObjectURL(u); res(t); };
      const timer = setTimeout(() => done(tr('Stopped after 5 seconds.')), 5000);
      w.onmessage = e => done(typeof e.data === 'string' && e.data ? e.data.slice(0, 200000) : tr('(no output)'));
      w.onerror = e => { e.preventDefault(); done('Error: ' + e.message); };
    });
  }
  // Octave: a subset of the language, interpreted in a Worker (mlite-worker.js, no eval); plots come back as data
  const OCTAVE = new URL('mlite-worker.js', document.currentScript.src).href;
  function runOctave(src){
    return new Promise(res => {
      const w = new Worker(OCTAVE), done = r => { clearTimeout(timer); w.terminate(); res(r); };
      const timer = setTimeout(() => done({out: tr('Stopped after 5 seconds.')}), 5000);
      w.onmessage = e => { const d = e.data || {}; done({out: [d.out, d.error].filter(Boolean).join(d.out && !d.out.endsWith('\n') ? '\n' : ''), plots: d.plots || []}); };
      w.onerror = e => { e.preventDefault(); done({out: 'Error: ' + e.message}); };
      w.postMessage({code: src});
    });
  }
  runners.octave = runOctave;
  const COLORS = {b: '#2563eb', r: '#c0392b', g: '#2f8f5b', k: '#0f1b2d', m: '#9b3fb5', c: '#0e8fa3', y: '#a86f10'}, AUTO = ['#2563eb', '#c0392b', '#2f8f5b', '#a86f10', '#9b3fb5'];
  // plots come from code in the pad: keep only well-formed ones, within limits (12 figures, 40 series, 20,000 points)
  function safePlots(list){
    const str = v => typeof v === 'string' ? v.slice(0, 200) : undefined, num = v => Number.isFinite(v) ? v : NaN;
    const arr = v => Array.isArray(v) ? v.slice(0, 20000).map(num) : [];
    const lim = v => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) ? v.slice() : undefined;
    return (Array.isArray(list) ? list : []).slice(0, 12).filter(p => p && typeof p === 'object').map(p => ({
      title: str(p.title), xlabel: str(p.xlabel), ylabel: str(p.ylabel), kind: str(p.kind), xlim: lim(p.xlim), ylim: lim(p.ylim),
      xscale: p.xscale === 'log' ? 'log' : undefined, yscale: p.yscale === 'log' ? 'log' : undefined, grid: !!p.grid,
      series: (Array.isArray(p.series) ? p.series : []).slice(0, 40).filter(x => x && typeof x === 'object')
        .map(x => ({x: arr(x.x), y: arr(x.y), kind: str(x.kind), color: str(x.color), style: str(x.style), label: str(x.label), width: Number.isFinite(x.width) ? Math.min(Math.max(x.width, .5), 8) : undefined}))}));
  }
  const lo = a => { let m = Infinity; for (const v of a) if (v < m) m = v; return m; }, hi = a => { let m = -Infinity; for (const v of a) if (v > m) m = v; return m; };
  function plotPNG(p, W = 720, H = 380){                 // one figure on a canvas: axes, ticks, series, labels
    const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    const L = 64, R = 18, T = p.title ? 34 : 14, B = p.xlabel ? 52 : 34;
    const lx = p.xscale === 'log', ly = p.yscale === 'log', tx = v => lx ? (v > 0 ? Math.log10(v) : NaN) : v, ty = v => ly ? (v > 0 ? Math.log10(v) : NaN) : v;
    p = {...p, series: p.series.map(s => ({...s, x: s.x.map(tx), y: s.y.map(ty), kind: s.kind || p.kind}))};
    const stems = p.series.some(s => s.kind === 'stem');
    const xs = p.series.flatMap(s => s.x).filter(Number.isFinite), ys = p.series.flatMap(s => s.y).filter(Number.isFinite);
    let [x0, x1] = [lo(xs), hi(xs)], [y0, y1] = [Math.min(lo(ys), stems && !ly ? 0 : Infinity), Math.max(hi(ys), stems && !ly ? 0 : -Infinity)];
    if (p.xlim) [x0, x1] = p.xlim.map(tx); if (p.ylim) [y0, y1] = p.ylim.map(ty);
    if (!(x1 > x0)) { x0 -= 1; x1 += 1; } if (!(y1 > y0)) { y0 -= 1; y1 += 1; }
    if (!p.ylim) { const pad = (y1 - y0) * .06; y0 -= pad; y1 += pad; }
    if (stems && !p.xlim) { const px = (x1 - x0) * .04; x0 -= px; x1 += px; }
    const X = x => L + (x - x0) / (x1 - x0) * (W - L - R), Y = y => T + (1 - (y - y0) / (y1 - y0)) * (H - T - B);
    const nice = (a, b) => { const st = Math.pow(10, Math.floor(Math.log10((b - a) / 5))), m = [1, 2, 5, 10].find(k => (b - a) / (st * k) <= 6) * st, o = []; for (let v = Math.ceil(a / m) * m; v <= b + 1e-9 * m; v += m) o.push(+v.toPrecision(12)); return o; };
    const fmt0 = v => Math.abs(v) >= 1e4 || (Math.abs(v) < 1e-3 && v) ? v.toExponential(1) : String(+v.toPrecision(4)), fmtX = v => lx ? '1e' + fmt0(v) : fmt0(v), fmtY = v => ly ? '1e' + fmt0(v) : fmt0(v);
    g.font = '12px system-ui,sans-serif'; g.fillStyle = '#555'; g.strokeStyle = '#e4e1da'; g.lineWidth = 1;
    g.textAlign = 'center'; for (const v of nice(x0, x1)) { g.beginPath(); g.moveTo(X(v), T); g.lineTo(X(v), H - B); g.stroke(); g.fillText(fmtX(v), X(v), H - B + 16); }
    g.textAlign = 'right'; for (const v of nice(y0, y1)) { g.beginPath(); g.moveTo(L, Y(v)); g.lineTo(W - R, Y(v)); g.stroke(); g.fillText(fmtY(v), L - 6, Y(v) + 4); }
    g.strokeStyle = '#888'; g.strokeRect(L, T, W - L - R, H - T - B);
    p.series.forEach((s, i) => {
      const col = COLORS[(s.style || '').match(/[brgkmcy]/)?.[0]] || AUTO[i % AUTO.length], dash = /--/.test(s.style) ? [7, 5] : /:/.test(s.style) ? [2, 4] : /-\./.test(s.style) ? [8, 4, 2, 4] : [];
      g.strokeStyle = g.fillStyle = col; g.lineWidth = 2; g.setLineDash(dash);
      const marks = /[o*x+.s]/.test((s.style || '').replace(/-\./, '')) && !/-/.test(s.style || '');
      g.save(); g.beginPath(); g.rect(L, T, W - L - R, H - T - B); g.clip();
      if (s.kind === 'stem') { g.setLineDash([]); s.x.forEach((x, k) => { if (!Number.isFinite(s.y[k])) return; g.beginPath(); g.moveTo(X(x), Y(0)); g.lineTo(X(x), Y(s.y[k])); g.stroke(); g.beginPath(); g.arc(X(x), Y(s.y[k]), 3.5, 0, 7); g.stroke(); }); }
      else if (marks) s.x.forEach((x, k) => { if (Number.isFinite(s.y[k])) { g.beginPath(); g.arc(X(x), Y(s.y[k]), 3, 0, 7); g.fill(); } });
      else { g.beginPath(); let up = false; s.x.forEach((x, k) => { const y = s.y[k]; if (!Number.isFinite(y)) { up = false; return; } up ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)); up = true; }); g.stroke(); }
      g.setLineDash([]); g.restore();
    });
    const named = p.series.filter(s => s.label);
    if (named.length) { g.textAlign = 'left'; g.font = '12px system-ui,sans-serif'; const bw = Math.max(...named.map(s => g.measureText(s.label).width)) + 40; g.fillStyle = 'rgba(255,255,255,.9)'; g.fillRect(W - R - bw - 6, T + 6, bw, named.length * 18 + 6); named.forEach((s, k) => { const i = p.series.indexOf(s), col = COLORS[(s.style || '').match(/[brgkmcy]/)?.[0]] || AUTO[i % AUTO.length]; g.fillStyle = g.strokeStyle = col; g.fillRect(W - R - bw, T + 16 + k * 18, 20, 3); g.fillStyle = '#222'; g.fillText(s.label, W - R - bw + 26, T + 21 + k * 18); }); }
    g.fillStyle = '#111'; g.textAlign = 'center';
    if (p.title) { g.font = '600 14px system-ui,sans-serif'; g.fillText(p.title, (L + W - R) / 2, 22); }
    g.font = '12px system-ui,sans-serif';
    if (p.xlabel) g.fillText(p.xlabel, (L + W - R) / 2, H - 12);
    if (p.ylabel) { g.save(); g.translate(14, (T + H - B) / 2); g.rotate(-Math.PI / 2); g.fillText(p.ylabel, 0, 0); g.restore(); }
    return c;
  }
  function drawPlots(w){
    const box = $('wbPlots'); box.textContent = '';
    for (const p of (w.plots || []).filter(p => p.series?.length)) { let c; try { c = plotPNG(p); } catch (e) { continue; } c.className = 'wb-plot'; c.setAttribute('role', 'img'); c.setAttribute('aria-label', p.title || tr('Plot')); box.append(c); }
  }
  function load(){                                       // a new question: its own drawing and code
    const w = work(); $('wbSrc').value = w.code; $('wbLang').value = w.lang; $('wbOut').hidden = !w.out; $('wbOut').textContent = w.out; drawPlots(w);
    pad.reset(); pad.redraw(); attached(); runState(); lock(K.S.phase === 'fb');
  }
  function lock(v){ $('wbSrc').readOnly = v; pad.lock(v); }

  /* ---------- the drawing surface ----------
     Strokes (freehand ink) and blocks with arrows (a block diagram), all in 0..1 page coordinates so
     the board redraws at any size. Blocks and arrows sit under the ink; the eraser only rubs out ink. */
  const pad = (() => {
    let cv, g, ink, pen = '#0f1b2d', mode = 'pen', cur = null, locked = false, sel = null, drag = null, from = null, hist = [];
    const P = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
    const BW = .13, BH = .13;                             // block size, as a share of the board's width and height
    const round = b => b.label === '×' || b.label === 'Σ' || b.label === '+';
    const snap = () => { const w = work(); hist.push({s: w.strokes.slice(), b: w.blocks.map(x => ({...x})), l: w.links.map(x => ({...x}))}); if (hist.length > 80) hist.shift(); };
    const hit = ([x, y]) => work().blocks.slice().reverse().find(b => Math.abs(x - b.x) <= BW / 2 && Math.abs(y - b.y) <= BH / 2);
    function edge(b, tx, ty, Wd, H){                     // where the line from b's centre towards (tx,ty) leaves b
      const cx = b.x * Wd, cy = b.y * H, dx = tx - cx, dy = ty - cy, hw = BW * Wd / 2, hh = BH * H / 2;
      if (round(b)) { const r = Math.min(hw, hh), d = Math.hypot(dx, dy) || 1; return [cx + dx / d * r, cy + dy / d * r]; }
      const k = Math.min(Math.abs(dx) ? hw / Math.abs(dx) : Infinity, Math.abs(dy) ? hh / Math.abs(dy) : Infinity);
      return [cx + dx * k, cy + dy * k];
    }
    function diagram(ctx, w, Wd, H, selId){
      const by = Object.fromEntries(w.blocks.map(b => [b.id, b])), u = Wd / 900;
      ctx.save(); ctx.lineCap = ctx.lineJoin = 'round';
      for (const l of w.links) {
        const a = by[l.from], b = by[l.to]; if (!a || !b) continue;
        const [x1, y1] = edge(a, b.x * Wd, b.y * H, Wd, H), [x2, y2] = edge(b, a.x * Wd, a.y * H, Wd, H);
        ctx.strokeStyle = ctx.fillStyle = l.id === selId ? '#a86f10' : '#0f1b2d'; ctx.lineWidth = 2.4 * u;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        const ang = Math.atan2(y2 - y1, x2 - x1), s = 12 * u;
        ctx.beginPath(); ctx.moveTo(x2, y2); ctx.lineTo(x2 - s * Math.cos(ang - .4), y2 - s * Math.sin(ang - .4)); ctx.lineTo(x2 - s * Math.cos(ang + .4), y2 - s * Math.sin(ang + .4)); ctx.closePath(); ctx.fill();
      }
      for (const b of w.blocks) {
        const cx = b.x * Wd, cy = b.y * H, hw = BW * Wd / 2, hh = BH * H / 2, on = b.id === selId || b.id === from;
        ctx.fillStyle = '#fff'; ctx.strokeStyle = on ? '#a86f10' : '#0f1b2d'; ctx.lineWidth = (on ? 3.4 : 2.2) * u;
        ctx.beginPath();
        if (round(b)) ctx.arc(cx, cy, Math.min(hw, hh), 0, 2 * Math.PI); else ctx.roundRect ? ctx.roundRect(cx - hw, cy - hh, hw * 2, hh * 2, 8 * u) : ctx.rect(cx - hw, cy - hh, hw * 2, hh * 2);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#0f1b2d'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        let fs = (round(b) ? 30 : 19) * u; ctx.font = `600 ${fs}px 'Libre Franklin', system-ui, sans-serif`;
        while (fs > 9 * u && ctx.measureText(b.label).width > hw * 1.85) { fs -= u; ctx.font = `600 ${fs}px 'Libre Franklin', system-ui, sans-serif`; }
        ctx.fillText(b.label, cx, cy + u);
      }
      ctx.restore();
    }
    function stroke(ctx, s, Wd, H){
      ctx.save(); ctx.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
      ctx.strokeStyle = s.c; ctx.lineWidth = s.w * (Wd / 900); ctx.lineCap = ctx.lineJoin = 'round';
      ctx.beginPath(); s.p.forEach(([x, y], i) => i ? ctx.lineTo(x * Wd, y * H) : ctx.moveTo(x * Wd, y * H));
      if (s.p.length === 1) ctx.lineTo(s.p[0][0] * Wd + .1, s.p[0][1] * H);
      ctx.stroke(); ctx.restore();
    }
    function paint(ctx, w, Wd, H, layer, selId){         // diagram, then the ink layer on top
      diagram(ctx, w, Wd, H, selId);
      const lx = layer.getContext('2d'); lx.clearRect(0, 0, Wd, H);
      for (const s of w.strokes) stroke(lx, s, Wd, H);
      ctx.drawImage(layer, 0, 0);
    }
    function redraw(){
      if (!cv) return; g.clearRect(0, 0, cv.width, cv.height);
      if (ink.width !== cv.width || ink.height !== cv.height) { ink.width = cv.width; ink.height = cv.height; }
      paint(g, work(), cv.width, cv.height, ink, sel?.id);
      $('wbDel').disabled = !sel || locked;
    }
    function fit(){
      const r = cv.getBoundingClientRect(); if (!r.width) return;
      const d = devicePixelRatio || 1; cv.width = Math.round(r.width * d); cv.height = Math.round(r.width * .56 * d); cv.style.height = (r.width * .56) + 'px'; redraw();
    }
    function setMode(m){
      mode = m; from = null;
      for (const b of document.querySelectorAll('.wb-mode')) b.setAttribute('aria-pressed', String(b.dataset.mode === m));
      for (const b of document.querySelectorAll('.wb-pen')) b.setAttribute('aria-pressed', String(m === 'pen' && b.dataset.c === pen));
      cv.dataset.mode = m; redraw();
    }
    function addBlock(label){
      const w = work(); snap();
      const prev = sel?.type === 'block' ? w.blocks.find(x => x.id === sel.id) : null;   // a new block is fed by the one picked before
      const free = (x, y) => x <= 1 - BW / 2 && y <= 1 - BH / 2 && !w.blocks.some(o => Math.abs(o.x - x) < BW * 1.1 && Math.abs(o.y - y) < BH * 1.1);
      let spot = prev && [[prev.x + BW * 1.45, prev.y], [prev.x, prev.y + BH * 1.6], [prev.x - BW * 1.45, prev.y + BH * 1.6]].find(([x, y]) => x >= BW / 2 && free(x, y));
      for (let r = 0; !spot && r < 5; r++) for (let c = 0; !spot && c < 6; c++) if (free(.1 + c * BW * 1.45, .16 + r * BH * 1.6)) spot = [.1 + c * BW * 1.45, .16 + r * BH * 1.6];
      spot ||= [.5, .5];
      const b = {id: 'b' + Date.now().toString(36) + w.blocks.length, label, x: spot[0], y: spot[1]};
      w.blocks.push(b);
      if (prev) w.links.push({id: 'l' + b.id, from: prev.id, to: b.id});
      sel = {type: 'block', id: b.id}; setMode('move'); changed();
      return b;
    }
    function rename(b){
      const inp = $('wbLabel'), r = cv.getBoundingClientRect();
      inp.hidden = false; inp.value = b.label;
      inp.style.left = (b.x * r.width - 60) + 'px'; inp.style.top = (b.y * r.height - 16) + 'px';
      inp.focus(); inp.select();
      const done = ok => { inp.onkeydown = inp.onblur = null; inp.hidden = true; const v = inp.value.trim(); if (ok && v && v !== b.label) { snap(); b.label = v.slice(0, 24); changed(); } redraw(); };
      inp.onkeydown = e => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); };
      inp.onblur = () => done(true);
    }
    function del(){
      if (!sel || locked) return; const w = work(); snap();
      if (sel.type === 'block') { w.blocks = w.blocks.filter(b => b.id !== sel.id); w.links = w.links.filter(l => l.from !== sel.id && l.to !== sel.id); }
      else w.links = w.links.filter(l => l.id !== sel.id);
      sel = null; redraw(); changed();
    }
    function linkAt([x, y]){
      const w = work(), by = Object.fromEntries(w.blocks.map(b => [b.id, b]));
      return w.links.find(l => { const a = by[l.from], b = by[l.to]; if (!a || !b) return false;
        const vx = b.x - a.x, vy = (b.y - a.y) * .56, px = x - a.x, py = (y - a.y) * .56, t = Math.max(0, Math.min(1, (px * vx + py * vy) / (vx * vx + vy * vy || 1)));
        return Math.hypot(px - t * vx, py - t * vy) < .015; });
    }
    function init(){
      cv = $('wbCanvas'); g = cv.getContext('2d'); ink = document.createElement('canvas');
      cv.addEventListener('pointerdown', e => {
        if (locked) return; const pt = P(e), b = hit(pt);
        if (mode === 'connect') {
          if (!b) { from = null; redraw(); return; }
          if (!from) { from = b.id; redraw(); return; }
          if (from !== b.id && !work().links.some(l => l.from === from && l.to === b.id)) { snap(); work().links.push({id: 'l' + Date.now().toString(36), from, to: b.id}); changed(); }
          from = null; redraw(); return;
        }
        if (mode === 'move') {
          if (b) { sel = {type: 'block', id: b.id}; snap(); drag = {b, dx: pt[0] - b.x, dy: pt[1] - b.y}; cv.setPointerCapture(e.pointerId); }
          else { const l = linkAt(pt); sel = l ? {type: 'link', id: l.id} : null; }
          redraw(); return;
        }
        cv.setPointerCapture(e.pointerId); snap();
        cur = {c: pen, w: +$('wbSize').value * (mode === 'erase' ? 4 : 1), erase: mode === 'erase', p: [pt]}; work().strokes.push(cur); redraw();
      });
      cv.addEventListener('pointermove', e => {
        if (drag) { const [x, y] = P(e); drag.b.x = Math.max(BW / 2, Math.min(1 - BW / 2, x - drag.dx)); drag.b.y = Math.max(BH / 2, Math.min(1 - BH / 2, y - drag.dy)); redraw(); return; }
        if (!cur) return; const evs = e.getCoalescedEvents?.(); for (const ev of evs?.length ? evs : [e]) cur.p.push(P(ev)); redraw();
      });
      const end = () => { if (drag) { drag = null; changed(); } if (cur) { cur = null; K.S.typedAt = Date.now(); changed(); } };
      cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
      cv.addEventListener('dblclick', e => { if (locked) return; const b = hit(P(e)); if (b) rename(b); });
      $('wbBoard').addEventListener('click', e => {
        const p = e.target.closest('.wb-pen'); if (p) { pen = p.dataset.c; setMode('pen'); return; }
        const m = e.target.closest('.wb-mode'); if (m) setMode(mode === m.dataset.mode ? 'pen' : m.dataset.mode);
      });
      $('wbAdd').addEventListener('change', () => {
        const v = $('wbAdd').value; $('wbAdd').value = ''; if (!v || locked) return;
        const b = addBlock(v === '?' ? tr('Block') : v); redraw(); if (v === '?') rename(b);
      });
      $('wbDel').addEventListener('click', del);
      cv.tabIndex = 0;
      cv.addEventListener('keydown', e => { if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); del(); } });
      $('wbUndo').addEventListener('click', () => { if (locked || !hist.length) return; const h = hist.pop(), w = work(); w.strokes = h.s; w.blocks = h.b; w.links = h.l; sel = null; redraw(); changed(); });
      $('wbClear').addEventListener('click', () => { const w = work(); if (!locked && drawn(w) || w.strokes.length) { snap(); w.strokes = []; w.blocks = []; w.links = []; sel = null; redraw(); changed(); } });
      $('wbSave').addEventListener('click', () => {
        const c = png(K.S.idx); if (!c) return;
        c.toBlob(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `interview-question-${K.S.idx + 1}-whiteboard.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }, 'image/png');
      });
      $('wbGrid').addEventListener('change', () => cv.classList.toggle('nogrid', !$('wbGrid').checked));
      addEventListener('resize', () => { if (!$('wbBoard').hidden) fit(); });
      setMode('pen');
    }
    function png(i, width = 1568){                       // ink and blocks on white, for a model or a PDF
      const w = work(i); if (!drawn(w)) return null;
      const Wd = width, H = Math.round(Wd * .56), o = document.createElement('canvas'), layer = document.createElement('canvas');
      o.width = layer.width = Wd; o.height = layer.height = H;
      const x = o.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, Wd, H); paint(x, w, Wd, H, layer, null);
      return o;
    }
    function text(i){                                    // the block diagram as words, for models that cannot see
      const w = work(i); if (!w.blocks.length) return '';
      const by = Object.fromEntries(w.blocks.map(b => [b.id, b.label]));
      const lines = w.links.filter(l => by[l.from] && by[l.to]).map(l => `${by[l.from]} -> ${by[l.to]}`);
      const lone = w.blocks.filter(b => !w.links.some(l => l.from === b.id || l.to === b.id)).map(b => b.label);
      return [lines.length && 'Connections: ' + lines.join('; '), lone.length && 'Unconnected blocks: ' + lone.join(', ')].filter(Boolean).join('\n');
    }
    return {init, fit, redraw, png, text, lock: v => { locked = v; sel = null; from = null; cv?.classList.toggle('locked', v); redraw(); }, reset: () => { hist = []; sel = null; from = null; }};
  })();

  /* ---------- the whole interview as a PDF (print view; the browser saves it as PDF) ---------- */
  const notes = {};                                      // add-ons: notes[i] = [{title, text, list}]
  function printView(){
    const S = K.S, D = K.D, e = K.esc, st = S.setup || {};
    const all = S.queue.map((_, i) => K.score(i)).filter(x => x != null);
    const avg = all.length ? Math.round(all.reduce((a, b) => a + b, 0) / all.length * 100) + '%' : '—';
    const when = new Date().toLocaleDateString(undefined, {year: 'numeric', month: 'long', day: 'numeric'});
    const role = $('role').selectedOptions[0]?.textContent.replace(/\s*\(\d+\)$/, '') || '';
    const qs = S.queue.map((it, i) => {
      const q = K.getQ(it), r = S.results[i] || {}, w = W[i] || {strokes: [], blocks: [], code: ''}, sc = K.score(i), img = W[i] ? pad.png(i, 1200) : null;
      const pts = it.kind === 'bank' ? `<ul class="pp-points">${q.a.map((p, k) => `<li class="${r.hits?.[k] ? 'hit' : ''}">${r.hits?.[k] ? '✓' : '○'} ${e(p)}</li>`).join('')}</ul>` : '';
      const extra = (notes[i] || []).map(n => `<div class="pp-note"><b>${e(n.title)}</b>${n.text ? `<p>${e(n.text)}</p>` : ''}${n.list?.length ? `<ul>${n.list.map(x => `<li>${e(x)}</li>`).join('')}</ul>` : ''}</div>`).join('');
      return `<section class="pp-q"><h2>${e(tr('Question {i} of {n}', {i: i + 1, n: S.queue.length}))} · ${e(D.topics[q.topic]?.name || q.topic)}${sc == null ? '' : ` · ${Math.round(sc * 100)}%`}</h2>
        <p class="pp-question">${e(q.q)}</p>
        <h3>${e(tr('Your answer'))}</h3><p class="pp-answer">${r.skipped ? e(tr('Skipped')) : e(r.answer || '') || '—'}</p>
        ${img ? `<h3>${e(tr('Whiteboard'))}</h3><img class="pp-board" src="${img.toDataURL('image/png')}" alt="${e(tr('Whiteboard'))}">` : ''}
        ${w.code.trim() ? `<h3>${e(tr('Code'))} (${e(w.lang)})</h3><pre>${e(w.code)}</pre>${w.out ? `<pre class="pp-out">${e(w.out)}</pre>` : ''}${(w.plots || []).filter(p => p.series?.length).map(p => { try { return {src: plotPNG(p).toDataURL('image/png'), title: p.title}; } catch (x) { return null; } }).filter(Boolean).map(({src, title}) => `<img class="pp-board" src="${src}" alt="${e(title || tr('Plot'))}">`).join('')}` : ''}
        ${pts ? `<h3>${e(tr('Strong-answer points'))}</h3>${pts}` : ''}${extra}</section>`;
    }).join('');
    const box = document.createElement('div'); box.id = 'wbPrint'; box.className = 'wb-print'; box.dir = document.documentElement.dir || 'ltr';
    box.innerHTML = `<header class="pp-head"><img src="${MARK}" alt="" width="40" height="40"><div><b>Khutwa 101 · Interview Prep</b><span>${e(when)}</span></div><span class="pp-score">${avg}</span></header>
      <h1>${e(st.name ? tr('{name}, here is how it went', {name: st.name}) : tr('Here is how it went'))}</h1>
      <p class="pp-meta">${e([role, $('level').selectedOptions[0]?.textContent].filter(Boolean).join(' · '))}</p>${qs}
      <footer class="pp-foot">khutwa101.com/interview-prep · ${e(tr('Free mock interviews for wireless and DSP roles'))}</footer>`;
    document.body.append(box);
    const done = () => { box.remove(); removeEventListener('afterprint', done); };
    addEventListener('afterprint', done);
    print();
    setTimeout(() => { if (document.body.contains(box) && !matchMedia('print').matches) done(); }, 60000);
  }
  function reportButton(){
    const b = document.createElement('button'); b.type = 'button'; b.id = 'wbPdf'; b.textContent = tr('Save as PDF');
    b.title = tr('Your answers, drawings, code and feedback in one file to keep or share');
    $('again').before(b); b.addEventListener('click', printView);
  }

  let lastIdx = -1;
  document.addEventListener('k101:phase', e => {
    const {phase, idx} = e.detail;
    if (phase === 'setup') { for (const k in W) delete W[k]; for (const k in notes) delete notes[k]; lastIdx = -1; }
    if (!['ask', 'think', 'fb'].includes(phase)) return;
    if (idx !== lastIdx) { lastIdx = idx; load(); tab('text'); } else lock(phase === 'fb');
  });
  window.K101Board = {
    work, tab, runners, notes, onChange: f => subs.push(f), refreshRun: runState, print: printView,
    canvas: (i = K.S.idx, width) => pad.png(i, width),
    png: (i = K.S.idx, width) => pad.png(i, width)?.toDataURL('image/png') || null,
    diagram: (i = K.S.idx) => pad.text(i),
    note: t => { const n = $('wbNote'); if (n) n.textContent = t; },
    reset: (i = K.S.idx) => { delete W[i]; if (i === K.S.idx) load(); changed(); },   // "Try again": a clean board and code pad
  };
  build();
  reportButton();
  if (['ask', 'think', 'fb'].includes(K.S.phase)) { lastIdx = K.S.idx; load(); }
})();
