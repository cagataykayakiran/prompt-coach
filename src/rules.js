import { words, lines, lower, hasAnchor, makeVerbMatcher, countMatches, estimateTokens } from './text.js';

const isVagueVerb = makeVerbMatcher(
  ['düzelt', 'düzenle', 'iyileştir', 'hallet', 'çöz', 'temizle', 'güzelleştir', 'geliştir', 'optimize', 'kontrol', 'bak', 'incele', 'toparla'],
  ['fix', 'improve', 'check', 'optimize', 'optimise', 'refactor', 'clean', 'cleanup', 'review', 'polish', 'tidy', 'look', 'handle', 'sort']
);
const VAGUE_PHRASES = [
  /çalışmıyor/, /olmuyor/, /bozuk/, /bozuldu/, /hata veriyor/, /patlıyor/, /bir bak/,
  /doesn'?t work/, /not working/, /is broken/, /make it (?:work|better)/, /take a look/,
];

const isModifyVerb = makeVerbMatcher(
  ['düzelt', 'değiştir', 'güncelle', 'sil', 'kaldır', 'refactor', 'iyileştir', 'optimize', 'hallet', 'çöz', 'debug', 'taşı'],
  ['fix', 'change', 'update', 'remove', 'delete', 'refactor', 'debug', 'improve', 'optimize', 'rewrite', 'move', 'rename']
);
const MODIFY_PHRASES = [/çalışmıyor/, /hata veriyor/, /patlıyor/, /bozuk/, /doesn'?t work/, /not working/, /is broken/, /throws?/];

const CODE_NOUNS = new Set([
  'kod', 'kodu', 'kodda', 'kodum', 'kodumu', 'fonksiyon', 'fonksiyonu', 'metod', 'metodu', 'metot', 'sınıf', 'sınıfı',
  'bileşen', 'bileşeni', 'component', 'componenti', 'sayfa', 'sayfayı', 'sayfası', 'sayfasını', 'ekran', 'ekranı', 'api', 'endpoint',
  'servis', 'servisi', 'test', 'testi', 'testler', 'testleri', 'hata', 'hatayı', 'hatası', 'bug', 'bugı', 'uygulama', 'uygulamayı', 'proje',
  'projeyi', 'script', 'modül', 'modülü', 'veritabanı', 'sorgu', 'sorguyu', 'buton', 'butonu', 'form', 'formu', 'login', 'backend', 'frontend',
  'code', 'function', 'method', 'class', 'page', 'screen', 'service', 'tests', 'error', 'app', 'module', 'database', 'query', 'button', 'endpoint', 'build',
]);

const isActionVerb = makeVerbMatcher(
  ['düzelt', 'ekle', 'yaz', 'oluştur', 'değiştir', 'sil', 'kaldır', 'güncelle', 'taşı', 'dönüştür', 'geliştir', 'iyileştir', 'kur', 'ayarla', 'çevir', 'yap', 'hazırla', 'bağla', 'entegre', 'refactor', 'incele', 'araştır', 'belgele'],
  ['fix', 'add', 'write', 'create', 'change', 'remove', 'delete', 'update', 'move', 'convert', 'implement', 'build', 'make', 'refactor', 'rename', 'install', 'configure', 'set', 'setup', 'migrate', 'test', 'document', 'review', 'investigate', 'deploy']
);

const OUTPUT_HINTS = [
  /sadece/, /yalnızca/, /\bdiff\b/, /\bkısa\b/, /kısaca/, /açıklama(?:sız| yapma)/, /özet/, /madde/, /\bjson\b/, /tablo/, /\bformat(?:ında|ta|la)?\b/,
  /\bonly\b/, /\bbrief\b/, /\bshort\b/, /concise/, /no explanation/, /without explanation/, /bullet/, /\bsummar/, /\boutput\b/, /\breturn\b/,
];

const SECRET_PATTERNS = [
  { name: 'Anthropic API anahtarı', re: /\bsk-ant-[A-Za-z0-9_-]{20,}/ },
  { name: 'OpenAI API anahtarı', re: /\bsk-(?!ant-)(?:proj-)?[A-Za-z0-9_-]{20,}/ },
  { name: 'GitHub token', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{40,}/ },
  { name: 'AWS erişim anahtarı', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: 'Google API anahtarı', re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: 'Slack token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/ },
  { name: 'Stripe anahtarı', re: /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}/ },
  { name: 'Özel anahtar (private key)', re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { name: 'JWT', re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  { name: 'Bağlantı dizesindeki şifre', re: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:[^\s@/]{4,}@/i },
  { name: 'Şifre', re: /\b(?:password|passwd|pwd|şifre|parola)\s*[:=]\s*["']?[^\s"']{6,}/i },
];

function mask(s) {
  return s.length <= 8 ? '****' : `${s.slice(0, 6)}…${'*'.repeat(4)}`;
}

export const RULES = [
  {
    id: 'huge-paste',
    defaultLevel: 'block',
    defaults: { maxLines: 200, maxChars: 8000 },
    check(prompt, ctx, o) {
      const n = lines(prompt).length;
      if (n <= o.maxLines && prompt.length <= o.maxChars) return null;
      const tok = estimateTokens(prompt);
      return {
        data: { lines: n, chars: prompt.length, tokens: tok },
        message: {
          tr: `Çok uzun bir metin yapıştırılmış: ${n} satır, yaklaşık ${tok.toLocaleString('tr-TR')} token. Bu metin sohbet boyunca her mesajda yeniden işlenir.`,
          en: `Very large paste: ${n} lines, about ${tok.toLocaleString('en-US')} tokens. It will be re-processed with every message in this conversation.`,
        },
        suggestion: {
          tr: 'Sadece ilgili kısmı gönder: hata mesajı ve son 20-30 satır. Dosyanın tamamını yapıştırmak yerine yolunu yaz (ör. src/app.ts); asistan gerektiği kadarını kendisi okur.',
          en: 'Send only the relevant part: the error and the last 20-30 lines. Instead of pasting a whole file, give its path (e.g. src/app.ts) and let the assistant read what it needs.',
        },
      };
    },
  },

  {
    id: 'secrets',
    defaultLevel: 'block',
    defaults: {},
    check(prompt) {
      const found = [];
      for (const { name, re } of SECRET_PATTERNS) {
        const m = prompt.match(re);
        if (m) found.push(`${name} (${mask(m[0])})`);
      }
      if (!found.length) return null;
      return {
        data: { found },
        message: {
          tr: `Prompt'ta gizli bilgi var gibi görünüyor: ${found.join(', ')}.`,
          en: `The prompt seems to contain a secret: ${found.join(', ')}.`,
        },
        suggestion: {
          tr: 'Anahtarı silip yerine <API_KEY> gibi bir yer tutucu yaz. Zaten paylaştıysan anahtarı iptal edip yenisini oluştur.',
          en: 'Replace it with a placeholder like <API_KEY>. If it was already shared, revoke and rotate it.',
        },
      };
    },
  },

  {
    id: 'vague-goal',
    defaultLevel: 'warn',
    defaults: { maxWords: 10 },
    check(prompt, ctx, o) {
      const ws = words(prompt);
      if (ws.length === 0 || ws.length > o.maxWords) return null;
      if (ctx.isFollowUp) return null;
      const low = lower(prompt);
      const vague = ws.some(isVagueVerb) || VAGUE_PHRASES.some((re) => re.test(low));
      if (!vague || hasAnchor(prompt)) return null;
      return {
        message: {
          tr: 'İstek belirsiz: neyin, nerede ve nasıl olması gerektiği belli değil. Asistan bunu anlamak için çok dosya okuyup uzun cevap yazabilir.',
          en: 'The request is vague: what, where and what the expected result is are unclear. The assistant may read many files and write long answers to figure it out.',
        },
        suggestion: {
          tr: 'Hangi dosya veya fonksiyon? Hata mesajı ne? Beklenen davranış ne? Ör: "src/login.ts içindeki handleLogin boş e-postada çöküyor, düzelt."',
          en: 'Which file or function? What is the error? What should happen? E.g. "handleLogin in src/login.ts crashes on empty email, fix it."',
        },
      };
    },
  },

  {
    id: 'multi-task',
    defaultLevel: 'warn',
    defaults: { minTasks: 4 },
    check(prompt, ctx, o) {
      const segments = [];
      for (const line of lines(prompt)) {
        if (/^\s*(?:[-*•]|\d+[.)])\s+/.test(line)) segments.push(line);
      }
      const prose = lines(prompt).filter((l) => !/^\s*(?:[-*•]|\d+[.)])\s+/.test(l)).join(' ');
      prose
        .split(/(?:[.;!?]\s+|\b(?:ayrıca|bir de|ek olarak|sonra da|bunun yanında|also|additionally|and then|plus)\b)/i)
        .forEach((s) => s && segments.push(s));
      const tasks = segments.filter((s) => countMatches(words(s), isActionVerb) > 0).length;
      if (tasks < o.minTasks) return null;
      return {
        data: { tasks },
        message: {
          tr: `Tek prompt'ta ${tasks} ayrı iş var. Asistan hepsini aynı anda yaparken bağlam büyür, hatalar karışır ve düzeltme turları pahalılaşır.`,
          en: `There are ${tasks} separate tasks in one prompt. Doing them together grows the context, mixes up mistakes and makes fix-up rounds expensive.`,
        },
        suggestion: {
          tr: 'İşleri sırayla, ayrı prompt\'larla iste. Biri bitip doğrulandıktan sonra diğerine geç. Birbirinden bağımsızlarsa aralarda /clear kullan.',
          en: 'Ask for them one at a time; move on once each is done and verified. Use /clear between unrelated tasks.',
        },
      };
    },
  },

  {
    id: 'no-target',
    defaultLevel: 'warn',
    defaults: {},
    check(prompt, ctx) {
      const ws = words(prompt);
      if (ctx.isFollowUp && ws.length <= 12) return null;
      if (ctx.firedIds?.has('vague-goal') || ctx.firedIds?.has('multi-task')) return null;
      const low = lower(prompt);
      const modifies = ws.some(isModifyVerb) || MODIFY_PHRASES.some((re) => re.test(low));
      const aboutCode = ws.some((w) => CODE_NOUNS.has(w));
      if (!modifies || !aboutCode || hasAnchor(prompt)) return null;
      return {
        message: {
          tr: 'Var olan kodda değişiklik isteniyor ama hedef belirtilmemiş: dosya, fonksiyon veya hata mesajı yok.',
          en: 'A change to existing code is requested, but no target is given: no file, function or error message.',
        },
        suggestion: {
          tr: 'Dosya yolunu (ör. src/api/user.ts), fonksiyon adını ya da hata mesajının ilk satırını ekle. Asistan doğru yeri aramak için token harcamaz.',
          en: 'Add the file path (e.g. src/api/user.ts), the function name or the first line of the error, so the assistant does not spend tokens searching.',
        },
      };
    },
  },

  {
    id: 'repeated-lines',
    defaultLevel: 'warn',
    defaults: { minDuplicates: 10, minRatio: 0.3 },
    check(prompt, ctx, o) {
      const ls = lines(prompt).map((l) => l.trim()).filter(Boolean);
      if (ls.length < 15) return null;
      const counts = new Map();
      for (const l of ls) {
        const key = lower(l)
          .replace(/\b[0-9a-f]{8,}\b/g, 'H')
          .replace(/\d+/g, '0')
          .replace(/\s+/g, ' ');
        counts.set(key, (counts.get(key) || 0) + 1);
      }
      let dup = 0;
      for (const c of counts.values()) if (c > 1) dup += c - 1;
      if (dup < o.minDuplicates || dup / ls.length < o.minRatio) return null;
      return {
        data: { duplicates: dup, total: ls.length },
        message: {
          tr: `Yapıştırılan metindeki ${ls.length} satırın ${dup} tanesi birbirinin tekrarı (çoğu log'da olur).`,
          en: `${dup} of ${ls.length} pasted lines are repeats of each other (common in logs).`,
        },
        suggestion: {
          tr: 'Tekrar eden satırlardan bir örnek bırak ve "bu satır 40 kez tekrarlanıyor" diye not düş.',
          en: 'Keep one example of the repeated line and note "this line repeats 40 times".',
        },
      };
    },
  },

  {
    id: 'bloated-session',
    defaultLevel: 'info',
    defaults: { tokens: 120000 },
    check(prompt, ctx, o) {
      if (!ctx.sessionTokens || ctx.sessionTokens < o.tokens) return null;
      const k = Math.round(ctx.sessionTokens / 1000);
      return {
        data: { sessionTokens: ctx.sessionTokens },
        message: {
          tr: `Oturum bağlamı yaklaşık ${k} bin token'a ulaştı. Her yeni mesaj bu geçmişin tamamıyla birlikte işleniyor.`,
          en: `This session's context is about ${k}k tokens. Every new message is processed together with all of it.`,
        },
        suggestion: {
          tr: 'Yeni bir konuya geçiyorsan /clear ile temiz başla. Aynı konuda devam ediyorsan /compact ile geçmişi özetlet.',
          en: 'Switching topics? Start fresh with /clear. Continuing the same task? Use /compact to summarize the history.',
        },
      };
    },
  },

  {
    id: 'no-output-spec',
    defaultLevel: 'off',
    defaults: { minWords: 8 },
    check(prompt, ctx, o) {
      const ws = words(prompt);
      if (ws.length < o.minWords) return null;
      const low = lower(prompt);
      if (!ws.some(isActionVerb) || OUTPUT_HINTS.some((re) => re.test(low))) return null;
      return {
        message: {
          tr: 'Nasıl bir çıktı beklediğin belirtilmemiş. Asistan uzun açıklamalar yazabilir; çıktı tokenları girdiden birkaç kat pahalıdır.',
          en: 'The expected output is not specified. The assistant may write long explanations; output tokens cost several times more than input.',
        },
        suggestion: {
          tr: 'Sonuna "sadece değişen kodu göster", "açıklama yapma" veya "en fazla 5 madde" gibi bir çıktı tarifi ekle.',
          en: 'Add an output spec such as "show only the changed code", "no explanation" or "at most 5 bullets".',
        },
      };
    },
  },
];
