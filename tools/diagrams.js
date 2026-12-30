// Static diagram blocks used by build.js. Each takes the lines of a fenced block and returns HTML.
module.exports = esc => {
  const fail = (k, l) => { throw new Error(`Bad ${k} line: ${l}`); };
  const wrap = h => `<div class="diagram">${h}</div>`;
  const num = n => String(Math.round(n * 10) / 10);

  // graph: "node Name col row" (or "node Name col row store|user|queue"), then "A -> B: label" or "A --> B: label"
  function graph(lines) {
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
  function timeline(lines) {
    let unit = ''; const R = [];
    for (const l of lines) {
      let m = l.match(/^unit (.*)$/); if (m) { unit = ' ' + m[1]; continue; }
      m = l.match(/^(.+?): (\d.*)$/); if (!m) fail('timeline', l);
      R.push({ n: m[1], s: m[2].split('; ').map(p => { const q = p.match(/^([\d.]+)-([\d.]+)(!?) (.+)$/); if (!q || +q[2] <= +q[1]) fail('timeline', p); return { a: +q[1], b: +q[2], bad: q[3], t: q[4] }; }) });
    }
    const end = Math.max(...R.flatMap(r => r.s.map(s => s.b))), step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000].find(s => end / s <= 8) || end;
    const ticks = []; for (let t = 0; t <= end; t += step) ticks.push(t);
    return wrap(`<div class="tl">${R.map(r => `<strong>${esc(r.n)}</strong><div>${r.s.map(s => `<span class="${s.bad ? 'bad' : ''}${(s.b - s.a) / end < 0.06 && s.t.length < 4 ? ' tiny' : ''}" title="${esc(s.t)}" style="left:${num(s.a / end * 100)}%;width:${num((s.b - s.a) / end * 100)}%">${esc(s.t)}</span>`).join('')}</div>`).join('')}<strong></strong><div class="ax">${ticks.map(t => `<i style="left:${num(t / end * 100)}%">${t}${t === ticks[ticks.length - 1] ? unit : ''}</i>`).join('')}</div></div>`);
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
  const cells = lines => wrap('<div class="cells">' + lines.map(l => { const m = l.match(/^(.*?): (.+)$/); if (!m) fail('cells', l); return `<strong>${esc(m[1])}</strong><div>${m[2].split(', ').map(c => c[0] === '*' ? `<span class="on">${esc(c.slice(1))}</span>` : `<span>${esc(c)}</span>`).join('')}</div>`; }).join('') + '</div>');

  return { graph, layers, bars, fields, timeline, tree, cells };
};
