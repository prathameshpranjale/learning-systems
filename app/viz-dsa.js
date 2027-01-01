// Interactive visuals for the algorithms topic: one player, twelve patterns. Each "V.name = " line is available to the notes.
// The algorithms are pure functions in L. Each one returns frames: { m: the sentence, c: marked code lines, v: key values, and a copy of the state }.
// P[name] says how to show them: presets, code, frames(preset) and scene(frame, preset), which returns shapes with a key, so that the same shape can move.
(function () {
  const V = window.VIZ.V, L = window.VIZ.L, P = L.dsa = {};
  const INF = Infinity, show = n => n === INF ? '∞' : n === undefined || n === null ? '–' : n, many = (n, one, more) => `${n} ${n === 1 ? one : more || one + 's'}`;
  const join = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  // Every frame is a full copy. Without it, all frames would show the last state. A sum such as 1 + 2 = 3 never breaks into two lines.
  const film = () => { const F = []; F.add = (m, c, v, s) => F.push(structuredClone({ m: m.replace(/(\d) ([+=]) (?=\d)/g, '$1\u00a0$2\u00a0'), c: [].concat(c), v, ...s })); return F; };

  // ---------- Shapes. x and y are the centre. Classes: at (look here), in (active), ok (right), no (wrong), dim (out of the game), ghost (not there yet) ----------
  const box = (k, x, y, w, h, s, c, r) => ({ k, t: 'box', x, y, w, h, s, c, r }), dot = (k, x, y, r, s, c) => ({ k, t: 'dot', x, y, r, s, c });
  const txt = (k, x, y, s, c) => ({ k, t: 'txt', x, y, s, c }), ptr = (k, x, y, s, down, c) => ({ k, t: 'ptr', x, y, s, down, c });
  // A line from a to b that bends by "bend" and keeps "gap" space at both ends. With head it is an arrow.
  const line = (k, x1, y1, x2, y2, o) => {
    const { bend = 0, gap = 0, head = true, c, s } = o || {}, cx = (x1 + x2) / 2 + (y2 - y1 ? bend * .5 : 0), cy = (y1 + y2) / 2 + bend, f = n => Math.round(n * 10) / 10;
    const cut = (x, y) => { const d = Math.hypot(cx - x, cy - y) || 1; return [x + (cx - x) / d * gap, y + (cy - y) / d * gap]; }, [ax, ay] = cut(x1, y1), [bx, by] = cut(x2, y2);
    const a = Math.atan2(by - cy, bx - cx), p = (d, w) => `${f(bx - Math.cos(a) * d + Math.sin(a) * w)} ${f(by - Math.sin(a) * d - Math.cos(a) * w)}`;
    return { k, t: 'line', d: `M${f(ax)} ${f(ay)}Q${f(cx)} ${f(cy)} ${f(bx)} ${f(by)}`, h: head ? `M${f(bx)} ${f(by)}L${p(8, 4.5)}L${p(8, -4.5)}Z` : '', c, s, x: f((ax + 2 * cx + bx) / 4), y: f((ay + 2 * cy + by) / 4) };
  };

  const NS = 'http://www.w3.org/2000/svg', KIDS = { box: ['rect', 'text'], dot: ['circle', 'text'], txt: ['text'], ptr: ['path', 'text'], line: ['path', 'path', 'rect', 'text'] };
  const put = (n, a) => { for (const k in a) { const v = String(a[k]); if (n.getAttribute(k) !== v) n.setAttribute(k, v); } }, say = (n, s) => { s = s === undefined ? '' : String(s); if (n.textContent !== s) n.textContent = s; };
  function paint(svg, shapes) {
    const old = svg.zmap || new Map(), now = new Map();
    shapes.forEach((s, i) => {
      let g = old.get(s.k);
      if (!g) { g = document.createElementNS(NS, 'g'); KIDS[s.t].forEach(t => g.append(document.createElementNS(NS, t))); }
      now.set(s.k, g); put(g, { class: `dzs dz-${s.t} ${s.c || ''}` });
      const [a, b, c, d] = g.children;
      if (s.t === 'line') {
        put(a, { d: s.d }); put(b, { d: s.h, class: 'dz-head' }); const w = s.s === undefined ? 0 : String(s.s).length * 8 + 8;
        put(c, { x: s.x - w / 2, y: s.y - 9, width: w, height: w ? 18 : 0, rx: 5 }); put(d, { x: s.x, y: s.y, dy: '.35em' }); say(d, s.s);
      } else {
        g.style.transform = `translate(${s.x}px,${s.y}px)`;
        if (s.t === 'box') put(a, { x: -s.w / 2, y: -s.h / 2, width: Math.max(0, s.w), height: s.h, rx: s.r === undefined ? 7 : s.r });
        if (s.t === 'dot') put(a, { r: s.r });
        if (s.t === 'ptr') put(a, { d: s.down ? 'M0 0l-5-8h10z' : 'M0 0l-5 8h10z' });
        const t = b || a; put(t, s.t === 'ptr' ? { y: s.down ? -17 : 19, dy: '.35em' } : { dy: '.35em' }); say(t, s.s);
      }
      if (svg.children[i] !== g) svg.insertBefore(g, svg.children[i] || null);
    });
    old.forEach((g, k) => { if (!now.has(k)) g.remove(); });
    svg.zmap = now;
  }

  // ---------- The player ----------
  let count = 0;
  function play(el, o) {
    const id = 'dz' + ++count, names = Object.keys(o.presets);
    el.classList.add('dz');
    el.innerHTML = `<h4>${o.title}</h4><p>${o.intro}</p><div class="vf"><label>${o.label || 'Input'} <select>${names.map(n => `<option>${n}</option>`).join('')}</select></label></div>
<div class="dz-g"><div class="dsay dz-say"><p role="status"></p></div><div class="dz-pic"><svg role="img" viewBox="0 0 320 ${o.h}" style="max-width:${o.w || 470}px"></svg><dl class="dz-v"></dl></div>
<div class="dz-bar"><div class="act" role="group" aria-label="Player"><button type="button" data-p="back">Back</button><button type="button" data-p="next" class="primary">Next</button><button type="button" data-p="play">Play</button><button type="button" data-p="reset">Reset</button></div><div class="dz-sl"><label for="${id}"></label><input type="range" id="${id}" min="1" step="1" value="1"></div></div>
<ol class="dz-code" aria-label="Pseudocode">${o.code.map(s => `<li><code></code></li>`).join('')}</ol></div>`;
    const $ = s => el.querySelector(s), svg = $('svg'), status = $('[role=status]'), range = $('input'), sel = $('select'), dl = $('.dz-v'), stack = $('.dz-say'), B = {};
    el.querySelectorAll('[data-p]').forEach(b => { B[b.dataset.p] = b; });
    const rows = [...el.querySelectorAll('.dz-code li')]; rows.forEach((li, i) => { li.firstChild.textContent = o.code[i]; });
    let F, p, i = 0, timer = 0;
    const draw = () => {
      const f = F[i], before = i ? F[i - 1].v : f.v, n = F.length;
      status.textContent = f.m; paint(svg, o.scene(f, p));
      svg.setAttribute('aria-label', `Picture of step ${i + 1}: ${Object.entries(f.v).map(([k, v]) => k + ' ' + v).join(', ')}`);
      Object.entries(f.v).forEach(([k, v], j) => { const d = dl.children[j]; d.classList.toggle('new', before[k] !== v); d.lastChild.textContent = v; });
      rows.forEach((li, j) => { const on = f.c.includes(j); li.classList.toggle('here', on); on ? li.setAttribute('aria-current', 'step') : li.removeAttribute('aria-current'); });
      range.value = i + 1; range.setAttribute('aria-valuetext', `Step ${i + 1} of ${n}`); range.previousSibling.textContent = `Step ${i + 1} of ${n}`;
      B.back.setAttribute('aria-disabled', i === 0); B.next.setAttribute('aria-disabled', i === n - 1);
    };
    const stop = () => { clearTimeout(timer); timer = 0; B.play.textContent = 'Play'; };
    // The time for one step follows the length of its sentence.
    const wait = () => { timer = setTimeout(() => { if (!el.isConnected) return stop(); i++; draw(); i < F.length - 1 ? wait() : stop(); }, 1200 + F[i].m.length * 30); };
    const load = () => {
      stop(); p = o.presets[sel.value]; F = o.frames(p); i = 0; range.max = F.length;
      // Each value keeps the room of its longest text, and the sentence too (below), so nothing moves between the steps.
      dl.innerHTML = Object.keys(F[0].v).map(k => `<div><dt>${k}</dt><dd style="min-width:${Math.max(...F.map(f => String(f.v[k]).length))}ch"></dd></div>`).join('');
      // Hidden copies of all sentences keep the place of the longest one.
      stack.querySelectorAll('[aria-hidden]').forEach(x => x.remove());
      [...new Set(F.map(f => f.m))].forEach(m => { const q = document.createElement('p'); q.setAttribute('aria-hidden', 'true'); q.textContent = m; stack.append(q); });
      draw();
    };
    const go = n => { stop(); n = Math.max(0, Math.min(F.length - 1, n)); if (n !== i) { i = n; draw(); } };
    B.back.onclick = () => go(i - 1); B.next.onclick = () => go(i + 1); B.reset.onclick = () => go(0);
    B.play.onclick = () => { if (timer) return stop(); if (i === F.length - 1) { i = 0; draw(); } if (F.length > 1) { B.play.textContent = 'Pause'; wait(); } };
    range.oninput = () => go(range.value - 1); sel.onchange = load;
    load();
  }

  // Cells in a row: the middle of cell i
  const place = (n, w) => i => 160 + (i - (n - 1) / 2) * w;

  // ---------- Two pointers ----------
  L.twoSum = (a, target) => {
    const F = film(); let l = 0, r = a.length - 1, tests = 0, sum = null, hit = null; const out = [];
    const add = (m, c, test) => F.add(m, c, { left: l, right: r, total: show(sum), tests }, { l, r, out, test: !!test, hit });
    add(a.length < 2 ? 'One number is not a pair. So the loop does not run.' : `The list is sorted. We look for two numbers with the sum ${target}. Left starts at the smallest, right at the largest.`, 0);
    while (l < r) {
      sum = a[l] + a[r]; tests++;
      if (sum === target) { hit = [l, r]; add(`${a[l]} + ${a[r]} = ${sum}. This is the pair.`, 3, true); return F; }
      const low = sum < target, x = a[low ? l : r], n = r - l;
      add(`${a[l]} + ${a[r]} = ${sum}. That is ${low ? 'smaller' : 'larger'} than ${target}.`, 2, true);
      if (low) { for (let j = l + 1; j <= r; j++) out.push([l, j]); l++; } else { for (let j = l; j < r; j++) out.push([j, r]); r--; }
      sum = null;
      add(`${x} is too ${low ? 'small' : 'large'}, even with the ${low ? 'largest' : 'smallest'} number that is left. So ${n === 1 ? 'the last pair' : n === 2 ? 'both pairs' : `all ${n} pairs`} with ${x} ${n === 1 ? 'is' : 'are'} out in one step.`, low ? 4 : 5);
    }
    add(a.length < 2 ? 'The answer is: no pair.' : `Left and right met. Every pair is ruled out, so no pair has the sum ${target}.`, 6);
    return F;
  };
  const sorted8 = [1, 2, 4, 7, 8, 11, 13, 16];
  P.twopointers = {
    title: 'Two pointers: watch the pairs disappear', intro: 'Find two numbers with a given sum in a sorted list. Each square is one pair. One move crosses out a whole row or column of pairs.', h: 284, label: 'Numbers and sum',
    presets: { 'Sum 11: there is a pair': [sorted8, 11], 'Sum 16: there is no pair': [sorted8, 16], 'Equal numbers, sum 6': [[3, 3, 3, 3, 5, 5], 6], 'Only one number (edge case)': [[5], 10] },
    code: ['left, right = 0, len(a) - 1', 'while left < right:', '  total = a[left] + a[right]', '  if total == target: return pair', '  if total < target: left += 1', '  else: right -= 1', 'return "no pair"'],
    frames: p => L.twoSum(...p),
    scene: (f, [a]) => {
      const n = a.length, X = place(n, 39), S = [], z = 22, x0 = 46, y0 = 126, gone = new Set(f.out.map(String)), one = f.l === f.r, apart = f.l > f.r;
      a.forEach((v, i) => S.push(box('c' + i, X(i), 22, 35, 34, v, f.hit && f.hit.includes(i) ? 'ok' : i < f.l || i > f.r ? 'dim' : i === f.l || i === f.r ? f.test ? 'at' : 'in' : '')));
      if (n && !apart) S.push(ptr('L', X(f.l), 45, one ? 'L R' : 'L'), ptr('R', X(f.r), 45, one ? '' : 'R'));
      if (n > 1) S.push(txt('tl', 46 - z / 2 - 10, 100, 'L', 'small bold'), txt('tr', x0 + z / 2 + (n - 1) * z, 100, 'R', 'small bold'));
      for (let i = 0; i < n - 1; i++) {
        S.push(txt('row' + i, x0 - 26, y0 + i * z, a[i], 'small' + (i === f.l && !f.out.some(q => q[0] === i && q[1] === f.r) ? ' bold' : '')), txt('col' + (i + 1), x0 + (i + 1) * z - z / 2, 107, a[i + 1], 'small'));
        for (let j = i + 1; j < n; j++) { const out = gone.has([i, j].toString()), here = f.test && i === f.l && j === f.r; S.push(box(`p${i},${j}`, x0 + j * z - z / 2, y0 + i * z, z - 3, z - 3, here ? f.hit ? '✓' : '?' : out ? '×' : '', here ? f.hit ? 'ok' : 'at' : out ? 'dim' : 'in', 4)); }
      }
      if (n > 1) S.push(txt('k1', 262, 146, 'Pairs left', 'small'), txt('k2', 262, 170, n * (n - 1) / 2 - f.out.length, 'big'), txt('k3', 262, 204, 'Pairs out', 'small'), txt('k4', 262, 228, f.out.length, 'big'));
      else S.push(txt('k1', 160, 150, 'There are no pairs.', ''));
      return S;
    }
  };
  V.twopointers = el => play(el, P.twopointers);

  // ---------- Sliding window ----------
  L.longestWindow = (s, k) => {
    const F = film(), count = {}; let left = 0, best = 0, bestAt = 0, right = -1;
    const kinds = () => Object.keys(count).length;
    const add = (m, c, x) => F.add(m, c, { left, right: right < 0 ? '–' : right, 'different letters': kinds(), length: right - left + 1, best }, { left, right, count, best, bestAt, ...x });
    add(`Find the longest part with at most ${k} different letters. The window is empty.`, 0);
    for (right = 0; right < s.length; right++) {
      const c = s[right]; count[c] = (count[c] || 0) + 1;
      add(`${c} comes in on the right. The window has ${many(kinds(), 'different letter')}: ${kinds() > k ? `too many, ${k ? `only ${k} ${k === 1 ? 'is' : 'are'}` : 'none is'} allowed.` : 'that is allowed.'}`, 1, { at: right, bad: kinds() > k });
      while (kinds() > k) {
        const out = s[left]; if (!--count[out]) delete count[out]; left++;
        add(`Too many letters, so the left edge moves and ${count[out] ? 'one ' : ''}${out} goes out. ${count[out] ? `Another ${out} is still inside, so go on.` : kinds() > k ? 'There are still too many.' : right < left ? 'Now the window is empty, and that is allowed.' : `No ${out} is left, so the window is allowed again.`}`, [3, 4], { bad: kinds() > k });
      }
      const len = right - left + 1, more = len > best; if (more) { best = len; bestAt = left; }
      add(`Now the window is allowed, so measure it: length ${len}. ${more ? 'That is a new best.' : `The best stays ${best}.`}`, 5, { good: true });
    }
    right--;
    add(best ? `The longest part is ${s.slice(bestAt, bestAt + best)}, length ${best}. Both edges moved only to the right, so the cost is O(n).` : 'No letter is allowed, so the longest part is empty. Length 0.', 6, { end: true });
    return F;
  };
  P.slidingwindow = {
    title: 'Sliding window: grow on the right, repair on the left', intro: 'The longest part of a text with at most k different letters. The frame is the window.', h: 244, label: 'Text and k',
    presets: { 'eceba, k = 2': ['eceba', 2], 'aabacbcc, k = 2': ['aabacbcc', 2], 'aaaaa, k = 1: nothing to repair': ['aaaaa', 1], 'aa, k = 0 (edge case)': ['aa', 0] },
    code: ['for right, c in enumerate(s):', '  count[c] += 1', '  while len(count) > k:', '    take s[left] out of count', '    left += 1', '  best = max(best, length)', 'return best'],
    frames: p => L.longestWindow(...p),
    scene: (f, [s]) => {
      const n = s.length, w = 36, X = place(n, w), S = [], size = f.right - f.left + 1, keys = Object.keys(f.count);
      S.push(box('win', size > 0 ? (X(f.left) + X(f.right)) / 2 : X(f.left) - w / 2, 58, size > 0 ? size * w + 2 : 3, 50, '', f.bad ? 'win no' : 'win', 11));
      [...s].forEach((c, i) => S.push(box('c' + i, X(i), 58, 29, 34, c, f.end ? i >= f.bestAt && i < f.bestAt + f.best ? 'ok' : 'dim' : i === f.at ? 'at' : i >= f.left && i <= f.right ? 'in' : i < f.left ? 'dim' : '')));
      if (f.right >= 0) S.push(ptr('R', X(f.right), 29, 'right', true));
      S.push(ptr('L', X(f.left), 87, 'left'));
      S.push(box('best', f.best ? X(f.bestAt) + (f.best - 1) * w / 2 : X(0) - w / 2, 128, f.best ? f.best * w - 8 : 0, 7, '', 'ok', 3), txt('bt', f.best ? Math.max(75, Math.min(245, X(f.bestAt) + (f.best - 1) * w / 2)) : 160, 146, f.best ? `best so far: ${s.slice(f.bestAt, f.bestAt + f.best)}` : 'no best yet', 'small'));
      S.push(txt('ct', 160, 180, 'Letters in the window and how often', 'small'));
      const C = place(keys.length, 62);
      keys.length ? keys.forEach((c, i) => S.push(box('k' + c, C(i), 212, 54, 32, `${c} × ${f.count[c]}`, f.bad ? 'no' : 'in'))) : S.push(txt('none', 160, 212, 'none', ''));
      return S;
    }
  };
  V.slidingwindow = el => play(el, P.slidingwindow);

  // ---------- Monotonic stack ----------
  L.warmerDays = t => {
    const F = film(), res = t.map(() => 0), st = []; const D = i => `day ${i} (${t[i]}°)`, Up = s => s[0].toUpperCase() + s.slice(1);
    const add = (m, c, i, x) => F.add(m, c, { day: show(i), 'temperature': i === undefined ? '–' : t[i] + '°', 'days that wait': st.length }, { i, st, res, ...x });
    add('For each day: how many days until a warmer one? A day that has no answer yet waits on the stack.', 0);
    for (let i = 0; i < t.length; i++) {
      let popped = false;
      while (st.length && t[st[st.length - 1]] < t[i]) { const j = st.pop(); res[j] = i - j; popped = true; add(`${Up(D(i))} is warmer than ${D(j)}, the newest day that waits. So day ${j} has its answer: ${many(i - j, 'day')}.`, [2, 3], i, { j }); }
      const top = st[st.length - 1]; st.push(i);
      add(top === undefined ? `${popped ? 'Nobody waits any more' : 'Nobody is waiting'}. ${Up(D(i))} now waits for a warmer day.` : `${Up(D(i))} is not warmer than ${D(top)}. So day ${top} keeps waiting, and day ${i} goes on top.`, 4, i);
    }
    add(st.length === 1 ? `Day ${st[0]} never gets a warmer day, so its answer stays 0. Every day went on the stack once, so the cost is O(n).` : st.length ? `Days ${join(st)} never get a warmer day, so their answers stay 0.` : 'There are no days, so the answer is empty.', 5, undefined, { end: true });
    return F;
  };
  P.monostack = {
    title: 'Monotonic stack: who still waits for a warmer day', intro: 'The stack holds the days without an answer. A warm day answers several of them at once.', h: 302, label: 'Temperatures',
    presets: { 'The week from the example': [73, 74, 75, 71, 69, 72, 76, 73], 'Colder every day': [78, 76, 74, 72, 70, 68], 'One warm day at the end': [75, 74, 73, 72, 71, 80], 'Two equal days (edge case)': [50, 50] },
    code: ['for i, x in enumerate(t):', '  while waiting and t[top] < x:', '    j = waiting.pop()', '    result[j] = i - j', '  waiting.append(i)', 'return result'],
    frames: L.warmerDays,
    scene: (f, t) => {
      const n = t.length, X = place(n, 38), lo = Math.min(...t), hi = Math.max(...t), S = [], base = 138, H = v => hi === lo ? 60 : 24 + (v - lo) / (hi - lo) * 84;
      t.forEach((v, i) => {
        const h = H(v), wait = f.st.includes(i);
        S.push(box('b' + i, X(i), base - h / 2, 28, h, '', i === f.i ? 'at' : f.end && wait ? 'dim' : f.res[i] ? 'ok' : wait ? 'in' : 'ghost', 4), txt('t' + i, X(i), base - h - 11, v + '°', 'small' + (i === f.i || i === f.j ? ' bold' : '')), txt('d' + i, X(i), base + 13, i, 'small mute'));
        S.push(box('r' + i, X(i), 197, 30, 27, f.res[i] || (f.end ? 0 : '?'), f.res[i] ? i === f.j ? 'ok at2' : 'ok' : f.end ? 'dim' : 'ghost'));
      });
      S.push(txt('dl', 160, 172, 'day, and its answer below', 'small'));
      const W = place(Math.max(n, 1), 38);
      S.push(txt('sl', 160, 238, 'Stack of waiting days. The top is on the right.', 'small'), box('floor', 160, 297, n * 38 + 6, 4, '', 'line', 2));
      f.st.forEach((d, q) => S.push(box('s' + d, W(q), 272, 33, 38, d, d === f.i ? 'at' : 'in')));
      if (!f.st.length) S.push(txt('se', 160, 272, 'empty', ''));
      return S;
    }
  };
  V.monostack = el => play(el, P.monostack);

  // ---------- Binary search ----------
  L.firstAtLeast = (a, x) => {
    const F = film(), known = a.map(() => ''); let lo = 0, hi = a.length, mid = null, done = false;
    const add = (m, c) => F.add(m, c, { lo, hi, mid: show(mid), 'places left': hi - lo }, { lo, hi, mid, known, done });
    add(a.length ? `Find the first number that is at least ${x}. The answers look like no, no, yes, yes. hi starts behind the list: it means “not found”.` : 'The list is empty. lo and hi are both 0, so the loop does not run.', 0);
    while (lo < hi) {
      mid = Math.floor((lo + hi) / 2);
      add(`The middle of ${lo} and ${hi} is place ${mid}. Is ${a[mid]} at least ${x}?`, [2, 3]);
      if (a[mid] >= x) { for (let i = mid; i < a.length; i++) known[i] = 'yes'; hi = mid; add(`Yes. Then all places to the right are yes too. Place ${mid} may be the first yes, so we keep it: hi\u00a0=\u00a0${mid}.`, 4); }
      else { for (let i = 0; i <= mid; i++) known[i] = 'no'; lo = mid + 1; add(`No. Then all places to the left are no too. Place ${mid} is not the answer, so we drop it: lo\u00a0=\u00a0${lo}.`, 6); }
    }
    mid = null; done = true;
    add(lo === a.length ? a.length ? `lo and hi met at the end, place ${lo}. No number is at least ${x}.` : 'The answer is 0, the end of the empty list: not found.' : `lo and hi met at place ${lo}. ${a[lo]} is the first number that is at least ${x}.${a[lo] === x ? '' : ` ${x} itself is not in the list.`}`, 7);
    return F;
  };
  P.binarysearch = {
    title: 'Binary search: find the first yes', intro: 'One question about the middle answers the question for half of the places.', h: 200, label: 'List and question',
    presets: { 'First number that is at least 8': [[5, 7, 7, 8, 8, 10], 8], 'A longer list, at least 23': [[2, 4, 9, 11, 15, 18, 23, 30, 42], 23], 'At least 99: nothing is large enough': [[5, 7, 7, 8, 8, 10], 99], 'Empty list (edge case)': [[], 1] },
    code: ['lo, hi = 0, len(a)', 'while lo < hi:', '  mid = (lo + hi) // 2', '  if a[mid] >= x:', '    hi = mid      # keep mid', '  else:', '    lo = mid + 1  # drop mid', 'return lo'],
    frames: p => L.firstAtLeast(...p),
    scene: (f, [a]) => {
      const n = a.length, w = n > 7 ? 32 : 42, X = place(n + 1, w), S = [];
      for (let i = 0; i <= n; i++) {
        const k = f.known[i], win = f.done && i === f.lo;
        S.push(box('c' + i, X(i), 62, w - 4, 36, i < n ? a[i] : 'end', (win ? i < n ? 'ok' : 'at' : i === f.mid ? 'at' : i < f.lo || i > f.hi ? 'dim' : i < f.hi ? 'in' : '') + (i === n ? ' dash' : '')));
        S.push(txt('i' + i, X(i), 91, i, 'small mute'));
        if (i < n) S.push(txt('k' + i, X(i), 112, k || '?', 'small' + (k === 'yes' ? ' good' : k ? '' : ' mute')));
      }
      if (f.mid !== null) S.push(ptr('mid', X(f.mid), 40, 'mid', true));
      const same = f.lo === f.hi; S.push(ptr('lo', X(f.lo), 128, same ? 'lo = hi' : 'lo'), ptr('hi', X(f.hi), 128, same ? '' : 'hi'));
      S.push(box('rest', (X(f.lo) + X(f.hi)) / 2, 170, (f.hi - f.lo) * w, 6, '', 'in', 3), txt('rt', Math.max(80, Math.min(240, (X(f.lo) + X(f.hi)) / 2)), 187, same ? 'nothing left to search' : 'the answer is in here', 'small'));
      return S;
    }
  };
  V.binarysearch = el => play(el, P.binarysearch);

  // ---------- Linked list: reverse a range ----------
  // Node 0 is the dummy, 1..n are the nodes, n + 1 stands for null.
  L.reverseRange = (n, left, right) => {
    const F = film(), next = [], order = [...Array(n + 2).keys()], N = i => i === 0 ? 'the dummy' : i > n ? 'null' : 'node ' + i, V1 = i => show(i === undefined ? null : i === 0 ? 'dummy' : i > n ? 'null' : i); let before = 0, cur, moved;
    for (let i = 0; i <= n; i++) next[i] = i + 1;
    const walk = () => { const o = []; for (let i = next[0]; i <= n; i = next[i]) o.push(i); return o; };
    const add = (m, c, hot) => F.add(m, c, { before: V1(before), cur: V1(cur), moved: V1(moved) }, { next, order, before, cur, moved, hot, list: walk() });
    for (let i = 1; i < left; i++) before = next[before];
    add(`Reverse places ${left} to ${right}. before is ${N(before)}, in front of the range. It stays there all the time.`, 0);
    cur = next[before];
    add(`cur is ${N(cur)}, the first one of the range. ${left === right ? 'The range has one node, so there is nothing to move.' : 'At the end it will be the last one.'}`, 1);
    for (let k = 0; k < right - left; k++) {
      moved = next[cur]; add(`Take ${N(moved)}, the one behind cur. We hold it in moved, so it cannot get lost.`, 3);
      next[cur] = next[moved]; add(`1. Take it out: cur now points to ${N(next[cur])}, past ${N(moved)}.`, 4, cur);
      next[moved] = next[before]; add(`2. ${N(moved)[0].toUpperCase() + N(moved).slice(1)} points to ${N(next[before])}, the front of the range.`, 5, moved);
      next[before] = moved; add(`3. ${before ? 'before' : 'The dummy'} points to ${N(moved)}. Now ${N(moved)} is the front.`, 6, before);
      const from = order.indexOf(moved); order.splice(from, 1); order.splice(order.indexOf(before) + 1, 0, moved);
      add(`The same links, drawn in a straight line: ${walk().join(', ')}. cur is still ${N(cur)}.`, 2);
    }
    moved = undefined; add(`Done. The list is ${walk().join(', ')}.${before === 0 && right > left ? ' The head changed, and the dummy still finds it.' : ''}`, 7);
    return F;
  };
  P.listreverse = {
    title: 'Reverse a part of a linked list', intro: 'Each round takes the node behind cur and puts it at the front of the range. Watch the arrow that changes.', h: 208, label: 'List and range',
    presets: { '1 to 5, reverse places 2 to 4': [5, 2, 4], '1 to 4, reverse everything': [4, 1, 4], 'Two nodes, reverse both': [2, 1, 2], 'Places 3 to 3 (edge case)': [5, 3, 3] },
    code: ['before = node in front of the range', 'cur = before.next', 'repeat (right - left) times:', '  moved = cur.next', '  cur.next = moved.next     # 1', '  moved.next = before.next  # 2', '  before.next = moved       # 3', 'return dummy.next'],
    frames: p => L.reverseRange(...p),
    scene: (f, [n]) => {
      const w = n > 4 ? 46 : 54, X0 = place(n + 2, w), at = i => X0(f.order.indexOf(i)), y = 96, S = [];
      f.next.forEach((b, a) => {
        const d = f.order.indexOf(b) - f.order.indexOf(a), c = a === f.hot ? 'at' : '';
        S.push(d === 1 ? line(`e${a}-${b}:s${f.order.indexOf(a)}`, at(a), y, at(b), y, { gap: 18, c }) : line(`e${a}-${b}:c${f.order.indexOf(a)}`, at(a), y, at(b), y, { bend: d > 0 ? -38 - 17 * d : 34 - 14 * d, gap: 19, c }));
      });
      for (let i = 0; i <= n + 1; i++) S.push(i === 0 || i > n ? box('n' + i, at(i), y, i ? 33 : 42, 26, i ? 'null' : 'dummy', 'dash tiny' + (i === f.before ? ' in' : '')) : dot('n' + i, at(i), y, 16, i, i === f.moved ? 'at' : i === f.before || i === f.cur ? 'in' : ''));
      [['before', f.before], ['cur', f.cur], ['moved', f.moved]].forEach(([k, i]) => { if (i !== undefined && i <= n) S.push(ptr(k, at(i), 166, k)); });
      return S;
    }
  };
  V.listreverse = el => play(el, P.listreverse);

  // ---------- Trees: diameter ----------
  // A tree is [left, right] inside each other, null is empty. Nodes get letters level by level.
  L.treeNodes = t => {
    const N = []; if (!t) return N;
    const q = [[t, null, 0]]; while (q.length) { const [x, up, d] = q.shift(), id = N.length; N.push({ id, up, d, l: null, r: null }); if (up) N[up[0]][up[1]] = id; if (x[0]) q.push([x[0], [id, 'l'], d + 1]); if (x[1]) q.push([x[1], [id, 'r'], d + 1]); }
    let k = 0; const go = i => { if (i === null) return; go(N[i].l); N[i].x = k++; go(N[i].r); }; go(0);
    N.forEach((n, i) => { n.v = String.fromCharCode(65 + i); }); return N;
  };
  L.diameter = t => {
    const F = film(), N = L.treeNodes(t), ret = {}, open = []; let best = 0, path = N.length ? [0] : [], left = null, right = null;
    const add = (m, c, at, x) => F.add(m, c, { node: at === null ? '–' : N[at].v, left: show(left), right: show(right), 'best (edges)': best }, { at, ret, open, path, best, ...x });
    add(N.length ? 'Find the longest path between two nodes, counted in edges. We start at the root and ask for its height.' : 'The tree is empty. height returns 0 at once, and best stays 0.', N.length ? 0 : 1, null);
    const down = i => i === null ? [] : [i, ...(deep[i] || [])], deep = {};
    const go = i => {
      if (i === null) return 0;
      const n = N[i], leaf = n.l === null && n.r === null; open.push(i); left = right = null;
      if (!leaf) add(`${n.v} cannot answer yet. It asks its children first.`, [2, 3], i);
      const a = go(n.l), b = go(n.r), up = n.up && N[n.up[0]].v; left = a; right = b;
      const h = 1 + Math.max(a, b), more = a + b > best; if (more) { best = a + b; path = [...down(n.l).reverse(), i, ...down(n.r)]; }
      deep[i] = down(a >= b ? n.l : n.r);
      if (!leaf) add(`${n.v} gets ${a} from the left and ${b} from the right. A path that turns here has ${a} + ${b} = ${many(a + b, 'edge')}${more ? ': a new best.' : `. The best stays ${best}.`}`, 4, i, { turn: [...down(n.l), i, ...down(n.r)] });
      open.pop(); ret[i] = h;
      add((leaf ? `${n.v} has no children, so both sides are 0. ` : '') + (up ? `${n.v} tells ${up}: ${leaf ? '1' : `1 + ${Math.max(a, b)} = ${h}`}. ${leaf ? 'It is one node high.' : `Only the ${a === b ? 'height of one' : 'higher'} side, because a path cannot go up from both.`}` : `The root returns ${h}, its height. The answer is not this number, but the value in best.`), 5, i);
      return h;
    };
    if (N.length) go(0);
    left = right = null;
    if (N.length) add(best ? `The longest path is ${path.map(i => N[i].v).join(', ')}: ${many(best, 'edge')}. Each node was visited once.` : 'One node has no edges, so the longest path is 0.', 5, null, { end: true });
    return F;
  };
  const leaf = [null, null];
  P.treereturn = {
    title: 'What does each node tell its parent?', intro: 'The longest path in a tree. Each node writes down left + right, but it tells its parent only the higher side. The number with the arrow is what it returns.', h: 284, label: 'Tree',
    presets: { 'The path goes through the root': [[leaf, [leaf, null]], [null, leaf]], 'The path does not touch the root': [[[[leaf, null], null], [null, [null, leaf]]], leaf], 'A chain': [[[leaf, null], null], null], 'One node (edge case)': leaf },
    code: ['height(node):', '  if node is empty: return 0', '  left = height(node.left)', '  right = height(node.right)', '  best = max(best, left + right)', '  return 1 + max(left, right)'],
    frames: L.diameter,
    scene: (f, t) => {
      const N = L.treeNodes(t), X = place(N.length, Math.min(40, 272 / N.length)), deep = Math.max(...N.map(n => n.d)), dy = Math.min(62, 236 / Math.max(1, deep)), Y = d => 26 + d * dy, S = [], green = f.end ? f.path : [], turn = f.turn || [], both = (a, i, j) => a.includes(i) && a.includes(j);
      N.forEach(n => { if (n.up) { const u = N[n.up[0]]; S.push(line('e' + n.id, X(u.x), Y(u.d), X(n.x), Y(n.d), { gap: 17, head: false, c: both(green, n.id, u.id) ? 'ok' : both(turn, n.id, u.id) ? 'at' : '' })); } });
      N.forEach(n => S.push(dot('n' + n.id, X(n.x), Y(n.d), 16, n.v, green.includes(n.id) ? 'ok' : n.id === f.at ? 'at' : f.open.includes(n.id) ? 'in' : f.ret[n.id] ? '' : 'ghost')));
      N.forEach(n => { if (f.ret[n.id] && !f.end) S.push(box('r' + n.id, X(n.x) + (n.up && n.up[1] === 'l' ? -25 : 25), Y(n.d) - 13, 27, 19, '↑' + f.ret[n.id], n.id === f.at ? 'tag at' : 'tag', 6)); });
      return S;
    }
  };
  V.treereturn = el => play(el, P.treereturn);

  // ---------- Heap: the k largest ----------
  L.kLargest = (nums, k) => {
    const F = film(), h = [], out = []; let i = null; const val = p => nums[h[p]], swap = (a, b) => { [h[a], h[b]] = [h[b], h[a]]; };
    const add = (m, c, hot, x) => F.add(m, c, { x: i === null ? '–' : nums[i], 'size of the heap': `${h.length} of ${k}`, top: h.length ? val(0) : '–' }, { i, h, out, hot: hot || [], ...x });
    add(`Keep the ${k} largest numbers. The heap is a tree, and no parent is larger than its children. So the smallest winner is always on top.`, 0);
    for (i = 0; i < nums.length; i++) {
      const x = nums[i];
      if (h.length < k) {
        h.push(i); let p = h.length - 1; const up = q => (q - 1) >> 1;
        add(`The heap has room, so ${x} goes to the last place. ${!p ? 'It is the top.' : val(up(p)) > x ? `But its parent ${val(up(p))} is larger.` : `Its parent ${val(up(p))} is not larger, so it stays.`}`, 2, [p]);
        while (p && val(up(p)) > x) { const q = up(p), y = val(q); swap(p, q); p = q; add(`${x} is smaller than ${y}, so they swap. ${!p ? `Now ${x} is on top.` : val(up(p)) > x ? 'It goes up further.' : `The next parent, ${val(up(p))}, is not larger, so it stops.`}`, 3, [p]); }
      } else if (h.length && x > val(0)) {
        const old = val(0); out.push(h[0]); h[0] = i; let p = 0; const low = () => { const a = 2 * p + 1, b = a + 1; return b < h.length && val(b) < val(a) ? b : a; }, sinks = () => low() < h.length && val(low()) < x;
        add(`${x} is larger than the top, ${old}. So ${old}, the weakest winner, leaves, and ${x} takes its place.${sinks() ? ` But its child ${val(low())} is smaller.` : ''}`, 5, [0], { gone: h.length });
        while (sinks()) { const q = low(), y = val(q); swap(p, q); p = q; add(`${x} swaps with ${y}, its smaller child. ${sinks() ? 'It goes down further.' : `Now no child is smaller, and the top is ${val(0)}.`}`, 6, [p]); }
      } else { out.push(i); add(h.length ? `${x} is not larger than the top, ${val(0)}. There are already ${k} numbers that are at least as good, so ${x} is out.` : `k is 0, so ${x} cannot win.`, 4, h.length ? [0] : [], { drop: i }); }
    }
    i = null;
    add(h.length < k ? `There are only ${many(h.length, 'number')}, so all of them stay.` : `The ${k} largest are ${join(h.map(j => nums[j]).sort((a, b) => b - a))}. The heap never held more than ${k} numbers.`, 7, [], { end: true });
    return F;
  };
  P.topkheap = {
    title: 'A min-heap keeps the k largest', intro: 'The top is the weakest winner. Each new number only has to beat this one. The same heap is drawn as a tree and as the array in memory.', h: 296, label: 'Numbers and k',
    presets: { '5 3 8 1 9 4 7 6, k = 4': [[5, 3, 8, 1, 9, 4, 7, 6], 4], '3 2 1 5 6 4, k = 2': [[3, 2, 1, 5, 6, 4], 2], '9 8 7 6 5, k = 3: falling numbers': [[9, 8, 7, 6, 5], 3], 'Fewer numbers than k (edge case)': [[4, 2], 3] },
    code: ['for x in nums:', '  if len(heap) < k:', '    put x at the last place', '    while parent > x: swap them', '  elif heap and x > heap[0]:', '    heap[0] = x', '    while x > smaller child: swap', 'return heap'],
    frames: p => L.kLargest(...p),
    scene: (f, [a, k]) => {
      const X = place(a.length, 37), S = [], T = [[160, 104], [92, 154], [228, 154], [54, 204], [130, 204], [190, 204], [266, 204]], A = place(k, 40);
      S.push(txt('in', 160, 10, 'numbers that arrive', 'small'));
      a.forEach((v, i) => S.push(box('c' + i, X(i), 36, 32, 30, f.out.includes(i) ? v + ' ×' : v, i === f.i ? 'at' : f.out.includes(i) ? 'dim' : f.h.includes(i) ? f.end ? 'ok' : 'in' : '')));
      for (let p = 1; p < k; p++) { const u = (p - 1) >> 1; S.push(line('e' + p, ...T[u], ...T[p], { head: false, gap: 18, c: p < f.h.length ? '' : 'ghost' })); }
      for (let p = 0; p < k; p++) S.push(dot('g' + p, ...T[p], 17, '', 'ghost'), box('m' + p, A(p), 262, 35, 30, '', 'ghost'), txt('i' + p, A(p), 286, p, 'small mute'));
      f.h.forEach((id, p) => { const c = f.end ? 'ok' : f.hot.includes(p) ? 'at' : 'in'; S.push(dot('t' + id, ...T[p], 17, a[id], c), box('a' + id, A(p), 262, 35, 30, a[id], c)); });
      S.push(txt('top', 205, 96, '← top', 'small'), txt('ar', 160, 236, 'the same heap as an array', 'small'));
      return S;
    }
  };
  V.topkheap = el => play(el, P.topkheap);

  // ---------- Backtracking: queens ----------
  L.queens = n => {
    const F = film(), q = []; let solved = false, tries = 0;
    const hits = (r, c) => q.findIndex((x, i) => x === c || Math.abs(x - c) === r - i);
    const add = (m, c, row, x) => F.add(m, c, { row: row === null ? '–' : row, queens: q.length ? q.join(', ') : 'none', 'queens tried': tries }, { q, row, solved, ...x });
    add(`Place ${many(n, 'queen')} on a ${n} × ${n} board. No two may share a row, a column or a diagonal. Each row gets one queen.`, 0, null);
    const cols = a => `column${a.length > 1 ? 's' : ''} ${join(a)}`;
    const go = row => {
      if (row === n) { solved = true; add(`Every row has its queen. This is a solution: ${join(q)}.`, 1, null); return true; }
      let from = 0;
      for (let c = 0; c < n; c++) {
        if (hits(row, c) >= 0) continue;
        const skip = []; for (let j = from; j < c; j++) skip.push(j);
        const bad = [...Array(n).keys()].map(j => j < from ? 'tried' : hits(row, j) >= 0 ? hits(row, j) : null);
        q.push(c); tries++; add(`Row ${row}: ${skip.length ? `${cols(skip)} ${skip.length > 1 ? 'are' : 'is'} attacked. C` : 'c'}olumn ${c} is free, so choose it and go deeper.`, skip.length ? [3, 4] : 4, row, { bad, chose: c });
        if (go(row + 1)) return true;
        q.pop(); add(`Undo: take the queen of row ${row} away from column ${c}. ${c < n - 1 ? 'Then try the next column.' : 'It was the last column.'}`, 6, row, { bad: [...Array(n).keys()].map(j => j <= c ? 'tried' : hits(row, j) >= 0 ? hits(row, j) : null), undo: c });
        from = c + 1;
      }
      const rest = [...Array(n).keys()].map(j => j < from ? 'tried' : hits(row, j));
      if (row) add(from === 0 ? `Row ${row}: every column is attacked. This path is dead, so go back now and do not look at the rows below.` : `Row ${row}: ${from < n ? `after column ${from - 1}, no column is free` : 'all columns are tried'}. Go back one row more.`, from === 0 ? 3 : 2, row, { bad: rest, dead: true });
      return false;
    };
    if (!go(0)) add(`All columns of row 0 are tried. There is no solution for ${n} queens.`, 2, null);
    return F;
  };
  P.queens = {
    title: 'Backtracking: place, go deeper, undo', intro: 'Queens on a small board, row by row. A dashed line shows which queen attacks a square.', h: 262, w: 440, label: 'Board',
    presets: { '4 × 4': 4, '5 × 5': 5, '3 × 3: no solution': 3, '1 × 1 (edge case)': 1 },
    code: ['go(row):', '  if row == n: save it, stop', '  for col in 0 to n - 1:', '    if attacked: continue', '    place a queen at (row, col)', '    go(row + 1)', '    take the queen away   # undo'],
    frames: L.queens,
    scene: (f, n) => {
      const z = Math.min(58, Math.floor(232 / n)), x0 = 166 - n * z / 2, X = c => x0 + c * z + z / 2, Y = r => 24 + r * z + z / 2, S = [], bad = f.bad || [];
      for (let c = 0; c < n; c++) S.push(txt('hc' + c, X(c), 12, c, 'small mute'), txt('hr' + c, x0 - 13, Y(c), c, 'small' + (c === f.row ? ' bold' : ' mute')));
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
        const b = r === f.row && c !== f.chose ? bad[c] : null, hit = typeof b === 'number';
        S.push(box(`s${r},${c}`, X(c), Y(r), z - 2, z - 2, hit ? '×' : b === 'tried' ? 'tried' : '', (hit ? 'no' : b === 'tried' ? 'dim' : r === f.row ? 'free' : (r + c) % 2 ? 'dark' : '') + (b === 'tried' ? ' small' : ''), 5));
      }
      bad.forEach((b, c) => { if (typeof b === 'number' && c !== f.chose) S.push(line(`l${f.row},${c}`, X(f.q[b]), Y(b), X(c), Y(f.row), { gap: z * .33, head: false, c: 'no thin' })); });
      f.q.forEach((c, r) => S.push(dot('q' + r, X(c), Y(r), z * .34, '♛', f.solved ? 'ok queen' : r === f.row ? 'at queen' : 'in queen')));
      return S;
    }
  };
  V.queens = el => play(el, P.queens);

  // ---------- BFS against DFS ----------
  // The same loop for both. Only the choice from the open list is different: the oldest or the newest cell. Returns the cells in the order in which they are entered.
  L.gridSearch = (g, newest) => {
    const find = ch => { const r = g.findIndex(s => s.includes(ch)); return [r, g[r].indexOf(ch)]; }, start = find('S'), goal = String(find('G')), num = { [start]: 0 }, from = {}, open = [start], log = [{ cell: start, num: 0, back: false }];
    while (open.length) {
      const c = open[newest ? open.length - 1 : 0], [r, k] = c, n = [[r + 1, k], [r - 1, k], [r, k + 1], [r, k - 1]].find(([a, b]) => g[a] && g[a][b] && g[a][b] !== '#' && num[[a, b]] === undefined);
      if (!n) { newest ? open.pop() : open.shift(); log.back = true; continue; }
      num[n] = num[c] + 1; from[n] = c; open.push(n); log.push({ cell: n, num: num[n], back: !!log.back, src: num[c] }); log.back = false;
      if (String(n) === goal) { const path = []; for (let x = n; x; x = from[x]) path.push(x); return { log, path: path.reverse() }; }
    }
    return { log, path: null };
  };
  L.bfsDfs = g => {
    const F = film(), B = L.gridSearch(g, false), D = L.gridSearch(g, true), n = Math.max(B.log.length, D.log.length), at = (R, i) => R.log[Math.min(i, R.log.length - 1)], done = (R, i) => i >= R.log.length - 1;
    const add = (m, c, i, end) => F.add(m, c, { 'BFS: cells entered': Math.min(i + 1, B.log.length), 'DFS: cells entered': Math.min(i + 1, D.log.length) }, { b: Math.min(i + 1, B.log.length), d: Math.min(i + 1, D.log.length), end: !!end });
    add('Both searches look for the way from S to G. In each step, each one enters one new cell. The number is the length of the way to it.', 0, 0);
    for (let i = 1; i < n; i++) {
      const b = at(B, i), d = at(D, i), fin = R => R.path && done(R, i), now = R => R.log.length - 1 === i;
      const bs = now(B) && fin(B) ? `BFS reaches G with ${b.num} steps.` : done(B, i) && !now(B) ? '' : b.num > B.log[i - 1].num ? `BFS starts with distance ${b.num}: everything nearer is done.` : `BFS stays at distance ${b.num}.`;
      const ds = now(D) && fin(D) ? `DFS reaches G with ${d.num} steps.` : done(D, i) && !now(D) ? '' : d.back ? `DFS is stuck. It goes back to number ${d.src} and turns there.` : `DFS runs on from its newest cell, to number ${d.num}.`;
      add([bs, ds].filter(Boolean).join(' ') + (!bs ? ' BFS is finished.' : !ds ? ' DFS is finished.' : ''), (now(B) && fin(B)) || (now(D) && fin(D)) ? 7 : ds && d.back ? [5, 6, 8] : [5, 6], i);
    }
    const x = B.path && B.path.length - 1, y = D.path && D.path.length - 1;
    add(!B.path ? 'Both lists are empty, and nobody saw G. So there is no way. Here BFS and DFS are equally good.' : x === y ? `Both found a way with ${many(x, 'step')}. There is only one way here, so DFS could not take a longer one.` : `BFS found the shortest way: ${many(x, 'step')}. The way of DFS has ${y}. It is a way, but not the shortest one.`, B.path ? 7 : 1, n - 1, true);
    return F;
  };
  P.bfsdfs = {
    title: 'BFS against DFS on the same grid', intro: 'The two programs are equal, except for one line: BFS goes on from the oldest open cell, DFS from the newest one.', h: 196, w: 560, label: 'Grid',
    presets: { 'Open field': ['......', '.S....', '......', '....G.', '......'], 'With walls': ['S.....', '.###..', '...#..', '.#.#G.', '......'], 'Only one way': ['S#...#', '.#.#.#', '.#.#.#', '.#.#.#', '...#G#'], 'G is behind a wall (edge case)': ['S...#.', '....#G', '..###.', '..#...', '..#...'] },
    code: ['open = [start], number[start] = 0', 'while open:', '  BFS: cell = oldest in open', '  DFS: cell = newest in open', '  if cell has a new neighbour n:', '    number[n] = number[cell] + 1', '    add n to open', '    if n is the goal: stop', '  else: remove cell from open'],
    frames: L.bfsDfs,
    scene: (f, g) => {
      const z = 25, S = [];
      [['b', 'BFS', 0, L.gridSearch(g, false)], ['d', 'DFS', 166, L.gridSearch(g, true)]].forEach(([k, name, x0, R]) => {
        const n = f[k], seen = {}, last = R.log[n - 1], path = f.end && R.path ? R.path.map(String) : []; R.log.slice(0, n).forEach(e => { seen[e.cell] = e.num; });
        const ready = R.path && n === R.log.length;
        S.push(txt(k + 't', x0 + 77, 12, name, 'bold'), txt(k + 'x', x0 + 77, 178, ready ? `G reached: ${R.path.length - 1} steps` : n === R.log.length && f.end ? 'G not found' : `now at number ${last.num}`, 'small'));
        g.forEach((row, r) => [...row].forEach((ch, c) => {
          const s = seen[[r, c]], here = String(last.cell) === String([r, c]) && !f.end, goal = ch === 'G', start = ch === 'S';
          S.push(box(`${k}${r},${c}`, x0 + 2 + c * z + z / 2, 30 + r * z + z / 2, z - 2, z - 2, ch === '#' ? '' : start ? 'S' : goal ? 'G' : s === undefined ? '' : s, ch === '#' ? 'wall' : path.includes(String([r, c])) ? 'ok' : here ? goal ? 'ok' : 'at' : s !== undefined ? f.end ? 'seen' : 'in' : goal || start ? 'bold' : '', 4));
        }));
      });
      return S;
    }
  };
  V.bfsdfs = el => play(el, P.bfsdfs);

  // ---------- Dijkstra ----------
  L.dijkstra = (n, edges, start) => {
    const F = film(), N = i => String.fromCharCode(65 + i), dist = Array(n).fill(INF), from = Array(n).fill(null), heap = [], done = []; let id = 0; dist[start] = 0;
    const push = (d, a) => { heap.push({ d, a, id: id++ }); heap.sort((x, y) => x.d - y.d || x.a - y.a); };
    const add = (m, c, x) => F.add(m, c, { taken: x && x.at !== undefined ? `${N(x.at)}, ${x.d}` : '–', 'final nodes': `${done.length} of ${n}`, 'heap entries': heap.length }, { dist, from, heap, done, ...x });
    push(0, start); add(`Find the cheapest way from ${N(start)} to every node. ${N(start)} costs 0. All others are infinite: no way is known yet.`, 0);
    while (heap.length) {
      const { d, a } = heap.shift();
      if (d > dist[a]) { add(`Take ${N(a)} with ${d}. This entry is old: ${N(a)} is already final with ${dist[a]}. Skip it.`, 3, { at: a, d, old: true }); continue; }
      done.push(a); const E = edges.filter(e => e[0] === a);
      add(`${d === 0 && a === start ? `Take ${N(a)}. It is the start, so its cost 0 is final.` : `Take ${N(a)}, the nearest open node. Its cost ${d} is final, because every other way starts with a node that is at least as far.`}${E.length ? '' : ` No edge leaves ${N(a)}.`}`, 2, { at: a, d });
      E.forEach(e => {
        const [, b, w] = e, t = d + w, old = dist[b], better = t < old; if (better) { dist[b] = t; from[b] = a; push(t, b); }
        add(`Over ${N(a)}, node ${N(b)} costs ${d} + ${w} = ${t}. ${better ? old === INF ? 'This is the first way to it, so store it.' : `That is better than ${old}, so store it.` : `That is not better than ${old}, so nothing changes.`}`, better ? [5, 6, 7] : 5, { at: a, d, edge: edges.indexOf(e), to: b, better });
      });
    }
    const lost = dist.map((x, i) => x === INF ? N(i) : '').filter(Boolean);
    add(`The heap is empty, so every number is final.${lost.length ? ` No way leads to ${join(lost)}, so it stays infinite.` : ' The green arrows are the cheapest ways.'}`, 1, { end: true });
    return F;
  };
  const four = [[38, 92], [160, 34], [160, 150], [282, 92]];
  P.dijkstra = {
    title: 'Dijkstra: always take the nearest open node', intro: 'The number under each name is the cheapest cost so far. A node with a thick green border is final.', h: 262, label: 'Graph',
    presets: {
      'Four nodes, one old entry': { pos: four, edges: [[0, 1, 4], [0, 2, 1], [2, 1, 2], [2, 3, 7], [1, 3, 3]] },
      'Six nodes': { pos: [[34, 92], [118, 34], [118, 150], [204, 34], [204, 150], [286, 92]], edges: [[0, 1, 7], [0, 2, 2], [2, 1, 3], [1, 3, 1], [2, 4, 8], [3, 4, 2], [3, 5, 6], [4, 5, 1]] },
      'All edges cost 1': { pos: four, edges: [[0, 1, 1], [0, 2, 1], [1, 3, 1], [2, 3, 1]] },
      'No way to D (edge case)': { pos: four, edges: [[0, 1, 2], [0, 2, 5], [1, 2, 1], [3, 1, 4], [3, 2, 1]] }
    },
    code: ['heap = [(0, start)]', 'while heap:', '  d, a = take the smallest', '  if d > dist[a]: continue  # old', '  for b, cost in near[a]:', '    if d + cost < dist[b]:', '      dist[b] = d + cost', '      push (dist[b], b)'],
    frames: p => L.dijkstra(p.pos.length, p.edges, 0),
    scene: (f, { pos, edges }) => {
      const S = [], N = i => String.fromCharCode(65 + i);
      edges.forEach(([a, b, w], i) => { const tree = f.from[b] === a && f.done.includes(b); S.push(line('e' + i, ...pos[a], ...pos[b], { gap: 25, s: w, c: i === f.edge ? 'at' : tree ? 'ok' : f.end ? 'faint' : '' })); });
      pos.forEach(([x, y], i) => {
        const fin = f.done.includes(i), c = i === f.at && f.edge === undefined || i === f.to ? 'at' : fin ? 'ok' : f.dist[i] < INF ? 'in' : 'ghost';
        S.push(dot('n' + i, x, y, 23, '', c), txt('a' + i, x, y - 8, N(i), 'bold'), txt('d' + i, x, y + 9, show(f.dist[i]), 'small bold'));
      });
      const w = Math.min(52, 310 / Math.max(1, f.heap.length)), H = place(f.heap.length, w);
      S.push(txt('ht', 160, 204, 'Heap: open entries, smallest first', 'small'));
      f.heap.length ? f.heap.forEach((h, i) => S.push(box('h' + h.id, H(i), 236, w - 5, 30, `${N(h.a)} ${h.d}`, h.d > f.dist[h.a] ? 'dim' : i ? '' : 'in'))) : S.push(txt('he', 160, 236, 'empty', ''));
      return S;
    }
  };
  V.dijkstra = el => play(el, P.dijkstra);

  // ---------- Edit distance ----------
  L.editDistance = (a, b) => {
    const F = film(), m = a.length, n = b.length, dp = [...Array(m + 1)].map((_, i) => [...Array(n + 1)].map((_, j) => i ? j ? null : i : j)), from = {};
    const add = (t, c, x) => F.add(t, c, { 'letter of A': x && x.i ? a[x.i - 1] : '–', 'letter of B': x && x.j ? b[x.j - 1] : '–', 'this cell': x && x.i ? dp[x.i][x.j] : '–' }, { dp, ...x });
    add(!m ? `A is empty. Row 0 says it all: ${many(n, 'letter')} must be inserted.` : `Each cell is the cost to turn the first letters of A into the first letters of B. The borders are easy: only deletes, or only inserts.`, 0);
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
      const x = a[i - 1], y = b[j - 1], d = dp[i - 1][j - 1], u = dp[i - 1][j], l = dp[i][j - 1], low = Math.min(d, u, l);
      if (x === y) { dp[i][j] = d; from[[i, j]] = 'd'; add(`${x} and ${y} are equal, so this letter costs nothing. Take the diagonal: ${d}.`, 3, { i, j, src: [[i - 1, j - 1]] }); continue; }
      const k = low === d ? 'd' : low === u ? 'u' : 'l'; from[[i, j]] = k; dp[i][j] = low + 1;
      add(`${x} and ${y} are different. The cheapest neighbour is ${{ d: 'the diagonal', u: 'above', l: 'on the left' }[k]}, so ${{ d: `replace ${x} by ${y}`, u: `delete ${x}`, l: `insert ${y}` }[k]}: 1 + ${low} = ${low + 1}.`, [5, 6, 7, 8].filter(c => c === 5 || c === { d: 6, u: 7, l: 8 }[k]), { i, j, src: [[i - 1, j - 1], [i - 1, j], [i, j - 1]], pick: { d: 0, u: 1, l: 2 }[k] });
    }
    const path = [], ops = []; let i = m, j = n;
    while (i || j) { path.push([i, j]); const k = !i ? 'l' : !j ? 'u' : from[[i, j]]; if (k === 'd') { if (a[i - 1] !== b[j - 1]) ops.push(`replace ${a[i - 1]} by ${b[j - 1]}`); i--; j--; } else if (k === 'u') ops.push(`delete ${a[--i]}`); else ops.push(`insert ${b[--j]}`); }
    path.push([0, 0]); ops.reverse();
    add(`The last cell is the answer: ${dp[m][n]}. ${ops.length ? `The green way shows the steps: ${ops.join(', ')}.` : 'The words are equal, so every step is free.'}`, 9, { path, ops });
    return F;
  };
  P.editdistance = {
    title: 'Edit distance: fill the table', intro: 'A is on the left, B is on top. Each new cell looks at only three neighbours.', h: 246, w: 440, label: 'Words',
    presets: { 'horse to ros': ['horse', 'ros'], 'cat to cart: one insert': ['cat', 'cart'], 'same to same': ['same', 'same'], 'Empty word to abc (edge case)': ['', 'abc'] },
    code: ['row 0 and column 0 = 0, 1, 2 ...', 'for each row i and column j:', '  if the letters are equal:', '    cell = diagonal', '  else:', '    cell = 1 + smallest of', '      diagonal   # replace', '      above      # delete', '      left       # insert', 'return the last cell'],
    frames: p => L.editDistance(...p),
    scene: (f, [a, b]) => {
      const w = Math.min(54, 310 / (b.length + 2)), h = 34, x0 = 160 - (b.length + 2) * w / 2, X = j => x0 + (j + 1.5) * w, Y = i => 17 + (i + 1) * h, S = [], on = (q, i, j) => (q || []).findIndex(p => p[0] === i && p[1] === j);
      for (let j = 0; j <= b.length; j++) S.push(txt('b' + j, X(j), 17, j ? b[j - 1] : '“”', j && j === f.j ? 'bold acc' : 'bold mute'));
      for (let i = 0; i <= a.length; i++) {
        S.push(txt('a' + i, X(-1), Y(i), i ? a[i - 1] : '“”', i && i === f.i ? 'bold acc' : 'bold mute'));
        for (let j = 0; j <= b.length; j++) {
          const v = f.dp[i][j], s = on(f.src, i, j), here = f.i === i && f.j === j;
          S.push(box(`${i},${j}`, X(j), Y(i), w - 4, h - 4, v === null ? '' : v, on(f.path, i, j) >= 0 ? 'ok' : here ? 'at' : s >= 0 ? s === (f.pick || 0) ? 'in thick' : 'in' : v === null ? 'ghost' : '', 6));
        }
      }
      if (f.src) { const [p, q] = f.src[f.pick || 0]; S.push(line(`go${f.i},${f.j}`, X(q), Y(p), X(f.j), Y(f.i), { gap: p === f.i ? 13 : 10, c: 'at' })); }
      return S;
    }
  };
  V.editdistance = el => play(el, P.editdistance);

  // ---------- Merge intervals ----------
  L.mergeIntervals = input => {
    const F = film(), a = input.map((x, id) => [...x, id]), out = []; let cur = null; const T = x => `${x[0]} to ${x[1]}`;
    const add = (m, c, x) => F.add(m, c, { start: cur ? cur[0] : '–', end: cur ? cur[1] : '–', 'last end': out.length ? out[out.length - 1][1] : '–', results: out.length }, { order: a.map(q => q[2]), out, cur: cur && cur[2], ...x });
    add(a.length > 1 ? 'The intervals arrive in any order. To find overlaps we would have to compare every pair.' : 'There is only one interval.', 0, { first: true });
    a.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    add(a.length > 1 ? 'Sort by start. Now an interval can only touch the last result, never an older one.' : 'Sorting changes nothing.', 0);
    a.forEach((x, i) => {
      cur = x; const last = out[out.length - 1];
      if (!last) { out.push([x[0], x[1]]); add(`The result is empty, so ${T(x)} goes in as it is.`, 5, { done: i }); return; }
      if (x[0] <= last[1]) {
        const e = last[1]; add(`${T(x)} starts at ${x[0]}. The last result ends at ${e}, ${x[0] === e ? 'at the same point, and touching counts' : 'which is later'}. So they overlap.`, 2, { done: i - 1, cmp: true });
        last[1] = Math.max(e, x[1]); add(`Join them and keep the larger end: max(${e}, ${x[1]}) = ${last[1]}. ${x[1] <= e ? 'The new one lies inside, so nothing changes.' : 'The result grows to the right.'}`, 3, { done: i });
      } else { add(`${T(x)} starts at ${x[0]}, after the last end ${last[1]}. There is a gap.`, 2, { done: i - 1, cmp: true, gap: true }); out.push([x[0], x[1]]); add(`So ${T(x)} begins a new result. Older results can never change again.`, 5, { done: i }); }
    });
    cur = null; add(`Done: ${join(out.map(T))}. Sorting costs O(n log n), and the walk after it only O(n).`, 6, { done: a.length, end: true });
    return F;
  };
  P.mergeintervals = {
    title: 'Merge intervals: sort by start, then look only at the last one', intro: 'The upper bars are the input. The lowest line is the result. The dashed line is the last end.', h: 246, label: 'Intervals',
    presets: { 'Overlaps, and two that touch': [[12, 15], [1, 10], [15, 18], [2, 3]], 'One long booking with short ones inside': [[10, 11], [9, 17], [14, 15], [16, 19]], 'No overlap': [[8, 10], [1, 4], [13, 17]], 'One interval (edge case)': [[5, 9]] },
    code: ['sort the intervals by start', 'for start, end in intervals:', '  if start <= out[-1].end:', '    out[-1].end = max(that, end)', '  else:', '    out.append([start, end])', 'return out'],
    frames: L.mergeIntervals,
    scene: (f, a) => {
      const S = [], X = t => 12 + t * 14.8, bar = (k, [s, e], y, c) => S.push(box(k, (X(s) + X(e)) / 2, y, X(e) - X(s), 24, '', c, 6), txt(k + 't', e - s > 3 ? (X(s) + X(e)) / 2 : X(e) < 262 ? X(e) + 26 : X(s) - 26, y, `${s}–${e}`, 'small bold'));
      for (let t = 0; t <= 20; t += 5) S.push(line('g' + t, X(t), 8, X(t), 214, { head: false, c: 'faint thin' }), txt('x' + t, X(t), 230, t, 'small mute'));
      a.forEach((x, id) => { const p = f.order.indexOf(id); bar('i' + id, x, 24 + p * 32, id === f.cur ? 'at' : f.done >= p ? 'dim' : ''); });
      S.push(box('sep', 160, 158, 312, 2, '', 'line', 1), txt('rt', 26, 172, 'result', 'small'));
      f.out.forEach((x, i) => bar('o' + i, x, 196, f.end ? 'ok' : i === f.out.length - 1 ? 'in' : ''));
      if (f.out.length && !f.end) { const e = X(f.out[f.out.length - 1][1]); S.push(line('last' + e, e, 12, e, 210, { head: false, c: 'at dashed thin' })); }
      return S;
    }
  };
  V.mergeintervals = el => play(el, P.mergeintervals);
})();
