import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { summarize } from '../src/history.js';
import { buildReport, filterSince } from '../src/report.js';

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'prompt-coach.js');

function home() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-mon-'));
  return { dir, env: { ...process.env, HOME: dir } };
}

function hook(input, env) {
  const r = spawnSync(process.execPath, [BIN, 'hook', 'claude-code'], { input: JSON.stringify(input), env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
}

function history(dir) {
  const file = path.join(dir, '.prompt-coach', 'history.jsonl');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
}

function statusline(input, env) {
  return execFileSync(process.execPath, [BIN, 'statusline'], { input: JSON.stringify(input), env, encoding: 'utf8' })
    .replace(/\x1b\[\d+m/g, '')
    .trim();
}

test('geçmiş: her denetim kaydedilir, prompt metni varsayılan olarak saklanmaz', () => {
  const { dir, env } = home();
  hook({ prompt: 'kodu düzelt', cwd: '/tmp/odev-1', session_id: 'a' }, env);
  hook({ prompt: 'src/app.ts içindeki main() fonksiyonunu açıkla', cwd: '/tmp/odev-1', session_id: 'a' }, env);
  const rows = history(dir);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].project, 'odev-1');
  assert.equal(rows[0].session, 'a');
  assert.deepEqual(rows[0].findings.map((f) => f.id), ['vague-goal']);
  assert.equal(rows[1].findings.length, 0);
  assert.ok(!('preview' in rows[0]));
  assert.ok(!JSON.stringify(rows).includes('kodu düzelt'));
});

test('geçmiş: "full" prompt\'un başını saklar ama gizli bilgi olanı asla', () => {
  const { dir, env } = home();
  fs.writeFileSync(path.join(dir, '.prompt-coach.json'), JSON.stringify({ history: 'full' }));
  hook({ prompt: 'kodu düzelt', cwd: dir, session_id: 'b' }, env);
  hook({ prompt: 'key: AKIAABCDEFGHIJKLMNOP src/s3.ts', cwd: dir, session_id: 'b' }, env);
  const rows = history(dir);
  assert.equal(rows[0].preview, 'kodu düzelt');
  assert.ok(!('preview' in rows[1]));
  assert.ok(!JSON.stringify(rows).includes('AKIA'));
});

test('geçmiş: "off" hiçbir şey yazmaz', () => {
  const { dir, env } = home();
  fs.writeFileSync(path.join(dir, '.prompt-coach.json'), JSON.stringify({ history: 'off' }));
  hook({ prompt: 'kodu düzelt', cwd: dir, session_id: 'c' }, env);
  assert.equal(history(dir).length, 0);
});

test('durum satırı: yalnızca bu oturumun prompt\'larını özetler', () => {
  const { env } = home();
  assert.match(statusline({ session_id: 'x' }, env), /henüz prompt yok/);
  hook({ prompt: 'kodu düzelt', cwd: '/tmp/p', session_id: 'x' }, env);
  hook({ prompt: 'düzelt şunu', cwd: '/tmp/p', session_id: 'x' }, env);
  hook({ prompt: 'src/app.ts içindeki main() fonksiyonunu açıkla', cwd: '/tmp/p', session_id: 'x' }, env);
  hook({ prompt: 'kodu düzelt', cwd: '/tmp/p', session_id: 'baska' }, env);
  const line = statusline({ session_id: 'x' }, env);
  assert.match(line, /son 100/);
  assert.match(line, /3 prompt/);
  assert.match(line, /⚠ 2/);
  assert.match(line, /en sık: belirsiz istek/);
});

test('durum satırı: bozuk girdide bile çıkış kodu 0', () => {
  const { env } = home();
  const r = spawnSync(process.execPath, [BIN, 'statusline'], { input: '{bozuk', env, encoding: 'utf8' });
  assert.equal(r.status, 0);
});

test('özet ve rapor: sayılar, atlananlar ve gelişim', () => {
  const rows = [];
  for (let i = 0; i < 12; i++) {
    const bad = i < 6;
    rows.push({
      ts: new Date(2026, 11, 1 + Math.floor(i / 4), 10).toISOString(),
      session: `s${Math.floor(i / 4)}`,
      project: 'odev',
      score: bad ? 70 : 100,
      blocked: false,
      bypassed: false,
      lang: 'tr',
      findings: bad ? [{ id: 'vague-goal', level: 'warn' }] : [],
    });
  }
  rows.push({ ts: new Date(2026, 11, 3, 12).toISOString(), session: 's2', project: 'odev', score: 100, blocked: false, bypassed: true, lang: 'tr', findings: [] });

  const s = summarize(rows);
  assert.equal(s.total, 12);
  assert.equal(s.bypassed, 1);
  assert.equal(s.avgScore, 85);
  assert.equal(s.warned, 6);
  assert.equal(s.sessions, 3);
  assert.deepEqual(s.trend, { first: 70, last: 100 });
  assert.equal(s.byDay.length, 3);

  const md = buildReport(rows);
  assert.match(md, /# prompt-coach raporu/);
  assert.match(md, /Denetlenen prompt: \*\*12\*\*/);
  assert.match(md, /\| belirsiz istek \| 6 \|/);
  assert.match(md, /\(\+30\)/);
  assert.match(md, /Dönem: 2026-12-01 – 2026-12-03/);

  assert.equal(filterSince(rows, '2026-12-03').length, 5);
});

test('kurulum: durum satırını ekler, kullanıcınınkine dokunmaz, kaldırırken temizler', () => {
  const { dir, env } = home();
  const settings = path.join(dir, '.claude', 'settings.json');
  const read = () => JSON.parse(fs.readFileSync(settings, 'utf8'));

  execFileSync(process.execPath, [BIN, 'install', 'claude-code'], { env });
  assert.match(read().statusLine.command, /prompt-coach\.js" statusline$/);

  execFileSync(process.execPath, [BIN, 'uninstall', 'claude-code'], { env });
  assert.equal(read().statusLine, undefined);
  assert.equal(read().hooks, undefined);

  fs.writeFileSync(settings, JSON.stringify({ statusLine: { type: 'command', command: 'my-status' } }));
  const out = execFileSync(process.execPath, [BIN, 'install', 'claude-code'], { env, encoding: 'utf8' });
  assert.match(out, /Kendi durum satırın/);
  assert.equal(read().statusLine.command, 'my-status');
  execFileSync(process.execPath, [BIN, 'uninstall', 'claude-code'], { env });
  assert.equal(read().statusLine.command, 'my-status');
});

test('monitör: sayfayı ve geçmişi sunar', async () => {
  const { env } = home();
  hook({ prompt: 'kodu düzelt', cwd: '/tmp/p', session_id: 'm' }, env);
  const port = 47700 + Math.floor(Math.random() * 200);
  const child = spawn(process.execPath, [BIN, 'monitor', '--port', String(port), '--no-open'], { env });
  try {
    const url = await new Promise((resolve, reject) => {
      child.stdout.on('data', (d) => {
        const m = String(d).match(/http:\/\/127\.0\.0\.1:\d+/);
        if (m) resolve(m[0]);
      });
      child.on('exit', () => reject(new Error('monitör kapandı')));
    });
    const page = await (await fetch(url)).text();
    assert.match(page, /prompt-coach monitör/);
    const data = await (await fetch(`${url}/api/history`)).json();
    assert.equal(data.rows.length, 1);
    assert.equal(data.rows[0].findings[0].id, 'vague-goal');
  } finally {
    child.kill();
  }
});
