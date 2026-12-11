export const RULE_INFO = {
  'huge-paste': {
    tr: ['dev yapıştırma', "Logun tamamı yerine ilgili 20–30 satırı yapıştır."],
    en: ['huge paste', 'Paste the relevant 20–30 lines, not the whole log.'],
  },
  secrets: {
    tr: ['gizli bilgi', 'Anahtar ve şifreleri yapıştırma; ortam değişkeninin adıyla anlat.'],
    en: ['secrets', 'Never paste keys or passwords; refer to the env variable name.'],
  },
  'vague-goal': {
    tr: ['belirsiz istek', 'Neyin, nerede, nasıl olması gerektiğini yaz: dosya, hata mesajı, beklenen davranış.'],
    en: ['vague request', 'Say what, where and how: file, error message, expected behaviour.'],
  },
  'multi-task': {
    tr: ['çok iş birden', "İşleri ayrı prompt'lara böl; her seferinde tek hedef."],
    en: ['too many tasks', 'Split the work into separate prompts, one goal each.'],
  },
  'no-target': {
    tr: ['hedef yok', 'Değişecek dosyayı ya da fonksiyonu adıyla belirt.'],
    en: ['no target', 'Name the file or function to change.'],
  },
  'repeated-lines': {
    tr: ['tekrar eden satırlar', 'Tekrarları kırp; bir örnek ve kaç kez tekrarlandığını yaz.'],
    en: ['repeated lines', 'Trim repeats; keep one sample and say how many times it repeats.'],
  },
  'bloated-session': {
    tr: ['şişmiş oturum', 'Uzun oturumda /compact kullan ya da yeni oturum aç.'],
    en: ['bloated session', 'Use /compact or start a new session.'],
  },
  'no-output-spec': {
    tr: ['çıktı tarifi yok', 'Nasıl bir cevap istediğini söyle: sadece diff, kısa açıklama…'],
    en: ['no output spec', 'Say what answer you want: just the diff, a short summary…'],
  },
};

export const ruleName = (id, lang) => RULE_INFO[id]?.[lang]?.[0] || id;
export const ruleAdvice = (id, lang) => RULE_INFO[id]?.[lang]?.[1] || '';
