// Interactive visuals. A lesson shows one with a fenced block: ```viz name
// Each "V.name = " below becomes available to tools/build.js. Pure maths lives in L so it can be tested.
(function () {
  const V = {}, L = {};
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const q = (el, s) => el.querySelector(s), all = (el, s) => [...el.querySelectorAll(s)];
  const slider = (id, label, min, max, val, step) => `<label>${label} <output data-for="${id}"></output><input type="range" data-id="${id}" min="${min}" max="${max}" value="${val}" step="${step || 1}"></label>`;
  // Draws once and again on every input; get('id') reads a control.
  function live(el, draw) {
    const get = id => { const c = q(el, `[data-id="${id}"]`); return c.type === 'checkbox' ? c.checked : c.type === 'range' ? +c.value : c.value; };
    const run = () => { draw(get, (id, t) => { q(el, `[data-for="${id}"]`).textContent = t; }); };
    el.addEventListener('input', run); run();
  }
  const cells = (a, on) => `<div class="vc">${a.map((x, i) => `<span class="${on && on(x, i) || ''}">${esc(x)}</span>`).join('')}</div>`;

  L.subnet = (ip, p) => {
    const o = ip.trim().split('.'); if (o.length !== 4 || o.some(x => !/^\d{1,3}$/.test(x) || +x > 255)) return null;
    const n = o.reduce((a, x) => a * 256 + +x, 0), size = 2 ** (32 - p), net = Math.floor(n / size) * size, last = net + size - 1;
    const f = x => [24, 16, 8, 0].map(s => Math.floor(x / 2 ** s) % 256).join('.');
    return { bits: n.toString(2).padStart(32, '0'), mask: f(2 ** 32 - size), net: f(net), last: f(last), first: p > 30 ? f(net) : f(net + 1), end: p > 30 ? f(last) : f(last - 1), size, hosts: p > 30 ? size : size - 2 };
  };
  V.subnet = el => {
    el.innerHTML = `<h4>Subnet calculator</h4><div class="vf"><label>IP address <input type="text" data-id="ip" value="192.168.5.100" inputmode="decimal"></label>${slider('p', 'Prefix', 1, 32, 28)}</div><div class="out"></div>`;
    live(el, (g, t) => {
      const p = g('p'), r = L.subnet(g('ip'), p); t('p', '/' + p);
      q(el, '.out').innerHTML = !r ? '<p class="bad">Enter four numbers from 0 to 255, such as 10.0.1.5.</p>' :
        `<div class="bits">${[0, 8, 16, 24].map(s => `<span>${[...r.bits.slice(s, s + 8)].map((b, i) => `<i class="${s + i < p ? 'on' : ''}">${b}</i>`).join('')}</span>`).join('')}</div><p>Coloured bits are the network part. The rest are host bits.</p>
        <dl><dt>Mask</dt><dd>${r.mask}</dd><dt>Network</dt><dd>${r.net}</dd><dt>${p > 30 ? 'Last address' : 'Broadcast'}</dt><dd>${r.last}</dd><dt>Usable range</dt><dd>${r.first} to ${r.end}</dd><dt>Usable hosts</dt><dd>${r.hosts.toLocaleString('en')}</dd></dl>`;
    });
  };

  V.dns = el => {
    const A = ['App', 'Resolver', 'Root', '.com TLD', 'Authoritative'];
    const S = [[0, 1, 'Where is www.example.com?'], [1, 2, 'Where is www.example.com?'], [2, 1, 'I do not know. Ask the .com servers.'], [1, 3, 'Where is www.example.com?'], [3, 1, 'I do not know. Ask ns1.example.com.'], [1, 4, 'Where is www.example.com?'], [4, 1, '203.0.113.10, valid for 300 seconds.'], [1, 0, '203.0.113.10. I will also keep a copy.']];
    let i = -1, cached = false, steps = S;
    const draw = () => {
      const s = steps[i], done = i === steps.length - 1;
      el.innerHTML = `<h4>DNS lookup, one message at a time</h4>${cells(A, (x, n) => s ? (n === s[0] ? 'on' : n === s[1] ? 'to' : '') : '')}
        <p role="status">${s ? `<strong>${A[s[0]]} to ${A[s[1]]}:</strong> ${s[2]}` : 'Nothing is cached yet. Start the lookup.'}</p><p>${i < 0 ? '' : `Message ${i + 1} of ${steps.length}.`}${done ? (steps === S ? ' The full lookup needed 8 messages.' : ' The cache saved 6 messages.') : ''}</p>
        <div class="act"><button type="button" class="primary" data-n>${i < 0 ? 'Start' : done ? 'Look up again' : 'Next message'}</button><button type="button" data-r>Clear the cache</button></div>`;
      q(el, '[data-n]').onclick = () => { if (done) { cached = true; steps = [S[0], [1, 0, '203.0.113.10, straight from my cache.']]; i = 0; } else i++; draw(); q(el, '[data-n]').focus(); };
      q(el, '[data-r]').onclick = () => { cached = false; steps = S; i = -1; draw(); q(el, '[data-r]').focus(); };
    };
    draw();
  };

  L.cwnd = (loss, kind, ss, n) => { const o = []; let w = 1; for (let r = 1; r <= n; r++) { o.push({ w, ss }); if (r === loss) { ss = Math.max(2, Math.floor(w / 2)); w = kind === 'timeout' ? 1 : ss; } else w = w < ss ? Math.min(ss, w * 2) : w + 1; } return o; };
  V.cwnd = el => {
    el.innerHTML = `<h4>Congestion window over time</h4><div class="vf">${slider('loss', 'Loss in round', 1, 18, 8)}${slider('ss', 'Slow start threshold', 4, 32, 16)}<label>Loss found by <select data-id="k"><option value="dup">3 duplicate ACKs</option><option value="timeout">Timeout</option></select></label></div><div class="cols"></div><p class="out"></p>`;
    live(el, (g, t) => {
      const r = L.cwnd(g('loss'), g('k'), g('ss'), 18), m = Math.max(...r.map(x => x.w)); t('loss', g('loss')); t('ss', g('ss'));
      q(el, '.cols').innerHTML = r.map((x, i) => `<span class="${i + 1 === g('loss') ? 'no' : ''}"><em>${x.w}</em><i style="height:${x.w / m * 120}px"></i>${i + 1}</span>`).join('');
      q(el, '.out').textContent = `Bars show segments sent per round trip (1 to 18). The window doubles up to the threshold, then grows by 1. ${g('k') === 'timeout' ? 'After a timeout it starts again from 1.' : 'After 3 duplicate ACKs it is cut to half.'} This is a simplified Reno model that starts at 1; real systems start near 10 and often use CUBIC.`;
    });
  };

  L.pow = (b, e, m) => { let r = 1; for (let i = 0; i < e; i++) r = r * b % m; return r; };
  V.dh = el => {
    el.innerHTML = `<h4>Diffie-Hellman with small numbers</h4><p>Public: p = 23 and g = 5. Everybody may know these.</p><div class="vf">${slider('a', "Asha's secret a", 1, 21, 6)}${slider('b', "Ben's secret b", 1, 21, 15)}</div><div class="out"></div>`;
    live(el, (g, t) => {
      const a = g('a'), b = g('b'), A = L.pow(5, a, 23), B = L.pow(5, b, 23); t('a', a); t('b', b);
      q(el, '.out').innerHTML = `<dl><dt>Asha sends</dt><dd>5<sup>${a}</sup> mod 23 = <strong>${A}</strong></dd><dt>Ben sends</dt><dd>5<sup>${b}</sup> mod 23 = <strong>${B}</strong></dd><dt>Asha computes</dt><dd>${B}<sup>${a}</sup> mod 23 = <strong>${L.pow(B, a, 23)}</strong></dd><dt>Ben computes</dt><dd>${A}<sup>${b}</sup> mod 23 = <strong>${L.pow(A, b, 23)}</strong></dd></dl><p>Both get the same key. A listener sees only 23, 5, ${A} and ${B}. Real keys use huge numbers, so finding a or b is not practical.</p>`;
    });
  };

  V.chmod = el => {
    const W = ['Owner', 'Group', 'Others'], P = ['read (4)', 'write (2)', 'execute (1)'], on = [1, 1, 0, 1, 0, 0, 0, 0, 0];
    el.innerHTML = `<h4>Permission builder</h4><div class="tw"><table><thead><tr><th></th>${P.map(p => `<th>${p}</th>`).join('')}<th>Sum</th></tr></thead><tbody>${W.map((w, i) => `<tr><td>${w}</td>${P.map((p, j) => `<td><input type="checkbox" data-id="${i * 3 + j}" aria-label="${w} ${p}"${on[i * 3 + j] ? ' checked' : ''}></td>`).join('')}<td><strong data-s="${i}"></strong></td></tr>`).join('')}</tbody></table></div><p class="out"></p>`;
    live(el, g => {
      const b = [...Array(9).keys()].map(i => g(i)), d = [0, 1, 2].map(i => b[i * 3] * 4 + b[i * 3 + 1] * 2 + b[i * 3 + 2] * 1);
      d.forEach((x, i) => { q(el, `[data-s="${i}"]`).textContent = x; });
      q(el, '.out').innerHTML = `<code>-${b.map((x, i) => x ? 'rwx'[i % 3] : '-').join('')}</code> <code>chmod ${d.join('')} file</code>`;
    });
  };

  L.C = [[1, 'Asha'], [2, 'Ravi'], [3, 'Meera']]; L.O = [[10, 1], [11, 1], [12, 2], [13, 9]];
  L.join = k => {
    const r = [];
    if (k === 'CROSS') { for (const c of L.C) for (const o of L.O) r.push([...c, ...o]); return r; }
    for (const c of L.C) { const m = L.O.filter(o => o[1] === c[0]); m.forEach(o => r.push([...c, ...o])); if (!m.length && (k === 'LEFT' || k === 'FULL')) r.push([...c, null, null]); }
    if (k === 'RIGHT' || k === 'FULL') L.O.filter(o => !L.C.some(c => c[0] === o[1])).forEach(o => r.push([null, null, ...o]));
    return r;
  };
  V.joins = el => {
    const T = (h, r, f) => `<table><thead><tr>${h.map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody>${r.map(x => `<tr class="${f ? f(x) : ''}">${x.map(c => `<td>${c === null ? '<em>NULL</em>' : c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    const why = { INNER: 'Only rows with a match on both sides.', LEFT: 'All customers. Meera has no order, so she gets NULLs.', RIGHT: 'All orders. Order 13 has no known customer, so it gets NULLs.', FULL: 'Everything from both sides, with NULLs where there is no match.', CROSS: 'Every customer with every order: 3 × 4 = 12 rows. There is no ON condition.' };
    el.innerHTML = `<h4>See what each join returns</h4><div class="vf"><label>Join type <select data-id="k">${Object.keys(why).map(k => `<option>${k}</option>`).join('')}</select></label></div><div class="two"><div><p>customers c</p>${T(['id', 'name'], L.C)}</div><div><p>orders o</p>${T(['id', 'customer_id'], L.O)}</div></div><div class="out" role="status"></div>`;
    live(el, g => { const k = g('k'), r = L.join(k); q(el, '.out').innerHTML = `<p><code>FROM customers c ${k === 'FULL' ? 'FULL OUTER' : k} JOIN orders o${k === 'CROSS' ? '' : ' ON o.customer_id = c.id'}</code></p><p>${why[k]} <strong>${r.length} rows.</strong></p><div class="tw">${T(['c.id', 'c.name', 'o.id', 'o.customer_id'], r, x => x.includes(null) ? 'nul' : '')}</div>`; });
  };

  L.tree = { keys: [40, 70], kids: [{ keys: [15, 28], kids: [[3, 8, 12], [15, 19, 24], [28, 31, 36]] }, { keys: [50, 61], kids: [[40, 44, 47], [50, 55, 58], [61, 64, 67]] }, { keys: [82, 91], kids: [[70, 74, 79], [82, 85, 88], [91, 95, 99]] }] };
  L.find = k => { const pick = n => n.keys.filter(x => k >= x).length; const a = pick(L.tree), b = pick(L.tree.kids[a]); return { a, b, hit: L.tree.kids[a].kids[b].includes(k) }; };
  V.btree = el => {
    el.innerHTML = `<h4>Search a small B+ tree</h4><div class="vf">${slider('k', 'Find key', 1, 100, 55)}</div><div class="scroll"><div class="bt"></div></div><p class="out" role="status"></p>`;
    live(el, (g, t) => {
      const k = g('k'), r = L.find(k); t('k', k);
      q(el, '.bt').innerHTML = `<div class="on">${L.tree.keys.join(' | ')}</div><section>${L.tree.kids.map((n, i) => `<div class="${i === r.a ? 'on' : ''}">${n.keys.join(' | ')}</div>`).join('')}</section><section class="leaf">${L.tree.kids.map((n, i) => n.kids.map((l, j) => `<div class="${i === r.a && j === r.b ? 'on' : ''}">${l.map(x => x === k ? `<b>${x}</b>` : x).join(' ')}</div>`).join('')).join('')}</section>`;
      q(el, '.out').textContent = `3 pages read: the root, one inner page and one leaf. Key ${k} is ${r.hit ? 'found' : 'not in the index'}. A full scan would read all 9 leaves. Leaves are linked, so a range query continues to the right.`;
    });
  };

  L.take = (b, now, cap, rate) => { const t = Math.min(cap, b.t + (now - b.at) / 1000 * rate); return t >= 1 ? { ok: true, t: t - 1, at: now } : { ok: false, t, at: now, wait: (1 - t) / rate }; };
  V.bucket = el => {
    const cap = 5, rate = .5; let b = { t: cap, at: Date.now() }, log = [];
    el.innerHTML = `<h4>Token bucket</h4><p>The bucket holds 5 tokens and gains one every 2 seconds. Send a burst, then wait.</p><div class="vc tok"></div><p class="lvl"></p><div class="act"><button type="button" class="primary" data-one>Send 1 request</button><button type="button" data-six>Send 6 at once</button></div><ol class="log" role="status"></ol>`;
    const level = () => Math.min(cap, b.t + (Date.now() - b.at) / 1000 * rate);
    const draw = () => { const t = level(); q(el, '.tok').innerHTML = [...Array(cap)].map((_, i) => `<span class="${i < Math.floor(t + 1e-9) ? 'on' : ''}">${i + 1}</span>`).join(''); q(el, '.lvl').textContent = `${t.toFixed(1)} tokens`; };
    const send = n => { for (let i = 0; i < n; i++) { b = L.take(b, Date.now(), cap, rate); log.unshift(b.ok ? '<li><strong class="good">200</strong> allowed</li>' : `<li><strong class="bad">429</strong> rejected, Retry-After ${Math.ceil(b.wait)} s</li>`); } log = log.slice(0, 6); q(el, '.log').innerHTML = log.join(''); draw(); };
    q(el, '[data-one]').onclick = () => send(1); q(el, '[data-six]').onclick = () => send(6);
    draw(); const id = setInterval(() => { if (!el.isConnected) return clearInterval(id); draw(); }, 250);
  };

  L.breaker = (s, e) => {
    if (e === 'wait') return s.st === 'Open' ? { st: 'Half-open', f: 0, m: '30 seconds passed. The next call is a test.' } : { ...s, m: 'Time passes. Nothing changes in this state.' };
    if (s.st === 'Open') return { ...s, m: 'Rejected at once. The payment service was not called.' };
    if (e === 'ok') return { st: 'Closed', f: 0, m: s.st === 'Half-open' ? 'The test worked, so the breaker closes.' : 'The call worked. The failure count is 0.' };
    if (s.st === 'Half-open') return { st: 'Open', f: 0, m: 'The test failed, so the breaker opens again.' };
    return s.f + 1 >= 3 ? { st: 'Open', f: 0, m: 'Third failure in a row. The breaker opens.' } : { st: 'Closed', f: s.f + 1, m: `The call failed. ${s.f + 1} of 3 failures.` };
  };
  V.breaker = el => {
    let s = { st: 'Closed', f: 0, m: 'Calls pass through. Make some calls fail.' };
    const B = [['ok', 'Call, service healthy'], ['fail', 'Call, service failing'], ['wait', 'Wait 30 s']];
    el.innerHTML = `<h4>Drive a circuit breaker</h4><div class="st"></div><p class="out" role="status"></p><div class="act">${B.map(([k, l]) => `<button type="button" data-e="${k}">${l}</button>`).join('')}</div>`;
    const draw = () => { q(el, '.st').innerHTML = cells(['Closed', 'Open', 'Half-open'], x => x === s.st ? (x === 'Open' ? 'no' : 'on') : ''); q(el, '.out').textContent = s.m; };
    all(el, '[data-e]').forEach(b => { b.onclick = () => { s = L.breaker(s, b.dataset.e); draw(); }; }); draw();
  };

  L.assign = (p, c) => { const o = [...Array(c)].map(() => []); for (let i = 0; i < p; i++) o[i % c].push('P' + i); return o; };
  V.kafka = el => {
    el.innerHTML = `<h4>Partitions and consumers in one group</h4><div class="vf">${slider('p', 'Partitions', 1, 8, 4)}${slider('c', 'Consumers', 1, 8, 3)}</div><div class="rowsv"></div><p class="out" role="status"></p>`;
    live(el, (g, t) => {
      const p = g('p'), c = g('c'), r = L.assign(p, c), idle = r.filter(x => !x.length).length; t('p', p); t('c', c);
      q(el, '.rowsv').innerHTML = r.map((x, i) => `<strong>Consumer ${i + 1}</strong>${x.length ? cells(x, () => 'on') : '<span>idle</span>'}`).join('');
      q(el, '.out').textContent = idle ? `${idle} of ${c} consumers have nothing to do. Add partitions, not consumers.` : p % c ? 'Some consumers have more partitions than others, so the load is uneven.' : 'Every consumer has the same number of partitions.';
    });
  };

  L.hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 16; h = Math.imul(h, 2246822507); h ^= h >>> 13; h = Math.imul(h, 3266489909); return (h ^ h >>> 16) >>> 0; };
  L.ring = (n, v) => { const o = []; for (let s = 0; s < n; s++) for (let i = 0; i < v; i++) o.push([L.hash(`server-${s}#${i}`), s]); return o.sort((a, b) => a[0] - b[0]); };
  L.owner = (r, h) => (r.find(x => x[0] >= h) || r[0])[1];
  L.KEYS = [...Array(2000).keys()].map(i => L.hash('key-' + i));
  L.moved = (a, b, v) => { const x = L.ring(a, v), y = L.ring(b, v); return { ring: L.KEYS.filter(k => L.owner(x, k) !== L.owner(y, k)).length / 2000, mod: L.KEYS.filter(k => k % a !== k % b).length / 2000 }; };
  V.ring = el => {
    let n = 4, was = null; const v = 40;
    const draw = () => {
      const r = L.ring(n, v), cnt = [...Array(n)].map((_, s) => L.KEYS.filter(k => L.owner(r, k) === s).length), m = was && L.moved(was, n, v);
      const pt = (h, d) => { const a = h / 2 ** 32 * 2 * Math.PI - Math.PI / 2; return [110 + d * Math.cos(a), 110 + d * Math.sin(a)]; };
      const arcs = r.map((x, i) => { const s = i ? r[i - 1][0] : r[r.length - 1][0] - 2 ** 32, [x1, y1] = pt(s, 88), [x2, y2] = pt(x[0], 88); return `<path class="s${x[1]}" d="M${x1.toFixed(1)} ${y1.toFixed(1)}A88 88 0 ${x[0] - s > 2 ** 31 ? 1 : 0} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}"/>`; }).join('');
      el.innerHTML = `<h4>Consistent hashing</h4><div class="ringv"><svg viewBox="0 0 220 220" width="220" role="img" aria-label="Hash ring divided between ${n} servers">${arcs}<text x="110" y="107">${n} servers</text><text x="110" y="126">2,000 keys</text></svg><div><div class="bars">${cnt.map((c, s) => `<span>Server ${s + 1}</span><i><b class="s${s}" style="width:${c / Math.max(...cnt) * 100}%"></b></i><em>${c} keys</em>`).join('')}</div></div></div>
        <p role="status">${m ? `Going from ${was} to ${n} servers moved <strong>${Math.round(m.ring * 100)}%</strong> of the keys. With <code>hash % N</code> it would have moved <strong>${Math.round(m.mod * 100)}%</strong>.` : 'Add or remove a server and see how many keys must move.'}</p>
        <div class="act"><button type="button" class="primary" data-a${n > 5 ? ' disabled' : ''}>Add a server</button><button type="button" data-d${n < 3 ? ' disabled' : ''}>Remove a server</button></div><p>Each server has ${v} virtual nodes, so it owns many small arcs.</p>`;
      const go = (d, s) => { was = n; n += d; draw(); const b = q(el, s); if (!b.disabled) b.focus(); };
      q(el, '[data-a]').onclick = () => go(1, '[data-a]'); q(el, '[data-d]').onclick = () => go(-1, '[data-d]');
    };
    draw();
  };

  L.lru = (l, op, k, cap) => {
    const has = l.includes(k), rest = l.filter(x => x !== k);
    if (op === 'get') return has ? { l: [k, ...rest], m: `get(${k}): found. ${k} moves to the front.` } : { l, m: `get(${k}): not found. Nothing changes.` };
    if (!has && l.length >= cap) return { l: [k, ...l.slice(0, -1)], m: `put(${k}): the cache is full, so ${l[l.length - 1]} (least recently used) is removed.` };
    return { l: [k, ...rest], m: `put(${k}): ${has ? 'updated and moved to the front.' : 'added at the front.'}` };
  };
  V.lru = el => {
    let l = ['C', 'B', 'A'], m = 'Capacity is 3. The left end was used most recently.';
    el.innerHTML = `<h4>LRU cache</h4><div class="st"></div><p class="out" role="status"></p><div class="vf"><label>Key <select data-id="k">${[...'ABCDEF'].map(x => `<option>${x}</option>`).join('')}</select></label></div><div class="act"><button type="button" class="primary" data-o="get">get(key)</button><button type="button" class="primary" data-o="put">put(key)</button></div>`;
    const draw = () => { q(el, '.st').innerHTML = `<p>Most recent</p>${cells(l, (x, i) => i === l.length - 1 ? 'to' : i === 0 ? 'on' : '')}<p>Next to be removed: ${l[l.length - 1]}</p>`; q(el, '.out').textContent = m; };
    all(el, '[data-o]').forEach(b => { b.onclick = () => { const r = L.lru(l, b.dataset.o, q(el, 'select').value, 3); l = r.l; m = r.m; draw(); }; }); draw();
  };

  L.sample = (z, T, p) => {
    const m = Math.max(...z), e = z.map(x => Math.exp((x - m) / T)), s = e.reduce((a, b) => a + b, 0), pr = e.map(x => x / s); let c = 0;
    const keep = pr.map(x => { const k = c < p - 1e-9; c += x; return k; }), t = pr.reduce((a, x, i) => a + (keep[i] ? x : 0), 0);
    return pr.map((x, i) => ({ p: x, f: keep[i] ? x / t : 0 }));
  };
  V.sampling = el => {
    const W = ['sunny', 'warm', 'cloudy', 'rainy', 'purple'], Z = [3, 2.3, 1.6, .9, -1];
    el.innerHTML = `<h4>Temperature and top-p</h4><p>Example scores for the next word after “Today the weather is”.</p><div class="vf">${slider('t', 'Temperature', .1, 2, 1, .1)}${slider('p', 'Top-p', .1, 1, 1, .05)}</div><div class="bars"></div><p class="out"></p>`;
    live(el, (g, t) => {
      const r = L.sample(Z, g('t'), g('p')), n = r.filter(x => x.f).length; t('t', g('t').toFixed(1)); t('p', g('p').toFixed(2));
      q(el, '.bars').innerHTML = r.map((x, i) => `<span>${W[i]}</span><i><b style="width:${x.f * 100}%"></b></i><em>${x.f ? (x.f * 100).toFixed(1) + '%' : 'removed'}</em>`).join('');
      q(el, '.out').textContent = `${n} of 5 words can be picked. Low temperature favours the top word. Low top-p removes the unlikely tail, then the rest is rescaled to 100%.`;
    });
  };

  L.mem = (b, bits) => b * bits / 8;
  V.memory = el => {
    el.innerHTML = `<h4>Will the model fit?</h4><div class="vf">${slider('b', 'Parameters', 1, 70, 8)}<label>Bits per weight <select data-id="q"><option>16</option><option>8</option><option selected>4</option></select></label><label>Your GPU or RAM <select data-id="r">${[8, 16, 24, 48].map(x => `<option value="${x}"${x === 8 ? ' selected' : ''}>${x} GB</option>`).join('')}</select></label></div><div class="bars"></div><p class="out" role="status"></p>`;
    live(el, (g, t) => {
      const b = g('b'), w = L.mem(b, +g('q')), need = w * 1.2, r = +g('r'), m = Math.max(need, r); t('b', b + ' billion');
      q(el, '.bars').innerHTML = [['Weights', w], ['With 20% extra', need], ['Available', r]].map(([n, x]) => `<span>${n}</span><i><b style="width:${x / m * 100}%"></b></i><em>${x.toFixed(1)} GB</em>`).join('');
      q(el, '.out').innerHTML = `<strong class="${need <= r ? 'good' : 'bad'}">${need <= r ? 'It should fit.' : 'It does not fit fully.'}</strong> ${b} billion × ${g('q')} bits ÷ 8 = ${w.toFixed(1)} GB. The 20% extra is only a rough allowance. Long contexts need more.`;
    });
  };

  // see(type, reader, target): may token "reader" use token "target"? Encoder-decoder: first S tokens are the source.
  L.see = (type, r, c, S) => type === 'enc' ? true : type === 'dec' ? c <= r : r < S ? c < S : c < S || c <= r;
  V.mask = el => {
    const W = { enc: ['The', 'cat', 'sat', 'down'], dec: ['The', 'cat', 'sat', 'down'], both: ['Le', 'chat', 'dort', '<start>', 'The', 'cat'] }, S = 3;
    const N = { enc: 'Encoder (BERT type). Every word sees the whole sentence, before and after it. Good for understanding: classify, search, tag.', dec: 'Decoder (GPT type). A word sees only itself and the words before it, so the model can learn to predict the next one. Good for generating.', both: 'Encoder-decoder (T5 type). The source words see each other. Each output word sees all source words (cross-attention) and the output so far. Good for translation and speech to text.' };
    el.innerHTML = `<h4>Which words can each word see?</h4><div class="vf"><label>Model type <select data-id="m"><option value="enc">Encoder</option><option value="dec">Decoder</option><option value="both">Encoder-decoder</option></select></label></div><div class="tw"></div><p class="out" role="status"></p>`;
    live(el, g => {
      const m = g('m'), w = W[m];
      q(el, '.tw').innerHTML = `<table class="mask"><tr><th>Word reads from</th>${w.map(x => `<th>${esc(x)}</th>`).join('')}</tr>${w.map((x, r) => `<tr><th>${esc(x)}</th>${w.map((_, c) => { const y = L.see(m, r, c, S); return `<td class="${y ? 'on' : ''}">${y ? 'yes' : 'no'}</td>`; }).join('')}</tr>`).join('')}</table>`;
      q(el, '.out').textContent = N[m];
    });
  };

  // Each request needs "len" steps. Static: the next group waits for the slowest. Continuous: a free slot takes the next request at once.
  L.batch = (len, slots, cont) => {
    const rows = Array.from({ length: slots }, () => []), end = [];
    if (cont) len.forEach((n, i) => { const s = rows.reduce((b, r, k) => r.length < rows[b].length ? k : b, 0); for (let k = 0; k < n; k++) rows[s].push(i); end[i] = rows[s].length; });
    else for (let i = 0, t = 0; i < len.length; i += slots) { const g = len.slice(i, i + slots), m = Math.max(...g); rows.forEach((r, s) => { for (let k = 0; k < m; k++) r.push(k < g[s] ? i + s : -1); if (s < g.length) end[i + s] = t + g[s]; }); t += m; }
    const total = Math.max(...rows.map(r => r.length)); rows.forEach(r => { while (r.length < total) r.push(-1); });
    return { rows, total, end, busy: len.reduce((a, b) => a + b, 0) / (slots * total) };
  };
  V.batch = el => {
    const len = [9, 2, 3, 4, 2, 7, 3, 2], N = 'ABCDEFGH';
    el.innerHTML = `<h4>Static or continuous batching?</h4><p>Eight requests wait, A to H. They need ${len.join(', ')} tokens. Each column is one step, and each row is one place in the batch.</p><div class="vf"><label>Method <select data-id="m"><option value="0">Static</option><option value="1">Continuous</option></select></label>${slider('s', 'Places in the batch', 2, 4, 3)}</div><div class="slots"></div><p class="out" role="status"></p>`;
    live(el, (g, t) => {
      const s = g('s'), r = L.batch(len, s, g('m') === '1'); t('s', s);
      q(el, '.slots').innerHTML = r.rows.map(x => `<div>${x.map(i => `<span class="${i < 0 ? 'idle' : i % 2 ? 'odd' : 'on'}">${i < 0 ? '' : N[i]}</span>`).join('')}</div>`).join('');
      q(el, '.out').innerHTML = `<strong>${r.total} steps, ${Math.round(r.busy * 100)}% of the places in use.</strong> ${g('m') === '1' ? 'When a request ends, the next one takes its place at once.' : 'Empty boxes are wasted: short requests end, but the next group must wait for the longest one.'}`;
    });
  };

  L.changes = {
    upi: ['Add UPI as a payment method', ['OrderService'], ['+ UpiPayment'], 'Open/closed: a new class implements the PaymentMethod interface.'],
    mail: ['Change the text of the email', ['OrderService'], ['EmailNotifier'], 'Single responsibility: only the class that owns emails changes.'],
    db: ['Move from MySQL to PostgreSQL', ['OrderService'], ['+ PostgresOrderRepo'], 'Dependency inversion: OrderService knows only the OrderRepo interface.'],
    test: ['Test an order without a real payment', ['OrderService'], ['+ FakePayment'], 'Liskov: the fake keeps the promise of PaymentMethod, so it can stand in for the real one.'] };
  V.change = el => {
    const C = L.changes, B = ['OrderService'], A = ['OrderService', 'PaymentMethod (interface)', 'CardPayment', 'EmailNotifier', 'OrderRepo (interface)', 'MySqlOrderRepo'];
    el.innerHTML = `<h4>What does a change touch?</h4><div class="vf"><label>Change request <select data-id="c">${Object.keys(C).map(k => `<option value="${k}">${C[k][0]}</option>`).join('')}</select></label></div><p>One class does everything:</p><div class="b"></div><p>After SOLID:</p><div class="a"></div><p class="out" role="status"></p>`;
    live(el, g => {
      const [, b, a, why] = C[g('c')], n = a.filter(x => x[0] === '+').map(x => x.slice(2)), box = (l, ed) => cells(l.map(x => x + (ed.includes(x) ? ' (edit)' : n.includes(x) ? ' (new)' : '')), (x) => / \(edit\)$/.test(x) ? 'to' : / \(new\)$/.test(x) ? 'on' : '');
      q(el, '.b').innerHTML = box(B, b); q(el, '.a').innerHTML = box([...A, ...n], a);
      q(el, '.out').textContent = `Before: the tested OrderService must be opened again. After: ${n.length ? 'one new class, and the wiring in main' : 'one small class'}. ${why}`;
    });
  };

  L.order = { Created: { pay: 'Paid', cancel: 'Cancelled' }, Paid: { ship: 'Shipped', cancel: 'Refunded' }, Shipped: { deliver: 'Delivered' }, Delivered: {}, Cancelled: {}, Refunded: {} };
  V.states = el => {
    let s = 'Created', log = 'Try an action. Each state decides what is allowed.';
    el.innerHTML = `<h4>State pattern: an online order</h4><div class="st"></div><p class="out" role="status"></p><div class="act">${['pay', 'ship', 'deliver', 'cancel'].map(a => `<button type="button" class="primary" data-a="${a}">${a}()</button>`).join('')}<button type="button" data-a="new">New order</button></div>`;
    const draw = () => { q(el, '.st').innerHTML = cells(Object.keys(L.order), x => x === s ? 'on' : ''); q(el, '.out').textContent = log; };
    all(el, '[data-a]').forEach(b => { b.onclick = () => {
      const a = b.dataset.a, n = L.order[s][a];
      if (a === 'new') { s = 'Created'; log = 'A new order starts in Created.'; } else if (n) { log = `${s}State.${a}() is allowed: ${s} becomes ${n}.`; s = n; } else log = `${s}State.${a}() throws an error. The order stays ${s}.`;
      draw(); }; }); draw();
  };

  window.VIZ = { V, L, mount: root => all(root, '[data-viz]').forEach(el => { const f = V[el.dataset.viz]; if (f) f(el); }) };
})();
