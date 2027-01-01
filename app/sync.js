/* Optional account: progress is kept in the browser first and copied to one Firestore record of the person.
   Nothing is loaded from Google before somebody opens the sign-in window or has signed in on this browser. */
(function () {
  const MAPS = ['read', 'quiz', 'wrong', 'qa', 'sql', 'solved', 'known', 'due'], same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const pick = s => { const o = {}; MAPS.forEach(k => { o[k] = (s && s[k]) || {}; }); o.tests = (s && s.tests) || []; return o; };
  // What comes from the database is checked before it is used: only known fields, plain keys and values of the right kind
  const num = x => typeof x === 'number' && isFinite(x), one = x => x ? 1 : undefined, KIND = {
    read: one, wrong: one, sql: one, solved: one, known: one, qa: x => /^[a-z]{1,12}$/.test(x) ? x : undefined,
    quiz: x => x && num(x.best) && num(x.total) && x.total > 0 ? { best: x.best, total: x.total } : undefined,
    due: x => Array.isArray(x) && num(x[0]) && num(x[1]) ? [x[0], x[1]] : undefined
  };
  function clean(s) {
    const o = pick({}); s = s && typeof s === 'object' ? s : {};
    for (const k of MAPS) for (const [id, x] of Object.entries(s[k] && typeof s[k] === 'object' ? s[k] : {})) { const v = /^[a-z0-9][\w./-]{0,99}$/i.test(id) ? KIND[k](x) : undefined; if (v !== undefined) o[k][id] = v; }
    o.tests = (Array.isArray(s.tests) ? s.tests : []).filter(t => t && num(t.score) && num(t.total)).map(t => ({ date: String(t.date).replace(/[^\w ,./-]/g, '').slice(0, 30), score: t.score, total: t.total })); return o;
  }
  const parse = x => { try { return clean(JSON.parse(x)); } catch (e) { return null; } };
  // Both sides changed the same entry since the last common state
  const both = (k, a, b) => a === undefined ? b : b === undefined ? a
    : k === 'quiz' ? (b.best / b.total > a.best / a.total ? b : a)
      : k === 'due' ? (b[1] > a[1] ? b : a) : a;
  // base: the last state that both sides had. So "marked as unread" on one device is not undone by the other one.
  function merge(base, mine, theirs) {
    base = pick(base); mine = pick(mine); theirs = pick(theirs); const o = {};
    for (const k of MAPS) {
      o[k] = {};
      for (const id of new Set([...Object.keys(theirs[k]), ...Object.keys(mine[k])])) {
        const b = base[k][id], m = mine[k][id], t = theirs[k][id], v = same(m, b) ? t : same(t, b) ? m : both(k, m, t); if (v !== undefined) o[k][id] = v;
      }
    }
    o.tests = theirs.tests.concat(mine.tests.slice(base.tests.length)); return o;
  }
  // Equal content, also when the entries were added in another order
  const sorted = s => { const p = pick(s), o = {}; MAPS.forEach(k => { o[k] = Object.keys(p[k]).sort().map(i => [i, p[k][i]]); }); o.tests = p.tests; return JSON.stringify(o); };
  if (typeof module === 'object') { module.exports = { merge, sorted, clean, parse }; return; }

  const cfg = window.FIREBASE, app = window.APP, btn = document.querySelector('#account'), box = document.querySelector('#signin'); if (!cfg || !app || !/^http/.test(location.protocol)) return;
  const META = 'learning-sync', GAP = 30000, ic = app.ic, esc = app.esc;
  // The last state that this browser and the account had in common. Without browser storage it lasts until the tab closes.
  let mem = {}, broken = false;
  const meta = () => { if (broken) return mem; try { return JSON.parse(localStorage.getItem(META)) || {}; } catch (e) { return mem; } }, setMeta = m => { mem = m || {}; try { m ? localStorage.setItem(META, JSON.stringify(m)) : localStorage.removeItem(META); } catch (e) { broken = true; } };
  let fb = null, loading = null, user = null, state = '', savedAt = 0, asked = 0, timer = null, busy = null, note = '', sure = '', waits = false, open = false, fails = 0, leaving = false;
  const local = () => pick(app.S), dirty = () => sorted(local()) !== sorted(meta().base);

  function load() {
    const at = n => import(`https://www.gstatic.com/firebasejs/13.5.1/firebase-${n}.js`);
    return loading = loading || Promise.all([at('app'), at('auth'), at('firestore-lite')]).then(([a, u, f]) => {
      const own = Object.assign({}, cfg); delete own.emulator; const x = a.initializeApp(own), auth = u.getAuth(x), db = f.getFirestore(x);
      if (cfg.emulator) { u.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true }); f.connectFirestoreEmulator(db, '127.0.0.1', 8085); window.SYNC = { as: id => u.signInWithCredential(auth, u.GoogleAuthProvider.credential(JSON.stringify({ sub: id, email: id + '@example.com', email_verified: true, name: id }))), sync, auth, db, f }; }
      fb = { u, f, auth, db }; u.onAuthStateChanged(auth, came); return fb;
    }).catch(e => { loading = null; throw e; });
  }
  function came(u) {
    user = u; note = ''; waits = false;
    if (u) { const m = meta(); if (m.uid !== u.uid) { if (m.uid) app.replace(pick({})); setMeta({ uid: u.uid, base: pick({}) }); } sync(); }
    draw();
  }

  // Only one tab of this browser talks to the database at a time. Otherwise a tab with an older copy would look like somebody who removed things.
  const alone = f => navigator.locks ? navigator.locks.request(META, f) : f();
  // Read the record, merge, and write only when something is new
  function sync() {
    if (!user || !fb || leaving) return Promise.resolve(false); if (busy) return busy;
    clearTimeout(timer); timer = null; const me = user.uid, ref = fb.f.doc(fb.db, 'progress', me); let again = false; state = 'busy'; asked = Date.now(); draw();
    busy = alone(async () => {
      app.pull(); if (!user || user.uid !== me || meta().uid !== me) return false; // signed out in another tab
      const start = local(), base = pick(meta().base);
      const out = await fb.f.runTransaction(fb.db, async tx => {
        const d = await tx.get(ref), got = d.exists() ? parse(d.data().s) : null;
        // The record was there before and is gone: do not write it again, and do not empty this browser
        if (!d.exists() && sorted(base) !== sorted({})) return null;
        const out = got ? merge(base, start, got) : merge({}, start, {});
        if (!got || sorted(out) !== sorted(got)) tx.set(ref, { v: 1, s: JSON.stringify(out), at: fb.f.serverTimestamp() }); return out;
      });
      if (!user || user.uid !== me) return false;
      if (!out) { again = await missing(); return false; }
      // Something may have been marked while the request was on its way
      app.pull(); const now = merge(start, local(), out), news = sorted(now) !== sorted(local()); setMeta({ uid: me, base: out }); if (news) app.replace(now);
      state = 'ok'; fails = 0; savedAt = Date.now(); return true;
    }).catch(e => { state = navigator.onLine === false ? 'offline' : e && e.code === 'resource-exhausted' ? 'full' : 'error'; fails++; return false; })
      .finally(() => { busy = null; if (user && state === 'busy') state = ''; if (user && (again || dirty() || fails)) plan(!fails ? 0 : state === 'full' ? 3600000 : Math.min(600000, 15000 * 2 ** fails)); draw(); });
    return busy;
  }
  // true: the account is still there, only its record is gone, so this browser's progress is saved again.
  // Otherwise the person deleted everything on another device: sign out here and leave this browser's progress alone.
  async function missing() {
    try { await user.reload(); setMeta({ uid: user.uid, base: pick({}) }); return true; }
    catch (e) { if (!/user-not-found|user-token-expired|user-disabled|invalid-user-token/.test(e.code)) throw e; user = null; setMeta(null); await fb.u.signOut(fb.auth); note = 'This account was deleted on another device. The progress in this browser is still here.'; return false; }
  }
  function plan(wait) { if (!timer && user) timer = setTimeout(() => { timer = null; sync(); }, Math.max(wait || 0, 4000, asked + GAP - Date.now())); }

  function toast(t) { const p = document.createElement('p'); p.id = 'toast'; p.setAttribute('role', 'status'); document.body.append(p); p.innerHTML = ic('circle-check') + `<span>${t}</span>`; setTimeout(() => p.remove(), 5000); }
  async function signIn() {
    if (waits) return; note = ''; waits = true; draw(); try { await load(); const p = new fb.u.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); await fb.u.signInWithPopup(fb.auth, p); waits = false; box.close(); toast('You are signed in. Your progress is saved by itself.'); }
    catch (e) { waits = false; const c = e && e.code || ''; note = /popup-closed|cancelled-popup/.test(c) ? '' : /popup-blocked/.test(c) ? 'Your browser blocked the Google window. Allow pop-ups for this site and try again.' : /unauthorized-domain/.test(c) ? 'This address is not allowed for sign-in yet.' : 'Signing in did not work. Check your connection and try again.'; draw(); }
  }
  async function signOut(force) {
    if (!force) { await sync(); if (dirty()) { sure = 'out'; draw(); return; } }
    clearTimeout(timer); timer = null; sure = ''; await fb.u.signOut(fb.auth); setMeta(null); app.replace(pick({})); state = ''; box.close();
  }
  async function forget() {
    leaving = true;
    try {
      if (busy) await busy; clearTimeout(timer); timer = null; const u = user;
      // Google allows deleting an account only shortly after a sign-in. Ask first, so that the name and email address are really deleted too.
      if (Date.now() - Date.parse(u.metadata.lastSignInTime) > 240000) await fb.u.reauthenticateWithPopup(u, new fb.u.GoogleAuthProvider());
      await fb.f.deleteDoc(fb.f.doc(fb.db, 'progress', u.uid)); setMeta(null);
      await fb.u.deleteUser(u);
      user = null; sure = ''; note = 'Your saved data is deleted. The progress in this browser is still here.'; draw();
    } catch (e) { sure = ''; note = ''; box.close(); toast('Deleting was not finished. Please try again.'); if (user) setMeta({ uid: user.uid, base: pick({}) }); }
    leaving = false; draw();
  }

  const ago = () => { const m = Math.round((Date.now() - savedAt) / 60000); return m < 1 ? 'just now' : m === 1 ? '1 minute ago' : m < 60 ? m + ' minutes ago' : 'more than an hour ago'; };
  const G = '<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
  const says = () => state === 'busy' ? 'Saving…' : state === 'offline' ? 'You are offline. Your progress is safe in this browser and is sent later.' : state === 'full' ? 'The daily limit for saving is reached. Your progress is safe in this browser and is sent tomorrow.' : state === 'error' ? 'The account cannot be reached. Your progress is safe in this browser. The site tries again by itself.' : dirty() ? 'Saving by itself…' : savedAt ? `Saved ${ago()}. New progress is saved by itself.` : 'New progress is saved by itself.';
  // Two devices, one list: what is ticked on the laptop arrives on the phone
  const row = (x, y, w, k) => `<rect class="bx" x="${x}" y="${y}" width="11" height="11" rx="3.5"/><path class="tk ${k}" d="M${x + 2.8} ${y + 5.8}l2 2 3.6-4.2"/><rect class="ln" x="${x + 18}" y="${y + 3}" width="${w}" height="5" rx="2.5"/>`;
  const SCENE = `<svg class="sc" viewBox="0 0 260 168" aria-hidden="true"><path class="way" d="M112 34C138 2 186 2 207 42"/><circle class="dot" r="5"/><rect class="dev" x="18" y="36" width="142" height="92" rx="9"/><path class="dev" d="M6 128h166l-7 12H13z"/>${row(36, 54, 76, 'on')}${row(36, 76, 58, 'on')}${row(36, 98, 68, 'a')}<rect class="dev" x="182" y="44" width="62" height="108" rx="11"/><path class="dev" d="M206 52h14"/>${row(192, 66, 20, 'on')}${row(192, 88, 16, 'on')}${row(192, 110, 20, 'b')}</svg>`;
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`, count = k => Object.keys(app.S[k] || {}).length;
  const stat = (i, n, of, w) => `<li>${ic(i)}<b>${n}${of ? `<small> of ${of}</small>` : ''}</b><span>${w}</span></li>`;
  const face = name => `<b>${esc(name.trim()[0].toUpperCase())}${user.photoURL ? `<img src="${esc(user.photoURL)}" alt="" referrerpolicy="no-referrer">` : ''}</b>`;
  function draw() {
    const name = user && (user.displayName || user.email || 'Your account'), bad = /offline|full|error/.test(state);
    btn.hidden = false; btn.classList.toggle('in', !!user); btn.innerHTML = user ? `${face(name)}${bad ? '<i></i>' : ''}` : ic('user') + '<span>Sign in</span>'; btn.setAttribute('aria-label', user ? `Your account: ${name}. ${says()}` : 'Sign in to save your progress'); btn.title = user ? name : 'Sign in to save your progress'; if (!box.open) return;
    const had = document.activeElement && box.contains(document.activeElement) && document.activeElement.dataset.a, b = (a, i, t, c) => `<button type="button"${c ? ` class="${c}"` : ''} data-a="${a}">${i ? ic(i) : ''}<span>${t}</span></button>`;
    const close = `<button type="button" class="icon px" data-a="x" aria-label="Close">${ic('x')}</button>`, warn = (h, p, x) => `<div class="ask"><h3>${h}</h3><p>${p}</p><div class="act">${x}</div></div>`;
    box.classList.toggle('wide', !user);
    if (user) box.innerHTML = `<div class="sbox">${close}<header class="who">${face(name)}<div><h2>${esc(name)}</h2><p>${esc(user.email || '')}</p></div></header>
      <p class="sst${bad ? ' bad' : state === 'busy' ? ' busy' : ''}" role="status">${ic(bad ? 'triangle-alert' : state === 'busy' ? 'refresh-cw' : 'circle-check')}<span>${says()}</span></p>` + (sure === 'out'
        ? warn('Sign out now?', 'Some progress is not in your account yet. If you sign out now, it is lost.', b('stay', '', 'Stay signed in', 'primary') + b('outnow', '', 'Sign out and lose it'))
        : sure === 'del' ? warn('Delete your saved data?', 'This deletes your account here and the progress stored in it. The progress in this browser stays.', b('stay', '', 'Keep my data', 'primary') + b('delnow', 'trash-2', 'Delete it', 'risk'))
          : `<ul class="sstat">${stat('book-open', count('read'), window.TOPICS.reduce((n, t) => n + t.lessons.length, 0), 'lessons read')}${stat('list-checks', count('quiz'), window.TOPICS.length, 'topic quizzes taken')}${stat('circle-check', count('solved'), app.problems, 'problems solved')}${stat('waypoints', count('known'), app.concepts, 'concepts understood')}</ul>
            <div class="act">${b('out', 'log-out', 'Sign out')}</div><p class="fine">Signing out removes your progress from this browser. It comes back when you sign in again. <button type="button" class="lk" data-a="del">Delete my saved data</button></p>`) + '</div>';
    else {
      const n = count('read'), m = count('solved'), here = [n && plural(n, 'lesson') + ' read', m && plural(m, 'problem') + ' solved'].filter(Boolean).join(' and ');
      box.innerHTML = `<div class="sbox two">${close}<div class="sview" data-theme="dark">${SCENE}<p>${here ? `<b>${here}</b> in this browser. Sign in and ${n + m === 1 ? 'it comes' : 'they come'} along.` : 'Tick a lesson on your laptop. It is ticked on your phone too.'}</p></div>
        <div class="sform"><h2>Keep your progress on every device</h2><ul class="gains"><li>${ic('check')}Go on reading where you stopped</li><li>${ic('check')}Keep quiz results, solved problems and daily review</li><li>${ic('check')}Work offline. Changes are sent later</li></ul>
        <button type="button" class="gbtn" data-a="in"${waits ? ' aria-disabled="true"' : ''}>${waits ? '<i class="spin"></i>' : G}<span>${waits ? 'Waiting for Google…' : 'Sign in with Google'}</span></button>${waits ? '<p class="fine" role="status">Choose your account in the Google window.</p>' : ''}${note ? `<p class="sst${/(deleted|still here)/.test(note) ? '' : ' bad'}" role="alert">${ic(/(deleted|still here)/.test(note) ? 'circle-check' : 'triangle-alert')}<span>${note}</span></p>` : ''}
        <details class="priv"${open ? ' open' : ''}><summary>${ic('shield-check')}<span>What is stored about me?</span></summary><p>Your name, email address and learning progress are stored with Google Firebase, only to show you your own progress. They are encrypted on the way and in storage. The site never sees your password. Other visitors cannot see your data, but the owner of this site can. You can delete it here at any time.</p></details>
        <p class="fine">Everything also works without an account.</p></div></div>`;
      box.querySelector('.priv').ontoggle = e => { open = e.target.open; };
    }
    if (had) (box.querySelector(`[data-a="${had}"]`) || box.querySelector('[data-a]')).focus();
  }
  // No picture from Google: the first letter stays
  for (const el of [box, btn]) el.addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);
  box.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a; if (a === 'x') box.close(); else if (a === 'in') signIn(); else if (a === 'out') signOut(); else if (a === 'outnow') signOut(true); else if (a === 'del' || a === 'stay') { sure = a === 'del' ? 'del' : ''; draw(); } else if (a === 'delnow') forget(); });
  // The Google library is fetched when the window opens, so that the click on the button can open the pop-up at once
  btn.onclick = () => { sure = ''; if (!box.open) box.showModal(); draw(); load().catch(() => { note = 'The sign-in service could not load. Check your connection.'; draw(); }); };
  document.addEventListener('progress', () => { if (user) { plan(); draw(); } });
  document.addEventListener('visibilitychange', () => { if (!user) return; if (document.visibilityState === 'hidden') { if (dirty()) sync(); } else if (Date.now() - asked > 300000) sync(); });
  addEventListener('online', () => { if (user) sync(); });
  draw(); if (meta().uid) load().catch(() => { state = 'offline'; draw(); });
})();
