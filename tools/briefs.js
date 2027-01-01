// Plain-words briefs: briefs/<topic>.md explains each lesson in a few simple sentences, a short picture story, three points and a quick check.
// The notes stay as they are. A brief belongs to a lesson by number and title, so a wrong match stops the build.
// Check one topic: node tools/build.js --brief tcp-udp    List its lessons and quiz questions: node tools/build.js --quiz tcp-udp
const fs = require('fs'), path = require('path');
const words = s => s.trim().split(/\s+/).length, isMock = t => t.startsWith('Mock interview');

module.exports = ({ root, inline, topics, strict, only }) => {
  const win = {}; new Function('window', fs.readFileSync(path.join(__dirname, 'pics.js'), 'utf8'))(win);
  const PICS = win.PICS, esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  // A scene is a row of pictures: "chef-hat > cooking-pot* cooking-pot~". Marks: * important, ! wrong or lost, ~ faint. "server=A" adds a label ("_" is a space).
  const scene = s => s.split(' ').map(w => {
    if (w === '>') return '<i class="ar"></i>';
    const m = w.match(/^([a-z0-9-]+)([*!~]?)(?:=(\S+))?$/);
    if (!m || !PICS[m[1]]) throw new Error(`Unknown picture "${w}". See tools/pics.js for the names.`);
    const l = m[3] && m[3].replace(/_/g, ' '); if (l && l.length > 14) throw new Error(`Label longer than 14 characters: ${l}`);
    return `<span class="pc${{ '*': ' hi', '!': ' no', '~': ' dim' }[m[2]] || ''}"><b><svg viewBox="0 0 24 24" aria-hidden="true">${PICS[m[1]]}</svg></b>${l ? `<small>${esc(l)}</small>` : ''}</span>`;
  }).join('');
  // A row must fit beside its neighbours without a line break (pixels, a little on the safe side)
  const fits = (s, n) => { const w = s.split(' ').reduce((a, x) => a + 6 + (x === '>' ? 20 : Math.max(38, (x.split('=')[1] || '').length * 7.2)), -6), room = [0, 0, 320, 205, 150][n]; if (w > room) throw new Error(`The picture row is too wide (${Math.round(w)} of ${room}) for ${n} frames. Use fewer pictures or shorter labels: ${s}`); };
  const max = (what, s, n) => { if (s.length > n) throw new Error(`${what} has ${s.length} characters, the limit is ${n}: ${s}`); return inline(s); };

  let made = 0; const problems = [];
  for (const t of topics) {
    const file = path.join(root, 'briefs', t.id + '.md'); if (only && t.id !== only) continue;
    if (!fs.existsSync(file)) { if (strict || only) problems.push(`No file briefs/${t.id}.md`); continue; }
    const seen = new Set(), names = new Set(), asked = new Map();
    for (const part of fs.readFileSync(file, 'utf8').replace(/\r/g, '').split(/^@@ /m).slice(1)) {
      const head = part.slice(0, part.indexOf('\n'));
      try {
        const m = head.match(/^(\d+) \| (.+)$/); if (!m) throw new Error('The first line must be "@@ 3 | Title of the lesson"');
        const i = +m[1], l = t.lessons[i]; if (!l || l.title !== m[2].trim()) throw new Error(`Lesson ${i} is called "${l ? l.title : 'nothing'}"`);
        if (isMock(l.title)) throw new Error('Mock interviews have no brief'); if (seen.has(i)) throw new Error('Two briefs for this lesson'); seen.add(i);
        const f = { Simple: '', Like: '', Breaks: '', Quiz: '' }, lists = { Like: [], Remember: [] }; let at = '';
        for (const s of part.slice(head.length + 1).split('\n')) {
          if (!s.trim()) continue;
          const k = s.match(/^(Simple|Like|Breaks|Remember|Quiz):\s*(.*)$/);
          if (k) { at = k[1]; if (at !== 'Remember') f[at] = k[2].trim(); } else if (s.startsWith('- ') && lists[at]) lists[at].push(s.slice(2).trim()); else throw new Error('Cannot read this line: ' + s);
        }
        const n = words(f.Simple); if (n < 15 || n > 60) throw new Error(`"Simple" has ${n} words, it needs 15 to 60`);
        if (!f.Like || names.has(f.Like.toLowerCase())) throw new Error(f.Like ? `"Like: ${f.Like}" is used twice in this topic` : '"Like:" is missing'); names.add(f.Like.toLowerCase());
        if (lists.Like.length < 2 || lists.Like.length > 4) throw new Error('The picture story needs 2 to 4 frames'); if (lists.Remember.length !== 3) throw new Error('"Remember:" needs exactly 3 points');
        const frames = lists.Like.map(s => { const [a, b, c, ...x] = s.split(' | '); if (!b || x.length || / \|$/.test(s)) throw new Error('A frame is "pictures | what you see | what it really is": ' + s); fits(a, lists.Like.length); return [scene(a), max('The frame text', b, 110), c ? max('The real meaning', c, 110) : '']; });
        const q = /^(none)?$/.test(f.Quiz) ? [] : f.Quiz.split(/,\s*/).map(x => { if (!t.quiz[x]) throw new Error('No quiz question ' + x); if (asked.has(x)) throw new Error(`Quiz question ${x} is already used in lesson ${asked.get(x)}`); asked.set(x, i); return +x; }); if (q.length > 3) throw new Error('At most 3 quiz questions');
        l.b = Object.assign({ s: inline(f.Simple), t: max('"Like"', f.Like, 60), f: frames, r: lists.Remember.map(s => max('A point to remember', s, 150)), q }, f.Breaks && { x: max('"Breaks"', f.Breaks, 220) }); made++;
      } catch (e) { problems.push(`briefs/${t.id}.md, ${head}: ${e.message}`); }
    }
    if (strict || only) t.lessons.forEach((l, i) => { if (!isMock(l.title) && !seen.has(i)) problems.push(`briefs/${t.id}.md: lesson ${i} has no brief: ${l.title}`); });
  }
  // A normal build leaves out a brief with a mistake and says so. Only --strict and --brief stop.
  if (problems.length && (strict || only)) throw new Error(problems.join('\n')); if (problems.length) console.warn(`${problems.length} briefs left out:\n${problems.join('\n')}`);
  return made;
};
