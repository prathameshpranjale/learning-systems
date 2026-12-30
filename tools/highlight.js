// Colours keywords, strings and comments in code blocks. Used by build.js. No dependencies.
// Tokens become <i class="k|s|c">, not <span>: the search in app.js puts a space at every </span>, which would split code.
const w = s => new Set(s.split(' '));
const C = 'auto break case char const continue default do double else enum extern float for goto if inline int long register return short signed sizeof static struct switch typedef union unsigned void volatile while bool true false NULL _Atomic _Bool _Thread_local restrict nullptr';
const KEYS = {
  python: w('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield'),
  java: w('abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for if implements import instanceof int interface long native new null package permits private protected public return sealed short static super switch synchronized this throw throws transient true false try var void volatile while'),
  c: w(C),
  cpp: w(C.replace(' restrict', '') + ' alignas alignof catch char8_t char16_t char32_t class co_await co_return co_yield concept const_cast consteval constexpr constinit decltype delete dynamic_cast explicit export final friend mutable namespace new noexcept operator override private protected public reinterpret_cast requires static_assert static_cast template this thread_local throw try typeid typename using virtual wchar_t'),
  go: w('break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var nil true false'),
  js: w('async await break case catch class const continue debugger default delete do else export extends false finally for function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while yield'),
  rust: w('as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while')
};
const NAMES = { python: 'Python', java: 'Java', cpp: 'C++', c: 'C', go: 'Go', js: 'JavaScript', rust: 'Rust' };

// Labelled, but never offered as language tabs
const PLAIN = { sql: 'SQL', json: 'JSON', bash: 'Shell' };
KEYS.sql = w('SELECT FROM WHERE AND OR NOT IN IS NULL AS ON JOIN LEFT RIGHT FULL OUTER INNER CROSS LATERAL GROUP ORDER BY HAVING LIMIT OFFSET UNION ALL DISTINCT EXISTS BETWEEN LIKE CASE WHEN THEN ELSE END WITH RECURSIVE INSERT INTO VALUES UPDATE SET DELETE CREATE TABLE INDEX UNIQUE PRIMARY KEY FOREIGN REFERENCES CHECK DEFAULT CONSTRAINT ALTER ADD DROP COLUMN BEGIN COMMIT ROLLBACK FOR SKIP LOCKED NOWAIT CONFLICT DO NOTHING RETURNING OVER PARTITION WINDOW ROWS RANGE PRECEDING FOLLOWING UNBOUNDED CURRENT ROW DESC ASC EXPLAIN ANALYZE MERGE USING MATCHED CONCURRENTLY VIEW MATERIALIZED TRANSACTION ISOLATION LEVEL');
KEYS.json = w('true false null'); KEYS.bash = new Set();

const word = /[\p{L}_$][\p{L}\p{N}_$]*/uy, num = /\d(?:'?[\w.])*/y, dq = /"(?:\\[\s\S]|[^"\\\n])*"/y, sq = /'(?:\\[\s\S]|[^'\\\n])*'/y;
const line = /\/\/[^\n]*/y, block = /\/\*[\s\S]*?(?:\*\/|$)/y, text = /"""(?:\\[\s\S]|[^\\])*?(?:"""|$)/y;
// Rules are tried in this order at each position: [class, pattern]
const slash = [['c', line], ['c', block]];
const RULES = {
  python: [['c', /#[^\n]*/y], ['s', /(?:[rbfut]|[rbft][rbft])?(?:"""(?:\\[\s\S]|[^\\])*?(?:"""|$)|'''(?:\\[\s\S]|[^\\])*?(?:'''|$)|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*')/iy]],
  java: [...slash, ['s', text], ['s', dq], ['s', sq]],
  c: [...slash, ['k', /(?<=^[ \t]*)#[ \t]*\w+/my], ['s', dq], ['', num], ['s', sq]],
  cpp: [...slash, ['k', /(?<=^[ \t]*)#[ \t]*\w+/my], ['s', /(?:u8|[uUL])?R"([^()\\\s]*)\([\s\S]*?\)\1"/y], ['s', dq], ['', num], ['s', sq]],
  go: [...slash, ['s', /`[^`]*`/y], ['s', dq], ['s', sq]],
  js: [...slash, ['s', dq], ['s', sq]],
  rust: [...slash, ['s', /b?r(#*)"[\s\S]*?"\1/y], ['s', /"(?:\\[\s\S]|[^"\\])*"/y], ['s', /'(?:\\[^'\n]+|\\'|[^'\\\n])'/uy], ['', /'\w+/y]]
};
RULES.sql = [['c', /--[^\n]*/y], ['c', block], ['s', /'(?:[^'\n]|'')*'/y]];
RULES.json = [['c', line], ['s', dq]];
RULES.bash = [['c', /(?<=^|\s)#[^\n]*/my]];

// End of a JavaScript template literal that starts at i. ${ } may contain strings and more templates.
function template(s, i) {
  for (i++; i < s.length; i++) {
    if (s[i] === '\\') i++;
    else if (s[i] === '`') return i + 1;
    else if (s[i] === '$' && s[i + 1] === '{') {
      let depth = 1;
      for (i += 2; i < s.length && depth; i++) {
        if (s[i] === '`') i = template(s, i) - 1;
        else if (s[i] === '"' || s[i] === "'") { const r = s[i] === '"' ? dq : sq; r.lastIndex = i; if (r.test(s)) i = r.lastIndex - 1; }
        else if (s[i] === '{') depth++; else if (s[i] === '}') depth--;
      }
      i--;
    }
  }
  return s.length;
}
const regex = /\/(?![/*])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[a-z]*/y;

function tokens(s, lang) {
  const out = []; let i = 0;
  const add = (c, t) => { const l = out[out.length - 1]; if (!c && l && !l[0]) l[1] += t; else out.push([c, t]); i += t.length; };
  next: while (i < s.length) {
    if (lang === 'js') {
      if (s[i] === '`') { add('s', s.slice(i, template(s, i))); continue; }
      if (s[i] === '/' && /(?:^|[(,=:[!&|?{};>\n]|\breturn)\s*$/.test(s.slice(0, i))) { regex.lastIndex = i; const m = regex.exec(s); if (m) { add('s', m[0]); continue; } }
    }
    for (const [c, r] of RULES[lang]) { r.lastIndex = i; const m = r.exec(s); if (m) { add(c, m[0]); continue next; } }
    word.lastIndex = i; const m = word.exec(s);
    if (m) { const field = s[i - 1] === '.' && s[i - 2] !== '.' && m[0] !== 'class'; add(KEYS[lang].has(m[0]) && !field ? 'k' : '', m[0]); continue; }
    num.lastIndex = i; const n = /\d/.test(s[i]) && num.exec(s);
    add('', n && lang !== 'java' ? n[0].replace(/'$/, '') : s[i]);
  }
  return out;
}
module.exports = esc => ({ NAMES, PLAIN, tokens, code: (s, lang) => tokens(s, lang).map(([c, t]) => c ? `<i class="${c}">${esc(t)}</i>` : esc(t)).join('') });
