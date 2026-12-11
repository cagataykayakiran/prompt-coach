import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { costOf, PRICES_AS_OF } from './pricing.js';

const CHUNK = 4 * 1024 * 1024;
const PREVIEW_CHARS = 90;
const cache = new Map();

export function projectsDir(env = process.env) {
  const base = env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  return path.join(base, 'projects');
}

export function listTranscripts(dir = projectsDir()) {
  const out = [];
  let projects = [];
  try {
    projects = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory());
  } catch {
    return out;
  }
  for (const p of projects) {
    const pdir = path.join(dir, p.name);
    let files = [];
    try {
      files = fs.readdirSync(pdir).filter((f) => f.endsWith('.jsonl'));
    } catch {
      continue;
    }
    for (const f of files) {
      const main = path.join(pdir, f);
      const subDir = path.join(pdir, f.slice(0, -'.jsonl'.length), 'subagents');
      let subagents = [];
      try {
        subagents = fs.readdirSync(subDir).filter((s) => s.endsWith('.jsonl')).map((s) => path.join(subDir, s));
      } catch {}
      out.push({ main, subagents });
    }
  }
  return out;
}

function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('\n');
}

function previewOf(content) {
  const text = textOf(content)
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > PREVIEW_CHARS ? `${text.slice(0, PREVIEW_CHARS - 1)}…` : text;
}

function isHumanPrompt(o) {
  if (o.type !== 'user' || o.isMeta || o.isCompactSummary || o.isSidechain) return false;
  const kind = o.origin?.kind;
  if (kind) return kind === 'human';
  const c = o.message?.content;
  return typeof c === 'string' && !c.trimStart().startsWith('<');
}

function newState() {
  return { size: 0, offset: 0, carry: '', seen: new Set(), turns: [], calls: [], unpriced: new Set(), current: null, session: null, projectCwd: null };
}

function addCall(target, call) {
  target.cost += call.cost || 0;
  target.input += call.tokens.input;
  target.output += call.tokens.output;
  target.cacheRead += call.tokens.cacheRead;
  target.cacheWrite += call.tokens.cacheWrite;
  target.calls += 1;
  if (call.model) target.models[call.model] = (target.models[call.model] || 0) + 1;
}

function handleLine(line, st, isSub) {
  if (!line.includes('"usage"') && !line.includes('"type":"user"')) return;
  let o;
  try {
    o = JSON.parse(line);
  } catch {
    return;
  }
  if (o.sessionId) st.session = o.sessionId;
  if (o.cwd && !st.projectCwd) st.projectCwd = o.cwd;
  if (!isSub && isHumanPrompt(o)) {
    st.current = {
      ts: o.timestamp,
      session: o.sessionId,
      project: st.projectCwd ? path.basename(st.projectCwd) : '',
      preview: previewOf(o.message?.content),
      cost: 0,
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      calls: 0,
      models: {},
    };
    st.turns.push(st.current);
    return;
  }
  if (o.type !== 'assistant' || !o.message?.usage) return;
  const m = o.message;
  const id = m.id || o.requestId || o.uuid;
  if (st.seen.has(id)) return;
  st.seen.add(id);
  if (m.model === '<synthetic>') return;
  const { tokens, cost } = costOf(m.model, m.usage);
  if (cost === null) st.unpriced.add(m.model);
  const call = { ts: o.timestamp, model: m.model, tokens, cost };
  if (isSub) st.calls.push(call);
  else if (st.current) addCall(st.current, call);
  else st.calls.push(call);
}

export function scanFile(file, isSub = false) {
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    cache.delete(file);
    return null;
  }
  let st = cache.get(file);
  if (!st || stat.size < st.size) {
    st = newState();
    cache.set(file, st);
  }
  if (stat.size === st.offset) return st;
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(CHUNK);
    let pending = Buffer.alloc(0);
    while (st.offset < stat.size) {
      const n = fs.readSync(fd, buf, 0, Math.min(CHUNK, stat.size - st.offset), st.offset);
      if (n <= 0) break;
      st.offset += n;
      let data = Buffer.concat([pending, buf.subarray(0, n)]);
      let start = 0;
      let nl;
      while ((nl = data.indexOf(10, start)) !== -1) {
        handleLine(data.toString('utf8', start, nl), st, isSub);
        start = nl + 1;
      }
      pending = Buffer.from(data.subarray(start));
    }
    st.offset -= pending.length;
  } finally {
    fs.closeSync(fd);
  }
  st.size = stat.size;
  return st;
}

function attach(turns, calls) {
  if (!turns.length) return;
  for (const c of calls) {
    let i = turns.length - 1;
    if (c.ts) {
      let lo = 0;
      let hi = turns.length - 1;
      i = 0;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (turns[mid].ts <= c.ts) {
          i = mid;
          lo = mid + 1;
        } else hi = mid - 1;
      }
    }
    addCall(turns[i], c);
  }
}

export function readUsage({ dir = projectsDir() } = {}) {
  const turns = [];
  const unpriced = new Set();
  for (const t of listTranscripts(dir)) {
    const main = scanFile(t.main);
    if (!main) continue;
    const copies = main.turns.map((x) => ({ ...x, models: { ...x.models } }));
    attach(copies, main.calls);
    for (const s of t.subagents) {
      const sub = scanFile(s, true);
      if (!sub) continue;
      attach(copies, sub.calls);
      sub.unpriced.forEach((m) => unpriced.add(m));
    }
    main.unpriced.forEach((m) => unpriced.add(m));
    for (const c of copies) {
      if (c.calls === 0) continue;
      turns.push(c);
    }
  }
  turns.sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
  return { turns, unpriced: [...unpriced], pricesAsOf: PRICES_AS_OF, dir };
}

function median(list) {
  if (!list.length) return 0;
  const v = list.map((x) => x.cost).sort((a, b) => a - b);
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

export function estimateSavings(historyRows, allTurns) {
  const bySession = new Map();
  const byProject = new Map();
  for (const t of allTurns) {
    if (!bySession.has(t.session)) bySession.set(t.session, []);
    bySession.get(t.session).push(t);
    if (!byProject.has(t.project)) byProject.set(t.project, []);
    byProject.get(t.project).push(t);
  }
  const overall = median(allTurns);
  let saved = 0;
  let blocked = 0;
  for (const r of historyRows) {
    if (!r.blocked) continue;
    blocked += 1;
    const s = bySession.get(r.session);
    const p = byProject.get(r.project);
    saved += s && s.length ? median(s) : p && p.length ? median(p) : overall;
  }
  return { blocked, saved };
}

export function summarizeUsage(turns) {
  const sum = (k) => turns.reduce((s, t) => s + t[k], 0);
  const byDay = new Map();
  const byProject = new Map();
  const byModel = new Map();
  for (const t of turns) {
    const day = localDay(t.ts);
    byDay.set(day, (byDay.get(day) || 0) + t.cost);
    byProject.set(t.project, (byProject.get(t.project) || 0) + t.cost);
    for (const [m, n] of Object.entries(t.models)) byModel.set(m, (byModel.get(m) || 0) + n);
  }
  const input = sum('input');
  const cacheRead = sum('cacheRead');
  const cacheWrite = sum('cacheWrite');
  const totalIn = input + cacheRead + cacheWrite;
  return {
    prompts: turns.length,
    cost: sum('cost'),
    avgCost: turns.length ? sum('cost') / turns.length : 0,
    tokens: { input, output: sum('output'), cacheRead, cacheWrite, total: totalIn + sum('output') },
    cacheHitRate: totalIn ? cacheRead / totalIn : 0,
    byDay: [...byDay].sort((a, b) => a[0].localeCompare(b[0])),
    byProject: [...byProject].sort((a, b) => b[1] - a[1]),
    byModel: [...byModel].sort((a, b) => b[1] - a[1]),
    top: [...turns].sort((a, b) => b.cost - a.cost).slice(0, 5),
  };
}

export function localDay(ts) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function resetUsageCache() {
  cache.clear();
}
