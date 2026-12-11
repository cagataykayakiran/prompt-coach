#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze, loadConfig, formatReport } from '../src/index.js';
import * as claude from '../src/adapters/claude-code.js';
import { historyPath, readHistory } from '../src/history.js';
import { openBrowser, startMonitor } from '../src/monitor.js';
import { buildReport, filterSince } from '../src/report.js';
import { readUsage } from '../src/usage.js';

const SELF = fileURLToPath(import.meta.url);

const HELP = `prompt-coach — yapay zeka kodlama asistanları için prompt denetçisi

Kullanım:
  prompt-coach "prompt metni"            Prompt'u denetle
  prompt-coach -f dosya.txt              Dosyadaki prompt'u denetle
  echo "..." | prompt-coach              stdin'den denetle
    --json                               Sonucu JSON olarak yaz
    --lang tr|en                         Mesaj dili (varsayılan: prompt'un dili)
    --strict                             Uyarıları da engel say

  prompt-coach install claude-code [--project]    Claude Code kancasını ve durum satırını kur
    --no-statusline                      Durum satırını kurma
  prompt-coach uninstall claude-code [--project]  Kancayı ve durum satırını kaldır

  prompt-coach monitor [--port 4777]     Yerel web panelini aç (--no-open: tarayıcıyı açma)
  prompt-coach report [--since 7|2026-12-01] [--out rapor.md] [--no-cost]
                                         Geçmişin Markdown özeti (prompt metni içermez)

  prompt-coach hook claude-code          (Claude Code tarafından çağrılır)
  prompt-coach statusline                (Claude Code durum satırı tarafından çağrılır)

Çıkış kodu: 0 = geçti, 2 = engellendi.
Ayarlar: ~/.prompt-coach.json veya proje klasöründe .prompt-coach.json
`;

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

const selfCommand = (...rest) => `"${process.execPath}" "${SELF}" ${rest.join(' ')}`;

const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const val = (f) => {
  const i = args.indexOf(f);
  return i >= 0 ? args[i + 1] : undefined;
};

async function main() {
  const [cmd, target] = args;

  if (has('-h') || has('--help')) {
    process.stdout.write(HELP);
    return 0;
  }

  if (cmd === 'hook') {
    if (target !== 'claude-code') throw new Error(`Bilinmeyen kanca: ${target}`);
    let input = {};
    try {
      input = JSON.parse(readStdin() || '{}');
    } catch {
      return 0;
    }
    const out = claude.runHook(input);
    if (out) process.stdout.write(JSON.stringify(out));
    return 0;
  }

  if (cmd === 'statusline') {
    let input = {};
    try {
      input = JSON.parse(readStdin() || '{}');
    } catch {}
    process.stdout.write(claude.statusLine(input) + '\n');
    return 0;
  }

  if (cmd === 'monitor') {
    const { url } = await startMonitor({ port: Number(val('--port')) || 4777 });
    process.stdout.write(`prompt-coach monitör: ${url}\nGeçmiş: ${historyPath()}\nKapatmak için Ctrl+C.\n`);
    if (!has('--no-open')) openBrowser(url);
    return new Promise(() => {});
  }

  if (cmd === 'report') {
    const since = val('--since');
    let usage;
    if (!has('--no-cost')) {
      const all = readUsage();
      usage = { ...all, turns: filterSince(all.turns, since), allTurns: all.turns };
    }
    const text = buildReport(filterSince(readHistory(), since), { usage });
    const out = val('--out');
    if (out) {
      fs.writeFileSync(path.resolve(out), text);
      process.stdout.write(`✓ Rapor yazıldı: ${path.resolve(out)}\n`);
    } else process.stdout.write(text);
    return 0;
  }

  if (cmd === 'install' || cmd === 'uninstall') {
    if (target !== 'claude-code') {
      process.stderr.write('Şimdilik desteklenen: claude-code\n');
      return 1;
    }
    const scope = has('--project') ? 'project' : 'user';
    if (cmd === 'install') {
      const { file, statusLine } = claude.install({
        command: selfCommand('hook', 'claude-code'),
        statusLineCommand: has('--no-statusline') ? undefined : selfCommand('statusline'),
        scope,
      });
      const lines = [`✓ Claude Code kancası kuruldu: ${file}`];
      if (statusLine === 'added') lines.push('✓ Durum satırı eklendi: puanların Claude Code\'un alt satırında görünecek.');
      if (statusLine === 'kept-existing') {
        lines.push(`• Kendi durum satırın olduğu için ona dokunmadım. prompt-coach'unkini kullanmak istersen "statusLine" ayarını şununla değiştir:`);
        lines.push(`  ${selfCommand('statusline')}`);
      }
      lines.push("  Claude Code'u yeniden başlat; yeni oturumlarda devreye girer.", '  Ayrıntılı panel için: prompt-coach monitor');
      process.stdout.write(lines.join('\n') + '\n');
    } else {
      const { file, removed } = claude.uninstall({ scope });
      process.stdout.write(removed ? `✓ Kanca kaldırıldı: ${file}\n` : `Kurulu kanca bulunamadı: ${file}\n`);
    }
    return 0;
  }

  let prompt;
  const file = val('-f') || val('--file');
  if (file) prompt = fs.readFileSync(path.resolve(file), 'utf8');
  else {
    const positional = args.filter((a, i) => !a.startsWith('-') && !['-f', '--file', '--lang'].includes(args[i - 1]));
    const skip = positional[0] === 'check' ? 1 : 0;
    prompt = positional.slice(skip).join(' ');
    if (!prompt && !process.stdin.isTTY) prompt = readStdin();
  }
  if (!prompt) {
    process.stdout.write(HELP);
    return 1;
  }

  let config = loadConfig();
  if (val('--lang')) config = { ...config, language: val('--lang') };
  if (has('--strict')) config = { ...config, mode: 'strict' };
  const report = analyze(prompt, { config });

  if (has('--json')) process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  else process.stdout.write(formatReport(report, { bypassPrefix: config.bypassPrefix }) + '\n');
  return report.blocked ? 2 : 0;
}

main()
  .then((code) => process.exit(code))
  .catch((e) => {
    process.stderr.write(`prompt-coach: ${e.message}\n`);
    process.exit(['hook', 'statusline'].includes(args[0]) ? 0 : 1);
  });
