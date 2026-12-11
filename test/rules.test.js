import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/index.js';

const ids = (prompt, context = {}, config) => analyze(prompt, { context, config }).findings.map((f) => f.id).sort();

const bigLog = Array.from({ length: 260 }, (_, i) => `2026-12-06T10:00:${String(i % 60).padStart(2, '0')} INFO request ${i} handled in ${i * 3}ms`).join('\n');
const repeatedLog = [
  'Starting server...',
  ...Array.from({ length: 40 }, (_, i) => `WARN [db] connection retry ${i} failed after ${i * 10}ms`),
  'Error: ECONNREFUSED 127.0.0.1:5432',
].join('\n');

const GOOD = [
  'src/login.ts içindeki handleLogin boş e-postada TypeError veriyor, düzelt.',
  "React'te useEffect nedir?",
  'Fon nedir? Kısaca anlat.',
  'iki sayıyı toplayan bir python fonksiyonu yaz',
  'Write a bash script that backs up ~/Documents to an external drive every night.',
  'The `parseDate` helper returns NaN for "2026-02-30", make it throw instead.',
  'api/users.py dosyasındaki get_user fonksiyonu 500 dönüyor. Log: "KeyError: email". Düzelt ve sadece diff göster.',
  'Explain the difference between TCP and UDP.',
  'Bu projede hangi test framework kullanılıyor?',
  'Yeni bir React projesi oluştur: Vite + TypeScript, Tailwind ekli olsun.',
  `Kayıt formu için şunlar olmalı:
- e-posta alanı zorunlu olsun
- şifre en az 8 karakter olsun
- hata mesajları Türkçe olsun
- gönder butonu yüklenirken pasif olsun`,
  'Why does `git rebase` rewrite commit hashes?',
  'components/Header.tsx dosyasını incele ve erişilebilirlik sorunlarını listele.',
  'Bu PR #42 için kısa bir açıklama yaz.',
];

test('iyi prompt\'lar uyarı almaz', () => {
  for (const p of GOOD) assert.deepEqual(ids(p), [], `Yanlış alarm: ${p}`);
});

const BAD = [
  ['kodu düzelt', ['vague-goal']],
  ['çalışmıyor', ['vague-goal']],
  ['fix this', ['vague-goal']],
  ['bir bakar mısın', ['vague-goal']],
  ['make it better', ['vague-goal']],
  ['şunu hallet', ['vague-goal']],
  ['login sayfasındaki hatayı düzelt, kullanıcı giriş yapınca sayfa yenileniyor ve oturum kayboluyor', ['no-target']],
  ['The checkout page is broken when the user adds a coupon, please fix the bug in the payment flow', ['no-target']],
  [bigLog, ['huge-paste', 'repeated-lines']],
  [`bu hatayı çöz:\n${repeatedLog}`, ['repeated-lines']],
  ['OPENAI key sk-proj-abcdefghijklmnopqrstuvwxyz123456 ile istek atınca src/ai.ts 401 dönüyor', ['secrets']],
  ['DATABASE_URL=postgres://admin:SuperGizli123@db.example.com/app bağlanamıyorum, db/client.ts', ['secrets']],
  ['token ghp_abcdefghijklmnopqrstuvwxyz0123456789 nerede kullanılıyor? scripts/deploy.sh', ['secrets']],
  [
    `Şunları yap:
1. login sayfasına beni hatırla seçeneği ekle
2. header bileşenindeki menüyü düzelt
3. README dosyasını güncelle
4. kullanılmayan paketleri kaldır
5. testleri yaz`,
    ['multi-task'],
  ],
  [
    'Navbar rengini değiştir. Ayrıca footer linklerini güncelle. Bir de login testlerini yaz. Ek olarak README\'ye kurulum adımlarını ekle.',
    ['multi-task'],
  ],
];

test('kötü prompt\'lar doğru kuralla yakalanır', () => {
  for (const [p, expected] of BAD) assert.deepEqual(ids(p), [...expected].sort(), `Prompt: ${p.slice(0, 60)}`);
});

test('sohbet ortasındaki kısa cevaplar uyarı almaz', () => {
  for (const p of ['evet düzelt', 'tamam, devam', 'fix it', 'hallet', 'yes go ahead', 'bunu da düzelt']) {
    assert.deepEqual(ids(p, { isFollowUp: true }), [], p);
  }
});

test('şişmiş oturum eşiği', () => {
  assert.deepEqual(ids('src/a.ts dosyasına bak', { sessionTokens: 50000 }), []);
  assert.deepEqual(ids('src/a.ts dosyasına bak', { sessionTokens: 150000 }), ['bloated-session']);
});

test('engelleme kuralları', () => {
  assert.equal(analyze(bigLog).blocked, true);
  assert.equal(analyze('kodu düzelt').blocked, false);
  assert.equal(analyze('kodu düzelt', { config: { mode: 'strict' } }).blocked, true);
  assert.equal(analyze(bigLog, { config: { mode: 'quiet' } }).blocked, false);
});

test(';; öneki denetimi atlar', () => {
  const r = analyze(`;; ${bigLog}`);
  assert.equal(r.bypassed, true);
  assert.equal(r.blocked, false);
});

test('ayarlarla kural kapatma ve eşik değiştirme', () => {
  assert.deepEqual(ids('kodu düzelt', {}, { rules: { 'vague-goal': 'off', 'no-target': 'off' } }), []);
  assert.deepEqual(ids(bigLog, {}, { rules: { 'huge-paste': { maxLines: 1000, maxChars: 100000 }, 'repeated-lines': 'off' } }), []);
});

test('isteğe bağlı çıktı tarifi kuralı', () => {
  const cfg = { rules: { 'no-output-spec': 'info' } };
  assert.deepEqual(ids('src/utils/date.ts dosyasındaki formatDate fonksiyonunu refactor et ve testlerini yaz', {}, cfg), ['no-output-spec']);
  assert.deepEqual(ids('src/utils/date.ts dosyasındaki formatDate fonksiyonunu refactor et, sadece diff göster', {}, cfg), []);
});

test('dil tespiti', () => {
  assert.equal(analyze('kodu düzelt').lang, 'tr');
  assert.equal(analyze('fix this').lang, 'en');
  assert.equal(analyze('login kodunu refactor et').lang, 'tr');
  assert.equal(analyze('add a test for the login page').lang, 'en');
  assert.equal(analyze('fix this', { config: { language: 'tr' } }).lang, 'tr');
});
