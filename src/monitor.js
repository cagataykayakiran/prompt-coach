import fs from 'node:fs';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { historyPath, readHistory } from './history.js';
import { readUsage } from './usage.js';

const PAGE = fileURLToPath(new URL('./monitor.html', import.meta.url));
const MAX_PORT_TRIES = 10;

function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/history') {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ file: historyPath(), rows: readHistory() }));
    return;
  }
  if (url.pathname === '/api/usage') {
    let body;
    try {
      body = readUsage();
    } catch (e) {
      body = { turns: [], unpriced: [], pricesAsOf: '', error: String(e.message || e) };
    }
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
    return;
  }
  if (url.pathname === '/' || url.pathname === '/index.html') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(fs.readFileSync(PAGE));
    return;
  }
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('Bulunamadı');
}

function listen(server, port, tries = 0) {
  return new Promise((resolve, reject) => {
    server.once('error', (e) => {
      if (e.code === 'EADDRINUSE' && tries < MAX_PORT_TRIES) resolve(listen(server, port + 1, tries + 1));
      else reject(e);
    });
    server.listen(port, '127.0.0.1', () => resolve(port));
  });
}

export function openBrowser(url) {
  const [cmd, args] =
    process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
  try {
    spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  } catch {}
}

export async function startMonitor({ port = 4777 } = {}) {
  const server = http.createServer(handler);
  const actual = await listen(server, port);
  return { server, url: `http://127.0.0.1:${actual}` };
}
