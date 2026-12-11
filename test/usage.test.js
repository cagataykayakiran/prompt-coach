import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { costOf } from '../src/pricing.js';
import { estimateSavings, readUsage, resetUsageCache, summarizeUsage } from '../src/usage.js';
import { buildReport } from '../src/report.js';

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'prompt-coach.js');
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

const human = (text, ts, extra = {}) => ({
  type: 'user', timestamp: ts, sessionId: 's1', cwd: '/work/odev', origin: { kind: 'human' },
  message: { role: 'user', content: text }, ...extra,
});
const reply = (id, ts, usage, model = 'claude-opus-5-5') => ({
  type: 'assistant', timestamp: ts, sessionId: 's1', cwd: '/work/odev/src',
  message: { id, model, role: 'assistant', content: [], usage },
});
const toolResult = (ts) => ({
  type: 'user', timestamp: ts, sessionId: 's1', cwd: '/work/odev',
  message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] },
});
const lines = (...objs) => objs.map((o) => JSON.stringify(o)).join('\n') + '\n';

function fixture() {
  resetUsageCache();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-usage-'));
  const proj = path.join(dir, '-work-odev');
  fs.mkdirSync(path.join(proj, 's1', 'subagents'), { recursive: true });
  return { dir, main: path.join(proj, 's1.jsonl'), sub: path.join(proj, 's1', 'subagents', 'agent-1.jsonl') };
}

test('fiyat: girdi, çıktı, önbellek okuma ve 5 dk / 1 saat yazma ayrı fiyatlanır', () => {
  const { cost, tokens } = costOf('claude-opus-5-5', {
    input_tokens: 1_000_000, output_tokens: 1_000_000, cache_read_input_tokens: 1_000_000,
    cache_creation_input_tokens: 2_000_000,
    cache_creation: { ephemeral_5m_input_tokens: 1_000_000, ephemeral_1h_input_tokens: 1_000_000 },
  });
  close(cost, 37.2);
  assert.equal(tokens.cacheWrite, 2_000_000);
  assert.equal(costOf('bilinmeyen-model', { input_tokens: 5 }).cost, null);
  close(costOf('us.anthropic.claude-sonnet-5-5', { output_tokens: 1_000_000 }).cost, 10);
  close(costOf('claude-opus-5-5', { output_tokens: 1_000_000, speed: 'fast' }).cost, 40);
});

test('kullanım: çağrılar prompt\'a bağlanır, tekrar eden yanıt bir kez sayılır, alt ajan dahil', () => {
  const { dir, main, sub } = fixture();
  const u = { input_tokens: 0, output_tokens: 1_000_000 };
  fs.writeFileSync(main, lines(
    human('kodu düzelt', '2026-12-10T10:00:00.000Z'),
    reply('m1', '2026-12-10T10:00:01.000Z', u),
    reply('m1', '2026-12-10T10:00:01.100Z', u),
    toolResult('2026-12-10T10:00:02.000Z'),
    reply('m2', '2026-12-10T10:00:03.000Z', { output_tokens: 500_000 }),
    { type: 'user', timestamp: '2026-12-10T10:00:04.000Z', isMeta: true, message: { content: '<local-command-caveat>' } },
    human('src/app.ts dosyasındaki main()\'i açıkla', '2026-12-10T11:00:00.000Z'),
    reply('m3', '2026-12-10T11:00:01.000Z', { output_tokens: 100_000 }),
  ));
  fs.writeFileSync(sub, lines(reply('a1', '2026-12-10T10:00:02.500Z', { output_tokens: 1_000_000 }, 'claude-haiku-5-5')));

  const { turns, unpriced } = readUsage({ dir });
  assert.equal(turns.length, 2);
  assert.deepEqual(unpriced, []);
  assert.equal(turns[0].project, 'odev', 'proje oturumun açıldığı klasör, sonraki cd değil');
  assert.equal(turns[0].preview, 'kodu düzelt');
  close(turns[0].cost, 20 + 10 + 0.5);
  assert.equal(turns[0].calls, 3);
  close(turns[1].cost, 2);

  const s = summarizeUsage(turns);
  close(s.cost, 32.5);
  assert.equal(s.prompts, 2);
  assert.equal(s.byDay.length, 1);
});

test('kullanım: dosyaya eklenen satırlar sonraki okumada işlenir (artımlı)', () => {
  const { dir, main } = fixture();
  fs.writeFileSync(main, lines(human('bir', '2026-12-10T10:00:00Z'), reply('m1', '2026-12-10T10:00:01Z', { output_tokens: 1_000_000 })));
  assert.equal(readUsage({ dir }).turns.length, 1);
  const next = JSON.stringify(human('iki', '2026-12-10T12:00:00Z'));
  fs.appendFileSync(main, next.slice(0, 20));
  assert.equal(readUsage({ dir }).turns.length, 1);
  fs.appendFileSync(main, next.slice(20) + '\n' + lines(reply('m2', '2026-12-10T12:00:01Z', { output_tokens: 1_000_000 })));
  const { turns } = readUsage({ dir });
  assert.equal(turns.length, 2);
  close(turns[1].cost, 20);
});

test('tasarruf: durdurulan prompt başına oturumdaki tur maliyetlerinin medyanı', () => {
  const turns = [
    { session: 'a', project: 'p', cost: 1 },
    { session: 'a', project: 'p', cost: 3 },
    { session: 'a', project: 'p', cost: 100 },
    { session: 'b', project: 'q', cost: 5 },
  ];
  const rows = [
    { session: 'a', project: 'p', blocked: true },
    { session: 'yeni', project: 'q', blocked: true },
    { session: 'yok', project: 'yok', blocked: true },
    { session: 'a', project: 'p', blocked: false },
  ];
  const r = estimateSavings(rows, turns);
  assert.equal(r.blocked, 3);
  close(r.saved, 3 + 5 + 4);
});

test('rapor: token maliyeti bölümü prompt metni içermez', () => {
  const rows = [{ ts: '2026-12-10T10:00:00Z', session: 's1', project: 'odev', score: 40, blocked: true, bypassed: false, lang: 'tr', findings: [{ id: 'secrets', level: 'block' }] }];
  const turns = [{ ts: '2026-12-10T10:05:00Z', session: 's1', project: 'odev', preview: 'GİZLİ METİN', cost: 2.5, input: 10, output: 20, cacheRead: 70, cacheWrite: 0, calls: 1, models: {} }];
  const md = buildReport(rows, { lang: 'tr', usage: { turns, pricesAsOf: '2026-11' } });
  assert.match(md, /## Token maliyeti/);
  assert.match(md, /Toplam: \*\*\$2\.50\*\*/);
  assert.match(md, /Tahmini tasarruf: \*\*≈ \$2\.50\*\*/);
  assert.match(md, /önbellekten %88/);
  assert.doesNotMatch(md, /GİZLİ METİN/);
  assert.doesNotMatch(buildReport(rows, { lang: 'tr' }), /Token maliyeti/);
});

test('status line: Claude Code oturum maliyetini verirse gösterilir', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-sl-'));
  const env = { ...process.env, HOME: dir };
  execFileSync(process.execPath, [BIN, 'hook', 'claude-code'], {
    input: JSON.stringify({ prompt: 'src/app.ts içindeki main() fonksiyonunu açıkla', cwd: '/tmp/x', session_id: 'z' }), env,
  });
  const out = execFileSync(process.execPath, [BIN, 'statusline'], {
    input: JSON.stringify({ session_id: 'z', cwd: '/tmp/x', cost: { total_cost_usd: 1.234 } }), env, encoding: 'utf8',
  }).replace(/\x1b\[\d+m/g, '');
  assert.match(out, /≈ \$1\.23/);
});
