// Turns concepts/_graph.txt and concepts/<id>.md into app/concepts.js (names, links, short texts) and app/c/<topic>.js (full pages).
// Used by build.js. One concept without writing: node tools/build.js --concept lru
const fs = require('fs'), path = require('path');
const SECTIONS = ['In plain words', 'Why it exists', 'How it works', 'Worked example', 'In code', 'What goes wrong', 'One level deeper', 'Check yourself'];
const LANGS = ['python', 'java', 'cpp', 'go', 'js'];
const list = s => s === '-' ? [] : s.split(', ').map(x => x.trim()).filter(Boolean);

function graph(root) {
  const C = {};
  for (const l of fs.readFileSync(path.join(root, 'concepts', '_graph.txt'), 'utf8').replace(/\r/g, '').split('\n')) {
    if (!l || l[0] === '#') continue;
    const f = l.split(' | '); if (f.length !== 6) throw new Error('Bad concept line: ' + l);
    if (C[f[0]]) throw new Error('Concept twice: ' + f[0]);
    C[f[0]] = { id: f[0], n: f[1], t: f[2], needs: list(f[3]), see: list(f[4]), words: list(f[5]) };
  }
  const state = {}, visit = (id, from) => {
    if (!C[id]) throw new Error(`Concept ${from} names an unknown concept: ${id}`);
    if (state[id] === 1) throw new Error('Concepts build on each other in a circle: ' + id);
    if (state[id]) return; state[id] = 1; C[id].needs.forEach(n => visit(n, id)); state[id] = 2;
  };
  for (const id in C) { visit(id); C[id].see.forEach(s => { if (!C[s]) throw new Error(`Concept ${id} names an unknown concept: ${s}`); }); }
  return C;
}

// A word must lead to one place only: once for all topics, and once inside each topic
function words(C, root) {
  const all = {}, by = {};
  const put = (o, w, id) => { const k = w.toLowerCase(); if (o[k] && o[k][1] !== id) throw new Error(`The word "${w}" opens two concepts: ${o[k][1]} and ${id}`); o[k] = w.endsWith('=') ? [w.slice(0, -1), id, 1] : [w, id]; }; // "trie=" has no plural: "tries" is another word
  for (const c of Object.values(C)) for (const w of c.words) {
    if (w[0] === '~') put(by[c.t] = by[c.t] || {}, w.slice(1), c.id);
    else if (w.includes('@')) { const [a, ts] = w.split('@'); ts.split(',').forEach(t => put(by[t] = by[t] || {}, a, c.id)); }
    else put(all, w, c.id);
  }
  for (const l of fs.readFileSync(path.join(root, 'concepts', '_words.txt'), 'utf8').replace(/\r/g, '').split('\n')) {
    if (!l || l[0] === '#') continue;
    const [ts, w, id, ...x] = l.split(' | '); if (!id || x.length || (id !== '-' && !C[id])) throw new Error('Bad line in _words.txt: ' + l);
    for (const t of ts.split(',')) (by[t] = by[t] || {})[w.toLowerCase()] = [w, id === '-' ? null : id];
  }
  return { all: Object.values(all), by: Object.fromEntries(Object.entries(by).map(([t, o]) => [t, Object.values(o)])) };
}

function page(c, src, { md, inline, topics, strict }) {
  const cut = src.indexOf('\n---\n'); if (cut < 0) throw new Error('No --- line after the head');
  const head = Object.fromEntries(src.slice(0, cut).split('\n').filter(Boolean).map(l => { const i = l.indexOf(': '); return [l.slice(0, i), l.slice(i + 2)]; })), body = src.slice(cut + 5);
  if (!head.short || head.short.length > 240) throw new Error('"short:" is missing or longer than 240 characters');
  const lessons = (head.lessons || '').split(', ').filter(Boolean).map(r => { const [t, i] = r.split('/'), T = topics.find(x => x.id === t); if (topics.length > 1 && (!T || !T.lessons[i])) throw new Error('No such lesson: ' + r); return r; });
  if (!lessons.length) throw new Error('"lessons:" needs at least one lesson, such as caching/6');
  const parts = body.split(/^## /m).slice(1).map(p => { const nl = p.indexOf('\n'); return [p.slice(0, nl).trim(), p.slice(nl + 1)]; });
  if (parts.map(p => p[0]).join() !== SECTIONS.join()) throw new Error('The sections must be: ' + SECTIONS.join(', '));
  const get = n => parts.find(p => p[0] === n)[1];
  if (strict !== false) {
    const code = get('In code'), have = LANGS.filter(l => new RegExp('^```' + l + '$', 'm').test(code)), miss = LANGS.filter(l => !have.includes(l));
    if (miss.length && !head.only) throw new Error('No code in: ' + miss.join(', ') + ' (or explain it with an "only:" line)');
    if (!/^```output/m.test(code)) throw new Error('"In code" needs an output block');
    if (!/^```(graph|seq|flow|cells|timeline|layers|tree|bars|fields)/m.test(get('How it works'))) throw new Error('"How it works" needs a diagram');
  }
  const qa = get('Check yourself').split(/^\? /m).slice(1).map(q => { const i = q.indexOf('\n! '); if (i < 0) throw new Error('No answer: ' + q.slice(0, 60)); return `<details><summary>${inline(q.slice(0, i).trim())}</summary><div class="a">${md(q.slice(i + 3))}</div></details>`; });
  if (qa.length < 3) throw new Error('"Check yourself" needs at least 3 questions');
  const html = parts.slice(1, -1).map(([n, b]) => `<h2>${n}</h2>${n === 'In code' && head.only ? `<p class="mut">${inline(head.only)}</p>` : ''}${md(b)}`).join('') + `<h2>Check yourself</h2><p>Answer aloud first. Then open the answer.</p>${qa.join('')}`;
  return { short: inline(head.short), lessons, plain: md(get('In plain words')), html, minutes: Math.max(3, Math.round(body.replace(/^```(?:python|java|cpp|go|js|c|rust|output)[\s\S]*?^```/gm, '').split(/\s+/).length / 130)) };
}

// Places for the big map. Topics of one area stand together; links pull, neighbours push. The same input always gives the same picture.
const HOME = { networks: [0, 0], dns: [0, 1], 'tcp-udp': [1, 0], 'http-https': [1, 1], 'api-design': [2, 0], microservices: [2, 1], 'system-design': [2, 2], 'case-studies': [3, 2], caching: [3, 1], sql: [3, 0], 'storage-engines': [4, 0], 'distributed-systems': [4, 1], 'cpu-memory': [4, 2], 'c-cpp': [4, 3], concurrency: [3, 3], linux: [1, 2], containers: [0, 2], java: [2, 3], python: [1, 3], 'lld-patterns': [0, 3], dsa: [5, 3], 'llm-rag': [5, 0], 'ai-tools': [5, 1], 'llm-architecture': [5, 2] };
function place(C) {
  const N = Object.values(C), at = Object.fromEntries(N.map((c, i) => { const [x, y] = HOME[c.t] || [2, 2], a = i * 2.39996; return [c.id, { x: x * 430 + Math.cos(a) * 90, y: y * 400 + Math.sin(a) * 90, hx: x * 430, hy: y * 400 }]; }));
  const E = N.flatMap(c => c.needs.map(n => [at[c.id], at[n], C[n].t === c.t])), P = N.map(c => at[c.id]);
  for (let k = 0; k < 500; k++) {
    const cool = 1 - k / 500;
    for (const p of P) { p.dx = (p.hx - p.x) * .035; p.dy = (p.hy - p.y) * .035; }
    for (const [a, b, same] of E) { const f = same ? .02 : .0015; a.dx += (b.x - a.x) * f; a.dy += (b.y - a.y) * f; b.dx += (a.x - b.x) * f; b.dy += (a.y - b.y) * f; }
    // Labels are wide and low, so a neighbour needs more room at the sides than above
    for (let i = 0; i < P.length; i++) for (let j = 0; j < i; j++) { const a = P[i], b = P[j], x = (a.x - b.x) / 1.9, y = a.y - b.y, d = Math.hypot(x, y) || 1; if (d < 74) { const f = (74 - d) / d * .32; a.dx += x * f * 1.9; a.dy += y * f; b.dx -= x * f * 1.9; b.dy -= y * f; } }
    for (const p of P) { p.x += p.dx * (cool * .8 + .2); p.y += p.dy * (cool * .8 + .2); }
  }
  return Object.fromEntries(N.map(c => [c.id, [Math.round(at[c.id].x), Math.round(at[c.id].y)]]));
}

module.exports = ({ root, md, inline, topics, only }) => {
  const C = graph(root), W = words(C, root), file = id => path.join(root, 'concepts', id + '.md'), read = id => fs.readFileSync(file(id), 'utf8').replace(/\r/g, '');
  const names = new Set(topics.map(t => t.id)); for (const c of Object.values(C)) if (!names.has(c.t)) throw new Error(`Concept ${c.id} has an unknown topic: ${c.t}`);
  const make = id => { try { return page(C[id], read(id), { md, inline, topics }); } catch (e) { throw new Error(`concepts/${id}.md: ${e.message}`); } };
  if (only) { if (!C[only]) throw new Error('No such concept: ' + only); make(only); return only + ' is valid'; }
  for (const f of fs.readdirSync(path.join(root, 'concepts'))) if (f.endsWith('.md') && !C[f.slice(0, -3)]) throw new Error('Not in _graph.txt: concepts/' + f);
  const have = Object.keys(C).filter(id => fs.existsSync(file(id))), missing = Object.keys(C).filter(id => !have.includes(id));
  if (missing.length && process.argv.includes('--strict')) throw new Error('No page for: ' + missing.join(', '));
  const xy = place(C), index = {}, bodies = {};
  for (const id in C) { const c = C[id]; index[id] = { n: c.n, t: c.t, needs: c.needs, see: c.see, xy: xy[id] }; }
  for (const id of have) { const p = make(id); Object.assign(index[id], { s: p.short, p: p.plain, l: p.lessons, m: p.minutes }); (bodies[C[id].t] = bodies[C[id].t] || {})[id] = p.html; }
  const out = path.join(root, 'app', 'c'); fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(root, 'app', 'concepts.js'), `window.CONCEPTS = ${JSON.stringify(index)};\nwindow.WORDS = ${JSON.stringify(W)};\n`);
  for (const t in bodies) fs.writeFileSync(path.join(out, t + '.js'), `(window.PAGES = window.PAGES || {})[${JSON.stringify(t)}] = ${JSON.stringify(bodies[t])};\n`);
  return `${have.length} of ${Object.keys(C).length} concepts`;
};
