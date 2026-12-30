// Serves the app at http://localhost:4321 (this computer only). Run: node tools/serve.js [--open]
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), port = 4321, url = `http://localhost:${port}`;
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.md': 'text/plain', '.txt': 'text/plain' };
const open = () => { if (process.argv.includes('--open')) require('child_process').exec(`start "" "${url}"`); };
http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(req.url.split('?')[0]); } catch (e) { res.writeHead(400).end('Bad request'); return; }
  const file = path.join(root, p === '/' ? 'index.html' : p);
  if (!file.startsWith(root + path.sep)) { res.writeHead(403).end('Forbidden'); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': (types[path.extname(file)] || 'application/octet-stream') + '; charset=utf-8', 'Cache-Control': 'no-cache' }).end(data);
  });
}).on('error', e => {
  if (e.code === 'EADDRINUSE') { console.log(`Port ${port} is already in use. The app may already be running at ${url}`); open(); }
  else { console.error(e.message); process.exitCode = 1; }
}).listen(port, 'localhost', () => { console.log(`Learning Systems is running at ${url}\nClose this window to stop it.`); open(); });
