const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const root = process.argv[2]; const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon' };
http.createServer((req, res) => {
  if (req.url.startsWith('/v1/') || req.url === '/health') {
    const p = http.request({ host: '127.0.0.1', port: 4000, path: req.url, method: req.method, headers: { ...req.headers, host: 'localhost:4000' } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    req.pipe(p); p.on('error', () => { res.writeHead(502); res.end(); }); return;
  }
  let f = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { f = fs.existsSync(f + '.html') ? f + '.html' : path.join(root, 'index.html'); }
  res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
}).listen(8099, () => console.log('serving 8099'));
