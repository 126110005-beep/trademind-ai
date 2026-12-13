// TradeMind AI — local server for the Vercel functions (test harness).
// Mounts the SAME handlers in ./api/ that Vercel serves, plus the static app,
// so you can verify the whole deployment locally before `vercel deploy`.
//
//   node local-server.mjs [port]      # default 7777
//   open http://localhost:7777/

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import handlerHealth from './api/health.mjs';
import handlerYahoo from './api/yahoo/[...path].mjs';
import handlerNews from './api/news.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.argv[2] || process.env.PORT || 7777);

// wrap a Vercel-style (req, res) handler so it runs on a plain Node server
function adapt(handler) {
  return (req, res) => {
    const mock = {
      status(code) { res.statusCode = code; return mock; },
      setHeader(n, v) { res.setHeader(n, v); return mock; },
      json(o) { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); },
      end(b) { res.end(b); },
    };
    Promise.resolve(handler({ url: req.url, method: req.method }, mock)).catch((e) => {
      if (!res.headersSent) res.statusCode = 500;
      try { res.end(JSON.stringify({ error: String(e) })); } catch (_) { /* socket gone */ }
    });
  };
}

function serveFile(res, file, type) {
  fs.readFile(path.join(HERE, file), (e, buf) => {
    if (e) { res.statusCode = 404; res.end('not found'); return; }
    res.setHeader('Content-Type', type);
    res.end(buf);
  });
}

const server = http.createServer((req, res) => {
  const p = (req.url || '/').split('?')[0];
  if (p === '/api/health') return adapt(handlerHealth)(req, res);
  if (p.startsWith('/api/yahoo/')) return adapt(handlerYahoo)(req, res);
  if (p.startsWith('/api/news')) return adapt(handlerNews)(req, res);
  if (p === '/' || p === '/index.html') return serveFile(res, 'index.html', 'text/html; charset=utf-8');
  if (p === '/trademind-ai.html') return serveFile(res, 'trademind-ai.html', 'text/html; charset=utf-8');
  res.statusCode = 404;
  res.end('not found');
});

server.listen(PORT, () => {
  console.log('TradeMind AI (Vercel functions, local) on http://localhost:' + PORT);
});
