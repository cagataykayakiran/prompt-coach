import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { analyze, loadConfig, formatReport } from '../index.js';
import { readRecent, record } from '../history.js';
import { ruleName } from '../rule-info.js';

const TAIL_BYTES = 1024 * 1024;

export function readSession(transcriptPath) {
  const info = { isFollowUp: false, sessionTokens: 0 };
  if (!transcriptPath || !fs.existsSync(transcriptPath)) return info;
  let text;
  try {
    const { size } = fs.statSync(transcriptPath);
    const fd = fs.openSync(transcriptPath, 'r');
    const len = Math.min(size, TAIL_BYTES);
    const buf = Buffer.alloc(len);
    try {
      fs.readSync(fd, buf, 0, len, size - len);
    } finally {
      fs.closeSync(fd);
    }
    text = buf.toString('utf8');
  } catch {
    return info;
  }
  const rows = text.split('\n').filter(Boolean).reverse();
  for (const row of rows) {
    let obj;
    try {
      obj = JSON.parse(row);
    } catch {
      continue;
    }
    if (obj.type === 'assistant' || obj.message?.role === 'assistant') info.isFollowUp = true;
    const u = obj.message?.usage;
    if (u && !info.sessionTokens) {
      info.sessionTokens =
        (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.output_tokens || 0);
    }
    if (info.isFollowUp && info.sessionTokens) break;
  }
  return info;
}

function shouldNotifySession(sessionId, tokens) {
  const step = 40000;
  const bucket = Math.floor(tokens / step);
  const file = path.join(os.tmpdir(), `prompt-coach-${String(sessionId || 'x').replace(/[^\w-]/g, '')}.json`);
  let last = -1;
  try {
    last = JSON.parse(fs.readFileSync(file, 'utf8')).bucket;
  } catch {}
  if (bucket <= last) return false;
  try {
    fs.writeFileSync(file, JSON.stringify({ bucket }));
  } catch {}
  return true;
}

export function runHook(input) {
  const prompt = typeof input.prompt === 'string' ? input.prompt : '';
  const config = loadConfig(input.cwd || process.cwd());
  const context = readSession(input.transcript_path);
  const report = analyze(prompt, { config, context });
  record(report, { prompt, sessionId: input.session_id, cwd: input.cwd, mode: config.history });

  const sessionFinding = report.findings.find((f) => f.id === 'bloated-session');
  if (sessionFinding && !shouldNotifySession(input.session_id, context.sessionTokens)) {
    report.findings = report.findings.filter((f) => f !== sessionFinding);
  }

  if (report.bypassed || report.findings.length === 0) return null;
  const text = formatReport(report, { bypassPrefix: config.bypassPrefix });
  return report.blocked ? { decision: 'block', reason: text } : { systemMessage: text };
}

const color = (score) => (score >= 85 ? '\x1b[32m' : score >= 60 ? '\x1b[33m' : '\x1b[31m');
const RESET = '\x1b[0m';

export function statusLine(input, rows = readRecent()) {
  const config = loadConfig(input.cwd || input.workspace?.current_dir || process.cwd());
  const mine = rows.filter((r) => r.session && r.session === input.session_id && !r.bypassed);
  const lastLang = mine[mine.length - 1]?.lang;
  const lang = config.language === 'auto' ? lastLang || 'tr' : config.language;
  const tr = lang === 'tr';

  if (!mine.length) return `prompt-coach ● ${tr ? 'bu oturumda henüz prompt yok' : 'no prompts yet in this session'}`;

  const last = mine[mine.length - 1].score;
  const average = Math.round(mine.reduce((s, r) => s + r.score, 0) / mine.length);
  const warned = mine.filter((r) => !r.blocked && r.findings.some((f) => f.level === 'warn')).length;
  const blocked = mine.filter((r) => r.blocked).length;

  const parts = [
    `${color(last)}●${RESET} ${tr ? 'son' : 'last'} ${color(last)}${last}${RESET}`,
    `${tr ? 'ort.' : 'avg'} ${average} (${mine.length} prompt${!tr && mine.length > 1 ? 's' : ''})`,
    `⚠ ${warned}`,
    `🛑 ${blocked}`,
  ];

  const counts = {};
  for (const r of mine) for (const f of r.findings) if (f.id !== 'bloated-session') counts[f.id] = (counts[f.id] || 0) + 1;
  const [topId, topCount] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0] || [];
  if (topCount >= 2) parts.push(`${tr ? 'en sık' : 'most'}: ${ruleName(topId, lang)}`);

  const usd = Number(input.cost?.total_cost_usd);
  if (usd > 0) parts.push(`≈ $${usd.toFixed(2)}`);

  return `prompt-coach ${parts.join(' · ')}`;
}

const MARK = 'prompt-coach';

export function settingsPath(scope = 'user', cwd = process.cwd()) {
  return scope === 'project'
    ? path.join(cwd, '.claude', 'settings.json')
    : path.join(os.homedir(), '.claude', 'settings.json');
}

function readJson(file) {
  if (!fs.existsSync(file)) return {};
  const raw = fs.readFileSync(file, 'utf8');
  return raw.trim() ? JSON.parse(raw) : {};
}

function isOurs(group) {
  return (group?.hooks || []).some((h) => typeof h.command === 'string' && h.command.includes(MARK));
}

const statusLineIsOurs = (s) => typeof s?.command === 'string' && s.command.includes(MARK);

export function install({ command, statusLineCommand, scope = 'user', cwd } = {}) {
  const file = settingsPath(scope, cwd);
  const settings = readJson(file);
  settings.hooks ||= {};
  const list = (settings.hooks.UserPromptSubmit ||= []);
  const filtered = list.filter((g) => !isOurs(g));
  filtered.push({ hooks: [{ type: 'command', command, timeout: 10 }] });
  settings.hooks.UserPromptSubmit = filtered;

  let statusLine = 'skipped';
  if (statusLineCommand) {
    if (settings.statusLine && !statusLineIsOurs(settings.statusLine)) statusLine = 'kept-existing';
    else {
      settings.statusLine = { type: 'command', command: statusLineCommand, padding: 0 };
      statusLine = 'added';
    }
  }

  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.prompt-coach.bak`);
  fs.writeFileSync(file, JSON.stringify(settings, null, 2) + '\n');
  return { file, statusLine };
}

export function uninstall({ scope = 'user', cwd } = {}) {
  const file = settingsPath(scope, cwd);
  if (!fs.existsSync(file)) return { file, removed: false };
  const settings = readJson(file);
  const list = settings.hooks?.UserPromptSubmit || [];
  const kept = list.filter((g) => !isOurs(g));
  const ownStatusLine = statusLineIsOurs(settings.statusLine);
  if (kept.length === list.length && !ownStatusLine) return { file, removed: false };
  if (kept.length) settings.hooks.UserPromptSubmit = kept;
  else if (settings.hooks) delete settings.hooks.UserPromptSubmit;
  if (settings.hooks && !Object.keys(settings.hooks).length) delete settings.hooks;
  if (ownStatusLine) delete settings.statusLine;
  fs.copyFileSync(file, `${file}.prompt-coach.bak`);
  fs.writeFileSync(file, JSON.stringify(settings, null, 2) + '\n');
  return { file, removed: true };
}
