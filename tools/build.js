// Turns notes/*.md into app/data.js. Run: node tools/build.js
// Check one file without writing anything: node tools/build.js --check 02-dns.md
// Show every diagram that plays as text, step by step: node tools/build.js --steps 02-dns.md
// The concept pages are made by concepts.js. Check one of them: node tools/build.js --concept lru
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), dir = path.join(root, 'notes');
const only = process.argv[2] === '--check' || process.argv[2] === '--steps' ? process.argv[3] : null;
const concept = process.argv[2] === '--concept' ? process.argv[3] : null;
const brief = process.argv[2] === '--brief' ? process.argv[3] : null, listing = process.argv[2] === '--quiz' ? process.argv[3] : null;
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const blocks = require('./diagrams')(esc), HL = require('./highlight')(esc);
const VIZ = ['viz.js', 'viz-deep.js', 'viz-dsa.js'].map(f => path.join(root, 'app', f)).filter(fs.existsSync).flatMap(f => [...fs.readFileSync(f, 'utf8').matchAll(/^  V\.(\w+) = /gm)].map(m => m[1]));

// [[id]] or [[id|other text]] leads to a concept page
const NAMED = {}; for (const l of fs.readFileSync(path.join(root, 'concepts', '_graph.txt'), 'utf8').split('\n')) { const f = l.split(' | '); if (f.length === 6) NAMED[f[0]] = f[1]; }
function inline(s) {
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(`<code>${esc(c.replace(/\\\|/g, '|'))}</code>`); return `\u0001${codes.length - 1}\u0001`; });
  s = s.replace(/\[\[([a-z0-9-]+)(?:\\?\|([^\]]+))?\]\]/g, (_, id, t) => { if (!NAMED[id]) throw new Error('Unknown concept: [[' + id + ']]'); codes.push(`<a class="kw" href="#/c/${id}">${esc(t || NAMED[id].toLowerCase())}</a>`); return `\u0001${codes.length - 1}\u0001`; });
  s = esc(s).replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>').replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^\w*])\*([^*\s][^*]*?)\*(?!\w)/g, '$1<em>$2</em>');
  return s.replace(/\u0001(\d+)\u0001/g, (_, i) => codes[i]);
}

function seq(lines) {
  const items = [], actors = [];
  for (const l of lines) {
    const n = l.match(/^note:\s*(.*)$/);
    if (n) { items.push({ note: n[1] }); continue; }
    const m = l.match(/^(.+?) (-->|->) (.+?): (.*)$/);
    if (!m) throw new Error('Bad sequence line: ' + l);
    for (const a of [m[1], m[3]]) if (!actors.includes(a)) actors.push(a);
    items.push({ from: m[1], to: m[3], dash: m[2] === '-->', text: m[4] });
  }
  // Column gaps grow with the longest label that has to fit between two actors.
  const W = 7, FRAME = 740, edge = i => Math.max(46, actors[i].length * W / 2 + 15), end = actors.length - 1;
  let gaps = actors.slice(1).map((a, i) => Math.max(110, (a.length + actors[i].length) * W / 2 + 40));
  for (const it of items) if (it.from) {
    // A step that an actor does alone: a small loop with its label beside it, to the right, or to the left of the last actor
    if (it.from === it.to) { const k = actors.indexOf(it.from), g = k < end ? k : k - 1; if (g >= 0) gaps[g] = Math.max(gaps[g], it.text.length * 6.3 + 50); continue; }
    const [a, b] = [actors.indexOf(it.from), actors.indexOf(it.to)].sort((x, y) => x - y);
    const need = it.text.length * W + 28, have = gaps.slice(a, b).reduce((x, y) => x + y, 0);
    if (need > have) for (let i = a; i < b; i++) gaps[i] += (need - have) / (b - a);
  }
  // Equal columns when they fit into the frame. Otherwise each gap keeps only the room that it needs.
  const rim = edge(0) + edge(end), same = Math.max(...gaps, ...items.filter(it => it.from && it.from !== it.to).map(it => (it.text.length * W + 28) / Math.abs(actors.indexOf(it.from) - actors.indexOf(it.to))));
  if (gaps.length && same * gaps.length + rim <= FRAME) gaps = gaps.map(() => Math.min(end === 1 ? 460 : 300, (FRAME - rim) / gaps.length));
  else { const sum = gaps.reduce((p, q) => p + q, 0), spare = FRAME - rim - sum; if (spare > 0) gaps = gaps.map(g => g + spare / gaps.length); }
  const long = Math.max(0, ...items.filter(it => it.note).map(it => it.note.length * W + 28)), span = gaps.reduce((p, q) => p + q, 0) + rim, shift = Math.max(0, (long - span) / 2);
  const x = [edge(0) + shift];
  gaps.forEach((g, i) => x.push(x[i] + g));
  const w = span + 2 * shift, h = 58 + items.length * 40 + 6;
  let o = `<svg class="seq play" viewBox="0 0 ${Math.round(w)} ${h}" width="${Math.round(w)}" style="min-width:${Math.round(w * .85)}px" role="img" aria-label="Sequence diagram: ${esc(actors.join(', '))}">`;
  actors.forEach((a, i) => {
    const bw = a.length * W + 26;
    o += `<line class="life" x1="${x[i]}" x2="${x[i]}" y1="36" y2="${h}"/><rect class="actor" x="${x[i] - bw / 2}" y="6" width="${bw}" height="30" rx="6"/><text class="an" x="${x[i]}" y="26">${esc(a)}</text>`;
  });
  // Each step is a group with its caption, so that app.js can play the diagram step by step
  items.forEach((it, i) => {
    const y = 74 + i * 40; o += `<g class="st" data-c="${esc(it.note || (it.from === it.to ? `${it.from}: ${it.text}` : `${it.from} to ${it.to}: ${it.text}`))}">`;
    if (it.note) { const nw = Math.max(it.note.length * W + 24, x[end] - x[0] + 24); o += `<rect class="note" x="${w / 2 - nw / 2}" y="${y - 18}" width="${nw}" height="26" rx="4"/><text class="nt" x="${w / 2}" y="${y}">${esc(it.note)}</text></g>`; return; }
    const a = x[actors.indexOf(it.from)], b = x[actors.indexOf(it.to)], d = b > a ? 1 : -1;
    if (it.from === it.to) {
      const s = a === x[end] && end ? -1 : 1;
      o += `<path class="msg" fill="none" d="M${a} ${y - 13}h${20 * s}q${6 * s} 0 ${6 * s} 6v4q0 6 ${-6 * s} 6h${-13 * s}"/><path class="head" d="M${a} ${y + 3}l${9 * s} -4.5v9z"/><text class="gl ${s > 0 ? 's' : 'e'}" x="${a + 34 * s}" y="${y - 1}">${esc(it.text)}</text></g>`; return;
    }
    o += `<line class="msg${it.dash ? ' dash' : ''}" x1="${a}" x2="${b - 7 * d}" y1="${y}" y2="${y}"/><path class="head" d="M${b} ${y}l${-9 * d} -4.5v9z"/><text class="mt" x="${(a + b) / 2}" y="${y - 7}">${esc(it.text)}</text></g>`;
  });
  return `<div class="diagram">${o}</svg></div>`;
}

const flow = lines => '<div class="diagram flow">' + lines.map(l =>
  '<div class="frow">' + l.split(' > ').map((b, i) => `<span class="step">${i ? '<span class="arr" aria-label="then">→</span>' : ''}<span class="box">${esc(b.trim())}</span></span>`).join('') + '</div>').join('') + '</div>';

// "In the real world" card: Where, then one or more Problem + Fix pairs, then optional "Story: text | https://source"
function real(lines) {
  let o = '', last = '', n = 0;
  for (const l of lines) {
    const m = l.match(/^(Where|Problem|Fix|Story): (.+)$/);
    if (!m) throw new Error('Bad real line: ' + l);
    const [, k, v] = m;
    if ((k === 'Where') !== !last || (k === 'Fix') !== (last === 'Problem')) throw new Error('Real card order must be Where, Problem, Fix, (Problem, Fix), Story: ' + l);
    if (k === 'Fix') n++;
    const s = k === 'Story' && v.match(/^(.+) \| (https:\/\/\S+)$/);
    if (k === 'Story' && !s) throw new Error('A story needs a source link: ' + l);
    o += `<dt>${{ Where: 'Where it is used', Problem: 'Challenge', Fix: 'How it is solved', Story: 'True story' }[k]}</dt><dd>${s ? `${inline(s[1])} <a href="${esc(s[2])}" target="_blank" rel="noopener noreferrer">Source: ${esc(new URL(s[2]).hostname.replace(/^www\./, ''))}</a>` : inline(v)}</dd>`;
    last = k;
  }
  if (!n) throw new Error('A real card needs a Problem and a Fix');
  return `<section class="real"><h3>In the real world</h3><dl>${o}</dl></section>`;
}

// Code with a language label. Neighbouring blocks in different languages become one group; app.js turns a group into tabs.
function code(run) {
  const by = new Map();
  for (const [lang, text] of run) by.set(lang, (by.get(lang) || '') + `<pre><code>${HL.code(text, lang)}</code></pre>`);
  const box = ([lang, h]) => `<div class="code" data-lang="${HL.NAMES[lang]}">${h}</div>`;
  return by.size > 1 ? `<div class="langs">${[...by].map(box).join('')}</div>` : run.map(([lang, text]) => box([lang, `<pre><code>${HL.code(text, lang)}</code></pre>`])).join('');
}

// Coding problems: "number | title | leetcode-slug | Medium core premium | key idea | follow-up". The follow-up is optional.
// A task that is not on LeetCode has a short id of its own instead of the number, and "-" as slug.
// app.js draws the rows. The titles stay in the page text, so that the search finds them.
let found = [];
function problems(lines) {
  const list = lines.map(l => {
    const [id, t, s, tags, h, f, ...more] = l.split(' | ').map(x => x.trim()), m = (tags || '').match(/^(Easy|Medium|Hard)( core)?( premium)?$/);
    if (!m || !h || more.length || !(s === '-' ? /^[a-z][a-z0-9-]+$/ : /^\d+$/).test(id) || !/^(-|[a-z0-9-]+)$/.test(s)) throw new Error('Bad problem line: ' + l);
    return Object.assign({ id, t: esc(t), d: m[1], h: inline(h) }, s !== '-' && { s }, m[2] && { core: 1 }, m[3] && { paid: 1 }, f && { f: inline(f) });
  });
  found.push(...list);
  return `<div class="probs" data-n="${list.length}">${list.map(p => p.t).join('. ')}.</div>`;
}

function md(src) {
  const L = src.split('\n'); let o = '', i = 0;
  while (i < L.length) {
    const l = L[i]; let m;
    if (!l.trim()) { i++; continue; }
    if ((m = l.match(/^```(\w*) ?(\w*)/))) {
      const b = []; i++;
      while (i < L.length && !L[i].startsWith('```')) b.push(L[i++]);
      if (i >= L.length) throw new Error('Unclosed code block');
      i++;
      if (HL.NAMES[m[1]]) {
        const run = [[m[1], b.join('\n')]];
        for (;;) {
          let j = i; while (j < L.length && !L[j].trim()) j++;
          const n = j < L.length && L[j].match(/^```(\w+)/), end = n && HL.NAMES[n[1]] ? L.findIndex((s, k) => k > j && s.startsWith('```')) : -1;
          if (end < 0) break;
          run.push([n[1], L.slice(j + 1, end).join('\n')]); i = end + 1;
        }
        o += code(run); continue;
      }
      // A label and quiet colours, but never tabs: these blocks are not versions of the same program.
      if (HL.PLAIN[m[1]]) { o += `<div class="code" data-lang="${HL.PLAIN[m[1]]}"><pre><code>${HL.code(b.join('\n'), m[1])}</code></pre></div>`; continue; }
      const f = b.filter(s => s.trim());
      if (m[1] === 'viz' && !VIZ.includes(m[2])) throw new Error('Unknown interactive: ' + m[2]);
      o += m[1] === 'output' ? `<div class="out"><b>${m[2] === 'varies' ? 'Example output. Yours will differ' : 'Output'}</b><pre>${esc(b.join('\n'))}</pre></div>` : m[1] === 'viz' ? `<div class="viz" data-viz="${m[2]}"></div>` : m[1] === 'problems' ? problems(f) : m[1] === 'real' ? real(f) : blocks[m[1]] ? blocks[m[1]](f) : m[1] === 'seq' ? seq(f) : m[1] === 'flow' ? flow(f) : `<pre><code>${esc(b.join('\n'))}</code></pre>`;
    } else if ((m = l.match(/^(#{2,3}) (.*)/))) { o += `<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`; i++; }
    else if (l.startsWith('> ')) { const b = []; while (i < L.length && L[i].startsWith('>')) b.push(L[i++].replace(/^> ?/, '')); o += `<aside>${inline(b.join(' '))}</aside>`; }
    else if (l.startsWith('|')) {
      const r = []; while (i < L.length && L[i].startsWith('|')) r.push(L[i++]);
      const cells = s => s.trim().slice(1, -1).split(/(?<!\\)\|/).map(c => inline(c.trim()));
      const n = cells(r[0]).length;
      r.forEach(s => { if (cells(s).length !== n) throw new Error('Uneven table row: ' + s); });
      o += `<div class="tw"><table><thead><tr>${cells(r[0]).map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${r.slice(2).map(s => `<tr>${cells(s).map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    } else if (/^(- |\d+\. )/.test(l)) {
      const re = l.startsWith('- ') ? /^- / : /^\d+\. /, t = l.startsWith('- ') ? 'ul' : 'ol'; o += `<${t}>`;
      while (i < L.length && re.test(L[i])) o += `<li>${inline(L[i++].replace(re, ''))}</li>`;
      o += `</${t}>`;
    } else { const b = []; while (i < L.length && L[i].trim() && !/^(```|#|> |\||- |\d+\. )/.test(L[i])) b.push(L[i++]); o += `<p>${inline(b.join(' '))}</p>`; }
  }
  return o;
}

const topics = fs.readdirSync(dir).filter(f => f.endsWith('.md') && (!only || f === only)).sort().map(f => {
  const src = fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r/g, '');
  const t = { id: f.replace(/^\d+-|\.md$/g, ''), title: '', summary: '', lessons: [], quiz: [], qa: [], sources: [] };
  try {
    const [head, ...parts] = src.split(/^@@/m);
    t.title = head.match(/^# (.*)/)[1]; t.summary = head.match(/^> (.*)/m)[1];
    for (const p of parts) {
      const nl = p.indexOf('\n'), tag = p.slice(0, nl).trim(), body = p.slice(nl + 1);
      if (tag.startsWith('lesson ')) {
        found = []; const was = blocks.played.length;
        const l = { title: tag.slice(7), html: md(body), minutes: Math.max(3, Math.round(body.replace(/^```problems[\s\S]*?^```/gm, '').replace(/^(step|start) .*$/gm, '').split(/\s+/).length / 130)) };
        if (found.length) l.problems = found;
        if (process.argv[2] === '--steps' && blocks.played.length > was) console.log(`\n=== Lesson ${t.lessons.length} | ${l.title}\n` + blocks.played.slice(was).join('\n---\n'));
        t.lessons.push(l);
      }
      else if (tag === 'sources') for (const s of body.trim().split('\n')) {
        const m = s.match(/^- (.+) \| (https:\/\/\S+)$/);
        if (!m) throw new Error('Bad source line: ' + s);
        t.sources.push({ n: esc(m[1]), u: esc(m[2]) });
      }
      else if (tag !== 'quiz' && tag !== 'qa') throw new Error('Unknown section: @@' + tag);
      else for (const c of body.split(/^\? /m).slice(1)) {
        const ls = c.trim().split('\n'), lv = ls[0].match(/^\{(0-1|1-2|2-3)(\*?)\} (.*)/), q = inline(lv ? lv[3] : ls[0]);
        const e = c.slice(c.indexOf('\n! ') + 3).trim();
        if (!c.includes('\n! ')) throw new Error('No answer: ' + ls[0]);
        if (tag === 'qa') {
          if (!lv) throw new Error('Interview question needs a level such as {0-1}: ' + ls[0]);
          t.qa.push({ q, a: md(e), lv: lv[1], hot: lv[2] ? 1 : 0 });
        }
        else {
          const opts = ls.filter(s => /^[-+] /.test(s)), right = opts.findIndex(s => s[0] === '+');
          if (opts.length !== 4 || opts.filter(s => s[0] === '+').length !== 1) throw new Error('Needs 4 options, 1 correct: ' + ls[0]);
          t.quiz.push({ q, o: opts.map(s => inline(s.slice(2))), a: right, e: inline(e) });
        }
      }
    }
    if (process.argv.includes('--strict')) for (const l of t.lessons) if (!/^Mock interview/.test(l.title) && !l.html.includes('class="real"')) throw new Error('No real card in lesson: ' + l.title);
  } catch (err) { console.error(`${f}: ${err.message}`); process.exit(1); }
  return t;
});
if (only && !topics.length) { console.error('No such file in notes: ' + only); process.exit(1); }
if (listing) { const t = topics.find(x => x.id === listing); console.log(t.lessons.map((l, i) => `Lesson ${i} | ${l.title}`).join('\n') + '\n\n' + t.quiz.map((q, i) => `Quiz ${i}: ${q.q} => ${q.o[q.a]}`).join('\n').replace(/<[^>]+>/g, '')); process.exit(0); }
let briefs = 0;
try { if (!only && !concept) briefs = require('./briefs')({ root, inline, topics, strict: process.argv.includes('--strict'), only: brief }); } catch (err) { console.error(err.message); process.exit(1); }
if (brief) { console.log(`${briefs} briefs are valid`); process.exit(0); }
if (!only && !concept) fs.writeFileSync(path.join(root, 'app', 'data.js'), 'window.TOPICS = ' + JSON.stringify(topics) + ';\n');
// The same problem may stand in several lessons, but always with the same facts
const seen = {};
for (const p of topics.flatMap(t => t.lessons.flatMap(l => l.problems || []))) { const k = [p.t, p.s, p.d, p.paid].join(); if ((seen[p.id] = seen[p.id] || k) !== k) { console.error('Problem ' + p.id + ' is written in two ways'); process.exit(1); } }
let made = '';
try { if (!only) made = require('./concepts')({ root, md, inline, topics, only: concept }); } catch (err) { console.error(err.message); process.exit(1); }
if (concept) { console.log(made); process.exit(0); }
const sum = k => topics.reduce((n, t) => n + t[k].length, 0);
console.log(`${topics.length} topics, ${sum('lessons')} lessons, ${sum('quiz')} quiz questions, ${sum('qa')} interview questions, ${Object.keys(seen).length} coding problems${made && ', ' + made}${briefs ? `, ${briefs} briefs` : ''}`);
