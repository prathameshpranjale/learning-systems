(function () {
  const T = window.TOPICS, KEY = 'interview-prep', $ = (s, r) => (r || document).querySelector(s), main = $('#main'), nav = $('#nav');
  const S = Object.assign({ read: {}, quiz: {}, wrong: {}, qa: {}, sql: {}, solved: {}, known: {}, due: {}, tests: [] }, load());
  let timer = null, keys = null, level = 'all', hot = false, started = false;
  const calm = !window.matchMedia || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ic = n => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;
  const ring = p => `<svg class="ring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15"/><circle class="v" cx="18" cy="18" r="15" pathLength="100" style="stroke-dashoffset:${100 - p}"${p ? '' : ' opacity="0"'}/></svg>`;
  const LOGO = '<svg class="logo" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9"/><path d="M8 10h9a4 4 0 0 1 0 8h-2a3 3 0 0 0 0 6h9"/><circle cx="8" cy="10" r="3"/><circle class="e" cx="24" cy="24" r="3"/></svg>';
  function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
  function store() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* storage blocked: progress lasts until the tab closes */ } }
  function save() { store(); document.dispatchEvent(new Event('progress')); }
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const readCount = t => t.lessons.filter((_, i) => S.read[t.id + '/' + i]).length;
  const pool = ts => ts.flatMap(t => t.quiz.map((q, i) => Object.assign({ key: t.id + '/' + i, topic: t }, q)));
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

  const PLAN = [
    ['Week 1: how computers talk', ['networks', 'dns', 'tcp-udp', 'http-https']],
    ['Week 2: daily tools', ['linux', 'sql']],
    ['Week 3: building services', ['api-design', 'microservices', 'system-design']],
    ['Week 4: AI engineering', ['llm-rag', 'llm-architecture', 'ai-tools']],
    ['Week 5: design and practice aloud', ['lld-patterns', 'case-studies']],
    ['Weeks 6 to 9: system design from the lowest level', ['cpu-memory', 'concurrency', 'containers', 'storage-engines', 'caching', 'distributed-systems']],
    ['Weeks 10 and 11: inside the languages', ['python', 'java', 'c-cpp']],
    ['Weeks 12 to 14: the coding round', ['dsa']]
  ].map(([name, ids]) => [name, ids.map(id => T.find(t => t.id === id)).filter(Boolean)]).filter(p => p[1].length);
  const ORDER = PLAN.flatMap(p => p[1]);
  // Short names for the menu and the drawing on the home page. Page titles stay complete.
  const SHORT = { networks: 'Networks', linux: 'Linux', sql: 'SQL and databases', 'system-design': 'System design', 'llm-rag': 'LLMs and RAG', 'llm-architecture': 'LLM architecture', 'ai-tools': 'AI tools and agents', 'lld-patterns': 'Low-level design', 'case-studies': 'Case studies', 'api-design': 'API design', 'cpu-memory': 'CPU and memory', concurrency: 'Concurrency', containers: 'Docker', 'http-https': 'HTTP and TLS', 'storage-engines': 'Storage engines', caching: 'Caching', 'distributed-systems': 'Distributed systems', python: 'Python', java: 'Java and the JVM', 'c-cpp': 'C and C++', dsa: 'Algorithms' };
  const short = t => SHORT[t.id] || t.title;
  // Seven areas. Each has one colour (data-zone in style.css) that follows its topics through the menu, the lessons and the quiz.
  // The home page draws them as one system: a request comes in on the left and ends on a disk.
  const MAP = [
    ['whole', 'Design the whole system', ['system-design', 'distributed-systems', 'case-studies']],
    ['net', 'A request travels', ['networks', 'dns', 'tcp-udp', 'http-https']],
    ['svc', 'Services answer', ['api-design', 'microservices', 'caching']],
    ['data', 'Data is kept', ['sql', 'storage-engines']],
    ['code', 'Your code runs', ['dsa', 'python', 'java', 'c-cpp', 'lld-patterns']],
    ['host', 'On a machine', ['linux', 'containers', 'concurrency', 'cpu-memory']],
    ['ai', 'With a model', ['llm-architecture', 'llm-rag', 'ai-tools']]
  ];
  // Coding problems. The same one can stand in several lessons: "solved" belongs to its id, not to its place.
  const GROUPS = [['dsa', 'Algorithms'], ['concurrency', 'Multithreading'], ['lld-patterns', 'SOLID and design'], ['python', 'Python'], ['java', 'Java'], ['c-cpp', 'C and C++']].filter(g => T.some(t => t.id === g[0] && t.lessons.some(l => l.problems)));
  const uniq = ps => ps.filter((p, i) => ps.findIndex(q => q.id === p.id) === i);
  const ALL = uniq(GROUPS.flatMap(([id]) => T.find(t => t.id === id).lessons.flatMap(l => l.problems || [])));
  const solved = ps => ps.filter(p => S.solved[p.id]).length;
  // Concepts: a net of short pages. "needs" says what a concept builds on; "deeper" is the same link read backwards.
  const C = window.CONCEPTS || {}, CIDS = Object.keys(C).filter(id => C[id].s);
  for (const id in C) C[id].deeper = [];
  for (const id in C) C[id].needs.forEach(n => C[n].deeper.push(id));
  for (const id in C) C[id].see = C[id].see.filter(x => !C[id].needs.includes(x) && !C[id].deeper.includes(x));
  const czone = id => zone(T.find(t => t.id === C[id].t)), known = ids => ids.filter(id => S.known[id]).length;
  const inTopic = t => CIDS.filter(id => C[id].t === t.id);
  const zone = t => (MAP.find(m => m[2].includes(t.id)) || ['whole'])[0];
  const pct = t => Math.round(readCount(t) / t.lessons.length * 100);
  const minutes = (t, left) => t.lessons.reduce((n, l, i) => n + (left && S.read[t.id + '/' + i] ? 0 : l.minutes), 0);
  const hours = m => m < 60 ? m + ' min' : plural(Math.round(m / 60), 'hour');

  // The menu is built once and then only updated, so that its rings and marks can move smoothly
  function buildNav() {
    const item = (h, k, i, l, z) => `<a class="item" href="${h}" data-k="${k}"${z ? ` data-zone="${z}"` : ''}>${ic(i)}<span>${l}</span><span class="n"></span></a>`;
    nav.innerHTML = `<a class="brand" href="#/">${LOGO}<span>Learning Systems</span></a><div class="menu">` + item('#/', '', 'house', 'Home') +
      PLAN.map(([name, ts]) => { const [wk, about] = name.split(': '); return `<details class="wk"><summary>${ic('chevron-right')}<span><b>${cap(about)}</b><small>${wk}</small></span><span class="n"></span></summary><div>${ts.map(t => item('#/t/' + t.id, t.id, t.id, esc(short(t)), zone(t))).join('')}</div></details>`; }).join('') +
      '<h2>Explore</h2>' + item('#/map', 'map', 'waypoints', 'Concept map') + '<h2>Practice</h2>' + item('#/review', 'review', 'calendar-check', 'Daily review') + item('#/problems', 'problems', 'list-checks', 'Coding problems') + item('#/lab/0', 'lab', 'table', 'SQL lab') + item('#/test', 'test', 'timer', 'Mock test') + item('#/mistakes', 'mistakes', 'rotate-ccw', 'My mistakes') + '</div>';
  }
  const cap = s => s[0].toUpperCase() + s.slice(1);
  function drawNav(cur) {
    if (!nav.firstChild) buildNav();
    const n0 = nextUp(), open = T.some(t => t.id === cur) ? cur : cur === '' && n0 ? n0[0].id : null;
    nav.querySelectorAll('.item').forEach(a => {
      const k = a.dataset.k, t = T.find(x => x.id === k), n = $('.n', a);
      k === cur ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
      if (t) {
        const p = pct(t), v = $('.v', n); a.classList.toggle('full', p === 100);
        if (!v) n.innerHTML = ring(p) + ic('check') + '<span class="sr"></span>'; else { v.style.strokeDashoffset = 100 - p; p ? v.removeAttribute('opacity') : v.setAttribute('opacity', 0); }
        $('.sr', n).textContent = `${readCount(t)} of ${t.lessons.length} lessons read`; a.title = $('.sr', n).textContent;
      } else n.textContent = k === 'map' ? known(CIDS) + '/' + CIDS.length : k === 'review' ? dueNow().length || '' : k === 'problems' ? solved(ALL) + '/' + ALL.length : k === 'lab' ? Object.keys(S.sql).length + '/' + LAB.tasks.length : k === 'mistakes' ? Object.keys(S.wrong).length || '' : '';
    });
    nav.querySelectorAll('.wk').forEach((d, i) => {
      const ts = PLAN[i][1], n = ts.reduce((a, t) => a + readCount(t), 0), m = ts.reduce((a, t) => a + t.lessons.length, 0);
      $('summary .n', d).textContent = Math.floor(n / m * 100) + '%'; if (ts.some(t => t.id === open)) d.open = true;
    });
    const on = $('.item[aria-current]', nav), box = $('.menu', nav);
    if (on) { const a = on.getBoundingClientRect(), b = box.getBoundingClientRect(); if (a.top < b.top || a.bottom > b.bottom) box.scrollTop += a.top - b.top - b.height / 2; }
  }
  // The first lesson that is not read yet, in the order of the plan
  function nextUp() { for (const t of ORDER) { const i = order(t).find(i => !S.read[t.id + '/' + i]); if (i !== undefined) return [t, i]; } return null; }

  // The bar at the top: where you are, search, theme
  function setTop(t, leaf, title) {
    $('#crumbs').innerHTML = (t ? `<a href="#/t/${t.id}">${ic(t.id)}<span>${esc(short(t))}</span></a>` : '') + (leaf ? (t ? ic('chevron-right') : '') + `<span>${esc(leaf)}</span>` : '');
    document.body.dataset.zone = t ? zone(t) : 'whole';
    document.title = (title ? title + ' | ' : '') + 'Learning Systems';
  }

  function home() {
    const next = nextUp(), all = ORDER.reduce((n, t) => n + minutes(t), 0), left = ORDER.reduce((n, t) => n + minutes(t, true), 0);
    const total = ORDER.reduce((n, t) => n + t.lessons.length, 0), read = ORDER.reduce((n, t) => n + readCount(t), 0), last = S.tests[S.tests.length - 1], wrong = Object.keys(S.wrong).length;
    const due = dueNow().length, cur = Math.max(0, PLAN.findIndex(p => next && p[1].includes(next[0]))), weeks = PLAN.map(([name, ts]) => {
      const [wk, about] = name.split(': '), n = ts.reduce((a, t) => a + readCount(t), 0), m = ts.reduce((a, t) => a + t.lessons.length, 0), rest = ts.reduce((a, t) => a + minutes(t, true), 0), now = next && ts.includes(next[0]);
      return `<li class="${n === m ? 'full' : now ? 'now' : ''}"><i class="dot">${n === m ? ic('check') : ''}</i><div class="wk1"><small>${wk}</small><h3>${cap(about)}</h3></div><p class="chips">${ts.map(t => { const q = S.quiz[t.id]; return `<a class="chip" data-zone="${zone(t)}" href="#/t/${t.id}">${ic(t.id)}${esc(short(t))}${q ? `<small>quiz ${q.best}/${q.total}</small>` : ''}</a>`; }).join('')}</p><p class="wr"><b>${rest ? hours(rest) + (n ? ' left' : '') : 'All read'}</b><span>${n} of ${m} lessons</span></p></li>`;
    });
    const row = id => { const t = T.find(x => x.id === id); if (!t) return ''; const p = pct(t), now = next && next[0] === t; return `<a class="node${p === 100 ? ' full' : ''}${now ? ' now' : ''}" href="#/t/${t.id}">${ic(t.id)}<span>${esc(short(t))}${now ? `<small>${read ? 'You are here' : 'Start here'}</small>` : ''}</span><em>${p === 100 ? ic('check') : readCount(t) + '/' + t.lessons.length}</em></a>`; };
    main.innerHTML = `<section class="stage"><div class="intro"><div><h1>Learn how systems work</h1><p>From the first packet on the wire to a design you can defend in an interview. Read a lesson, take the quiz, explain it aloud.</p>
      ${next ? `<a class="cta" data-zone="${zone(next[0])}" href="#/t/${next[0].id}/${next[1]}"><span class="tile">${ic(next[0].id)}</span><span><small>${read ? 'Continue with' : 'Start with'} ${esc(short(next[0]))}</small><b>${esc(next[0].lessons[next[1]].title)}</b></span><span class="go">${ic('arrow-right')}</span></a>` : `<a class="cta" href="#/test"><span class="tile">${ic('graduation-cap')}</span><span><small>You have read every lesson</small><b>Take a mock test</b></span><span class="go">${ic('arrow-right')}</span></a>`}</div>
      <div class="total">${ring(read / total * 100)}<p><b>${read && read < total / 100 ? '<1' : Math.floor(read / total * 100)}%</b><span>${read} of ${total} lessons</span></p><p class="left">${left ? `About ${hours(left)} of reading ${read ? 'left' : 'in all'}` : 'All lessons read'}</p></div></div>
      <div class="map" role="group" aria-label="All topics as one system">${MAP.map(([k, l, ids]) => { const ts = ids.map(id => T.find(x => x.id === id)).filter(Boolean), n = ts.reduce((a, t) => a + readCount(t), 0), m = ts.reduce((a, t) => a + t.lessons.length, 0); return `<section class="zone z-${k}" data-zone="${k}"><h2>${l}<span>${Math.floor(n / m * 100)}%</span></h2><div>${ids.map(row).join('')}</div><i class="meter"><i style="width:${n / m * 100}%"></i></i></section>`; }).join('')}</div></section>
      ${due ? `<a class="duebar" href="#/review"><span class="tile">${ic('calendar-check')}</span><span><b>${plural(due, 'question')} to review today</b><small>They come back just before you would forget them.</small></span>${ic('arrow-right')}</a>` : ''}<h2 class="big">Your plan</h2><p class="lead">${left === all ? 'An hour a day covers the reading in about twelve weeks. Coding problems need extra time.' : left ? 'This is your part now. Each part builds on the one before.' : 'You finished the whole plan.'}</p><ol class="plan">` +
      weeks[cur] + `</ol><details class="allweeks"><summary>See the whole plan: ${weeks.length} parts</summary><ol class="plan">${weeks.join('')}</ol></details><h2 class="big">Explore and practice</h2><div class="trio four">
      <a class="pcard wide" data-zone="whole" href="#/map"><span class="tile">${ic('waypoints')}</span><b>Concept map</b><span>Every topic as a few clear steps. Open an idea, see what comes before it, and go as deep as you like, with code in five languages.</span><em>${known(CIDS)} of ${CIDS.length} understood</em></a>
      <a class="pcard" data-zone="code" href="#/problems"><span class="tile">${ic('list-checks')}</span><b>Coding problems</b><span>LeetCode problems by pattern, with the key idea of each.</span><em>${solved(ALL)} of ${ALL.length} solved</em></a>
      <a class="pcard" data-zone="data" href="#/lab/0"><span class="tile">${ic('table')}</span><b>SQL lab</b><span>Write real queries against a small shop database in your browser.</span><em>${Object.keys(S.sql).length} of ${LAB.tasks.length} tasks solved</em></a>
      <a class="pcard" data-zone="svc" href="#/test"><span class="tile">${ic('timer')}</span><b>Mock test</b><span>Mixed questions, one minute each, answers at the end.</span><em>${last ? `Last result: ${last.score} of ${last.total} on ${esc(last.date)}` : 'Not taken yet'}</em></a>
      <a class="pcard" data-zone="ai" href="#/mistakes"><span class="tile">${ic('rotate-ccw')}</span><b>My mistakes</b><span>Questions you got wrong, until you answer them correctly.</span><em>${wrong ? plural(wrong, 'question') + ' to review' : 'Nothing to review'}</em></a></div>`;
  }

  const tabs = (t, tab) => `<div class="tabs">${[['', 'Lessons', t.lessons.length], ...(t.lessons.some(l => l.b) ? [['/plain', 'In plain words']] : []), ['/quiz', 'Quiz', t.quiz.length], ['/qa', 'Interview questions', t.qa.length], ['/concepts', 'Concepts', inTopic(t).length], ['/real', 'Real world']].map(([p, l, n]) => `<a href="#/t/${t.id}${p}"${tab === l ? ' aria-current="page"' : ''}>${l}${n ? ` <small>${n}</small>` : ''}</a>`).join('')}</div>`;
  const head = (t, tab) => `<header class="mini"><span class="tile">${ic(t.id)}</span><h1 class="small">${esc(t.title)}</h1></header>${tabs(t, tab)}`;

  // One row per problem. home: where a task lives that is not on LeetCode.
  const prob = (p, home) => `<li class="prob" data-p="${p.id}"><button type="button" class="tick" aria-pressed="false">${ic('check')}</button><div class="pt">${p.s ? `<a href="https://leetcode.com/problems/${p.s}/" target="_blank" rel="noopener noreferrer"><small>${p.id}</small><span>${p.t}${ic('external-link')}<span class="sr">(opens LeetCode)</span></span></a>` : home ? `<a href="${home}">${p.t}</a>` : `<b>${p.t}</b>`}</div><span class="tags">${p.core ? '<span class="tag core">Do first</span>' : ''}${p.paid ? '<span class="tag">Premium</span>' : ''}${p.s ? '' : '<span class="tag">Not on LeetCode</span>'}<span class="tag d-${p.d}">${p.d}</span></span><button type="button" class="key" aria-expanded="false">${ic('lightbulb')}Key idea</button><div class="idea" hidden><p>${p.h}</p>${p.f ? `<p><b>Follow-up:</b> ${p.f}</p>` : ''}</div></li>`;
  function bindProbs(box, cur, changed) {
    box.querySelectorAll('.prob').forEach(li => {
      const id = li.dataset.p, b = $('.tick', li), h = $('.key', li), name = $('.pt', li).textContent.replace('(opens LeetCode)', '');
      const draw = () => { const on = !!S.solved[id]; li.classList.toggle('done', on); b.setAttribute('aria-pressed', on); b.setAttribute('aria-label', 'Solved: ' + name); b.title = on ? 'Solved. Click to undo' : 'Mark as solved'; };
      draw(); b.onclick = () => { S.solved[id] ? delete S.solved[id] : S.solved[id] = 1; save(); draw(); drawNav(cur); changed && changed(); };
      h.onclick = () => { const i = $('.idea', li); i.hidden = !i.hidden; h.setAttribute('aria-expanded', !i.hidden); };
    });
  }
  // In a lesson: the build leaves one empty place per block of problems
  function lessonProbs(t, l) {
    let from = 0;
    main.querySelectorAll('.read .probs').forEach(box => {
      const ps = l.problems.slice(from, from += +box.dataset.n);
      const count = document.createElement('p'), ul = document.createElement('ul'), draw = () => { count.textContent = `${solved(ps)} of ${ps.length} solved`; };
      count.className = 'pcount'; ul.className = 'plist'; ul.innerHTML = ps.map(p => prob(p)).join(''); box.replaceChildren(count, ul); draw(); bindProbs(ul, t.id, draw);
    });
  }
  let pf = { g: 'all', d: 'all', core: false, open: false };
  function problems() {
    const fits = p => (pf.d === 'all' || p.d === pf.d) && (!pf.core || p.core) && (!pf.open || !S.solved[p.id]);
    const of = id => uniq(T.find(t => t.id === id).lessons.flatMap(l => l.problems || [])), base = pf.g === 'all' ? ALL : of(pf.g), seen = new Set();
    const parts = GROUPS.filter(g => pf.g === 'all' || g[0] === pf.g).flatMap(([id, name]) => { const t = T.find(x => x.id === id); return order(t).map(i => { const l = t.lessons[i], ps = uniq(l.problems || []).filter(p => !seen.has(p.id) && seen.add(p.id)); return { t, i, name, l, all: ps, ps: ps.filter(fits) }; }); }).filter(x => x.ps.length);
    const seg = (n, label, vs) => `<div class="seg" role="radiogroup" aria-label="${label}">${vs.map(([v, l, c]) => `<label><input type="radio" name="${n}" value="${v}"${pf[n] === v ? ' checked' : ''}><span>${l}${c === undefined ? '' : ` <small>${c}</small>`}</span></label>`).join('')}</div>`;
    main.innerHTML = `<h1>Coding problems</h1><p class="lead">Interview problems by pattern. Try each one for 25 minutes before you open the key idea, then explain your solution and its cost aloud.</p>
      <div class="pbar"><p><b></b><span></span></p><i class="meter"><i></i></i></div>
      <div class="pfil">${seg('g', 'Area', [['all', 'All', ALL.length], ...GROUPS.map(([id, n]) => [id, n, of(id).length])])}${seg('d', 'Difficulty', [['all', 'All levels'], ['Medium', 'Medium'], ['Hard', 'Hard']])}
      <label class="pill"><input type="checkbox" name="core"${pf.core ? ' checked' : ''}><span>Do first <small>${base.filter(p => p.core).length}</small></span></label><label class="pill"><input type="checkbox" name="open"${pf.open ? ' checked' : ''}><span>Not solved yet</span></label></div>` +
      (parts.map(x => `<section class="pgroup" data-zone="${zone(x.t)}"><h2><a href="#/t/${x.t.id}/${x.i}">${esc(x.l.title)}${ic('arrow-right')}</a><small></small></h2><ul class="plist">${x.ps.map(p => prob(p, `#/t/${x.t.id}/${x.i}`)).join('')}</ul></section>`).join('') || '<div class="empty"><h2>No problems match</h2><p>Choose another level, or turn off “Do first” and “Not solved yet”.</p></div>') +
      '<p class="mut">Links open leetcode.com. Problems marked “Premium” need a paid LeetCode account. Your “Solved” marks stay in this browser.</p>';
    const draw = () => { const n = solved(base); $('.pbar b').textContent = `${n} of ${base.length}`; $('.pbar span').textContent = ' solved'; $('.pbar .meter i').style.width = n / base.length * 100 + '%'; main.querySelectorAll('.pgroup').forEach((s, i) => { $('h2 small', s).textContent = `${solved(parts[i].all)} of ${parts[i].all.length}`; }); };
    draw(); bindProbs(main, 'problems', draw);
    main.querySelectorAll('.pfil input').forEach(e => e.onchange = () => { pf[e.name] = e.type === 'checkbox' ? e.checked : e.value; const y = scrollY; problems(); scrollTo(0, y); $(`.pfil [name=${e.name}]${e.type === 'radio' ? ':checked' : ''}`).focus({ preventScroll: true }); });
  }

  function realWorld(t) {
    const cards = t.lessons.map((l, i) => { const d = document.createElement('div'); d.innerHTML = l.html; return [l, i, [...d.querySelectorAll('.real')].map(x => { x.querySelector('h3').remove(); return x.outerHTML; }).join('')]; }).filter(c => c[2]);
    main.innerHTML = head(t, 'Real world') + '<p class="lead">Use these when an interviewer asks “where have you seen this?” or “what can go wrong?”.</p>' +
      (cards.map(([l, i, h]) => `<section class="story"><h2><a href="#/t/${t.id}/${i}">${esc(l.title)}${ic('arrow-right')}</a></h2>${h}</section>`).join('') || '<p>No examples yet.</p>');
    stories();
  }

  // Reading order: the mock interview comes last, whatever its position in the file (progress is saved by file position)
  const isMock = l => l.title.startsWith('Mock interview');
  const order = t => t.lessons.map((l, i) => i).sort((a, b) => isMock(t.lessons[a]) - isMock(t.lessons[b]) || a - b);

  function topic(t) {
    const o = order(t), next = o.find(i => !S.read[t.id + '/' + i]), n = readCount(t), q = S.quiz[t.id];
    main.innerHTML = `<header class="hero">${ic(t.id)}<div><span class="tile">${ic(t.id)}</span><h1>${esc(t.title)}</h1><p>${esc(t.summary)}</p>
      <p class="two-btn">${next === undefined ? `<a class="btn primary" href="#/t/${t.id}/quiz">Take the quiz${ic('arrow-right')}</a>` : `<a class="btn primary" href="#/t/${t.id}/${next}">${n ? 'Continue' : 'Start'} with lesson ${o.indexOf(next) + 1}${ic('arrow-right')}</a>`}${t.lessons.some(l => l.b) ? ` <a class="btn" href="#/t/${t.id}/plain">${ic('message-circle')}Get the idea first</a>` : ''}</p></div>
      <dl><div><dt>Read</dt><dd>${n}<small> of ${t.lessons.length}</small></dd></div><div><dt>${n ? 'Time left' : 'Time'}</dt><dd>${next === undefined ? '0 min' : hours(minutes(t, true))}</dd></div><div><dt>Best quiz</dt><dd>${q ? `${q.best}<small> of ${q.total}</small>` : '<small>Not taken</small>'}</dd></div></dl><i class="meter"><i style="width:${pct(t)}%"></i></i></header>${tabs(t, 'Lessons')}<ol class="rows num">` + o.map((i, at) => { const l = t.lessons[i], r = S.read[t.id + '/' + i]; return `<li><a href="#/t/${t.id}/${i}"${i === next ? ' class="next"' : r ? ' class="done"' : ''}><span class="no">${r ? ic('check') + '<span class="sr">Read</span>' : at + 1}</span><span class="t">${esc(l.title)}</span><span class="r">${i === next ? `<b>${n ? 'Next' : 'Start here'}</b>` : ''}${l.minutes} min</span></a></li>`; }).join('') + '</ol>';
  }

  function lesson(t, i) {
    const l = t.lessons[i], k = t.id + '/' + i, o = order(t), at = o.indexOf(i), nx = o[at + 1], pv = o[at - 1], end = nx === undefined;
    const side = (h, c, a, b) => `<a class="${c}" href="${h}"${c === 'fwd' ? ' id="next"' : ''}>${c === 'fwd' ? '' : ic('arrow-left')}<span><small>${a}</small><b>${esc(b)}</b></span>${c === 'fwd' ? ic('arrow-right') : ''}</a>`;
    main.innerHTML = `<article class="read"><header class="lh"><h1>${esc(l.title)}</h1><div class="meta"><span>${ic('book-open')}Lesson ${at + 1} of ${t.lessons.length}</span><span>${ic('clock')}${l.minutes} min</span><span class="isread">${ic('circle-check')}Read</span></div></header>${l.b ? brief(l.b) + '<p class="fullhead"><span>The full lesson</span></p>' : ''}${l.html}${l.b ? recall(t, l.b) : ''}<div class="foot"><button type="button" id="mark"></button><div class="steps">${pv === undefined ? side('#/t/' + t.id, 'back', 'All lessons', short(t)) : side(`#/t/${t.id}/${pv}`, 'back', 'Previous', t.lessons[pv].title)}${end ? side(`#/t/${t.id}/quiz`, 'fwd', 'Finished? Test yourself', 'Take the quiz') : side(`#/t/${t.id}/${nx}`, 'fwd', 'Next', t.lessons[nx].title)}</div></div></article>`;
    const b = $('#mark'), lab = () => { const r = !!S.read[k]; b.innerHTML = ic(r ? 'circle-check' : 'check') + (r ? 'Read. Mark as unread' : 'Mark as read'); b.classList.toggle('on', r); $('.isread').hidden = !r; };
    VIZ.mount(main); lessonProbs(t, l);
    if (isMock(l)) hideAnswers();
    langTabs(); contents(); stories(); tools(); lessonConcepts(k); keywords($('.read'), t.id); players(); if (l.b) bindAsks(pool([t]).filter((q, n) => l.b.q.includes(n)), t.id);
    lab();
    b.onclick = () => { S.read[k] ? delete S.read[k] : S.read[k] = 1; save(); lab(); drawNav(t.id); };
    $('#next').onclick = () => { S.read[k] = 1; save(); };
  }

  // ---------- Plain words ----------
  // The brief of a lesson: one simple paragraph and a short story in pictures. Each frame says what you see, and what it really is.
  const story = b => `<div class="story3"><p class="sttl">${b.t}</p><ol style="--n:${b.f.length}">${b.f.map(([p, see, real]) => `<li><div class="scene">${p}</div><p>${see}</p>${real ? `<p class="really">${real}</p>` : ''}</li>`).join('')}</ol>${b.x ? `<p class="breaks"><b>Where the comparison stops.</b> ${b.x}</p>` : ''}</div>`;
  const brief = b => `<section class="brief" aria-label="In plain words"><p class="bh">In plain words</p><p class="bs">${b.s}</p>${story(b)}</section>`;
  const points = b => `<ol class="points">${b.r.map(x => `<li>${x}</li>`).join('')}</ol>`;
  const recall = (t, b) => `<section class="recall"><p class="bh">Remember these three</p>${points(b)}${b.q.length ? `<p class="bh">Quick check</p><div class="asks">${b.q.map(n => ask(t.quiz[n], t.id + '/' + n)).join('')}</div>` : ''}</section>`;
  // One question on its own, answered in place. It comes back in the daily review: later and later when you know it, tomorrow when you do not.
  const ask = (q, key) => `<div class="ask" data-q="${key}"><p class="q">${q.q}</p><div class="opts">${shuffle([0, 1, 2, 3]).map(o => `<button type="button" class="opt" data-o="${o}"><span>${q.o[o]}</span></button>`).join('')}</div><div class="fb" role="status"></div></div>`;
  const WAIT = [1, 3, 7, 21, 60], today = () => { const d = new Date(); return Math.floor((d.getTime() - d.getTimezoneOffset() * 6e4) / 864e5); };
  const dueNow = () => pool(T).filter(q => S.due[q.key] && S.due[q.key][1] <= today());
  function bindAsks(qs, cur, after) {
    qs.forEach(q => {
      const box = $(`.ask[data-q="${q.key}"]`), bs = [...box.querySelectorAll('.opt')];
      bs.forEach(b => b.onclick = () => {
        const o = +b.dataset.o, right = o === q.a, d = S.due[q.key], n = right ? d ? Math.min(d[0] + (d[1] <= today() ? 1 : 0), 4) : 1 : 0;
        S.due[q.key] = [n, today() + WAIT[n]]; if (right) delete S.wrong[q.key]; else S.wrong[q.key] = 1; save(); drawNav(cur);
        bs.forEach(x => { x.disabled = true; x.classList.toggle('ok', +x.dataset.o === q.a); x.classList.toggle('no', x === b && !right); });
        $('.fb', box).innerHTML = `<div class="exp ${right ? 'yes' : 'nope'}">${ic(right ? 'circle-check' : 'lightbulb')}<div><strong>${right ? 'Correct.' : 'Not quite.'}</strong> ${q.e} <small>You see this question again ${WAIT[n] === 1 ? 'tomorrow' : `in ${WAIT[n]} days`}.</small></div></div>`;
        after && after();
      });
    });
  }
  function review() {
    const all = dueNow(), qs = shuffle(all).slice(0, 10), later = Object.values(S.due).map(d => d[1]).filter(d => d > today()), next = later.length ? Math.min(...later) - today() : 0;
    main.innerHTML = `<h1>Daily review</h1><p class="lead">Questions from your lessons come back just before you would forget them. Ten at most, about five minutes.</p>` + (qs.length ? `<p class="pcount">${plural(all.length, 'question')} due${all.length > 10 ? ', ten of them now' : ''}</p><div class="asks">${qs.map(q => ask(q, q.key)).join('')}</div><p class="act" id="more"></p>`
      : `<div class="empty"><span class="tile">${ic('circle-check')}</span><h2>Nothing is due today</h2><p>${next ? `The next question comes ${next === 1 ? 'tomorrow' : `in ${next} days`}.` : 'Answer the quick check at the end of a lesson. Its questions then come back here.'}</p><a class="btn primary" href="${nextUp() ? `#/t/${nextUp()[0].id}/${nextUp()[1]}` : '#/test'}">${nextUp() ? 'Go to your next lesson' : 'Take a mock test'}${ic('arrow-right')}</a></div>`);
    let left = qs.length; bindAsks(qs, 'review', () => { if (--left) return; const rest = dueNow().length; $('#more').innerHTML = rest ? `<button type="button" class="primary">Next ${Math.min(10, rest)}${ic('arrow-right')}</button>` : `<a class="btn primary" href="#/">Done for today${ic('arrow-right')}</a>`; const b = $('#more button'); if (b) b.onclick = () => { review(); scrollTo(0, 0); }; });
  }
  // A whole topic in plain words, lesson after lesson
  function plainTopic(t) {
    const o = order(t).filter(i => t.lessons[i].b), n = o.reduce((a, i) => a + [t.lessons[i].b.s, ...t.lessons[i].b.f.flat(), ...t.lessons[i].b.r].join(' ').replace(/<[^>]+>/g, '').split(/\s+/).length, 0);
    main.innerHTML = head(t, 'In plain words') + `<p class="lead">The whole topic as short stories, about ${Math.max(2, Math.round(n / 180))} minutes of reading. Read this first. Then open the lessons that you want to know in full.</p><div class="plains">${o.map((i, at) => `<section class="plain"><h2><small>${at + 1}</small><a href="#/t/${t.id}/${i}">${esc(t.lessons[i].title)}${ic('arrow-right')}</a></h2><p class="bs">${t.lessons[i].b.s}</p>${story(t.lessons[i].b)}<details><summary>Remember these three</summary><div class="a">${points(t.lessons[i].b)}</div></details></section>`).join('')}</div>`;
  }

  // ---------- Diagrams that play ----------
  // A sequence diagram is in time order, so it can be shown one step at a time. At first the whole diagram is visible.
  // One player for all diagrams with steps. from = -1: the whole diagram stands still first. from = 0: it starts with step 1.
  function player(wrap, caps, from, draw) {
    const bar = document.createElement('div'), n = caps.length; bar.className = 'pl'; bar.innerHTML = `<button type="button" class="go"></button><button type="button" class="pv" aria-label="Previous step">${ic('arrow-left')}</button><button type="button" class="nx" aria-label="Next step">${ic('arrow-right')}</button><p role="status"></p>`;
    wrap.append(bar); wrap.classList.add('hasplay');
    const say = $('p', bar), go = $('.go', bar); let at = from, tick = null;
    const label = () => { go.innerHTML = tick ? ic('pause') + '<span>Pause</span>' : at === n - 1 ? ic('rotate-ccw') + `<span>${from < 0 ? 'Show all' : 'Again'}</span>` : ic('play') + `<span>${at === from ? 'Play step by step' : 'Play'}</span>`; };
    const stop = () => { clearTimeout(tick); tick = null; label(); };
    const show = (k, still) => { const was = at; at = k; bar.classList.toggle('on', at >= 0); $('.pv', bar).disabled = at <= from; $('.nx', bar).disabled = at === n - 1; say.innerHTML = at < 0 ? '' : `<b>${at + 1} of ${n}</b> ${esc(caps[at])}`; label(); level(); draw(at, still || at <= was); };
    // Room for the longest caption, so that nothing below the diagram moves
    let wide = 0; const level = () => { const w = say.clientWidth; if (!w || w === wide) return; wide = w; const keep = say.innerHTML; let h = 0; say.style.minHeight = ''; caps.forEach((c, i) => { say.innerHTML = `<b>${i + 1} of ${n}</b> ${esc(c)}`; h = Math.max(h, say.offsetHeight); }); say.innerHTML = keep; say.style.minHeight = h + 'px'; };
    if (window.ResizeObserver) new ResizeObserver(level).observe(bar); if (document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(() => { wide = 0; level(); });
    // Longer sentences stay longer
    const next = () => { tick = setTimeout(() => { if (!wrap.isConnected) return; show(at + 1); if (at < n - 1) next(); else stop(); }, at < 0 ? 300 : Math.max(2200, 1200 + caps[at].length * 48)); label(); };
    go.onclick = () => { if (tick) return stop(); if (at === n - 1) { show(from, true); if (from < 0) return; } next(); };
    $('.pv', bar).onclick = () => { stop(); show(at - 1); }; $('.nx', bar).onclick = () => { stop(); show(at + 1); }; show(from, true);
    return { redraw: () => draw(at, true) };
  }
  const inView = (frame, el) => { if (frame.scrollWidth <= frame.clientWidth + 2) return; const a = el.getBoundingClientRect(), f = frame.getBoundingClientRect(); frame.scrollTo({ left: frame.scrollLeft + a.left + a.width / 2 - f.left - f.width / 2, behavior: calm ? 'auto' : 'smooth' }); };
  function players() {
    main.querySelectorAll('svg.play').forEach(svg => {
      const st = [...svg.querySelectorAll('.st')], wrap = svg.closest('.dg'); if (st.length < 3 || !wrap || $('.pl', wrap)) return;
      player(wrap, st.map(g => g.dataset.c), -1, (at, still) => {
        svg.classList.toggle('on', at >= 0); st.forEach((g, i) => { g.classList.toggle('cur', i === at); g.classList.toggle('next', at >= 0 && i > at); }); svg.querySelectorAll('.dot').forEach(d => d.remove()); if (at < 0) return;
        // Keep the step in view when the diagram is wider than the screen, and let a dot run along the arrow
        inView($('.diagram', wrap), st[at]); const l = $('line.msg', st[at]);
        if (l && !calm && !still) { const d = document.createElementNS('http://www.w3.org/2000/svg', 'circle'), x1 = +l.getAttribute('x1'), x2 = +l.getAttribute('x2'); d.setAttribute('class', 'dot'); d.setAttribute('r', 5); d.setAttribute('cx', x1); d.setAttribute('cy', l.getAttribute('y1')); st[at].append(d); d.animate([{ transform: 'none' }, { transform: `translateX(${x2 - x1}px)` }], { duration: 700, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' }).onfinish = () => d.remove(); }
      });
    });
    main.querySelectorAll('.caps').forEach(ol => {
      const d = ol.parentElement, caps = [...ol.children].map(li => li.textContent), wrap = document.createElement('div'); if (d.closest('.hasplay')) return;
      wrap.className = 'dg'; d.before(wrap); wrap.append(d); ol.hidden = true;
      const mv = $('.mv', d), tl = $('.tl', d), rows = $('.cells', d); if (mv) return moving(wrap, mv, caps);
      if (tl) {
        // A clock moves over the timeline. What has not begun yet is faint.
        const T = tl.dataset.t.split(',').map(Number), bars = [...tl.querySelectorAll('div:not(.ax)>span')], clock = document.createElement('div'); clock.className = 'tnow'; clock.innerHTML = '<i></i>'; $('.ax', tl).append(clock);
        return player(wrap, caps, 0, at => { clock.style.left = T[at] + '%'; $('i', clock).textContent = tl.dataset.at.split('|')[at]; $('i', clock).style.transform = `translateX(${-T[at]}%)`; bars.forEach(b => { const a = parseFloat(b.style.left), e = a + parseFloat(b.style.width); b.classList.toggle('soon', a > T[at] + .01); b.classList.toggle('run', a <= T[at] + .01 && e > T[at] + .01); }); inView(d, clock); });
      }
      const lab = [...rows.children].filter((_, i) => i % 2 === 0), box = [...rows.children].filter((_, i) => i % 2);
      player(wrap, caps, 0, at => lab.forEach((l, i) => [l, box[i]].forEach(x => { x.classList.toggle('soon', i > at); x.classList.toggle('run', i === at); })));
    });
  }

  // A graph with steps: nodes hold items, messages travel between them
  function moving(wrap, mv, caps) {
    const { e, s } = JSON.parse(mv.dataset.m), nd = [...mv.querySelectorAll('.nd')], NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), fly = document.createElement('div'); svg.setAttribute('aria-hidden', 'true'); svg.classList.add('ways'); fly.className = 'fly'; mv.prepend(svg); mv.append(fly);
    const kind = x => ({ '*': 'hi', '!': 'no', '~': 'dim' }[x[0]] || ''), name = x => x.replace(/^[*!~]/, '');
    const fill = (i, list, old) => { const rest = (old || list).map(name); $('.its', nd[i]).innerHTML = list.map(x => { const k = rest.indexOf(name(x)); if (k >= 0) rest.splice(k, 1); return `<span class="${kind(x)}${k < 0 ? ' pop' : ''}">${esc(name(x))}</span>`; }).join(''); };
    let way = [], run = [];
    const line = (i, j) => {
      const o = mv.getBoundingClientRect(), box = k => { const r = nd[k].getBoundingClientRect(); return { x: r.left - o.left + r.width / 2, y: r.top - o.top + r.height / 2, w: r.width / 2 + 2, h: r.height / 2 + 2 }; }, a = box(i), b = box(j), dx = b.x - a.x, dy = b.y - a.y, cut = n => Math.min(1, Math.min(dx ? n.w / Math.abs(dx) : 9, dy ? n.h / Math.abs(dy) : 9)), p = cut(a), q = cut(b);
      return [a.x + dx * p, a.y + dy * p, b.x - dx * q, b.y - dy * q];
    };
    const wires = () => { const r = mv.getBoundingClientRect(); svg.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`); svg.innerHTML = e.map(([a, b, dash]) => { const [x1, y1, x2, y2] = line(a, b); return `<line class="${dash ? 'dash' : ''}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`; }).join(''); way = [...svg.children]; };
    const draw = (at, still) => {
      const now = s[at], old = still || !at ? null : s[at - 1]; run.forEach(a => a.cancel()); run = []; fly.innerHTML = '';
      nd.forEach((n, i) => { fill(i, now.v[i], old && old.v[i]); n.className = 'nd' + ({ '!': ' no', '~': ' gone' }[now.s[i]] || '') + (now.h.includes(i) ? ' cur' : ''); });
      wires();
      now.m.forEach(([a, b, t, lost]) => {
        const k = e.findIndex(x => (x[0] === a && x[1] === b) || (x[0] === b && x[1] === a)), [x1, y1, x2, y2] = line(a, b), mx = (x1 + x2) / 2, my = (y1 + y2) / 2; way[k].classList.add(lost ? 'lost' : 'used');
        // The head of the arrow shows the direction also when nothing moves
        const tip = document.createElementNS(NS, 'path'), deg = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI; tip.setAttribute('d', 'M0 0l-9 -5v10z'); tip.setAttribute('class', lost ? 'lost' : 'used'); tip.setAttribute('transform', `translate(${lost ? mx - 9 * Math.sign(Math.round(x2 - x1)) : x2} ${lost ? my - 9 * Math.sign(Math.round(y2 - y1)) : y2}) rotate(${deg})`); svg.append(tip);
        if (lost) { const c = document.createElement('b'); c.className = 'cross'; c.innerHTML = ic('x'); c.style.left = mx + 'px'; c.style.top = my + 'px'; fly.append(c); }
        if (calm || still || !t) return;
        const pill = document.createElement('span'); pill.className = 'msgp' + (lost ? ' no' : ''); pill.textContent = t; fly.append(pill); const w = pill.offsetWidth / 2, W = mv.clientWidth, X = x => Math.max(w, Math.min(W - w, x)), to = (x, y) => `translate(${X(x)}px,${y}px) translate(-50%,-50%)`, ex = lost ? mx : x2, ey = lost ? my : y2;
        const go = pill.animate([{ transform: to(x1, y1), opacity: 0 }, { transform: to(x1, y1), opacity: 1, offset: .12 }, { transform: to(ex, ey), opacity: 1, offset: .82 }, { transform: to(ex, ey), opacity: 0 }], { duration: 1500, easing: 'ease-in-out', fill: 'forwards' }); go.onfinish = () => pill.remove(); run.push(go);
      });
    };
    const p = player(wrap, caps, 0, draw);
    // Each node keeps the height of its fullest step, so that nothing jumps while it plays
    const size = () => { nd.forEach((n, i) => { const b = $('.its', n); b.style.minHeight = ''; let h = 0; const seen = new Set(); s.forEach(x => { const key = JSON.stringify(x.v[i]); if (seen.has(key)) return; seen.add(key); fill(i, x.v[i]); h = Math.max(h, b.offsetHeight); }); b.style.minHeight = h + 'px'; }); p.redraw(); };
    let wide = 0; const fit = () => { if (mv.clientWidth && mv.clientWidth !== wide) { wide = mv.clientWidth; size(); } }; fit(); if (window.ResizeObserver) new ResizeObserver(fit).observe(mv); if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (mv.isConnected && wide) size(); });
  }

  // In the real world: give each row its kind, so that a problem and its solution look different
  function stories() { main.querySelectorAll('.real dt').forEach(d => { const x = d.textContent; d.dataset.k = /^Challenge/.test(x) ? 'bad' : /^How/.test(x) ? 'good' : 'at'; }); }

  // Copy button on code, full size button on wide diagrams
  const later = f => setTimeout(f, 0);
  function tools() {
    main.querySelectorAll(':is(.read,.qas) .code').forEach(c => {
      const b = document.createElement('button'), pre = $('pre', c); b.type = 'button'; b.className = 'copy'; b.setAttribute('aria-label', 'Copy code'); b.innerHTML = ic('copy');
      b.onclick = async () => {
        let ok = true; try { await navigator.clipboard.writeText(pre.textContent); } catch (e) { const r = document.createRange(); r.selectNodeContents(pre); const s = getSelection(); s.removeAllRanges(); s.addRange(r); ok = document.execCommand && document.execCommand('copy'); }
        b.innerHTML = ic(ok ? 'check' : 'x'); b.classList.add('ok'); b.setAttribute('aria-label', ok ? 'Copied' : 'Could not copy'); setTimeout(() => { b.innerHTML = ic('copy'); b.classList.remove('ok'); b.setAttribute('aria-label', 'Copy code'); }, 1600);
      };
      c.append(b);
    });
    main.querySelectorAll(':is(.read,.qas) .diagram').forEach(d => {
      const svg = $('svg', d); if (!svg || !svg.viewBox || !svg.viewBox.baseVal) return;
      const w = document.createElement('div'), b = document.createElement('button'); w.className = 'dg'; d.before(w); w.append(d, b);
      b.type = 'button'; b.className = 'grow'; b.innerHTML = ic('maximize-2') + '<span>Full size</span>'; b.setAttribute('aria-label', 'Show this diagram in full size');
      const edge = () => { w.classList.toggle('wide', d.scrollWidth > d.clientWidth + 2); w.classList.toggle('cut', d.scrollLeft + d.clientWidth < d.scrollWidth - 8); }; later(edge); d.addEventListener('scroll', edge, { passive: true }); const fold = d.closest('details'); if (fold) fold.addEventListener('toggle', edge);
      b.onclick = () => { const box = $('#big'); box.innerHTML = `<button type="button" class="icon" aria-label="Close">${ic('x')}</button><div class="diagram">${svg.outerHTML}</div>`; const s = $('.diagram svg', box); s.classList.remove('on'); s.querySelectorAll('.st').forEach(g => g.classList.remove('cur', 'next')); s.querySelectorAll('.dot').forEach(d => d.remove()); s.removeAttribute('style'); s.style.setProperty('--w', svg.viewBox.baseVal.width); $('button', box).onclick = () => box.close(); box.showModal(); };
    });
  }

  // Code in several languages: one tab per language. The chosen language is used in every lesson.
  let ids = 0;
  function langTabs() {
    const groups = [...main.querySelectorAll('.langs')].map(g => {
      const panels = [...g.children], bar = document.createElement('div'), tabs = panels.map(p => {
        const b = document.createElement('button'), id = 'code' + ids++;
        b.type = 'button'; b.textContent = p.dataset.lang; b.id = id + 't'; p.id = id;
        b.setAttribute('role', 'tab'); b.setAttribute('aria-controls', id); p.setAttribute('role', 'tabpanel'); p.setAttribute('aria-labelledby', b.id);
        return b;
      });
      const show = lang => { const n = Math.max(0, panels.findIndex(p => p.dataset.lang === lang)); panels.forEach((p, i) => { p.hidden = i !== n; tabs[i].setAttribute('aria-selected', i === n); tabs[i].tabIndex = i === n ? 0 : -1; }); };
      const pick = b => { const y = b.getBoundingClientRect().top; S.lang = b.textContent; save(); groups.forEach(f => f(S.lang)); b.focus({ preventScroll: true }); window.scrollBy(0, b.getBoundingClientRect().top - y); };
      tabs.forEach((b, i) => {
        b.onclick = () => pick(b);
        b.onkeydown = e => { const n = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key]; if (n !== undefined) { e.preventDefault(); pick(tabs[(n + tabs.length) % tabs.length]); } };
      });
      bar.className = 'langbar'; bar.setAttribute('role', 'tablist'); bar.setAttribute('aria-label', 'Programming language'); bar.append(...tabs);
      g.prepend(bar); g.classList.add('on'); show(S.lang);
      return show;
    });
  }

  // "On this page". Buttons, not links, because location.hash is the router.
  function contents() {
    const hs = [...main.querySelectorAll('.read > h2')]; if (hs.length < 4) return;
    const box = document.createElement('nav'); box.className = 'toc'; box.setAttribute('aria-label', 'On this page');
    box.innerHTML = `<details${matchMedia('(min-width:1400px)').matches ? ' open' : ''}><summary>On this page</summary><ol>${hs.map(h => `<li><button type="button">${h.innerHTML}</button></li>`).join('')}</ol></details>`;
    box.querySelectorAll('button').forEach((b, i) => { hs[i].tabIndex = -1; b.onclick = () => { hs[i].scrollIntoView(); hs[i].focus({ preventScroll: true }); }; });
    $('.read > .lh').after(box);
    // Mark the section that is being read
    const bs = [...box.querySelectorAll('button')], mark = () => { if (!box.isConnected) return removeEventListener('scroll', mark); let at = -1; hs.forEach((h, i) => { if (h.getBoundingClientRect().top < 160) at = i; }); bs.forEach((b, i) => i === at ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current')); };
    addEventListener('scroll', mark, { passive: true });
  }

  // In a mock interview, a paragraph that starts with a bold sentence is a question. Everything up to the next one is its answer.
  function hideAnswers() {
    const isQ = e => e.tagName === 'P' && e.firstChild && e.firstChild.nodeName === 'STRONG' && e.firstChild.textContent.length > 11, isWeak = e => e.tagName === 'P' && /^.{0,12}weak answer/i.test(e.textContent);
    main.querySelectorAll('.read > p').forEach(p => {
      if (!isQ(p) || isWeak(p)) return;
      const d = document.createElement('details'), a = document.createElement('div'); a.className = 'a';
      d.innerHTML = '<summary>' + p.firstChild.innerHTML + '</summary>'; p.firstChild.remove();
      if (p.textContent.trim()) { const rest = document.createElement('p'); rest.append(...p.childNodes); a.append(rest); }
      while (p.nextElementSibling && !isQ(p.nextElementSibling) && !isWeak(p.nextElementSibling) && !/^H\d$/.test(p.nextElementSibling.tagName) && !p.nextElementSibling.classList.contains('foot')) a.append(p.nextElementSibling);
      d.append(a); p.replaceWith(d);
    });
  }


  // ---------- Concepts ----------
  // Pages are large, so each topic has its own file, which is loaded at the first visit. A script tag also works without a server.
  const files = {};
  const pages = t => files[t] || (files[t] = new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'app/c/' + t + '.js'; s.onload = () => ok(window.PAGES[t]); s.onerror = () => { delete files[t]; no(new Error('missing')); }; document.head.append(s); }));
  const clink = (id, cls) => `<a class="${cls || 'cn'}${S.known[id] ? ' known' : ''}" data-zone="${czone(id)}" data-c="${id}" href="#/c/${id}">${S.known[id] ? ic('check') + '<span class="sr">Understood: </span>' : ''}<span>${esc(C[id].n)}</span></a>`;
  const ccard = id => `<a class="ccard" data-zone="${czone(id)}" href="#/c/${id}"><b>${esc(C[id].n)}${S.known[id] ? ic('circle-check') : ''}</b><span>${C[id].s.replace(/<a [^>]*>|<\/a>/g, '')}</span></a>`;
  const live = ids => ids.filter(id => C[id].s);
  let trail = [];

  // Turns known words in a text into links: once per section, and not again in the section right after it. More exact words win, and words of the own topic win over general ones.
  const matchers = {};
  function matcher(t) {
    if (matchers[t]) return matchers[t];
    const m = new Map(), add = x => { if (x[1] && !C[x[1]].s) return; const k = x[0].toLowerCase(); m.has(k) ? m.get(k).push(x) : m.set(k, [x]); };
    (WORDS.by[t] || []).forEach(add); WORDS.all.forEach(add);
    const re = [...m.keys()].sort((a, b) => b.length - a.length).map(w => w.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&')).join('|');
    return matchers[t] = { m, re: re && new RegExp('(?<![\\w/.-])(' + re + ')(s|es)?(?![\\w/-]|\\.\\w)', 'gi') };
  }
  function keywords(root, topic, self) {
    const { m, re } = matcher(topic); if (!root || !re) return;
    const fits = (x, [w]) => /[A-Z]/.test(w) ? x === w : x.slice(1) === w.slice(1);
    let seen = new Set(self ? [self] : []), old = new Set();
    (function walk(el) {
      for (const n of [...el.childNodes]) {
        if (n.nodeType === 1) {
          if (n.matches('h2')) { old = seen; seen = new Set(self ? [self] : []); continue; }
          if (n.matches('a.kw')) { seen.add(n.getAttribute('href').slice(4)); continue; }
          if (!n.matches('a,button,code,pre,h1,h3,h4,th,summary,svg,.probs,.plist,.toc,.foot,.viz,.diagram,.dg,.code,.langs,.out,.lh,.near,.ccards')) walk(n);
        } else if (n.nodeType === 3 && n.data.length > 2) {
          const s = n.data; let at = 0, f = null, x; re.lastIndex = 0;
          while ((x = re.exec(s))) {
            const hit = (m.get(x[1].toLowerCase()) || []).find(w => fits(x[1], w) && !(w[2] && x[2])); if (!hit || !hit[1] || seen.has(hit[1]) || old.has(hit[1])) continue; // hit[1] is null: here the word means something else
            seen.add(hit[1]); f = f || document.createDocumentFragment();
            const a = document.createElement('a'); a.className = 'kw'; a.href = '#/c/' + hit[1]; a.textContent = x[0];
            f.append(s.slice(at, x.index), a); at = x.index + x[0].length;
          }
          if (f) { f.append(s.slice(at)); n.replaceWith(f); }
        }
      }
    })(root);
  }

  // A click on a word opens this panel beside the text. From here you can go on to the next concept, or open the full page.
  const peekBox = $('#peek');
  function peek(id, back) {
    const c = C[id], t = T.find(x => x.id === c.t), row = (l, ids) => ids.length ? `<h3>${l}</h3><p class="cns">${ids.map(i => clink(i)).join('')}</p>` : '';
    peekBox.dataset.zone = czone(id); peekBox.setAttribute('aria-label', c.n);
    peekBox.innerHTML = `<header>${back.length ? `<button type="button" class="icon pb" aria-label="Back to ${esc(C[back[back.length - 1]].n)}">${ic('arrow-left')}</button>` : ''}<small>${esc(short(t))}</small><button type="button" class="icon px" aria-label="Close">${ic('x')}</button></header>
      <div class="pbody"><h2 tabindex="-1">${esc(c.n)}</h2><p class="pshort">${c.s}</p><div class="ptext">${c.p}</div><a class="btn primary" href="#/c/${id}">Go in depth${ic('arrow-right')}</a><p class="mut">${c.m} min, with a worked example and code in five languages</p>
      ${row('Builds on', live(c.needs))}${row('Go deeper', live(c.deeper))}${row('See also', live(c.see))}</div>`;
    keywords($('.ptext', peekBox), c.t, id);
    const go = $('.primary', peekBox); go.onclick = () => { trail = trail.concat(back.map(i => ({ h: '#/c/' + i, n: C[i].n }))); };
    if ($('.pb', peekBox)) $('.pb', peekBox).onclick = () => peek(back[back.length - 1], back.slice(0, -1));
    $('.px', peekBox).onclick = () => peekBox.close();
    peekBox.querySelectorAll('.cn,.kw').forEach(a => { a.onclick = e => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); e.stopPropagation(); peek(a.getAttribute('href').slice(4), back.concat(id)); }; });
    if (!peekBox.open) peekBox.showModal(); $('.pbody', peekBox).scrollTop = 0; $('h2', peekBox).focus({ preventScroll: true });
  }
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('#main a.kw, #main a.mn'); if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
    const id = a.getAttribute('href').slice(4); if (!C[id] || !C[id].s) return;
    e.preventDefault(); peek(id, []);
  });

  // The graph around one concept: what it builds on, the concept, what builds on it
  function nearGraph(id) {
    const c = C[id], col = (k, l, ids) => `<div class="ncol ${k}"><h3>${l}</h3>${ids.length ? ids.map(i => clink(i)).join('') : `<p>${k === 'nl' ? 'Nothing. You can start here.' : 'This is the last step on this path.'}</p>`}</div>`;
    return `<section class="near" aria-label="Neighbours of this concept"><svg aria-hidden="true"></svg>${col('nl', 'Builds on', live(c.needs))}<div class="ncol nm"><b class="cn me">${esc(c.n)}</b></div>${col('nr', 'Go deeper', live(c.deeper))}${live(c.see).length ? `<div class="nsee"><h3>See also</h3>${live(c.see).map(i => clink(i)).join('')}</div>` : ''}</section>`;
  }
  function wires(box) {
    const svg = $('svg', box), me = $('.me', box);
    const draw = () => {
      const o = box.getBoundingClientRect(), m = me.getBoundingClientRect(), my = m.top - o.top + m.height / 2; if (!o.width) return;
      svg.setAttribute('viewBox', `0 0 ${o.width} ${o.height}`);
      const line = (x1, y1, x2, y2) => `<path d="M${x1} ${y1}C${(x1 + x2) / 2} ${y1} ${(x1 + x2) / 2} ${y2} ${x2} ${y2}"/>`;
      svg.innerHTML = [...box.querySelectorAll('.nl .cn')].map(a => { const r = a.getBoundingClientRect(); return line(r.right - o.left, r.top - o.top + r.height / 2, m.left - o.left, my); }).join('') + [...box.querySelectorAll('.nr .cn')].map(a => { const r = a.getBoundingClientRect(); return line(m.right - o.left, my, r.left - o.left, r.top - o.top + r.height / 2); }).join('');
    };
    draw(); if (window.ResizeObserver) new ResizeObserver(draw).observe(box);
  }
  // Everything that a concept builds on, directly or not, in an order that you can learn it in
  function pathTo(id) { const out = [], go = i => live(C[i].needs).forEach(n => { if (!out.includes(n)) { go(n); out.push(n); } }); go(id); return out; }

  function concept(id, came) {
    const c = C[id], t = T.find(x => x.id === c.t), at = trail.findIndex(x => x.h === '#/c/' + id), path = pathTo(id);
    trail = at < 0 ? trail.concat({ h: '#/c/' + id, n: c.n }) : trail.slice(0, at + 1);
    const back = trail.slice(0, -1), from = c.l.map(r => { const [x, i] = r.split('/'), tt = T.find(y => y.id === x); return tt && tt.lessons[i] ? [tt, +i] : null; }).filter(Boolean);
    main.innerHTML = `<article class="read concept">${back.length ? `<nav class="trail" aria-label="Your path"><ol>${back.slice(-4).map(x => `<li><a href="${x.h}">${esc(x.n)}</a>${ic('chevron-right')}</li>`).join('')}<li aria-current="page">${esc(c.n)}</li></ol></nav>` : ''}
      <header class="lh"><h1>${esc(c.n)}</h1><p class="lead">${c.s}</p><div class="meta"><span>${ic('waypoints')}<a href="#/t/${t.id}/concepts">Concepts: ${esc(short(t))}</a></span><span>${ic('clock')}${c.m} min</span><span class="isread">${ic('circle-check')}Understood</span></div></header>
      ${nearGraph(id)}${path.length > 1 ? `<details class="path"><summary>Learn it from the ground up: ${plural(path.length, 'concept')} before this one</summary><div class="a"><ol>${path.map(i => `<li>${clink(i)}</li>`).join('')}</ol></div></details>` : ''}
      <h2>In plain words</h2>${c.p}<div id="deep" role="status"><p class="mut">Loading the full explanation…</p></div></article>`;
    wires($('.near'));
    const foot = `<div class="foot"><button type="button" id="mark"></button>${live(c.deeper).length ? `<h2>Go deeper from here</h2><div class="ccards">${live(c.deeper).map(ccard).join('')}</div>` : ''}${from.length ? `<h2>Lessons that use this</h2><ul class="rows found">${from.map(([x, i]) => `<li><a data-zone="${zone(x)}" href="#/t/${x.id}/${i}"><span class="tile">${ic(x.id)}</span><span class="t">${esc(x.lessons[i].title)}</span><span class="r">${esc(short(x))}</span></a></li>`).join('')}</ul>` : ''}</div>`;
    const key = here;
    pages(c.t).then(ps => {
      const box = $('#deep'); if (here !== key || !box) return;
      box.insertAdjacentHTML('afterend', ps[id] + foot); box.remove();
      langTabs(); contents(); tools(); players(); keywords($('.read'), c.t, id);
      const b = $('#mark'), lab = () => { const on = !!S.known[id]; b.innerHTML = ic(on ? 'circle-check' : 'check') + (on ? 'Understood. Undo' : 'I can explain this'); b.classList.toggle('on', on); $('.isread').hidden = !on; };
      lab(); b.onclick = () => { S.known[id] ? delete S.known[id] : S.known[id] = 1; save(); lab(); drawNav(c.t); };
      if (came) scrollTo(0, came); progress();
    }, () => { const box = $('#deep'); if (here === key && box) { box.innerHTML = '<p>The full explanation could not load. Check your connection and that the folder “app/c” exists.</p><button type="button">Try again</button>'; $('button', box).onclick = () => route(); } });
    $('.isread').hidden = !S.known[id];
  }
  function lessonConcepts(k) {
    const ids = CIDS.filter(id => C[id].l.includes(k)); if (!ids.length) return;
    $('.read .foot').insertAdjacentHTML('beforebegin', `<section class="more"><h2>Go deeper into one concept</h2><div class="ccards">${ids.map(ccard).join('')}</div></section>`);
  }
  function topicConcepts(t) {
    const { ids, depth } = steps(t), levels = [...new Set(Object.values(depth))].sort((a, b) => a - b);
    main.innerHTML = head(t, 'Concepts') + `<p class="lead">One idea per page: plain words first, then the mechanism, an example and code in five languages. Each step builds on the ones above it.</p>${levels.map((l, i) => `<h2>${i ? 'Step ' + (i + 1) : 'Start here'}</h2><div class="ccards">${ids.filter(id => depth[id] === l).map(ccard).join('')}</div>`).join('')}<p><a class="btn" href="#/map/${t.id}">${ic('waypoints')}See these on the concept map</a></p>`;
  }

  // The concept map has two levels: all topics by area, then one topic as steps from left to right.
  const AREA_NOTE = { net: 'How data gets from one computer to another.', svc: 'How programs offer work to each other, fast and safely.', data: 'How databases store, find and protect data.', code: 'Algorithms, languages and clean design.', host: 'What the processor, memory and system do for you.', ai: 'How language models work and how to use them.', whole: 'Putting the parts together at large scale.' };
  const MAPAREAS = [...MAP.slice(1), MAP[0]].map(([z, l, ids]) => [z, l, ids.map(id => T.find(t => t.id === id)).filter(t => t && inTopic(t).length)]).filter(a => a[2].length), MAPTOPICS = MAPAREAS.flatMap(a => a[2]);
  // The step of each concept inside its topic: one more than the last concept of the same topic that it needs
  function steps(t) {
    const ids = inTopic(t), depth = {}, d = id => depth[id] !== undefined ? depth[id] : (depth[id] = Math.max(0, ...C[id].needs.filter(n => C[n].t === t.id).map(n => d(n) + 1))); ids.forEach(d);
    return { ids, depth };
  }
  const ticks = (n, all) => `<span class="mbar" aria-hidden="true"><i style="width:${n / all * 100}%"></i></span>`;
  function conceptMap() {
    main.innerHTML = `<h1>Concept map</h1><p class="lead">Choose a topic. You then see its ideas in the order to learn them.</p>${MAPAREAS.map(([z, l, ts]) => `<section class="marea" data-zone="${z}"><div><h2>${l}</h2><p>${AREA_NOTE[z]}</p></div><ul>${ts.map(t => {
      const ids = inTopic(t), n = known(ids);
      return `<li><a class="mtile" href="#/map/${t.id}"><span class="tile">${ic(t.id)}</span><b>${esc(short(t))}</b><small>${n ? `${n} of ${ids.length} understood` : plural(ids.length, 'concept')}</small>${n ? ticks(n, ids.length) : ''}</a></li>`;
    }).join('')}</ul></section>`).join('')}`;
  }
  // Puts each step in an order with few crossing lines. A link that skips a step gets an empty place ("via") there, so that its line never runs through a name.
  function mapColumns(t) {
    const { ids, depth } = steps(t), own = id => live(C[id].needs).filter(n => C[n].t === t.id), linked = new Set(ids.flatMap(id => own(id).length ? [id, ...own(id)] : []));
    const cols = [], links = [], add = (c, k) => { const l = cols[c] = cols[c] || []; if (!l.includes(k)) l.push(k); };
    ids.filter(id => linked.has(id)).forEach(id => add(depth[id], id));
    linked.forEach(id => own(id).forEach(n => {
      let from = n; for (let c = depth[n] + 1; c < depth[id]; c++) { const v = n + '>' + c; add(c, v); if (!links.some(l => l[0] === from && l[1] === v)) links.push([from, v]); from = v; }
      links.push([from, id]);
    }));
    const mid = l => Object.fromEntries(l.map((k, i) => [k, i - (l.length - 1) / 2])), avg = a => a.reduce((x, y) => x + y, 0) / a.length;
    const cross = cs => { const p = Object.assign({}, ...cs.map(mid)), at = Object.assign({}, ...cs.map((l, c) => Object.fromEntries(l.map(k => [k, c])))); let n = 0; links.forEach(([a, b], i) => links.slice(i + 1).forEach(([x, y]) => { if (at[a] === at[x] && (p[a] - p[x]) * (p[b] - p[y]) < 0) n++; })); return n; };
    let best = cols.map(l => l.slice()), low = cross(best);
    for (let r = 0; r < 16 && low; r++) {
      const down = r % 2 === 0, order = cols.map((_, i) => i); if (!down) order.reverse();
      order.slice(1).forEach(c => { const p = mid(cols[down ? c - 1 : c + 1]), own = mid(cols[c]), w = Object.fromEntries(cols[c].map(k => { const q = links.filter(l => l[down ? 1 : 0] === k).map(l => p[l[down ? 0 : 1]]); return [k, q.length ? avg(q) : own[k]]; })); cols[c].sort((a, b) => w[a] - w[b] || own[a] - own[b]); });
      const n = cross(cols); if (n < low) { low = n; best = cols.map(l => l.slice()); }
    }
    return { cols: best, links, alone: ids.filter(id => !linked.has(id)) };
  }
  function topicMap(t) {
    const { cols, links, alone } = mapColumns(t), ids = inTopic(t), n = known(ids), i = MAPTOPICS.indexOf(t);
    const names = a => a.map(x => esc(C[x].n)).join(', ');
    const chip = id => { const all = live(C[id].needs), out = all.filter(x => C[x].t !== t.id), inn = all.filter(x => C[x].t === t.id); return `<a class="mn${S.known[id] ? ' known' : ''}" data-c="${id}" href="#/c/${id}"><b>${S.known[id] ? ic('check') + '<span class="sr">Understood: </span>' : ''}${esc(C[id].n)}</b>${inn.length ? `<small class="inn">After ${names(inn)}</small>` : ''}${out.length ? `<small>Needs ${names(out)}</small>` : ''}</a>`; };
    const side = (x, k) => x ? `<a class="btn" href="#/map/${x.id}">${k ? '' : ic('arrow-left')}<span><span class="sr">${k ? 'Next' : 'Previous'} topic: </span>${esc(short(x))}</span>${k ? ic('arrow-right') : ''}</a>` : '<span></span>';
    main.innerHTML = `<div data-zone="${zone(t)}"><p class="mback"><a href="#/map">${ic('arrow-left')}All topics</a></p><header class="mhead"><span class="tile">${ic(t.id)}</span><h1>${esc(short(t))}</h1><p>${n} of ${ids.length} understood${ticks(n, ids.length)}</p></header>
      <p class="lead">${cols.length ? 'Begin with “Start here”, then follow the steps.' : 'Read these in any order.'} Choose a name for a short explanation.</p>
      ${cols.length ? `<div class="mflow" style="--n:${cols.length}"><svg aria-hidden="true"></svg>${cols.map((l, c) => `<section><h2>${c ? 'Step ' + (c + 1) : 'Start here'}</h2><div>${l.map(k => C[k] ? chip(k) : `<i data-c="${k}"></i>`).join('')}</div></section>`).join('')}</div>` : ''}
      ${alone.length ? `<section class="malone"><h2>${cols.length ? 'Read any time' : 'Concepts'}</h2>${cols.length ? '<p>These do not depend on the steps above.</p>' : ''}<div>${alone.map(chip).join('')}</div></section>` : ''}
      ${ids.some(id => live(C[id].needs).some(x => C[x].t !== t.id)) ? '<p class="mut">“Needs” names an idea from another topic that helps you first.</p>' : ''}
      <nav class="mnext" aria-label="Other topics">${side(MAPTOPICS[i - 1], 0)}${side(MAPTOPICS[i + 1], 1)}</nav></div>`;
    const box = $('.mflow'); if (!box) return;
    const svg = $('svg', box), el = {}; box.querySelectorAll('[data-c]').forEach(e => { el[e.dataset.c] = e; });
    const base = k => k.split('>')[0]; let lit = null;
    const draw = () => {
      box.classList.toggle('mstack', box.parentNode.clientWidth < cols.length * 128 + (cols.length - 1) * 28);
      if (box.classList.contains('mstack')) { svg.innerHTML = ''; return; }
      const o = box.getBoundingClientRect(); if (!o.width) return; svg.setAttribute('viewBox', `0 0 ${o.width} ${o.height}`);
      const r = Object.fromEntries(Object.keys(el).map(k => { const b = el[k].getBoundingClientRect(); return [k, [b.left - o.left, b.right - o.left, b.top - o.top + b.height / 2]]; }));
      svg.innerHTML = links.map(([a, b]) => {
        const via = !C[b], x1 = r[a][1], y1 = r[a][2], x2 = r[b][0] - (via ? 0 : 2), y2 = r[b][2], m = (x1 + x2) / 2;
        // Every concept behind this piece of line, so that a hovered link lights up over its whole length
        const ends = via ? links.filter(l => l[0] === b).flatMap(function g(l) { return C[l[1]] ? [l[1]] : links.filter(x => x[0] === l[1]).flatMap(g); }) : [b];
        return `<g data-a="${base(a)}" data-b="${ends.join(' ')}"><path d="M${x1} ${y1}C${m} ${y1} ${m} ${y2} ${x2} ${y2}${via ? `H${r[b][1]}` : ''}"/>${via ? '' : `<path class="tip" d="M${x2 - 6} ${y2 - 4.5}L${x2} ${y2}L${x2 - 6} ${y2 + 4.5}"/>`}</g>`;
      }).join(''); light(lit);
    };
    const light = id => {
      lit = id; box.classList.toggle('lit', !!id); box.querySelectorAll('.on').forEach(x => x.classList.remove('on')); if (!id) return;
      [id, ...C[id].needs, ...C[id].deeper].forEach(k => el[k] && el[k].classList.add('on')); svg.querySelectorAll('g').forEach(g => g.classList.toggle('on', g.dataset.a === id || g.dataset.b.split(' ').includes(id)));
    };
    const chips = e => { const a = e.target.closest('.mn'); return a && a.dataset.c; };
    box.addEventListener('pointerover', e => { if (e.pointerType === 'mouse') light(chips(e)); }); box.addEventListener('pointerleave', () => light(null));
    box.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) light(chips(e)); }); box.addEventListener('focusout', () => light(null));
    draw(); if (window.ResizeObserver) new ResizeObserver(draw).observe(box);
  }

  function qa(t) {
    const lv = t.qa.map((q, i) => i).filter(i => (level === 'all' || t.qa[i].lv === level) && (!hot || t.qa[i].hot)), n = l => t.qa.filter(q => l === 'all' || q.lv === l).length;
    main.innerHTML = head(t, 'Interview questions') + '<p class="lead">Say your answer aloud before you open the model answer. Then mark how it went.</p>' +
      `<fieldset class="filter"><legend>Years of experience</legend><div class="seg">${[['all', 'All'], ['0-1', '0 to 1'], ['1-2', '1 to 2'], ['2-3', '2 to 3']].map(([v, l]) => `<label><input type="radio" name="lv" value="${v}"${v === level ? ' checked' : ''}><span>${l} <small>${n(v)}</small></span></label>`).join('')}</div><label class="pill"><input type="checkbox" id="hot"${hot ? ' checked' : ''}><span>${ic('flame')}Asked often <small>${t.qa.filter(q => q.hot).length}</small></span></label><p class="knew"></p></fieldset><div class="qas">` +
      (lv.length ? '' : '<p>No questions match. Choose another level or turn off “Asked often”.</p>') +
      lv.map(i => [t.qa[i], i]).map(([q, i]) => `<details data-i="${i}"><summary>${ic('chevron-right')}<span class="qt">${q.q}</span><span class="tags">${q.hot ? `<span class="tag hot">${ic('flame')}Asked often</span>` : ''}<span class="tag">${q.lv.replace('-', ' to ')} years</span><span class="tag st"></span></span></summary><div class="a">${q.a}<div class="act"><button type="button" data-v="good">${ic('check')}I knew it</button><button type="button" data-v="again">${ic('rotate-ccw')}Review again</button></div></div></details>`).join('') + '</div>' +
      (t.sources.length ? `<h2>Where these questions come from</h2><p>${t.id === 'dsa' ? 'The questions and answers were written for this app. The problem list, with its numbers, links and levels, was checked against the pages below. “Do first” is our own choice.' : 'Most questions were collected from the pages below and reworded, and some are our own. The answers were written for this app. “Asked often” means the same subject came up on at least two pages we read. Experience levels are mostly our own estimate.'}</p><ul>${t.sources.map(s => `<li><a href="${s.u}" target="_blank" rel="noopener noreferrer">${s.n}</a></li>`).join('')}</ul>` : '');
    main.querySelectorAll('[name=lv]').forEach(r => r.onchange = () => { level = r.value; qa(t); $('[name=lv]:checked').focus(); });
    $('#hot').onchange = e => { hot = e.target.checked; qa(t); $('#hot').focus(); };
    main.querySelectorAll('details').forEach(d => {
      const k = t.id + '/' + d.dataset.i, tag = () => { const v = S.qa[k]; $('.st', d).textContent = v === 'good' ? 'Knew it' : v ? 'Review again' : ''; d.dataset.v = v || ''; const good = t.qa.filter((_, i) => S.qa[t.id + '/' + i] === 'good').length; $('.knew').textContent = good ? `You knew ${good} of ${t.qa.length}` : ''; };
      tag(); d.querySelectorAll('button[data-v]').forEach(b => b.onclick = () => { S.qa[k] = b.dataset.v; save(); tag(); d.open = false; $('summary', d).focus(); });
    });
    langTabs(); tools(); players();
  }

  // One engine for quizzes, mistakes and mock tests. Test mode hides answers until the end.
  function run(box, qs, opt) {
    const items = qs.map(q => ({ q, order: shuffle([0, 1, 2, 3]), pick: null }));
    let i = 0, left = opt.seconds, clock;
    if (opt.seconds) {
      const end = Date.now() + opt.seconds * 1000;
      timer = setInterval(() => { left = Math.max(0, Math.round((end - Date.now()) / 1000)); clock = $('#clock'); if (clock) clock.textContent = time(left); if (!left) finish(); }, 500);
    }
    const time = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + ' left';
    function show() {
      const it = items[i], lastQ = i === items.length - 1;
      if (!$('.qbar', box)) box.innerHTML = '<div class="qhead"></div><div class="qbar" aria-hidden="true"><i></i></div><div class="card"></div>';
      $('.qhead', box).innerHTML = `<span>Question <b>${i + 1}</b> of ${items.length}</span>${opt.seconds ? `<span class="clock">${ic('timer')}<span id="clock">${time(left)}</span></span>` : opt.mixed ? `<span>${esc(short(it.q.topic))}</span>` : '<span class="hint">Keys 1 to 4 answer, Enter goes on</span>'}`;
      const card = $('.card', box);
      card.innerHTML = `<p class="q">${it.q.q}</p><div class="opts">${it.order.map((o, n) => `<button type="button" class="opt" data-o="${o}" aria-pressed="false"><b>${n + 1}</b><span>${it.q.o[o]}</span></button>`).join('')}</div><div class="fb" role="status"></div><div class="act">${opt.test && i ? `<button type="button" id="back">${ic('arrow-left')}Back</button>` : ''}<button type="button" class="primary" id="fwd">${lastQ ? 'Finish' : 'Next'}${ic('arrow-right')}</button></div>`;
      card.querySelectorAll('.opt').forEach(b => b.onclick = () => pick(+b.dataset.o));
      $('#fwd', box).onclick = fwd;
      if ($('#back', box)) $('#back', box).onclick = () => { i--; show(); };
      if (started && !calm && card.animate) card.animate([{ opacity: 0, transform: 'translateX(14px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
      paint();
    }
    function paint() {
      const it = items[i], done = !opt.test && it.pick !== null, right = it.pick === it.q.a;
      $('.qbar i', box).style.width = (i + (it.pick !== null ? 1 : 0)) / items.length * 100 + '%';
      box.querySelectorAll('.opt').forEach(b => { const o = +b.dataset.o; b.setAttribute('aria-pressed', it.pick === o); b.disabled = done; b.classList.toggle('ok', done && o === it.q.a); b.classList.toggle('no', done && o === it.pick && !right); });
      $('.fb', box).innerHTML = done ? `<div class="exp ${right ? 'yes' : 'nope'}">${ic(right ? 'circle-check' : 'lightbulb')}<div><strong>${right ? 'Correct.' : 'Not quite.'}</strong> ${it.q.e}</div></div>` : '';
      $('#fwd', box).hidden = !done && !opt.test; if (done) $('#fwd', box).focus({ preventScroll: true });
    }
    function pick(o) { const it = items[i]; if (!opt.test && it.pick !== null) return; it.pick = o; paint(); }
    function fwd() {
      if (i < items.length - 1) { i++; return show(); }
      const blank = items.filter(x => x.pick === null).length;
      if (blank && !confirm(plural(blank, 'question') + ' not answered. Finish anyway?')) return;
      finish();
    }
    keys = e => {
      if ($('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (/^[1-4]$/.test(e.key)) pick(items[i].order[+e.key - 1]);
      else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON' && e.target.tagName !== 'A' && $('#fwd', box) && !$('#fwd', box).hidden) fwd();
    };
    function finish() {
      clearInterval(timer); timer = null; keys = null;
      const ok = items.filter(x => x.pick === x.q.a).length;
      items.forEach(x => { if (x.pick === x.q.a) delete S.wrong[x.q.key]; else S.wrong[x.q.key] = 1; });
      opt.done && opt.done(ok, items.length); save(); drawNav(opt.nav);
      const by = {}; items.forEach(x => { const b = by[x.q.topic.id] = by[x.q.topic.id] || { t: x.q.topic, ok: 0, n: 0 }; b.n++; if (x.pick === x.q.a) b.ok++; });
      const bad = items.filter(x => x.pick !== x.q.a), part = ok / items.length;
      box.innerHTML = `<div class="result"><div class="total">${ring(part * 100)}<p><b>${Math.round(part * 100)}%</b></p></div><div><p class="score">${ok} of ${items.length}</p><p>${part >= .8 ? 'Strong result. You are ready to discuss this in an interview.' : part >= .5 ? 'Good base. Review the questions below, then try again.' : 'Read the lessons again before the next attempt.'}</p>
        <div class="act"><button type="button" class="primary" id="again">${ic('rotate-ccw')}Try again</button><a class="btn" href="#/">Home</a></div></div></div>` +
        (Object.keys(by).length > 1 ? '<h2>By topic</h2><div class="bytopic">' + Object.values(by).sort((a, b) => a.ok / a.n - b.ok / b.n).map(b => `<a data-zone="${zone(b.t)}" href="#/t/${b.t.id}">${ic(b.t.id)}<span>${esc(short(b.t))}</span><i class="meter"><i style="width:${b.ok / b.n * 100}%"></i></i><b>${b.ok} of ${b.n}</b></a>`).join('') + '</div>' : '') +
        (bad.length ? '<h2>Questions to review</h2>' + '<div class="reviews">' + bad.map(x => `<div class="review"><h3>${x.q.q}</h3><p class="bad">${ic('x')}<span><span class="sr">Your answer: </span>${x.pick === null ? 'Not answered' : x.q.o[x.pick]}</span></p><p class="good">${ic('check')}<span><span class="sr">Correct: </span>${x.q.o[x.q.a]}</span></p><p class="why">${x.q.e}</p></div>`).join('') + '</div>' : '');
      $('#again', box).onclick = opt.again; window.scrollTo(0, 0);
    }
    show();
  }

  function quiz(t) {
    main.innerHTML = head(t, 'Quiz') + '<div id="box"></div>';
    run($('#box'), shuffle(pool([t])), { nav: t.id, again: () => quiz(t), done: (s, n) => { const b = S.quiz[t.id]; S.quiz[t.id] = { best: Math.max(s, b ? b.best : 0), total: n }; } });
  }

  function mistakes() {
    const qs = shuffle(pool(T).filter(q => S.wrong[q.key]));
    main.innerHTML = `<h1>My mistakes</h1><p class="lead">Questions you got wrong stay here until you answer them correctly.</p><div id="box"></div>`;
    if (qs.length) run($('#box'), qs, { nav: 'mistakes', mixed: true, again: route }); else $('#box').innerHTML = `<div class="empty"><span class="tile">${ic('circle-check')}</span><h2>Nothing to review</h2><p>Take a quiz or a mock test. Every question you miss waits for you here.</p><a class="btn primary" href="#/test">Take a mock test${ic('arrow-right')}</a></div>`;
  }

  function test() {
    main.innerHTML = `<h1>Mock test</h1><p class="lead">Mixed questions with one minute each. Answers appear at the end.</p><form class="setup"><fieldset><legend>Topics</legend><div class="quick"><button type="button" data-all="1">Select all</button><button type="button" data-all="">Clear</button></div>${MAP.map(([k, l, ids]) => `<div class="pick" data-zone="${k}"><h3>${l}</h3><div>${ids.map(id => T.find(t => t.id === id)).filter(Boolean).map(t => `<label class="pill"><input type="checkbox" name="t" value="${t.id}" checked><span>${ic(t.id)}${esc(short(t))}</span></label>`).join('')}</div></div>`).join('')}</fieldset>
      <fieldset class="start"><legend>Number of questions</legend><div class="seg">${[10, 20, 40].map(n => `<label><input type="radio" name="n" value="${n}"${n === 20 ? ' checked' : ''}><span>${n} <small>${n} min</small></span></label>`).join('')}</div><button class="primary">Start test${ic('arrow-right')}</button><p class="bad" id="err" role="alert"></p></fieldset></form>
      ${S.tests.length ? '<h2>Past results</h2><ol class="past">' + S.tests.slice(-10).reverse().map(r => { const p = Math.round(r.score / r.total * 100); return `<li><span>${esc(r.date)}</span><i class="meter"><i style="width:${p}%"></i></i><b>${r.score} of ${r.total}</b><em>${p}%</em></li>`; }).join('') + '</ol>' : ''}`;
    main.querySelectorAll('[data-all]').forEach(b => b.onclick = () => main.querySelectorAll('[name=t]').forEach(c => { c.checked = !!b.dataset.all; }));
    $('form').onsubmit = e => {
      e.preventDefault();
      const f = new FormData(e.target), ids = f.getAll('t');
      if (!ids.length) { $('#err').textContent = 'Choose at least one topic.'; return; }
      const qs = shuffle(pool(T.filter(t => ids.includes(t.id)))).slice(0, +f.get('n'));
      main.innerHTML = '<h1>Mock test</h1><div id="box"></div>';
      run($('#box'), qs, { nav: 'test', test: true, seconds: qs.length * 60, again: test, done: (s, n) => S.tests.push({ date: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }), score: s, total: n }) });
    };
  }

  let sqlReady = null;
  const engine = () => sqlReady || (sqlReady = new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'app/vendor/sql-asm.js'; s.onload = () => initSqlJs().then(ok, no); s.onerror = no; document.head.append(s); }));
  const table = r => !r ? '<p>The query returned no rows.</p>' : `<div class="tw"><table><thead><tr>${r.columns.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${r.values.slice(0, 200).map(v => `<tr>${v.map(c => `<td>${c === null ? '<em>NULL</em>' : esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const drafts = {};
  function lab(i) {
    const k = LAB.tasks[i];
    main.innerHTML = `<h1>SQL lab</h1><p class="lead">Write real queries against a small shop database. It runs in your browser and resets on every run, so you cannot break anything.</p><div class="lab"><ol>${LAB.tasks.map((x, n) => `<li><a href="#/lab/${n}"${n === i ? ' aria-current="page"' : ''}${S.sql[n] ? ' class="done"' : ''}><span class="no">${S.sql[n] ? ic('check') + '<span class="sr">Solved</span>' : n + 1}</span>${esc(x.t)}</a></li>`).join('')}</ol><div>
      <h2>${esc(k.t)}<span class="tag">${k.l}</span></h2><p class="task">${esc(k.p)}</p><div class="editor"><div>${ic('sql')}query.sql<kbd>Ctrl Enter</kbd></div><textarea id="sql" spellcheck="false" aria-label="Your SQL query" placeholder="SELECT ...">${esc(drafts[i] || '')}</textarea></div>
      <div class="act"><button type="button" class="primary" id="run">${ic('play')}Run and check</button><button type="button" id="hint">${ic('lightbulb')}Hint</button><button type="button" id="ans">${ic('eye')}Show answer</button>${i < LAB.tasks.length - 1 ? `<a class="btn" href="#/lab/${i + 1}">Next task</a>` : ''}</div>
      <p class="mut">Column names do not matter, but column order does.${k.ordered ? ' Row order is checked too.' : ''}</p><div id="help"></div><div id="out" role="status"></div>
      <details><summary>Tables and data</summary><div class="a" id="tabs"><pre><code>${esc(LAB.schema)}</code></pre></div></details></div></div>`;
    const ta = $('#sql'), out = $('#out');
    ta.oninput = () => { drafts[i] = ta.value; };
    ta.onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); go(); } };
    $('#hint').onclick = () => { $('#help').innerHTML = `<div class="exp">${ic('lightbulb')}<div>${esc(k.h)}</div></div>`; };
    $('#ans').onclick = () => { $('#help').innerHTML = `<pre><code>${esc(k.s.replace(/ (FROM|LEFT JOIN|JOIN|WHERE|GROUP BY|HAVING|ORDER BY|UNION ALL) /g, '\n$1 '))}</code></pre>`; };
    async function go() {
      if (!ta.value.trim()) { out.innerHTML = '<p>Write a query first.</p>'; return; }
      out.innerHTML = '<p>Running…</p>';
      let db;
      try {
        const SQL = await engine(), fresh = () => { const d = new SQL.Database(); d.run(LAB.schema + LAB.data); return d; };
        db = fresh(); const want = db.exec(k.s)[0]; db.close();
        db = fresh(); const res = db.exec(ta.value), got = res[res.length - 1], ok = LAB.same(got, want, k.ordered);
        if (ok) { S.sql[i] = 1; save(); drawNav('lab'); }
        out.innerHTML = `<p class="verdict ${ok ? 'yes' : 'nope'}">${ic(ok ? 'circle-check' : 'triangle-alert')}<span><strong>${ok ? 'Correct.' : 'Not the expected result yet.'}</strong> Your query returned ${plural(got ? got.values.length : 0, 'row')}.</span></p>${table(got)}${ok ? '' : `<details><summary>Show the expected result</summary><div class="a">${table(want)}</div></details>`}`;
      } catch (e) { out.innerHTML = `<p class="bad"><strong>SQL error:</strong> ${esc(e && e.message || 'The SQL engine could not load. Check that app/vendor/sql-asm.js exists.')}</p>`; }
      finally { if (db) db.close(); }
    }
    $('#run').onclick = go;
    $('details', main).ontoggle = async e => {
      if (!e.target.open || $('#tabs h3')) return;
      const SQL = await engine(), d = new SQL.Database(); d.run(LAB.schema + LAB.data);
      const box = $('#tabs'); if (box) box.insertAdjacentHTML('beforeend', ['customers', 'products', 'orders', 'order_items', 'employees'].map(n => `<h3>${n}</h3>${table(d.exec('SELECT * FROM ' + n)[0])}`).join('')); d.close();
    };
  }

  // Search. The index is the plain text of all lessons, made at the first search.
  const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', '#39': "'" };
  const text = h => h.replace(/<\/(p|li|td|th|h\d|div|aside|text|dt|dd|pre|span|strong)>/g, ' ').replace(/<[^>]*>/g, '').replace(/&(lt|gt|amp|quot|#39);/g, (_, e) => ENT[e]).replace(/\s+/g, ' ');
  let index = null;
  function lookup(s) {
    index = index || ORDER.flatMap(t => t.lessons.map((l, i) => { const b = text(l.html); return { t, l, i, b, low: b.toLowerCase(), tl: l.title.toLowerCase(), tt: (t.title + ' ' + short(t)).toLowerCase() }; }));
    const q = s.toLowerCase().trim(), words = q.split(/\s+/).filter(Boolean); if (!words.length) return [];
    return index.filter(x => words.every(w => x.tl.includes(w) || x.low.includes(w) || x.tt.includes(w))).map(x => ({ x, w: x.tl.startsWith(q) ? 0 : x.tl.includes(q) ? 1 : words.every(w => x.tl.includes(w)) ? 2 : x.low.includes(q) ? 3 : 4 })).sort((a, b) => a.w - b.w).map(({ x }) => {
      const hit = Math.max(x.low.indexOf(q), 0) || Math.max(x.low.indexOf(words[0]), 0), at = Math.max(0, hit - 50), part = x.b.slice(at, at + 170).replace(/\s\S*$/, '');
      return { t: x.t, l: x.l, i: x.i, s: at ? '… ' + part.replace(/^\S*\s/, '') : part.trim() };
    });
  }
  const findConcepts = s => { const q = s.toLowerCase().trim(), all = [...WORDS.all, ...Object.values(WORDS.by).flat()]; return q.length < 2 ? [] : CIDS.map(id => { const n = C[id].n.toLowerCase(); return [id, n === q || all.some(([w, i]) => i === id && w.toLowerCase() === q) ? 0 : n.startsWith(q) ? 1 : n.includes(q) ? 2 : all.some(([w, i]) => i === id && w.toLowerCase().includes(q)) ? 3 : 9]; }).filter(x => x[1] < 9).sort((a, b) => a[1] - b[1]).map(x => x[0]); };
  const lit = (s, q) => { const w = q.trim().split(/\s+/).filter(Boolean).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')); return w.length ? s.split(new RegExp('(' + w.join('|') + ')', 'i')).map((p, i) => i % 2 ? '<mark>' + esc(p) + '</mark>' : esc(p)).join('') : esc(s); };
  function search(s) {
    const hits = lookup(s), cs = findConcepts(s);
    main.innerHTML = `<h1>${plural(hits.length, 'lesson')} for “${esc(s)}”</h1>` + (cs.length ? `<div class="ccards">${cs.slice(0, 6).map(ccard).join('')}</div>` : '') + (hits.length ? '<ul class="rows found">' + hits.map(h => `<li><a data-zone="${zone(h.t)}" href="#/t/${h.t.id}/${h.i}"><span class="tile">${ic(h.t.id)}</span><span class="t">${lit(h.l.title, s)}</span><span class="r">${esc(short(h.t))}</span><span class="s">${lit(h.s, s)} …</span></a></li>`).join('') + '</ul>' : '<p class="lead">Try a shorter word, such as “index” or “cache”.</p>');
  }
  const find = $('#find');
  function openFind() {
    if (find.open || !find.showModal) return;
    find.innerHTML = `<div class="fbox"><label>${ic('search')}<input type="search" placeholder="Search 474 lessons and all concepts" aria-label="Search lessons and concepts" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="hits"></label><div id="hits" role="listbox" aria-label="Results"></div><p class="keys"><span><kbd>↑</kbd><kbd>↓</kbd> choose</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span></p></div>`.replace('474', ORDER.reduce((n, t) => n + t.lessons.length, 0));
    const inp = $('input', find), list = $('#hits'); let at = 0;
    const mark = () => { const o = [...list.querySelectorAll('a')]; o.forEach((a, i) => { a.setAttribute('aria-selected', i === at); }); if (o[at]) { inp.setAttribute('aria-activedescendant', o[at].id); o[at].scrollIntoView({ block: 'nearest' }); } else inp.removeAttribute('aria-activedescendant'); };
    const line = (h, z, i, a, b, c) => `<a role="option" data-zone="${z}" href="${h}"><span class="tile">${ic(i)}</span><span><b>${a}</b><small>${b}</small></span>${c ? `<em>${c}</em>` : ''}</a>`;
    const draw = () => {
      const s = inp.value.trim(); at = 0;
      if (!s) { const n = nextUp(); list.innerHTML = '<h3>Go to</h3>' + (n ? line(`#/t/${n[0].id}/${n[1]}`, zone(n[0]), n[0].id, esc(n[0].lessons[n[1]].title), 'Your next lesson') : '') + line('#/map', 'whole', 'waypoints', 'Concept map', 'See each topic as steps, in learning order') + line('#/problems', 'code', 'list-checks', 'Coding problems', 'LeetCode problems by pattern') + line('#/lab/0', 'data', 'table', 'SQL lab', 'Write real queries') + line('#/test', 'svc', 'timer', 'Mock test', 'One minute per question') + line('#/mistakes', 'ai', 'rotate-ccw', 'My mistakes', 'Questions to review'); }
      else {
        const q = s.toLowerCase(), stem = q.slice(0, Math.max(3, q.length - 2)), rank = t => short(t).toLowerCase().includes(q) ? 0 : q.length > 3 && short(t).toLowerCase().includes(stem) ? 1 : (t.title + ' ' + t.summary).toLowerCase().includes(q) ? 2 : 9, ts = ORDER.filter(t => rank(t) < 9).sort((a, b) => rank(a) - rank(b)).slice(0, 3), hits = lookup(s), cs = findConcepts(s).slice(0, 4);
        list.innerHTML = (cs.length ? '<h3>Concepts</h3>' + cs.map(id => line('#/c/' + id, czone(id), 'waypoints', lit(C[id].n, s), C[id].s)).join('') : '') + (ts.length ? '<h3>Topics</h3>' + ts.map(t => line('#/t/' + t.id, zone(t), t.id, lit(short(t), s), esc(t.summary))).join('') : '') + (hits.length ? '<h3>Lessons</h3>' + hits.slice(0, 7).map(h => line(`#/t/${h.t.id}/${h.i}`, zone(h.t), h.t.id, lit(h.l.title, s), lit(h.s, s), esc(short(h.t)))).join('') + (hits.length > 7 ? line('#/search/' + encodeURIComponent(s), 'whole', 'search', `Show all ${hits.length} lessons`, 'Open the full list') : '') : ts.length || cs.length ? '' : `<p class="none">No lesson contains “${esc(s)}”. Try a shorter word.</p>`);
      }
      list.querySelectorAll('a').forEach((a, i) => { a.id = 'hit' + i; a.tabIndex = -1; a.onmousemove = () => { if (at !== i) { at = i; mark(); } }; a.onclick = () => find.close(); }); mark();
    };
    inp.oninput = draw;
    inp.onkeydown = e => {
      const n = list.querySelectorAll('a').length;
      if (e.key === 'Escape') { e.preventDefault(); find.close(); return; } // a search field uses the first Escape to clear itself
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (n) { at = (at + (e.key === 'ArrowDown' ? 1 : -1) + n) % n; mark(); } }
      else if (e.key === 'Enter') { e.preventDefault(); const a = list.querySelectorAll('a')[at]; if (a) { const h = a.getAttribute('href'); find.close(); location.hash = h; } }
    };
    document.querySelectorAll('dialog[open]').forEach(d => d.close()); draw(); find.showModal(); inp.focus();
  }

  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  const places = {}; let here = null, lastY = 0;
  // again === true: the same page with new progress. Windows stay open and the focus stays where it is.
  function route(again) {
    again = again === true;
    clearInterval(timer); timer = null; keys = null;
    // Back and Forward return to the place that you left. A new page starts at the top.
    if (here) places[here] = lastY;
    const st = history.state && history.state.k, came = st ? places[st] || 0 : 0;
    here = st || Date.now() + '-' + Math.random(); if (!st) try { history.replaceState({ k: here }, ''); } catch (e) { /* some browsers refuse this for local files */ }
    const p = location.hash.replace(/^#\/?/, '').split('/'), t = p[0] === 't' && T.find(x => x.id === p[1]);
    const at = t ? t.lessons[p[2]] : null, tab = { quiz: 'Quiz', qa: 'Interview questions', real: 'Real world', concepts: 'Concepts', plain: 'In plain words' }[p[2]], page = { map: 'Concept map', review: 'Daily review', problems: 'Coding problems', lab: 'SQL lab', test: 'Mock test', mistakes: 'My mistakes', search: 'Search' }[p[0]];
    const mt = p[0] === 'map' && MAPTOPICS.find(x => x.id === p[1]);
    let query = p.slice(1).join('/'); try { query = decodeURIComponent(query); } catch (e) { /* keep raw text */ }
    if (!again) { closeNav(); document.querySelectorAll('dialog[open]').forEach(d => d.close()); }
    const con = p[0] === 'c' && C[p[1]] && C[p[1]].s ? p[1] : null, ct = con && T.find(x => x.id === C[con].t);
    setTop(t || ct, t ? (at ? at.title : tab) : con ? C[con].n : mt ? 'Concept map: ' + short(mt) : page || 'Home', t ? (at ? at.title : short(t) + (tab ? ': ' + tab : '')) : con ? C[con].n : mt ? 'Concept map: ' + short(mt) : page);
    drawNav(t ? t.id : con ? ct.id : page ? p[0] : '');
    if (at) trail = [{ h: '#/t/' + t.id + '/' + p[2], n: at.title }]; else if (!con) trail = [];
    if (t) { if (p[2] === 'quiz') quiz(t); else if (p[2] === 'qa') qa(t); else if (p[2] === 'real') realWorld(t); else if (p[2] === 'concepts') topicConcepts(t); else if (p[2] === 'plain') plainTopic(t); else if (at) lesson(t, +p[2]); else topic(t); }
    else if (p[0] === 'lab') lab(LAB.tasks[p[1]] ? +p[1] : 0);
    else if (con) concept(con, came); else if (p[0] === 'map') mt ? topicMap(mt) : conceptMap();
    else if (p[0] === 'problems') problems(); else if (p[0] === 'test') test(); else if (p[0] === 'mistakes') mistakes(); else if (p[0] === 'review') review();
    else if (p[0] === 'search') search(query);
    else home();
    document.body.classList.toggle('reading', !!at || !!con);
    window.scrollTo(0, came); progress(); if (!again) main.focus({ preventScroll: true });
    if (started && !again && !calm && main.animate) main.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' });
    started = true;
  }
  const bar = $('#bar'), progress = () => { const h = document.documentElement.scrollHeight - innerHeight; bar.style.transform = `scaleX(${h > 0 ? Math.min(1, scrollY / h) : 0})`; lastY = scrollY; };
  addEventListener('scroll', progress, { passive: true });
  const themeBtn = $('#theme'), drawTheme = () => { const dark = document.documentElement.dataset.theme === 'dark'; themeBtn.innerHTML = ic(dark ? 'sun' : 'moon'); themeBtn.setAttribute('aria-label', dark ? 'Use the light theme' : 'Use the dark theme'); themeBtn.title = themeBtn.getAttribute('aria-label'); };
  themeBtn.onclick = () => { const flip = () => { S.theme = document.documentElement.dataset.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; save(); drawTheme(); }; document.startViewTransition && !calm ? document.startViewTransition(flip) : flip(); };
  drawTheme();
  $('#open-find').innerHTML = ic('search') + '<span>Search lessons</span><kbd>Ctrl K</kbd>'; $('#open-find').setAttribute('aria-label', 'Search lessons'); $('#open-find').onclick = openFind;
  document.querySelectorAll('dialog').forEach(d => d.addEventListener('click', e => { if (e.target === d) d.close(); }));
  $('#menu').innerHTML = ic('menu');
  const menu = $('#menu');
  function closeNav() { nav.classList.remove('open'); menu.setAttribute('aria-expanded', 'false'); }
  menu.onclick = e => { e.stopPropagation(); nav.classList.add('open'); menu.setAttribute('aria-expanded', 'true'); ($('.item[aria-current]', nav) || $('.brand', nav)).focus({ preventScroll: true }); };
  document.addEventListener('click', e => { if (nav.classList.contains('open') && !nav.contains(e.target)) closeNav(); });
  document.addEventListener('keydown', e => { if ((e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))) { e.preventDefault(); openFind(); return; } if (e.key === 'Escape' && nav.classList.contains('open')) { closeNav(); menu.focus(); } if (keys) keys(e); });
  window.addEventListener('hashchange', route);
  route();
  // For sync.js. replace() takes over progress from another device. It draws the page again only where nobody is in the middle of something.
  const shown = () => { drawNav(); if (/^#?\/?$|^#\/(t\/[a-z-]+|map.*|review|mistakes)$/.test(location.hash)) { const y = scrollY; route(true); scrollTo(0, y); } };
  // Another tab of this browser marked something: take it over, so that the older copy in this tab does not overwrite it
  const pull = () => { const n = load(); if (!n.read || JSON.stringify(n) === JSON.stringify(S)) return; Object.assign(S, n); shown(); };
  addEventListener('storage', e => { if (e.key === KEY) pull(); });
  window.APP = { pull, S, ic, esc, problems: ALL.length, concepts: CIDS.length, replace(n) { Object.assign(S, n); store(); shown(); } };
})();
