// Static diagram blocks used by build.js. Each takes the lines of a fenced block and returns HTML.
module.exports = esc => {
  const fail = (k, l) => { throw new Error(`Bad ${k} line: ${l}`); };
  const wrap = h => `<div class="diagram">${h}</div>`;
  const num = n => String(Math.round(n * 10) / 10);

  // Steps turn a diagram into one that plays. Each step has a caption that a person wrote. The player is in app.js.
  // All steps of the file are also kept as text in `played`, for "node tools/build.js --steps <topic>".
  const win = {}; new Function('window', require('fs').readFileSync(require('path').join(__dirname, 'pics.js'), 'utf8'))(win); const PICS = win.PICS, played = [];
  const isStep = l => /^step /.test(l), tooLong = (what, s, n) => { if (s.length > n) throw new Error(`${what} is ${s.length} characters long, at most ${n}: ${s}`); };
  const caps = (list, min = 3) => {
    if (list.length < min || list.length > 9) throw new Error(`A diagram that plays needs ${min} to 9 steps, this one has ${list.length}: ${list[0] || ''}`);
    list.forEach(c => { tooLong('A caption', c, 150); if (!/[.?!)"]$/.test(c)) throw new Error('A caption is a full sentence and ends with a full stop: ' + c); });
    return `<ol class="caps">${list.map(c => `<li>${esc(c)}</li>`).join('')}</ol>`;
  };

  // A graph with steps:
  //   node Client 0 0 user          column 0 to 2, row 0 to 3, then store|queue|user or a picture from pics.js
  //   Client -> Queue               a way that messages can take, without a label
  //   start Queue: a, b             what a node holds before the first step
  //   step Caption. | Client -> Queue: job 3 | Queue: a, b, *job 3 | !Worker
  // Actions: "A -> B: text" a message travels, "A -x B: text" it gets lost, "Node: a, *b, !c, ~d" the node now holds exactly this
  // (* new or important, ! wrong, ~ faint), "Node: -" it is empty, "*Node" look here, "!Node" broken and "~Node" gone until "+Node".
  function moving(lines) {
    const N = [], E = [], S = [], at = n => { const i = N.findIndex(x => x.n === n); if (i < 0) throw new Error('This diagram has no node "' + n + '"'); return i; };
    const items = s => s.trim() === '-' ? [] : s.split(', ').map(x => { const v = x.trim(); tooLong('An item', v.replace(/^[*!~]/, ''), 18); return v; });
    let hold = [], look = [];
    for (const l of lines) {
      let m = l.match(/^node (.+?) (\d+(?:\.5)?) (\d+(?:\.5)?)(?: ([a-z][a-z0-9-]*))?$/);
      if (m) {
        const k = { store: 'database', queue: 'rows-3', user: 'user' }[m[4]] || m[4] || ''; if (k && !PICS[k]) throw new Error(`Unknown picture "${k}". See tools/pics.js for the names.`);
        if (+m[2] > 2 || +m[3] > 3) throw new Error('A graph with steps has columns 0 to 2 and rows 0 to 3, so that it fits on a phone: ' + l);
        tooLong('A name', m[1], 18); if (m[1].split(/[ -]/).some(w => w.length > 11)) throw new Error('A word in a name has at most 11 letters: ' + m[1]);
        if (N.some(x => Math.abs(x.c - m[2]) < 1 && Math.abs(x.r - m[3]) < 1)) throw new Error('Two nodes stand on the same place: ' + l);
        N.push({ n: m[1], c: +m[2], r: +m[3], k }); hold.push([]); look.push(''); continue;
      }
      if ((m = l.match(/^start (.+?): (.+)$/))) { hold[at(m[1])] = items(m[2]); continue; }
      if ((m = l.match(/^step (.+)$/))) {
        const [cap, ...acts] = m[1].split(' | '), before = JSON.stringify([hold, look]), hot = [], msg = []; hold = hold.slice(); look = look.slice();
        for (const a of acts) {
          let x;
          if ((x = a.match(/^(.+?) -(>|x) (.+?)(?:: (.+))?$/))) { const i = at(x[1]), j = at(x[3]); if (!E.some(e => (e[0] === i && e[1] === j) || (e[0] === j && e[1] === i))) throw new Error(`No way from ${x[1]} to ${x[3]}. Add a line "${x[1]} -> ${x[3]}" above the steps.`); tooLong('A message', x[4] || '', 20); msg.push([i, j, x[4] || '', x[2] === 'x' ? 1 : 0]); }
          else if ((x = a.match(/^([*!~+])(.+)$/)) && N.some(n => n.n === x[2])) { const i = at(x[2]); if (x[1] === '*') hot.push(i); else { const v = x[1] === '+' ? '' : x[1]; if (look[i] === v) throw new Error(`"${a}" changes nothing: ${cap}`); look[i] = v; } }
          else if ((x = a.match(/^(.+?): (.+)$/))) { const i = at(x[1]), v = items(x[2]); if (v.length > 6) throw new Error('A node holds at most 6 items: ' + a); if (JSON.stringify(v) === JSON.stringify(hold[i])) throw new Error(`"${a}" changes nothing: ${cap}`); hold[i] = v; hot.push(i); }
          else throw new Error('Unknown action: ' + a);
        }
        if (!msg.length && !hot.length && before === JSON.stringify([hold, look])) throw new Error('Nothing changes in this step: ' + cap);
        S.push({ cap, v: hold, s: look, hot: [...new Set(hot)], m: msg }); continue;
      }
      m = l.match(/^(.+?) (-->|->) (.+?)$/); if (!m) fail('graph', l);
      if (/: /.test(m[3])) throw new Error('In a graph with steps, arrows have no label. The messages in the steps say it: ' + l);
      if (S.length) throw new Error('Put the arrows above the steps: ' + l);
      const e = [at(m[1]), at(m[3]), m[2] === '-->' ? 1 : 0]; if (e[0] === e[1]) throw new Error('Graph arrow from a node to itself: ' + l);
      const [p, q] = [N[e[0]], N[e[1]]], off = N.find(n => { if (n === p || n === q) return false; const dx = q.c - p.c, dy = q.r - p.r, t = ((n.c - p.c) * dx + (n.r - p.r) * dy) / (dx * dx + dy * dy); return t > 0 && t < 1 && Math.abs(p.c + t * dx - n.c) < .42 && Math.abs(p.r + t * dy - n.r) < .36; });
      if (off) throw new Error(`Arrow ${p.n} -> ${q.n} crosses the box "${off.n}". Move a node.`); E.push(e);
    }
    const c0 = Math.min(...N.map(n => n.c)), r0 = Math.min(...N.map(n => n.r)), cols = Math.max(...N.map(n => n.c)) - c0 + 1;
    played.push(S.map((s, i) => `${i + 1}. ${s.cap}\n${s.m.map(([a, b, t, x]) => `     ${N[a].n} ${x ? '-x' : '->'} ${N[b].n}${t ? ': ' + t : ''}\n`).join('')}     ${N.map((n, k) => `${s.s[k]}${n.n}[${s.v[k].join(', ')}]`).join('  ')}`).join('\n'));
    const ol = caps(S.map(s => s.cap)), data = { e: E, s: S.map(s => ({ v: s.v, s: s.s, h: s.hot, m: s.m })) };
    return `<div class="diagram mvd"><div class="mv" role="img" aria-label="Diagram: ${esc(N.map(n => n.n).join(', '))}" style="--cols:${cols * 2}" data-m="${esc(JSON.stringify(data))}">${N.map(n => `<div class="nd" style="grid-column:${(n.c - c0) * 2 + 1}/span 2;grid-row:${(n.r - r0) * 2 + 1}/span 2"><div class="nn">${n.k ? `<svg viewBox="0 0 24 24" aria-hidden="true">${PICS[n.k]}</svg>` : ''}<span>${esc(n.n)}</span></div><div class="its"></div></div>`).join('')}</div>${ol}</div>`;
  }

  // graph: "node Name col row" (or "node Name col row store|user|queue"), then "A -> B: label" or "A --> B: label"
  function graph(lines) {
    if (lines.some(isStep)) return moving(lines);
    const N = {}, E = [];
    for (const l of lines) {
      let m = l.match(/^node (.+?) (\d+(?:\.5)?) (\d+(?:\.5)?)(?: (store|user|queue|bad))?$/);
      if (m) { N[m[1]] = { n: m[1], c: +m[2], r: +m[3], k: m[4] || '' }; continue; }
      m = l.match(/^(.+?) (-->|->) (.+?)(?:: (.*))?$/);
      if (!m) fail('graph', l);
      if (!N[m[1]] || !N[m[3]]) throw new Error('Graph uses a node that is not defined above: ' + l);
      E.push({ a: N[m[1]], b: N[m[3]], dash: m[2] === '-->', t: m[4] || '' });
    }
    const all = Object.values(N), H = 36, CH = 96, pad = 12, L = 6.8, minR = Math.min(...all.map(n => n.r));
    // Each column is as wide as its own longest name, and each gap as wide as its own longest label.
    const cols = [...new Set(all.map(n => n.c))].sort((a, b) => a - b), wide = {}, X = {};
    for (const c of cols) wide[c] = Math.max(56, ...all.filter(n => n.c === c).map(n => n.n.length * 7.4 + 26));
    const back = e => E.some(f => f.a === e.b && f.b === e.a), ups = E.filter(e => e.a.c === e.b.c).map(e => ({ c: e.a.c, r1: Math.min(e.a.r, e.b.r), r2: Math.max(e.a.r, e.b.r), t: e.t.length * L, left: back(e) && e.b.r < e.a.r ? 1 : 0, two: back(e) ? 9 : 0 }));
    const need = (i, j) => {
      const half = (wide[i] + wide[j]) / 2; let d = (j - i) * 110;
      for (const a of all) for (const b of all) if (a.c === i && b.c === j && a.r === b.r) d = Math.max(d, half + 44);
      for (const e of E) if (Math.min(e.a.c, e.b.c) === i && Math.max(e.a.c, e.b.c) === j) d = Math.max(d, half + Math.max(44, e.t.length * L + 26));
      for (const u of ups) if (u.t) {
        if (u.c === i && !u.left) for (const v of ups) if (v.c === j && v.r1 < u.r2 && u.r1 < v.r2) d = Math.max(d, u.t + u.two + 24 + (v.left ? v.t + v.two + 8 : 0));
        if (u.c === j && u.left) for (const v of ups) if (v.c === i && v.r1 < u.r2 && u.r1 < v.r2) d = Math.max(d, u.t + u.two + 24);
      }
      return d;
    };
    if (cols.every(Number.isInteger)) cols.forEach((c, k) => { X[c] = Math.max(0, ...cols.slice(0, k).map(p => X[p] + need(p, c))); });
    else { let U = 0; cols.forEach((c, k) => cols.slice(0, k).forEach(p => { U = Math.max(U, need(p, c) / (c - p)); })); for (const c of cols) X[c] = (c - cols[0]) * U; }
    const x0 = Math.min(...cols.map(c => X[c] - wide[c] / 2));
    all.forEach(n => { n.w = wide[n.c]; n.x = pad + X[n.c] - x0; n.y = pad + H / 2 + (n.r - minR) * CH; });
    const w = Math.max(...all.map(n => n.x + n.w / 2), ...ups.filter(u => u.t && !u.left).map(u => pad + X[u.c] - x0 + u.two + 8 + u.t)) + pad, h = Math.max(...all.map(n => n.y)) + H / 2 + pad;
    let o = '';
    for (const e of E) {
      const { a, b } = e;
      if (a === b) throw new Error('Graph arrow from a node to itself: ' + a.n);
      const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len;
      const two = E.some(f => f.a === b && f.b === a), off = two ? 9 : 0, ox = -uy * off, oy = ux * off;
      const cut = n => Math.min(ux ? (n.w / 2) / Math.abs(ux) : 1e9, uy ? (H / 2) / Math.abs(uy) : 1e9), ca = cut(a), cb = cut(b) + 2;
      const x1 = a.x + ux * ca + ox, y1 = a.y + uy * ca + oy, x2 = b.x - ux * cb + ox, y2 = b.y - uy * cb + oy;
      for (const n of all) if (n !== a && n !== b) for (let t = 0; t <= 1; t += .04) {
        const px = x1 + (x2 - x1) * t, py = y1 + (y2 - y1) * t;
        if (Math.abs(px - n.x) < n.w / 2 - 1 && Math.abs(py - n.y) < H / 2 - 1) throw new Error(`Arrow ${a.n} -> ${b.n} crosses the box "${n.n}". Move a node.`);
      }
      const g = Math.atan2(uy, ux) * 180 / Math.PI;
      o += `<line class="msg${e.dash ? ' dash' : ''}" x1="${num(x1)}" y1="${num(y1)}" x2="${num(x2 - ux * 6)}" y2="${num(y2 - uy * 6)}"/><path class="head" transform="translate(${num(x2)} ${num(y2)}) rotate(${num(g)})" d="M0 0l-9 -4.5v9z"/>`;
      if (e.t) {
        const vert = Math.abs(dx) < 1, mx = (x1 + x2) / 2, my = (y1 + y2) / 2, s = two && !vert ? Math.sign(oy) || 1 : -1;
        const flat = Math.abs(dy) < 1;
        e.lab = vert ? `<text class="gl${two && ox < 0 ? ' e' : ' s'}" x="${num(mx + (two && ox < 0 ? -8 : 8))}" y="${num(my + 4)}">${esc(e.t)}</text>`
          : flat ? `<text class="gl" x="${num(mx)}" y="${num(my + (s > 0 ? 16 : -7))}">${esc(e.t)}</text>`
            : ''; // sloping: placed below
        const tw = e.t.length * L;
        if (vert) { const lf = two && ox < 0; e.box = lf ? [mx - 8 - tw, my + 4, tw] : [mx + 8, my + 4, tw]; } else if (flat) e.box = [mx - tw / 2, my + (s > 0 ? 16 : -7), tw];
        else e.slope = [x1, y1, x2 - x1, y2 - y1, two ? [.36, .28, .46, .58, .2] : [.5, .4, .6, .32, .68, .25, .75]];
      }
    }
    // Labels on sloping arrows look for the place with the least contact to boxes and other labels
    const taken = E.filter(e => e.box).map(e => e.box), hit = (p, q) => Math.max(0, Math.min(p[0] + p[2], q[0] + q[2]) - Math.max(p[0], q[0]) + 6) * (Math.abs(p[1] - q[1]) < 15 ? 1 : 0);
    for (const e of E) if (e.slope) {
      const [sx, sy, dx, dy, at] = e.slope, tw = e.t.length * L; let best = null;
      for (const k of at) {
        const p = [sx + dx * k - tw / 2, sy + dy * k + 4, tw]; let bad = 0;
        for (const q of taken) bad += hit(p, q);
        for (const n of all) if (p[1] > n.y - H / 2 - 2 && p[1] - 11 < n.y + H / 2 + 2) bad += Math.max(0, Math.min(p[0] + tw, n.x + n.w / 2) - Math.max(p[0], n.x - n.w / 2));
        if (!best || bad < best.bad) best = { bad, p };
      }
      taken.push(best.p); e.lab = `<text class="gl bg" x="${num(best.p[0] + tw / 2)}" y="${num(best.p[1])}">${esc(e.t)}</text>`;
    }
    for (const e of E) if (e.lab) o += e.lab;
    for (const n of all) {
      const bw = n.w, x = n.x - bw / 2, y = n.y - H / 2;
      o += n.k === 'store' ? `<path class="actor" d="M${num(x)} ${num(y + 5)}v${H - 10}a${num(bw / 2)} 7 0 0 0 ${num(bw)} 0v-${H - 10}a${num(bw / 2)} 7 0 0 0 -${num(bw)} 0a${num(bw / 2)} 7 0 0 0 ${num(bw)} 0"/>`
        : `<rect class="actor ${n.k}" x="${num(x)}" y="${num(y)}" width="${num(bw)}" height="${H}" rx="${n.k === 'user' ? 18 : 6}"/>`;
      o += `<text class="an" x="${num(n.x)}" y="${num(n.y + (n.k === 'store' ? 8 : 5))}">${esc(n.n)}</text>`;
    }
    const left = Math.min(0, ...E.filter(e => e.lab && e.lab.includes('gl e')).map(e => e.a.x - 17 - e.t.length * 6.8));
    return wrap(`<svg class="seq" viewBox="${num(left)} 0 ${num(w - left)} ${num(h)}" width="${num(w - left)}" style="min-width:${Math.round((w - left) * .85)}px" role="img" aria-label="Diagram: ${esc(all.map(n => n.n).join(', '))}">${o}</svg>`);
  }

  // layers: top to bottom, "Name | detail"
  const layers = lines => wrap('<div class="layers">' + lines.map(l => { const [a, ...b] = l.split(' | '); return `<div><strong>${esc(a)}</strong><span>${esc(b.join(' | '))}</span></div>`; }).join('') + '</div>');

  // bars: optional first line "log" or "max N"; then "Label: number unit"
  function bars(lines) {
    let log = false, max = 0; const R = [];
    for (const l of lines) {
      let m; if (l === 'log') { log = true; continue; } if ((m = l.match(/^max ([\d.]+)$/))) { max = +m[1]; continue; }
      m = l.match(/^(.+?): ([\d,.]+)(.*)$/); if (!m) fail('bars', l);
      R.push({ n: m[1], v: +m[2].replace(/,/g, ''), t: m[2] + m[3] });
    }
    max = max || Math.max(...R.map(r => r.v)); const min = Math.min(...R.filter(r => r.v).map(r => r.v));
    if (log && R.some(r => !r.v)) throw new Error('A log bar chart cannot show 0');
    const f = v => log ? 4 + 96 * Math.log(v / min) / Math.log(max / min || 2) : 100 * v / max;
    return wrap(`<div class="bars">${R.map(r => `<span>${esc(r.n)}</span><i><b style="width:${num(Math.max(.6, f(r.v)))}%"></b></i><em>${esc(r.t)}</em>`).join('')}</div>${log ? '<p class="cap">Log scale: each equal step in length multiplies the value.</p>' : ''}`);
  }

  // fields: each line is one row: "Name:size, Name:size"
  const fields = lines => wrap('<div class="fields">' + lines.map(l => '<div>' + l.split(', ').map(p => { const m = p.match(/^(.+):(\d+(?:\.\d+)?)$/); if (!m) fail('fields', p); return `<span style="flex:${m[2]} 1 0">${esc(m[1])}</span>`; }).join('') + '</div>').join('') + '</div>');

  // timeline: optional "unit ms"; then "Row: start-end label; start-end label"
  // With steps, a clock moves: "step 12 What happens at this moment."
  function timeline(lines) {
    const steps = lines.filter(isStep).map(l => { const m = l.match(/^step ([\d.]+) (.+)$/); if (!m) fail('timeline', l); return [+m[1], m[2]]; }); lines = lines.filter(l => !isStep(l));
    let unit = ''; const R = [];
    for (const l of lines) {
      let m = l.match(/^unit (.*)$/); if (m) { unit = ' ' + m[1]; continue; }
      m = l.match(/^(.+?): (\d.*)$/); if (!m) fail('timeline', l);
      R.push({ n: m[1], s: m[2].split('; ').map(p => { const q = p.match(/^([\d.]+)-([\d.]+)(!?) (.+)$/); if (!q || +q[2] <= +q[1]) fail('timeline', p); return { a: +q[1], b: +q[2], bad: q[3], t: q[4] }; }) });
    }
    const end = Math.max(...R.flatMap(r => r.s.map(s => s.b))), step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000].find(s => end / s <= 8) || end;
    const ticks = []; for (let t = 0; t <= end; t += step) ticks.push(t);
    steps.forEach(([t], i) => { if (t > end || (i && t <= steps[i - 1][0])) throw new Error('The times of the steps must grow and stay inside the timeline: step ' + t); });
    if (steps.length) played.push(steps.map(([t, c], i) => `${i + 1}. at ${t}${unit}: ${c}`).join('\n'));
    return wrap(`<div class="tl"${steps.length ? ` data-t="${steps.map(s => num(s[0] / end * 100)).join()}" data-at="${esc(steps.map(s => s[0] + unit).join('|'))}"` : ''}>${R.map(r => `<strong>${esc(r.n)}</strong><div>${r.s.map(s => `<span class="${s.bad ? 'bad' : ''}${(s.b - s.a) / end < 0.06 && s.t.length < 4 ? ' tiny' : ''}" title="${esc(s.t)}" style="left:${num(s.a / end * 100)}%;width:${num((s.b - s.a) / end * 100)}%">${esc(s.t)}</span>`).join('')}</div>`).join('')}<strong></strong><div class="ax">${ticks.map(t => `<i style="left:${num(t / end * 100)}%">${t}${t === ticks[ticks.length - 1] ? unit : ''}</i>`).join('')}</div></div>${steps.length ? caps(steps.map(s => s[1])) : ''}`);
  }

  // tree: two spaces of indent per level
  function tree(lines) {
    let o = '', d = -1;
    for (const l of lines) {
      const k = l.match(/^ */)[0].length / 2;
      if (k % 1 || k > d + 1) fail('tree', l);
      if (k > d) o += '<ul>'; else o += '</li>' + '</ul></li>'.repeat(d - k);
      const [a, ...b] = l.trim().split(' | ');
      o += `<li><span class="box">${esc(a)}</span>${b.length ? ` <small>${esc(b.join(' | '))}</small>` : ''}`; d = k;
    }
    return wrap(`<div class="tree">${o}</li>${'</ul></li>'.repeat(d)}</ul></div>`);
  }

  // cells: a row of boxes such as an array, partition or buffer; "Label: a, b, *c" (* highlights)
  // With steps, the rows appear one after the other: as many "step Caption." lines as rows, in the same order.
  const cells = all => { const steps = all.filter(isStep).map(l => l.slice(5)), lines = all.filter(l => !isStep(l)); if (steps.length && steps.length !== lines.length) throw new Error(`Cells with steps need one step for each row: ${lines.length} rows, ${steps.length} steps`); if (steps.length) played.push(steps.map((c, i) => `${i + 1}. ${c}\n     ${lines[i]}`).join('\n')); return wrap(`<div class="cells${steps.length ? ' rowplay' : ''}">` + lines.map(l => { const m = l.match(/^(.*?): (.+)$/); if (!m) fail('cells', l); return `<strong>${esc(m[1])}</strong><div>${m[2].split(', ').map(c => c[0] === '*' ? `<span class="on">${esc(c.slice(1))}</span>` : `<span>${esc(c)}</span>`).join('')}</div>`; }).join('') + '</div>' + (steps.length ? caps(steps) : '')); };

  return { played, graph, layers, bars, fields, timeline, tree, cells };
};
