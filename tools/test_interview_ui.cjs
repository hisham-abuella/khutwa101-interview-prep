// Run from the repository root with Node 24 and jsdom 29 available.
// This tests DOM interactions, not rendering, microphone hardware or AI quality.
const {JSDOM} = require('jsdom');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function run(prefix) {
  const page = prefix + 'interview-prep/';
  const dom = new JSDOM(fs.readFileSync(page + 'index.html', 'utf8'), {
    url: 'http://localhost/' + page, runScripts: 'outside-only', pretendToBeVisual: true
  });
  const w = dom.window, d = w.document;
  const $ = id => d.getElementById(id);
  const click = id => $(id).click();
  const errors = [], reviews = [];
  const noop = () => {};
  const until = async predicate => {
    for (let i = 0; i < 100 && !predicate(); i++) await sleep(30);
    assert.ok(predicate(), String(predicate));
  };
  try {
    w.addEventListener('error', e => errors.push(e.message));
    w.HTMLElement.prototype.scrollIntoView = w.scrollTo = w.scrollBy = w.print = noop;
    w.HTMLDialogElement.prototype.showModal = function(){ this.open = true; };
    w.HTMLDialogElement.prototype.close = function(){ this.open = false; this.dispatchEvent(new w.Event('close')); };
    w.matchMedia = () => ({matches:false, addEventListener:noop});
    w.ResizeObserver = class { observe(){} };
    w.HTMLCanvasElement.prototype.getContext = () => new Proxy({measureText:() => ({width:8})}, {get:(obj,k) => obj[k] || noop});
    w.fetch = async (url, options) => {
      const file = new URL(url,w.location).pathname.slice(1);
      const result = data => ({ok:true,json:async () => data});
      if (file === 'api/status') return result({ai:{kind:'ollama', label:'Test', local:true}});
      if (file === 'api/ai/review') {
        const request = JSON.parse(options.body);
        reviews.push(request);
        return result({covered_ok:true, covered:request.points.map(() => true), feedback:'Test', follow_up:'Why?'});
      }
      return fs.existsSync(file) ? result(JSON.parse(fs.readFileSync(file,'utf8'))) : {ok:false,status:404};
    };
    w.confirm = () => true;
    w.localStorage.setItem('k101-interview-ai','false');
    w.localStorage.setItem('k101-sound','[false]');
    // Execute the actual page scripts and add-ons in document order, without a server.
    for (let i = 0; i < d.scripts.length; i++) {
      const script = d.scripts[i];
      if (!script.src) continue;
      Object.defineProperty(d,'currentScript',{configurable:true,value:script});
      w.eval(fs.readFileSync(new URL(script.src).pathname.slice(1),'utf8'));
    }
    const K = w.K101;
    await until(() => $('quick') && $('lcOn') && $('lcByok'));
    assert(!$('company'));
    assert.equal($('name').value,'');
    assert.equal($('cv').value,'');
    click('theme');
    assert.equal(d.documentElement.dataset.theme, 'dark');
    click('lcOn');
    click('quick');
    assert.equal(K.S.queue.length,5);
    assert.equal(K.S.phase,'ask');
    assert($('lcCx'));
    assert.equal(w.dispatchEvent(new w.Event('beforeunload', {cancelable:true})), false);
    d.querySelector('[data-tab="code"]').click();
    await until(() => $('lcCx').classList.contains('docked'));
    assert(!$('lcCx').hidden);
    d.querySelector('[data-tab="text"]').click();
    click('hint');
    assert($('sessionDialog').open);
    click('dismiss');
    click('pauseSession');
    assert(K.S.paused);
    click('dismiss');
    assert(!K.S.paused);
    click('bookmark');
    click('skip');
    assert.equal(K.S.phase,'fb');
    click('retry');
    $('answer').value = 'test';
    d.querySelector('.lc-cx-send').click();
    $('answer').value = 'draft';
    click('submit');
    await until(() => K.S.phase === 'fb');
    assert.equal(K.S.results[0].answer,'test\n\ndraft');
    assert.equal(reviews.length,0);
    click('next');
    click('finish');
    click('accept');
    assert.equal(K.S.phase,'report');
    assert.equal(K.S.queue.length,1);
    assert(!$('practiceWeak').hidden);
    click('practiceWeak');
    assert.equal(K.S.queue.length,1);
    click('skip');
    click('next');
    click('again');
    assert(!$('savedRun').hidden);
    click('custom');
    click('stepNext');
    click('stepNext');
    $('count').value = '3';
    $('mode').value = 'mock';
    click('start');
    assert(K.S.setup.mock);
    assert($('hint').hidden);
    assert.equal(K.S.queue.length,3);
    $('answer').value = 'one two three four';
    click('submit');
    await until(() => K.S.idx === 1);
    assert.equal(K.S.phase,'ask');
    assert($('feedback').hidden);
    click('skip');
    click('skip');
    assert.equal(K.S.phase,'report');
    assert.equal(reviews.length,0);
    click('again');
    click('daily');
    assert.equal(K.S.queue.length,1);
    click('finish');
    click('accept');
    assert.equal(K.S.phase,'setup');
    click('topics');
    click('topicStart');
    assert(K.S.queue.every(it => K.getQ(it).topic === $('oneTopic').value));
    click('finish');
    click('accept');

    // Two graded questions on one topic and one on another. A topic-weighted
    // average would be 50%. A fourth, unrated question must not lower the score.
    click('custom');
    click('stepNext');
    click('stepNext');
    $('mode').value = 'practice';
    click('start');
    const [a,b] = K.D.questions.filter(q => q.topic === 'ofdm');
    const c = K.D.questions.find(q => q.topic !== a.topic);
    K.S.queue = [a,b,c].map(q => ({kind:'bank',id:q.id}));
    K.S.queue.push({kind:'rep',id:K.D.reported[0].id});
    $('answer').value = 'test';
    click('submit');
    await until(() => K.S.results[0]?.byAI);
    assert.equal(reviews.length,1);
    click('next');
    click('skip');
    click('next');
    click('skip');
    click('next');
    $('answer').value = 'test';
    click('submit');
    await until(() => K.S.phase === 'fb');
    assert.equal(K.score(3),null);
    click('next');
    assert.equal($('repScore').textContent,'33%');
    assert.equal(w.dispatchEvent(new w.Event('beforeunload', {cancelable:true})), true);
    click('wbPdf');
    assert.equal(d.querySelector('.pp-score').textContent,'33%');
    assert.deepEqual(errors,[]);
    console.log(page, 'passed');
  } finally {
    await sleep(80);
    w.close();
  }
}
(async () => { for (const prefix of ['', 'ar/', 'eg/']) await run(prefix); })();
