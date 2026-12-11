export function lower(s) {
  return s.replace(/İ/g, 'i').toLowerCase();
}

export function words(s) {
  return lower(s)
    .split(/[^\p{L}\p{N}'_-]+/u)
    .filter(Boolean);
}

export function lines(s) {
  return s.split(/\r?\n/);
}

const TR_CHARS = /[çğıöşüÇĞİÖŞÜ]/;
const TR_WORDS = new Set([
  've', 'bir', 'bu', 'şu', 'için', 'icin', 'ile', 'nasıl', 'nasil', 'neden', 'nedir', 'mi', 'mı', 'mu', 'mü', 'de', 'da', 'ama', 'gibi',
  'olsun', 'et', 'yap', 'ekle', 'yaz', 'sil', 'bak', 'var', 'yok', 'ne', 'bunu', 'sunu', 'şunu', 'lütfen', 'lutfen', 'olarak', 'sonra',
  'kod', 'kodu', 'kodunu', 'kodda', 'dosya', 'dosyayı', 'dosyasını', 'dosyadaki', 'hata', 'hatayı', 'hatası', 'sayfa', 'sayfayı',
]);

export function detectLang(s) {
  if (TR_CHARS.test(s)) return 'tr';
  const w = words(s);
  return w.some((x) => TR_WORDS.has(x)) ? 'tr' : 'en';
}

const EXT = 'js|jsx|ts|tsx|mjs|cjs|py|rb|go|rs|java|kt|kts|swift|c|h|cc|cpp|hpp|cs|php|vue|svelte|html|css|scss|sass|less|sql|json|ya?ml|toml|ini|env|md|sh|bash|zsh|gradle|xml|dart|lua|r|scala|ex|exs|tf|dockerfile|lock';
const ANCHORS = [
  new RegExp(`[\\w@~./-]*[\\w-]\\.(?:${EXT})\\b`, 'i'),
  /(?:^|[\s"'(])(?:\.{1,2}\/|~\/)[\w./-]+/,
  /[\w.-]+\/[\w.-]+\/[\w./-]*/,
  /`[^`\n]+`/,
  /```/,
  /\b[a-z]+[A-Z]\w*\b/,
  /\b[A-Z][a-z0-9]+[A-Z]\w*\b/,
  /\b[a-z][a-z0-9]*_[a-z0-9_]+\b/,
  /\b[\w$]+\([^)]*\)/,
  /\b\w*(?:Error|Exception|Warning)\b/,
  /\bE[A-Z]{3,}\b/,
  /(?:status|durum|kod|code|hata)\s*:?\s*[1-5]\d{2}\b/i,
  /\b(?:line|satır)\s*\d+/i,
  /:\d+:\d+\b/,
  /["“'][^"”'\n]{12,}["”']/,
  /https?:\/\/\S+/,
  /#\d+\b/,
];

export function hasAnchor(s) {
  return ANCHORS.some((re) => re.test(s));
}

const TR_SUFFIX = '(?:|in|ın|un|ün|sin|sın|sun|sün|ir|ır|ur|ür|er|ar|sene|sana|ebilir|abilir|ebilirsin|abilirsin|mek|mak|meli|malı|elim|alım|esin|asın|iver|ıver|ilsin|ılsın|ilmeli|ılmalı)';

export function makeVerbMatcher(trStems, enWords) {
  const tr = new RegExp(`^(?:${trStems.join('|')})${TR_SUFFIX}$`, 'u');
  const en = new Set(enWords);
  return (word) => tr.test(word) || en.has(word);
}

export function countMatches(ws, matcher) {
  return ws.reduce((n, w) => n + (matcher(w) ? 1 : 0), 0);
}

export function estimateTokens(s) {
  return Math.ceil(s.length / 3.5);
}
