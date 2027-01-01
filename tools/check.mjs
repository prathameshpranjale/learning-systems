// Opens the site in headless Chrome and checks it like a reader would. Run: node tools/check.mjs [d|t|p] [part/of]
//   d = 1440 px, t = 820 px dark, p = 390 px. "1/3" checks the first third of the lessons, so that parts can run at the same time.
// CHROME=path of the browser, BASE=address of a published copy (default: the local index.html).
import { spawn } from 'child_process'; import fs from 'fs'; import os from 'os'; import path from 'path'; import { pathToFileURL, fileURLToPath } from 'url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), v = process.argv[2] || 'd', [part, of] = (process.argv[3] || '1/1').split('/').map(Number), [w, h, theme] = { d: [1440, 900, 'light'], t: [820, 1100, 'dark'], p: [390, 844, 'light'] }[v];
const chrome = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(fs.existsSync), prof = fs.mkdtempSync(path.join(os.tmpdir(), 'ls-check-')), port = 20000 + Math.floor(Math.random() * 20000);
const ch = spawn(chrome, ['--headless=new', '--disable-gpu', '--remote-debugging-port=' + port, '--user-data-dir=' + prof, '--allow-file-access-from-files', '--force-prefers-reduced-motion', '--disable-ipc-flooding-protection', 'about:blank'], { stdio: 'ignore' }), sleep = ms => new Promise(r => setTimeout(r, ms));
let tab; for (let i = 0; i < 80 && !tab; i++) { await sleep(200); try { tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page'); } catch { /* not ready */ } }
const ws = new WebSocket(tab.webSocketDebuggerUrl), wait = {}, errors = []; let id = 0; await new Promise(r => { ws.onopen = r; });
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) wait[m.id]?.(m); else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
const send = (method, params = {}) => new Promise(r => { wait[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
const ev = async f => { const r = await send('Runtime.evaluate', { returnByValue: true, awaitPromise: true, userGesture: true, expression: typeof f === 'string' ? f : `(${f})()` }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'error in the page'); return r.result.result.value; };
// Wait until the page is really there, also when the computer is busy
const ready = async () => { for (let i = 0; i < 150; i++) { await sleep(200); try { if (await ev('document.readyState === "complete" && typeof TOPICS === "object" && typeof CONCEPTS === "object" && !!document.querySelector("#main h1, main h1, h1")')) return sleep(200); } catch { /* still loading */ } } throw new Error('The page did not load'); };
let ok = 0; const bad = [], T = (name, c, x) => { if (c) ok++; else bad.push(name + (x === undefined ? '' : ' | ' + x)); };
await send('Page.enable'); await send('Runtime.enable'); await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 });
await send('Page.navigate', { url: process.env.BASE || pathToFileURL(path.join(root, 'index.html')).href }); await ready();
const store = o => ev(`localStorage.setItem('interview-prep', ${JSON.stringify(JSON.stringify(Object.assign({ theme }, o)))})`), go = async (hash, ms = 25) => { await ev(`location.hash = ${JSON.stringify(hash)}`); await sleep(ms); };
await store({ quiz: { caching: { best: 33, total: 42 } } }); await send('Page.reload'); await ready();

// Runs inside the page on each lesson or concept
const look = () => {
  document.querySelectorAll('.qas details').forEach(d => { d.open = true; });
  const out = [], wide = document.documentElement.scrollWidth - innerWidth; if (wide > 0) out.push('page is ' + wide + ' px too wide');
  document.querySelectorAll('.scene').forEach((s, i) => { if (s.scrollWidth > s.clientWidth + 1) out.push('picture row ' + i + ' does not fit'); });
  let steps = 0;
  // Diagrams with written steps: a moving graph, a timeline with a clock, rows that appear
  const own = [...document.querySelectorAll('.caps')]; own.forEach((ol, k) => {
    const d = ol.closest('.hasplay'), n = ol.children.length, at = `moving diagram ${k}`; if (!d) { out.push(at + ' has no player'); return; }
    const nx = d.querySelector('.nx'), shape = () => [...d.querySelectorAll('.nd,.its span,.ways>*,.msgp,.cross,.tl span,.tnow,.cells>*')].map(x => (x.getAttribute('class') || '') + (x.matches('.nd,.msgp') ? x.textContent : '') + (x.getAttribute('transform') || '') + (x.style?.left || '') + (x.getAttribute('x1') || '')).join(); let old = '', h = 0;
    for (let i = 0; i < n; i++) {
      if (i) nx.click(); steps++; const s = shape(), H = Math.round(d.getBoundingClientRect().height); if (s === old) out.push(`${at}: step ${i + 1} changes nothing`); if (h && Math.abs(H - h) > 1) out.push(`${at}: step ${i + 1} changes the height from ${h} to ${H}`); old = s; h = H;
      if (!d.querySelector('.pl p').textContent.startsWith(i + 1 + ' of ' + n)) out.push(at + ': wrong caption');
      const box = d.getBoundingClientRect(), nds = [...d.querySelectorAll('.nd')]; nds.forEach((x, j) => {
        const r = x.getBoundingClientRect(); if (r.left < box.left || r.right > box.right || r.bottom > box.bottom) out.push(`${at}: a box leaves the frame`);
        x.querySelectorAll('.nn span,.its span').forEach(t => { const q = t.getBoundingClientRect(); if (q.left < r.left - 1 || q.right > r.right + 1 || q.bottom > r.bottom + 1 || t.scrollWidth > t.clientWidth + 1 && t.matches('.its span')) out.push(`${at}: "${t.textContent}" does not fit`); });
        nds.slice(j + 1).forEach(y => { const q = y.getBoundingClientRect(); if (r.left < q.right && q.left < r.right && r.top < q.bottom && q.top < r.bottom) out.push(`${at}: two boxes touch`); });
      });
    }
    if (!nx.disabled) out.push(at + ' does not end'); d.querySelector('.go').click(); d.querySelector('.go').click(); if (!d.querySelector('.pl p').textContent.startsWith('1 of')) out.push(at + ' does not start again');
  });
  document.querySelectorAll('.hasplay:has(svg.play)').forEach((d, k) => {
    const n = d.querySelectorAll('.st').length, nx = d.querySelector('.nx'), f = d.querySelector('.diagram');
    for (let i = 0; i < n; i++) {
      nx.click(); const c = d.querySelectorAll('.st.cur'); if (c.length !== 1) { out.push(`diagram ${k}: step ${i + 1} is not shown`); break; } steps++;
      const a = c[0].getBoundingClientRect(), b = f.getBoundingClientRect(), mid = a.left + a.width / 2; if (mid < b.left || mid > b.right) out.push(`diagram ${k}: step ${i + 1} is out of view`);
      if (!d.querySelector('.pl p').textContent.startsWith(i + 1 + ' of ' + n)) out.push(`diagram ${k}: wrong caption`);
    }
    if (!nx.disabled) out.push(`diagram ${k}: does not end`); d.querySelector('.go').click(); if (d.querySelector('svg.on')) out.push(`diagram ${k}: does not show all again`);
  });
  const long = [...document.querySelectorAll('svg.play')].filter(x => x.querySelectorAll('.st').length > 2).length, has = document.querySelectorAll('.hasplay:has(svg.play)').length; if (long !== has) out.push(`${long} diagrams should play, ${has} do`);
  return { out: [...new Set(out)], own: own.length, steps, seq: document.querySelectorAll('svg.play').length, play: document.querySelectorAll('.hasplay').length, brief: !!document.querySelector('.brief'), h1: document.querySelector('h1')?.textContent };
};
const all = await ev('TOPICS.flatMap(t => t.lessons.map((l, i) => [t.id + "/" + i, l.title, !!l.b, (l.b || { q: [] }).q.length, l.html.split("<ol class=\\"caps").length - 1]))'), mine = all.filter((_, i) => i % of === part - 1); let steps = 0;
let moving = 0; for (const [k, title, b, , m] of mine) { await go('#/t/' + k); const r = await ev(look); T(k + ' opens', r.h1 === title, r.h1); T(k, !r.out.length, r.out.join('; ')); T(k + ' has a brief', r.brief || /^Mock interview/.test(title)); T(k + ' shows its brief', r.brief === b); T(k + ' shows its moving diagrams', r.own === m, `${r.own} of ${m}`); moving += m; steps += r.steps; }
const cs = (await ev('Object.keys(CONCEPTS).filter(c => CONCEPTS[c].s)')).filter((_, i) => i % of === part - 1);
// The text of a concept loads a moment later, so wait for this page and not for a fixed time
const there = async c => { for (let i = 0; i < 250; i++) { if (await ev(`document.querySelector('h1')?.textContent === CONCEPTS[${JSON.stringify(c)}].n && !document.querySelector('#deep') && !!document.querySelector('.concept #mark')`)) return true; await sleep(20); } return false; };
for (const c of cs) { await go('#/c/' + c, 10); T('concept ' + c + ' loads', await there(c)); const r = await ev(look); T('concept ' + c, !r.out.length, r.out.join('; ')); steps += r.steps; }
if (part === 1) {
  for (const p of ['#/', '#/map', '#/problems', '#/lab/0', '#/test', '#/mistakes', '#/review', ...(await ev('TOPICS.map(t => t.id)')).flatMap(t => ['', '/plain', '/quiz', '/qa', '/real', '/concepts'].map(x => '#/t/' + t + x))]) { await go(p, 60); const r = await ev(look); T(p, !r.out.length && r.h1, r.out.join('; ')); }
  // Quick check: right and wrong answers, the quiz record stays, and the questions come back in the review
  const [qk] = all.find(x => x[3] > 1); await go('#/t/' + qk, 200);
  await ev(() => { const a = [...document.querySelectorAll('.ask')].slice(0, 2); a.forEach((box, i) => { const [t, n] = box.dataset.q.split('/'), q = TOPICS.find(x => x.id === t).quiz[n].a; box.querySelector(`.opt[data-o="${i ? (q + 1) % 4 : q}"]`).click(); }); });
  const s = await ev('JSON.parse(localStorage["interview-prep"])'), due = Object.values(s.due); T('quick check saves both answers', due.length === 2 && due[0][0] === 1 && due[1][0] === 0, JSON.stringify(s.due)); T('quick check leaves the quiz record', s.quiz.caching.best === 33 && Object.keys(s.quiz).length === 1); T('wrong answer goes to my mistakes', Object.keys(s.wrong).length === 1);
  T('one right, one wrong', await ev('document.querySelectorAll(".ask .yes").length === 1 && document.querySelectorAll(".ask .nope").length === 1'));
  await store({ due: Object.fromEntries(Object.keys(s.due).map(k => [k, [1, 1]])) }); await send('Page.reload'); await ready(); await go('#/', 100); T('home shows what is due', await ev('document.querySelector(".duebar b")?.textContent') === '2 questions to review today');
  await go('#/review', 100); T('review lists them', await ev('document.querySelectorAll(".ask").length') === 2); await ev('document.querySelectorAll(".ask").forEach(a => a.querySelector(".opt").click())'); T('review ends', await ev('document.querySelector("#more").textContent.length > 3')); await go('#/', 60); await go('#/review', 60); T('nothing due afterwards', await ev('!!document.querySelector(".empty")'));
}
T('no errors in the page', !errors.length, errors.slice(0, 4).join('\n'));
console.log(`${v} ${part}/${of}: ${mine.length} lessons, ${cs.length} concepts, ${moving} moving diagrams, ${steps} diagram steps. ${ok} ok, ${bad.length} failed`); bad.slice(0, 40).forEach(b => console.log('  FAIL ' + b));
ws.close(); ch.kill(); await sleep(400); try { fs.rmSync(prof, { recursive: true, force: true }); } catch { /* still in use */ } process.exit(bad.length ? 1 : 0);
