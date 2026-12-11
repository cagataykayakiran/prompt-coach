# prompt-coach

**Claude Code için prompt denetçisi.** Yazdığın prompt'u Claude'a gitmeden önce kontrol eder, belirsiz istekleri ve token israfını yakalar, ne kadar harcadığını gösterir.

*Prompt linter for Claude Code. [English below](#english).*

```
> kodu düzelt

prompt-coach (70/100)
⚠️  İstek belirsiz: neyin, nerede ve nasıl olması gerektiği belli değil.
   Öneri: Hangi dosya veya fonksiyon? Hata mesajı ne? Beklenen davranış ne?
   Ör: "src/login.ts içindeki handleLogin boş e-postada çöküyor, düzelt."
```

- **Token harcamaz.** Yapay zekâ kullanmaz; bilgisayarında, yerel kurallarla anında çalışır.
- **Türkçe ve İngilizce** anlar, mesajları prompt'un dilinde verir.
- **Koç gibi davranır.** Yalnızca ciddi sorunlarda durdurur; geri kalanında uyarır. Başına `;;` koyduğun prompt'a hiç karışmaz.
- **Gelişimini ve maliyetini gösterir.** Claude Code'un alt satırında, bir web panelinde ve Markdown raporunda.
- **Bağımlılığı yok.** Node.js 18 veya üstü yeterli.

## İçindekiler

- [Gereksinimler](#gereksinimler)
- [Kurulum](#kurulum)
- [Kullanım](#kullanım)
- [Monitör: puan, maliyet, rapor](#monitör-puan-maliyet-rapor)
- [Kurallar](#kurallar)
- [Ayarlar](#ayarlar)
- [Gizlilik](#gizlilik)
- [Ücret](#ücret)
- [Sorun giderme](#sorun-giderme)
- [Kaldırma](#kaldırma)
- [Geliştirme](#geliştirme)

## Gereksinimler

| | |
|---|---|
| **Node.js 18+** | `node -v` ile kontrol et. Yoksa [nodejs.org](https://nodejs.org) adresinden LTS sürümünü kur ya da macOS'ta `brew install node`. |
| **Claude Code** | Terminalde `claude` komutu çalışmalı. [Claude Code belgeleri](https://code.claude.com/docs) |
| **Claude aboneliği** | Claude Code, Claude Pro veya Max aboneliğiyle çalışır. Bkz. [Ücret](#ücret). |

## Kurulum

**1. Projeyi indir** ve klasörüne gir:

```bash
git clone https://github.com/cagataykayakiran/prompt-coach.git
cd prompt-coach
```

ZIP olarak aldıysan açıp klasörüne gir. Klasörü kalıcı bir yere koy (örneğin `~/tools/prompt-coach`): kurulum bu klasöre bağlanır, klasörü silersen ya da taşırsan çalışmaz.

**2. `prompt-coach` komutunu kur:**

```bash
npm install -g .
```

Kontrol et:

```bash
prompt-coach "kodu düzelt"
```

Yukarıdaki örnekteki gibi bir uyarı görmelisin.

**3. Claude Code'a bağla:**

```bash
prompt-coach install claude-code
```

Bu komut `~/.claude/settings.json` dosyasına iki şey ekler:
- Her prompt'u gönderilmeden önce denetleyen bir **kanca** (`UserPromptSubmit`).
- Puanlarını gösteren bir **durum satırı**. Zaten kendi durum satırın varsa ona dokunmaz.

Dosyadaki diğer ayarlarına dokunmaz ve değiştirmeden önce yanına bir yedek (`settings.json.prompt-coach.bak`) koyar.

**4. Claude Code'u yeniden başlat** (açık oturumları kapatıp `claude` ile yeniden aç).

**5. Dene.** Claude Code'a `kodu düzelt` yaz. Prompt gönderilir, altında ⚠️ uyarısı görünür; alt satırda `prompt-coach ● son 70 · …` yazar.

Seçenekler:
- Yalnızca bulunduğun projede kullanmak için: `prompt-coach install claude-code --project`
- Durum satırı olmadan: `prompt-coach install claude-code --no-statusline`

## Kullanım

Kurulumdan sonra bir şey yapman gerekmez; Claude Code'a yazdığın her prompt denetlenir.

| Durum | Ne olur |
|---|---|
| İyi prompt | Hiçbir şey görmezsin. |
| ⚠️ Uyarı | Prompt gönderilir, altında uyarı ve öneri görünür. |
| 🛑 Durdurma | Prompt **gönderilmez**, sebebi gösterilir. Düzeltip tekrar gönder. |
| `;;` ile başlayan prompt | Denetlenmeden gönderilir. Uyarıya rağmen göndermek istediğinde kullan. |

Her prompt 100 üzerinden puan alır: durdurma −60, uyarı −30, bilgi notu −5.

Komut satırında da kullanabilirsin:

```bash
prompt-coach "login kodunu refactor et"
prompt-coach -f prompt.txt
pbpaste | prompt-coach          # macOS: panodaki metni denetle
prompt-coach --json "..."       # makine tarafından okunabilir çıktı
```

Çıkış kodu `0` ise geçti, `2` ise durduruldu.

## Monitör: puan, maliyet, rapor

### Durum satırı

Claude Code'un alt satırında o oturumun özeti:

```
prompt-coach ● son 70 · ort. 82 (5 prompt) · ⚠ 2 · 🛑 0 · en sık: belirsiz istek · ≈ $1.84
```

Son puan, ortalama, uyarı ve durdurma sayısı, oturumda en sık tekrarladığın hata ve oturumun API fiyatıyla karşılığı.

### Web paneli

```bash
prompt-coach monitor
```

Tarayıcında `http://127.0.0.1:4777` açılır. Panel yalnızca bu bilgisayardan erişilebilir ve kendini birkaç saniyede bir yeniler. Kapatmak için terminalde `Ctrl+C`.

- **Token maliyeti:** toplam, prompt başına ortalama, token sayısı ve önbellekten okunan oran, günlük maliyet grafiği, en pahalı 5 prompt'un ve tahmini tasarruf.
- **Prompt kalitesi:** günlük ortalama puan grafiği, en sık uyarılar ve ne yapman gerektiği, son 30 prompt.
- Üstten tarih aralığı (Bugün, 7 gün, 30 gün, Tümü) ve proje seçebilirsin.

Farklı port ya da tarayıcıyı açmadan başlatmak için: `prompt-coach monitor --port 5000 --no-open`

### Rapor

Bütün bunların Markdown özeti; örneğin bir ödeve eklemek için:

```bash
prompt-coach report --out rapor.md
prompt-coach report --since 7 --out rapor.md            # son 7 gün
prompt-coach report --since 2026-12-01 --out rapor.md   # bu tarihten beri
prompt-coach report --no-cost                           # maliyet bölümü olmadan
```

Rapor prompt metni içermez; yalnızca puanlar, kural adları, tutarlar ve token sayıları.

### Maliyet nasıl hesaplanıyor?

Claude Code her oturumu `~/.claude/projects/` altına kaydeder ve her yanıtın kaç token harcadığını da yazar. prompt-coach bu dosyaları yalnızca okur (alt ajanlar dahil), her yanıtı senin yazdığın prompt'a bağlar ve Claude API liste fiyatlarıyla (`src/pricing.js`) çarpar.

- **Tutar:** Aynı kullanımın API fiyatıyla karşılığı. Abonelikle kullanırken bu parayı ödemezsin; ne kadar kullandığını gösterir.
- **Tahmini tasarruf:** prompt-coach'un gönderilmeden durdurduğu her prompt için, o oturumdaki prompt'ların ortanca (medyan) maliyeti. Temkinli bir tahmindir: uyarı üzerine düzelttiğin prompt'ların kazancı dahil değil.

## Kurallar

| Kural | Ne yakalar | Varsayılan |
|---|---|---|
| `huge-paste` | 200 satırdan ya da 8.000 karakterden uzun yapıştırma | 🛑 durdurur |
| `secrets` | API anahtarı, token, şifre, özel anahtar | 🛑 durdurur |
| `vague-goal` | "düzelt", "çalışmıyor", "fix this" gibi hedefsiz kısa istekler | ⚠️ uyarır |
| `multi-task` | Tek prompt'ta 4 ya da daha fazla ayrı iş | ⚠️ uyarır |
| `no-target` | Var olan kodu değiştirme isteği, ama dosya, fonksiyon ya da hata mesajı yok | ⚠️ uyarır |
| `repeated-lines` | Kendini tekrar eden log satırları | ⚠️ uyarır |
| `bloated-session` | Oturum bağlamı 120 bin token'ı geçti | 💡 bilgi |
| `no-output-spec` | Nasıl bir cevap istediğin belli değil ("sadece diff", "kısa" gibi) | kapalı |

Sohbetin ortasındaki "evet, devam" gibi kısa cevaplara karışmaz: önceki mesajlardan bağlam anlaşılır.

## Ayarlar

Bütün projeler için `~/.prompt-coach.json`, tek bir proje için proje klasöründe `.prompt-coach.json`. Proje dosyası genel dosyanın üstüne yazar.

```json
{
  "mode": "coach",
  "language": "auto",
  "bypassPrefix": ";;",
  "history": "stats",
  "rules": {
    "huge-paste": { "maxLines": 400, "maxChars": 15000 },
    "multi-task": { "minTasks": 5 },
    "no-output-spec": "info",
    "repeated-lines": "off"
  }
}
```

| Ayar | Değerler |
|---|---|
| `mode` | `coach` (varsayılan): 🛑 durdurur, ⚠️ uyarır. `strict`: ⚠️ de durdurur. `quiet`: hiçbir şeyi durdurmaz. |
| `language` | `auto` (prompt'un dili), `tr` ya da `en` |
| `bypassPrefix` | Denetimi atlatan önek. Varsayılan `;;` |
| `history` | `stats` (varsayılan), `full` ya da `off`. Bkz. [Gizlilik](#gizlilik) |
| `rules.<kural>` | `"off"`, `"info"`, `"warn"`, `"block"` ya da eşikleri değiştiren bir nesne |

## Gizlilik

- Hiçbir şey internete gönderilmez. prompt-coach ağ bağlantısı kurmaz; panel yalnızca `127.0.0.1` üzerinden açılır.
- Her denetim `~/.prompt-coach/history.jsonl` dosyasına bir satır olarak yazılır. Varsayılan (`"history": "stats"`) **prompt metnini saklamaz**: yalnızca puan, bulunan kurallar, uzunluk, proje klasörünün adı ve oturum kimliği.
- `"history": "full"` seçersen panelde görmek için prompt'un ilk 160 karakteri de saklanır. Gizli bilgi içeren prompt'larda bu metin yine saklanmaz.
- `"history": "off"` seçersen hiçbir şey kaydedilmez; durum satırı ve panelin puan bölümü boş kalır.
- Paneldeki "En pahalı prompt'lar" listesi, prompt'un ilk cümlesini Claude Code'un kendi kayıtlarından okur ve hiçbir yere yazmaz.
- Geçmişi silmek için `~/.prompt-coach/history.jsonl` dosyasını silmen yeterli.

## Ücret

prompt-coach'un kendisi ücretsizdir ve hiç token harcamaz. Claude Code ise giriş yaptığın hesaba göre ücretlenir:

- **Claude Pro / Max aboneliği:** Kullanım aboneliğin limitinden düşer, ayrıca ödeme çıkmaz. Limit dolarsa yenilenmesini beklersin.
- **Anthropic Console (API) hesabı:** Her token için ödeme yaparsın.

Yanlışlıkla Console hesabıyla girmemek için `~/.claude/settings.json` dosyasına şunu ekle; Claude Code giriş ekranında yalnızca abonelik girişini sunar:

```json
"forceLoginMethod": "claudeai"
```

## Sorun giderme

**`prompt-coach: command not found`**
npm'in global klasörü `PATH`'te değil. `npm config get prefix` komutunun verdiği klasörün içindeki `bin` klasörünü `PATH`'e ekle ya da komutu tam yoluyla çalıştır: `node /klasör/prompt-coach/bin/prompt-coach.js`.

**`npm install -g .` izin hatası veriyor (`EACCES`)**
`sudo` kullanma. npm'in global klasörünü kendi ev klasörüne al:

```bash
npm config set prefix ~/.npm-global
```

Sonra `~/.npm-global/bin` klasörünü `PATH`'e ekle (örneğin `~/.zshrc` dosyasına `export PATH="$HOME/.npm-global/bin:$PATH"`) ve yeni bir terminal aç.

**Claude Code'da uyarı çıkmıyor**
- Claude Code'u tamamen kapatıp yeniden açtın mı?
- Claude Code'da `/hooks` yaz; `UserPromptSubmit` altında `prompt-coach` görünmeli.
- `prompt-coach "kodu düzelt"` terminalde çalışıyor mu?
- prompt-coach klasörünü taşıdıysan ya da sildiysen yeni yerinde 2. ve 3. adımı tekrarla.

**Durum satırı görünmüyor**
Kendi durum satırın varsa prompt-coach ona dokunmaz; kurulum çıktısında bunu söyler ve kullanman gereken komutu yazar. `~/.claude/settings.json` içindeki `statusLine` ayarını o komutla değiştir.

**Panel açılmıyor: port kullanımda**
prompt-coach sıradaki boş portu kendisi dener ve adresini terminale yazar. İstersen `--port 5000` ile başka bir port seç.

**Panelde maliyet görünmüyor**
Maliyet Claude Code'un `~/.claude/projects/` kayıtlarından gelir. Seçili tarih aralığında Claude Code ile çalışmadıysan bölüm boş görünür; "Tümü"nü seç.

## Kaldırma

```bash
prompt-coach uninstall claude-code     # kancayı ve durum satırını kaldırır
npm uninstall -g prompt-coach          # komutu kaldırır
```

Geçmişi de silmek istersen `~/.prompt-coach` klasörünü sil.

## Geliştirme

```bash
npm test
```

```
bin/prompt-coach.js        komut satırı
src/index.js               analyze(), ayarlar, çıktı biçimi
src/rules.js               kurallar
src/text.js                dil tespiti ve metin yardımcıları
src/adapters/claude-code.js  Claude Code kancası, durum satırı, kurulum
src/history.js             denetim geçmişi
src/usage.js               Claude Code kayıtlarından token kullanımı
src/pricing.js             model fiyatları
src/monitor.js, monitor.html  web paneli
src/report.js              Markdown rapor
test/                      testler
```

Testler iyi ve kötü prompt örnekleriyle hem yakalamayı hem de yanlış alarm üretmemeyi kontrol eder. Yeni bir kural eklerken iki listeye de örnek ekle. Model fiyatları değişirse `src/pricing.js` dosyasını güncelle.

Kütüphane olarak da kullanılabilir:

```js
import { analyze, formatReport } from 'prompt-coach';

const report = analyze('kodu düzelt');
console.log(report.score, report.findings.map((f) => f.id));
console.log(formatReport(report));
```

---

## English

**prompt-coach** is a local, zero-token prompt linter for Claude Code. It checks each prompt before it is sent and catches vague requests, huge pastes, leaked secrets, multi-task prompts and bloated sessions. It also shows your token usage and cost. Turkish and English.

**Requirements:** Node.js 18+, Claude Code, a Claude Pro or Max subscription.

```bash
git clone https://github.com/cagataykayakiran/prompt-coach.git && cd prompt-coach   # keep this folder; the install links to it
npm install -g .
prompt-coach install claude-code    # adds a UserPromptSubmit hook and a status line to ~/.claude/settings.json
# restart Claude Code, then type "fix this" to see a warning

prompt-coach monitor                # local dashboard at http://127.0.0.1:4777: token cost, savings, prompt scores
prompt-coach report --out report.md # Markdown summary, no prompt text
prompt-coach uninstall claude-code  # remove the hook and status line
```

- Prefix a prompt with `;;` to skip the check.
- Every check is logged to `~/.prompt-coach/history.jsonl`. By default no prompt text is stored, only scores and rule ids. Set `"history": "full"` to keep the first 160 characters (never for prompts containing secrets) or `"off"` to disable logging.
- Token cost is read from Claude Code's own session logs (`~/.claude/projects/`) and priced at Claude API list prices. On a subscription you don't pay it; it shows what you used. Estimated savings = prompts stopped before sending × the session's median cost per prompt.
- Nothing is sent over the network; the dashboard listens on `127.0.0.1` only.
- Configure it with `~/.prompt-coach.json` or a project-level `.prompt-coach.json` (see [Ayarlar](#ayarlar)).

## Lisans

MIT
