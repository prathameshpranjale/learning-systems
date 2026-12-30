// Interactive visuals for the low-level topics. Same rules as viz.js: each "V.name = " line is available to the notes.
// Pure logic lives in L: a function takes a state and returns a new one with a message m, so it can be tested without a page.
(function () {
  const V = window.VIZ.V, L = window.VIZ.L;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const copy = o => JSON.parse(JSON.stringify(o)), pct = (a, b) => b ? Math.round(a / b * 1000) / 10 + '%' : 'none yet', hex = n => '0x' + n.toString(16);
  const slider = (id, label, min, max, val, step) => `<label>${label} <output data-for="${id}"></output><input type="range" data-id="${id}" min="${min}" max="${max}" value="${val}" step="${step || 1}"></label>`;
  const select = (id, label, opts) => `<label>${label} <select data-id="${id}">${opts.map(o => `<option>${o}</option>`).join('')}</select></label>`;
  // chips: each item is text (HTML allowed) or [text, class]. Classes: on, bad, old (struck through), dash (not final)
  const chips = (a, none) => `<div class="dchips">${a.length ? a.map(x => Array.isArray(x) ? `<span class="${x[1]}">${x[0]}</span>` : `<span>${x}</span>`).join('') : `<em>${none || 'empty'}</em>`}</div>`;
  const card = (title, body, cls) => `<div class="dcard ${cls || ''}"><strong>${title}</strong>${body}</div>`;
  const cards = a => `<div class="dcards">${a.join('')}</div>`;
  const facts = a => `<dl>${a.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
  const grid = (head, rows) => `<div class="tw"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const list = a => `<ol class="dsteps">${a.map(x => `<li>${x}</li>`).join('')}</ol>`;
  const good = t => `<strong class="good">${t}</strong>`, bad = t => `<strong class="bad">${t}</strong>`, cap = t => `<p class="cap">${t}</p>`;
  // Repeatable random numbers, so everybody sees the same run (mulberry32)
  L.seeded = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

  // One frame for all visuals: fixed controls on top, then the message, then the picture. A changed control starts again, unless change(state, get, id) is given.
  // init(get) makes a state, act(state, button) returns the next one, view(state, get) draws it.
  function panel(el, o) {
    el.innerHTML = `<h4>${o.title}</h4><p>${o.intro}</p>${o.fields ? `<div class="vf">${o.fields}</div>` : ''}${o.buttons ? `<div class="act">${o.buttons.map((b, i) => `<button type="button" data-b="${b}"${i || b === 'Reset' ? '' : ' class="primary"'}>${b}</button>`).join('')}</div>` : ''}<p class="dsay" role="status"></p><div class="dview"></div>`;
    const get = id => { const c = el.querySelector(`[data-id="${id}"]`); return c.type === 'checkbox' ? c.checked : c.type === 'range' ? +c.value : c.value; };
    const say = el.querySelector('.dsay'), view = el.querySelector('.dview'), label = (id, t) => { el.querySelector(`[data-for="${id}"]`).textContent = t; };
    let s;
    const draw = () => { say.innerHTML = s.m; view.innerHTML = o.view(s, get); };
    const start = () => { if (o.labels) o.labels(get, label, el); s = o.init(get); draw(); };
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-b]'); if (!b) return;
      if (b.dataset.b === 'Reset') { if (o.reset) o.reset(el); return start(); }
      s = o.act(s, b.dataset.b, get); draw();
      if (!b.isConnected) { const again = el.querySelector(`[data-b="${b.dataset.b}"]`); if (again) again.focus(); }
    });
    el.addEventListener('input', e => { if (e.target.closest('[data-keep]')) return; if (!o.change) return start(); if (o.labels) o.labels(get, label, el); s = o.change(s, get, e.target.dataset.id); draw(); });
    start();
  }

  // ---------- CPU cache ----------
  L.cpuTrace = p => {
    const n = (k, f) => [...Array(k).keys()].map(f), r = L.seeded(11);
    return { Sequential: () => n(32, i => i * 8), 'Stride of 64 bytes': () => n(32, i => i % 16 * 64), 'Two arrays that collide': () => n(32, i => (i >> 1) * 8 + (i & 1) * 512), Random: () => n(40, () => Math.floor(r() * 256) * 8), 'Row by row': () => n(128, i => i * 8), 'Column by column': () => n(128, i => i % 16 * 64 + (i >> 4) * 8) }[p]();
  };
  // sets[i] lists line numbers, most recently used first. "all" is a fully associative LRU cache of the same size: it tells conflict from capacity.
  L.cpuNew = ways => ({ ways, sets: [...Array(8 / ways)].map(() => []), all: [], seen: [], n: { hit: 0, cold: 0, conflict: 0, capacity: 0 }, last: null, log: [] });
  L.cpuAccess = (s, addr) => {
    s = copy(s);
    const line = Math.floor(addr / 64), set = line % s.sets.length, tag = Math.floor(line / s.sets.length), S = s.sets[set], hit = S.includes(line);
    const kind = hit ? 'hit' : !s.seen.includes(line) ? 'cold' : s.all.includes(line) ? 'conflict' : 'capacity';
    let out = null;
    if (hit) S.splice(S.indexOf(line), 1); else if (S.length === s.ways) out = S.pop();
    S.unshift(line);
    if (s.all.includes(line)) s.all.splice(s.all.indexOf(line), 1); else if (s.all.length === 8) s.all.pop();
    s.all.unshift(line); if (!s.seen.includes(line)) s.seen.push(line);
    s.n[kind]++; s.last = { addr, line, set, tag, offset: addr % 64, kind, out }; s.log.push(s.last);
    return s;
  };
  V.cpucache = el => {
    const about = { Sequential: '32 numbers of 8 bytes, one after another.', 'Stride of 64 bytes': '16 numbers that are 64 bytes apart, read twice. Every number is in its own line.', 'Two arrays that collide': 'The loop reads a[0], b[0], a[1], b[1] and so on. Array b starts exactly 512 bytes (the cache size) after a.', Random: '40 random numbers in a 2,048-byte area.', 'Row by row': 'A matrix of 16 rows and 8 columns, 8 bytes per number. One row fills one line.', 'Column by column': 'A matrix of 16 rows and 8 columns, but the loop goes down each column. One read after the next is 64 bytes further.' };
    const NAME = { hit: 'Hit', cold: 'Cold miss', conflict: 'Conflict miss', capacity: 'Capacity miss' };
    const step = s => {
      if (s.i >= s.trace.length) return { ...s, m: `The pattern is finished. Hit rate: <strong>${pct(s.c.n.hit, s.i)}</strong>. Change the pattern or the ways and compare.` };
      const c = L.cpuAccess(s.c, s.trace[s.i]), x = c.last, where = c.sets.length > 1 ? `set ${x.set}` : 'the only set';
      const why = { hit: `Line ${x.line} is already in ${where}. The tag matches, so the number comes from the cache.`, cold: `Line ${x.line} was never loaded before. The first access to a line must miss.`, conflict: `Line ${x.line} was here, but other lines of ${where} pushed it out. A fully associative cache of the same size would still have it.`, capacity: `Line ${x.line} was here, but too many other lines were used since then. Even a fully associative cache of 8 lines would have lost it.` }[x.kind];
      return { ...s, c, i: s.i + 1, m: `${(x.kind === 'hit' ? good : bad)(NAME[x.kind] + '.')} ${why}${x.out !== null ? ` Line ${x.out} is evicted, because it was used least recently in ${where}.` : ''}` };
    };
    panel(el, {
      title: 'A small CPU cache', intro: 'The cache has 64-byte lines, 8 lines in total and LRU eviction. Each access reads one 8-byte number.',
      fields: select('p', 'Pattern', Object.keys(about)) + select('w', 'Ways', ['1', '2', '4', 'Fully associative']), buttons: ['Next access', 'Run all', 'Reset'],
      init: g => ({ c: L.cpuNew(g('w') === 'Fully associative' ? 8 : +g('w')), trace: L.cpuTrace(g('p')), i: 0, m: about[g('p')] + ' The cache starts empty.' }),
      act: (s, b) => { if (b === 'Next access') return step(s); while (s.i < s.trace.length) s = step(s); return step(s); },
      view: s => {
        const c = s.c, x = c.last, ib = Math.log2(c.sets.length), bits = x && x.addr.toString(2).padStart(12, '0'), n = c.n;
        const part = (l, b, v) => `<div><small>${l}</small><code>${b || 'no bits'}</code><small>${v}</small></div>`;
        return (x ? `<p>Address ${x.addr} in 12 bits:</p><div class="dbits">${part('Tag', bits.slice(0, 6 - ib), x.tag)}${part('Set index', bits.slice(6 - ib, 6), ib ? x.set : 'one set')}${part('Offset', bits.slice(6), 'byte ' + x.offset)}</div>` : '') +
          grid(['Set', ...[...Array(c.ways)].map((_, i) => c.ways === 1 ? 'Line' : i ? i === c.ways - 1 ? 'Oldest use' : '' : 'Newest use')], c.sets.map((S, i) => [i, ...[...Array(c.ways)].map((_, w) => S[w] === undefined ? '<span class="mut">empty</span>' : `<span class="${x && x.line === S[w] ? 'dnow' : ''}">line&nbsp;${S[w]} <small>tag&nbsp;${Math.floor(S[w] / c.sets.length)}</small></span>`)])) +
          `<p>Last accesses (address and result):</p>${chips(c.log.slice(-8).map(a => [`${a.addr} ${a.kind}`, a.kind === 'hit' ? 'on' : 'bad']), 'none yet')}` +
          facts([['Accesses', `${s.i} of ${s.trace.length}`], ['Hit rate', `<strong>${pct(n.hit, s.i)}</strong>`], ['Misses', `${n.cold} cold, ${n.conflict} conflict, ${n.capacity} capacity`]]);
      }
    });
  };

  // ---------- MESI ----------
  L.mesiNew = () => ({ st: ['I', 'I', 'I'], v: [null, null, null], mem: 0, last: 0, bus: 0, msg: 'none', m: 'No core has the line. Let core 0 read it, then let core 1 read it.' });
  L.mesi = (s, core, op) => {
    s = copy(s);
    const me = s.st[core], C = 'Core ' + core, M = s.st.findIndex((x, i) => i !== core && x === 'M'), others = [0, 1, 2].filter(i => i !== core && s.st[i] !== 'I');
    const names = others.map(i => 'core ' + i).join(' and '), Names = names.replace('c', 'C'), flush = () => { s.mem = s.v[M]; s.bus++; s.msg += ', then a write-back'; };
    if (op === 'Read') {
      if (me !== 'I') { s.msg = 'none'; s.m = `${C} has a valid copy (${me}), so it reads ${s.v[core]} from its own cache. No bus message is needed.`; return s; }
      s.bus++; s.msg = 'BusRd (I want to read)';
      if (M >= 0) { flush(); s.m = `${C} misses and asks on the bus. Core ${M} has the only new value (M), so it sends it and also writes it back to memory. Both copies are now S.`; }
      else if (others.length) s.m = `${C} misses and asks on the bus. ${Names} also ${others.length > 1 ? 'have' : 'has'} the line, so every copy is S (shared, same as memory).`;
      else s.m = `${C} misses and asks on the bus. Nobody else has the line, so it arrives from memory as E (exclusive, same as memory).`;
      others.forEach(i => { s.st[i] = 'S'; });
      s.st[core] = others.length ? 'S' : 'E'; s.v[core] = s.mem; return s;
    }
    s.last++;
    if (me === 'M' || me === 'E') { s.msg = 'none'; s.m = me === 'M' ? `${C} already owns the line (M). It writes in its own cache and tells nobody.` : `${C} has the only copy (E), so it changes to M without a bus message. This is why E exists.`; }
    else {
      s.bus++;
      if (me === 'S') { s.msg = 'BusUpgr (drop your copies)'; s.m = `${C} has a shared copy. It must tell the others to drop theirs before it writes. Now ${names} ${others.length > 1 ? 'are' : 'is'} I, and the next read there will miss.`; }
      else {
        s.msg = 'BusRdX (send me the line and drop your copies)'; if (M >= 0) flush();
        s.m = `${C} does not have the line. It asks for the line and for ownership in one message. ${M >= 0 ? `Core ${M} writes its new value back and then becomes I.` : others.length ? `${Names} must drop the line (I).` : 'Nobody else has it, so memory answers.'}`;
      }
      others.forEach(i => { s.st[i] = 'I'; s.v[i] = null; });
    }
    s.st[core] = 'M'; s.v[core] = s.last; return s;
  };
  V.mesi = el => panel(el, {
    title: 'MESI: one cache line, three cores', intro: 'Each write stores the next number. Let two cores write in turn and watch the line move back and forth: every write then costs bus messages.',
    fields: [0, 1, 2].map(i => `<div class="dcore" role="group" aria-label="Core ${i}"><span>Core ${i}</span> <button type="button" data-b="Read ${i}">Read</button> <button type="button" data-b="Write ${i}">Write</button></div>`).join(''), buttons: ['Reset'],
    init: L.mesiNew, act: (s, b) => L.mesi(s, +b.slice(-1), b.slice(0, -2)),
    view: s => cards([...s.st.map((x, i) => card(`Core ${i}`, `<span class="dbig">${x}</span><span>${{ M: 'Modified', E: 'Exclusive', S: 'Shared', I: 'Invalid' }[x]}</span><span>${x === 'I' ? 'no value' : 'value ' + s.v[i]}</span>`, x === 'M' ? 'hot' : x === 'I' ? 'off' : 'lit')), card('Memory', `<span class="dbig">${s.mem}</span><span>${s.st.includes('M') ? 'out of date' : 'up to date'}</span>`, s.st.includes('M') ? 'off' : '')]) +
      facts([['Last bus message', s.msg], ['Bus messages so far', `<strong>${s.bus}</strong>`]]) + cap('A write-back counts as one message. Answers are not counted.')
  });

  // ---------- TLB ----------
  const R = 0x7f1234400000;
  // virtual address, 4 KB frame, 2 MB frame. A, B and C are inside one 2 MB region.
  L.tlbPages = { A: [R + 0x10, 0x1a2b3, 0xa1], B: [R + 0x10a0, 0xc041, 0xa1], C: [R + 0x21f8, 0x2f0d7, 0xa1], D: [R + 0x203040, 0x11e90, 0x1c4], E: [R + 0x405008, 0x3b5a6, 0x2e8] };
  L.tlbNew = huge => ({ huge, tlb: [], here: ['A', 'B', 'C', 'D'], n: { hit: 0, walk: 0, fault: 0 }, last: null, m: huge ? 'With 2 MB pages, A, B and C are inside the same huge page. D and E are in two others. So 3 entries cover everything.' : 'The TLB is empty. Access page A twice.' });
  L.tlb = (s, p) => {
    s = copy(s);
    const [va, f4, f2] = L.tlbPages[p], size = s.huge ? 2 ** 21 : 4096, vpn = Math.floor(va / size), off = va % size, frame = s.huge ? f2 : f4, lv = s.huge ? 3 : 4;
    const idx = [39, 30, 21, 12].slice(0, lv).map(b => Math.floor(va / 2 ** b) % 512), i = s.tlb.findIndex(x => x.vpn === vpn), hit = i >= 0, fault = !hit && !s.here.includes(p);
    let out = null;
    if (hit) { const e = s.tlb.splice(i, 1)[0]; if (!e.who.includes(p)) e.who += p; s.tlb.unshift(e); s.n.hit++; }
    else { if (fault) { s.here.push(p); s.n.fault++; } s.n.walk++; if (s.tlb.length === 3) out = s.tlb.pop(); s.tlb.unshift({ vpn, frame, who: p }); }
    s.last = { p, va, vpn, off, frame, idx, hit, fault, pa: frame * size + off };
    s.m = hit ? good('TLB hit.') + ' The translation is in the TLB, so no page table is read. Cost: about 1 cycle.'
      : fault ? bad('Page fault.') + ' The TLB has no entry, and the walk finds an entry marked “not present”. The kernel reads the page from disk, fills the page table and runs the instruction again. Cost: ' + (s.huge ? 'several hundred µs with an SSD, because 2 MB are read.' : 'roughly 100 µs with an SSD, which is hundreds of thousands of cycles.')
        : `<strong>TLB miss, page walk.</strong> The CPU reads ${lv} page tables, one after the other, to find the frame. Cost: roughly tens of cycles if the tables are in the CPU caches, hundreds if they are in RAM. This is the simple case: real CPUs also have a second TLB level and keep the upper tables in small caches, so a walk is often shorter.`;
    if (out) s.m += ` The TLB was full, so the entry that was used least recently (${[...out.who].join(', ')}) is evicted.`;
    return s;
  };
  V.tlb = el => panel(el, {
    title: 'From a virtual to a physical address', intro: 'The TLB has 3 entries. Pages A to D are in memory. Page E is still on disk.',
    fields: '<label class="dcheck"><input type="checkbox" data-id="h"> Huge pages</label>', buttons: [...'ABCDE'].map(p => 'Access page ' + p).concat('Reset'),
    init: g => L.tlbNew(g('h')), act: (s, b) => L.tlb(s, b.slice(-1)),
    view: s => {
      const x = s.last, N = ['Level 4', 'Level 3', 'Level 2', 'Level 1'], bits = s.huge ? 21 : 12;
      return (x ? `<p>Virtual address <code>${hex(x.va)}</code> (page ${x.p}):</p><div class="dbits">${x.idx.map((v, i) => `<div><small>${N[i]}</small><code>${v}</code><small>9 bits</small></div>`).join('')}<div><small>Offset</small><code>${hex(x.off)}</code><small>${bits} bits</small></div></div>` +
        list([`Split the address: page number <code>${hex(x.vpn)}</code>, offset <code>${hex(x.off)}</code>.`, `Look in the TLB: ${x.hit ? 'found.' : 'not found.'}`, x.hit ? '' : `Walk the page tables: ${x.idx.map((v, i) => `entry ${v} of ${N[i].toLowerCase()}`).join(', ')}.`, x.fault ? 'The entry says “not present”: page fault. The kernel loads the page.' : '', `Frame <code>${hex(x.frame)}</code> and the same offset give the physical address <code>${hex(x.pa)}</code>.`].filter(Boolean)) : '') +
        grid(['TLB entry', 'Page number', 'Frame', 'Used for'], [0, 1, 2].map(i => s.tlb[i] ? [['Newest use', '', 'Oldest use'][i], `<code>${hex(s.tlb[i].vpn)}</code>`, `<code>${hex(s.tlb[i].frame)}</code>`, [...s.tlb[i].who].join(', ')] : ['', '<span class="mut">empty</span>', '', ''])) +
        facts([['TLB hits', s.n.hit], ['Page walks', s.n.walk], ['Page faults', s.n.fault]]);
    }
  });

  // ---------- Cache writes ----------
  // todo: steps of the write in progress. later: background steps (a reader that fills the cache, a write-behind flush). A write in progress moves first.
  L.cwNew = how => ({ how, db: 1, cache: 1, next: 2, ack: 1, dirty: false, todo: [], later: [], lost: [], m: 'Cache and database both hold version 1. Press Write, then Next step. Try a Read between the steps.' });
  L.cwSteps = { 'Cache-aside (delete)': ['db', 'delete'], 'Write-through': ['db', 'cache'], 'Write-behind': ['dirty', 'ok'], 'Write-around': ['db', 'around'] };
  L.cwText = { db: v => `Write version ${v} to the database`, delete: () => 'Delete the key from the cache and answer OK', cache: v => `Store version ${v} in the cache and answer OK`, dirty: v => `Store version ${v} in the cache only`, ok: () => 'Answer OK. The database is updated later', around: () => 'Answer OK. The cache is not touched', flush: () => 'Background: copy the changed value to the database', fill: v => `Slow reader: put version ${v} in the cache` };
  L.cw = (s, a) => {
    s = copy(s);
    if (a === 'Write') {
      if (s.todo.length) return { ...s, m: 'A write is still in progress. Press Next step to finish it first.' };
      s.todo = L.cwSteps[s.how].map(k => [k, s.next]); s.next++;
      return { ...s, m: `The app starts to write version ${s.next - 1}. Nothing has changed yet. Press Next step.` };
    }
    if (a === 'Read') {
      const hit = s.cache !== null, v = hit ? s.cache : s.db;
      const age = v < s.ack ? `${bad('This is old data:')} version ${s.ack} was already confirmed.` : v < Math.max(0, ...s.lost) ? `${bad('This is old data:')} version ${Math.max(...s.lost)} was confirmed, but it was lost in the crash.` : s.todo.length && v < s.todo[0][1] ? 'It is the version before the running write. That is acceptable, because the write is not confirmed yet.' : v < s.db ? `${bad('This is old data:')} the database already has version ${s.db}, although the app got an error for that write.` : good('This is the newest version.');
      if (!hit) s.later.push(['fill', v]);
      s.m = hit ? `Cache hit. The reader gets version ${v}. ${age}` : `Cache miss. The reader gets version ${v} from the database. ${age} It will put this copy in the cache in a later step.`;
      return s;
    }
    if (a === 'Next step') {
      const [k, v] = s.todo.shift() || s.later.shift() || [];
      if (!k) s.m = 'No step is waiting. Press Write or Read.';
      if (k === 'db') { s.db = v; s.m = s.how === 'Cache-aside (delete)' ? `The database has version ${v}. ${s.cache === null ? 'The cache is empty, so readers already get the new version.' : 'The cache still has its old copy, so a reader now gets the old version.'}` : s.how === 'Write-through' ? `The cache layer writes version ${v} to the database first. The app is still waiting.` : `The app writes version ${v} straight to the database.`; }
      if (k === 'delete') { s.cache = null; s.ack = v; s.m = 'The key is deleted and the write is confirmed. The next reader misses and loads the new version.'; }
      if (k === 'cache') { s.cache = v; s.ack = v; s.m = `The cache has version ${v} too, and the app gets its OK. The write was slower, but both copies agree.`; }
      if (k === 'dirty') { s.cache = v; s.dirty = true; if (!s.later.some(x => x[0] === 'flush')) s.later.push(['flush', v]); s.m = `Only the cache has version ${v}. It is marked as changed (“dirty”).`; }
      if (k === 'ok') { s.ack = v; s.m = 'The app gets its OK at once. This is fast, but the database is behind. Crash the cache now to see the risk.'; }
      if (k === 'around') { s.ack = v; s.m = s.cache !== null && s.cache < v ? `The write is confirmed, but the cache still holds version ${s.cache}. Readers get old data until the key expires.` : 'The write is confirmed. The key is not in the cache, so the next reader loads the new version.'; }
      if (k === 'flush') { s.db = s.cache; s.dirty = false; s.m = `The cache copies version ${s.db} to the database. Several writes to one key need only one copy, so write-behind saves database work.`; }
      if (k === 'fill') {
        if (s.dirty) s.m = 'The cache already has a newer value that is not saved yet, so the reader’s copy is dropped.';
        else { s.cache = v; s.m = v < Math.max(s.ack, s.db) ? `${bad('Race.')} The slow reader puts the old version ${v} in the cache after the write. It stays there until the key expires. Short expiry times, versions or leases limit this.` : `The reader puts version ${v} in the cache. The next read is a hit.`; }
      }
      return s;
    }
    // Crash: the cache restarts empty. Work that lived in the cache layer is gone.
    const own = s.how === 'Write-through' || s.how === 'Write-behind', ran = own && s.todo.length, done = ran === 1, lost = s.dirty && s.ack > s.db ? s.ack : null;
    s.cache = null; s.dirty = false; s.later = s.later.filter(x => x[0] !== 'flush'); if (own) s.todo = [];
    const retry = ran ? s.how === 'Write-through' && done ? ` The app gets an error for the running write, although the database already has version ${s.db}. A retry must be safe to repeat.` : ' The running write is gone too, but the app gets an error, so it knows that it must try again.' : '';
    if (lost) { s.lost.push(lost); s.ack = s.db; s.m = `${bad('Data is lost.')} Version ${lost} was confirmed, but it existed only in the cache. The database still has version ${s.db}.${retry}`; }
    else s.m = `The cache is empty. ${retry ? retry.trim() : `Nothing is lost, because the database has version ${s.db}. Every read now goes to the database until the cache is filled again.`}`;
    return s;
  };
  V.cachewrite = el => panel(el, {
    title: 'What happens to the cache when you write', intro: 'One key, stored in a cache and in a database. The numbers are versions.',
    fields: select('s', 'Strategy', Object.keys(L.cwSteps)), buttons: ['Write', 'Read', 'Next step', 'Crash the cache', 'Reset'],
    init: g => L.cwNew(g('s')), act: L.cw,
    view: s => cards([card('Cache', `<span class="dbig">${s.cache === null ? 'empty' : 'v' + s.cache}</span><span>${s.dirty ? 'not saved in the database yet' : s.cache === null ? 'next read is a miss' : s.cache < s.db ? 'older than the database' : 'same as the database'}</span>`, s.dirty || s.cache !== null && s.cache < s.db ? 'hot' : ''), card('Database', `<span class="dbig">v${s.db}</span><span>${s.dirty ? 'behind the cache' : 'permanent copy'}</span>`), card('Last confirmed write', `<span class="dbig">v${Math.max(s.ack, ...s.lost)}</span><span>${s.lost.length ? 'lost: ' + s.lost.map(v => 'v' + v).join(', ') : 'nothing lost'}</span>`, s.lost.length ? 'hot' : '')]) +
      `<p>Waiting steps:</p>${s.todo.length + s.later.length ? list([...s.todo, ...s.later].map(([k, v]) => L.cwText[k](v))) : '<p class="mut">none</p>'}`
  });

  // ---------- Eviction ----------
  L.evTrace = (kind, size) => {
    const r = L.seeded(5), pop = n => [...Array(n)].map(() => 'ABCDEFGHIJKL'[Math.floor(12 * r() ** 2.4)]);
    if (kind === 'Loop slightly bigger than the cache') return [...Array((size + 1) * 5)].map((_, i) => 'ABCDEFGHI'[i % (size + 1)]);
    return kind === 'Popular items' ? pop(60) : [...pop(30), ...[...Array(12)].map((_, i) => 's' + (i + 1)), ...pop(30)];
  };
  L.evNew = (policy, size) => ({ policy, size, items: [], hand: 0, t: 0, hits: 0, last: null });
  // An item keeps: k key, at arrival, used last use, n uses, ref bit. It stays in one place until it is removed.
  L.evNext = s => {
    if (s.items.length < s.size) return -1;
    if (s.policy === 'CLOCK') { let h = s.hand; for (let i = 0; i < s.size && s.items[h].ref; i++) h = (h + 1) % s.size; return h; }
    const f = { FIFO: x => [x.at, 0], LRU: x => [x.used, 0], LFU: x => [x.n, x.used] }[s.policy];
    return s.items.reduce((b, x, i) => { const p = f(x), q = f(s.items[b]); return p[0] < q[0] || p[0] === q[0] && p[1] < q[1] ? i : b; }, 0);
  };
  L.evict = (s, k) => {
    s = copy(s); s.t++;
    const x = s.items.find(i => i.k === k), fresh = { k, at: s.t, used: s.t, n: 1, ref: 1 }; s.last = { k, hit: !!x, out: null };
    if (x) { x.used = s.t; x.n++; x.ref = 1; s.hits++; return s; }
    const v = L.evNext(s); if (v < 0) { s.items.push(fresh); return s; }
    s.last.out = s.items[v].k;
    if (s.policy === 'CLOCK') { for (let i = 0, h = s.hand; i < s.size && s.items[h].ref; i++, h = (h + 1) % s.size) s.items[h].ref = 0; s.hand = (v + 1) % s.size; }
    s.items[v] = fresh; return s;
  };
  V.eviction = el => {
    const P = ['FIFO', 'LRU', 'LFU', 'CLOCK'], T = ['Loop slightly bigger than the cache', 'Popular items', 'Popular items plus one scan'];
    const about = { [T[0]]: 'The loop has one item more than the cache.', [T[1]]: 'A few items get most requests.', [T[2]]: 'Popular items, then 12 items (s1 to s12) that are each read once, then popular items again.' };
    const end = s => {
      const h = s.p.map(x => x.hits), top = Math.max(...h);
      return `The trace is finished. ${top === 0 ? 'Every policy had 0 hits: each one removes an item just before it is needed again. One more place in the cache would fix it.' : `Best here: <strong>${P.filter((_, i) => h[i] === top).join(' and ')}</strong> with ${pct(top, s.i)}.`}`;
    };
    const step = s => {
      if (s.i >= s.trace.length) return { ...s, m: end(s) };
      const k = s.trace[s.i], p = s.p.map(x => L.evict(x, k)), hit = P.filter((_, i) => p[i].last.hit), out = P.map((n, i) => p[i].last.out && `${n} removes ${p[i].last.out}`).filter(Boolean);
      return { ...s, p, i: s.i + 1, m: `Request ${s.i + 1}: <strong>${k}</strong>. ${hit.length === 4 ? 'All four have it.' : hit.length ? `Hit in ${hit.join(', ')}.` : 'All four miss.'} ${out.join('. ')}${out.length ? '.' : ''}` };
    };
    panel(el, {
      title: 'Which item leaves the cache?', intro: 'The same requests go through four policies at once.',
      fields: select('t', 'Trace', T) + slider('n', 'Cache size', 2, 8, 4), buttons: ['Next request', 'Run all', 'Reset'], labels: (g, t) => t('n', g('n')),
      init: g => ({ trace: L.evTrace(g('t'), g('n')), i: 0, p: P.map(x => L.evNew(x, g('n'))), m: about[g('t')] + ' All caches start empty.' }),
      act: (s, b) => { if (b === 'Next request') return step(s); while (s.i < s.trace.length) s = step(s); return step(s); },
      view: s => {
        const a = Math.max(0, Math.min(s.i - 4, s.trace.length - 12)), note = { FIFO: () => '', LRU: () => '', LFU: x => ` <small>×${x.n}</small>`, CLOCK: x => ` <small>bit ${x.ref}</small>` };
        return `<p>Requests ${a + 1} to ${Math.min(a + 12, s.trace.length)} of ${s.trace.length}. The filled one is the current one:</p>${chips(s.trace.slice(a, a + 12).map((k, i) => [k, a + i === s.i - 1 ? 'on' : a + i < s.i ? 'old' : '']))}<div class="dpol">` +
          s.p.map(x => { const v = L.evNext(x); return `<strong>${x.policy}</strong>${chips(x.items.map((y, i) => [y.k + note[x.policy](y) + (i === v ? ' <small>next out</small>' : ''), x.last && x.last.k === y.k ? 'on' : i === v ? 'bad' : '']))}<span>${s.i ? `${pct(x.hits, s.i)}, ${x.last.hit ? 'hit' : 'miss'}` : '0 requests'}</span>`; }).join('') +
          '</div>' + cap('The percentage is the hit rate. LFU counts uses (×) only while an item is in the cache and breaks a tie by the oldest use. CLOCK gives a new item bit 1.');
      }
    });
  };

  // ---------- Stampede ----------
  // 20 seconds, the key expires at second 16. starts: when database queries begin. Every query takes "build" seconds.
  L.stampede = (rps, build, how) => {
    const r = L.seeded(1), starts = [], eps = 1e-9; let exp = 16, done = 0, waited = 0, old = 0, missed = 0;
    for (let i = 0; i < 20 * rps; i++) {
      const t = i / rps;
      while (done < starts.length && starts[done] + build <= t + eps) exp = starts[done++] + build + 60;
      const gone = t >= exp - eps; if (gone) missed++;
      if (gone || how === 'Early random refresh' && t - build * Math.log(1 - r()) >= exp) {
        if (how === 'Serve stale') old++; else waited++;
        if (how === 'None' || how === 'Early random refresh' || done === starts.length) starts.push(t);
      }
    }
    // The number of running queries only grows when one starts, so these points find the peak of every bar (0.25 s).
    const run = t => starts.filter(x => x <= t + eps && x + build > t + eps).length, bars = [...Array(80)].map((_, b) => run(b / 4));
    starts.forEach(x => { const b = Math.floor(x * 4 + eps); bars[b] = Math.max(bars[b], run(x)); });
    return { bars, total: starts.length, peak: Math.max(...bars), waited, old, missed, first: starts[0] };
  };
  V.stampede = el => panel(el, {
    title: 'A hot key expires', intro: 'All requests want the same key. It expires at second 16. The bars show how many database queries run at the same time.',
    fields: slider('r', 'Requests per second', 10, 500, 100, 10) + slider('b', 'Rebuild time', .1, 2, 1, .1) + select('d', 'Defence', ['None', 'Lock', 'Serve stale', 'Early random refresh']), labels: (g, t) => { t('r', g('r')); t('b', g('b').toFixed(1) + ' s'); },
    init: g => {
      const s = L.stampede(g('r'), g('b'), g('d'));
      s.m = { None: `Every request that misses starts its own query until the first one is finished: ${g('r')} per second × ${g('b').toFixed(1)} s = <strong>${s.total} queries</strong> for one value.`, Lock: '<strong>1 query.</strong> The first request takes a lock and rebuilds the value. The others wait for it, so they are slow but the database is safe.', 'Serve stale': '<strong>1 query and no waiting.</strong> One background job rebuilds the value. Until it is ready, all readers get the old value.', 'Early random refresh': `<strong>${s.total} ${s.total === 1 ? 'query' : 'queries'}.</strong> Each request may refresh the key before it expires, and the chance grows as the end comes near. ${s.missed ? `With so few requests no early refresh finished in time, so ${s.missed} ${s.missed === 1 ? 'request' : 'requests'} still found the key expired.` : `Here the first refresh starts ${(16 - s.first).toFixed(1)} s early, and no request finds the key expired.`}` }[g('d')]; return s;
    },
    view: s => `<div class="dplot" role="img" aria-label="Running database queries over 20 seconds, at most ${s.peak}"><span>${s.peak} at once</span>${s.bars.map(b => `<i style="height:${b ? Math.max(3, b / Math.max(s.peak, 10) * 82) : 0}%"></i>`).join('')}<b></b></div><div class="daxis"><span>0 s</span><span class="dat">key expires at 16 s</span><span>20 s</span></div>` +
      facts([['Queries in total', `<strong>${s.total}</strong>`], ['Most at the same time', s.peak], ['Requests that waited', s.waited], ['Requests that got the old value', s.old]]) + cap('The model keeps the rebuild time constant. A real database gets slower under this load, so more requests pile up.')
  });

  // ---------- LSM tree ----------
  // An entry is [key, value]; value null is a tombstone. l0 lists files, newest first. l1 is one file or null.
  const BITS = 16;
  L.bloomBits = k => { const h = L.hash('f0' + k); return [h % BITS, (h >>> 8) % BITS]; };
  L.bloom = keys => { const b = Array(BITS).fill(0); keys.forEach(k => L.bloomBits(k).forEach(i => { b[i] = 1; })); return b; };
  L.lsmFile = (id, rows) => ({ id, rows: rows.slice().sort((a, b) => a[0] < b[0] ? -1 : 1), bloom: L.bloom(rows.map(r => r[0])) });
  L.lsmNew = () => ({ wal: [], mem: [], l0: [], l1: null, ver: 1, file: 1, user: 0, disk: 0, gets: 0, reads: 0, path: null, m: 'Everything is empty. Put a few keys, then press Flush.' });
  L.lsmGet = (s, key) => {
    const path = [], row = s.mem.find(r => r[0] === key); let hit = row || null;
    path.push(['Memtable', hit ? 'found' : 'not here']);
    for (const f of [...s.l0, ...(s.l1 ? [s.l1] : [])]) {
      const name = `${f === s.l1 ? 'Level 1' : 'Level 0'}, file ${f.id}`;
      if (hit) { path.push([name, 'not needed']); continue; }
      if (!L.bloomBits(key).every(i => f.bloom[i])) { path.push([name, 'skipped']); continue; }
      hit = f.rows.find(r => r[0] === key) || null; path.push([name, hit ? 'read, found' : 'read, false alarm']);
    }
    return { path, row: hit, files: path.filter(p => p[1].startsWith('read')).length };
  };
  L.lsm = (s, a, key) => {
    s = copy(s); s.path = null;
    if (a === 'Put' || a === 'Delete') {
      const v = a === 'Put' ? 'v' + s.ver++ : null, had = s.mem.some(r => r[0] === key);
      s.wal.push([key, v]); s.mem = [...s.mem.filter(r => r[0] !== key), [key, v]].sort((x, y) => x[0] < y[0] ? -1 : 1); s.user++;
      s.m = a === 'Put' ? `<strong>${key} = ${v}</strong> is added to the end of the WAL (for a crash) and then put in the memtable${had ? ', where it replaces the older entry' : ''}. No file is changed. That is why writes are fast.`
        : `A delete is also a write. A <strong>tombstone</strong> for ${key} goes into the WAL and the memtable. Older files may still hold ${key}, and the tombstone hides them.`;
    } else if (a === 'Flush') {
      if (!s.mem.length) return { ...s, m: 'The memtable is empty, so there is nothing to flush.' };
      const n = s.mem.length; s.l0.unshift(L.lsmFile(s.file++, s.mem)); s.disk += n; s.mem = []; s.wal = [];
      s.m = `The memtable is written as one sorted file in level 0 (${n} ${n === 1 ? 'entry' : 'entries'}). The WAL is emptied, because its data is now in the file. ${s.l0.length > 1 ? `Level 0 has ${s.l0.length} files that may hold the same key, so a read may have to check each of them.` : ''}`;
    } else if (a === 'Compact') {
      if (!s.l0.length) return { ...s, m: 'Level 0 has no files, so there is nothing to compact.' };
      const all = [...s.l0, ...(s.l1 ? [s.l1] : [])].flatMap(f => f.rows), rows = all.filter((r, i) => all.findIndex(x => x[0] === r[0]) === i), live = rows.filter(r => r[1] !== null);
      s.disk += live.length; s.l0 = []; s.l1 = live.length ? L.lsmFile(s.file++, live) : null;
      const gone = rows.length - live.length;
      s.m = `${live.length ? 'All files are merged into one sorted file in level 1.' : 'All files are merged. Nothing is left, so no new file is written.'} ${all.length} ${all.length === 1 ? 'entry was' : 'entries were'} read and ${live.length} written. ${all.length - rows.length} older ${all.length - rows.length === 1 ? 'version is' : 'versions are'} gone.${gone ? ` ${gone} ${gone === 1 ? 'tombstone is' : 'tombstones are'} gone too. This is allowed because no older level exists.` : ''}`;
    } else {
      const g = L.lsmGet(s, key), skip = g.path.filter(p => p[1] === 'skipped').length, wrong = g.path.filter(p => p[1] === 'read, false alarm').length;
      s.path = [key, g.path]; s.gets++; s.reads += g.files;
      s.m = `${g.row ? g.row[1] === null ? `<strong>${key} is deleted.</strong> The search stops at the tombstone and does not look at older files.` : `<strong>${key} = ${g.row[1]}.</strong> The search goes from new to old and stops at the first match, so it finds the newest version.` : `<strong>${key} does not exist.</strong> Every place had to be ruled out.`} ${g.files} ${g.files === 1 ? 'file was' : 'files were'} read${skip ? ` and ${skip} skipped by the Bloom filter (it says “surely not here”)` : ''}.${wrong ? ` ${wrong} ${wrong === 1 ? 'read was a false alarm' : 'reads were false alarms'}: the filter said “maybe”, but the key was not there.` : ''}`;
    }
    return s;
  };
  V.lsm = el => panel(el, {
    title: 'An LSM tree', intro: 'Writes go to memory first. Flush and Compact are automatic in a real database. Here you decide when they run.',
    fields: select('k', 'Key', [...'ABCDEFGH']).replace('<select', '<select data-keep'), buttons: ['Put', 'Delete', 'Flush', 'Compact', 'Get', 'Reset'],
    init: L.lsmNew, act: (s, b, g) => L.lsm(s, b, g('k')),
    view: s => {
      const P = s.path ? Object.fromEntries(s.path[1]) : {}, row = (r, hit) => [`${r[0]} ${r[1] === null ? 'tombstone' : r[1]}`, (hit && s.path[0] === r[0] ? 'on' : '') + (r[1] === null ? ' dash' : '')];
      const place = (name, rows, extra, none) => `<div class="drow ${P[name] ? /found/.test(P[name]) ? 'lit' : /read|not here/.test(P[name]) ? 'hot' : 'off' : ''}"><strong>${name}${P[name] ? `: ${P[name]}` : ''}</strong>${chips(rows.map(r => row(r, /found/.test(P[name]))), none)}${extra || ''}</div>`;
      const file = (f, l) => place(`${l}, file ${f.id}`, f.rows, `<small>Bloom filter <code>${f.bloom.join('')}</code></small>`);
      return `<p>In memory:</p>${place('Memtable', s.mem)}<p>On disk:</p><div class="drow"><strong>WAL (oldest first)</strong>${chips(s.wal.map(r => `${r[0]} ${r[1] === null ? 'tombstone' : r[1]}`))}</div>${s.l0.map(f => file(f, 'Level 0')).join('') || '<div class="drow"><strong>Level 0</strong><em>no files</em></div>'}${s.l1 ? file(s.l1, 'Level 1') : '<div class="drow"><strong>Level 1</strong><em>no file</em></div>'}` +
        facts([['Write amplification', s.disk ? `<strong>${(s.disk / s.user).toFixed(1)}</strong> (${s.disk} entries written to files for ${s.user} ${s.user === 1 ? 'write' : 'writes'})` : 'nothing written to files yet'], ['Read amplification', s.gets ? `<strong>${(s.reads / s.gets).toFixed(1)}</strong> files read per Get (${s.reads} files, ${s.gets} ${s.gets === 1 ? 'Get' : 'Gets'})` : 'no Get yet']]) + cap('The WAL is not counted in the write amplification. It adds 1 more write per change. The value can be below 1, because several writes to one key in the memtable become one entry in the file.');
    }
  });

  // ---------- Write-ahead log ----------
  // One page holds rows A and B. log = records on disk, buf = records in memory. Record: { lsn, t: 'set' | 'commit' | 'undo' | 'end' | 'checkpoint', tx, row, from, to }
  const page0 = () => ({ A: 100, B: 200, lsn: 0 });
  L.walNew = () => ({ up: true, pool: page0(), file: page0(), buf: [], log: [], lsn: 1, tx: 1, open: null, steps: null, m: 'The page is the same in memory and on disk. Press Update.' });
  const add = (s, r) => { r.lsn = s.lsn++; s.buf.push(r); return r; }, flush = s => { s.log.push(...s.buf); s.buf = []; };
  L.walLosers = log => { const seen = [...new Set(log.filter(r => r.t === 'set').map(r => r.tx))]; return seen.filter(t => !log.some(r => r.tx === t && (r.t === 'commit' || r.t === 'end'))); };
  L.wal = (s, a) => {
    s = copy(s);
    if (a === 'Recover') {
      if (s.up) return { ...s, m: 'The database is running. Recovery is only needed after a crash.' };
      const steps = [], lose = L.walLosers(s.log); s.pool = copy(s.file); s.up = true; s.lsn = s.log.length ? s.log[s.log.length - 1].lsn + 1 : 1;
      steps.push(`Analysis: ${lose.length ? `transaction ${lose.map(t => 'T' + t).join(', ')} has no commit record, so it must be undone.` : 'every transaction in the log is finished, so nothing must be undone.'} The page on disk contains all changes up to LSN ${s.file.lsn}.`);
      for (const r of s.log) if (r.t === 'set' || r.t === 'undo') {
        if (r.lsn <= s.pool.lsn) steps.push(`Redo LSN ${r.lsn}: skipped, because the page already has it.`);
        else { s.pool[r.row] = r.to; s.pool.lsn = r.lsn; steps.push(`Redo LSN ${r.lsn}: T${r.tx} sets ${r.row} to ${r.to}.${lose.includes(r.tx) ? ' (This transaction is undone below.)' : ''}`); }
      }
      let undone = 0;
      for (const r of s.log.filter(r => r.t === 'set' && lose.includes(r.tx)).reverse()) { const c = add(s, { t: 'undo', tx: r.tx, row: r.row, from: r.to, to: r.from }); s.pool[r.row] = r.from; s.pool.lsn = c.lsn; undone++; steps.push(`Undo LSN ${r.lsn}: ${r.row} goes back to ${r.from}. The undo is logged as LSN ${c.lsn}.`); }
      lose.forEach(t => add(s, { t: 'end', tx: t })); flush(s); s.steps = steps; s.open = null;
      s.tx = Math.max(s.tx, 1, ...s.log.map(r => (r.tx || 0) + 1));
      s.m = `${good('Recovered.')} Redo repeats the log from the last page state, and undo removes the unfinished work. ${undone ? `${undone} ${undone === 1 ? 'change was' : 'changes were'} undone.` : 'There was nothing to undo.'} The page now has exactly the committed data.`;
      return s;
    }
    if (!s.up) return { ...s, m: 'The database is down. Press Recover first.' };
    s.steps = null;
    if (a === 'Update') {
      if (!s.open) s.open = { tx: s.tx++, n: 0 };
      const row = s.open.n++ % 2 ? 'B' : 'A', from = s.pool[row], r = add(s, { t: 'set', tx: s.open.tx, row, from, to: from + 10 }); s.pool[row] = r.to; s.pool.lsn = r.lsn;
      s.m = `T${r.tx} changes ${row} from ${from} to ${r.to}. The log record (LSN ${r.lsn}) and the page change are only in memory. The disk knows nothing yet.`;
    } else if (a === 'Commit') {
      if (!s.open) return { ...s, m: 'No transaction is open. Press Update first.' };
      const t = s.open.tx, r = add(s, { t: 'commit', tx: t }); flush(s); s.open = null;
      s.m = `T${t} commits. The WAL buffer, with the commit record (LSN ${r.lsn}), is written to disk and synced, and then the client gets OK. ${s.pool.lsn > s.file.lsn ? 'The data file is still old. That is safe, because the log can repeat the change.' : 'The data file already has the change from the checkpoint. The commit record makes it final.'}`;
    } else if (a === 'Checkpoint') {
      const dirty = s.pool.lsn > s.file.lsn; add(s, { t: 'checkpoint' }); flush(s); s.file = copy(s.pool);
      s.m = `First the log goes to disk, then the page${dirty ? '' : ' (it had no new changes)'}. This order is the write-ahead rule. ${s.open ? `The data file now contains changes of T${s.open.tx}, which is not committed. If you crash now, recovery must undo them.` : 'A real database can start its next recovery from here, so it has less to repeat.'}`;
    } else {
      const n = s.buf.filter(r => r.t === 'set').length, t = s.open; s.up = false; s.pool = null; s.buf = []; s.open = null;
      s.m = `${bad('Crash.')} The memory is gone: the buffer pool and the WAL buffer. ${n ? `${n} log ${n === 1 ? 'record' : 'records'} of T${t.tx} never reached the disk, but T${t.tx} was not committed, so no promise is broken.${s.log.some(r => r.t === 'set' && r.tx === t.tx) ? ` An earlier change of T${t.tx} is already on disk, so recovery must undo it.` : ''}` : t ? `T${t.tx} was not committed, but its changes are already on disk.` : 'All committed work is in the log.'} Press Recover.`;
    }
    return s;
  };
  V.wal = el => panel(el, {
    title: 'Write-ahead log, crash and recovery', intro: 'One page with two rows, A and B. Repeated updates belong to one transaction until you press Commit.',
    buttons: ['Update', 'Commit', 'Checkpoint', 'Crash', 'Recover', 'Reset'], init: L.walNew, act: L.wal,
    view: s => {
      const pg = p => p ? `<span class="dbig">A ${p.A}, B ${p.B}</span><span>page LSN ${p.lsn}</span>` : '<span class="dbig">lost</span><span>memory is empty</span>';
      const done = [...s.log, ...s.buf].filter(r => r.t === 'commit').map(r => r.tx), rec = r => [`${r.lsn}: ${{ set: `T${r.tx} ${r.row} ${r.from}→${r.to}`, undo: `T${r.tx} undo ${r.row} ${r.from}→${r.to}`, commit: `T${r.tx} commit`, end: `T${r.tx} undone`, checkpoint: 'checkpoint' }[r.t]}`, r.t === 'commit' ? 'on' : r.tx && !done.includes(r.tx) ? 'dash' : ''];
      return cards([card('Buffer pool (memory)', pg(s.pool), !s.pool ? 'off' : s.pool.lsn > s.file.lsn ? 'hot' : ''), card('Data file (disk)', pg(s.file))]) + `<div class="drow"><strong>WAL buffer (memory)</strong>${chips(s.buf.map(rec))}</div><div class="drow"><strong>WAL on disk</strong>${chips(s.log.map(rec))}</div><p>Open transaction: <strong>${s.open ? 'T' + s.open.tx : 'none'}</strong></p>${s.steps ? `<p>What recovery did:</p>${list(s.steps)}` : ''}` +
        cap('A dashed record belongs to a transaction that is not committed: it is still open, or it was undone. LSN is the number of a log record. To keep it simple, recovery here reads the whole log, while a real database starts at the last checkpoint. This is the ARIES style of recovery (InnoDB is similar). PostgreSQL has redo but no undo pass.');
    }
  });

  // ---------- MVCC ----------
  // A snapshot is the list of transactions that were committed when it was taken.
  L.mvccNew = iso => ({ iso, rows: [{ v: 500, xmin: 100, xmax: null }], done: [100], next: 101, t1: null, t2: null, m: `One version exists. Press T1 begin, T1 read, then let T2 update and commit, and read again.` });
  L.mvccSees = (rows, snap, own) => { const ok = x => x !== null && (snap.includes(x) || x === own); return rows.find(r => ok(r.xmin) && !ok(r.xmax)); };
  // What T1 would use for a read now
  L.mvccSnap = s => s.t1 && s.t1.snap && s.iso === 'Repeatable Read' ? s.t1.snap : s.done;
  L.mvcc = (s, a) => {
    s = copy(s); const rr = s.iso === 'Repeatable Read';
    if (a === 'T1 begin') { const again = s.t1; s.t1 = { snap: null, last: null }; s.m = `${again ? 'T1 ends its old transaction and starts a new one.' : 'T1 starts.'} It has no snapshot yet. ${rr ? 'Under Repeatable Read, the first read takes one snapshot for the whole transaction.' : 'Under Read Committed, every statement takes a new snapshot.'}`; }
    if (a === 'T1 read') {
      if (!s.t1) return { ...s, m: 'T1 is not open. Press T1 begin first.' };
      const first = !s.t1.snap, before = s.t1.last; if (first || !rr) s.t1.snap = s.done.slice();
      const r = L.mvccSees(s.rows, s.t1.snap); s.t1.last = r.v;
      s.m = `T1 reads <strong>${r.v}</strong>. ${rr ? first ? 'This read takes the snapshot for the whole transaction.' : 'It uses the snapshot of its first read.' : 'This statement takes a new snapshot.'} ${before !== null && before !== r.v ? 'The value changed inside one transaction. This is a non-repeatable read, and Read Committed allows it.' : r.xmax === null ? 'This version is also the newest.' : s.done.includes(r.xmax) ? `Transaction ${r.xmax} replaced this version, but it committed after the snapshot, so T1 still sees the old one.` : `Transaction ${r.xmax} replaced this version but has not committed, so T1 ignores it. The reader did not wait.`}`;
    }
    if (a === 'T2 update') {
      const isNew = s.t2 === null; if (isNew) s.t2 = s.next++;
      const r = L.mvccSees(s.rows, s.done, s.t2); r.xmax = s.t2; s.rows.push({ v: r.v + 10, xmin: s.t2, xmax: null });
      s.m = `${isNew ? `T2 starts as transaction ${s.t2}. ` : ''}The update does not overwrite ${r.v}. It marks that version with xmax ${s.t2} and adds a new version ${r.v + 10} with xmin ${s.t2}. Only T2 sees it until T2 commits.`;
    }
    if (a === 'T2 commit') {
      if (s.t2 === null) return { ...s, m: 'T2 has nothing to commit. Press T2 update first.' };
      const x = s.t2; s.done.push(x); s.t2 = null; s.m = `Transaction ${x} is committed. No row is changed for this, only the status of ${x}. ${s.t1 && s.t1.snap && rr ? 'T1 keeps its old snapshot, so it does not see the new version.' : s.t1 ? 'The next read of T1 takes a snapshot that includes it.' : 'New snapshots include it.'}`;
    }
    if (a === 'Vacuum') {
      const held = rr && s.t1 && s.t1.snap, dead = s.rows.filter(r => r.xmax !== null && s.done.includes(r.xmax)), gone = dead.filter(r => !held || held.includes(r.xmax)); s.rows = s.rows.filter(r => !gone.includes(r));
      const keep = dead.length - gone.length;
      s.m = `${gone.length ? `Vacuum removes ${gone.length} dead ${gone.length === 1 ? 'version' : 'versions'}.` : 'Vacuum removes nothing.'} ${keep ? `It must keep ${keep} old ${keep === 1 ? 'version' : 'versions'}, because the snapshot of T1 is older than the change. A long transaction makes the table grow.` : gone.length ? 'No open snapshot can see them.' : 'No version is dead for everybody.'}`;
    }
    return s;
  };
  V.mvcc = el => panel(el, {
    title: 'MVCC: versions of one row', intro: 'T1 only reads. T2 updates the row. The isolation level belongs to T1, and T2 uses Read Committed.',
    fields: select('i', 'Isolation', ['Read Committed', 'Repeatable Read']), buttons: ['T1 begin', 'T1 read', 'T2 update', 'T2 commit', 'Vacuum', 'Reset'],
    init: g => L.mvccNew(g('i')), act: L.mvcc,
    view: s => {
      const a = s.t1 && L.mvccSees(s.rows, L.mvccSnap(s)), b = s.t2 !== null && L.mvccSees(s.rows, s.done, s.t2), st = x => x === null ? 'none' : `${x} <small>${s.done.includes(x) ? 'committed' : 'running'}</small>`;
      return grid(['Value', 'xmin (created by)', 'xmax (replaced by)', 'T1 sees', 'T2 sees'], s.rows.map(r => [r.v, st(r.xmin), st(r.xmax), a === r ? '<span class="dnow">yes</span>' : s.t1 ? 'no' : 'not open', b === r ? '<span class="dnow">yes</span>' : s.t2 !== null ? 'no' : 'not open'])) +
        facts([['T1', s.t1 ? s.t1.last === null ? 'open, nothing read yet' : `open, last read ${s.t1.last}` : 'not open'], ['Snapshot of T1', !s.t1 ? 'none' : !s.t1.snap ? 'taken at the next read' : s.iso === 'Repeatable Read' ? `fixed: sees transactions up to ${s.t1.snap[s.t1.snap.length - 1]}` : `new one for every read`], ['T2', s.t2 !== null ? `transaction ${s.t2}, not committed` : 'not open'], ['Versions stored', s.rows.length]]) + cap('“T1 sees” shows what a read would return if T1 ran it now.');
    }
  });

  // ---------- Race ----------
  L.raceSteps = { None: ['load', 'add', 'store'], Mutex: ['lock', 'load', 'add', 'store', 'unlock'], 'Atomic add': ['atomic add'], 'Compare and swap': ['load', 'add', 'compare and swap'] };
  L.raceText = { lock: 'lock the mutex', load: 'load counter into the register', add: 'add 1 in the register', store: 'store the register in counter', unlock: 'unlock the mutex', 'atomic add': 'load, add and store as one step', 'compare and swap': 'if counter is still the old value, store the new one' };
  L.raceNew = fix => ({ fix, counter: 0, owner: null, done: 0, th: [0, 1].map(() => ({ pc: 0, reg: null, old: null, wait: false })), m: fix === 'None' ? 'Try this order: A, B, A, A, B, B.' : 'Try to lose an update now. Choose any order.' });
  L.race = (s, i) => {
    s = copy(s); const t = s.th[i], N = 'Thread ' + 'AB'[i], op = L.raceSteps[s.fix][t.pc], end = () => { t.pc = 0; t.reg = t.old = null; };
    t.wait = false;
    if (op === 'lock') { if (s.owner !== null) { t.wait = true; s.m = `${N} must wait, because thread ${'AB'[s.owner]} holds the lock. It cannot read the counter in the middle of the other update.`; return s; } s.owner = i; s.m = `${N} takes the lock.`; }
    if (op === 'load') { t.reg = t.old = s.counter; s.m = `${N} copies the counter (${s.counter}) into its own register.`; }
    if (op === 'add') { t.reg++; s.m = `${N} adds 1 in its register: ${t.reg}. The counter in memory is still ${s.counter}.`; }
    if (op === 'store') {
      const lost = s.counter !== t.old; s.counter = t.reg; s.done++; s.m = lost ? `${bad('Lost update.')} ${N} writes ${t.reg}, but the counter had changed since its load. The work of the other thread is overwritten.` : `${N} writes ${t.reg} to memory.`;
      if (s.fix === 'None') { end(); return s; }
    }
    if (op === 'unlock') { s.owner = null; end(); s.m = `${N} releases the lock. Its whole update was finished while nobody else could enter.`; return s; }
    if (op === 'atomic add') { s.counter++; s.done++; end(); s.m = `${N} does load, add and store as one step that cannot be interrupted. The counter is ${s.counter}.`; return s; }
    if (op === 'compare and swap') {
      if (s.counter === t.old) { s.counter = t.reg; s.done++; end(); s.m = `The counter is still ${s.counter - 1}, so the swap succeeds. ${N} stores ${s.counter}.`; return s; }
      s.m = `The swap fails: ${N} expected ${t.old}, but the counter is ${s.counter}. Nothing is written. ${N} starts again with a new load.`; t.pc = 0; t.reg = t.old = null; return s;
    }
    t.pc++; return s;
  };
  V.race = el => panel(el, {
    title: 'Two threads run counter++', intro: 'You are the scheduler: decide which thread runs its next step. After its last step, a thread starts another counter++.',
    fields: select('f', 'Fix', Object.keys(L.raceSteps)), buttons: ['Step thread A', 'Step thread B', 'Reset'],
    init: g => L.raceNew(g('f')), act: (s, b) => L.race(s, b.endsWith('A') ? 0 : 1),
    view: s => {
      const lost = s.done - s.counter;
      return cards([...s.th.map((t, i) => card('Thread ' + 'AB'[i], `<ol class="dcode">${L.raceSteps[s.fix].map((o, k) => `<li${k === t.pc ? ' class="now"' : ''}>${L.raceText[o]}</li>`).join('')}</ol><span>Register: <strong>${t.reg === null ? 'empty' : t.reg}</strong>${t.wait ? ', <strong>waiting</strong>' : ''}</span>`, t.wait ? 'hot' : '')), card('Memory', `<span class="dbig">counter = ${s.counter}</span>${s.fix === 'Mutex' ? `<span>lock: ${s.owner === null ? 'free' : 'held by ' + 'AB'[s.owner]}</span>` : ''}`)]) +
        facts([['Finished counter++', s.done], ['Counter should be', s.done], ['Counter is', `<strong>${s.counter}</strong>`], ['Lost updates', lost > 0 ? bad(lost) : 0]]) + cap('The marked line (▸) is the next step of that thread.');
    }
  });

  // ---------- Event loop ----------
  // Work of a request: numbers are ticks, first CPU, then waiting, then CPU. One CPU core for both designs.
  L.loopWork = kind => [...'ABCDEF'].map((n, i) => ({ n, w: kind === 'One CPU-heavy task' && i === 1 ? [8] : [1, 4, 1] }));
  L.loopRun = (work, mode) => {
    const T = work.map(x => ({ n: x.n, w: x.w.slice(), at: 0, wake: 0, end: null })), queue = T.map((_, i) => i), snap = []; let cur = null, t = 0;
    const view = () => snap.push({ t, run: cur === null ? null : T[cur].n, ready: queue.map(i => T[i].n), wait: T.filter(x => x.wake > t).map(x => [x.n, x.wake - t]), done: T.filter(x => x.end !== null).map(x => [x.n, x.end]) });
    view();
    while (T.some(x => x.end === null)) {
      if (cur === null && queue.length) cur = queue.shift();
      view(); snap[snap.length - 1].t = t; // the state during this tick
      const c = cur; t++;
      if (c !== null) {
        const x = T[c]; x.w[0]--;
        if (!x.w[0]) { x.w.shift(); cur = null; if (x.w.length) { x.wake = t + x.w.shift(); } else x.end = t; }
      }
      T.forEach((x, i) => { if (x.wake === t) { x.wake = 0; queue.push(i); } });
      if (mode === 'threads' && cur !== null) { queue.push(cur); cur = null; }
    }
    view(); return snap;
  };
  V.eventloop = el => panel(el, {
    title: 'One event loop or one thread per request', intro: 'Six requests, A to F, arrive together. Both designs have one CPU core. One tick is 1 ms.',
    fields: select('k', 'Work', ['Mostly waiting', 'One CPU-heavy task']), buttons: ['Next tick', 'Run all', 'Reset'],
    init: g => { const w = L.loopWork(g('k')); return { heavy: w[1].w.length === 1, i: 0, loop: L.loopRun(w, 'loop'), th: L.loopRun(w, 'threads'), m: g('k') === 'Mostly waiting' ? 'Each request needs 1 ms of CPU, then waits 4 ms for the database, then needs 1 ms of CPU.' : 'Request B needs 8 ms of CPU without a pause. The others need 1 ms of CPU, 4 ms of waiting and 1 ms of CPU.' }; },
    act: (s, b) => {
      const n = Math.max(s.loop.length, s.th.length) - 1, i = b === 'Run all' ? n : Math.min(n, s.i + 1), end = x => x[x.length - 1], at = x => x[Math.min(i, x.length - 1)], a = at(s.loop), h = at(s.th);
      const avg = x => (end(x).done.reduce((p, q) => p + q[1], 0) / 6).toFixed(1);
      return { ...s, i, m: i === n ? `Finished. Average response time: event loop <strong>${avg(s.loop)} ms</strong>, threads <strong>${avg(s.th)} ms</strong>. ${s.heavy ? 'In the event loop, one long callback made everybody else wait. Move such work to a worker thread or process.' : 'Both are about as fast here, but the event loop needs 1 thread and the other design needs 6. With 10,000 waiting requests this difference decides.'}`
        : `Tick ${i}. ${a.run ? `The loop runs a callback of ${a.run}${s.heavy && a.run === 'B' ? `, and it cannot stop it. ${a.ready.length} ready ${a.ready.length === 1 ? 'request waits' : 'requests wait'}` : ''}.` : a.done.length === 6 ? 'The loop is finished.' : 'The loop has nothing to run and sleeps until a socket is ready.'} ${h.run ? `With threads, the operating system runs thread ${h.run} for one tick.` : h.done.length === 6 ? 'The threads are finished.' : 'All threads are blocked and wait.'}` };
    },
    view: s => {
      const side = (name, x, runs, q, w) => { const v = x[Math.min(s.i, x.length - 1)]; return card(name, `<span>${runs}</span>${chips(v.run ? [[v.run, 'on']] : [], 'nothing')}<span>${q}</span>${chips(v.ready)}<span>${w}</span>${chips(v.wait.map(([n, t]) => [`${n} <small>${t} ms left</small>`, 'dash']))}<span>Done (finished at)</span>${chips(v.done.map(([n, t]) => `${n} <small>${t} ms</small>`), 'none')}`); };
      return cards([side('Event loop, 1 thread', s.loop, 'Running callback', 'Ready queue', 'Waiting sockets'), side('6 threads', s.th, 'Running thread', 'Ready threads', 'Blocked threads')]).replace('dcards', 'dcards wide') + cap('The threads take turns, one tick each. The cost of switching between threads is not shown.');
    }
  });

  // ---------- Generational GC ----------
  // An object is { id, age, live }. from is the survivor space in use now (0 or 1).
  L.GC = { eden: 9, surv: 4, old: 12, promote: 3 };
  L.gcNew = () => ({ eden: [], s: [[], []], from: 0, old: [], id: 1, k: 1, oom: false, pause: 0, copied: 0, total: 0, last: 'none', m: 'The heap is empty. Allocate a few times, drop some references, then run a Minor GC.' });
  const ids = a => a.map(o => o.id).join(', ');
  L.gcMinor = s => {
    const G = L.GC, live = [...s.eden, ...s.s[s.from]].filter(o => o.live), dead = s.eden.length + s.s[s.from].length - live.length, to = [], up = [];
    for (const o of live) { if (o.age + 1 >= G.promote || to.length >= G.surv) up.push(o); else to.push(o); }
    if (s.old.length + up.length > G.old) return false;
    const early = up.filter(o => o.age + 1 < G.promote).length; live.forEach(o => { o.age++; });
    s.old.push(...up); s.eden = []; s.s[s.from] = []; s.from = 1 - s.from; s.s[s.from] = to;
    s.last = 'Minor GC'; s.copied = live.length; s.pause = 1 + live.length; s.total += s.pause;
    s.m = `<strong>Minor GC.</strong> ${live.length} live ${live.length === 1 ? 'object is' : 'objects are'} copied out of Eden and the used survivor space. ${dead} dead ${dead === 1 ? 'object costs' : 'objects cost'} nothing, because dead objects are not touched. ${up.length ? `${up.length} ${up.length === 1 ? 'moves' : 'move'} to the old generation${early ? ` (${early} too early, because the survivor space is full)` : ` after surviving ${G.promote} collections`}.` : ''}`;
    return true;
  };
  L.gcFull = s => {
    const G = L.GC, all = [...s.old, ...s.s[s.from], ...s.eden], live = all.filter(o => o.live), fit = live.slice(0, G.old), rest = o => o.live && !fit.includes(o);
    s.old = fit; s.s[s.from] = s.s[s.from].filter(rest); s.eden = s.eden.filter(rest); const stay = live.length - fit.length; s.last = 'Full GC'; s.copied = live.length; s.pause = 10 + 5 * live.length; s.total += s.pause;
    s.m = `<strong>Full GC.</strong> The whole heap is searched. ${all.length - live.length} dead ${all.length - live.length === 1 ? 'object is' : 'objects are'} removed, and the ${live.length} live ${live.length === 1 ? 'one is' : 'ones are'} moved together in the old generation.${stay ? ` It has no room for ${stay} of them, so they stay in the young generation.` : ''} All application threads stop during this time.`;
  };
  L.gc = (s, a) => {
    s = copy(s);
    if (a === 'Drop some references') {
      const r = L.seeded(1000 + s.k++), young = [...s.eden, ...s.s[s.from]].filter(o => o.live), old = s.old.filter(o => o.live);
      if (!young.length && !old.length) return { ...s, m: 'No object has a reference that could be dropped.' };
      const gone = [...young.filter(() => r() < .6), ...old.filter(() => r() < .35)]; if (!gone.length) gone.push((young[0] || old[0]));
      gone.forEach(o => { o.live = false; }); s.oom = false;
      return { ...s, m: `The program no longer refers to ${gone.length === 1 ? 'object' : 'objects'} ${ids(gone)}. They are dead now, but they still use memory until a collection. Most of them are young: that is the reason for generations.` };
    }
    let pre = '';
    const minor = () => { if (L.gcMinor(s)) return; L.gcFull(s); s.m = 'The old generation has no room for the promoted objects, so the JVM does a Full GC instead. ' + s.m; };
    if (a === 'Minor GC') { minor(); return s; }
    if (a === 'Full GC') { L.gcFull(s); return s; }
    if (s.eden.length + 3 > L.GC.eden) {
      minor(); pre = `Eden has no room for 3 more objects, so a collection starts first. ${s.m} `;
      if (s.eden.length + 3 > L.GC.eden) { s.oom = true; return { ...s, m: `${bad('OutOfMemoryError.')} Even a Full GC did not free enough memory, because everything is still referenced. Drop some references: that is what fixing a memory leak means.` }; }
    }
    const n = [0, 1, 2].map(() => ({ id: s.id++, age: 0, live: true })); s.eden.push(...n); s.oom = false;
    s.m = `${pre}Objects ${ids(n)} are allocated in Eden. This only moves a pointer, so it is very fast.`; return s;
  };
  V.gc = el => panel(el, {
    title: 'A generational heap', intro: 'Each Allocate makes 3 objects. New objects start in Eden. An object that survives 3 collections moves to the old generation.',
    buttons: ['Allocate', 'Drop some references', 'Minor GC', 'Full GC', 'Reset'], init: L.gcNew, act: L.gc,
    view: s => {
      const G = L.GC, ob = o => [`${o.id}${o.live ? '' : ' dead'} <small>age ${o.age}</small>`, o.live ? '' : 'old'], sp = (n, a, max, note) => `<div class="drow"><strong>${n}: ${a.length} of ${max}${note || ''}</strong>${chips(a.map(ob))}</div>`;
      return sp('Eden', s.eden, G.eden) + [0, 1].map(i => sp('Survivor ' + i, s.s[i], G.surv, i === s.from ? ' (in use)' : ' (kept empty for the next copy)')).join('') + sp('Old generation', s.old, G.old) +
        facts([['Last collection', s.last], ['Copied objects', s.copied], ['Pause', `<strong>${s.pause} ms</strong> in this model`], ['All pauses together', s.total + ' ms']]) + cap('The times are invented to show the difference: 1 ms plus 1 ms per copied object for a Minor GC, 10 ms plus 5 ms per live object for a Full GC. HotSpot promotes after at most 15 collections by default. G1, the usual default collector (since Java 27 on every machine), uses the same idea with many small regions.');
    }
  });

  // ---------- Reference counting ----------
  L.rcNew = () => ({ names: {}, obj: {}, id: 1, freed: [], line: '', m: 'No name exists yet. Start with a = [].' });
  L.rcCount = (s, id) => Object.values(s.names).filter(x => x === id).length + Object.values(s.obj).reduce((n, o) => n + o.refs.filter(x => x === id).length, 0);
  L.rc = (s, a) => {
    s = copy(s); s.freed = []; s.line = a;
    // Frees an object whose count is 0, and then the objects that it referred to
    const drop = id => { if (id === undefined || !s.obj[id] || L.rcCount(s, id)) return; const r = s.obj[id].refs; delete s.obj[id]; s.freed.push(+id); r.forEach(drop); };
    const bind = (n, id) => { const was = s.names[n]; s.names[n] = id; if (was !== id) drop(was); }, make = refs => { const id = s.id++; s.obj[id] = { refs }; return id; }, gone = () => s.freed.length ? ` The count of object ${s.freed.join(' and ')} fell to 0, so ${s.freed.length > 1 ? 'they were' : 'it was'} freed at once.` : '';
    const err = n => { s.line = a; s.m = `${bad('NameError:')} the name ${n} does not exist.`; return s; };
    if (a === 'a = []') { const id = make([]); bind('a', id); s.m = `A new list, object ${id}, is made and the name a points to it. Its count is 1.${gone()}`; }
    if (a === 'b = a') { if (!('a' in s.names)) return err('a'); bind('b', s.names.a); s.m = `No list is copied. The name b points to the same object, so its count is now ${L.rcCount(s, s.names.a)}.${gone()}`; }
    if (a === 'del a' || a === 'del b') {
      const n = a[4]; if (!(n in s.names)) return err(n); const id = s.names[n]; delete s.names[n]; drop(id);
      s.m = `del removes the name ${n}, not the object. ${s.obj[id] ? `Object ${id} still has a count of ${L.rcCount(s, id)}${L.rcReach(s).includes(id) ? ', so it stays.' : '. But no name leads to it any more. The remaining reference comes from the cycle, so counting alone never frees it: a leak until the cycle collector runs.'}` : gone().trim()}`;
    }
    if (a === 'Make a cycle') { s.line = 'a = []; b = [a]; a.append(b)'; const x = make([]); bind('a', x); const y = make([x]); bind('b', y); s.obj[x].refs.push(y); s.m = `Object ${x} holds object ${y}, and object ${y} holds object ${x}. Each count is 2: one from a name and one from the other list. Now press del a and del b.${gone()}`; }
    if (a === 'Run gc.collect()') {
      s.line = 'gc.collect()'; const live = L.rcReach(s), dead = Object.keys(s.obj).map(Number).filter(i => !live.includes(i)); dead.forEach(i => delete s.obj[i]); s.freed = dead;
      s.m = dead.length ? `The collector subtracts the references that containers hold to each other. ${dead.length === 1 ? 'Object' : 'Objects'} ${dead.join(' and ')} had no reference left from outside, so ${dead.length === 1 ? 'it is' : 'they are'} freed. It returns ${dead.length}.` : 'Every object can still be reached from a name, so nothing is freed. It returns 0.';
    }
    return s;
  };
  L.rcReach = s => { const seen = [], go = id => { if (!seen.includes(id)) { seen.push(id); s.obj[id].refs.forEach(go); } }; Object.values(s.names).forEach(go); return seen; };
  V.refcount = el => panel(el, {
    title: 'Python names, objects and reference counts', intro: 'A name is only a label on an object. CPython frees an object as soon as its count is 0.',
    buttons: ['a = []', 'b = a', 'del a', 'del b', 'Make a cycle', 'Run gc.collect()', 'Reset'], init: L.rcNew, act: L.rc,
    view: s => {
      const live = L.rcReach(s), O = Object.keys(s.obj).map(Number);
      return `${s.line ? `<p>Last code: <code>${s.line}</code></p>` : ''}<p>Names:</p>${chips(Object.keys(s.names).sort().map(n => [`${n} → object ${s.names[n]}`, 'on']), 'no names')}<p>Objects in memory:</p>` +
        (O.length ? cards(O.map(i => { const by = [...Object.keys(s.names).filter(n => s.names[n] === i).map(n => 'name ' + n), ...O.filter(j => s.obj[j].refs.includes(i)).map(j => 'object ' + j)]; return card('Object ' + i, `<span>list [${s.obj[i].refs.map(r => 'object ' + r).join(', ')}]</span><span class="dbig">count ${L.rcCount(s, i)}</span><span>from ${by.join(' and ')}</span>${live.includes(i) ? '' : '<span><strong>cannot be reached</strong></span>'}`, live.includes(i) ? 'lit' : 'hot'); })) : '<p class="mut">none</p>') +
        (s.freed.length ? `<p>Freed by the last line:</p>${chips(s.freed.map(i => ['object ' + i, 'old']))}` : '') + cap('<code>sys.getrefcount(a)</code> can show 1 more, because the call itself may hold a reference.');
    }
  });

  // ---------- Stack and heap ----------
  // A step is [line, frames, heap, message, bad]. A frame is [name, {variable: value}]. A block is [address, content, state]. These addresses are examples.
  const P1 = '0x5a10', P2 = '0x5a30', M = v => ['main', v];
  L.shPrograms = {
    Correct: { code: ['int *make(int v) {', '    int *p = malloc(sizeof *p);', '    *p = v;', '    return p;', '}', 'int main(void) {', '    int *q = make(7);', '    printf("%d\\n", *q);', '    free(q);', '    q = NULL;', '    return 0;', '}'], steps: [
      [6, [M({ q: '?' })], [], 'main starts. Its frame is on the stack. The pointer q has no value yet.'],
      [7, [M({ q: '?' }), ['make', { v: 7, p: '?' }]], [], 'The call puts a new frame for make on top of the stack.'],
      [2, [M({ q: '?' }), ['make', { v: 7, p: P1 }]], [[P1, '?', 'live']], 'malloc reserves a block on the heap. The variable p is on the stack and holds only the address. Real code must check p for NULL here.'],
      [3, [M({ q: '?' }), ['make', { v: 7, p: P1 }]], [[P1, 7, 'live']], '*p = v follows the address and writes 7 into the heap block.'],
      [4, [M({ q: P1 })], [[P1, 7, 'live']], 'make returns and its frame is gone. The heap block stays, and q now holds its address, so main owns the block.'],
      [8, [M({ q: P1 })], [[P1, 7, 'live']], 'The program prints 7.'],
      [9, [M({ q: P1 })], [[P1, 'not valid', 'freed']], 'free gives the block back to the allocator. q still holds the old address, so it is now a dangling pointer.'],
      [10, [M({ q: 'NULL' })], [[P1, 'not valid', 'freed']], 'q is set to NULL. A mistake would now crash at once instead of using freed memory.'],
      [11, [], [], 'main returns. Every block was freed exactly once.']] },
    Leak: { code: ['void work(void) {', '    int *p = malloc(sizeof *p);', '    *p = 7;', '}', 'int main(void) {', '    work();', '    work();', '    return 0;', '}'], steps: [
      [5, [M({})], [], 'main starts.'],
      [6, [M({}), ['work', { p: '?' }]], [], 'The first call of work gets its own frame.'],
      [2, [M({}), ['work', { p: P1 }]], [[P1, '?', 'live']], 'malloc reserves a block. Only p knows its address.'],
      [3, [M({}), ['work', { p: P1 }]], [[P1, 7, 'live']], 'The value is stored in the block.'],
      [4, [M({})], [[P1, 7, 'leaked']], 'work ends without free. The variable p is gone, so nobody knows the address any more. The block can never be freed: it is leaked.', 1],
      [7, [M({}), ['work', { p: '?' }]], [[P1, 7, 'leaked']], 'The second call starts.'],
      [2, [M({}), ['work', { p: P2 }]], [[P1, 7, 'leaked'], [P2, '?', 'live']], 'malloc cannot reuse the first block, because it was never given back.'],
      [3, [M({}), ['work', { p: P2 }]], [[P1, 7, 'leaked'], [P2, 7, 'live']], 'The value is stored.'],
      [4, [M({})], [[P1, 7, 'leaked'], [P2, 7, 'leaked']], 'A second block is leaked. In a server that runs for weeks, memory grows with every request.', 1],
      [8, [], [], 'The process ends, and only now the operating system takes all memory back. AddressSanitizer or Valgrind would report 2 lost blocks.']] },
    'Use after free': { code: ['int main(void) {', '    int *p = malloc(sizeof *p);', '    *p = 7;', '    free(p);', '    int *q = malloc(sizeof *q);', '    *q = 99;', '    printf("%d\\n", *p);', '    return 0;', '}'], steps: [
      [1, [M({ p: '?', q: '?' })], [], 'main starts with two pointers that have no value yet.'],
      [2, [M({ p: P1, q: '?' })], [[P1, '?', 'live']], 'malloc reserves a block for p.'],
      [3, [M({ p: P1, q: '?' })], [[P1, 7, 'live']], '7 is stored in the block.'],
      [4, [M({ p: P1, q: '?' })], [[P1, 'not valid', 'freed']], 'The block is given back, but p still holds its address. p is a dangling pointer.'],
      [5, [M({ p: P1, q: P1 })], [[P1, '?', 'live']], 'The allocator often reuses the block that was freed last. So q can get the same address as p.'],
      [6, [M({ p: P1, q: P1 })], [[P1, 99, 'live']], '99 is stored through q.'],
      [7, [M({ p: P1, q: P1 })], [[P1, 99, 'live']], 'p is used after free. This is undefined behaviour. Here it could print 99, the data of somebody else. In a server this can leak or damage the data of another user.', 1],
      [8, [], [], 'The program may end without any error, so the bug stays hidden. AddressSanitizer (-fsanitize=address) stops at the exact line.']] },
    'Double free': { code: ['int main(void) {', '    int *p = malloc(sizeof *p);', '    int *q = p;', '    free(p);', '    free(q);', '    return 0;', '}'], steps: [
      [1, [M({ p: '?', q: '?' })], [], 'main starts.'],
      [2, [M({ p: P1, q: '?' })], [[P1, '?', 'live']], 'malloc reserves one block.'],
      [3, [M({ p: P1, q: P1 })], [[P1, '?', 'live']], 'Only the address is copied. There is still one block, but now two pointers seem to own it.'],
      [4, [M({ p: P1, q: P1 })], [[P1, 'not valid', 'freed']], 'The block is freed through p. Now both pointers dangle.'],
      [5, [M({ p: P1, q: P1 })], [[P1, 'freed twice', 'damaged']], 'The same block is freed again. This is undefined behaviour. The allocator could later give one block to two owners. Current glibc usually notices this simple case and aborts the program. One clear owner, such as unique_ptr in C++, prevents it.', 1]] },
    'Return address of a local': { code: ['int *bad(void) {', '    int x = 7;', '    return &x;', '}', 'int main(void) {', '    int *q = bad();', '    printf("%d\\n", *q);', '    return 0;', '}'], steps: [
      [5, [M({ q: '?' })], [], 'main starts.'],
      [6, [M({ q: '?' }), ['bad', { x: '?' }]], [], 'The call puts a frame for bad on the stack.'],
      [2, [M({ q: '?' }), ['bad', { x: 7 }]], [], 'x lives in the frame of bad, not on the heap.'],
      [3, [M({ q: 'address of the old x' })], [], 'bad returns the address of x, but its frame ends here, and x with it. q points into stack space that the next call will use again.', 1],
      [7, [M({ q: 'address of the old x' }), ['printf', { '...': 'may use the same space' }]], [], 'Line 7 reads *q first and then calls printf. Reading *q is undefined behaviour: it may print 7, print garbage or crash. GCC and Clang warn about line 3, where the address is returned, and GCC may even return NULL there, so that the program crashes here. Return the value itself, or use malloc.', 1],
      [8, [], [], 'If the program came this far, it was luck. Compile with -Wall and take the warning seriously.']] }
  };
  V.stackheap = el => panel(el, {
    title: 'Stack and heap, line by line', intro: 'The marked line (▸) has just run. For a call, the function has just started.',
    fields: select('p', 'Program', Object.keys(L.shPrograms)), buttons: ['Next line', 'Reset'],
    init: g => ({ p: L.shPrograms[g('p')], i: -1, m: 'Press Next line to start the program.' }),
    act: s => { const i = s.i + 1; return i >= s.p.steps.length ? { ...s, m: 'The program has ended. Press Reset, or choose another program.' } : { ...s, i, m: (s.p.steps[i][4] ? bad('Bug.') + ' ' : '') + esc(s.p.steps[i][3]) }; },
    view: s => {
      const [ln, fr, hp] = s.i < 0 ? [0, [], []] : s.p.steps[s.i], used = fr.flatMap(f => Object.values(f[1]));
      return `<pre class="dprog"><code>${s.p.code.map((l, i) => `<span${i + 1 === ln ? ' class="now"' : ''}>${i + 1 === ln ? '▸' : ' '} ${String(i + 1).padStart(2)}  ${esc(l)}</span>`).join('\n')}</code></pre><div class="dcards wide">` +
        card('Stack (top first)', fr.length ? fr.slice().reverse().map(([n, v]) => `<div class="drow"><strong>${n}</strong>${chips(Object.entries(v).map(([k, x]) => `${k} = ${x}`), 'no variables')}</div>`).join('') : '<em class="mut">no frames</em>') +
        card('Heap', hp.length ? hp.map(([a, v, st]) => `<div class="drow ${st === 'live' ? 'lit' : st === 'freed' ? 'off' : 'hot'}"><strong>${a}: ${v}</strong><span>${{ live: 'allocated', freed: 'freed', leaked: 'leaked: no pointer to it', damaged: 'heap is damaged' }[st]}${st !== 'live' && used.includes(a) ? ', but a pointer still holds this address' : ''}</span></div>`).join('') : '<em class="mut">no blocks</em>') + '</div>' + cap('“?” means that no value was stored yet. The addresses are short examples.');
    }
  });

  // ---------- Quorum ----------
  L.quNew = (n, w, r) => ({ n, w, r, nodes: [...Array(n)].map(() => ({ v: 0, up: true })), ver: 0, ack: 0, turn: 0, read: [], wrote: [], m: w + r > n ? `W + R = ${w + r} is more than N = ${n}. Every read group must share at least one node with every write group. Press Write, then Read.` : `W + R = ${w + r} is not more than N = ${n}. A read group can miss every node of the last write. Press Write, then Read.` });
  // A write is shown at the moment when W nodes have confirmed it. A read shows the worst case: the R nodes with the oldest data answer first.
  L.quorum = (s, a) => {
    s = copy(s); const up = s.nodes.map((_, i) => i).filter(i => s.nodes[i].up); s.read = []; s.wrote = [];
    if (a.startsWith('Node ')) {
      const i = +a.slice(5) - 1, x = s.nodes[i]; x.up = !x.up; const k = s.nodes.filter(y => y.up).length;
      s.m = `Node ${i + 1} is ${x.up ? `up again. It still has version ${x.v}, because nobody has repaired it` : 'down'}. ${k} of ${s.n} nodes are up, so writes ${k >= s.w ? 'work' : 'fail'} and reads ${k >= s.r ? 'work' : 'fail'}.`; return s;
    }
    if (a === 'Write') {
      s.ver++; const order = up.map((_, k) => up[(k + s.turn) % up.length]), to = order.slice(0, s.w); s.turn += s.w; to.forEach(i => { s.nodes[i].v = s.ver; }); s.wrote = to;
      if (up.length < s.w) s.m = `${bad('The write fails.')} It needs ${s.w} confirmations, but only ${up.length} ${up.length === 1 ? 'node is' : 'nodes are'} up. ${to.length ? `The ${to.length === 1 ? 'node that was' : 'nodes that were'} reached keep version ${s.ver}. Nothing takes it back, so a later read may still find it.` : ''}`;
      else { s.ack = s.ver; s.m = `${good(`Version ${s.ver} is confirmed`)} by ${to.length === 1 ? 'node' : 'nodes'} ${to.map(i => i + 1).sort().join(', ')}. ${s.w < s.n ? 'The other nodes would get it a little later. Here they have not got it yet.' : 'Every node has it.'}`; }
      return s;
    }
    if (up.length < s.r) { s.m = `${bad('The read fails.')} It needs ${s.r} answers, but only ${up.length} ${up.length === 1 ? 'node is' : 'nodes are'} up.`; return s; }
    s.read = up.slice().sort((x, y) => s.nodes[x].v - s.nodes[y].v || x - y).slice(0, s.r); const v = Math.max(...s.read.map(i => s.nodes[i].v)), safe = s.w + s.r > s.n;
    s.got = v;
    s.m = `In the worst case ${s.read.length === 1 ? 'node' : 'nodes'} ${s.read.map(i => i + 1).sort().join(', ')} answer${s.read.length === 1 ? 's' : ''}. The highest version among them is ${v}. ${v < s.ack ? `${bad('This read is stale:')} version ${s.ack} was already confirmed.` : v > s.ack ? 'It comes from a write that was reported as failed. A quorum does not prevent this.' : !s.ack ? `No write is confirmed yet, so version 0 is the right answer.${safe ? '' : ' W + R is not more than N, so after a write there is no guarantee.'}` : safe ? `${good('Fresh.')} This is guaranteed, because W + R &gt; N makes the two groups overlap.` : `It is fresh this time, but that is luck. W + R is not more than N, so there is no guarantee.`}`;
    return s;
  };
  V.quorum = el => panel(el, {
    title: 'Quorum reads and writes', intro: 'Click a node to take it down or bring it back. Changing a slider starts again.',
    fields: slider('n', 'N, replicas', 1, 7, 3) + slider('w', 'W, confirmations for a write', 1, 7, 2) + slider('r', 'R, answers for a read', 1, 7, 2), buttons: ['Write', 'Read'],
    labels: (g, t, el) => { for (const k of 'wr') { const c = el.querySelector(`[data-id="${k}"]`); if (+c.value > g('n')) c.value = g('n'); c.max = g('n'); t(k, g(k)); } t('n', g('n')); },
    init: g => L.quNew(g('n'), g('w'), g('r')), act: L.quorum,
    view: s => `<div class="dcards">${s.nodes.map((x, i) => `<button type="button" class="dcard ${!x.up ? 'off' : s.read.includes(i) || s.wrote.includes(i) ? 'lit' : ''}" data-b="Node ${i + 1}" aria-pressed="${!x.up}" aria-label="Node ${i + 1}, version ${x.v}, ${x.up ? 'up' : 'down'}"><strong>Node ${i + 1}</strong><span class="dbig">v${x.v}</span><span>${!x.up ? 'down' : s.wrote.includes(i) ? 'confirmed the write' : s.read.includes(i) ? 'answered the read' : 'up'}</span></button>`).join('')}</div>` +
      facts([['W + R &gt; N', `${s.w} + ${s.r} &gt; ${s.n}: <strong>${s.w + s.r > s.n ? 'yes, the groups overlap' : 'no, stale reads are possible'}</strong>`], ['Nodes that may be down', `${s.n - s.w} for writes, ${s.n - s.r} for reads`], ['Two writes at once', 2 * s.w > s.n ? 'share a node (2W &gt; N)' : 'may miss each other (2W is not more than N)'], ['Last confirmed version', s.ack]]) +
      cap('Even with W + R &gt; N there are limits: a read during a write may see the old or the new value, writes at the same time need a rule to decide the winner, and a sloppy quorum (a write to substitute nodes) breaks the overlap.')
  });

  // ---------- Raft ----------
  // Node: { up, side, role, term, vote, log: [{ t: term, c: command }], commit, timer, match }. match[i] is what a leader knows about the log of node i.
  const need = 3, r5 = [0, 1, 2, 3, 4], name = i => 'Node ' + (i + 1), names = a => (a.length === 1 ? 'node ' : 'nodes ') + a.map(i => i + 1).join(', ');
  const timer = s => 150 + Math.floor(L.seeded(77 + s.k++)() * 150), lastTerm = n => n.log.length ? n.log[n.log.length - 1].t : 0;
  L.raftNew = () => {
    const s = { k: 0, side: 0, x: 1, n: [], m: 'All nodes are followers. Nobody sends heartbeats, so an election timeout will fire. Press Next step.' };
    s.n = r5.map(() => ({ up: true, side: 0, role: 'follower', term: 0, vote: null, log: [], commit: 0, timer: 0, match: null })); s.n.forEach(n => { n.timer = timer(s); }); return s;
  };
  const down1 = (s, i, term) => { const n = s.n[i]; if (term > n.term) { n.term = term; n.vote = null; } n.role = 'follower'; n.match = null; n.timer = timer(s); };
  L.raftPeers = (s, i) => r5.filter(j => j !== i && s.n[j].up && s.n[j].side === s.n[i].side);
  const extra = (s, l) => { const a = L.raftPeers(s, l).filter(i => s.n[i].log.length > s.n[l].log.length); return a.length ? ` ${names(a).replace('n', 'N')} still ${a.length > 1 ? 'have' : 'has'} an extra entry that was never committed. It goes when the leader sends a different entry for that place, so press Client write.` : ''; };
  // One event in one part of the network. Returns a message, or null if nothing but heartbeats would happen.
  L.raftEvent = (s, g) => {
    const up = r5.filter(i => s.n[i].up && s.n[i].side === g); if (!up.length) return null;
    const by = r => up.filter(i => s.n[i].role === r).sort((a, b) => s.n[b].term - s.n[a].term), cand = by('candidate')[0], lead = by('leader');
    if (cand !== undefined) {
      const c = s.n[cand], peers = L.raftPeers(s, cand), higher = peers.find(i => s.n[i].term > c.term), yes = [cand], why = [];
      if (higher !== undefined) { down1(s, cand, s.n[higher].term); return `${name(cand)} asks for votes, but ${names([higher])} is already in term ${s.n[higher].term}. ${name(cand)} becomes a follower.`; }
      for (const i of peers) {
        const n = s.n[i]; if (c.term > n.term) down1(s, i, c.term);
        const fresh = lastTerm(c) > lastTerm(n) || lastTerm(c) === lastTerm(n) && c.log.length >= n.log.length;
        if (!fresh) why.push(`${names([i])} refuses, because its own log is newer`); else if (n.vote !== null && n.vote !== cand) why.push(`${names([i])} already voted in this term`); else { n.vote = cand; n.timer = timer(s); yes.push(i); }
      }
      if (yes.length >= need) { c.role = 'leader'; c.match = r5.map(i => i === cand ? c.log.length : 0); return `${good(`${name(cand)} is the leader of term ${c.term}.`)} It has ${yes.length} of 5 votes, and 3 are enough. A node votes once per term, so a term cannot have two leaders.`; }
      c.role = 'follower'; c.timer = timer(s);
      return `${name(cand)} gets only ${yes.length} of 5 ${yes.length === 1 ? 'vote' : 'votes'} and needs 3. ${why.length ? why.join('; ').replace(/^n/, 'N') + '.' : 'The other nodes cannot be reached.'} There is no leader. It waits for a new timeout.`;
    }
    if (!lead.length) {
      const i = up.reduce((a, b) => s.n[b].timer < s.n[a].timer ? b : a), n = s.n[i], ms = n.timer; n.role = 'candidate'; n.term++; n.vote = i;
      return `No heartbeat arrived, and ${name(i)} has the shortest timeout (${ms} ms). It becomes a candidate, starts term ${n.term}, votes for itself and asks the others for votes.`;
    }
    const l = lead[lead.length - 1], n = s.n[l], peers = L.raftPeers(s, l), higher = peers.filter(i => s.n[i].term > n.term).sort((a, b) => s.n[b].term - s.n[a].term)[0];
    if (higher !== undefined) { down1(s, l, s.n[higher].term); return `${name(l)} sends a heartbeat and learns that ${names([higher])} is in term ${s.n[higher].term}, which is higher. ${name(l)} steps down. ${lead.length > 1 ? 'Old leaders always lose this way.' : 'A new election follows. (Many systems add a “pre-vote” to avoid this disturbance.)'}`; }
    const last = n.log.length, behind = peers.filter(i => n.match[i] !== last || s.n[i].term !== n.term);
    if (behind.length) {
      let cut = 0; const got = [];
      for (const i of behind) {
        const f = s.n[i]; if (f.term !== n.term || f.role !== 'follower') down1(s, i, n.term); f.timer = timer(s);
        let same = 0; while (same < f.log.length && same < last && f.log[same].t === n.log[same].t) same++;
        // Entries are removed only if the leader has another entry for the same place. Extra entries at the end stay until then.
        if (same < last) { got.push(i); cut += f.log.length - same; f.log = copy(n.log); }
        n.match[i] = last; f.commit = Math.max(f.commit, Math.min(n.commit, last));
      }
      const have = 1 + peers.length;
      return got.length ? `${name(l)} sends its log to ${names(behind)}. ${cut ? `${cut} uncommitted ${cut === 1 ? 'entry' : 'entries'} from an old leader ${cut === 1 ? 'is' : 'are'} removed and replaced. ` : ''}Now ${have} of 5 nodes have the last entry. ${n.commit === last ? 'It is already committed.' : have < need ? 'That is no majority, so it cannot be committed.' : 'That is a majority.'}` : `${name(l)} sends a heartbeat to ${names(behind)}. They accept it as the leader of term ${n.term} and already have all its entries.${extra(s, l)}`;
    }
    let top = last; while (top > n.commit && !(n.log[top - 1].t === n.term && n.match.filter((m, i) => i === l ? true : m >= top).length >= need)) top--;
    if (top > n.commit) { const c = top - n.commit; n.commit = top; return `${good(`${name(l)} commits up to entry ${top}.`)} A majority stores it, so it survives any 2 failures. The leader applies ${c === 1 ? 'the entry' : `${c} entries`} and answers the client.${n.log.slice(top - c, top).some(e => e.t < n.term) ? ` Entries from older terms are committed together with an entry of term ${n.term}.` : ''}`; }
    const old = peers.filter(i => s.n[i].commit < n.commit); if (old.length) { old.forEach(i => { s.n[i].commit = n.commit; }); return `The next heartbeat of ${name(l)} tells ${names(old)} that everything up to entry ${n.commit} is committed. They apply it too.`; }
    return null;
  };
  L.raftIdle = s => {
    const l = r5.filter(i => s.n[i].up && s.n[i].role === 'leader').sort((a, b) => s.n[b].term - s.n[a].term)[0]; if (l === undefined) return 'No node is up.';
    const n = s.n[l], have = 1 + L.raftPeers(s, l).length;
    if (n.commit === n.log.length) return `${name(l)} sends heartbeats, so no timeout fires. ${n.log.length ? 'Every entry of the leader is committed.' : 'Its log is still empty.'}${extra(s, l)} Try Client write or Stop the leader.`;
    return have < need ? `${name(l)} has an entry that is not committed. It reaches only ${have} of 5 nodes and needs 3, so the client gets no OK.` : `The last entry is on ${have} of 5 nodes, but it is from term ${lastTerm(n)} and the leader is in term ${n.term}. A leader commits by counting only entries of its own term, because a majority alone does not protect an older entry. Press Client write: the new entry commits both. (Real systems add an empty entry after each election.)`;
  };
  L.raft = (s, a) => {
    s = copy(s); const lead = r5.filter(i => s.n[i].up && s.n[i].role === 'leader').sort((x, y) => s.n[y].term - s.n[x].term)[0], split = s.n.some(n => n.side);
    if (a === 'Client write') {
      if (lead === undefined) return { ...s, m: 'There is no leader, so the write is refused. The client must try again after the election.' };
      const n = s.n[lead]; n.log.push({ t: n.term, c: 'x=' + s.x++ }); n.match[lead] = n.log.length;
      s.m = `The client sends ${n.log[n.log.length - 1].c} to ${name(lead)}. The leader adds it to its own log as entry ${n.log.length} of term ${n.term}. It is not committed yet, so the client gets no answer.`;
    } else if (a === 'Stop the leader') {
      if (lead === undefined) return { ...s, m: 'There is no leader to stop. Press Next step until one is elected.' };
      const n = s.n[lead]; n.up = false; n.role = 'follower'; n.match = null; const k = s.n.filter(x => x.up).length, big = Math.max(...[0, 1].map(g => s.n.filter(x => x.up && x.side === g).length));
      s.m = `${name(lead)} stops. Its log, term and vote are safe on its disk. The others hear no heartbeat any more. ${big >= need ? `${big} nodes ${split ? 'on one side ' : ''}are left, which is enough for a majority.` : k >= need ? `${k} nodes still run, but the split separates them, and no side has 3 of the 5. No leader is possible until you press Heal.` : `Only ${k} ${k === 1 ? 'node is' : 'nodes are'} left. No majority is possible, so the cluster accepts no writes until you press Heal.`}`;
    } else if (a === 'Split the network (3 and 2)') {
      if (split) return { ...s, m: 'The network is already split. Press Heal first.' };
      const first = lead === undefined ? 0 : lead, second = r5.find(i => i !== first && s.n[i].up) ?? r5.find(i => i !== first); [first, second].forEach(i => { s.n[i].side = 1; });
      s.m = `${name(first)} and ${names([second])} are cut off from the other three. ${lead === undefined ? '' : `${name(lead)} still believes that it is the leader, but with itself it reaches only ${1 + L.raftPeers(s, lead).length} of 5 nodes. `}Try Client write before the other side elects a leader.`;
    } else if (a === 'Heal') {
      const dead = r5.filter(i => !s.n[i].up); if (!split && !dead.length) return { ...s, m: 'Nothing is broken.' };
      s.n.forEach(n => { n.side = 0; if (!n.up) { n.up = true; n.role = 'follower'; n.commit = 0; n.timer = timer(s); } });
      s.m = `${split ? 'All nodes can reach each other again. ' : ''}${dead.length ? `${name(dead[0]).replace(/ .*/, dead.length > 1 ? 's' : '')} ${dead.map(i => i + 1).join(', ')} ${dead.length > 1 ? 'restart' : 'restarts'} with the log from disk and learn${dead.length > 1 ? '' : 's'} the commit index from the leader. ` : ''}Press Next step: a leader with a lower term steps down. If its log has entries that were never committed, they are replaced when the new leader sends its own entries for the same places.`;
    } else {
      for (let j = 0; j < 2; j++) { const g = (s.side + j) % 2, m = L.raftEvent(s, g); if (m) { s.side = (g + 1) % 2; s.m = (split ? `<strong>${g ? 'Side of 2' : 'Side of 3'}:</strong> ` : '') + m; return s; } }
      s.m = L.raftIdle(s);
    }
    return s;
  };
  V.raft = el => panel(el, {
    title: 'Raft with 5 nodes', intro: 'Each Next step is one event. Heal repairs the network and also restarts stopped nodes. During a split, the client writes to the leader with the highest term.',
    buttons: ['Next step', 'Client write', 'Stop the leader', 'Split the network (3 and 2)', 'Heal', 'Reset'], init: L.raftNew, act: L.raft,
    view: s => {
      const split = s.n.some(n => n.side), node = i => { const n = s.n[i]; return card(name(i), `<span class="dbig">${n.up ? n.role[0].toUpperCase() + n.role.slice(1) : 'Stopped'}</span><span>term ${n.term}, commit index ${n.commit}</span>${n.up && n.role === 'follower' ? `<span>timeout ${n.timer} ms</span>` : ''}${chips(n.log.map((e, k) => [`${k + 1}: ${e.c} <small>term ${e.t}</small>`, k < n.commit ? 'on' : 'dash']), 'empty log')}`, !n.up ? 'off' : n.role === 'leader' ? 'lit' : n.role === 'candidate' ? 'hot' : ''); };
      const side = g => cards(r5.filter(i => s.n[i].side === g).map(node));
      return (split ? `<p>Side of 3:</p>${side(0)}<p>Side of 2, cut off:</p>${side(1)}` : side(0)) + cap('Filled entry: this node knows that it is committed. Dashed entry: not committed as far as this node knows.');
    }
  });

  // ---------- Container ----------
  // c is the set of ticked parts: { pid, mnt, net, uts, user, mem, cpu, max }. The host has 4 CPUs and 1,000 MB; other programs use 400 MB.
  L.boxNew = () => ({ used: 0, busy: false, dead: false, m: 'This is an ordinary Linux process, started by root. It sees everything on the host. Tick the parts one at a time.' });
  L.boxAbout = {
    pid: c => c.pid ? `The app is now process 1 in its own PID namespace. The host still sees it as process 4211. ${c.mnt ? '' : 'But <code>ps</code> still lists all host processes, because it reads <code>/proc</code>, and that folder is still the host’s. Tick Mount too.'}` : 'The app shares the process numbers of the host again.',
    mnt: c => c.mnt ? 'The app has its own list of mounts, and its root folder is now the image (the runtime calls <code>pivot_root</code>). The files of the host are out of sight. On the host they are still normal folders.' : 'The app sees the whole file system of the host again.',
    net: c => c.net ? 'The app has its own network interfaces, routes and ports. A new network namespace is empty, so Docker adds a virtual cable (veth pair): one end is eth0 inside, the other end is on the host at the bridge docker0. Two containers can now both use port 80.' : 'The app uses the network interfaces and ports of the host again. This is what <code>--network host</code> does.',
    uts: c => c.uts ? 'The app has its own host name. The host keeps its own.' : 'The app sees the host name of the host again.',
    user: c => c.user ? 'Inside, the app is still root (0). On the host the same process is user 100000, an ordinary user without rights. If the app breaks out, it is not root on the host.' : 'User 0 inside is user 0 on the host. Root in the container is the real root, held back only by removed capabilities, seccomp and similar rules.',
    cpu: c => c.cpu ? 'The cgroup file <code>cpu.max</code> allows 100 ms of CPU time in each period of 100 ms, which is 1 CPU. The app still sees 4 CPUs, so it may start too many threads.' : 'The app may use all 4 CPUs again.'
  };
  L.box = (s, a, c) => {
    s = copy(s); const kill = t => { s.dead = true; s.busy = false; s.used = 0; s.m = `${bad('Killed, exit code 137.')} ${t} 137 is 128 + 9, and 9 is the signal SIGKILL. The app cannot catch it, so it gets no chance to save anything. Press Reset to start again.`; };
    const over = () => c.mem && s.used > c.max;
    if (a === 'mem' || a === 'max') {
      if (s.dead) s.m = 'The process is dead. Press Reset to start again.';
      else if (over()) kill(`The app already uses ${s.used} MB, more than the new limit of ${c.max} MB. The kernel cannot free this memory, so the OOM killer of the cgroup ends the process.`);
      else s.m = c.mem ? `The cgroup file <code>memory.max</code> is ${c.max} MB. It counts the memory of all processes in the group. But <code>free</code> inside still shows the 1,000 MB of the host, because <code>/proc/meminfo</code> does not know the limit.` : a === 'max' ? 'The memory limit is not switched on. Tick the box Memory limit to use this value.' : 'There is no memory limit. The app can use up the memory of the whole host.';
      return s;
    }
    if (s.dead) { s.m = 'The process is dead. Press Reset to start again.'; return s; }
    if (L.boxAbout[a]) { s.m = L.boxAbout[a](c); return s; }
    if (a === 'App allocates 50 MB') {
      s.used += 50;
      if (over()) kill(`The app wants ${s.used} MB, but its limit is ${c.max} MB. The kernel finds nothing it could free, so the OOM killer acts inside this cgroup only. The other programs on the host are not touched.`);
      else if (s.used > 600) kill('The whole host is out of memory, because nothing limits the app. Now the kernel chooses a victim among all processes. Here it is the app, but it could be the database next to it.');
      else s.m = `The app uses ${s.used} MB. ${c.mem ? `The limit is ${c.max} MB, so ${c.max - s.used} MB are left.` : `Without a limit, only the host stops it: ${600 - s.used} MB are free.`}`;
    } else {
      s.busy = true;
      s.m = c.cpu ? '<strong>Throttled, not killed.</strong> Four busy threads use the 100 ms of CPU time in the first 25 ms of each period. Then all of them stop for 75 ms. The app stays alive, but its answers get slow. Look at <code>nr_throttled</code> in <code>cpu.stat</code>.' : 'Four threads use all 4 CPUs of the host. Every other program must now share the CPUs with this app and gets slower. Tick CPU limit.';
    }
    return s;
  };
  L.boxView = (s, c) => ({
    pid: c.pid ? 1 : 4211, ps: c.pid && c.mnt ? ['1 app'] : ['1 systemd', '812 sshd', '1490 postgres', '4211 app'], host: c.uts ? 'web-1' : 'prod-server-7', net: c.net ? 'lo, eth0 172.17.0.2' : 'lo, eth0 10.0.0.7, docker0', root: c.mnt ? '/ of the image' : '/ of the host', uid: '0 (root)',
    hUid: c.user ? '100000 (ordinary user)' : '0 (root)', hNet: c.net ? 'veth pair to docker0' : 'uses eth0 of the host directly', hRoot: c.mnt ? 'a merged overlayfs folder under /var/lib' : '/', cpu: s.dead ? 0 : s.busy ? c.cpu ? 100 : 400 : 0
  });
  V.container = el => {
    const F = [['pid', 'PID'], ['mnt', 'Mount'], ['net', 'Network'], ['uts', 'UTS'], ['user', 'User namespace'], ['mem', 'Memory limit'], ['cpu', 'CPU limit']], cfg = g => ({ ...Object.fromEntries(F.map(([k]) => [k, g(k)])), max: g('max') });
    panel(el, {
      title: 'Turn a process into a container', intro: 'Namespaces change what a process can see. Cgroups limit what it can use. The process itself stays a normal process of the host.',
      fields: F.map(([k, l]) => `<label class="dcheck"><input type="checkbox" data-id="${k}"> ${l}</label>`).join('') + slider('max', 'Memory limit', 50, 500, 200, 50), buttons: ['App allocates 50 MB', 'App uses all CPUs', 'Reset'],
      labels: (g, t) => t('max', g('max') + ' MB'), reset: el => { el.querySelectorAll('[type=checkbox]').forEach(x => { x.checked = false; }); el.querySelector('[type=range]').value = 200; },
      init: L.boxNew, act: (s, b, g) => L.box(s, b, cfg(g)), change: (s, g, id) => L.box(s, id, cfg(g)),
      view: (s, g) => {
        const c = cfg(g), v = L.boxView(s, c), n = ['pid', 'mnt', 'net', 'uts', 'user'].filter(k => c[k]).length;
        return `<div class="dcards wide">${card('What the app sees', s.dead ? '<em class="mut">nothing, it is dead</em>' : facts([['Own process id', v.pid], ['Processes (ps)', v.ps.join(', ')], ['Host name', v.host], ['Network', v.net], ['Root folder', v.root], ['User id', v.uid], ['Memory (free)', '1,000 MB in total'], ['CPUs', 4]]), s.dead ? 'off' : 'lit')}${card('What the host sees', s.dead ? '<span><strong>Process 4211 is gone.</strong></span><span>Exit code 137</span>' : facts([['Process id', '4211'], ['Processes', '1 systemd, 812 sshd, 1490 postgres, 4211 app'], ['Host name', 'prod-server-7'], ['Network of the app', v.hNet], ['Root folder of the app', v.hRoot], ['User id of the app', v.hUid], ['Memory of the app', `${s.used} MB${c.mem ? ` of at most ${c.max} MB` : ', no limit'}`], ['CPU of the app', `${v.cpu}%${c.cpu ? ' of at most 100%' : ', no limit'}${s.busy && c.cpu ? ', <strong>throttled</strong>' : ''}`]]), s.dead ? 'hot' : '')}</div>` +
          `<p>Namespaces in use: <strong>${n} of 5</strong>. Cgroup limits in use: <strong>${c.mem + c.cpu} of 2</strong>.</p>` + cap('Docker uses the PID, Mount, Network and UTS namespaces by default, and also IPC and cgroup namespaces, which are not shown here. The user namespace is off by default, and there is no memory or CPU limit unless you set one. 100% means one full CPU. Simplified: swap and the memory that the program itself needs are ignored.');
      }
    });
  };

  // ---------- Image layers ----------
  // up maps a file to its size in the writable layer, or to null for a whiteout.
  L.layBase = [{ 'os.txt': 5, 'lib.so': 20, 'app.conf': 1 }, { 'app.py': 2, 'app.conf': 1 }];
  const FILES = ['os.txt', 'lib.so', 'app.conf', 'app.py'];
  L.layNew = () => ({ box: [{ id: 1, up: {} }], id: 2, k: { read: 0, change: 0, del: 0 }, mark: null, m: 'One container runs from an image with two layers. Its writable layer is empty. Press Read a file a few times.' });
  // Who answers for a file: 'writable layer', 'layer 2', 'layer 1' or null
  L.layFind = (up, f) => f in up ? up[f] === null ? null : 'writable layer' : f in L.layBase[1] ? 'layer 2' : f in L.layBase[0] ? 'layer 1' : null;
  L.laySize = up => Object.values(up).reduce((a, b) => a + (b || 0), 0);
  L.lay = (s, a) => {
    s = copy(s); s.mark = null; const c = s.box[0], N = c && 'Container ' + c.id;
    const turn = (k, order, ok) => { for (let i = 0; i < order.length; i++) { const f = order[(s.k[k] + i) % order.length]; if (ok(f)) { s.k[k] = (s.k[k] + i + 1) % order.length; return f; } } return null; };
    if (a === 'Start a second container') {
      if (s.box.length > 1) return { ...s, m: 'Two containers are running already. Both use the same image layers.' };
      s.box.push({ id: s.id++, up: {} }); const n = s.box[s.box.length - 1].id;
      s.m = `Container ${n} starts with its own empty writable layer. The image layers are shared and not copied, so it needs 0 MB more disk and starts fast. ${s.box.length > 1 ? `Changes of container ${s.box[0].id} are not visible in it. The other buttons still act on container ${s.box[0].id}.` : 'Nothing that the old container wrote is here.'}`; return s;
    }
    if (!c) return { ...s, m: 'No container is left. Press Start a second container to run a new one from the same image.' };
    const seen = f => L.layFind(c.up, f) !== null;
    if (a === 'Remove the container') {
      const mb = L.laySize(c.up); s.box.shift();
      s.m = `${N} is removed, and its writable layer with it. ${mb ? `${bad(`${mb} MB of changes are lost.`)} Data that must survive belongs in a volume.` : 'It held no file data.'} The image layers stay on the disk.${s.box.length ? ` The buttons now act on container ${s.box[0].id}.` : ''}`; return s;
    }
    if (a === 'Read a file') {
      const f = turn('read', FILES, () => true), by = L.layFind(c.up, f); s.mark = [f, by || 'writable layer'];
      s.m = by ? `${N} reads <strong>${f}</strong>. The search goes from top to bottom, and <strong>${by}</strong> answers. ${by === 'writable layer' ? 'It has the changed copy, which hides the one in the image.' : f === 'app.conf' ? 'Layer 1 has this file too, but the upper one hides it.' : 'No copy is made for reading.'}` : `${N} reads <strong>${f}</strong>: ${bad('no such file.')} The writable layer has a whiteout for it, so the search stops there, although the image still has the file.`; return s;
    }
    if (a.startsWith('Change')) {
      const f = turn('change', ['lib.so', 'app.conf', 'app.py', 'os.txt'], seen); if (!f) return { ...s, m: 'All files are deleted in this container. Remove it and start a new one, or press Reset.' };
      const by = L.layFind(c.up, f), mb = L.layBase[by === 'layer 2' ? 1 : 0][f]; s.mark = [f, 'writable layer'];
      if (by === 'writable layer') { s.m = `${N} changes <strong>${f}</strong> again. The copy is already in the writable layer, so it is changed there. Nothing new is copied.`; return s; }
      c.up[f] = mb; s.m = `${N} changes one byte of <strong>${f}</strong>. Image layers are read-only, so overlayfs first copies the whole file (${mb} MB) from ${by} to the writable layer. This is a <strong>copy-up</strong>. The first write to a big file is therefore slow.`; return s;
    }
    const f = turn('del', FILES, seen); if (!f) return { ...s, m: 'All files are deleted in this container already.' };
    const was = c.up[f]; c.up[f] = null; s.mark = [f, 'writable layer'];
    s.m = `${N} deletes <strong>${f}</strong>. The image cannot change, so a <strong>whiteout</strong> (a marker file) in the writable layer hides it. ${was ? `The changed copy of ${was} MB is freed, but the` : 'The'} image does not get smaller. For the same reason, RUN rm in a later Dockerfile step does not shrink an image.`; return s;
  };
  V.layers = el => panel(el, {
    title: 'Image layers and copy-on-write', intro: 'overlayfs puts the layers on top of each other. The container sees one merged folder. Each button takes the next file in turn.',
    buttons: ['Read a file', 'Change a file (copy-up)', 'Delete a file (whiteout)', 'Start a second container', 'Remove the container', 'Reset'], init: L.layNew, act: L.lay,
    view: s => {
      const hit = (l, f) => s.mark && s.mark[0] === f && s.mark[1] === l, img = L.layBase.reduce((n, l) => n + L.laySize(l), 0), extra = s.box.reduce((n, c) => n + L.laySize(c.up), 0);
      const lay = i => `<div class="drow"><strong>Image layer ${i + 1}, read-only${i ? '' : ' (bottom)'}</strong>${chips(Object.entries(L.layBase[i]).map(([f, mb]) => [`${f} <small>${mb} MB</small>`, hit('layer ' + (i + 1), f) ? 'on' : '']))}</div>`;
      return `<div class="dcards wide">${s.box.map((c, i) => card('Container ' + c.id, `<span>Merged view:</span>${chips(FILES.filter(f => L.layFind(c.up, f)).map(f => `${f} <small>${L.layFind(c.up, f)}</small>`), 'no files')}<span>Writable layer, ${L.laySize(c.up)} MB:</span>${chips(Object.entries(c.up).map(([f, mb]) => [mb === null ? `${f} whiteout` : `${f} <small>${mb} MB</small>`, !i && hit('writable layer', f) ? 'on' : mb === null ? 'dash' : '']))}`, i ? '' : 'lit')).join('') || '<p class="mut">No container.</p>'}</div>${lay(1)}${lay(0)}` +
        facts([['Image, stored once', `${img} MB`], ['Writable layers', `${extra} MB`], ['Disk space in total', `<strong>${img + extra} MB</strong>`], ['If every container had a full copy', `about ${img * s.box.length} MB`]]);
    }
  });
})();
