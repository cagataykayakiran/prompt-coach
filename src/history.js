import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PREVIEW_CHARS = 160;
const TAIL_BYTES = 512 * 1024;

export function historyDir() {
  return path.join(os.homedir(), '.prompt-coach');
}

export function historyPath() {
  return path.join(historyDir(), 'history.jsonl');
}

export function record(report, { prompt = '', sessionId, cwd, mode = 'stats', now = new Date() } = {}) {
  if (mode === 'off') return null;
  const row = {
    ts: now.toISOString(),
    session: sessionId || null,
    project: cwd ? path.basename(cwd) : null,
    score: report.score,
    blocked: report.blocked,
    bypassed: report.bypassed,
    lang: report.lang,
    chars: prompt.length,
    lines: prompt ? prompt.split('\n').length : 0,
    findings: report.findings.map((f) => ({ id: f.id, level: f.level })),
  };
  if (mode === 'full' && !report.findings.some((f) => f.id === 'secrets')) {
    row.preview = prompt.replace(/\s+/g, ' ').trim().slice(0, PREVIEW_CHARS);
  }
  try {
    fs.mkdirSync(historyDir(), { recursive: true });
    fs.appendFileSync(historyPath(), JSON.stringify(row) + '\n');
  } catch {
    return null;
  }
  return row;
}

function parseRows(text) {
  const rows = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    try {
      rows.push(JSON.parse(line));
    } catch {}
  }
  return rows;
}

export function readHistory(file = historyPath()) {
  try {
    return parseRows(fs.readFileSync(file, 'utf8'));
  } catch {
    return [];
  }
}

export function readRecent(file = historyPath()) {
  try {
    const { size } = fs.statSync(file);
    const fd = fs.openSync(file, 'r');
    const len = Math.min(size, TAIL_BYTES);
    const buf = Buffer.alloc(len);
    try {
      fs.readSync(fd, buf, 0, len, size - len);
    } finally {
      fs.closeSync(fd);
    }
    return parseRows(buf.toString('utf8'));
  } catch {
    return [];
  }
}

const avg = (xs) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
const dayOf = (ts) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function summarize(rows) {
  const checked = rows.filter((r) => !r.bypassed);
  const scores = checked.map((r) => r.score);

  const byRule = {};
  for (const r of checked) {
    for (const f of r.findings) {
      byRule[f.id] ||= { id: f.id, count: 0, level: f.level };
      byRule[f.id].count += 1;
      byRule[f.id].level = f.level;
    }
  }

  const days = new Map();
  for (const r of checked) {
    const d = dayOf(r.ts);
    if (!days.has(d)) days.set(d, []);
    days.get(d).push(r.score);
  }

  const half = Math.floor(scores.length / 2);
  const trend = scores.length >= 10 ? { first: avg(scores.slice(0, half)), last: avg(scores.slice(half)) } : null;

  return {
    total: checked.length,
    bypassed: rows.length - checked.length,
    avgScore: avg(scores),
    clean: checked.filter((r) => !r.blocked && !r.findings.some((f) => f.level === 'warn' || f.level === 'block')).length,
    warned: checked.filter((r) => !r.blocked && r.findings.some((f) => f.level === 'warn')).length,
    blocked: checked.filter((r) => r.blocked).length,
    sessions: new Set(checked.map((r) => r.session).filter(Boolean)).size,
    projects: [...new Set(rows.map((r) => r.project).filter(Boolean))],
    byRule: Object.values(byRule).sort((a, b) => b.count - a.count),
    byDay: [...days].map(([day, s]) => ({ day, count: s.length, avg: avg(s) })).sort((a, b) => a.day.localeCompare(b.day)),
    trend,
    first: rows[0]?.ts || null,
    last: rows[rows.length - 1]?.ts || null,
  };
}
