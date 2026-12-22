/* Interview Prep, local add-on: a full diagramming whiteboard on top of board.js.
   Shapes, arrows that stay attached, selection, styles, undo/redo, zoom and pan, a grid with snap and
   a small library of DSP/RF blocks, drawn like marker on a whiteboard (or with clean lines).
   All of it is this file and board-pro.css: no library, no icon pack, nothing fetched.

   The data stays in board.js's own model, K101Board.work(i) = {strokes, blocks, links, ...}, in 0..1
   coordinates of a 16:9 board, so everything that reads it keeps working. New things are extra fields:
     block  {id, label, x, y}  + kind (rect|ellipse|diamond|text|mixer|adder|tri|antenna|osc), w, h,
                                 c (colour), fill, sw (1..3), dash, fs (font size, board units)
     link   {id, from, to}     + x1,y1 / x2,y2 for an end that is not attached, arrow:false for a line,
                                 c, sw, dash
     stroke {c, w, erase, p}   + id
   K101Board.png/canvas/diagram/tab/note are replaced by versions that know the new fields. */
(() => {
  'use strict';
  const me = document.currentScript, K = window.K101;
  if (!K || !me) return;
  const css = document.createElement('link');
  css.rel = 'stylesheet'; css.href = new URL('board-pro.css', me.src).href; document.head.append(css);
  const $ = id => document.getElementById(id);
  const AR = /^(ar|eg)/.test(document.documentElement.dataset.lang || document.documentElement.lang || '');
  const STR = {
    'Drawing tools': 'أدوات الرسم', 'Select and move': 'تحديد وتحريك', 'Move the board': 'تحريك اللوحة', 'Rectangle': 'مستطيل',
    'Ellipse': 'شكل بيضاوي', 'Diamond': 'معيّن', 'Arrow': 'سهم', 'Line': 'خط', 'Pen': 'قلم', 'Text': 'نص', 'Eraser': 'ممحاة',
    'Block library': 'مكتبة البلوكات', 'Undo': 'تراجع', 'Redo': 'إعادة', 'Zoom out': 'تصغير', 'Zoom in': 'تكبير',
    'Reset zoom': 'الحجم الأصلي', 'Zoom to fit': 'ملاءمة الرسم', 'Grid': 'الشبكة', 'Snap to grid': 'المحاذاة للشبكة',
    'Hand-drawn style': 'نمط الرسم باليد', 'Save image': 'حفظ الصورة', 'Clear the board': 'مسح اللوحة',
    'Clear the whole whiteboard?': 'مسح اللوحة كلها؟', 'You can undo this.': 'يمكنك التراجع عن ذلك.', 'Cancel': 'إلغاء', 'Clear': 'مسح',
    'Stroke': 'اللون', 'Fill': 'التعبئة', 'No fill': 'بدون تعبئة', 'Tinted fill': 'تعبئة خفيفة', 'Width': 'السُّمك', 'Thin': 'رفيع', 'Medium': 'متوسط', 'Thick': 'سميك',
    'Line style': 'نمط الخط', 'Solid': 'متصل', 'Dashed': 'متقطع', 'Text size': 'حجم النص', 'Small': 'صغير', 'Large': 'كبير', 'Extra large': 'كبير جدًا',
    'Actions': 'إجراءات', 'Style': 'النمط', 'Duplicate': 'تكرار', 'Delete': 'حذف', 'Ink': 'حبر', 'Red': 'أحمر', 'Blue': 'أزرق', 'Green': 'أخضر', 'Orange': 'برتقالي', 'Purple': 'بنفسجي',
    'DSP and RF blocks': 'بلوكات DSP و RF', 'More blocks': 'بلوكات أخرى', 'Mixer': 'خلاط', 'Adder': 'جامع', 'Antenna': 'هوائي', 'Oscillator': 'مذبذب', 'Amplifier': 'مكبر',
    'Whiteboard: draw with the mouse, a pen or a finger': 'اللوحة: ارسم بالفأرة أو القلم أو الإصبع', 'Label': 'التسمية',
    'Drag to draw a shape; double-click it to label it. Arrows stick to the shapes they touch. Space-drag or two fingers to move around.':
      'اسحب لرسم شكل، وانقر عليه مرتين لتسميته. الأسهم تلتصق بالأشكال التي تلمسها. اسحب مع مفتاح المسافة أو بإصبعين للتحرك.',
    'Read-only: this answer has been submitted.': 'للقراءة فقط: تم إرسال هذه الإجابة.', 'Whiteboard': 'اللوحة',
  };
  const t = s => (AR && STR[s]) || s;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));

  /* ---------- constants ---------- */
  const UW = 1000, UH = 560, TAU = Math.PI * 2;          // the board in drawing units (16:9, as board.js's .56)
  // One font stack for everything written on the board. "K101 Hand" is the name a vetted open-licence
  // handwriting font gets when it is added (see the @font-face note in board-pro.css); until then the
  // system's own hand-lettering fonts are used. The CSS variable --lc-hand overrides it.
  let HAND = '"K101 Hand", "Segoe Print", "Chalkboard SE", "Bradley Hand", "Comic Neue", cursive';
  const BODY = "'Libre Franklin', system-ui, -apple-system, 'Segoe UI', sans-serif";
  // Marker colours on the white board, chalk colours on the dark one
  const PAL = {ink: ['#1c2536', '#f3efe4'], red: ['#d2372d', '#ff9a8f'], blue: ['#1d5fd1', '#8fbcff'], green: ['#1b8a4b', '#86e0a6'], amber: ['#d47705', '#ffc867'], purple: ['#7b3fc6', '#cfabff']};
  const PAL_NAME = {ink: 'Ink', red: 'Red', blue: 'Blue', green: 'Green', amber: 'Orange', purple: 'Purple'};
  const LEGACY = {'#0f1b2d': 'ink', '#a86f10': 'amber', '#c0392b': 'red', '#2563eb': 'blue'};
  const colour = (c, dark) => { const k = Object.hasOwn(PAL, c) ? c : Object.hasOwn(LEGACY, c) ? LEGACY[c] : null; return k ? PAL[k][dark ? 1 : 0] : (c || PAL.ink[dark ? 1 : 0]); };
  const SW = {1: 1.8, 2: 3, 3: 5};
  const FS = [[14, 'S', 'Small'], [19, 'M', 'Medium'], [26, 'L', 'Large'], [36, 'XL', 'Extra large']];
  const ROUND = new Set(['ellipse', 'mixer', 'adder', 'osc']);
  const SHAPE_TOOLS = ['rect', 'ellipse', 'diamond'];
  const LIB = [
    {name: 'Mixer', label: '×', kind: 'mixer', w: 66, h: 66}, {name: 'Adder', label: 'Σ', kind: 'adder', w: 66, h: 66},
    {name: 'LPF', label: 'LPF', w: 110, h: 64}, {name: 'BPF', label: 'BPF', w: 110, h: 64}, {name: 'HPF', label: 'HPF', w: 110, h: 64},
    {name: 'ADC', label: 'ADC', w: 110, h: 64}, {name: 'DAC', label: 'DAC', w: 110, h: 64},
    {name: 'LNA', label: 'LNA', kind: 'tri', w: 116, h: 92}, {name: 'PA', label: 'PA', kind: 'tri', w: 116, h: 92},
    {name: 'Antenna', label: 'Antenna', kind: 'antenna', w: 62, h: 82},
    {name: 'FFT', label: 'FFT', w: 110, h: 64}, {name: 'IFFT', label: 'IFFT', w: 110, h: 64},
    {name: 'Oscillator', label: 'LO', kind: 'osc', w: 66, h: 66},
  ];
  const MORE = ['AGC', 'Sync', 'CFO', 'Add CP', 'Remove CP', 'Channel est.', 'Equalizer', 'Mapper', 'Demapper', 'Encoder', 'Decoder', 'Interleaver', 'PLL', 'NCO', 'FIR', '↓M', '↑L', 'Channel', 'Noise'];

  /* ---------- state ---------- */
  let B, bp, stage, cv, g, ed, ui = {};
  let tool = 'select', sel = new Set(), op = null, locked = false, editing = null, connectFrom = null, hover = null;
  let spaceDown = false, clip = null, pasteN = 0, raf = 0, uidN = 0;
  const view = {k: 1, tx: 0, ty: 0, auto: true, fit: 1};
  const defaults = {c: 'ink', fill: 0, sw: 2, dash: 0, fs: 19};
  const prefs = Object.assign({grid: true, snap: true, sketch: true, ai: true}, (() => { try { return JSON.parse(localStorage.getItem('k101.boardpro') || '{}'); } catch (e) { return {}; } })());
  const savePrefs = () => { try { localStorage.setItem('k101.boardpro', JSON.stringify(prefs)); } catch (e) {} };
  const pointers = new Map();
  let H = {};                                           // undo history, one per question
  const mctx = document.createElement('canvas').getContext('2d');
  const uid = p => p + Date.now().toString(36) + (uidN++).toString(36);
  const cur = () => B.work();
  const isDark = () => { const a = document.documentElement.dataset.theme; return a === 'dark' || (a !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches); };
  const r5 = v => Math.round(v * 1e5) / 1e5;

  /* ---------- model helpers (board units) ---------- */
  const kindOf = b => b.kind || (b.label === '×' ? 'mixer' : (b.label === 'Σ' || b.label === '+') ? 'adder' : 'rect');
  const bsize = b => b.w != null ? [b.w * UW, (b.h ?? .13) * UH] : ROUND.has(kindOf(b)) ? [72.8, 72.8] : [130, 72.8];
  const bbox = b => { const [wd, ht] = bsize(b); return {x: b.x * UW - wd / 2, y: b.y * UH - ht / 2, w: wd, h: ht}; };
  const setBox = (b, cx, cy, wd, ht) => { b.x = r5(cx / UW); b.y = r5(cy / UH); b.w = r5(wd / UW); b.h = r5(ht / UH); };
  const strokeW = s => s.w * UW / 900;
  function sbox(s){
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of s.p) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return {x: x0 * UW, y: y0 * UH, w: (x1 - x0) * UW, h: (y1 - y0) * UH};
  }
  // Data files can put diagrams on the board: keep every value in a range that draws quickly and exports
  const num = (v, lo, hi, d) => { v = +v; return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
  function normalise(w){
    w.strokes ||= []; w.blocks ||= []; w.links ||= [];
    w.strokes = w.strokes.filter(s => s && Array.isArray(s.p) && s.p.length);
    for (const s of w.strokes) s.id ||= uid('s');
    for (const b of w.blocks) {
      b.id ||= uid('b');
      if (typeof b.label !== 'string') b.label = b.label == null ? '' : String(b.label);
      if (b.label.length > 300) b.label = b.label.slice(0, 300);
      b.x = num(b.x, -2, 3, .5); b.y = num(b.y, -2, 3, .5);
      if (b.fs != null) b.fs = num(b.fs, 6, 200, 19);
      if (b.w != null) b.w = num(b.w, .01, 3, .13);
      if (b.h != null) b.h = num(b.h, .01, 3, .13);
    }
    for (const l of w.links) {
      l.id ||= uid('l');
      for (const k of ['x1', 'y1', 'x2', 'y2']) if (l[k] != null) l[k] = num(l[k], -2, 3, .5);
    }
    return w;
  }
  const byId = w => new Map(w.blocks.map(b => [b.id, b]));
  function verts(kind, x, y, wd, ht){
    const l = x - wd / 2, tp = y - ht / 2, r = x + wd / 2, b = y + ht / 2;
    if (kind === 'diamond') return [[x, tp], [r, y], [x, b], [l, y]];
    if (kind === 'tri') return [[l, tp], [r, y], [l, b]];
    return [[l, tp], [r, tp], [r, b], [l, b]];
  }
  function edgePt(b, tx, ty){                            // where the line from b's centre towards (tx,ty) leaves b
    const cx = b.x * UW, cy = b.y * UH, [wd, ht] = bsize(b), kind = kindOf(b), dx = tx - cx, dy = ty - cy, d = Math.hypot(dx, dy);
    if (d < 1) return [cx, cy];
    let s = 1;
    if (ROUND.has(kind)) s = 1 / Math.sqrt((dx / (wd / 2)) ** 2 + (dy / (ht / 2)) ** 2);
    else {
      const v = verts(kind, cx, cy, wd, ht); s = Infinity;
      for (let i = 0; i < v.length; i++) {
        const [ax, ay] = v[i], [bx, by] = v[(i + 1) % v.length], ex = bx - ax, ey = by - ay, den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-9) continue;
        const u = ((ax - cx) * ey - (ay - cy) * ex) / den, q = ((ax - cx) * dy - (ay - cy) * dx) / den;
        if (u > 0 && q >= -1e-6 && q <= 1 + 1e-6 && u < s) s = u;
      }
      if (!Number.isFinite(s)) s = 1;
    }
    const gap = Math.min(4, d * .1), k = Math.min(1, s + gap / d);
    return [cx + dx * k, cy + dy * k];
  }
  function linkEnds(l, by){
    const a = l.from ? by.get(l.from) : null, b = l.to ? by.get(l.to) : null;
    if ((!a && l.x1 == null) || (!b && l.x2 == null)) return null;
    const pa = a ? [a.x * UW, a.y * UH] : [l.x1 * UW, l.y1 * UH], pb = b ? [b.x * UW, b.y * UH] : [l.x2 * UW, l.y2 * UH];
    return [a ? edgePt(a, pb[0], pb[1]) : pa, b ? edgePt(b, pa[0], pa[1]) : pb];
  }
  const hasContent = w => !!w && ((w.strokes || []).some(s => !s.erase) || (w.blocks || []).length > 0 || (prefs.ai && w.ai?.blocks.length > 0) || (w.links || []).some(l => linkEnds(l, byId(w))));
  function find(w, id){
    let o = w.blocks.find(x => x.id === id); if (o) return {t: 'b', o};
    o = w.links.find(x => x.id === id); if (o) return {t: 'l', o};
    o = w.strokes.find(x => x.id === id); return o ? {t: 's', o} : null;
  }
  function boxOf(w, id, by){
    const f = find(w, id); if (!f) return null;
    if (f.t === 'b') return bbox(f.o);
    if (f.t === 's') return sbox(f.o);
    const e = linkEnds(f.o, by || byId(w)); if (!e) return null;
    return {x: Math.min(e[0][0], e[1][0]), y: Math.min(e[0][1], e[1][1]), w: Math.abs(e[0][0] - e[1][0]), h: Math.abs(e[0][1] - e[1][1])};
  }
  function union(boxes){
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const b of boxes) { if (!b) continue; x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
    return Number.isFinite(x0) ? {x: x0, y: y0, w: x1 - x0, h: y1 - y0} : null;
  }
  function contentBox(w){
    const by = byId(w);
    return union([...w.blocks.map(bbox), ...(prefs.ai && w.ai ? w.ai.blocks.map(bbox) : []), ...w.strokes.filter(s => !s.erase).map(sbox), ...w.links.map(l => boxOf(w, l.id, by))]);
  }
  const segDist = (px, py, ax, ay, bx, by) => { const vx = bx - ax, vy = by - ay, q = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1))); return Math.hypot(px - ax - q * vx, py - ay - q * vy); };
  function blockAt(w, [x, y], pad = 0, not){
    let best = null, area = Infinity;
    for (const b of w.blocks) {
      if (b.id === not) continue;
      const r = bbox(b);
      if (x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad && r.w * r.h < area) { best = b; area = r.w * r.h; }
    }
    return best;
  }
  function hitTest(w, [x, y], tol){
    for (let i = w.strokes.length - 1; i >= 0; i--) {
      const s = w.strokes[i]; if (s.erase) continue;
      const r = sbox(s), m = tol + strokeW(s) / 2;
      if (x < r.x - m || x > r.x + r.w + m || y < r.y - m || y > r.y + r.h + m) continue;
      if (s.p.length === 1) { if (Math.hypot(x - s.p[0][0] * UW, y - s.p[0][1] * UH) <= m) return s.id; continue; }
      for (let k = 1; k < s.p.length; k++) if (segDist(x, y, s.p[k - 1][0] * UW, s.p[k - 1][1] * UH, s.p[k][0] * UW, s.p[k][1] * UH) <= m) return s.id;
    }
    const by = byId(w);
    for (let i = w.links.length - 1; i >= 0; i--) {
      const e = linkEnds(w.links[i], by);
      if (e && segDist(x, y, e[0][0], e[0][1], e[1][0], e[1][1]) <= tol + 2) return w.links[i].id;
    }
    return blockAt(w, [x, y], tol / 2)?.id || null;
  }

  /* ---------- drawing ---------- */
  function rng(str){                                     // the same wobble every time for the same shape
    let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    let a = h >>> 0;
    return () => { a = (a + 0x6D2B79F5) | 0; let q = Math.imul(a ^ (a >>> 15), 1 | a); q = (q + Math.imul(q ^ (q >>> 7), 61 | q)) ^ q; return ((q ^ (q >>> 14)) >>> 0) / 4294967296; };
  }
  function curve(c, pts, move = true){                   // a smooth line through points
    if (move) c.moveTo(pts[0][0], pts[0][1]); else c.lineTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length - 1; i++) c.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
    const z = pts[pts.length - 1]; c.lineTo(z[0], z[1]);
  }
  function wpts(x1, y1, x2, y2, r, amp, ends = .45){      // points along a line as a hand draws it: a slight bow and waver
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
    const n = Math.max(2, Math.round(len / 70)), bow = (r() - .5) * Math.min(len * .035, amp * 3.2), pts = [];
    for (let i = 0; i <= n; i++) {
      const q = i / n, o = (r() - .5) * 2 * amp * (i === 0 || i === n ? ends : 1) + bow * Math.sin(Math.PI * q);
      pts.push([x1 + dx * q - uy * o, y1 + dy * q + ux * o]);
    }
    return pts;
  }
  const wline = (c, x1, y1, x2, y2, r, amp = 1.3) => curve(c, wpts(x1, y1, x2, y2, r, amp));
  function wpoly(c, v, r, amp = 1.2){                    // a box drawn in one go: corners a little off, the end running just past the start
    const J = v.map(([x, y]) => [x + (r() - .5) * 2 * amp, y + (r() - .5) * 2 * amp]), n = J.length;
    for (let i = 0; i < n; i++) {
      const a = J[i]; let b = J[(i + 1) % n];
      if (i === n - 1) { const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, o = 1 + r() * 2.5; b = [b[0] + (b[0] - a[0]) / d * o + (r() - .5) * 2, b[1] + (b[1] - a[1]) / d * o + (r() - .5) * 2]; }
      curve(c, wpts(a[0], a[1], b[0], b[1], r, amp, 0), i === 0);
    }
  }
  function wellipse(c, x, y, rx, ry, r){                 // an ellipse that does not quite close, as drawn in one go
    const a0 = r() * TAU, over = .22 + r() * .2, n = 44, p1 = r() * TAU, p2 = r() * TAU, drift = (r() - .5) * .06;
    const amp = Math.min(.035, 1.8 / Math.max(10, Math.min(rx, ry))), pts = [];
    for (let i = 0; i <= n; i++) {
      const q = i / n, a = a0 + q * (TAU + over), f = 1 + amp * Math.sin(2 * a + p1) + amp * .6 * Math.sin(3 * a + p2) + drift * (q - .5);
      pts.push([x + Math.cos(a) * rx * f, y + Math.sin(a) * ry * f]);
    }
    curve(c, pts);
  }
  function cleanPath(c, kind, x, y, wd, ht){
    c.beginPath();
    if (ROUND.has(kind)) c.ellipse(x, y, wd / 2, ht / 2, 0, 0, TAU);
    else if (kind === 'antenna') { const tp = y - ht / 2; c.moveTo(x - wd / 2, tp); c.lineTo(x + wd / 2, tp); c.lineTo(x, tp + ht * .55); c.closePath(); }
    else if (kind === 'rect') { const rr = Math.min(8, wd / 4, ht / 4); c.roundRect ? c.roundRect(x - wd / 2, y - ht / 2, wd, ht, rr) : c.rect(x - wd / 2, y - ht / 2, wd, ht); }
    else { const v = verts(kind, x, y, wd, ht); v.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.closePath(); }
  }
  const RTL_TEXT = /^[^A-Za-z\u00C0-\u024F\u0370-\u03FF]*[\u0590-\u08FF\uFB1D-\uFEFC]/;   // a label that starts in Arabic or Hebrew reads right to left
  const fontOf = (px, sketch) => `600 ${px}px ${sketch ? HAND : BODY}`;
  function fitFont(c, text, px, max, sketch){
    c.font = fontOf(px, sketch);
    while (px > 9 && c.measureText(text).width > max) { px -= 1; c.font = fontOf(px, sketch); }
    return px;
  }
  function measureText(b, sketch){
    const fs = b.fs || 19, lines = (b.label || ' ').split('\n');
    mctx.font = fontOf(fs, sketch);
    return [Math.max(24, ...lines.map(s => mctx.measureText(s).width)) + 10, lines.length * fs * 1.3 + 4];
  }
  function drawBlock(c, b, o){
    const kind = kindOf(b), x = b.x * UW, y = b.y * UH, [wd, ht] = bsize(b), col = colour(b.c || 'ink', o.dark), lw = SW[b.sw || 2];
    const r = rng(b.id), sk = o.sketch;
    c.save();
    if (o.fade?.has(b.id)) c.globalAlpha = .25;
    c.lineCap = c.lineJoin = 'round'; c.strokeStyle = col; c.lineWidth = lw;
    if (kind !== 'text') {
      if (b.fill) { cleanPath(c, kind, x, y, wd, ht); c.save(); c.globalAlpha *= o.dark ? .24 : .14; c.fillStyle = col; c.fill(); c.restore(); }
      if (b.dash) c.setLineDash([lw * 3.2, lw * 2.6]);
      if (!sk) { cleanPath(c, kind, x, y, wd, ht); c.stroke(); }
      else {
        c.beginPath();
        if (ROUND.has(kind)) wellipse(c, x, y, wd / 2, ht / 2, r);
        else {
          const v = kind === 'antenna' ? [[x - wd / 2, y - ht / 2], [x + wd / 2, y - ht / 2], [x, y - ht / 2 + ht * .55]] : verts(kind, x, y, wd, ht);
          wpoly(c, v, r);
        }
        c.stroke();
      }
      c.setLineDash([]);
      // what is drawn inside some blocks
      c.beginPath();
      const line = (x1, y1, x2, y2) => { if (sk) wline(c, x1, y1, x2, y2, r, .9); else { c.moveTo(x1, y1); c.lineTo(x2, y2); } };
      if (kind === 'antenna') line(x, y - ht / 2, x, y + ht / 2);
      if (kind === 'mixer') { const d = Math.SQRT1_2 * .92; line(x - wd / 2 * d, y - ht / 2 * d, x + wd / 2 * d, y + ht / 2 * d); line(x + wd / 2 * d, y - ht / 2 * d, x - wd / 2 * d, y + ht / 2 * d); }
      if (kind === 'osc') { const a = wd * .28, hh = ht * .36; c.moveTo(x - a, y); c.quadraticCurveTo(x - a / 2, y - hh, x, y); c.quadraticCurveTo(x + a / 2, y + hh, x + a, y); }
      c.stroke();
    }
    // the label
    if (b.label && o.skip !== b.id && !(kind === 'mixer' && b.label === '×')) {
      c.fillStyle = col; c.textAlign = 'center'; c.textBaseline = 'middle';
      let lines = b.label.split('\n');
      let fs = b.fs || 19, cx = x, cy = y, max = wd * .9;
      if (kind === 'text') max = Infinity;
      else if (kind === 'adder' && b.label.length === 1) fs = Math.max(fs, Math.min(wd, ht) * .5);
      else if (kind === 'tri') { cx = x - wd * .14; max = wd * .52; }
      else if (kind === 'diamond' || kind === 'ellipse') max = wd * .72;
      else if (kind === 'antenna' || kind === 'osc' || kind === 'mixer') { fs = Math.min(fs, 16); cy = y + ht / 2 + fs * .5 + 7 + (lines.length - 1) * fs * .65; max = Infinity; }
      if (Number.isFinite(max)) {
        c.font = fontOf(fs, sk);
        if (lines.length === 1 && c.measureText(lines[0]).width > max && /\S\s+\S/.test(lines[0]) && lines[0].split(/\s+/).length <= 12 && ht > fs * 2.7) {   // two short lines read better than one tiny one
          const words = lines[0].split(/\s+/); let best = null;
          for (let i = 1; i < words.length; i++) { const two = [words.slice(0, i).join(' '), words.slice(i).join(' ')], m = Math.max(c.measureText(two[0]).width, c.measureText(two[1]).width); if (!best || m < best[0]) best = [m, two]; }
          lines = best[1];
        }
        fs = fitFont(c, lines.reduce((a, s) => s.length > a.length ? s : a, ''), fs, max, sk);
      } else c.font = fontOf(fs, sk);
      const lh = fs * 1.3;
      lines.forEach((s, i) => { c.direction = RTL_TEXT.test(s) ? 'rtl' : 'ltr'; c.fillText(s, cx, cy + (i - (lines.length - 1) / 2) * lh + fs * .04); });
    }
    c.restore();
  }
  function drawLink(c, l, e, o){
    const [[x1, y1], [x2, y2]] = e, col = colour(l.c || 'ink', o.dark), lw = SW[l.sw || 2], r = rng(l.id), len = Math.hypot(x2 - x1, y2 - y1);
    if (len < .5) return;
    c.save();
    if (o.fade?.has(l.id)) c.globalAlpha = .25;
    c.lineCap = c.lineJoin = 'round'; c.strokeStyle = c.fillStyle = col; c.lineWidth = lw;
    if (l.dash) c.setLineDash([lw * 3.2, lw * 2.6]);
    c.beginPath(); if (o.sketch) wline(c, x1, y1, x2, y2, r, 1.1); else { c.moveTo(x1, y1); c.lineTo(x2, y2); } c.stroke();
    c.setLineDash([]);
    if (l.arrow !== false) {
      const a = Math.atan2(y2 - y1, x2 - x1), s = Math.min(len * .6, 9 + lw * 2.2);
      const p = [x2 - s * Math.cos(a - .44), y2 - s * Math.sin(a - .44)], q = [x2 - s * Math.cos(a + .44), y2 - s * Math.sin(a + .44)];
      c.beginPath();
      if (o.sketch) { wline(c, p[0], p[1], x2, y2, r, .5); wline(c, q[0], q[1], x2, y2, r, .5); c.stroke(); }
      else { c.moveTo(x2, y2); c.lineTo(p[0], p[1]); c.lineTo(q[0], q[1]); c.closePath(); c.fill(); c.stroke(); }
    }
    c.restore();
  }
  function drawStroke(c, s, o){
    c.save();
    if (o.fade?.has(s.id)) c.globalAlpha = .25;
    c.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
    c.strokeStyle = s.erase ? '#000' : colour(s.c, o.dark); c.lineWidth = strokeW(s); c.lineCap = c.lineJoin = 'round';
    c.beginPath();
    const pts = s.p.map(([x, y]) => [x * UW, y * UH]);
    if (pts.length < 3) { c.moveTo(pts[0][0], pts[0][1]); c.lineTo(pts[pts.length - 1][0] + .01, pts[pts.length - 1][1]); } else curve(c, pts);
    c.stroke(); c.restore();
  }
  let inkLayer = null;
  function paint(c, w, o){                               // c already has the board-units transform
    paintUser(c, w, o);
    const ai = w.ai;                                     // the AI's layer: drawn over yours, never mixed into it
    if (ai && prefs.ai && (ai.blocks.length || ai.links.length)) {
      const by = new Map([...w.blocks, ...ai.blocks].map(b => [b.id, b]));
      for (const b of ai.blocks) drawBlock(c, b, o);
      for (const l of ai.links) { const e = linkEnds(l, by); if (e) drawLink(c, l, e, o); }
    }
  }
  function paintUser(c, w, o){
    const by = byId(w);
    for (const b of w.blocks) drawBlock(c, b, o);
    for (const l of w.links) { const e = linkEnds(l, by); if (e) drawLink(c, l, e, o); }
    if (w.strokes.some(s => s.erase)) {                  // drawings made before this add-on may hold rubbed-out ink
      inkLayer ||= document.createElement('canvas');
      const cw = c.canvas.width, ch = c.canvas.height;
      if (inkLayer.width !== cw || inkLayer.height !== ch) { inkLayer.width = cw; inkLayer.height = ch; }
      const lx = inkLayer.getContext('2d'); lx.setTransform(1, 0, 0, 1, 0, 0); lx.clearRect(0, 0, cw, ch); lx.setTransform(c.getTransform());
      for (const s of w.strokes) drawStroke(lx, s, o);
      c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(inkLayer, 0, 0); c.restore();
    } else for (const s of w.strokes) drawStroke(c, s, o);
  }

  /* ---------- the AI's layer ----------
     An AI (the interviewer in this app, or an agent through the MCP tools) draws with a few steps:
       {op:'block', label, x, y, kind?}   a suggested block (purple, dashed)
       {op:'arrow', from, to}             a suggested arrow between blocks (yours or its own), by id or label
       {op:'mark', target, note}          circles one of your blocks in red, with a short note
       {op:'note', text, x, y?}           a note on the board
       {op:'clear'}                       removes everything it drew
     It is a separate layer: you can hide it, accept its suggestions into your drawing, or clear it. */
  const AI_KINDS = new Set(['rect', 'ellipse', 'diamond', 'mixer', 'adder', 'osc', 'tri', 'antenna', 'text']);
  const aiOf = (i = K.S.idx) => { const w = B.work(i); return w.ai ||= {blocks: [], links: [], n: 0}; };
  const txt = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
  function resolve(w, ai, ref){
    if (ref == null) return null;
    const all = [...w.blocks, ...ai.blocks.filter(b => b.role !== 'mark')], r = String(ref);
    const low = r.trim().toLowerCase();
    return all.find(b => b.id === r) || all.find(b => b.label.trim().toLowerCase() === low)
      || (low.length > 2 ? all.find(b => b.label.toLowerCase().includes(low)) : null) || null;
  }
  function aiApply(i, ops){
    if (!Array.isArray(ops)) return {applied: 0, skipped: []};
    const w = normalise(B.work(i)), ai = aiOf(i), skipped = [];
    let applied = 0;
    const id = () => `ai-${++ai.n}`;
    const rank = {clear: 0, block: 1, note: 2, arrow: 3, mark: 4};   // shapes first, so the marks' notes can keep clear of them
    const list = ops.slice(0, 40).filter(o => o && typeof o === 'object').map((o, k) => [o, k]).sort((a, b) => (rank[a[0].op] ?? 5) - (rank[b[0].op] ?? 5) || a[1] - b[1]).map(x => x[0]);
    for (const o of list) {
      if (ai.blocks.length >= 80 && o.op !== 'clear') { skipped.push('too many AI shapes'); break; }
      if (o.op === 'clear') { ai.blocks = []; ai.links = []; applied++; continue; }
      if (o.op === 'block') {
        const kind = AI_KINDS.has(o.kind) ? o.kind : undefined;
        ai.blocks.push({id: id(), label: txt(o.label, 60), x: num(o.x, .04, .96, .5), y: num(o.y, .04, .96, .5), kind, c: 'purple', dash: true, role: 'suggest'});
        applied++; continue;
      }
      if (o.op === 'note') {
        ai.blocks.push({id: id(), label: txt(o.text, 160), x: num(o.x, .06, .94, .5), y: num(o.y, .04, .96, .92), kind: 'text', c: 'purple', fs: 16, role: 'note'});
        applied++; continue;
      }
      if (o.op === 'arrow') {
        const a = resolve(w, ai, o.from), b = resolve(w, ai, o.to);
        if (!a || !b || a === b) { skipped.push(`arrow ${txt(o.from, 30)} -> ${txt(o.to, 30)}: block not found`); continue; }
        ai.links.push({id: id(), from: a.id, to: b.id, c: 'purple', dash: true, role: 'suggest'});
        applied++; continue;
      }
      if (o.op === 'mark') {
        const b = resolve(w, ai, o.target);
        if (!b) { skipped.push(`mark ${txt(o.target, 30)}: block not found`); continue; }
        const [wd, ht] = bsize(b);
        ai.blocks.push({id: id(), label: '', x: b.x, y: b.y, w: r5(wd * 1.35 / UW), h: r5(ht * 1.7 / UH), kind: 'ellipse', c: 'red', role: 'mark'});
        const note = txt(o.note, 140);
        if (note) {                                      // a clear spot: below, above, then further out, never over a block or another note
          const nw = Math.min(note.length * 8.6 + 16, 420), nh = 26, dy = ht * .85 + nh / 2 + 6;
          const taken = [...w.blocks, ...ai.blocks.filter(x => x.role !== 'mark' || x.kind === 'text')].map(bbox);
          const free = (cx, cy) => { const r = {x: cx - nw / 2, y: cy - nh / 2, w: nw, h: nh}; return !taken.some(q => r.x < q.x + q.w && q.x < r.x + r.w && r.y < q.y + q.h && q.y < r.y + r.h); };
          const cx = Math.min(UW - nw / 2 - 8, Math.max(nw / 2 + 8, b.x * UW)), cy = b.y * UH;
          const spots = [cy + dy, cy - dy, cy + dy + nh + 4, cy - dy - nh - 4, cy + dy + 2 * (nh + 4), cy - dy - 2 * (nh + 4)].filter(y => y > nh && y < UH - nh / 2);
          const y = spots.find(y => free(cx, y)) ?? spots[0] ?? cy + dy;
          ai.blocks.push({id: id(), label: note, x: r5(cx / UW), y: r5(y / UH), w: r5(nw / UW), h: r5(nh / UH), kind: 'text', c: 'red', fs: 15, role: 'mark'});
        }
        applied++; continue;
      }
      skipped.push(`unknown step ${txt(o.op, 20)}`);
    }
    if (i === K.S.idx) redraw();
    aiChanged(i);
    return {applied, skipped};
  }
  function aiAccept(i = K.S.idx){                       // the AI's suggestions become part of your drawing
    if (locked) return 0;
    const w = B.work(i), ai = aiOf(i), keep = ai.blocks.filter(b => b.role !== 'mark');
    const ids = new Set(keep.map(b => b.id));
    for (const b of keep) { const {role, ...n} = b; w.blocks.push({...n, id: uid('b'), _from: b.id}); }
    const map = new Map(w.blocks.filter(b => b._from).map(b => [b._from, b.id]));
    for (const b of w.blocks) delete b._from;
    for (const l of ai.links) { const {role, ...n} = l; w.links.push({...n, id: uid('l'), from: map.get(l.from) || l.from, to: map.get(l.to) || l.to}); }
    ai.blocks = ai.blocks.filter(b => !ids.has(b.id)); ai.links = [];
    commit(); aiChanged(i);
    return keep.length;
  }
  function aiClear(i = K.S.idx){ const ai = aiOf(i); ai.blocks = []; ai.links = []; if (i === K.S.idx) redraw(); aiChanged(i); }
  function aiChanged(i){ document.dispatchEvent(new CustomEvent('k101:board-ai', {detail: {idx: i, count: aiOf(i).blocks.length + aiOf(i).links.length}})); }
  function snapshot(i = K.S.idx){                       // the drawing as data, for an AI to read and refer to
    const w = normalise(B.work(i)), ai = w.ai || {blocks: [], links: []};
    const b = x => ({id: x.id, label: x.label, kind: kindOf(x), x: x.x, y: x.y});
    return {blocks: w.blocks.map(b), links: w.links.filter(l => l.from && l.to).map(l => ({from: l.from, to: l.to})),
      pen_strokes: w.strokes.filter(s => !s.erase).length,
      ai_layer: {blocks: ai.blocks.map(x => ({...b(x), role: x.role})), links: ai.links.map(l => ({from: l.from, to: l.to}))}};
  }

  function exportCanvas(i, width = 1568){                // everything drawn, on white, for the AI review, the PDF and Save image
    const w = B.work(i); if (!hasContent(w)) return null;
    normalise(w);
    const cb = contentBox(w), m = 24;
    const reg = union([{x: 0, y: 0, w: UW, h: UH}, cb && {x: cb.x - m, y: cb.y - m, w: cb.w + 2 * m, h: cb.h + 2 * m + 22}]);
    const s = width / reg.w, o = document.createElement('canvas');
    o.width = Math.round(width); o.height = Math.min(4096, Math.max(1, Math.round(reg.h * s)));
    const c = o.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, o.width, o.height);
    c.setTransform(s, 0, 0, s, -reg.x * s, -reg.y * s);
    paint(c, w, {dark: false, sketch: prefs.sketch});
    return o;
  }
  function diagramText(i){                               // the diagram as words, for models that cannot see
    const w = B.work(i); if (!w.blocks?.length) return '';
    const name = b => (b.label || '').replace(/\s+/g, ' ').trim() || `(${kindOf(b)})`;
    const by = byId(w), boxes = w.blocks.filter(b => kindOf(b) !== 'text'), notes = w.blocks.filter(b => kindOf(b) === 'text' && b.label.trim());
    const lines = w.links.filter(l => by.get(l.from) && by.get(l.to)).map(l => `${name(by.get(l.from))} ${l.arrow === false ? '--' : '->'} ${name(by.get(l.to))}`);
    const lone = boxes.filter(b => !w.links.some(l => l.from === b.id || l.to === b.id)).map(name);
    return [lines.length && 'Connections: ' + lines.join('; '), lone.length && 'Unconnected blocks: ' + lone.join(', '), notes.length && 'Notes on the board: ' + notes.map(name).join('; ')].filter(Boolean).join('\n');
  }

  /* ---------- history ---------- */
  const ser = () => { const w = cur(); return JSON.stringify({s: w.strokes, b: w.blocks, l: w.links}); };
  const hist = () => H[K.S.idx] ||= {undo: [], redo: [], last: ser(), merge: 0};
  function restore(json){ const d = JSON.parse(json), w = cur(); w.strokes = d.s; w.blocks = d.b; w.links = d.l; }
  function notify(){                                     // board.js tells its listeners (tab marks, "Also: your whiteboard") when its code pad changes
    const src = $('wbSrc'), w = cur(); if (!src) return;
    const code = w.code; src.dispatchEvent(new Event('input', {bubbles: true})); w.code = code;
  }
  function commit(merge){
    const h = hist(), s = ser(); if (s === h.last) { redraw(); return; }
    const now = Date.now();
    if (!(merge && h.merge > now)) { h.undo.push(h.last); if (h.undo.length > 100) h.undo.shift(); }
    h.merge = merge ? now + 700 : 0;
    h.redo = []; h.last = s; notify(); redraw();
  }
  function syncExternal(){                               // something else changed the drawing (a prebuilt diagram was put on the board)
    const w = normalise(cur()), h = hist(), s = ser();
    if (s !== h.last) { h.undo.push(h.last); if (h.undo.length > 100) h.undo.shift(); h.redo = []; h.last = s; sel = new Set([...sel].filter(id => find(w, id))); }
  }
  function undo(redoIt){
    if (locked) return; cancelOp(); endEdit(false);
    const h = hist(), from = redoIt ? h.redo : h.undo, to = redoIt ? h.undo : h.redo;
    if (!from.length) return;
    to.push(h.last); h.last = from.pop(); restore(h.last); h.merge = 0;
    const w = cur(); sel = new Set([...sel].filter(id => find(w, id)));
    notify(); redraw();
  }

  /* ---------- view ---------- */
  const floating = () => getComputedStyle(ui.top).position === 'absolute';
  function insets(){ return floating() ? {t: 62, b: 56, s: 14} : {t: 10, b: 10, s: 10}; }
  function fitScale(){
    const W = stage.clientWidth, Hh = stage.clientHeight, m = insets();
    return Math.max(.05, Math.min((W - 2 * m.s) / UW, (Hh - m.t - m.b) / UH));
  }
  function fitTo(box, maxK){
    const W = stage.clientWidth, Hh = stage.clientHeight, m = insets();
    const k = Math.min((W - 2 * m.s) / box.w, (Hh - m.t - m.b) / box.h, maxK || Infinity);
    view.k = k; view.tx = m.s + (W - 2 * m.s - box.w * k) / 2 - box.x * k; view.ty = m.t + (Hh - m.t - m.b - box.h * k) / 2 - box.y * k;
  }
  function fitPage(){ view.fit = fitScale(); fitTo({x: 0, y: 0, w: UW, h: UH}); view.auto = true; redraw(); }
  function zoomFit(){
    const cb = contentBox(normalise(cur()));
    if (!cb) return fitPage();
    const m = 36; fitTo({x: cb.x - m, y: cb.y - m, w: Math.max(60, cb.w) + 2 * m, h: Math.max(40, cb.h) + 2 * m + 16}, view.fit * 2.5); view.auto = false; redraw();
  }
  function zoomAt(sx, sy, f){
    const k = Math.max(view.fit * .2, Math.min(view.fit * 8, view.k * f)), q = k / view.k;
    view.tx = sx - (sx - view.tx) * q; view.ty = sy - (sy - view.ty) * q; view.k = k; view.auto = false; redraw();
  }
  const zoomBy = f => zoomAt(stage.clientWidth / 2, stage.clientHeight / 2, f);
  const sxy = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const world = ([x, y]) => [(x - view.tx) / view.k, (y - view.ty) / view.k];
  const screen = ([x, y]) => [x * view.k + view.tx, y * view.k + view.ty];
  const snapOn = e => prefs.snap && !(e && e.altKey);
  const sn = (v, e) => snapOn(e) ? Math.round(v / 10) * 10 : v;
  function layout(){
    if (!stage || !stage.clientWidth) return;
    const d = Math.min(3, devicePixelRatio || 1), W = Math.round(stage.clientWidth * d), Hh = Math.round(stage.clientHeight * d);
    if (cv.width !== W || cv.height !== Hh) { cv.width = W; cv.height = Hh; }
    const f = fitScale();
    if (view.auto) { view.fit = f; fitTo({x: 0, y: 0, w: UW, h: UH}); } else view.fit = f;
    redraw();
  }

  /* ---------- the stage ---------- */
  function redraw(){ if (!raf) raf = requestAnimationFrame(draw); }
  function selBox(w){ const by = byId(w); return union([...sel].map(id => { const f = find(w, id); return f && !(f.t === 'l' && f.o.from && f.o.to) ? boxOf(w, id, by) : null; })); }
  const resizable = w => [...sel].some(id => { const f = find(w, id); return f && f.t !== 'l'; });
  const onlyText = w => sel.size === 1 && (f => f && f.t === 'b' && kindOf(f.o) === 'text')(find(w, [...sel][0]));
  function handles(w){                                   // in screen pixels
    if (locked || tool !== 'select' || !sel.size || editing) return [];
    if (sel.size === 1) {
      const f = find(w, [...sel][0]);
      if (f?.t === 'l') { const e = linkEnds(f.o, byId(w)); return e ? e.map((p, i) => ({t: 'end', l: f.o, which: i, p: screen(p)})) : []; }
    }
    if (!resizable(w)) return [];
    const b = selBox(w); if (!b) return [];
    const [x0, y0] = screen([b.x, b.y]), [x1, y1] = screen([b.x + b.w, b.y + b.h]), p = 5, L = x0 - p, T = y0 - p, R = x1 + p, Bm = y1 + p, cx = (L + R) / 2, cy = (T + Bm) / 2;
    const out = [['nw', L, T], ['ne', R, T], ['se', R, Bm], ['sw', L, Bm]];
    if (!onlyText(w)) { if (R - L > 44) out.push(['n', cx, T], ['s', cx, Bm]); if (Bm - T > 44) out.push(['e', R, cy], ['w', L, cy]); }
    return out.map(([id, x, y]) => ({t: 'size', id, p: [x, y]}));
  }
  function draw(){
    raf = 0;
    if (!bp || ui.board.hidden || !stage.clientWidth) return;
    const w = normalise(cur()), dark = isDark(), d = cv.width / stage.clientWidth, k = view.k;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
    g.setTransform(d * k, 0, 0, d * k, d * view.tx, d * view.ty);
    // the board itself: a white board (a dark one at night) with a thin frame
    g.save();
    g.shadowColor = dark ? 'rgba(0,0,0,.5)' : 'rgba(15,27,45,.16)'; g.shadowBlur = 18 * d; g.shadowOffsetY = 4 * d;
    g.fillStyle = dark ? '#18232d' : '#fffefb';
    g.beginPath(); g.roundRect ? g.roundRect(0, 0, UW, UH, 10) : g.rect(0, 0, UW, UH); g.fill();
    g.restore();
    g.lineWidth = 1.5 / k; g.strokeStyle = dark ? '#3a4a5c' : '#cfd3da'; g.stroke();
    if (prefs.grid) {
      const step = k * 20 < 11 ? 40 : 20, s = 1.6 / k;
      g.fillStyle = dark ? 'rgba(255,255,255,.13)' : 'rgba(40,60,90,.2)';
      for (let x = step; x < UW; x += step) for (let y = step; y < UH; y += step) g.fillRect(x - s / 2, y - s / 2, s, s);
    }
    paint(g, w, {dark, sketch: prefs.sketch, skip: editing, fade: op?.t === 'erase' ? op.ids : null});
    // selection, handles and what is being dragged: in screen pixels
    g.setTransform(d, 0, 0, d, 0, 0);
    const acc = dark ? '#f0b441' : '#b97708', by = byId(w);
    g.lineWidth = 1.5; g.strokeStyle = acc; g.fillStyle = acc;
    const outline = (b, pad = 5) => { const [x0, y0] = screen([b.x, b.y]); g.strokeRect(x0 - pad, y0 - pad, b.w * k + 2 * pad, b.h * k + 2 * pad); };
    if (!locked) {
      if (sel.size > 1) { g.save(); g.globalAlpha = .55; for (const id of sel) { const f = find(w, id); if (f && f.t !== 'l') outline(boxOf(w, id, by), 2); } g.restore(); }
      for (const id of sel) {
        const f = find(w, id); if (f?.t !== 'l') continue;
        const e = linkEnds(f.o, by); if (!e) continue;
        const a = screen(e[0]), b = screen(e[1]);
        g.save(); g.globalAlpha = .35; g.lineWidth = 7; g.lineCap = 'round'; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); g.restore();
      }
      const sb = resizable(w) && !editing ? selBox(w) : null;
      if (sb) outline(sb);
      for (const h of handles(w)) {
        g.beginPath();
        if (h.t === 'end') g.arc(h.p[0], h.p[1], 5.5, 0, TAU); else g.rect(h.p[0] - 4.5, h.p[1] - 4.5, 9, 9);
        g.fillStyle = dark ? '#18232d' : '#fff'; g.fill(); g.stroke();
      }
      const glow = id => { const b = id && by.get(id); if (!b) return; const r = bbox(b), [x0, y0] = screen([r.x, r.y]); g.save(); g.lineWidth = 3; g.globalAlpha = .7; g.beginPath(); g.roundRect ? g.roundRect(x0 - 6, y0 - 6, r.w * k + 12, r.h * k + 12, 8) : g.rect(x0 - 6, y0 - 6, r.w * k + 12, r.h * k + 12); g.stroke(); g.restore(); };
      glow(connectFrom); glow(op?.target); if (!op && (tool === 'arrow' || tool === 'line')) glow(hover);
      if (op?.t === 'band') {
        const [x0, y0] = screen(op.p0), [x1, y1] = screen(op.p1);
        g.save(); g.globalAlpha = .12; g.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0)); g.restore();
        g.save(); g.setLineDash([5, 4]); g.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0)); g.restore();
      }
      if (op?.t === 'erase' && op.at) { g.save(); g.globalAlpha = .5; g.beginPath(); g.arc(op.at[0], op.at[1], 9, 0, TAU); g.stroke(); g.restore(); }
    }
    placeEditor(); refreshUI();
  }

  /* ---------- editing a label in place ---------- */
  function edit(b, fresh){
    if (locked) return;
    endEdit(true);
    editing = b.id; ed.dataset.fresh = fresh ? '1' : '';
    ed.value = b.label || ''; ed.hidden = false; ed.maxLength = kindOf(b) === 'text' ? 300 : 60;
    sel = new Set([b.id]); setTool('select', true);
    placeEditor(); ed.focus({preventScroll: true}); ed.select(); redraw();
  }
  function placeEditor(){
    if (!editing) return;
    const f = find(cur(), editing); if (!f) { endEdit(false); return; }
    const b = f.o, kind = kindOf(b), k = view.k, [wd] = bsize(b), fs = (b.fs || 19) * k, [cx, cy] = screen([b.x * UW, b.y * UH]);
    const wpx = kind === 'text' ? Math.max(120, ...ed.value.split('\n').map(s => s.length * fs * .62 + 30)) : Math.max(84, wd * k - 6);
    ed.style.font = `600 ${Math.max(11, fs)}px ${prefs.sketch ? HAND : BODY}`;
    ed.style.lineHeight = '1.3'; ed.style.width = wpx + 'px'; ed.style.color = colour(b.c || 'ink', isDark());
    ed.style.height = 'auto'; ed.style.height = ed.scrollHeight + 'px';
    ed.style.left = (cx - wpx / 2) + 'px'; ed.style.top = (cy - ed.offsetHeight / 2) + 'px';
  }
  function endEdit(ok){
    if (!editing) return;
    const w = cur(), f = find(w, editing), fresh = ed.dataset.fresh === '1', v = ed.value.replace(/\s+$/, '');
    editing = null; ed.hidden = true;
    if (f) {
      const b = f.o;
      if (ok) b.label = v.slice(0, ed.maxLength);
      if (kindOf(b) === 'text') {
        if (!b.label.trim()) { w.blocks = w.blocks.filter(x => x !== b); sel.delete(b.id); }
        else { const [wd, ht] = measureText(b, prefs.sketch); b.w = r5(wd / UW); b.h = r5(ht / UH); }
      } else if (!ok && fresh) b.label = '';
    }
    commit(); cv.focus({preventScroll: true});
  }

  /* ---------- actions ---------- */
  function setTool(name, quiet){
    if (locked && name !== 'hand') name = 'hand';
    tool = name; connectFrom = null; hover = null;
    if (name !== 'select') sel = new Set();
    if (!quiet) { endEdit(true); closePops(); redraw(); }
  }
  function newBlock(kind, cx, cy, wd, ht, label = ''){
    const b = {id: uid('b'), label, x: 0, y: 0};
    if (kind !== 'rect') b.kind = kind;
    setBox(b, cx, cy, wd, ht);
    if (defaults.c !== 'ink') b.c = defaults.c;
    if (defaults.fill && kind !== 'text') b.fill = 1;
    if (defaults.sw !== 2) b.sw = defaults.sw;
    if (defaults.dash && kind !== 'text') b.dash = 1;
    if (defaults.fs !== 19 || kind === 'text') b.fs = defaults.fs;
    return b;
  }
  function addFromLibrary(it){
    if (locked) return;
    const w = normalise(cur()); endEdit(true);
    const prev = sel.size === 1 ? w.blocks.find(b => sel.has(b.id) && kindOf(b) !== 'text') : null;   // a new block is fed by the one picked before it
    const wd = it.w || Math.max(110, Math.min(170, 30 + it.label.length * 11)), ht = it.h || 64;
    let x, y;
    const free = (qx, qy) => qx - wd / 2 >= 4 && qx + wd / 2 <= UW - 4 && qy - ht / 2 >= 4 && qy + ht / 2 <= UH - 4
      && !w.blocks.some(o => { const r = bbox(o); return Math.abs(o.x * UW - qx) < (r.w + wd) / 2 + 12 && Math.abs(o.y * UH - qy) < (r.h + ht) / 2 + 12; });
    const nearest = (qx, qy) => { let best = null, bd = Infinity; for (let gx = 30; gx < UW; gx += 30) for (let gy = 30; gy < UH; gy += 30) { const dd = Math.hypot(gx - qx, (gy - qy) * 1.5); if (dd < bd && free(gx, gy)) { bd = dd; best = [gx, gy]; } } return best; };
    if (prev) {                                          // along the row, then down and back the other way
      const r = bbox(prev), px = prev.x * UW, py = prev.y * UH, into = w.links.find(l => l.to === prev.id && l.from), q = into && w.blocks.find(o => o.id === into.from);
      const side = d => [sn(px + d * (r.w / 2 + 56 + wd / 2)), sn(py)], below = [sn(px), sn(py + r.h / 2 + 50 + ht / 2)];
      const d = q && Math.abs(q.x - prev.x) * UW > Math.abs(q.y - prev.y) * UH ? Math.sign(prev.x - q.x) : q ? (px > UW / 2 ? -1 : 1) : 1;
      [x, y] = [side(d), below, side(-d)].find(c => free(c[0], c[1])) || nearest(below[0], below[1]) || side(d);
    } else {
      const m = insets(); [x, y] = world([stage.clientWidth / 2, m.t + (stage.clientHeight - m.t - m.b) / 2]);
      if (!w.blocks.length) x = Math.min(x, 120);
      x = sn(x); y = sn(y);
      if (!free(x, y)) [x, y] = nearest(x, y) || [x, y];
    }
    const b = newBlock(it.kind || 'rect', x, y, wd, ht, it.label);
    w.blocks.push(b);
    if (prev) w.links.push({id: uid('l'), from: prev.id, to: b.id});
    tool = 'select'; sel = new Set([b.id]); closePops(); commit();
    cv.focus({preventScroll: true});
  }
  function del(){
    if (locked || !sel.size) return;
    const w = cur();
    w.blocks = w.blocks.filter(b => !sel.has(b.id));
    const left = new Set(w.blocks.map(b => b.id));
    w.links = w.links.filter(l => !sel.has(l.id) && !(l.from && !left.has(l.from)) && !(l.to && !left.has(l.to)));
    w.strokes = w.strokes.filter(s => !sel.has(s.id));
    sel = new Set(); commit();
  }
  function copy(){
    const w = cur(), by = byId(w), ids = new Set(sel); if (!ids.size) return false;
    const links = w.links.filter(l => ids.has(l.id) || (l.from && l.to && ids.has(l.from) && ids.has(l.to)));
    clip = {
      b: w.blocks.filter(b => ids.has(b.id)).map(b => ({...b})), s: w.strokes.filter(s => ids.has(s.id)).map(s => ({...s, p: s.p.map(p => p.slice())})),
      l: links.map(l => { const c = {...l}, e = linkEnds(l, by);   // an end whose block is not copied stays where it was
        if (e && l.from && !ids.has(l.from)) { delete c.from; c.x1 = r5(e[0][0] / UW); c.y1 = r5(e[0][1] / UH); }
        if (e && l.to && !ids.has(l.to)) { delete c.to; c.x2 = r5(e[1][0] / UW); c.y2 = r5(e[1][1] / UH); }
        return c; }),
    };
    pasteN = 0; return true;
  }
  function paste(){
    if (locked || !clip) return;
    const w = cur(), d = 20 * ++pasteN, dx = d / UW, dy = d / UH, map = new Map(), out = new Set();
    for (const b of clip.b) { const n = {...b, id: uid('b'), x: r5(b.x + dx), y: r5(b.y + dy)}; map.set(b.id, n.id); w.blocks.push(n); out.add(n.id); }
    for (const s of clip.s) { const n = {...s, id: uid('s'), p: s.p.map(([x, y]) => [x + dx, y + dy])}; w.strokes.push(n); out.add(n.id); }
    for (const l of clip.l) {
      const n = {...l, id: uid('l')};
      if (n.from) n.from = map.get(n.from); else { n.x1 = r5(n.x1 + dx); n.y1 = r5(n.y1 + dy); }
      if (n.to) n.to = map.get(n.to); else { n.x2 = r5(n.x2 + dx); n.y2 = r5(n.y2 + dy); }
      w.links.push(n); out.add(n.id);
    }
    tool = 'select'; sel = out; commit();
  }
  function duplicate(){ const keep = clip, n = pasteN; if (copy()) paste(); clip = keep; pasteN = n; }
  function nudge(dx, dy){
    if (locked || !sel.size) return;
    const w = cur();
    for (const id of sel) moveItem(find(w, id), find(w, id)?.o, dx, dy);
    commit(true);
  }
  function moveItem(f, from, dx, dy){                    // f: the live item; from: its state when the drag began
    if (!f) return; const o = f.o, fx = dx / UW, fy = dy / UH;
    if (f.t === 'b') { o.x = r5(from.x + fx); o.y = r5(from.y + fy); }
    else if (f.t === 's') o.p = from.p.map(([x, y]) => [x + fx, y + fy]);
    else { if (from.x1 != null && !o.from) { o.x1 = r5(from.x1 + fx); o.y1 = r5(from.y1 + fy); } if (from.x2 != null && !o.to) { o.x2 = r5(from.x2 + fx); o.y2 = r5(from.y2 + fy); } }
  }
  const snapSel = w => new Map([...sel].map(id => { const f = find(w, id); return [id, f && JSON.parse(JSON.stringify(f.o))]; }));
  function setStyle(key, val){
    if (locked) return;
    if (!sel.size) { defaults[key] = val; redraw(); uiSig = ''; return; }   // nothing picked: this is how the next shape will look
    const w = cur();
    for (const id of sel) {
      const f = find(w, id); if (!f) continue; const o = f.o;
      if (f.t === 's') { if (key === 'c') o.c = val; if (key === 'sw') o.w = {1: 2, 2: 4, 3: 9}[val]; continue; }
      if (key === 'fill' || key === 'fs') { if (f.t !== 'b' || (key === 'fill' && kindOf(o) === 'text')) continue; }
      if (key === 'dash' && f.t === 'b' && kindOf(o) === 'text') continue;
      o[key] = val;
      if (key === 'fs' && kindOf(o) === 'text') { const [wd, ht] = measureText(o, prefs.sketch); o.w = r5(wd / UW); o.h = r5(ht / UH); }
    }
    commit();
  }
  function clearAll(){
    const w = cur(); w.strokes = []; w.blocks = []; w.links = []; sel = new Set(); connectFrom = null; closePops(); commit();
  }
  function saveImage(){
    const c = exportCanvas(K.S.idx); if (!c) return;
    c.toBlob(b => { if (!b) return; const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `interview-question-${K.S.idx + 1}-whiteboard.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }, 'image/png');
  }

  /* ---------- pointer input (mouse, pen, touch) ---------- */
  function cancelOp(){
    if (!op) return;
    const dirty = ['move', 'resize', 'end', 'make', 'link', 'pen'].includes(op.t);
    op = null;
    if (dirty) { restore(hist().last); const w = cur(); sel = new Set([...sel].filter(id => find(w, id))); }
    redraw();
  }
  function handleAt(w, s){ return handles(w).find(h => Math.hypot(h.p[0] - s[0], h.p[1] - s[1]) <= 11) || null; }
  function down(e){
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) { cancelOp(); const [a, b] = [...pointers.values()]; op = {t: 'pinch', d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], k: view.k, tx: view.tx, ty: view.ty}; return; }
    if (pointers.size > 2) return;
    if (editing) endEdit(true);
    closePops();
    cv.focus({preventScroll: true});
    try { cv.setPointerCapture(e.pointerId); } catch (x) {}
    syncExternal();
    const w = cur(), s = sxy(e), p = world(s), tol = (e.pointerType === 'touch' ? 14 : 7) / view.k;
    if (e.button === 1 || spaceDown || tool === 'hand' || locked) { op = {t: 'pan', s: [e.clientX, e.clientY], tx: view.tx, ty: view.ty}; cv.style.cursor = 'grabbing'; e.preventDefault(); return; }
    if (e.button !== 0) return;
    if (tool === 'select') {
      const h = handleAt(w, s);
      if (h?.t === 'end') { op = {t: 'end', l: h.l, which: h.which}; return; }
      if (h) { op = {t: 'resize', h: h.id, orig: snapSel(w), b0: selBox(w), text: onlyText(w)}; return; }
      const id = hitTest(w, p, tol);
      if (id) {
        if (e.shiftKey) { sel.has(id) ? sel.delete(id) : sel.add(id); redraw(); return; }
        if (!sel.has(id)) sel = new Set([id]);
        op = {t: 'move', p0: p, s0: s, orig: snapSel(w), moved: false};
      } else {
        if (!e.shiftKey) sel = new Set();
        op = {t: 'band', p0: p, p1: p, base: new Set(sel)};
      }
    } else if (SHAPE_TOOLS.includes(tool)) op = {t: 'make', kind: tool, p0: [sn(p[0], e), sn(p[1], e)], s0: s, b: null, mouse: e.pointerType === 'mouse'};
    else if (tool === 'text') op = {t: 'text', p};
    else if (tool === 'arrow' || tool === 'line') {
      const a = blockAt(w, p, tol / 2), l = {id: uid('l')};
      if (a) l.from = a.id; else { l.x1 = r5(sn(p[0], e) / UW); l.y1 = r5(sn(p[1], e) / UH); }
      l.x2 = r5(p[0] / UW); l.y2 = r5(p[1] / UH);
      if (tool === 'line') l.arrow = false;
      if (defaults.c !== 'ink') l.c = defaults.c; if (defaults.sw !== 2) l.sw = defaults.sw; if (defaults.dash) l.dash = 1;
      w.links.push(l); op = {t: 'link', l, s0: s, startBlock: a?.id || null, target: null};
    } else if (tool === 'pen') {
      const st = {id: uid('s'), c: defaults.c, w: {1: 2, 2: 4, 3: 9}[defaults.sw], erase: false, p: [[p[0] / UW, p[1] / UH]]};
      w.strokes.push(st); op = {t: 'pen', st};
    } else if (tool === 'eraser') { op = {t: 'erase', ids: new Set(), at: s}; const id = hitTest(w, p, tol + 3 / view.k); if (id) op.ids.add(id); }
    redraw();
  }
  function move(e){
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [e.clientX, e.clientY]);
    const w = cur(), s = sxy(e), p = world(s);
    if (!op) { hoverAt(w, s, p); return; }
    if (op.t === 'pinch') {
      if (pointers.size < 2) return;
      const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], r = cv.getBoundingClientRect();
      const k = Math.max(view.fit * .2, Math.min(view.fit * 8, op.k * d / op.d)), q = k / op.k, ox = op.c[0] - r.left, oy = op.c[1] - r.top;
      view.k = k; view.tx = (c[0] - r.left) - (ox - op.tx) * q; view.ty = (c[1] - r.top) - (oy - op.ty) * q; view.auto = false; redraw(); return;
    }
    if (op.t === 'pan') { view.tx = op.tx + e.clientX - op.s[0]; view.ty = op.ty + e.clientY - op.s[1]; view.auto = false; redraw(); return; }
    if (op.t === 'move') {
      if (!op.moved && Math.hypot(s[0] - op.s0[0], s[1] - op.s0[1]) < 4) return;
      op.moved = true;
      const dx = sn(p[0] - op.p0[0], e), dy = sn(p[1] - op.p0[1], e);
      for (const [id, from] of op.orig) moveItem(find(w, id), from, dx, dy);
    } else if (op.t === 'band') {
      op.p1 = p;
      const x0 = Math.min(op.p0[0], p[0]), y0 = Math.min(op.p0[1], p[1]), x1 = Math.max(op.p0[0], p[0]), y1 = Math.max(op.p0[1], p[1]), by = byId(w);
      sel = new Set(op.base);
      for (const o of [...w.blocks, ...w.links, ...w.strokes.filter(x => !x.erase)]) { const b = boxOf(w, o.id, by); if (b && b.x >= x0 && b.y >= y0 && b.x + b.w <= x1 && b.y + b.h <= y1) sel.add(o.id); }
    } else if (op.t === 'resize') resize(w, p, e);
    else if (op.t === 'end') {
      const l = op.l, other = op.which ? l.from : l.to, tg = blockAt(w, p, 3 / view.k, other);
      op.target = tg?.id || null;
      if (op.which) { delete l.to; l.x2 = r5((tg ? p[0] : sn(p[0], e)) / UW); l.y2 = r5((tg ? p[1] : sn(p[1], e)) / UH); }
      else { delete l.from; l.x1 = r5((tg ? p[0] : sn(p[0], e)) / UW); l.y1 = r5((tg ? p[1] : sn(p[1], e)) / UH); }
    } else if (op.t === 'make') {
      if (!op.b && Math.hypot(s[0] - op.s0[0], s[1] - op.s0[1]) < 5) return;
      if (!op.b) { op.b = newBlock(op.kind, 0, 0, 10, 10); w.blocks.push(op.b); }
      let x1 = sn(p[0], e), y1 = sn(p[1], e); const [x0, y0] = op.p0;
      if (e.shiftKey) { const m = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)); x1 = x0 + Math.sign(x1 - x0 || 1) * m; y1 = y0 + Math.sign(y1 - y0 || 1) * m; }
      setBox(op.b, (x0 + x1) / 2, (y0 + y1) / 2, Math.max(6, Math.abs(x1 - x0)), Math.max(6, Math.abs(y1 - y0)));
    } else if (op.t === 'link') {
      const l = op.l, tg = blockAt(w, p, 3 / view.k, l.from);
      op.target = tg?.id || null; l.x2 = r5((tg ? p[0] : sn(p[0], e)) / UW); l.y2 = r5((tg ? p[1] : sn(p[1], e)) / UH);
    } else if (op.t === 'pen') {
      const evs = e.getCoalescedEvents?.();
      for (const ev of evs?.length ? evs : [e]) { const q = world(sxy(ev)), last = op.st.p[op.st.p.length - 1]; if (Math.hypot(q[0] - last[0] * UW, q[1] - last[1] * UH) * view.k >= 1.5) op.st.p.push([r5(q[0] / UW), r5(q[1] / UH)]); }
    } else if (op.t === 'erase') { op.at = s; const id = hitTest(w, p, (e.pointerType === 'touch' ? 14 : 9) / view.k); if (id) op.ids.add(id); }
    redraw();
  }
  function resize(w, p, e){
    const {b0, h, orig} = op, MIN = 14;
    let x0 = b0.x, y0 = b0.y, x1 = b0.x + b0.w, y1 = b0.y + b0.h; const px = sn(p[0], e), py = sn(p[1], e);
    if (h.includes('w')) x0 = Math.min(px, x1 - MIN); if (h.includes('e')) x1 = Math.max(px, x0 + MIN);
    if (h.includes('n')) y0 = Math.min(py, y1 - MIN); if (h.includes('s')) y1 = Math.max(py, y0 + MIN);
    let sx = b0.w > 1 ? (x1 - x0) / b0.w : 1, sy = b0.h > 1 ? (y1 - y0) / b0.h : 1;
    if ((e.shiftKey || op.text) && h.length === 2) {
      const s = op.text ? sy : Math.max(sx, sy); sx = sy = s;
      if (h.includes('w')) x0 = x1 - b0.w * s; else x1 = x0 + b0.w * s;
      if (h.includes('n')) y0 = y1 - b0.h * s; else y1 = y0 + b0.h * s;
    }
    const mx = x => x0 + (x - b0.x) * sx, my = y => y0 + (y - b0.y) * sy;
    for (const [id, from] of orig) {
      const f = find(w, id); if (!f || !from) continue; const o = f.o;
      if (f.t === 'b') {
        const [wd, ht] = bsize(from), text = kindOf(from) === 'text', q = Math.min(sx, sy);
        setBox(o, mx(from.x * UW), my(from.y * UH), Math.max(4, wd * (text ? q : sx)), Math.max(4, ht * (text ? q : sy)));
        if (text) o.fs = Math.max(8, Math.round((from.fs || 19) * q * 10) / 10);
      } else if (f.t === 's') o.p = from.p.map(([x, y]) => [mx(x * UW) / UW, my(y * UH) / UH]);
      else { if (from.x1 != null && !o.from) { o.x1 = r5(mx(from.x1 * UW) / UW); o.y1 = r5(my(from.y1 * UH) / UH); } if (from.x2 != null && !o.to) { o.x2 = r5(mx(from.x2 * UW) / UW); o.y2 = r5(my(from.y2 * UH) / UH); } }
    }
    op.moved = true;
  }
  function up(e){
    pointers.delete(e.pointerId);
    try { cv.releasePointerCapture(e.pointerId); } catch (x) {}
    if (!op) return;
    const o = op, w = cur(), s = sxy(e), p = world(s);
    if (o.t === 'pinch') { if (pointers.size < 2) op = null; return; }
    op = null;
    if (o.t === 'pan') { cursor(); return; }
    if (e.type === 'pointercancel') { op = o; cancelOp(); return; }
    if (o.t === 'make') {
      let b = o.b;
      if (!b) { const d = o.kind === 'rect' ? [130, 72] : o.kind === 'ellipse' ? [120, 76] : [120, 90]; b = newBlock(o.kind, o.p0[0], o.p0[1], d[0], d[1]); w.blocks.push(b); }
      else { const [wd, ht] = bsize(b); if (wd < 16 || ht < 16) setBox(b, b.x * UW, b.y * UH, Math.max(16, wd), Math.max(16, ht)); }
      tool = 'select'; sel = new Set([b.id]); commit();
      if (o.mouse) edit(b, true);
      return;
    }
    if (o.t === 'text') {
      const b = newBlock('text', p[0], p[1], 120, 30); w.blocks.push(b); edit(b, true); return;
    }
    if (o.t === 'link') {
      const l = o.l, short = Math.hypot(s[0] - o.s0[0], s[1] - o.s0[1]) < 6;
      if (short) {                                       // a click, not a drag: click one shape, then the one it feeds
        w.links = w.links.filter(x => x !== l);
        const here = o.startBlock;
        if (here && connectFrom && connectFrom !== here) { const n = {...l, from: connectFrom, to: here}; delete n.x1; delete n.y1; delete n.x2; delete n.y2; w.links.push(n); connectFrom = null; }
        else connectFrom = here && connectFrom !== here ? here : null;
      } else {
        connectFrom = null;
        if (o.target) { l.to = o.target; delete l.x2; delete l.y2; }
        if (l.from && l.to && w.links.some(x => x !== l && x.from === l.from && x.to === l.to)) w.links = w.links.filter(x => x !== l);
      }
      commit(); return;
    }
    if (o.t === 'end') {
      const l = o.l;
      if (o.target) { if (o.which) { l.to = o.target; delete l.x2; delete l.y2; } else { l.from = o.target; delete l.x1; delete l.y1; } }
      commit(); return;
    }
    if (o.t === 'pen') { K.S.typedAt = Date.now(); commit(); return; }
    if (o.t === 'erase') {
      if (o.ids.size) { const keep = sel; sel = o.ids; del(); sel = keep; }
      redraw(); return;
    }
    if (o.t === 'move' || o.t === 'resize') { if (o.moved) commit(); else redraw(); return; }
    redraw();
  }
  const CURSORS = {nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize'};
  function cursor(c){
    cv.style.cursor = c || (locked || tool === 'hand' || spaceDown ? 'grab' : tool === 'select' ? 'default' : tool === 'text' ? 'text' : tool === 'eraser' ? 'cell' : 'crosshair');
  }
  function hoverAt(w, s, p){
    if (locked || spaceDown) return cursor();
    if (tool === 'select') {
      const h = handleAt(w, s);
      if (h) return cursor(h.t === 'end' ? 'move' : CURSORS[h.id]);
      return cursor(hitTest(w, p, 7 / view.k) ? 'move' : 'default');
    }
    if (tool === 'arrow' || tool === 'line') { const b = blockAt(w, p, 3 / view.k)?.id || null; if (b !== hover) { hover = b; redraw(); } }
    cursor();
  }
  function dbl(e){
    if (locked) return;
    const w = cur(), p = world(sxy(e)), id = hitTest(w, p, 7 / view.k), f = id && find(w, id);
    if (f?.t === 'b') { edit(f.o); return; }
    if (!f && tool === 'select') { const b = newBlock('text', p[0], p[1], 120, 30); w.blocks.push(b); edit(b, true); }
  }
  function wheel(e){
    if (!(e.ctrlKey || e.metaKey)) return;               // plain scrolling still scrolls the page
    e.preventDefault();
    const s = sxy(e); zoomAt(s[0], s[1], Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * .012));
  }
  function key(e){
    if (!bp || ui.board.hidden) return;
    const ae = document.activeElement;
    if (!bp.contains(ae)) return;
    if (ae === ed) return;                               // typing a label: the editor has its own keys
    if (ae && (/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) || ae.isContentEditable)) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key.length === 1 ? e.key.toLowerCase() : e.key, done = () => { e.preventDefault(); e.stopPropagation(); };
    if (k === 'Escape') {
      if (ui.pops().some(x => !x.hidden)) { closePops(); return done(); }
      if (op) { cancelOp(); return done(); }
      if (connectFrom || sel.size || tool !== 'select') { connectFrom = null; sel = new Set(); if (!locked) tool = 'select'; redraw(); return done(); }
      return;
    }
    if (mod && (k === '=' || k === '+')) { zoomBy(1.2); return done(); }
    if (mod && k === '-') { zoomBy(1 / 1.2); return done(); }
    if (mod && k === '0') { fitPage(); return done(); }
    if (!mod && e.shiftKey && k === '!') { zoomFit(); return done(); }
    if (k === ' ' && ae === cv) { spaceDown = true; cursor(); return done(); }
    if (locked) return;
    if (mod) {
      if (k === 'z') { undo(e.shiftKey); return done(); }
      if (k === 'y') { undo(true); return done(); }
      if (k === 'd') { duplicate(); return done(); }
      if (k === 'c') { if (copy()) done(); return; }
      if (k === 'x') { if (copy()) { del(); done(); } return; }
      if (k === 'v') { if (clip) { paste(); done(); } return; }
      if (k === 'a') { const w = cur(); tool = 'select'; sel = new Set([...w.blocks, ...w.links, ...w.strokes.filter(s => !s.erase)].map(o => o.id)); redraw(); return done(); }
      return;
    }
    if (e.altKey) return;
    if (k === 'Delete' || k === 'Backspace') { if (sel.size) { del(); done(); } return; }
    if (k === 'Enter' && ae === cv && sel.size === 1) { const f = find(cur(), [...sel][0]); if (f?.t === 'b') { edit(f.o); done(); } return; }
    const arrows = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[k];
    if (arrows && sel.size && ae === cv) { const q = e.shiftKey ? 10 : prefs.snap ? 5 : 1; nudge(arrows[0] * q, arrows[1] * q); return done(); }
    const tl = {v: 'select', h: 'hand', r: 'rect', o: 'ellipse', d: 'diamond', a: 'arrow', l: 'line', p: 'pen', t: 'text', e: 'eraser'}[k];
    if (tl && !e.shiftKey) { setTool(tl); cursor(); return done(); }
  }

  /* ---------- the tools around the board ---------- */
  const ic = p => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const I = {
    select: ic('<path d="M5.5 3.5l13 7.6-5.6 1.7-2.3 5.7z"/>'),
    hand: ic('<path d="M8 12.5V6.2a1.4 1.4 0 0 1 2.8 0V11m0-.5V4.6a1.4 1.4 0 0 1 2.8 0V11m0-.4V5.9a1.4 1.4 0 0 1 2.8 0v6.2m0-2.3a1.4 1.4 0 0 1 2.8 0v4.7c0 3.9-2.6 6.5-6.4 6.5-2.7 0-4.3-1.200-5.700-3.400L4.300 13.900a1.4 1.4 0 0 1 2.400-1.500L8 14.300"/>'),
    rect: ic('<rect x="3.5" y="6" width="17" height="12" rx="2"/>'),
    ellipse: ic('<ellipse cx="12" cy="12" rx="8.5" ry="6.5"/>'),
    diamond: ic('<path d="M12 3.5l8.500 8.500-8.500 8.500L3.500 12z"/>'),
    arrow: ic('<path d="M5 19L19 5M11 5h8v8"/>'),
    line: ic('<path d="M5 19L19 5"/>'),
    pen: ic('<path d="M4 20l1.200-4.300L16.400 4.500a2.100 2.100 0 0 1 3 3L8.200 18.700z M14.500 6.400l3 3"/>'),
    text: ic('<path d="M5 7V5h14v2M12 5v14M9 19h6"/>'),
    eraser: ic('<path d="M8.500 19L4.200 14.700a1.500 1.500 0 0 1 0-2.100l8-8a1.500 1.500 0 0 1 2.100 0l5.400 5.400a1.500 1.500 0 0 1 0 2.100L12.800 19zM8.700 8.300l7 7M12.800 19H20"/>'),
    lib: ic('<rect x="3.500" y="3.500" width="7" height="7" rx="1.500"/><rect x="13.500" y="3.500" width="7" height="7" rx="1.500"/><rect x="3.500" y="13.500" width="7" height="7" rx="1.500"/><path d="M17 14v6M14 17h6"/>'),
    undo: ic('<path d="M8.500 5.500L4 10l4.500 4.500M4 10h10a5.500 5.500 0 0 1 0 11h-3"/>'),
    redo: ic('<path d="M15.500 5.500L20 10l-4.500 4.500M20 10H10a5.500 5.500 0 0 0 0 11h3"/>'),
    minus: ic('<path d="M6 12h12"/>'), plus: ic('<path d="M6 12h12M12 6v12"/>'),
    fit: ic('<path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4"/><rect x="8.500" y="9" width="7" height="6" rx="1"/>'),
    grid: ic('<path d="M4 9h16M4 15h16M9 4v16M15 4v16"/>'),
    snap: ic('<path d="M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4zM6 8h4M14 8h4"/>'),
    sketch: ic('<path d="M3 15c2.500-8 5-8 6.500-2s3 5 4.500 0 3.500-6 7-3"/>'),
    save: ic('<path d="M12 4v11M7.500 10.500L12 15l4.500-4.500M5 19.500h14"/>'),
    trash: ic('<path d="M4.500 7h15M9.500 7V4.500h5V7M6.500 7l1 12.500h9l1-12.500M10.200 10.500v6M13.800 10.500v6"/>'),
    dup: ic('<rect x="8.500" y="8.500" width="11" height="11" rx="2"/><path d="M5.500 15.500h-1v-11h11v1"/>'),
  };
  const mini = p => `<svg viewBox="0 0 40 30" width="40" height="30" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const boxed = s => mini(`<rect x="4" y="5" width="32" height="20" rx="3"/><text x="20" y="19" text-anchor="middle" font-size="${s.length > 3 ? 9 : 10.5}" font-weight="700" fill="currentColor" stroke="none" font-family="system-ui,sans-serif">${s}</text>`);
  const GLYPH = {
    Mixer: mini('<circle cx="20" cy="15" r="10"/><path d="M13 8l14 14M27 8L13 22"/>'),
    Adder: mini('<circle cx="20" cy="15" r="10"/><path d="M24 10.500h-7.500l4 4.500-4 4.500H24"/>'),
    LNA: mini('<path d="M10 4l21 11-21 11z"/><path d="M3 15h7M31 15h6"/>'),
    PA: mini('<path d="M8 2.5l24 12.500-24 12.500z"/><path d="M2 15h6M32 15h6"/>'),
    Antenna: mini('<path d="M11 4h18l-9 11zM20 4v23"/>'),
    Oscillator: mini('<circle cx="20" cy="15" r="10"/><path d="M14 15c2-6 4-6 6 0s4 6 6 0"/>'),
  };
  const btn = (act, icon, label, keyHint, extra = '') => `<button type="button" class="bp-b" data-act="${act}" aria-label="${esc(t(label))}${keyHint ? ` (${keyHint})` : ''}" data-tip="${esc(t(label))}"${keyHint ? ` data-key="${keyHint}" aria-keyshortcuts="${keyHint.split(' ')[0]}"` : ''} ${extra}>${icon}</button>`;
  const MAC = /Mac|iPhone|iPad/.test(navigator.platform || '');
  const CMD = MAC ? '⌘' : 'Ctrl+';
  function build(){
    ui.board = $('wbBoard');
    bp = document.createElement('div'); bp.className = 'bp'; bp.id = 'bp';
    const toolBtn = (id, label, k) => btn('tool:' + id, I[id], label, k, 'aria-pressed="false"');
    bp.innerHTML = `<div class="bp-main">
      <div class="bp-stage" id="bpStage">
        <canvas class="bp-canvas" id="bpCanvas" tabindex="0" aria-label="${esc(t('Whiteboard: draw with the mouse, a pen or a finger'))}"></canvas>
        <textarea class="bp-edit" id="bpEdit" hidden rows="1" spellcheck="false" aria-label="${esc(t('Label'))}"></textarea>
      </div>
      <div class="bp-top bp-tray" id="bpTop" role="toolbar" aria-label="${esc(t('Drawing tools'))}">
        ${toolBtn('select', 'Select and move', 'V')}${toolBtn('hand', 'Move the board', 'H')}<i class="bp-sep"></i>
        ${toolBtn('rect', 'Rectangle', 'R')}${toolBtn('ellipse', 'Ellipse', 'O')}${toolBtn('diamond', 'Diamond', 'D')}${toolBtn('arrow', 'Arrow', 'A')}${toolBtn('line', 'Line', 'L')}${toolBtn('pen', 'Pen', 'P')}${toolBtn('text', 'Text', 'T')}${toolBtn('eraser', 'Eraser', 'E')}<i class="bp-sep"></i>
        ${btn('lib', I.lib, 'Block library', '', 'aria-expanded="false" aria-controls="bpLib"')}
      </div>
      <div class="bp-pop bp-lib" id="bpLib" hidden role="group" aria-label="${esc(t('DSP and RF blocks'))}">
        <b class="bp-h">${esc(t('DSP and RF blocks'))}</b>
        <div class="bp-tiles">${LIB.map((it, i) => `<button type="button" class="bp-tile" data-act="lib:${i}">${GLYPH[it.name] || boxed(it.label)}<span>${esc(GLYPH[it.name] && !/^(LNA|PA)$/.test(it.name) ? t(it.name) : it.name)}</span></button>`).join('')}</div>
        <b class="bp-h">${esc(t('More blocks'))}</b>
        <div class="bp-chips">${MORE.map((s, i) => `<button type="button" class="bp-chip" data-act="more:${i}">${esc(s)}</button>`).join('')}</div>
      </div>
      <div class="bp-bottom" id="bpBottom">
        <div class="bp-tray bp-g1">${btn('undo', I.undo, 'Undo', CMD + 'Z')}${btn('redo', I.redo, 'Redo', (MAC ? '⇧⌘' : 'Ctrl+Shift+') + 'Z')}<i class="bp-sep"></i>
          ${btn('zout', I.minus, 'Zoom out', CMD + '−')}<button type="button" class="bp-b bp-zoom" data-act="z100" id="bpZoom" aria-label="${esc(t('Reset zoom'))}" data-tip="${esc(t('Reset zoom'))}" data-key="${CMD}0">100%</button>${btn('zin', I.plus, 'Zoom in', CMD + '+')}${btn('zfit', I.fit, 'Zoom to fit', '⇧1')}</div>
        <div class="bp-tray bp-g2">${btn('grid', I.grid, 'Grid', '', 'aria-pressed="false"')}${btn('snap', I.snap, 'Snap to grid', '', 'aria-pressed="false"')}${btn('sketch', I.sketch, 'Hand-drawn style', '', 'aria-pressed="false"')}<i class="bp-sep"></i>
          ${btn('save', I.save, 'Save image', '')}${btn('clear', I.trash, 'Clear the board', '', 'aria-expanded="false" aria-controls="bpConfirm"')}</div>
      </div>
      <div class="bp-pop bp-confirm" id="bpConfirm" hidden role="alertdialog" aria-labelledby="bpConfirmT">
        <b id="bpConfirmT">${esc(t('Clear the whole whiteboard?'))}</b><span>${esc(t('You can undo this.'))}</span>
        <div class="bp-row"><button type="button" class="bp-btn" data-act="clear-no">${esc(t('Cancel'))}</button><button type="button" class="bp-btn bp-danger" data-act="clear-yes">${esc(t('Clear'))}</button></div>
      </div>
      </div>
      <div class="bp-style bp-tray" id="bpStyle" role="toolbar" aria-label="${esc(t('Style'))}">
        <div class="bp-sec" data-sec="c" role="group" aria-label="${esc(t('Stroke'))}"><div class="bp-row">${Object.keys(PAL).map(c => `<button type="button" class="bp-sw" data-act="c:${c}" aria-label="${esc(t(PAL_NAME[c]))}" data-tip="${esc(t(PAL_NAME[c]))}" aria-pressed="false" style="--sw:light-dark(${PAL[c][0]},${PAL[c][1]})"></button>`).join('')}</div></div>
        <div class="bp-sec" data-sec="fill" role="group" aria-label="${esc(t('Fill'))}"><div class="bp-row">
          ${btn('fill:0', ic('<rect x="5" y="5" width="14" height="14" rx="2.500"/><path d="M6.500 17.500l11-11"/>'), 'No fill', '', 'aria-pressed="false"')}${btn('fill:1', ic('<rect x="5" y="5" width="14" height="14" rx="2.500" fill="currentColor" fill-opacity=".28"/>'), 'Tinted fill', '', 'aria-pressed="false"')}</div></div>
        <div class="bp-sec" data-sec="sw" role="group" aria-label="${esc(t('Width'))}"><div class="bp-row">
          ${[['Thin', 1.300], ['Medium', 2.600], ['Thick', 4.400]].map(([n, wd], i) => btn('sw:' + (i + 1), `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 12h14" stroke="currentColor" stroke-width="${wd}" stroke-linecap="round"/></svg>`, n, '', 'aria-pressed="false"')).join('')}</div></div>
        <div class="bp-sec" data-sec="dash" role="group" aria-label="${esc(t('Line style'))}"><div class="bp-row">
          ${btn('dash:0', ic('<path d="M4 12h16"/>'), 'Solid', '', 'aria-pressed="false"')}${btn('dash:1', ic('<path d="M4 12h3.500M10.200 12h3.500M16.500 12H20"/>'), 'Dashed', '', 'aria-pressed="false"')}</div></div>
        <div class="bp-sec" data-sec="fs" role="group" aria-label="${esc(t('Text size'))}"><div class="bp-row">
          ${FS.map(([v, s, n]) => `<button type="button" class="bp-b bp-txt" data-act="fs:${v}" aria-label="${esc(t(n))}" data-tip="${esc(t(n))}" aria-pressed="false">${s}</button>`).join('')}</div></div>
        <div class="bp-sec" data-sec="act" role="group" aria-label="${esc(t('Actions'))}"><div class="bp-row">
          ${btn('dup', I.dup, 'Duplicate', CMD + 'D')}${btn('del', I.trash, 'Delete', 'Del')}</div></div>
      </div>`;
    const hint = document.createElement('p'); hint.className = 'bp-hint'; hint.id = 'bpHint';
    ui.board.append(bp, hint); ui.board.classList.add('bp-on');
    stage = $('bpStage'); cv = $('bpCanvas'); g = cv.getContext('2d'); ed = $('bpEdit');
    Object.assign(ui, {top: $('bpTop'), lib: $('bpLib'), style: $('bpStyle'), bottom: $('bpBottom'), confirm: $('bpConfirm'), zoom: $('bpZoom'), hint, hintText: null, pops: () => [ui.lib, ui.confirm]});

    cv.addEventListener('pointerdown', down);
    cv.addEventListener('pointermove', move);
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', () => { if (hover) { hover = null; redraw(); } });
    cv.addEventListener('dblclick', dbl);
    cv.addEventListener('wheel', wheel, {passive: false});
    cv.addEventListener('contextmenu', e => { if (op) e.preventDefault(); });
    document.addEventListener('keydown', key, true);
    document.addEventListener('keyup', e => { if (e.key === ' ' && spaceDown) { spaceDown = false; cursor(); } });
    addEventListener('blur', () => { spaceDown = false; });
    ed.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); endEdit(false); }
      else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); endEdit(true); }
    });
    ed.addEventListener('input', placeEditor);
    ed.addEventListener('blur', () => setTimeout(() => { if (editing && document.activeElement !== ed) endEdit(true); }, 0));
    bp.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && bp.contains(b)) act(b.dataset.act, b); });
    document.addEventListener('pointerdown', e => { if (ui.pops().some(x => !x.hidden) && !e.target.closest('.bp-pop,[data-act=lib],[data-act=clear]')) closePops(); }, true);
    new ResizeObserver(layout).observe(stage);
    new MutationObserver(() => { if (!ui.board.hidden) { syncExternal(); layout(); } }).observe(ui.board, {attributes: true, attributeFilter: ['hidden']});
    new MutationObserver(redraw).observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']});
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redraw);
  }
  function closePops(){
    for (const p of ui.pops()) p.hidden = true;
    for (const b of bp.querySelectorAll('[aria-expanded]')) b.setAttribute('aria-expanded', 'false');
  }
  function act(a, b){
    const [name, arg] = a.split(':');
    if (name === 'tool') { setTool(arg); cv.focus({preventScroll: true}); return; }
    if (name === 'lib' && arg == null) { const open = ui.lib.hidden; closePops(); ui.lib.hidden = !open; b.setAttribute('aria-expanded', String(open)); return; }
    if (name === 'lib') return addFromLibrary(LIB[+arg]);
    if (name === 'more') return addFromLibrary({label: MORE[+arg]});
    if (name === 'c') return setStyle('c', arg);
    if (['fill', 'sw', 'dash', 'fs'].includes(name)) return setStyle(name, +arg);
    if (name === 'dup') return duplicate();
    if (name === 'del') return del();
    if (name === 'undo') return undo(false);
    if (name === 'redo') return undo(true);
    if (name === 'zout') return zoomBy(1 / 1.25);
    if (name === 'zin') return zoomBy(1.25);
    if (name === 'z100') return fitPage();
    if (name === 'zfit') return zoomFit();
    if (['grid', 'snap', 'sketch'].includes(name)) {
      prefs[name] = !prefs[name]; savePrefs();
      if (name === 'sketch') { const w = cur(); for (const x of w.blocks) if (kindOf(x) === 'text') { const [wd, ht] = measureText(x, prefs.sketch); x.w = r5(wd / UW); x.h = r5(ht / UH); } hist().last = ser(); }
      return redraw();
    }
    if (name === 'save') return saveImage();
    if (name === 'clear') { if (!hasContent(cur())) return; const open = ui.confirm.hidden; closePops(); ui.confirm.hidden = !open; b.setAttribute('aria-expanded', String(open)); if (open) ui.confirm.querySelector('[data-act=clear-no]').focus(); return; }
    if (name === 'clear-no') { closePops(); bp.querySelector('[data-act=clear]').focus(); return; }
    if (name === 'clear-yes') { clearAll(); cv.focus({preventScroll: true}); }
  }
  let uiSig = '';
  function refreshUI(){
    const w = cur(), h = hist(), first = sel.size ? find(w, [...sel][0]) : null;
    const kinds = new Set([...sel].map(id => find(w, id)?.t).filter(Boolean));
    const showStyle = !locked;
    let v = {...defaults};
    if (first) {
      const o = first.o;
      v = first.t === 's' ? {c: PAL[o.c] ? o.c : LEGACY[o.c] || '', sw: o.w <= 2 ? 1 : o.w <= 5 ? 2 : 3, fill: 0, dash: 0, fs: 0}
        : {c: o.c || 'ink', fill: o.fill ? 1 : 0, sw: o.sw || 2, dash: o.dash ? 1 : 0, fs: first.t === 'b' ? (o.fs || 19) : 0};
    }
    const has = sel.size ? {fill: kinds.has('b') && [...sel].some(id => { const f = find(w, id); return f?.t === 'b' && kindOf(f.o) !== 'text'; }), dash: kinds.has('b') || kinds.has('l'), fs: kinds.has('b'), act: true}
      : {fill: !['arrow', 'line', 'pen', 'text'].includes(tool), dash: tool !== 'pen' && tool !== 'text', fs: !['arrow', 'line', 'pen'].includes(tool), act: false};
    const zoom = Math.round(view.k / view.fit * 100) + '%';
    const sig = JSON.stringify([tool, locked, showStyle, v, has, h.undo.length > 0, h.redo.length > 0, zoom, prefs, sel.size, hasContent(w), ui.hintText]);
    if (sig === uiSig) return; uiSig = sig;
    for (const b of bp.querySelectorAll('[data-act^="tool:"]')) b.setAttribute('aria-pressed', String(b.dataset.act === 'tool:' + tool));
    ui.top.hidden = locked; ui.style.hidden = !showStyle;
    for (const s of ui.style.querySelectorAll('[data-sec]')) { const k = s.dataset.sec, off = k in has && !has[k]; s.classList.toggle('bp-off', off); for (const x of s.querySelectorAll('button')) x.disabled = off; }
    for (const k of ['c', 'fill', 'sw', 'dash', 'fs']) for (const b of ui.style.querySelectorAll(`[data-act^="${k}:"]`)) b.setAttribute('aria-pressed', String(b.dataset.act === `${k}:${v[k]}`));
    const set = (a, off) => { const b = bp.querySelector(`[data-act="${a}"]`); if (b) b.disabled = off; };
    set('undo', locked || !h.undo.length); set('redo', locked || !h.redo.length); set('clear', locked || !hasContent(w)); set('save', !hasContent(w));
    for (const k of ['grid', 'snap', 'sketch']) bp.querySelector(`[data-act="${k}"]`).setAttribute('aria-pressed', String(!!prefs[k]));
    set('snap', locked);
    ui.zoom.textContent = zoom;
    bp.classList.toggle('bp-locked', locked);
    ui.hint.textContent = locked ? t('Read-only: this answer has been submitted.') : ui.hintText || t('Drag to draw a shape; double-click it to label it. Arrows stick to the shapes they touch. Space-drag or two fingers to move around.');
    cursor();
  }

  /* ---------- joining board.js ---------- */
  function hook(){
    const tab0 = B.tab;
    B.tab = name => { tab0(name); if (name === 'board') { syncExternal(); layout(); redraw(); } };
    B.canvas = (i = K.S.idx, width) => exportCanvas(i, width);
    B.png = (i = K.S.idx, width) => exportCanvas(i, width)?.toDataURL('image/png') || null;
    B.diagram = (i = K.S.idx) => diagramText(i);
    B.note = s => { ui.hintText = s || null; redraw(); };
    B.pro = {redraw: () => { syncExternal(); redraw(); }, fit: zoomFit, tool: setTool,
      // for tests and other add-ons: where a board point (0..1) is in the window, and what is going on
      toClient: (x, y) => { const r = cv.getBoundingClientRect(), q = screen([x * UW, y * UH]); return [r.left + q[0], r.top + q[1]]; },
      state: () => ({tool, selected: [...sel], zoom: view.k / view.fit, locked, editing, sketch: prefs.sketch, undo: hist().undo.length, redo: hist().redo.length}),
      ai: {apply: aiApply, accept: aiAccept, clear: aiClear, count: (i = K.S.idx) => { const a = B.work(i).ai; return a ? a.blocks.length + a.links.length : 0; },
        shown: v => { if (v != null) { prefs.ai = !!v; savePrefs(); redraw(); } return prefs.ai; }},
      snapshot};
    // The PDF report is built inside board.js with its own picture of each board: swap in the full one before printing
    const print0 = window.print;
    window.print = function(){
      const box = $('wbPrint');
      if (!box) return print0.call(window);
      const waits = [];
      box.querySelectorAll('.pp-q').forEach((sec, i) => {
        let c = null; try { c = exportCanvas(i, 1200); } catch (e) {}
        const ans = sec.querySelector('.pp-answer'); let img = ans?.nextElementSibling?.nextElementSibling;
        const mine = img?.matches?.('img.pp-board') && ans.nextElementSibling.tagName === 'H3' ? img : null;
        if (!c) return;
        if (mine) img = mine;
        else if (ans) { const h3 = document.createElement('h3'); h3.textContent = K.tr('Whiteboard'); img = document.createElement('img'); img.className = 'pp-board'; img.alt = K.tr('Whiteboard'); ans.after(h3, img); }
        else return;
        img.src = c.toDataURL('image/png'); if (img.decode) waits.push(img.decode().catch(() => {}));
      });
      Promise.all(waits).then(() => print0.call(window));
    };
    let lastIdx = -1;
    document.addEventListener('k101:phase', e => {
      const {phase, idx} = e.detail || {};
      if (phase === 'setup') { H = {}; lastIdx = -1; }
      if (!['ask', 'think', 'fb'].includes(phase)) return;
      const was = locked; locked = phase === 'fb';
      if (idx !== lastIdx) { lastIdx = idx; endEdit(false); op = null; sel = new Set(); connectFrom = null; tool = locked ? 'hand' : 'select'; view.auto = true; ui.hintText = null; closePops(); layout(); }
      else if (was !== locked) { endEdit(true); op = null; sel = new Set(); tool = locked ? 'hand' : 'select'; }
      redraw();
    });
    locked = K.S.phase === 'fb';
  }
  function fonts(){                                      // the board's lettering: redraw when the font is ready
    const read = () => { const v = getComputedStyle(bp).getPropertyValue('--lc-hand').trim(); if (v) HAND = v; redraw(); };
    css.addEventListener('load', () => { read(); layout(); document.fonts?.load(`600 20px ${HAND}`).then(redraw, () => {}); });
    read();
    if (document.fonts) {
      document.fonts.load('600 20px "K101 Hand"').then(redraw, () => {});
      if (/^ar/.test(document.documentElement.lang)) document.fonts.load('600 20px "K101 Hand"', 'بت').then(redraw, () => {});   // the Arabic face, for Arabic labels
      document.fonts.ready.then(redraw);
      document.fonts.addEventListener?.('loadingdone', redraw);
    }
  }
  (async () => {
    for (let n = 0; !(window.K101Board && $('wbBoard')) && n < 600; n++) await new Promise(r => setTimeout(r, 50));
    B = window.K101Board;
    if (!B || !$('wbBoard')) return;
    build(); hook(); fonts(); layout(); redraw();
  })();
})();
