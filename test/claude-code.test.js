import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'prompt-coach.js');

function tmpHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'pc-home-'));
}

function hook(input, env) {
  const r = spawnSync(process.execPath, [BIN, 'hook', 'claude-code'], { input: JSON.stringify(input), env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout ? JSON.parse(r.stdout) : null;
}

function transcript(dir, { tokens = 0, withAssistant = true } = {}) {
  const file = path.join(dir, 't.jsonl');
  const rows = [{ type: 'user', message: { role: 'user', content: 'merhaba' } }];
  if (withAssistant) {
    rows.push({ type: 'assistant', message: { role: 'assistant', content: [], usage: { input_tokens: 10, cache_read_input_tokens: tokens, output_tokens: 50 } } });
  }
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  return file;
}

test('kanca: iyi prompt sessizce geçer', () => {
  const home = tmpHome();
  const env = { ...process.env, HOME: home };
  assert.equal(hook({ prompt: 'src/app.ts içindeki main() fonksiyonunu açıkla', cwd: home, session_id: 's1' }, env), null);
});

test('kanca: belirsiz prompt uyarı verir ama engellemez', () => {
  const home = tmpHome();
  const out = hook({ prompt: 'kodu düzelt', cwd: home, session_id: 's2' }, { ...process.env, HOME: home });
  assert.ok(out.systemMessage.includes('belirsiz'));
  assert.equal(out.decision, undefined);
});

test('kanca: gizli bilgi engellenir', () => {
  const home = tmpHome();
  const out = hook({ prompt: 'key: AKIAABCDEFGHIJKLMNOP src/s3.ts', cwd: home, session_id: 's3' }, { ...process.env, HOME: home });
  assert.equal(out.decision, 'block');
  assert.ok(out.reason.includes(';;'));
});

test('kanca: ;; öneki engeli atlar', () => {
  const home = tmpHome();
  assert.equal(hook({ prompt: ';; key: AKIAABCDEFGHIJKLMNOP', cwd: home, session_id: 's4' }, { ...process.env, HOME: home }), null);
});

test('kanca: sohbet ortasında "evet düzelt" sessiz geçer', () => {
  const home = tmpHome();
  const t = transcript(home, { tokens: 1000 });
  assert.equal(hook({ prompt: 'evet düzelt', cwd: home, transcript_path: t, session_id: 's5' }, { ...process.env, HOME: home }), null);
});

test('kanca: şişmiş oturum uyarısı bir kez gösterilir', () => {
  const home = tmpHome();
  const t = transcript(home, { tokens: 130000 });
  const sid = `s6-${Date.now()}`;
  const input = { prompt: 'src/app.ts dosyasındaki bug nerede?', cwd: home, transcript_path: t, session_id: sid };
  const first = hook(input, { ...process.env, HOME: home });
  assert.ok(first.systemMessage.includes('/clear'));
  assert.equal(hook(input, { ...process.env, HOME: home }), null);
});

test('kanca: proje ayar dosyası okunur', () => {
  const home = tmpHome();
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-proj-'));
  fs.writeFileSync(path.join(proj, '.prompt-coach.json'), JSON.stringify({ mode: 'strict' }));
  const out = hook({ prompt: 'kodu düzelt', cwd: proj, session_id: 's7' }, { ...process.env, HOME: home });
  assert.equal(out.decision, 'block');
});

test('kanca: bozuk girdi asla engellemez', () => {
  const r = spawnSync(process.execPath, [BIN, 'hook', 'claude-code'], { input: 'bozuk{', encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

test('kurulum: mevcut ayarları korur, tekrar kurulumda çoğaltmaz, kaldırır', () => {
  const home = tmpHome();
  const env = { ...process.env, HOME: home };
  const file = path.join(home, '.claude', 'settings.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const existing = {
    model: 'opus',
    hooks: { UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'echo diğer' }] }], Stop: [{ hooks: [{ type: 'command', command: 'say bitti' }] }] },
  };
  fs.writeFileSync(file, JSON.stringify(existing));

  execFileSync(process.execPath, [BIN, 'install', 'claude-code'], { env });
  execFileSync(process.execPath, [BIN, 'install', 'claude-code'], { env });
  let s = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(s.model, 'opus');
  assert.equal(s.hooks.Stop.length, 1);
  assert.equal(s.hooks.UserPromptSubmit.length, 2);
  assert.ok(s.hooks.UserPromptSubmit[1].hooks[0].command.includes('prompt-coach'));
  assert.ok(fs.existsSync(`${file}.prompt-coach.bak`));

  execFileSync(process.execPath, [BIN, 'uninstall', 'claude-code'], { env });
  s = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(s, existing);
});
