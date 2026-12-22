/*
 * mlite-worker.js: a small Octave-compatible interpreter for the Interview Prep code pad.
 * Our own code, no dependencies. No eval / new Function (the page CSP forbids them):
 * tokenizer -> recursive-descent parser -> tree-walking evaluator.
 *
 * Runs as a classic Web Worker: postMessage({code}) -> one reply {out, plots, error}.
 * From Node: const {run} = require('./mlite-worker.js'); run(code) -> {out, plots, error}.
 *
 * Supported subset:
 *  - values: real/complex 2-D double matrices (column-major), char row strings, logicals,
 *    function handles (@(x) ..., @sin), simple cells ({'a','b'}, c{k}).
 *  - syntax: [ ] literals (spaces, commas, ;, newlines), ranges a:b and a:s:b, Octave operator
 *    precedence, ' and .' transpose, indexing with end, :, logical masks; indexed assignment
 *    that grows arrays; deletion x(i) = []; [a,b] = f(...); if/elseif/else, for, while,
 *    break, continue, switch/case/otherwise, try/catch, local functions, % and %{ %} comments,
 *    ... continuation, command syntax (hold on, grid on, close all, clear, format long).
 *  - built-ins: elementary math, reductions (sum/mean/std/max/sort/...), linear algebra
 *    (inv, det, \, /, ^, norm, kron), fft/ifft (radix-2, DFT, Bluestein), conv, filter, xcorr,
 *    windows, interp1, polyfit/polyval, erfc/qfunc/awgn, printf-style output and plotting
 *    (plot, stem, scatter, semilogy, title, xlabel, ylabel, legend, grid, hold, figure).
 */
'use strict';

// ===== Values ===============================================================
class MError extends Error { constructor(msg) { super(msg); this.line = null; } }
const fail = (msg) => { throw new MError(msg); };
const BREAK = { signal: 'break' }, CONTINUE = { signal: 'continue' }, RETURN = { signal: 'return' }, STOP = { signal: 'stop' };
const COLON = { colon: true };
const EPS = 2.220446049250313e-16;
const OUT_LIMIT = 200 * 1024, MAX_POINTS = 20000, MAX_ELEMS = 5e7;
let WARN = () => {};

function M(rows, cols, re, im) { return { rows, cols, re: re || new Float64Array(rows * cols), im: im || null }; }
const S = (x) => M(1, 1, Float64Array.of(x));
const Cx = (re, im) => (im === 0 ? S(re) : M(1, 1, Float64Array.of(re), Float64Array.of(im)));
const B = (x) => { const v = S(x ? 1 : 0); v.logical = true; return v; };
function Str(s) { const v = M(s.length ? 1 : 0, s.length); for (let k = 0; k < s.length; k++) v.re[k] = s.charCodeAt(k); v.char = true; return v; }
const numel = (v) => v.rows * v.cols;
const isScalar = (v) => v.rows === 1 && v.cols === 1;
const isVec = (v) => v.rows === 1 || v.cols === 1;
const isCell = (v) => !!v && v.cell === true;
const isFH = (v) => !!v && v.fh === true;
const isNum = (v) => !!v && !v.cell && !v.fh;
function narrow(v) { if (v.im && v.im.every((x) => x === 0)) v.im = null; return v; }
function clone(v) {
  const c = M(v.rows, v.cols, Float64Array.from(v.re), v.im ? Float64Array.from(v.im) : null);
  if (v.char) c.char = true; if (v.logical) c.logical = true; return c;
}
const rowv = (arr) => M(1, arr.length, Float64Array.from(arr));
const colv = (arr) => M(arr.length, 1, Float64Array.from(arr));
const shaped = (v, arr) => (v.rows === 1 ? rowv(arr) : colv(arr));
function num(v, name) { if (!isNum(v)) fail(`${name || 'Argument'} must be numeric.`); return v; }
function scal(v, name) { if (!isNum(v) || numel(v) < 1) fail(`${name || 'Argument'} must be a numeric scalar.`); return v.re[0]; }
function need(args, n, name) { if (args.length < n) fail(`Not enough input arguments for '${name}'.`); return args; }
function charLines(v) {
  const lines = [];
  for (let r = 0; r < v.rows; r++) { let s = ''; for (let c = 0; c < v.cols; c++) s += String.fromCharCode(v.re[r + c * v.rows]); lines.push(s); }
  return lines;
}
function toStr(v) {
  if (isNum(v) && v.char) return charLines(v).join('\n');
  if (isNum(v)) return num2strJS(v);
  fail('Expected a character vector.');
}
function charRows(lines) {
  const w = Math.max(0, ...lines.map((l) => l.length)), R = lines.length, v = M(R, w);
  lines.forEach((l, r) => { const p = l.padEnd(w); for (let c = 0; c < w; c++) v.re[r + c * R] = p.charCodeAt(c); });
  v.char = true; return v;
}
function truthy(v) {
  if (!isNum(v)) fail('Conditions must be numeric or logical.');
  const n = numel(v); if (!n) return false;
  for (let k = 0; k < n; k++) if (v.re[k] === 0 && !(v.im && v.im[k] !== 0)) return false;
  return true;
}
function elem(v, k) { const e = v.im ? Cx(v.re[k], v.im[k]) : S(v.re[k]); if (v.char) e.char = true; if (v.logical) e.logical = true; return e; }

// ===== Tokenizer ============================================================
const KEYWORDS = new Set(['if', 'elseif', 'else', 'end', 'for', 'parfor', 'while', 'break', 'continue', 'switch', 'case',
  'otherwise', 'function', 'return', 'try', 'catch', 'endif', 'endfor', 'endwhile', 'endfunction', 'endswitch', 'end_try_catch']);
const CMD_WORDS = new Set(['hold', 'grid', 'close', 'clear', 'clearvars', 'clc', 'format', 'axis', 'figure', 'more',
  'warning', 'clf', 'pkg', 'rng', 'box']);
const perr = (line, msg) => { const e = new MError(msg); e.line = line; return e; };

function tokenize(src) {
  const toks = [], stack = [], n = src.length;
  let i = 0, line = 1, ws = false;
  const top = () => stack[stack.length - 1];
  const inMat = () => stack.length > 0 && top() !== '(';
  const last = () => toks[toks.length - 1];
  const isDigit = (ch) => ch >= '0' && ch <= '9';
  const isAlpha = (ch) => /[A-Za-z_]/.test(ch || '');
  const isAlnum = (ch) => /[A-Za-z0-9_]/.test(ch || '');
  const valueEnd = (t) => !!t && (t.type === 'num' || t.type === 'id' || t.type === 'str' ||
    (t.type === 'op' && [')', ']', '}', "'", ".'"].includes(t.value)) || (t.type === 'kw' && t.value === 'end' && stack.length > 0));
  const stmtStart = () => { const t = last(); return !t || t.type === 'nl' || (stack.length === 0 && t.type === 'op' && (t.value === ';' || t.value === ',')); };
  function emit(type, value, start, startsValue) {
    if (startsValue && inMat() && ws && valueEnd(last())) toks.push({ type: 'op', value: ',', line, pos: start, end: start });
    toks.push({ type, value, line, pos: start, end: i });
    ws = false;
    return last();
  }
  while (i < n) {
    const c = src[i], start = i;
    if (c === ' ' || c === '\t' || c === '\r') { i++; ws = true; continue; }
    if (c === '.' && src.startsWith('...', i)) {
      while (i < n && src[i] !== '\n') i++;
      if (i < n) { i++; line++; }
      ws = true; continue;
    }
    if (c === '%' || c === '#') {
      const ls = src.lastIndexOf('\n', i - 1) + 1; let le = src.indexOf('\n', i); if (le < 0) le = n;
      const t0 = src.slice(ls, le).trim();
      if (t0 === '%{' || t0 === '#{') {
        let depth = 0, p = ls, closed = false;
        while (p < n) {
          let e = src.indexOf('\n', p); if (e < 0) e = n;
          const t = src.slice(p, e).trim();
          if (t === '%{' || t === '#{') depth++; else if (t === '%}' || t === '#}') depth--;
          if (depth === 0) { i = e; closed = true; break; }
          p = e + 1; line++;
        }
        if (!closed) i = n;
        continue;
      }
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '\n') {
      i++;
      if (stack.length && top() === '(') { line++; ws = true; continue; }
      toks.push(inMat() ? { type: 'op', value: ';', line, pos: start, end: i } : { type: 'nl', line, pos: start, end: i });
      line++; ws = false; continue;
    }
    if (isDigit(c) || (c === '.' && isDigit(src[i + 1] || ''))) {
      let j = i;
      while (isDigit(src[j] || '')) j++;
      if (src[j] === '.' && !/[*/\\^']/.test(src[j + 1] || '') && !src.startsWith('...', j)) { j++; while (isDigit(src[j] || '')) j++; }
      if (/[eE]/.test(src[j] || '') && (isDigit(src[j + 1] || '') || (/[+-]/.test(src[j + 1] || '') && isDigit(src[j + 2] || '')))) {
        j += 2; while (isDigit(src[j] || '')) j++;
      }
      const value = parseFloat(src.slice(i, j));
      let imag = false;
      if (/[ij]/.test(src[j] || '') && !isAlnum(src[j + 1])) { imag = true; j++; }
      i = j;
      emit('num', value, start, true).imag = imag;
      continue;
    }
    if (isAlpha(c)) {
      let j = i; while (isAlnum(src[j])) j++;
      let word = src.slice(i, j);
      if (KEYWORDS.has(word)) {
        if (word.startsWith('end')) word = 'end';
        if (word === 'parfor') word = 'for';
        i = j; emit('kw', word, start, word === 'end'); continue;
      }
      if (CMD_WORDS.has(word) && stack.length === 0 && stmtStart()) {
        let k = j; while (src[k] === ' ' || src[k] === '\t') k++;
        if (k > j && k < n && /[A-Za-z0-9\-']/.test(src[k]) && src[k] !== '=' && !(src[k + 1] === '=' && src[k + 2] !== '=')) {
          let e = k; while (e < n && !/[;,\n%]/.test(src[e])) e++;
          const args = src.slice(k, e).trim().split(/\s+/).filter(Boolean).map((a) => a.replace(/^'(.*)'$/, '$1'));
          i = e; emit('cmd', word, start, false).args = args; continue;
        }
      }
      i = j; emit('id', word, start, true); continue;
    }
    if (c === "'" || c === '"') {
      if (c === "'" && valueEnd(last()) && !(inMat() && ws)) { i++; emit('op', "'", start, false); continue; }
      let j = i + 1, s = '';
      for (;;) {
        if (j >= n || src[j] === '\n') throw perr(line, 'String is not terminated.');
        if (src[j] === c) { if (src[j + 1] === c) { s += c; j += 2; continue; } break; }
        s += src[j++];
      }
      i = j + 1; emit('str', s, start, true); continue;
    }
    const two = src.substr(i, 2);
    if (['.*', './', '.\\', '.^', ".'", '==', '~=', '!=', '<=', '>=', '&&', '||'].includes(two)) {
      i += 2; emit('op', two === '!=' ? '~=' : two, start, false); continue;
    }
    if ('+-*/\\^<>&|~!=()[]{},;:@'.includes(c)) {
      i++;
      let sv = '([{@~!'.includes(c);
      if ((c === '+' || c === '-') && inMat() && ws && !/\s/.test(src[i] || ' ')) sv = true;
      emit('op', c === '!' ? '~' : c, start, sv);
      if ('([{'.includes(c)) stack.push(c);
      else if (')]}'.includes(c)) stack.pop();
      continue;
    }
    throw perr(line, `Invalid character '${c}'.`);
  }
  toks.push({ type: 'eof', line, pos: n, end: n });
  return toks;
}

// ===== Parser ===============================================================
class Parser {
  constructor(toks, src) { this.t = toks; this.p = 0; this.src = src; this.inIndex = 0; }
  peek(k = 0) { return this.t[Math.min(this.p + k, this.t.length - 1)]; }
  next() { return this.t[this.p++]; }
  isOp(v, k = 0) { const t = this.peek(k); return t.type === 'op' && t.value === v; }
  isKw(v) { const t = this.peek(); return t.type === 'kw' && (v === undefined || t.value === v); }
  expectOp(v) { if (!this.isOp(v)) this.fail(`Expected '${v}'`); return this.next(); }
  expectId() { const t = this.peek(); if (t.type !== 'id') this.fail('Expected a name'); this.p++; return t.value; }
  fail(msg) {
    const t = this.peek();
    const near = t.type === 'eof' ? 'end of input' : t.type === 'nl' ? 'end of line' : `'${this.src.slice(t.pos, t.end)}'`;
    throw perr(t.line, `Parse error: ${msg} near ${near}.`);
  }
  skipSeps() { while (this.peek().type === 'nl' || this.isOp(';') || this.isOp(',')) this.p++; }

  parseProgram() {
    const body = [], funcs = Object.create(null);
    for (;;) {
      this.skipSeps();
      if (this.peek().type === 'eof') break;
      if (this.isKw('function')) { const f = this.parseFunction(); funcs[f.name] = f; continue; }
      body.push(this.parseStatement());
    }
    return { body, funcs };
  }
  parseFunction() {
    const line = this.next().line; let outs = [], name;
    if (this.isOp('[')) {
      this.next();
      while (!this.isOp(']')) { if (this.isOp(',')) { this.next(); continue; } outs.push(this.expectId()); }
      this.next(); this.expectOp('='); name = this.expectId();
    } else {
      name = this.expectId();
      if (this.isOp('=')) { this.next(); outs = [name]; name = this.expectId(); }
    }
    const params = [];
    if (this.isOp('(')) {
      this.next();
      while (!this.isOp(')')) {
        if (this.isOp(',')) { this.next(); continue; }
        if (this.isOp('~')) { this.next(); params.push('~'); continue; }
        params.push(this.expectId());
      }
      this.next();
    }
    const body = this.parseBlock(['end', 'function']);
    if (this.isKw('end')) this.next();
    return { name, params, outs, body, line };
  }
  parseBlock(terms) {
    const out = [];
    for (;;) {
      this.skipSeps();
      const t = this.peek();
      if (t.type === 'eof') { if (terms.includes('function')) return out; this.fail("Missing 'end'"); }
      if (t.type === 'kw' && terms.includes(t.value)) return out;
      out.push(this.parseStatement());
    }
  }
  parseStatement() {
    const t = this.peek(), line = t.line;
    let s;
    if (t.type === 'kw') {
      switch (t.value) {
        case 'if': s = this.parseIf(); break;
        case 'for': s = this.parseFor(); break;
        case 'while': { this.next(); const cond = this.parseExpr(); const body = this.parseBlock(['end']); this.next(); s = { type: 'while', cond, body }; break; }
        case 'switch': s = this.parseSwitch(); break;
        case 'try': s = this.parseTry(); break;
        case 'break': case 'continue': case 'return': this.next(); s = { type: t.value }; break;
        default: this.fail('Unexpected keyword');
      }
      s.line = line; return s;
    }
    if (t.type === 'cmd') { this.next(); s = { type: 'cmd', name: t.value, args: t.args }; }
    else if (this.isOp('[') && this.isMultiAssign()) s = this.parseMultiAssign();
    else s = this.parseAssignOrExpr();
    s.line = line;
    s.print = this.endStatement();
    return s;
  }
  endStatement() {
    const t = this.peek();
    if (t.type === 'op' && t.value === ';') { this.next(); return false; }
    if (t.type === 'op' && t.value === ',') { this.next(); return true; }
    if (t.type === 'nl') { this.next(); return true; }
    if (t.type === 'eof' || t.type === 'kw') return true;
    this.fail('Invalid syntax');
  }
  parseIf() {
    this.next();
    const clauses = []; let elseBody = null;
    clauses.push({ cond: this.parseExpr(), body: this.parseBlock(['elseif', 'else', 'end']) });
    for (;;) {
      const k = this.next().value;
      if (k === 'elseif') clauses.push({ cond: this.parseExpr(), body: this.parseBlock(['elseif', 'else', 'end']) });
      else if (k === 'else') elseBody = this.parseBlock(['end']);
      else break;
    }
    return { type: 'if', clauses, elseBody };
  }
  parseFor() {
    this.next();
    const paren = this.isOp('(') && this.peek(1).type === 'id' && this.isOp('=', 2);
    if (paren) this.next();
    const v = this.expectId(); this.expectOp('=');
    const expr = this.parseExpr();
    if (paren) this.expectOp(')');
    const body = this.parseBlock(['end']); this.next();
    return { type: 'for', var: v, expr, body };
  }
  parseSwitch() {
    this.next();
    const subject = this.parseExpr(), cases = []; let otherwise = null;
    for (;;) {
      this.skipSeps();
      if (this.isKw('case')) { this.next(); const value = this.parseExpr(); cases.push({ value, body: this.parseBlock(['case', 'otherwise', 'end']) }); }
      else if (this.isKw('otherwise')) { this.next(); otherwise = this.parseBlock(['case', 'otherwise', 'end']); }
      else if (this.isKw('end')) { this.next(); break; }
      else this.fail("Expected 'case', 'otherwise' or 'end'");
    }
    return { type: 'switch', subject, cases, otherwise };
  }
  parseTry() {
    this.next();
    const body = this.parseBlock(['catch', 'end']); let id = null, cbody = [];
    if (this.isKw('catch')) {
      this.next();
      const n1 = this.peek(1);
      if (this.peek().type === 'id' && (n1.type === 'nl' || n1.type === 'eof' || (n1.type === 'op' && (n1.value === ';' || n1.value === ',')))) id = this.next().value;
      cbody = this.parseBlock(['end']);
    }
    this.next();
    return { type: 'try', body, id, cbody };
  }
  isMultiAssign() {
    let d = 0, k = 0;
    for (;; k++) {
      const t = this.peek(k);
      if (t.type === 'eof' || t.type === 'nl') return false;
      if (t.type === 'op') {
        if ('([{'.includes(t.value)) d++;
        else if (')]}'.includes(t.value)) { d--; if (d === 0) break; }
      }
    }
    return this.isOp('=', k + 1);
  }
  parseMultiAssign() {
    this.next(); const lhs = [];
    while (!this.isOp(']')) {
      if (this.isOp(',')) { this.next(); continue; }
      if (this.isOp('~')) { this.next(); lhs.push(null); continue; }
      lhs.push(this.expectId());
    }
    this.next(); this.expectOp('=');
    return { type: 'multi', lhs, rhs: this.parseExpr() };
  }
  parseAssignOrExpr() {
    const t = this.peek();
    if (t.type === 'id') {
      const save = this.p; this.next();
      let args = null;
      try { if (this.isOp('(')) args = this.parseArgs(); } catch (e) { this.p = save; return { type: 'expr', expr: this.parseExpr() }; }
      if (this.isOp('=')) { this.next(); return { type: 'assign', name: t.value, args, rhs: this.parseExpr() }; }
      this.p = save;
    }
    return { type: 'expr', expr: this.parseExpr() };
  }
  parseExpr() { return this.parseOrOr(); }
  leftAssoc(sub, ops, mk) {
    let a = sub();
    while (this.peek().type === 'op' && ops.includes(this.peek().value)) { const op = this.next().value; a = mk(op, a, sub()); }
    return a;
  }
  parseOrOr() { return this.leftAssoc(() => this.parseAndAnd(), ['||'], (op, a, b) => ({ type: 'oror', a, b })); }
  parseAndAnd() { return this.leftAssoc(() => this.parseOr(), ['&&'], (op, a, b) => ({ type: 'andand', a, b })); }
  parseOr() { return this.leftAssoc(() => this.parseAnd(), ['|'], (op, a, b) => ({ type: 'bin', op, a, b })); }
  parseAnd() { return this.leftAssoc(() => this.parseCmp(), ['&'], (op, a, b) => ({ type: 'bin', op, a, b })); }
  parseCmp() { return this.leftAssoc(() => this.parseRange(), ['==', '~=', '<', '<=', '>', '>='], (op, a, b) => ({ type: 'bin', op, a, b })); }
  parseRange() {
    const a = this.parseAdd();
    if (!this.isOp(':')) return a;
    this.next();
    const b = this.parseAdd();
    if (this.isOp(':')) { this.next(); return { type: 'range', a, s: b, b: this.parseAdd() }; }
    return { type: 'range', a, s: null, b };
  }
  parseAdd() { return this.leftAssoc(() => this.parseMul(), ['+', '-'], (op, a, b) => ({ type: 'bin', op, a, b })); }
  parseMul() { return this.leftAssoc(() => this.parseUnary(), ['*', '/', '\\', '.*', './', '.\\'], (op, a, b) => ({ type: 'bin', op, a, b })); }
  parseUnary() {
    if (this.isOp('-') || this.isOp('+') || this.isOp('~')) { const op = this.next().value; return { type: 'un', op, a: this.parseUnary() }; }
    return this.parsePower();
  }
  parsePower() {
    let a = this.parsePostfix();
    while (this.isOp('^') || this.isOp('.^')) { const op = this.next().value; a = { type: 'bin', op, a, b: this.parsePowOperand() }; }
    return a;
  }
  parsePowOperand() {
    if (this.isOp('-') || this.isOp('+') || this.isOp('~')) { const op = this.next().value; return { type: 'un', op, a: this.parsePowOperand() }; }
    return this.parsePostfix();
  }
  parsePostfix() {
    let a = this.parsePrimary();
    for (;;) {
      if (this.isOp('(')) { if (a.type !== 'id') this.fail('Invalid indexing'); a = { type: 'call', name: a.name, args: this.parseArgs(')') }; continue; }
      if (this.isOp('{') && a.type === 'id') { a = { type: 'cellidx', name: a.name, args: this.parseArgs('}') }; continue; }
      if (this.isOp("'") || this.isOp(".'")) { const op = this.next().value; a = { type: 'post', op, a }; continue; }
      break;
    }
    return a;
  }
  parseArgs(close = ')') {
    this.next(); const args = []; this.inIndex++;
    if (!this.isOp(close)) {
      for (;;) {
        if (this.isOp(':') && (this.isOp(',', 1) || this.isOp(close, 1))) { this.next(); args.push({ type: 'colon' }); }
        else args.push(this.parseExpr());
        if (this.isOp(',')) { this.next(); continue; }
        break;
      }
    }
    this.inIndex--; this.expectOp(close);
    return args;
  }
  parsePrimary() {
    const t = this.peek();
    if (t.type === 'num') { this.next(); return { type: 'num', v: t.value, imag: t.imag }; }
    if (t.type === 'str') { this.next(); return { type: 'str', v: t.value }; }
    if (t.type === 'id') { this.next(); return { type: 'id', name: t.value }; }
    if (t.type === 'kw' && t.value === 'end' && this.inIndex > 0) { this.next(); return { type: 'end' }; }
    if (t.type === 'op') {
      if (t.value === '(') { this.next(); const e = this.parseExpr(); this.expectOp(')'); return e.type === 'id' ? { type: 'paren', e } : e; }
      if (t.value === '[' || t.value === '{') return this.parseMatrix(t.value === '[' ? ']' : '}');
      if (t.value === '@') {
        this.next();
        if (!this.isOp('(')) return { type: 'fhandle', name: this.expectId() };
        this.next(); const params = [];
        while (!this.isOp(')')) { if (this.isOp(',')) { this.next(); continue; } params.push(this.expectId()); }
        this.next();
        const bodyStart = this.peek().pos, saved = this.inIndex; this.inIndex = 0;
        const body = this.parseExpr(); this.inIndex = saved;
        const src = `@(${params.join(', ')}) ${this.src.slice(bodyStart, this.t[this.p - 1].end)}`;
        return { type: 'anon', params, body, src };
      }
    }
    this.fail('Invalid expression');
  }
  parseMatrix(close) {
    this.next(); const rows = []; let row = [];
    for (;;) {
      if (this.isOp(close)) { this.next(); break; }
      if (this.isOp(';')) { this.next(); if (row.length) rows.push(row); row = []; continue; }
      if (this.isOp(',')) { this.next(); continue; }
      if (this.peek().type === 'eof') this.fail(`Missing '${close}'`);
      row.push(this.parseExpr());
    }
    if (row.length) rows.push(row);
    return { type: close === ']' ? 'matrix' : 'cell', rows };
  }
}

// ===== Arithmetic ===========================================================
const cmul = (a, b, c, d) => [a * c - b * d, a * d + b * c];
const cdiv = (a, b, c, d) => { if (d === 0) return [a / c, b / c]; const den = c * c + d * d; return [(a * c + b * d) / den, (b * c - a * d) / den]; };
const cexp = (a, b) => { const m = Math.exp(a); return b === 0 ? [m, 0] : [m * Math.cos(b), m * Math.sin(b)]; };
const clog = (a, b) => [Math.log(Math.hypot(a, b)), Math.atan2(b, a)];
const csqrt = (a, b) => {
  if (b === 0) return a >= 0 ? [Math.sqrt(a), 0] : [0, Math.sqrt(-a)];
  const re = Math.sqrt((Math.hypot(a, b) + a) / 2); return [re, b / (2 * re)];
};
function cpow(ar, ai, br, bi) {
  if (bi === 0 && Number.isInteger(br) && Math.abs(br) <= 64) {
    let r = [1, 0]; for (let k = 0; k < Math.abs(br); k++) r = cmul(r[0], r[1], ar, ai);
    return br < 0 ? cdiv(1, 0, r[0], r[1]) : r;
  }
  if (ar === 0 && ai === 0) return br === 0 && bi === 0 ? [1, 0] : [0, 0];
  const [lr, li] = clog(ar, ai);
  return cexp(br * lr - bi * li, bi * lr + br * li);
}
function bdim(x, y) { if (x === y) return x; if (x === 1) return y; if (y === 1) return x; fail('Matrix dimensions must agree.'); }

// Element-wise binary op with scalar and row/column broadcasting.
function ew(a, b, fr, fc, opts) {
  if (!isNum(a) || !isNum(b)) fail('Operator not supported for cell arrays or function handles.');
  const R = bdim(a.rows, b.rows), Cn = bdim(a.cols, b.cols), n = R * Cn, out = M(R, Cn);
  const logical = !!(opts && opts.logical), cx = !!fc && (!!(a.im || b.im) || !!(opts && opts.force));
  const ra = a.rows === 1 ? 0 : 1, ca = a.cols === 1 ? 0 : a.rows, rb = b.rows === 1 ? 0 : 1, cb = b.cols === 1 ? 0 : b.rows;
  if (cx && !logical) out.im = new Float64Array(n);
  let k = 0;
  for (let c = 0; c < Cn; c++) {
    for (let r = 0; r < R; r++, k++) {
      const ia = r * ra + c * ca, ib = r * rb + c * cb;
      if (!cx) out.re[k] = fr(a.re[ia], b.re[ib]);
      else {
        const z = fc(a.re[ia], a.im ? a.im[ia] : 0, b.re[ib], b.im ? b.im[ib] : 0);
        if (logical) out.re[k] = z ? 1 : 0; else { out.re[k] = z[0]; out.im[k] = z[1]; }
      }
    }
  }
  if (logical) out.logical = true;
  return out.im ? narrow(out) : out;
}
const LOG = { logical: true };
function power(a, b) {
  let force = false;
  if (!a.im && !b.im && a.re.some((x) => x < 0) && b.re.some((y) => !Number.isInteger(y))) force = true;
  return ew(a, b, Math.pow, cpow, force ? { force: true } : null);
}
function binop(op, a, b) {
  switch (op) {
    case '+': return ew(a, b, (x, y) => x + y, (p, q, r, s) => [p + r, q + s]);
    case '-': return ew(a, b, (x, y) => x - y, (p, q, r, s) => [p - r, q - s]);
    case '.*': return ew(a, b, (x, y) => x * y, cmul);
    case './': return ew(a, b, (x, y) => x / y, cdiv);
    case '.\\': return ew(a, b, (x, y) => y / x, (p, q, r, s) => cdiv(r, s, p, q));
    case '.^': return power(a, b);
    case '*': return isScalar(a) || isScalar(b) ? binop('.*', a, b) : matmul(a, b);
    case '/': return isScalar(b) ? binop('./', a, b) : trans(solve(trans(b, true), trans(a, true)), true);
    case '\\': return isScalar(a) ? binop('.\\', a, b) : solve(a, b);
    case '^': return mpower(a, b);
    case '==': return ew(a, b, (x, y) => x === y, (p, q, r, s) => p === r && q === s, LOG);
    case '~=': return ew(a, b, (x, y) => x !== y, (p, q, r, s) => p !== r || q !== s, LOG);
    case '<': return ew(a, b, (x, y) => x < y, null, LOG);
    case '<=': return ew(a, b, (x, y) => x <= y, null, LOG);
    case '>': return ew(a, b, (x, y) => x > y, null, LOG);
    case '>=': return ew(a, b, (x, y) => x >= y, null, LOG);
    case '&': return ew(a, b, (x, y) => x !== 0 && y !== 0, null, LOG);
    case '|': return ew(a, b, (x, y) => x !== 0 || y !== 0, null, LOG);
  }
  fail(`Unknown operator '${op}'.`);
}
function unop(op, v) {
  num(v);
  if (op === '+') { const c = clone(v); c.char = c.logical = false; return c; }
  if (op === '-') { const c = clone(v); c.char = c.logical = false; for (let k = 0; k < c.re.length; k++) { c.re[k] = -c.re[k]; if (c.im) c.im[k] = -c.im[k]; } return c; }
  return mapR(v, (x, y) => (x === 0 && y === 0 ? 1 : 0), true);
}
function trans(v, conj) {
  if (isCell(v)) { const c = { cell: true, rows: v.cols, cols: v.rows, items: [] }; for (let r = 0; r < v.rows; r++) for (let k = 0; k < v.cols; k++) c.items[k + r * v.cols] = v.items[r + k * v.rows]; return c; }
  num(v);
  const R = v.rows, Cn = v.cols, out = M(Cn, R);
  if (v.im) out.im = new Float64Array(R * Cn);
  for (let c = 0; c < Cn; c++) for (let r = 0; r < R; r++) {
    out.re[c + r * Cn] = v.re[r + c * R];
    if (v.im) out.im[c + r * Cn] = conj ? -v.im[r + c * R] : v.im[r + c * R];
  }
  if (v.char) out.char = true; if (v.logical) out.logical = true;
  return out;
}
function matmul(a, b) {
  num(a); num(b);
  if (a.cols !== b.rows) fail('Inner matrix dimensions must agree.');
  const R = a.rows, K = a.cols, Cn = b.cols, out = M(R, Cn), cx = !!(a.im || b.im);
  if (cx) out.im = new Float64Array(R * Cn);
  for (let c = 0; c < Cn; c++) for (let k = 0; k < K; k++) {
    const br = b.re[k + c * K], bi = b.im ? b.im[k + c * K] : 0;
    if (br === 0 && bi === 0) continue;
    for (let r = 0; r < R; r++) {
      const ar = a.re[r + k * R], ai = a.im ? a.im[r + k * R] : 0;
      out.re[r + c * R] += ar * br - ai * bi;
      if (cx) out.im[r + c * R] += ar * bi + ai * br;
    }
  }
  return cx ? narrow(out) : out;
}
function eyeM(r, c) { const v = M(r, c); for (let k = 0; k < Math.min(r, c); k++) v.re[k + k * r] = 1; return v; }
// Gaussian elimination with partial pivoting (complex-capable).
function gauss(A, Bm) {
  if (A.rows !== A.cols) fail('Matrix must be square.');
  const n = A.rows, m = Bm.cols;
  const ar = new Float64Array(n * n), ai = new Float64Array(n * n), br = new Float64Array(n * m), bi = new Float64Array(n * m);
  let scale = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) { ar[r * n + c] = A.re[r + c * n]; ai[r * n + c] = A.im ? A.im[r + c * n] : 0; scale = Math.max(scale, Math.hypot(ar[r * n + c], ai[r * n + c])); }
    for (let c = 0; c < m; c++) { br[r * m + c] = Bm.re[r + c * n]; bi[r * m + c] = Bm.im ? Bm.im[r + c * n] : 0; }
  }
  const swap = (arr, w, x, y) => { for (let c = 0; c < w; c++) { const t = arr[x * w + c]; arr[x * w + c] = arr[y * w + c]; arr[y * w + c] = t; } };
  let det = [1, 0], singular = false;
  for (let k = 0; k < n; k++) {
    let p = k, best = -1;
    for (let r = k; r < n; r++) { const mag = Math.hypot(ar[r * n + k], ai[r * n + k]); if (mag > best) { best = mag; p = r; } }
    if (best <= scale * n * EPS) singular = true;
    if (p !== k) { swap(ar, n, p, k); swap(ai, n, p, k); swap(br, m, p, k); swap(bi, m, p, k); det = [-det[0], -det[1]]; }
    const pr = ar[k * n + k], pi = ai[k * n + k];
    det = cmul(det[0], det[1], pr, pi);
    if (pr === 0 && pi === 0) continue;
    for (let r = k + 1; r < n; r++) {
      const [fr, fi] = cdiv(ar[r * n + k], ai[r * n + k], pr, pi);
      if (fr === 0 && fi === 0) continue;
      for (let c = k; c < n; c++) { const [x, y] = cmul(fr, fi, ar[k * n + c], ai[k * n + c]); ar[r * n + c] -= x; ai[r * n + c] -= y; }
      for (let c = 0; c < m; c++) { const [x, y] = cmul(fr, fi, br[k * m + c], bi[k * m + c]); br[r * m + c] -= x; bi[r * m + c] -= y; }
    }
  }
  const X = M(n, m); X.im = new Float64Array(n * m);
  for (let c = 0; c < m; c++) for (let r = n - 1; r >= 0; r--) {
    let sr = br[r * m + c], si = bi[r * m + c];
    for (let k = r + 1; k < n; k++) { const [x, y] = cmul(ar[r * n + k], ai[r * n + k], X.re[k + c * n], X.im[k + c * n]); sr -= x; si -= y; }
    const [qr, qi] = cdiv(sr, si, ar[r * n + r], ai[r * n + r]);
    X.re[r + c * n] = qr; X.im[r + c * n] = qi;
  }
  return { X: narrow(X), det, singular };
}
function solve(A, Bm) {
  num(A); num(Bm);
  if (A.rows !== Bm.rows) fail('Matrix dimensions must agree.');
  if (A.rows > A.cols) { const At = trans(A, true); return solve(matmul(At, A), matmul(At, Bm)); }
  if (A.rows < A.cols) fail('Underdetermined systems are not supported.');
  const g = gauss(A, Bm);
  if (g.singular) WARN('Matrix is singular to working precision.');
  return g.X;
}
function inv(A) {
  num(A); if (A.rows !== A.cols) fail('Matrix must be square.');
  const g = gauss(A, eyeM(A.rows, A.rows));
  if (g.singular) { WARN('Matrix is singular to working precision.'); const v = M(A.rows, A.cols); v.re.fill(Infinity); return v; }
  return g.X;
}
function mpower(a, b) {
  if (isScalar(a) && isScalar(b)) return power(a, b);
  if (isScalar(b) && a.rows === a.cols && !b.im && Number.isInteger(b.re[0])) {
    let p = Math.abs(b.re[0]), base = b.re[0] < 0 ? inv(a) : a, res = eyeM(a.rows, a.rows);
    while (p > 0) { if (p % 2 === 1) res = matmul(res, base); base = matmul(base, base); p = Math.floor(p / 2); }
    return res;
  }
  fail('Matrix power needs a square matrix and an integer exponent; use .^ for element-wise power.');
}
function makeRange(a, s, b) {
  if (s === 0 || Number.isNaN(a + s + b) || (s > 0 && a > b) || (s < 0 && a < b)) return M(1, 0);
  const q = (b - a) / s, tol = Math.max(3 * EPS * Math.max(Math.abs(a), Math.abs(b)) / Math.abs(s), 1e-10);
  const n = Math.floor(q + tol) + 1;
  if (!Number.isFinite(n) || n > MAX_ELEMS) fail('Range has too many elements.');
  const v = M(1, n);
  for (let k = 0; k < n; k++) v.re[k] = a + k * s;
  if (n > 1 && (s > 0 ? v.re[n - 1] > b : v.re[n - 1] < b)) v.re[n - 1] = b;
  return v;
}
function concat(rows) {
  let anyChar = false; const built = [];
  for (const row of rows) {
    const items = [];
    for (const v of row) {
      if (!isNum(v)) fail('Only numeric and char values can be concatenated with [ ].');
      if (v.char) anyChar = true;
      if (numel(v)) items.push(v);
    }
    if (!items.length) continue;
    const R = items[0].rows; let Cn = 0, cx = false, lg = true;
    for (const v of items) { if (v.rows !== R) fail('Dimensions of arrays being concatenated are not consistent.'); Cn += v.cols; cx = cx || !!v.im; lg = lg && !!v.logical; }
    const out = M(R, Cn); if (cx) out.im = new Float64Array(R * Cn);
    let off = 0;
    for (const v of items) { out.re.set(v.re, off); if (v.im) out.im.set(v.im, off); off += v.re.length; }
    out.logical = lg; built.push(out);
  }
  let res;
  if (!built.length) res = M(0, 0);
  else if (built.length === 1) res = built[0];
  else {
    const Cn = built[0].cols; let R = 0, cx = false, lg = true;
    for (const b of built) { if (b.cols !== Cn) fail('Dimensions of arrays being concatenated are not consistent.'); R += b.rows; cx = cx || !!b.im; lg = lg && b.logical; }
    res = M(R, Cn); if (cx) res.im = new Float64Array(R * Cn);
    let r0 = 0;
    for (const b of built) {
      for (let c = 0; c < Cn; c++) for (let r = 0; r < b.rows; r++) {
        res.re[r0 + r + c * R] = b.re[r + c * b.rows];
        if (b.im) res.im[r0 + r + c * R] = b.im[r + c * b.rows];
      }
      r0 += b.rows;
    }
    res.logical = lg;
  }
  if (anyChar) { res.char = true; res.logical = false; }
  return res;
}

// ===== Indexing =============================================================
const range0 = (n) => Array.from({ length: n }, (_, k) => k);
function toIndex(ix, pos) {
  if (!isNum(ix)) fail('Indices must be numeric or logical.');
  if (ix.logical) { const out = []; for (let k = 0; k < ix.re.length; k++) if (ix.re[k]) out.push(k); return out; }
  const out = new Array(ix.re.length);
  for (let k = 0; k < ix.re.length; k++) {
    const x = ix.re[k];
    if (!(x >= 1 && Number.isInteger(x))) fail(`Index in position ${pos} is invalid. Array indices must be positive integers or logical values.`);
    out[k] = x - 1;
  }
  return out;
}
function gather(v, list, rows, cols) {
  const out = M(rows, cols);
  if (v.im) out.im = new Float64Array(rows * cols);
  for (let k = 0; k < list.length; k++) { out.re[k] = v.re[list[k]]; if (v.im) out.im[k] = v.im[list[k]]; }
  if (v.char) out.char = true; if (v.logical) out.logical = true;
  return out.im ? narrow(out) : out;
}
function indexRead(v, idx) {
  if (isCell(v)) {
    if (idx.length !== 1) fail('Only linear indexing of cells is supported.');
    const list = idx[0] === COLON ? range0(numel(v)) : toIndex(idx[0], 1);
    for (const k of list) if (k >= numel(v)) fail(`Index exceeds the number of array elements (${numel(v)}).`);
    return { cell: true, rows: 1, cols: list.length, items: list.map((k) => v.items[k]) };
  }
  if (idx.length === 0) return v;
  if (idx.length === 1) {
    const N = numel(v), ix = idx[0];
    if (ix === COLON) return gather(v, range0(N), N, 1);
    const list = toIndex(ix, 1);
    for (const k of list) if (k >= N) fail(`Index exceeds the number of array elements (${N}).`);
    const L = list.length;
    if (isVec(v) && !isScalar(v) && (isVec(ix) || ix.logical)) return gather(v, list, v.rows === 1 ? 1 : L, v.rows === 1 ? L : 1);
    if (ix.logical) return gather(v, list, v.rows === 1 ? 1 : L, v.rows === 1 ? L : 1);
    return gather(v, list, ix.rows, ix.cols);
  }
  for (let k = 2; k < idx.length; k++) if (idx[k] === COLON ? false : !(numel(idx[k]) === 1 && idx[k].re[0] === 1)) fail('Only 2-D indexing is supported.');
  const ri = idx[0] === COLON ? range0(v.rows) : toIndex(idx[0], 1);
  const ci = idx[1] === COLON ? range0(v.cols) : toIndex(idx[1], 2);
  for (const r of ri) if (r >= v.rows) fail(`Index in position 1 exceeds array bounds (must not exceed ${v.rows}).`);
  for (const c of ci) if (c >= v.cols) fail(`Index in position 2 exceeds array bounds (must not exceed ${v.cols}).`);
  const list = []; for (const c of ci) for (const r of ri) list.push(r + c * v.rows);
  return gather(v, list, ri.length, ci.length);
}
function resize(v, R, Cn) {
  const out = M(R, Cn);
  if (v.im) out.im = new Float64Array(R * Cn);
  for (let c = 0; c < v.cols; c++) for (let r = 0; r < v.rows; r++) {
    out.re[r + c * R] = v.re[r + c * v.rows]; if (v.im) out.im[r + c * R] = v.im[r + c * v.rows];
  }
  out.char = v.char; out.logical = v.logical; out.own = true;
  return out;
}
function deleteIndex(v, idx) {
  if (idx.length === 1) {
    const del = new Set(idx[0] === COLON ? range0(numel(v)) : toIndex(idx[0], 1));
    const keep = range0(numel(v)).filter((k) => !del.has(k));
    return v.cols === 1 && v.rows !== 1 ? gather(v, keep, keep.length, 1) : gather(v, keep, 1, keep.length);
  }
  const allR = idx[0] === COLON, allC = idx[1] === COLON;
  if (allR) { const del = new Set(toIndex(idx[1], 2)); const cs = range0(v.cols).filter((c) => !del.has(c)); return indexRead(v, [COLON, colv(cs.map((c) => c + 1))]); }
  if (allC) { const del = new Set(toIndex(idx[0], 1)); const rs = range0(v.rows).filter((r) => !del.has(r)); return indexRead(v, [colv(rs.map((r) => r + 1)), COLON]); }
  fail('A null assignment can have only one non-colon index.');
}
function assignIndex(v, idx, rhs) {
  if (!isNum(v) || !isNum(rhs)) fail('Indexed assignment is only supported for numeric and char arrays.');
  if (rhs.rows === 0 && rhs.cols === 0 && !rhs.char) return deleteIndex(v, idx);
  const wasEmpty = numel(v) === 0;
  if (!v.own) { v = clone(v); v.own = true; }
  const rn = numel(rhs);
  const mismatch = () => fail('Unable to perform assignment because the left and right sides have a different number of elements.');
  let targets;
  if (idx.length === 1) {
    const N = numel(v), list = idx[0] === COLON ? range0(N) : toIndex(idx[0], 1);
    if (rn !== 1 && rn !== list.length) mismatch();
    const max = list.length ? Math.max(...list) : -1;
    if (max >= N) {
      if (N === 0 && !(v.cols === 1 && v.rows > 0)) v = resize(v, 1, max + 1);
      else if (v.rows === 1) v = resize(v, 1, max + 1);
      else if (v.cols === 1) v = resize(v, max + 1, 1);
      else fail('Attempt to grow array along ambiguous dimension.');
    }
    targets = list;
  } else {
    const dimList = (ix, ext, rext, pos) => (ix === COLON ? range0(ext > 0 ? ext : rext) : toIndex(ix, pos));
    const ri = dimList(idx[0], v.rows, rn === 1 ? 1 : rhs.rows, 1);
    const ci = dimList(idx[1], v.cols, rn === 1 ? 1 : rhs.cols, 2);
    if (rn !== 1 && rn !== ri.length * ci.length) mismatch();
    const R = Math.max(v.rows, ri.length ? Math.max(...ri) + 1 : 0), Cn = Math.max(v.cols, ci.length ? Math.max(...ci) + 1 : 0);
    if (R !== v.rows || Cn !== v.cols) v = resize(v, R, Cn);
    targets = []; for (const c of ci) for (const r of ri) targets.push(r + c * R);
  }
  if (rhs.im && !v.im) v.im = new Float64Array(numel(v));
  for (let k = 0; k < targets.length; k++) {
    const s = rn === 1 ? 0 : k;
    v.re[targets[k]] = rhs.re[s];
    if (v.im) v.im[targets[k]] = rhs.im ? rhs.im[s] : 0;
  }
  if (wasEmpty) { v.char = !!rhs.char; v.logical = !!rhs.logical; } else v.logical = !!(v.logical && rhs.logical);
  return v.im ? narrow(v) : v;
}

// ===== Formatting ===========================================================
function expo(x, p, upper) {
  const s = x.toExponential(p).replace(/e([+-])(\d)$/, (_, sg, d) => `e${sg}0${d}`);
  return upper ? s.toUpperCase() : s;
}
function fmtNum(x) {
  if (Number.isNaN(x)) return 'NaN';
  if (!Number.isFinite(x)) return x > 0 ? 'Inf' : '-Inf';
  if (Number.isInteger(x) && Math.abs(x) < 1e10) return String(x);
  const a = Math.abs(x);
  return a >= 1e-3 && a < 1e5 ? x.toFixed(4) : expo(x, 4);
}
function fmtC(re, im) {
  const part = (x) => (!Number.isFinite(x) ? fmtNum(x) : x !== 0 && (Math.abs(x) >= 1e5 || Math.abs(x) < 1e-3) ? expo(x, 4) : x.toFixed(4));
  return part(re) + (im < 0 || Object.is(im, -0) ? ' - ' : ' + ') + part(Math.abs(im)) + 'i';
}
function fmtG(x, p, alt) {
  if (p === 0) p = 1;
  if (x === 0) return alt ? (0).toFixed(p - 1) : '0';
  const e = expo(x, p - 1), X = parseInt(e.split('e')[1], 10);
  if (X < -4 || X >= p) return alt ? e : e.replace(/\.?0+e/, 'e');
  const s = x.toFixed(p - 1 - X);
  return !alt && s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}
function matrixText(v) {
  const R = v.rows, Cn = v.cols, n = R * Cn, cells = new Array(n);
  let minW;
  if (v.im) { for (let k = 0; k < n; k++) cells[k] = fmtC(v.re[k], v.im[k]); minW = 3; }
  else {
    let allInt = true, maxA = 0;
    for (const x of v.re) if (Number.isFinite(x)) { if (!Number.isInteger(x)) allInt = false; maxA = Math.max(maxA, Math.abs(x)); }
    const mode = allInt && maxA < 1e10 ? 'i' : maxA >= 1e-3 && maxA < 1e5 ? 'f' : 'e';
    for (let k = 0; k < n; k++) {
      const x = v.re[k];
      cells[k] = !Number.isFinite(x) ? fmtNum(x) : mode === 'i' ? String(x) : mode === 'f' ? x.toFixed(4) : expo(x, 4);
    }
    minW = mode === 'i' ? 6 : mode === 'f' ? 10 : 3;
  }
  let len = 0; for (const s of cells) len = Math.max(len, s.length);
  const width = Math.max(len + 3, minW);
  let s = '';
  for (let r = 0; r < R; r++) { let line = ''; for (let c = 0; c < Cn; c++) line += cells[r + c * R].padStart(width); s += line + '\n'; }
  return s;
}
function itemText(x) {
  if (isFH(x)) return x.src;
  if (isCell(x)) return `{${x.rows}x${x.cols} cell}`;
  if (x.char) return `'${toStr(x)}'`;
  if (numel(x) === 1) return x.im ? fmtC(x.re[0], x.im[0]) : fmtNum(x.re[0]);
  return numel(x) && numel(x) <= 10 ? `[${num2strJS(x).replace(/\s+/g, ' ').trim()}]` : `[${x.rows}x${x.cols} double]`;
}
const cellText = (v) => (v.items.length ? `  {${v.items.map(itemText).join(', ')}}\n` : '  {}\n');
function showText(name, v) {
  if (isFH(v)) return `${name} =\n    ${v.src}\n`;
  if (isCell(v)) return `${name} =\n${cellText(v)}`;
  if (v.char) {
    if (v.rows <= 1) return `${name} = '${toStr(v)}'\n`;
    return `${name} =\n` + charLines(v).map((l) => `    '${l}'\n`).join('');
  }
  if (!numel(v)) return `${name} = [](${v.rows}x${v.cols})\n`;
  if (isScalar(v)) return `${name} = ${v.im ? fmtC(v.re[0], v.im[0]) : fmtNum(v.re[0])}\n`;
  return `${name} =\n${matrixText(v)}`;
}
function dispText(v) {
  if (isFH(v)) return v.src + '\n';
  if (isCell(v)) return cellText(v);
  if (v.char) return numel(v) ? toStr(v) + '\n' : '\n';
  if (!numel(v)) return '';
  if (isScalar(v)) return (v.im ? fmtC(v.re[0], v.im[0]) : fmtNum(v.re[0])) + '\n';
  return matrixText(v);
}
function num2strJS(v, prec) {
  if (v.char) return toStr(v);
  const n = numel(v); if (!n) return '';
  let maxA = 0;
  for (let k = 0; k < n; k++) { if (Number.isFinite(v.re[k])) maxA = Math.max(maxA, Math.abs(v.re[k])); if (v.im && Number.isFinite(v.im[k])) maxA = Math.max(maxA, Math.abs(v.im[k])); }
  const digits = prec != null ? prec : Math.max(Math.floor(Math.log10(maxA || 1)) + 5, 5);
  const one = (x) => {
    if (!Number.isFinite(x)) return Number.isNaN(x) ? 'NaN' : x < 0 ? '-Inf' : 'Inf';
    if (prec == null && Number.isInteger(x)) return String(x);
    return (x < 0 ? '-' : '') + fmtG(Math.abs(x), digits);
  };
  const el = (k) => (v.im && v.im[k] !== 0 ? one(v.re[k]) + (v.im[k] < 0 ? '-' : '+') + one(Math.abs(v.im[k])) + 'i' : one(v.re[k]));
  if (n === 1) return el(0);
  const strs = []; let w = 0;
  for (let k = 0; k < n; k++) { strs[k] = el(k); w = Math.max(w, strs[k].length); }
  const lines = [];
  for (let r = 0; r < v.rows; r++) { const parts = []; for (let c = 0; c < v.cols; c++) parts.push(strs[r + c * v.rows].padStart(w)); lines.push(parts.join('  ')); }
  return lines.join('\n');
}
const ESCAPES = { n: '\n', t: '\t', r: '\r', '\\': '\\', a: '\x07', f: '\f', b: '\b', v: '\v', '"': '"', "'": "'" };
const unescape = (s) => s.replace(/\\(.)/g, (m, ch) => (ESCAPES[ch] !== undefined ? ESCAPES[ch] : m));
function fmtOne(sp, val) {
  const { flags, conv } = sp, width = sp.width ? +sp.width : 0, prec = sp.prec !== undefined ? +sp.prec : null;
  let s;
  if (val === undefined) s = '';
  else if (typeof val === 'string') s = conv === 's' && prec !== null ? val.slice(0, prec) : val;
  else if (conv === 's' || conv === 'c') s = Number.isInteger(val) && val >= 0 ? String.fromCharCode(val) : fmtG(Math.abs(val), 5).replace(/^/, val < 0 ? '-' : '');
  else {
    let c = conv;
    if ('diuoxX'.includes(c) && Number.isFinite(val) && !Number.isInteger(val)) c = 'e';
    const neg = val < 0, a = Math.abs(val);
    if (!Number.isFinite(val)) s = Number.isNaN(val) ? 'NaN' : 'Inf';
    else switch (c) {
      case 'd': case 'i': case 'u': s = a.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 0 }); break;
      case 'o': s = a.toString(8); break;
      case 'x': s = a.toString(16); break;
      case 'X': s = a.toString(16).toUpperCase(); break;
      case 'f': case 'F': s = a.toFixed(prec ?? 6); break;
      case 'e': case 'E': s = expo(a, prec ?? 6, c === 'E'); break;
      default: s = fmtG(a, prec ?? 6, flags.includes('#')); if (c === 'G') s = s.toUpperCase();
    }
    const sign = neg && !Number.isNaN(val) ? '-' : flags.includes('+') ? '+' : flags.includes(' ') ? ' ' : '';
    if (flags.includes('0') && !flags.includes('-') && Number.isFinite(val) && sign.length + s.length < width) s = s.padStart(width - sign.length, '0');
    s = sign + s;
  }
  if (s.length < width) s = flags.includes('-') ? s.padEnd(width) : s.padStart(width);
  return s;
}
function formatSpec(fmtRaw, args) {
  const fmt = unescape(fmtRaw), segs = [], re = /%([-+ 0#]*)(\d+)?(?:\.(\d+))?([diouxXfFeEgGcs])/y;
  let lit = '', i = 0;
  while (i < fmt.length) {
    if (fmt[i] === '%') {
      if (fmt[i + 1] === '%') { lit += '%'; i += 2; continue; }
      re.lastIndex = i; const m = re.exec(fmt);
      if (m) { segs.push({ lit }); lit = ''; segs.push({ flags: m[1], width: m[2], prec: m[3], conv: m[4] }); i = re.lastIndex; continue; }
    }
    lit += fmt[i++];
  }
  segs.push({ lit });
  const items = [];
  for (const a of args) {
    if (!isNum(a)) fail('printf arguments must be numeric or char.');
    if (a.char) items.push(toStr(a)); else for (let k = 0; k < a.re.length; k++) items.push(a.re[k]);
  }
  const nconv = segs.filter((s) => s.conv).length;
  if (!nconv) return segs.map((s) => s.lit).join('');
  let out = '', k = 0, pass = 0;
  for (;;) {
    for (const seg of segs) {
      if (seg.lit !== undefined) { out += seg.lit; continue; }
      if (k >= items.length) { if (pass === 0 && items.length === 0) { out += fmtOne(seg, undefined); continue; } return out; }
      out += fmtOne(seg, items[k++]);
    }
    pass++;
    if (k >= items.length) return out;
  }
}

// ===== Numeric helpers for built-ins ========================================
function mapC(v, fr, fc, needC, name) {
  num(v, name);
  const n = v.re.length;
  if (!v.im && !(needC && v.re.some(needC))) { const re = new Float64Array(n); for (let k = 0; k < n; k++) re[k] = fr(v.re[k]); return M(v.rows, v.cols, re); }
  if (!fc) fail(`${name}: complex input is not supported.`);
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let k = 0; k < n; k++) { const z = fc(v.re[k], v.im ? v.im[k] : 0); re[k] = z[0]; im[k] = z[1]; }
  return narrow(M(v.rows, v.cols, re, im));
}
function mapR(v, f, logical) {
  num(v);
  const n = numel(v), re = new Float64Array(n);
  for (let k = 0; k < n; k++) re[k] = f(v.re[k], v.im ? v.im[k] : 0);
  const out = M(v.rows, v.cols, re); if (logical) out.logical = true;
  return out;
}
const defDim = (v) => (v.rows !== 1 ? 1 : 2);
// Applies f to each slice along dim; f(re, im) -> {re, im|null, idx?}.
function alongDim(v, dim, f) {
  num(v);
  if (dim !== 1 && dim !== 2) fail('Only dimensions 1 and 2 are supported.');
  const R = v.rows, Cn = v.cols, n = dim === 1 ? R : Cn, m = dim === 1 ? Cn : R, outs = [];
  for (let s = 0; s < m; s++) {
    const re = new Float64Array(n), im = v.im ? new Float64Array(n) : null;
    for (let t = 0; t < n; t++) { const ix = dim === 1 ? t + s * R : s + t * R; re[t] = v.re[ix]; if (im) im[t] = v.im[ix]; }
    outs.push(f(re, im));
  }
  const k = outs.length ? outs[0].re.length : 1;
  const out = dim === 1 ? M(k, m) : M(m, k), idx = outs.length && outs[0].idx ? M(out.rows, out.cols) : null;
  if (outs.some((o) => o.im)) out.im = new Float64Array(k * m);
  outs.forEach((o, s) => {
    for (let t = 0; t < k; t++) {
      const pos = dim === 1 ? t + s * k : s + t * m;
      out.re[pos] = o.re[t]; if (out.im && o.im) out.im[pos] = o.im[t]; if (idx) idx.re[pos] = o.idx[t];
    }
  });
  return { val: out.im ? narrow(out) : out, idx };
}
function erfc(x) {
  if (Number.isNaN(x)) return NaN;
  if (x < 0) return 2 - erfc(-x);
  if (x < 2.5) {
    let sum = 0, term = x, n = 0;
    while (Math.abs(term) > 1e-17 * Math.abs(sum) || n < 3) { sum += term / (2 * n + 1); n++; term *= -x * x / n; if (n > 200) break; }
    return 1 - (2 / Math.sqrt(Math.PI)) * sum;
  }
  let t = x;
  for (let k = 60; k >= 1; k--) t = x + (k / 2) / t;
  return Math.exp(-x * x) / (Math.sqrt(Math.PI) * t);
}
const erf = (x) => (Math.abs(x) < 2.5 ? 1 - erfc(x) : Math.sign(x) * (1 - erfc(Math.abs(x))));
function factorial(n) { if (n < 0 || !Number.isInteger(n)) return NaN; let r = 1; for (let k = 2; k <= n; k++) r *= k; return r; }

// FFT: radix-2 for powers of two, direct DFT for small n, Bluestein otherwise.
function radix2(re, im, sgn) {
  const n = re.length, xr = Float64Array.from(re), xi = Float64Array.from(im);
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = xr[i]; xr[i] = xr[j]; xr[j] = t; t = xi[i]; xi[i] = xi[j]; xi[j] = t; }
  }
  const half = n >> 1, cr = new Float64Array(half), ci = new Float64Array(half);
  for (let k = 0; k < half; k++) { cr[k] = Math.cos(2 * Math.PI * k / n); ci[k] = sgn * Math.sin(2 * Math.PI * k / n); }
  for (let len = 2; len <= n; len <<= 1) {
    const h = len >> 1, step = n / len;
    for (let s = 0; s < n; s += len) {
      for (let k = 0; k < h; k++) {
        const wr = cr[k * step], wi = ci[k * step], a = s + k, b = a + h;
        const tr = xr[b] * wr - xi[b] * wi, ti = xr[b] * wi + xi[b] * wr;
        xr[b] = xr[a] - tr; xi[b] = xi[a] - ti; xr[a] += tr; xi[a] += ti;
      }
    }
  }
  return [xr, xi];
}
function dft(re, im, sgn) {
  const n = re.length, cr = new Float64Array(n), ci = new Float64Array(n), yr = new Float64Array(n), yi = new Float64Array(n);
  for (let k = 0; k < n; k++) { cr[k] = Math.cos(2 * Math.PI * k / n); ci[k] = sgn * Math.sin(2 * Math.PI * k / n); }
  for (let k = 0; k < n; k++) {
    let sr = 0, si = 0;
    for (let m = 0; m < n; m++) { const w = (k * m) % n; sr += re[m] * cr[w] - im[m] * ci[w]; si += re[m] * ci[w] + im[m] * cr[w]; }
    yr[k] = sr; yi[k] = si;
  }
  return [yr, yi];
}
function bluestein(re, im, sgn) {
  const n = re.length; let m = 1; while (m < 2 * n - 1) m <<= 1;
  const wr = new Float64Array(n), wi = new Float64Array(n);
  for (let k = 0; k < n; k++) { const t = Math.PI * ((k * k) % (2 * n)) / n; wr[k] = Math.cos(t); wi[k] = sgn * Math.sin(t); }
  const ar = new Float64Array(m), ai = new Float64Array(m), br = new Float64Array(m), bi = new Float64Array(m);
  for (let k = 0; k < n; k++) { ar[k] = re[k] * wr[k] - im[k] * wi[k]; ai[k] = re[k] * wi[k] + im[k] * wr[k]; }
  br[0] = wr[0]; bi[0] = -wi[0];
  for (let k = 1; k < n; k++) { br[k] = br[m - k] = wr[k]; bi[k] = bi[m - k] = -wi[k]; }
  const [Ar, Ai] = radix2(ar, ai, -1), [Br, Bi] = radix2(br, bi, -1);
  for (let k = 0; k < m; k++) { const r = Ar[k] * Br[k] - Ai[k] * Bi[k]; Ai[k] = Ar[k] * Bi[k] + Ai[k] * Br[k]; Ar[k] = r; }
  const [cr, ci] = radix2(Ar, Ai, 1), yr = new Float64Array(n), yi = new Float64Array(n);
  for (let k = 0; k < n; k++) { const xr = cr[k] / m, xi = ci[k] / m; yr[k] = xr * wr[k] - xi * wi[k]; yi[k] = xr * wi[k] + xi * wr[k]; }
  return [yr, yi];
}
function fftCore(re, im, inverse) {
  const n = re.length, sgn = inverse ? 1 : -1;
  if (n <= 1) return [Float64Array.from(re), Float64Array.from(im)];
  if ((n & (n - 1)) === 0) return radix2(re, im, sgn);
  return n <= 64 ? dft(re, im, sgn) : bluestein(re, im, sgn);
}
function isConjSym(xr, xi) {
  const n = xr.length; let mx = 0;
  for (let k = 0; k < n; k++) mx = Math.max(mx, Math.abs(xr[k]), Math.abs(xi[k]));
  const tol = 1e-12 * (mx || 1);
  if (Math.abs(xi[0]) > tol) return false;
  for (let k = 1; k < n; k++) if (Math.abs(xr[k] - xr[n - k]) > tol || Math.abs(xi[k] + xi[n - k]) > tol) return false;
  return true;
}
function fftApply(args, inverse) {
  const v = num(need(args, 1, inverse ? 'ifft' : 'fft')[0]);
  const N = args.length > 1 && isNum(args[1]) && !args[1].char && numel(args[1]) ? scal(args[1]) : null;
  const sym = args.some((x) => isNum(x) && x.char && toStr(x) === 'symmetric');
  const dim = args.length > 2 && !args[2].char ? scal(args[2]) : defDim(v);
  if (N !== null && (!Number.isInteger(N) || N < 1)) fail('N must be a positive integer.');
  if (!numel(v) && N === null) return M(v.rows, v.cols);
  return alongDim(v, dim, (re, im) => {
    const n = N === null ? re.length : N, xr = new Float64Array(n), xi = new Float64Array(n);
    for (let k = 0; k < Math.min(n, re.length); k++) { xr[k] = re[k]; if (im) xi[k] = im[k]; }
    const [yr, yi] = fftCore(xr, xi, inverse);
    if (!inverse) return { re: yr, im: yi };
    for (let k = 0; k < n; k++) { yr[k] /= n; yi[k] /= n; }
    return { re: yr, im: sym || isConjSym(xr, xi) ? null : yi };
  }).val;
}
function shift2(v, sr, sc) {
  const R = v.rows, Cn = v.cols, out = clone(v);
  if (!R || !Cn) return out;
  for (let c = 0; c < Cn; c++) for (let r = 0; r < R; r++) {
    const d = (((r + sr) % R) + R) % R + ((((c + sc) % Cn) + Cn) % Cn) * R;
    out.re[d] = v.re[r + c * R]; if (v.im) out.im[d] = v.im[r + c * R];
  }
  return out;
}
function flipDim(v, dim) {
  const R = v.rows, Cn = v.cols, out = clone(v);
  for (let c = 0; c < Cn; c++) for (let r = 0; r < R; r++) {
    const src = dim === 1 ? R - 1 - r + c * R : r + (Cn - 1 - c) * R;
    out.re[r + c * R] = v.re[src]; if (v.im) out.im[r + c * R] = v.im[src];
  }
  return out;
}
function dimsOf(args) {
  const a = args.filter((x) => isNum(x) && !x.char);
  let r = 1, c = 1;
  if (a.length === 1) { if (numel(a[0]) === 1) r = c = a[0].re[0]; else { r = a[0].re[0]; c = a[0].re[1]; } }
  else if (a.length >= 2) { r = scal(a[0]); c = scal(a[1]); }
  r = Math.max(0, r); c = Math.max(0, c);
  if (!Number.isInteger(r) || !Number.isInteger(c)) fail('Size inputs must be integers.');
  if (r * c > MAX_ELEMS) fail('Requested array exceeds the maximum allowed size.');
  return [r, c];
}
function fill(args, f) { const [r, c] = dimsOf(args); const v = M(r, c); for (let k = 0; k < r * c; k++) v.re[k] = f(); return v; }
const vecRe = (v) => Array.from(num(v).re);
function window(name, f) {
  BI[name] = (a) => {
    const N = scal(need(a, 1, name)[0]), periodic = a[1] && a[1].char && toStr(a[1]) === 'periodic';
    if (N === 1) return S(1);
    const D = periodic ? N : N - 1; return colv(range0(N).map((k) => f(k, D)));
  };
}

// ===== Built-in functions ===================================================
const BI = Object.create(null);
const roundHalf = (x) => (x < 0 ? -Math.round(-x) : Math.round(x));
const both = (f) => (a, b) => [f(a), f(b)];
const UNARY = {
  sin: [Math.sin, (a, b) => [Math.sin(a) * Math.cosh(b), Math.cos(a) * Math.sinh(b)]],
  cos: [Math.cos, (a, b) => [Math.cos(a) * Math.cosh(b), -Math.sin(a) * Math.sinh(b)]],
  tan: [Math.tan], asin: [Math.asin], acos: [Math.acos], atan: [Math.atan], sinh: [Math.sinh], cosh: [Math.cosh], tanh: [Math.tanh],
  exp: [Math.exp, cexp],
  log: [Math.log, clog, (x) => x < 0],
  log2: [Math.log2, (a, b) => clog(a, b).map((x) => x / Math.LN2), (x) => x < 0],
  log10: [Math.log10, (a, b) => clog(a, b).map((x) => x / Math.LN10), (x) => x < 0],
  sqrt: [Math.sqrt, csqrt, (x) => x < 0],
  round: [roundHalf, both(roundHalf)], floor: [Math.floor, both(Math.floor)], ceil: [Math.ceil, both(Math.ceil)], fix: [Math.trunc, both(Math.trunc)],
  sign: [Math.sign, (a, b) => { const r = Math.hypot(a, b); return r === 0 ? [0, 0] : [a / r, b / r]; }],
  conj: [(x) => x, (a, b) => [a, -b]],
  deg2rad: [(x) => x * Math.PI / 180, both((x) => x * Math.PI / 180)], rad2deg: [(x) => x * 180 / Math.PI, both((x) => x * 180 / Math.PI)],
  sinc: [(x) => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x))],
  erf: [erf], erfc: [erfc], qfunc: [(x) => 0.5 * erfc(x / Math.SQRT2)],
  nextpow2: [(x) => (x === 0 ? 0 : Math.ceil(Math.log2(Math.abs(x))))],
  factorial: [factorial], gamma: [(x) => (Number.isInteger(x) && x > 0 ? factorial(x - 1) : NaN)],
  db2pow: [(x) => Math.pow(10, x / 10)], pow2db: [(x) => 10 * Math.log10(x)], db2mag: [(x) => Math.pow(10, x / 20)], mag2db: [(x) => 20 * Math.log10(x)],
};
for (const name of Object.keys(UNARY)) { const [fr, fc, needC] = UNARY[name]; BI[name] = (a) => mapC(need(a, 1, name)[0], fr, fc, needC, name); }
BI.round = (a) => {
  const v = need(a, 1, 'round')[0];
  if (a.length < 2) return mapC(v, roundHalf, both(roundHalf), null, 'round');
  const p = Math.pow(10, scal(a[1])); return mapC(v, (x) => roundHalf(x * p) / p, both((x) => roundHalf(x * p) / p), null, 'round');
};
const cabs = (x, y) => (y === 0 ? Math.abs(x) : Math.hypot(x, y));
BI.abs = (a) => mapR(need(a, 1, 'abs')[0], cabs);
BI.angle = (a) => mapR(need(a, 1, 'angle')[0], (x, y) => Math.atan2(y, x));
BI.real = (a) => mapR(need(a, 1, 'real')[0], (x) => x);
BI.imag = (a) => mapR(need(a, 1, 'imag')[0], (x, y) => y);
BI.isnan = (a) => mapR(a[0], (x, y) => Number.isNaN(x) || Number.isNaN(y), true);
BI.isinf = (a) => mapR(a[0], (x, y) => (!Number.isFinite(x) && !Number.isNaN(x)) || (!Number.isFinite(y) && !Number.isNaN(y)), true);
BI.isfinite = (a) => mapR(a[0], (x, y) => Number.isFinite(x) && Number.isFinite(y), true);
BI.db = (a) => { const k = a[1] && toStr(a[1]).toLowerCase() === 'power' ? 10 : 20; return mapR(a[0], (x, y) => k * Math.log10(cabs(x, y))); };
BI.complex = (a) => { const re = num(a[0]), im = a[1] ? num(a[1]) : S(0); const out = ew(re, im, null, (p, q, r) => [p, r], { force: true }); if (!out.im) out.im = new Float64Array(numel(out)); return out; };
const bin2 = (name, f) => { BI[name] = (a) => ew(num(need(a, 2, name)[0]), num(a[1]), f); };
bin2('atan2', Math.atan2); bin2('hypot', Math.hypot);
bin2('mod', (a, b) => (b === 0 ? a : a - Math.floor(a / b) * b));
bin2('rem', (a, b) => (b === 0 ? NaN : a - Math.trunc(a / b) * b));
bin2('nchoosek', (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return Math.round(r); });
for (const [name, op] of [['plus', '+'], ['minus', '-'], ['times', '.*'], ['rdivide', './'], ['power', '.^'], ['mtimes', '*'], ['mrdivide', '/'], ['mldivide', '\\'], ['mpower', '^'],
  ['eq', '=='], ['ne', '~='], ['lt', '<'], ['le', '<='], ['gt', '>'], ['ge', '>='], ['and', '&'], ['or', '|']]) BI[name] = (a) => binop(op, need(a, 2, name)[0], a[1]);
BI.not = (a) => unop('~', a[0]);
BI.uminus = (a) => unop('-', a[0]);
BI.xor = (a) => ew(a[0], a[1], (x, y) => (x !== 0) !== (y !== 0), null, LOG);

// Reductions along a dimension
function reducer(name, f, dimPos = 1, logical = false) {
  BI[name] = (a) => {
    let v = num(need(a, 1, name)[0]);
    const given = a.length > dimPos && numel(a[dimPos]);
    if (!given && v.rows === 0 && v.cols === 0) v = M(0, 1);
    const r = alongDim(v, given ? scal(a[dimPos]) : defDim(v), f).val;
    if (logical) r.logical = true;
    return r;
  };
}
const sumOf = (re) => { let s = 0; for (const x of re) s += x; return s; };
reducer('sum', (re, im) => ({ re: [sumOf(re)], im: im ? [sumOf(im)] : null }));
reducer('mean', (re, im) => ({ re: [sumOf(re) / re.length], im: im ? [sumOf(im) / re.length] : null }));
reducer('prod', (re, im) => { let p = [1, 0]; for (let k = 0; k < re.length; k++) p = cmul(p[0], p[1], re[k], im ? im[k] : 0); return { re: [p[0]], im: im ? [p[1]] : null }; });
reducer('cumsum', (re, im) => { let s = 0, t = 0; return { re: re.map((x) => (s += x)), im: im ? im.map((x) => (t += x)) : null }; });
reducer('cumprod', (re, im) => {
  let p = [1, 0]; const r = [], i = [];
  for (let k = 0; k < re.length; k++) { p = cmul(p[0], p[1], re[k], im ? im[k] : 0); r.push(p[0]); i.push(p[1]); }
  return { re: r, im: im ? i : null };
});
reducer('median', (re) => {
  const s = Array.from(re).sort((x, y) => x - y), n = s.length;
  if (!n || s.some(Number.isNaN)) return { re: [NaN] };
  return { re: [n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2] };
});
reducer('any', (re, im) => ({ re: [re.some((x, k) => x !== 0 || (im && im[k] !== 0)) ? 1 : 0] }), 1, true);
reducer('all', (re, im) => ({ re: [re.every((x, k) => x !== 0 || (im && im[k] !== 0)) ? 1 : 0] }), 1, true);
for (const name of ['var', 'std']) {
  BI[name] = (a) => {
    const v = num(need(a, 1, name)[0]), w = a.length > 1 && numel(a[1]) ? scal(a[1]) : 0;
    const dim = a.length > 2 ? scal(a[2]) : defDim(v);
    return alongDim(numel(v) ? v : M(0, 1), dim, (re, im) => {
      const n = re.length; if (n === 0) return { re: [NaN] };
      if (n === 1) return { re: [0] };
      const mr = sumOf(re) / n, mi = im ? sumOf(im) / n : 0;
      let s = 0; for (let k = 0; k < n; k++) s += (re[k] - mr) ** 2 + (im ? (im[k] - mi) ** 2 : 0);
      const vv = s / (w === 1 ? n : n - 1);
      return { re: [name === 'std' ? Math.sqrt(vv) : vv] };
    }).val;
  };
}
function maxmin(isMax) {
  const better = (x, y) => (isMax ? x > y : x < y);
  return (a) => {
    const v = num(need(a, 1, isMax ? 'max' : 'min')[0]);
    if (a.length >= 2 && numel(a[1])) {
      const pick = (x, y) => (Number.isNaN(x) ? y : Number.isNaN(y) ? x : better(y, x) ? y : x);
      return ew(v, num(a[1]), pick, (p, q, r, s) => (better(Math.hypot(r, s), Math.hypot(p, q)) || Number.isNaN(p) ? [r, s] : [p, q]));
    }
    if (!numel(v)) return [M(0, 0), M(0, 0)];
    const r = alongDim(v, a.length >= 3 ? scal(a[2]) : defDim(v), (re, im) => {
      let best = -1, bv = 0;
      for (let k = 0; k < re.length; k++) {
        const x = im ? Math.hypot(re[k], im[k]) : re[k];
        if (Number.isNaN(x)) continue;
        if (best < 0 || better(x, bv)) { best = k; bv = x; }
      }
      if (best < 0) best = 0;
      return { re: re.length ? [re[best]] : [], im: im ? [im[best]] : null, idx: [best + 1] };
    });
    return [r.val, r.idx];
  };
}
BI.max = maxmin(true); BI.min = maxmin(false);
BI.sort = (a) => {
  const v = num(need(a, 1, 'sort')[0]); let dim = defDim(v), desc = false;
  for (const x of a.slice(1)) { if (x.char) desc = toStr(x).toLowerCase() === 'descend'; else dim = scal(x); }
  const r = alongDim(v, dim, (re, im) => {
    const key = im ? Array.from(re, (x, k) => Math.hypot(x, im[k])) : re;
    const ord = range0(re.length).sort((p, q) => {
      const x = key[p], y = key[q];
      if (Number.isNaN(x)) return Number.isNaN(y) ? p - q : 1;
      if (Number.isNaN(y)) return -1;
      return (desc ? y - x : x - y) || p - q;
    });
    return { re: ord.map((k) => re[k]), im: im ? ord.map((k) => im[k]) : null, idx: ord.map((k) => k + 1) };
  });
  if (v.char) r.val.char = true;
  return [r.val, r.idx];
};
BI.find = (a, nargout) => {
  const v = num(need(a, 1, 'find')[0]), lim = a.length > 1 ? scal(a[1]) : Infinity, ks = [];
  for (let k = 0; k < numel(v) && ks.length < lim; k++) if (v.re[k] !== 0 || (v.im && v.im[k] !== 0)) ks.push(k);
  const mk = (arr) => (v.rows === 1 && v.cols !== 1 ? rowv(arr) : colv(arr));
  if (nargout >= 2) return [mk(ks.map((k) => (k % v.rows) + 1)), mk(ks.map((k) => Math.floor(k / v.rows) + 1))];
  return mk(ks.map((k) => k + 1));
};
BI.unique = (a) => {
  const v = num(a[0]), s = Array.from(v.re).sort((x, y) => x - y).filter((x, k, arr) => k === 0 || x !== arr[k - 1]);
  const out = v.rows === 1 ? rowv(s) : colv(s); out.char = v.char; return out;
};
BI.nnz = (a) => S(Array.from(num(a[0]).re).filter((x, k) => x !== 0 || (a[0].im && a[0].im[k] !== 0)).length);

// Shapes and constructors
BI.size = (a, nargout) => {
  const v = need(a, 1, 'size')[0];
  if (a.length > 1) { const d = scal(a[1]); return S(d === 1 ? v.rows : d === 2 ? v.cols : 1); }
  if (nargout <= 1) return rowv([v.rows, v.cols]);
  return [S(v.rows), S(v.cols), ...Array(Math.max(0, nargout - 2)).fill(0).map(() => S(1))];
};
BI.numel = (a) => S(numel(need(a, 1, 'numel')[0]));
BI.length = (a) => { const v = need(a, 1, 'length')[0]; return S(numel(v) ? Math.max(v.rows, v.cols) : 0); };
BI.ndims = () => S(2);
BI.isempty = (a) => B(numel(need(a, 1, 'isempty')[0]) === 0);
BI.isscalar = (a) => B(isScalar(a[0])); BI.isvector = (a) => B(isVec(a[0]) && numel(a[0]) >= 1);
BI.isrow = (a) => B(a[0].rows === 1); BI.iscolumn = (a) => B(a[0].cols === 1);
BI.isreal = (a) => B(isNum(a[0]) && !a[0].im); BI.ischar = (a) => B(isNum(a[0]) && !!a[0].char);
BI.isnumeric = (a) => B(isNum(a[0]) && !a[0].char && !a[0].logical); BI.islogical = (a) => B(isNum(a[0]) && !!a[0].logical);
BI.iscell = (a) => B(isCell(a[0])); BI.isa = (a) => B(toStr(BI.class([a[0]])) === toStr(a[1]) || (toStr(a[1]) === 'numeric' && toStr(BI.isnumeric([a[0]])) !== '0'));
BI.class = (a) => Str(isFH(a[0]) ? 'function_handle' : isCell(a[0]) ? 'cell' : a[0].char ? 'char' : a[0].logical ? 'logical' : 'double');
BI.isequal = (a) => {
  const [x, y] = need(a, 2, 'isequal');
  if (!isNum(x) || !isNum(y) || x.rows !== y.rows || x.cols !== y.cols) return B(false);
  for (let k = 0; k < numel(x); k++) if (x.re[k] !== y.re[k] || (x.im ? x.im[k] : 0) !== (y.im ? y.im[k] : 0)) return B(false);
  return B(true);
};
BI.zeros = (a) => fill(a, () => 0);
BI.ones = (a) => fill(a, () => 1);
BI.rand = (a, n, it) => fill(a, () => it.rand());
BI.randn = (a, n, it) => fill(a, () => it.randn());
BI.randi = (a, n, it) => {
  const lim = num(need(a, 1, 'randi')[0]), lo = numel(lim) > 1 ? lim.re[0] : 1, hi = numel(lim) > 1 ? lim.re[1] : lim.re[0];
  return fill(a.slice(1), () => lo + Math.floor(it.rand() * (hi - lo + 1)));
};
BI.randperm = (a, n, it) => { const p = range0(scal(a[0])).map((k) => k + 1); for (let k = p.length - 1; k > 0; k--) { const j = Math.floor(it.rand() * (k + 1)); [p[k], p[j]] = [p[j], p[k]]; } return rowv(p); };
BI.Inf = BI.inf = (a) => fill(a, () => Infinity);
BI.NaN = BI.nan = (a) => fill(a, () => NaN);
BI.true = (a) => { const v = fill(a, () => 1); v.logical = true; return v; };
BI.false = (a) => { const v = fill(a, () => 0); v.logical = true; return v; };
BI.pi = () => S(Math.PI); BI.e = () => S(Math.E);
BI.eps = (a) => (a.length && !a[0].char ? mapR(a[0], (x) => Math.pow(2, Math.floor(Math.log2(Math.abs(x) || 1)) - 52)) : S(EPS));
BI.realmax = () => S(Number.MAX_VALUE); BI.realmin = () => S(2.2250738585072014e-308);
BI.i = BI.j = BI.I = BI.J = () => Cx(0, 1);
BI.eye = (a) => { const [r, c] = dimsOf(a); return eyeM(r, c); };
BI.linspace = (a) => {
  const lo = scal(need(a, 2, 'linspace')[0]), hi = scal(a[1]), n = a.length > 2 ? Math.floor(scal(a[2])) : 100;
  if (n < 1) return M(1, 0); if (n === 1) return S(hi);
  const v = rowv(range0(n).map((k) => lo + (hi - lo) * k / (n - 1))); v.re[n - 1] = hi; return v;
};
BI.logspace = (a) => mapR(BI.linspace([a[0], a[1], a[2] || S(50)]), (x) => Math.pow(10, x));
BI.colon = (a) => makeRange(scal(a[0]), a.length > 2 ? scal(a[1]) : 1, scal(a[a.length - 1]));
BI.repmat = (a) => {
  const v = need(a, 2, 'repmat')[0]; let m, n;
  if (a.length === 2) { if (numel(a[1]) === 1) m = n = scal(a[1]); else { m = a[1].re[0]; n = a[1].re[1]; } } else { m = scal(a[1]); n = scal(a[2]); }
  const R = v.rows, Cn = v.cols, out = M(R * m, Cn * n);
  if (v.im) out.im = new Float64Array(R * m * Cn * n);
  for (let c = 0; c < Cn * n; c++) for (let r = 0; r < R * m; r++) {
    const src = (r % R) + (c % Cn) * R, dst = r + c * R * m;
    out.re[dst] = v.re[src]; if (v.im) out.im[dst] = v.im[src];
  }
  out.char = v.char; out.logical = v.logical; return out;
};
BI.reshape = (a) => {
  const v = need(a, 2, 'reshape')[0];
  let dims = a.length === 2 ? Array.from(a[1].re) : a.slice(1).map((x) => (numel(x) ? scal(x) : -1));
  while (dims.length > 2 && dims[dims.length - 1] === 1) dims.pop();
  if (dims.length !== 2) fail('Only 2-D reshape is supported.');
  const N = numel(v), miss = dims.indexOf(-1);
  if (miss >= 0) dims[miss] = dims[1 - miss] ? N / dims[1 - miss] : 0;
  if (dims[0] * dims[1] !== N || !Number.isInteger(dims[0])) fail('Number of elements must not change in reshape.');
  const out = clone(v); out.rows = dims[0]; out.cols = dims[1]; return out;
};
BI.fliplr = (a) => flipDim(a[0], 2); BI.flipud = (a) => flipDim(a[0], 1);
BI.flip = (a) => flipDim(a[0], a[1] ? scal(a[1]) : defDim(a[0]));
BI.circshift = (a) => {
  const v = need(a, 2, 'circshift')[0];
  if (numel(a[1]) === 2) return shift2(v, a[1].re[0], a[1].re[1]);
  const k = scal(a[1]), dim = a[2] ? scal(a[2]) : v.rows === 1 ? 2 : 1;
  return dim === 1 ? shift2(v, k, 0) : shift2(v, 0, k);
};
const half = (n) => Math.floor(n / 2);
BI.fftshift = (a) => { const v = a[0]; return isVec(v) ? (v.rows === 1 ? shift2(v, 0, half(v.cols)) : shift2(v, half(v.rows), 0)) : shift2(v, half(v.rows), half(v.cols)); };
BI.ifftshift = (a) => { const v = a[0]; return isVec(v) ? (v.rows === 1 ? shift2(v, 0, -half(v.cols)) : shift2(v, -half(v.rows), 0)) : shift2(v, -half(v.rows), -half(v.cols)); };
BI.diag = (a) => {
  const v = num(need(a, 1, 'diag')[0]), k = a[1] ? scal(a[1]) : 0;
  if (isVec(v)) {
    const n = numel(v), N = n + Math.abs(k), out = M(N, N); if (v.im) out.im = new Float64Array(N * N);
    for (let i = 0; i < n; i++) { const r = k >= 0 ? i : i - k, c = k >= 0 ? i + k : i; out.re[r + c * N] = v.re[i]; if (v.im) out.im[r + c * N] = v.im[i]; }
    return out;
  }
  const list = []; for (let r = 0; r < v.rows; r++) { const c = r + k; if (c >= 0 && c < v.cols) list.push(r + c * v.rows); }
  return gather(v, list, list.length, 1);
};
BI.trace = (a) => BI.sum([BI.diag([a[0]])]);
BI.det = (a) => { const v = num(a[0]); if (v.rows !== v.cols) fail('Matrix must be square.'); const d = gauss(v, M(v.rows, 0)).det; return Cx(d[0], d[1]); };
BI.inv = (a) => inv(a[0]);
BI.transpose = (a) => trans(a[0], false); BI.ctranspose = (a) => trans(a[0], true);
BI.norm = (a) => {
  const v = num(need(a, 1, 'norm')[0]), p = a.length > 1 ? (a[1].char ? toStr(a[1]) : scal(a[1])) : 2;
  const mags = Array.from(v.re, (x, k) => cabs(x, v.im ? v.im[k] : 0));
  if (isVec(v) || p === 'fro') {
    if (p === Infinity || p === 'inf' || p === 'Inf') return S(Math.max(...mags));
    if (p === -Infinity) return S(Math.min(...mags));
    if (p === 2 || p === 'fro') return S(Math.sqrt(sumOf(mags.map((x) => x * x))));
    return S(Math.pow(sumOf(mags.map((x) => Math.pow(x, p))), 1 / p));
  }
  const R = v.rows, Cn = v.cols;
  if (p === 1) return S(Math.max(...range0(Cn).map((c) => sumOf(mags.slice(c * R, (c + 1) * R)))));
  if (p === Infinity || p === 'inf') return S(Math.max(...range0(R).map((r) => sumOf(range0(Cn).map((c) => mags[r + c * R])))));
  const G = matmul(trans(v, true), v); let x = BI.ones([S(Cn), S(1)]), lam = 0;
  for (let k = 0; k < 500; k++) {
    const y = matmul(G, x), nr = Math.sqrt(sumOf(Array.from(y.re, (q, i) => q * q + (y.im ? y.im[i] ** 2 : 0))));
    if (nr === 0) return S(0);
    x = binop('/', y, S(nr));
    if (Math.abs(nr - lam) <= 1e-15 * nr) { lam = nr; break; }
    lam = nr;
  }
  return S(Math.sqrt(lam));
};
BI.dot = (a) => {
  const [x, y] = need(a, 2, 'dot'); if (numel(x) !== numel(y)) fail('Vectors must be the same length.');
  let sr = 0, si = 0;
  for (let k = 0; k < numel(x); k++) {
    const ar = x.re[k], ai = x.im ? x.im[k] : 0, br = y.re[k], bi = y.im ? y.im[k] : 0;
    sr += ar * br + ai * bi; si += ar * bi - ai * br;
  }
  return Cx(sr, si);
};
BI.cross = (a) => {
  const [x, y] = need(a, 2, 'cross'); if (numel(x) !== 3 || numel(y) !== 3) fail('cross needs two 3-element vectors.');
  const [p, q, r] = x.re, [s, t, u] = y.re;
  return shaped(x, [q * u - r * t, r * s - p * u, p * t - q * s]);
};
BI.kron = (a) => {
  const [A, Bv] = need(a, 2, 'kron'), R = A.rows * Bv.rows, Cn = A.cols * Bv.cols, out = M(R, Cn), cx = !!(A.im || Bv.im);
  if (cx) out.im = new Float64Array(R * Cn);
  for (let ac = 0; ac < A.cols; ac++) for (let ar = 0; ar < A.rows; ar++) for (let bc = 0; bc < Bv.cols; bc++) for (let br = 0; br < Bv.rows; br++) {
    const ia = ar + ac * A.rows, ib = br + bc * Bv.rows, d = ar * Bv.rows + br + (ac * Bv.cols + bc) * R;
    const z = cmul(A.re[ia], A.im ? A.im[ia] : 0, Bv.re[ib], Bv.im ? Bv.im[ib] : 0);
    out.re[d] = z[0]; if (cx) out.im[d] = z[1];
  }
  return cx ? narrow(out) : out;
};
BI.logical = (a) => mapR(a[0], (x, y) => (x !== 0 || y !== 0 ? 1 : 0), true);
BI.double = BI.single = (a) => { const c = clone(num(a[0])); c.char = c.logical = false; return c; };
BI.char = (a) => { if (a.length > 1 || isCell(a[0])) return charRows((isCell(a[0]) ? a[0].items : a).map(toStr)); const c = clone(num(a[0])); c.char = true; c.logical = false; return c; };

// Signal processing
BI.fft = (a) => fftApply(a, false);
BI.ifft = (a) => fftApply(a, true);
BI.conv = (a) => {
  const [x, y] = need(a, 2, 'conv'), na = numel(x), nb = numel(y);
  if (!na || !nb) return M(1, 0);
  const n = na + nb - 1, cx = !!(x.im || y.im), re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < na; i++) for (let j = 0; j < nb; j++) {
    const z = cmul(x.re[i], x.im ? x.im[i] : 0, y.re[j], y.im ? y.im[j] : 0);
    re[i + j] += z[0]; im[i + j] += z[1];
  }
  let lo = 0, len = n;
  const shape = a[2] ? toStr(a[2]) : 'full';
  if (shape === 'same') { lo = half(nb); len = na; } else if (shape === 'valid') { lo = nb - 1; len = Math.max(na - nb + 1, 0); }
  const col = (x.cols === 1 && x.rows > 1) || (na === 1 && y.cols === 1 && y.rows > 1);
  const out = col ? M(len, 1) : M(1, len);
  out.re = re.slice(lo, lo + len); if (cx) out.im = im.slice(lo, lo + len);
  return cx ? narrow(out) : out;
};
BI.filter = (a) => {
  const [b, den, x] = need(a, 3, 'filter');
  if (b.im || den.im) fail('filter: complex coefficients are not supported.');
  if (!numel(den) || den.re[0] === 0) fail('First denominator filter coefficient must be non-zero.');
  const n = Math.max(numel(b), numel(den)), Bc = new Float64Array(n), Ac = new Float64Array(n), a0 = den.re[0];
  for (let k = 0; k < numel(b); k++) Bc[k] = b.re[k] / a0;
  for (let k = 0; k < numel(den); k++) Ac[k] = den.re[k] / a0;
  const run1 = (xs) => {   // direct form II transposed
    const y = new Float64Array(xs.length), z = new Float64Array(n);
    for (let m = 0; m < xs.length; m++) {
      const xm = xs[m], ym = Bc[0] * xm + z[0];
      for (let k = 1; k < n; k++) z[k - 1] = Bc[k] * xm + z[k] - Ac[k] * ym;
      y[m] = ym;
    }
    return y;
  };
  return alongDim(num(x), defDim(x), (re, im) => ({ re: run1(re), im: im ? run1(im) : null })).val;
};
BI.xcorr = (a, nargout) => {
  const x = num(need(a, 1, 'xcorr')[0]), y = a[1] && !a[1].char ? num(a[1]) : x;
  const opt = a.find((v) => v.char) ? toStr(a.find((v) => v.char)) : 'none';
  const N = Math.max(numel(x), numel(y)), get = (v, k) => (k < numel(v) ? [v.re[k], v.im ? v.im[k] : 0] : [0, 0]);
  const re = [], im = [];
  for (let m = -(N - 1); m <= N - 1; m++) {
    let sr = 0, si = 0;
    for (let n = Math.max(0, -m); n < N && n + m < N; n++) {
      const [p, q] = get(x, n + m), [r, s] = get(y, n);
      sr += p * r + q * s; si += q * r - p * s;
    }
    let scale = 1;
    if (opt === 'biased') scale = 1 / N; else if (opt === 'unbiased') scale = 1 / (N - Math.abs(m));
    re.push(sr * scale); im.push(si * scale);
  }
  if (opt === 'coeff') {
    const e = (v) => sumOf(Array.from(v.re, (p, k) => p * p + (v.im ? v.im[k] ** 2 : 0)));
    const s = Math.sqrt(e(x) * e(y)) || 1; for (let k = 0; k < re.length; k++) { re[k] /= s; im[k] /= s; }
  }
  const out = shaped(x, re); out.im = Float64Array.from(im); narrow(out);
  return [out, shaped(x, range0(2 * N - 1).map((k) => k - (N - 1)))];
};
BI.interp1 = (a) => {
  let xs = vecRe(need(a, 3, 'interp1')[0]), ys = vecRe(a[1]); const q = num(a[2]);
  const opts = a.slice(3).filter((v) => v.char).map((v) => toStr(v).toLowerCase()), extrap = opts.includes('extrap'), nearest = opts.includes('nearest');
  if (xs.length !== ys.length) fail('interp1: x and y must be the same length.');
  if (xs.length > 1 && xs[1] < xs[0]) { xs = xs.reverse(); ys = ys.reverse(); }
  const n = xs.length;
  return mapR(q, (t) => {
    if (Number.isNaN(t) || n === 0) return NaN;
    if ((t < xs[0] || t > xs[n - 1]) && !extrap) return NaN;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (xs[mid] <= t) lo = mid; else hi = mid; }
    if (n === 1) return ys[0];
    if (nearest) return t - xs[lo] < xs[hi] - t ? ys[lo] : ys[hi];
    return ys[lo] + (ys[hi] - ys[lo]) * (t - xs[lo]) / (xs[hi] - xs[lo]);
  });
};
window('hamming', (k, D) => 0.54 - 0.46 * Math.cos(2 * Math.PI * k / D));
window('hann', (k, D) => 0.5 - 0.5 * Math.cos(2 * Math.PI * k / D));
window('blackman', (k, D) => 0.42 - 0.5 * Math.cos(2 * Math.PI * k / D) + 0.08 * Math.cos(4 * Math.PI * k / D));
window('rectwin', () => 1);
BI.hanning = (a) => { const N = scal(a[0]); return colv(range0(N).map((k) => 0.5 - 0.5 * Math.cos(2 * Math.PI * (k + 1) / (N + 1)))); };
BI.polyval = (a) => {
  const p = num(need(a, 2, 'polyval')[0]);
  let y = M(a[1].rows, a[1].cols);
  for (let k = 0; k < numel(p); k++) y = binop('+', binop('.*', y, a[1]), elem(p, k));
  return y;
};
BI.polyfit = (a) => {
  const x = vecRe(need(a, 3, 'polyfit')[0]), y = colv(vecRe(a[1])), n = scal(a[2]), V = M(x.length, n + 1);
  for (let c = 0; c <= n; c++) for (let r = 0; r < x.length; r++) V.re[r + c * x.length] = Math.pow(x[r], n - c);
  return trans(solve(V, y), false);
};
BI.awgn = (a, nargout, it) => {
  const x = num(need(a, 2, 'awgn')[0]), snr = scal(a[1]);
  let sig = 1;
  if (a[2]) sig = a[2].char ? sumOf(Array.from(x.re, (p, k) => p * p + (x.im ? x.im[k] ** 2 : 0))) / numel(x) : Math.pow(10, scal(a[2]) / 10);
  const nv = sig / Math.pow(10, snr / 10), out = clone(x); out.char = out.logical = false;
  if (x.im) { const s = Math.sqrt(nv / 2); for (let k = 0; k < numel(x); k++) { out.re[k] += s * it.randn(); out.im[k] += s * it.randn(); } }
  else { const s = Math.sqrt(nv); for (let k = 0; k < numel(x); k++) out.re[k] += s * it.randn(); }
  return out;
};

// Strings and output
BI.num2str = (a) => {
  const v = need(a, 1, 'num2str')[0];
  if (isNum(v) && v.char) return v;
  if (a.length > 1 && a[1].char) return Str(formatSpec(toStr(a[1]), [v]));
  const s = num2strJS(num(v), a.length > 1 ? scal(a[1]) : null);
  return s.includes('\n') ? charRows(s.split('\n')) : Str(s);
};
BI.int2str = (a) => BI.num2str([BI.round([a[0]])]);
BI.mat2str = (a) => {
  const v = need(a, 1, 'mat2str')[0], p = a[1] ? scal(a[1]) : 15;
  if (v.char) return Str(`'${toStr(v)}'`);
  const one = (k) => {
    const g = (x) => (Number.isNaN(x) ? 'NaN' : !Number.isFinite(x) ? (x < 0 ? '-Inf' : 'Inf') : (x < 0 ? '-' : '') + fmtG(Math.abs(x), p));
    if (v.logical) return v.re[k] ? 'true' : 'false';
    return v.im && v.im[k] !== 0 ? g(v.re[k]) + (v.im[k] < 0 ? '-' : '+') + g(Math.abs(v.im[k])) + 'i' : g(v.re[k]);
  };
  if (isScalar(v)) return Str(one(0));
  const rows = range0(v.rows).map((r) => range0(v.cols).map((c) => one(r + c * v.rows)).join(' '));
  return Str(`[${rows.join(';')}]`);
};
BI.sprintf = (a) => Str(formatSpec(toStr(need(a, 1, 'sprintf')[0]), a.slice(1)));
BI.fprintf = (a, n, it) => {
  if (a.length >= 2 && isNum(a[0]) && !a[0].char && isScalar(a[0]) && a[1].char) a = a.slice(1);
  if (!a.length || !a[0].char) fail('fprintf: the first argument must be a format string.');
  it.print(formatSpec(toStr(a[0]), a.slice(1)));
};
BI.printf = BI.fprintf;
BI.disp = (a, n, it) => { it.print(dispText(need(a, 1, 'disp')[0])); };
BI.display = BI.disp;
BI.strcat = (a) => Str(a.map((v) => (isNum(v) && v.char ? toStr(v).replace(/\s+$/, '') : toStr(v))).join(''));
BI.upper = (a) => Str(toStr(a[0]).toUpperCase()); BI.lower = (a) => Str(toStr(a[0]).toLowerCase());
BI.strtrim = (a) => Str(toStr(a[0]).trim());
BI.strrep = (a) => Str(toStr(need(a, 3, 'strrep')[0]).split(toStr(a[1])).join(toStr(a[2])));
BI.strcmp = (a) => B(isNum(a[0]) && isNum(a[1]) && !!a[0].char && !!a[1].char && toStr(a[0]) === toStr(a[1]));
BI.strcmpi = (a) => B(isNum(a[0]) && isNum(a[1]) && !!a[0].char && !!a[1].char && toStr(a[0]).toLowerCase() === toStr(a[1]).toLowerCase());
BI.num2cell = (a) => { const v = a[0]; return { cell: true, rows: v.rows, cols: v.cols, items: range0(numel(v)).map((k) => elem(v, k)) }; };
BI.str2double = (a) => {
  const t = toStr(a[0]).trim();
  if (/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(t)) return S(Number(t));
  if (/^[-+]?inf$/i.test(t)) return S(t.startsWith('-') ? -Infinity : Infinity);
  return S(NaN);
};
BI.str2num = (a, n, it) => { try { return it.evalString(toStr(a[0])); } catch (e) { return M(0, 0); } };
BI.dec2bin = (a) => {
  const v = num(a[0]), w = a[1] ? scal(a[1]) : 0, strs = Array.from(v.re, (x) => Math.floor(x).toString(2));
  const len = Math.max(w, ...strs.map((s) => s.length)); return charRows(strs.map((s) => s.padStart(len, '0')));
};
BI.bin2dec = (a) => { const lines = charLines(a[0]); return colv(lines.map((l) => parseInt(l.replace(/\s/g, ''), 2))); };
BI.error = (a) => {
  let args = need(a, 1, 'error');
  if (args.length >= 2 && /^[\w-]+(:[\w-]+)+$/.test(toStr(args[0]))) args = args.slice(1);
  fail(args.length > 1 ? formatSpec(toStr(args[0]), args.slice(1)) : toStr(args[0]));
};
BI.warning = (a, n, it) => {
  if (!a.length) return;
  const s = toStr(a[0]);
  if (['on', 'off', 'query'].includes(s)) return;
  const args = a.length >= 2 && /^[\w-]+(:[\w-]+)+$/.test(s) ? a.slice(1) : a;
  it.print(`Warning: ${args.length > 1 ? formatSpec(toStr(args[0]), args.slice(1)) : toStr(args[0])}\n`);
};
BI.assert = (a) => { if (!truthy(need(a, 1, 'assert')[0])) fail(a[1] ? formatSpec(toStr(a[1]), a.slice(2)) : 'Assertion failed.'); };
BI.deal = (a, nargout) => (a.length === 1 ? Array.from({ length: Math.max(1, nargout) }, () => a[0]) : a);
BI.feval = (a, nargout, it) => it.callValue(need(a, 1, 'feval')[0], a.slice(1), nargout);
BI.arrayfun = (a, nargout, it) => {
  const f = need(a, 2, 'arrayfun')[0], arrs = a.slice(1);
  if (arrs.some((x) => isNum(x) && x.char && /^uniformoutput$/i.test(toStr(x)))) fail('arrayfun: UniformOutput is not supported.');
  const N = numel(arrs[0]), out = M(arrs[0].rows, arrs[0].cols);
  for (let k = 0; k < N; k++) {
    const r = it.callValue(f, arrs.map((x) => elem(x, k)), 1)[0];
    if (!r || !isNum(r) || numel(r) !== 1) fail('arrayfun: the function must return a scalar.');
    out.re[k] = r.re[0];
    if (r.im) { if (!out.im) out.im = new Float64Array(N); out.im[k] = r.im[0]; }
  }
  return out;
};
BI.func2str = (a) => Str(a[0].src);
BI.input = BI.keyboard = () => fail('input is not available in the browser code pad.');
BI.tic = (a, n, it) => { it.t0 = Date.now(); };
BI.toc = (a, n, it) => { const t = (Date.now() - it.t0) / 1000; if (n === 0) it.print(`Elapsed time is ${t.toFixed(6)} seconds.\n`); else return S(t); };
BI.clc = (a, n, it) => { it.outParts = []; it.outLen = 0; };
BI.clear = BI.clearvars = (a, n, it) => {
  const names = a.map(toStr).filter((s) => !['all', '-all', 'variables', 'functions'].includes(s));
  if (!names.length) it.scope.clear(); else names.forEach((s) => it.scope.delete(s));
};
BI.rng = (a, n, it) => { const s = a.length ? (a[0].char ? (toStr(a[0]) === 'shuffle' ? Date.now() : 0) : scal(a[0])) : 0; it.seed(s); };
for (const name of ['format', 'more', 'pkg', 'drawnow', 'pause', 'box', 'colorbar', 'sgtitle', 'text', 'set', 'shg', 'colormap']) BI[name] = () => {};

// Plotting
const LINESPEC = /^[-:.ox+*sdv^<>phrgbcmykw]+$/;
const PLOT_PROPS = new Set(['linewidth', 'displayname', 'color', 'markersize', 'linestyle', 'marker', 'markerfacecolor', 'markeredgecolor', 'basevalue']);
function newFig() { return { kind: 'line', title: '', xlabel: '', ylabel: '', series: [], grid: false, xlim: null, ylim: null, xscale: 'linear', yscale: 'linear' }; }
function thin(arr) {
  if (arr.length <= MAX_POINTS) return arr;
  const step = Math.ceil(arr.length / MAX_POINTS), out = [];
  for (let k = 0; k < arr.length; k += step) out.push(arr[k]);
  return out;
}
function splitXY(x, y) {
  const cols = (m) => range0(m.cols).map((c) => Array.from(m.re.subarray(c * m.rows, (c + 1) * m.rows)));
  const rows = (m) => range0(m.rows).map((r) => range0(m.cols).map((c) => m.re[r + c * m.rows]));
  let ys;
  if (isVec(y)) ys = [Array.from(y.re)];
  else if (x && isVec(x) && numel(x) === y.cols && numel(x) !== y.rows) ys = rows(y);
  else ys = cols(y);
  const n = ys[0].length;
  let xs;
  if (!x) xs = ys.map(() => range0(n).map((k) => k + 1));
  else if (isVec(x)) { const xv = Array.from(x.re); if (xv.length !== n) fail('Vectors must be the same length.'); xs = ys.map(() => xv); }
  else { if (x.rows !== y.rows || x.cols !== y.cols) fail('Vectors must be the same length.'); xs = cols(x); }
  return ys.map((v, k) => [xs[k], v]);
}
function plotCmd(it, args, kind, scales, defStyle) {
  const groups = [];
  for (let i = 0; i < args.length;) {
    const a = args[i];
    if (!isNum(a)) fail('plot: invalid argument.');
    if (a.char) {
      const s = toStr(a), low = s.toLowerCase();
      if (low === 'filled') { i++; continue; }
      if (PLOT_PROPS.has(low)) { if (low === 'displayname' && groups.length && args[i + 1]) groups[groups.length - 1].label = toStr(args[i + 1]); i += 2; continue; }
      if (groups.length && LINESPEC.test(s)) { groups[groups.length - 1].style = s; i++; continue; }
      fail(`plot: unrecognised option '${s}'.`);
    }
    let x = null, y = a; i++;
    if (i < args.length && isNum(args[i]) && !args[i].char) { x = a; y = args[i]; i++; }
    groups.push({ x, y, style: defStyle || '', label: '' });
  }
  if (!groups.length) fail('Not enough input arguments for plot.');
  const fig = it.fig();
  if (!it.hold) { fig.series = []; fig.kind = kind; } else if (!fig.series.length) fig.kind = kind;
  if (scales) { fig.xscale = scales[0]; fig.yscale = scales[1]; }
  let warned = false;
  for (const g of groups) {
    let { x, y } = g;
    if (!numel(y)) continue;
    if (!x && y.im) { x = BI.real([y]); y = BI.imag([y]); }
    else if ((x && x.im) || y.im) {
      if (!warned) it.print('Warning: Imaginary parts of complex X and/or Y arguments ignored.\n');
      warned = true; if (x) x = BI.real([x]); y = BI.real([y]);
    }
    for (const [xs, ys] of splitXY(x, y)) fig.series.push({ x: thin(xs), y: thin(ys), style: g.style, label: g.label, kind });
  }
}
BI.plot = (a, n, it) => plotCmd(it, a, 'line');
BI.stairs = BI.area = BI.plot3 = BI.plot;
BI.stem = (a, n, it) => plotCmd(it, a, 'stem');
BI.bar = BI.stem;
BI.semilogy = (a, n, it) => plotCmd(it, a, 'line', ['linear', 'log']);
BI.semilogx = (a, n, it) => plotCmd(it, a, 'line', ['log', 'linear']);
BI.loglog = (a, n, it) => plotCmd(it, a, 'line', ['log', 'log']);
BI.scatter = (a, n, it) => plotCmd(it, [...a.slice(0, 2), ...a.slice(2).filter((v) => isNum(v) && v.char && LINESPEC.test(toStr(v)))], 'line', null, 'o');
BI.figure = (a, n, it) => { it.plots.push(newFig()); it.cur = it.plots.length - 1; it.hold = false; };
BI.subplot = BI.figure;
BI.hold = (a, n, it) => { const s = a.length ? toStr(a[0]).toLowerCase() : it.hold ? 'off' : 'on'; it.hold = s === 'on' || s === 'all'; };
BI.grid = (a, n, it) => { const f = it.fig(), s = a.length ? toStr(a[0]).toLowerCase() : f.grid ? 'off' : 'on'; f.grid = s !== 'off'; };
BI.close = (a, n, it) => { it.plots = []; it.cur = -1; it.hold = false; };
BI.clf = (a, n, it) => { it.fig().series = []; };
for (const k of ['title', 'xlabel', 'ylabel']) BI[k] = (a, n, it) => { it.fig()[k] = toStr(need(a, 1, k)[0]); };
BI.legend = (a, n, it) => {
  const f = it.fig(), labels = [];
  for (let i = 0; i < a.length; i++) {
    if (isCell(a[i])) a[i].items.forEach((x) => labels.push(toStr(x)));
    else { const s = toStr(a[i]); if (/^location$|^orientation$/i.test(s)) { i++; continue; } if (/^(show|hide|off|boxoff|boxon)$/i.test(s)) continue; labels.push(s); }
  }
  labels.forEach((l, k) => { if (f.series[k]) f.series[k].label = l; });
};
BI.xlim = (a, n, it) => { if (a.length && !a[0].char) it.fig().xlim = vecRe(a[0]).slice(0, 2); };
BI.ylim = (a, n, it) => { if (a.length && !a[0].char) it.fig().ylim = vecRe(a[0]).slice(0, 2); };
BI.axis = (a, n, it) => { if (a.length && !a[0].char && numel(a[0]) >= 4) { const v = vecRe(a[0]); it.fig().xlim = v.slice(0, 2); it.fig().ylim = v.slice(2, 4); } };

// ===== Interpreter ==========================================================
function collectIds(node, set) {
  if (!node || typeof node !== 'object') return set;
  if (Array.isArray(node)) { node.forEach((n) => collectIds(n, set)); return set; }
  if (node.type === 'id' || node.type === 'call' || node.type === 'cellidx') set.add(node.name);
  for (const k of Object.keys(node)) if (node[k] && typeof node[k] === 'object') collectIds(node[k], set);
  return set;
}
class Interp {
  constructor() {
    this.outParts = []; this.outLen = 0; this.plots = []; this.cur = -1; this.hold = false;
    this.funcs = Object.create(null); this.endStack = []; this.depth = 0; this.scope = null; this.t0 = Date.now();
    this.seed(Date.now());
  }
  print(s) {
    if (this.outLen + s.length > OUT_LIMIT) {
      this.outParts.push(s.slice(0, Math.max(0, OUT_LIMIT - this.outLen)), '\n[output truncated]\n');
      this.outLen = OUT_LIMIT + 1; throw STOP;
    }
    this.outParts.push(s); this.outLen += s.length;
  }
  seed(n) {   // xorshift32, seeded deterministically by rng(n)
    this.state = ((Math.floor(Math.abs(n)) % 4294967296) ^ 0x9e3779b9) >>> 0 || 1; this.spare = null;
    for (let k = 0; k < 16; k++) this.rand();
  }
  rand() {
    let s = this.state; s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; this.state = s;
    return s / 4294967296;
  }
  randn() {
    if (this.spare !== null) { const v = this.spare; this.spare = null; return v; }
    const u = 1 - this.rand(), t = 2 * Math.PI * this.rand(), r = Math.sqrt(-2 * Math.log(u));
    this.spare = r * Math.sin(t); return r * Math.cos(t);
  }
  fig() { if (this.cur < 0 || !this.plots[this.cur]) { this.plots.push(newFig()); this.cur = this.plots.length - 1; } return this.plots[this.cur]; }
  finishPlots() {
    return this.plots.filter((f) => f.series.length).map((f) => ({
      ...f, kind: f.series[0].kind,
      series: f.series.map((s) => ({ x: Array.from(s.x), y: Array.from(s.y), style: s.style, label: s.label, kind: s.kind })),
    }));
  }
  evalString(src) { const p = new Parser(tokenize(src), src); const e = p.parseExpr(); if (p.peek().type !== 'eof') p.fail('Unexpected text'); return this.ev(e, new Map()); }
  execBlock(stmts, sc) { for (const s of stmts) this.exec(s, sc); }
  exec(s, sc) {
    try {
      switch (s.type) {
        case 'expr': return this.execExpr(s, sc);
        case 'assign': return this.execAssign(s, sc);
        case 'multi': return this.execMulti(s, sc);
        case 'if':
          for (const c of s.clauses) if (truthy(this.ev(c.cond, sc))) return this.execBlock(c.body, sc);
          if (s.elseBody) this.execBlock(s.elseBody, sc);
          return;
        case 'for': return this.execFor(s, sc);
        case 'while':
          while (truthy(this.ev(s.cond, sc))) {
            try { this.execBlock(s.body, sc); } catch (e) { if (e === BREAK) break; if (e !== CONTINUE) throw e; }
          }
          return;
        case 'switch': return this.execSwitch(s, sc);
        case 'try':
          try { this.execBlock(s.body, sc); } catch (e) {
            if (!(e instanceof MError)) throw e;
            if (s.id) sc.set(s.id, Str(e.message));
            this.execBlock(s.cbody, sc);
          }
          return;
        case 'break': throw BREAK;
        case 'continue': throw CONTINUE;
        case 'return': throw RETURN;
        case 'cmd': this.callNamed(s.name, s.args.map(Str), 0); return;
      }
    } catch (e) {
      if (e instanceof MError) { if (e.line == null) e.line = s.line; throw e; }
      if (e instanceof Error) {
        const m = new MError(/call stack/i.test(e.message) ? 'Maximum recursion limit reached.' : `Internal error: ${e.message}`);
        m.line = s.line; throw m;
      }
      throw e;
    }
  }
  show(name, v) { this.print(showText(name, v)); }
  execExpr(s, sc) {
    const e = s.expr;
    if (e.type === 'id' && sc.has(e.name)) { if (s.print) this.show(e.name, sc.get(e.name)); return; }
    let outs;
    if (e.type === 'id') outs = this.callNamed(e.name, [], 0);
    else if (e.type === 'call') outs = this.evalCall(e, sc, 0);
    else outs = [this.ev(e, sc)];
    if (outs.length && outs[0] !== undefined) { sc.set('ans', outs[0]); if (s.print) this.show('ans', outs[0]); }
  }
  indexArgs(v, argNodes, sc) {
    const n = argNodes.length;
    return argNodes.map((a, k) => {
      if (a.type === 'colon') return COLON;
      this.endStack.push({ v, k, n });
      try { return this.ev(a, sc); } finally { this.endStack.pop(); }
    });
  }
  execAssign(s, sc) {
    const val = this.ev(s.rhs, sc);
    if (!s.args) sc.set(s.name, val);
    else {
      let cur = sc.get(s.name);
      if (cur === undefined) cur = M(0, 0);
      if (isFH(cur)) fail(`Cannot index into the function handle '${s.name}'.`);
      sc.set(s.name, assignIndex(cur, this.indexArgs(cur, s.args, sc), val));
    }
    if (s.print) this.show(s.name, sc.get(s.name));
  }
  execMulti(s, sc) {
    const n = s.lhs.length;
    let outs;
    if (s.rhs.type === 'call') outs = this.evalCall(s.rhs, sc, n);
    else if (s.rhs.type === 'id' && !sc.has(s.rhs.name)) outs = this.callNamed(s.rhs.name, [], n);
    else outs = [this.ev(s.rhs, sc)];
    s.lhs.forEach((name, k) => {
      if (name === null) return;
      if (outs[k] === undefined) fail('Insufficient number of outputs from right hand side of equal sign to satisfy assignment.');
      sc.set(name, outs[k]);
      if (s.print) this.show(name, outs[k]);
    });
  }
  execFor(s, sc) {
    const V = this.ev(s.expr, sc);
    const iter = (val) => {
      sc.set(s.var, val);
      try { this.execBlock(s.body, sc); } catch (e) { if (e === BREAK) return false; if (e !== CONTINUE) throw e; }
      return true;
    };
    if (isCell(V)) { for (const item of V.items) if (!iter({ cell: true, rows: 1, cols: 1, items: [item] })) break; return; }
    if (!isNum(V) || !numel(V)) return;
    for (let c = 0; c < V.cols; c++) {
      const val = V.rows === 1 ? elem(V, c) : indexRead(V, [COLON, S(c + 1)]);
      if (!iter(val)) break;
    }
  }
  execSwitch(s, sc) {
    const v = this.ev(s.subject, sc);
    const match = (c) => {
      if (isCell(c)) return c.items.some(match);
      if (!isNum(c) || !isNum(v)) return false;
      if (v.char || c.char) return !!(v.char && c.char) && toStr(v) === toStr(c);
      return numel(c) > 0 && numel(v) > 0 && c.re[0] === v.re[0] && (c.im ? c.im[0] : 0) === (v.im ? v.im[0] : 0);
    };
    for (const cs of s.cases) if (match(this.ev(cs.value, sc))) return this.execBlock(cs.body, sc);
    if (s.otherwise) this.execBlock(s.otherwise, sc);
  }
  ev(node, sc) {
    switch (node.type) {
      case 'num': return node.imag ? Cx(0, node.v) : S(node.v);
      case 'str': return Str(node.v);
      case 'id': {
        const v = sc.get(node.name);
        if (v !== undefined) { v.own = false; return v; }
        const r = this.callNamed(node.name, [], 1);
        if (!r.length || r[0] === undefined) fail(`'${node.name}' does not return a value.`);
        return r[0];
      }
      case 'paren': return this.ev(node.e, sc);
      case 'call': {
        const r = this.evalCall(node, sc, 1);
        if (!r.length || r[0] === undefined) fail(`'${node.name}' does not return a value.`);
        return r[0];
      }
      case 'cellidx': {
        const c = sc.get(node.name);
        if (!isCell(c)) fail(c === undefined ? `Undefined function or variable '${node.name}'.` : `'${node.name}' is not a cell array; use () to index.`);
        const r = indexRead(c, this.indexArgs(c, node.args, sc));
        if (r.items.length !== 1) fail('Only one cell element can be read at a time.');
        return r.items[0];
      }
      case 'end': {
        const c = this.endStack[this.endStack.length - 1];
        if (!c) fail("'end' can only be used inside an index.");
        return S(c.n === 1 ? numel(c.v) : c.k === 0 ? c.v.rows : c.k === 1 ? c.v.cols : 1);
      }
      case 'colon': fail("':' can only be used inside an index.");
      // falls through (fail throws)
      case 'bin': return binop(node.op, this.ev(node.a, sc), this.ev(node.b, sc));
      case 'un': return unop(node.op, this.ev(node.a, sc));
      case 'post': return trans(this.ev(node.a, sc), node.op === "'");
      case 'oror': return B(truthy(this.ev(node.a, sc)) || truthy(this.ev(node.b, sc)));
      case 'andand': return B(truthy(this.ev(node.a, sc)) && truthy(this.ev(node.b, sc)));
      case 'range': {
        const a = this.ev(node.a, sc), b = this.ev(node.b, sc), st = node.s ? this.ev(node.s, sc) : null;
        if (!numel(a) || !numel(b) || (st && !numel(st))) return M(1, 0);
        return makeRange(scal(a), st ? scal(st) : 1, scal(b));
      }
      case 'matrix': return concat(node.rows.map((row) => row.map((e) => this.ev(e, sc))));
      case 'cell': {
        const rows = node.rows.map((r) => r.map((e) => this.ev(e, sc)));
        const R = rows.length, Cn = R ? rows[0].length : 0;
        if (rows.some((r) => r.length !== Cn)) fail('Dimensions of arrays being concatenated are not consistent.');
        const items = new Array(R * Cn);
        rows.forEach((r, i) => r.forEach((v, j) => { items[i + j * R] = v; }));
        return { cell: true, rows: R, cols: Cn, items };
      }
      case 'anon': {
        const cap = new Map();
        for (const name of collectIds(node.body, new Set())) {
          if (node.params.includes(name) || !sc.has(name)) continue;
          const v = sc.get(name); v.own = false; cap.set(name, v);
        }
        return { fh: true, rows: 1, cols: 1, params: node.params, body: node.body, cap, src: node.src };
      }
      case 'fhandle': return { fh: true, rows: 1, cols: 1, name: node.name, src: '@' + node.name };
    }
    fail(`Unsupported expression '${node.type}'.`);
  }
  evalCall(node, sc, nargout) {
    const v = sc.get(node.name);
    if (v !== undefined) {
      if (isFH(v)) return this.callFH(v, node.args.map((a) => this.ev(a, sc)), nargout);
      return [indexRead(v, this.indexArgs(v, node.args, sc))];
    }
    const args = node.args.map((a) => (a.type === 'colon' ? Str(':') : this.ev(a, sc)));
    return this.callNamed(node.name, args, nargout);
  }
  callNamed(name, args, nargout) {
    const f = this.funcs[name];
    if (f) return this.callUser(f, args, nargout);
    const b = BI[name];
    if (b) { const r = b(args, nargout, this); return r === undefined ? [] : Array.isArray(r) ? r : [r]; }
    fail(`Undefined function or variable '${name}'.`);
  }
  callValue(f, args, nargout) {
    if (isFH(f)) return this.callFH(f, args, nargout);
    if (isNum(f) && f.char) return this.callNamed(toStr(f), args, nargout);
    fail('Expected a function handle or function name.');
  }
  callFH(f, args, nargout) {
    if (f.name) return this.callNamed(f.name, args, nargout);
    if (args.length > f.params.length) fail('Too many input arguments.');
    const sc = new Map(f.cap);
    f.params.forEach((p, k) => { if (k < args.length) sc.set(p, args[k]); });
    const prev = this.scope; this.scope = sc;
    try { return f.body.type === 'call' ? this.evalCall(f.body, sc, nargout) : [this.ev(f.body, sc)]; }
    finally { this.scope = prev; }
  }
  callUser(f, args, nargout) {
    if (args.length > f.params.length) fail(`Too many input arguments for '${f.name}'.`);
    if (nargout > Math.max(1, f.outs.length)) fail(`Too many output arguments for '${f.name}'.`);
    if (this.depth >= 200) fail('Maximum recursion limit of 200 reached.');
    const sc = new Map(), prev = this.scope;
    f.params.forEach((p, k) => { if (k < args.length && p !== '~') sc.set(p, args[k]); });
    sc.set('nargin', S(args.length)); sc.set('nargout', S(nargout));
    this.depth++; this.scope = sc;
    try { this.execBlock(f.body, sc); } catch (e) { if (e !== RETURN) throw e; } finally { this.depth--; this.scope = prev; }
    const outs = [];
    for (let k = 0; k < Math.max(1, nargout) && k < f.outs.length; k++) {
      const v = sc.get(f.outs[k]);
      if (v === undefined) { if (k < nargout) fail(`Output argument '${f.outs[k]}' was not set by '${f.name}'.`); break; }
      outs.push(v);
    }
    return outs;
  }
}

function run(code) {
  code = String(code == null ? '' : code);
  const it = new Interp();
  WARN = (m) => it.print(`Warning: ${m}\n`);
  let error = null;
  try {
    const prog = new Parser(tokenize(code), code).parseProgram();
    it.funcs = prog.funcs;
    const sc = new Map(); it.scope = sc;
    it.execBlock(prog.body, sc);
  } catch (e) {
    if (e === STOP) error = 'Output limit reached (200 KB); execution stopped.';
    else if (e === RETURN || e === BREAK || e === CONTINUE) { /* script ended early */ }
    else if (e instanceof MError) error = (e.line != null ? `Error on line ${e.line}: ` : 'Error: ') + e.message;
    else error = `Internal error: ${e && e.message}`;
  }
  return { out: it.outParts.join(''), plots: it.finishPlots(), error };
}

if (typeof self !== 'undefined' && typeof importScripts === 'function') {
  self.onmessage = (ev) => {
    const code = ev && ev.data && typeof ev.data.code === 'string' ? ev.data.code : '';
    let r;
    try { r = run(code); } catch (e) { r = { out: '', plots: [], error: `Internal error: ${e && e.message}` }; }
    self.postMessage(r);
  };
}
if (typeof module !== 'undefined') module.exports = { run };
