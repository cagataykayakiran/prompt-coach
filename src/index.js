import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RULES } from './rules.js';
import { detectLang } from './text.js';

export { RULES };

export const LEVELS = ['off', 'info', 'warn', 'block'];
const PENALTY = { block: 60, warn: 30, info: 5 };

export const DEFAULT_CONFIG = {
  mode: 'coach',
  language: 'auto',
  bypassPrefix: ';;',
  history: 'stats',
  rules: {},
};

const CONFIG_NAMES = ['.prompt-coach.json', '.prompt-coachrc', '.prompt-coachrc.json'];

export function loadConfig(cwd = process.cwd()) {
  const sources = [];
  for (const name of CONFIG_NAMES) sources.push(path.join(os.homedir(), name));
  let dir = path.resolve(cwd);
  const projectFiles = [];
  while (true) {
    for (const name of CONFIG_NAMES) projectFiles.push(path.join(dir, name));
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  sources.push(...projectFiles.reverse());

  let cfg = structuredClone(DEFAULT_CONFIG);
  const seen = new Set();
  for (const file of sources) {
    if (seen.has(file) || !fs.existsSync(file)) continue;
    seen.add(file);
    try {
      cfg = mergeConfig(cfg, JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch (e) {
      process.stderr.write(`prompt-coach: ayar dosyası okunamadı (${file}): ${e.message}\n`);
    }
  }
  return cfg;
}

export function mergeConfig(base, over = {}) {
  const out = { ...base, ...over, rules: { ...base.rules } };
  for (const [id, val] of Object.entries(over.rules || {})) {
    const v = typeof val === 'string' ? { level: val } : val;
    out.rules[id] = { ...(out.rules[id] || {}), ...v };
  }
  return out;
}

export function analyze(prompt, { config, context = {} } = {}) {
  const cfg = mergeConfig(DEFAULT_CONFIG, config || {});
  const lang = cfg.language === 'auto' ? detectLang(prompt) : cfg.language;

  if (cfg.bypassPrefix && prompt.trimStart().startsWith(cfg.bypassPrefix)) {
    return { score: 100, blocked: false, bypassed: true, lang, findings: [] };
  }

  const ctx = { ...context, firedIds: new Set() };
  const findings = [];
  for (const rule of RULES) {
    const rc = cfg.rules[rule.id] || {};
    const level = rc.level || rule.defaultLevel;
    if (level === 'off') continue;
    const opts = { ...rule.defaults, ...rc };
    let res = null;
    try {
      res = rule.check(prompt, ctx, opts);
    } catch {
      res = null;
    }
    if (!res) continue;
    ctx.firedIds.add(rule.id);
    findings.push({
      id: rule.id,
      level,
      message: res.message[lang] || res.message.en,
      suggestion: res.suggestion[lang] || res.suggestion.en,
      data: res.data,
    });
  }

  const score = Math.max(0, 100 - findings.reduce((s, f) => s + (PENALTY[f.level] || 0), 0));
  const stopLevels = cfg.mode === 'strict' ? ['block', 'warn'] : cfg.mode === 'quiet' ? [] : ['block'];
  const blocked = findings.some((f) => stopLevels.includes(f.level));
  return { score, blocked, bypassed: false, lang, findings };
}

const ICON = { block: '🛑', warn: '⚠️ ', info: '💡' };
const T = {
  tr: {
    ok: (s) => `✓ prompt-coach: Prompt iyi görünüyor (${s}/100).`,
    head: (s) => `prompt-coach (${s}/100)`,
    tip: 'Öneri',
    stopped: (p) => `Prompt gönderilmedi. Düzeltip tekrar gönder ya da yine de göndermek için başına ${p} ekle.`,
  },
  en: {
    ok: (s) => `✓ prompt-coach: Prompt looks good (${s}/100).`,
    head: (s) => `prompt-coach (${s}/100)`,
    tip: 'Tip',
    stopped: (p) => `Prompt was not sent. Fix it and resend, or prefix it with ${p} to send anyway.`,
  },
};

export function formatReport(report, { bypassPrefix = ';;' } = {}) {
  const t = T[report.lang] || T.en;
  if (!report.findings.length) return t.ok(report.score);
  const out = [t.head(report.score)];
  for (const f of report.findings) {
    out.push(`${ICON[f.level] || '•'} ${f.message}`);
    out.push(`   ${t.tip}: ${f.suggestion}`);
  }
  if (report.blocked) out.push('', t.stopped(bypassPrefix));
  return out.join('\n');
}
