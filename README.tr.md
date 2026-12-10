# Staleness Explorer

*When to Pay the Ransom?* makalesindeki risk-neutral ve risk-averse kuralları için yedek yaşının, fidyenin ve kurtarma parametrelerinin kararı nasıl değiştirdiğini gösteren uygulama.

[English setup](README.md)

## Windows’ta başlatma

1. npm ile birlikte gelen [Node.js](https://nodejs.org/en/download) 22.12 veya üzerini kur.
2. GitHub’da **Code → Download ZIP** ile depoyu indir ve ZIP’i çıkar.
3. Çıkardığın klasörde `start.cmd` dosyasına çift tıkla. Uygulama [localhost:4173](http://127.0.0.1:4173) adresinde açılır.

İlk açılışta bağımlılıklar indirilir ve uygulama derlenir. Sonraki açılışlarda mevcut derleme kullanılır. Uygulamayı kapatmak için terminalde **Ctrl+C** tuşlarına bas.

PowerShell’den başlatmak için proje klasöründe şu komutları çalıştır:

```powershell
npm.cmd ci
npm.cmd start
```

macOS veya Linux’ta `npm ci` ve `npm start` komutlarını çalıştırıp tarayıcıda [localhost:4173](http://127.0.0.1:4173) adresini aç.

## İlk örnek

Varsayılan risk-neutral grafikte yatay eksen `q`, dikey eksen `p_d`, hedef yaş `τ₀ = 0.12`. Eğri `(0.80, 0.80)` noktasından geçer. Farklı girdiler için **Fixed parameters** bölümünü aç ve **Add scenario** ile yeni bir senaryo ekle.

## Doğrulama

```powershell
npm.cmd test
npm.cmd run build
```

Tarayıcı testleri için önce `npx.cmd playwright install chromium`, ardından `npm.cmd run test:ui` çalıştır. PDF’yi kontrol etmek istersen `reference/main.pdf` konumuna koy veya `SOURCE_PDF` ortam değişkeninde yolunu ver. PDF olmadan uygulamayı kullanabilirsin. `audit:math` için isteğe bağlı PDF yolu `PDF_PATH` değişkeninden okunur.


## Bilimsel girdiler ve birimler


| Sembol | Anlam | Varsayılan | Makaledeki alan | Başlangıç penceresi |
|---|---|---:|---|---|
| `p_d` | Şifre çözme olasılığı | 0.8 | [0, 1] | [0, 1] |
| `q` | Restorasyonun tamamlanma olasılığı | 0.8 | [0, 1] | [0, 1] |
| `α` | Geri kazanılamayan snapshot değeri oranı | 0.1 | [0, 1] | [0, 1] |
| `R` | Fidye talebi (m.u.) | 0.35 | (0, ∞) | [0.001, 2] |
| `ℓ_pay` | Ödemenin ek maliyeti (m.u.) | 0.05 | [0, ∞) | [0, 2] |
| `C_op` | Restorasyon gideri (m.u.) | 0.1 | [0, ∞) | [0, 2] |
| `B = V(b(t_a))` | Son snapshot’ın ekonomik değeri (m.u.) | 1 | [0, ∞) | [0, 5] |
| `S` | Birikim hızı ölçeği (m.u./t.u.) | 1 | (0, ∞) | [0.001, 5] |
| `T_b` | Yedekleme aralığı (t.u.) | 1 | (0, ∞) | [0.001, 5] |
| `μ` | Birikim hızı üssü | 0 | [0, ∞) | [0, 5] |
| `λ` | Risk parametresi | 1 | (0, ∞) · risk-averse | [0.001, 5] |
| `τ₀` | Hedef normalize yaş | 0.12 | [0, 1) | — |

`m.u.` para birimini, `t.u.` zaman birimini gösterir. Makaledeki Şekil 1, dokuz sabit değeri ve `μ=0` durumunda `τ₀=0.12` risk-neutral eşiğini verir. `λ=1`, risk-averse kuralı için örnek bir başlangıç değeridir. `Reset inputs` bu girdileri geri yükler.

`B` bağımsız bir girdidir. `S` veya `T_b` değişince otomatik yeniden hesaplanmaz. `Range` kaydırıcının başlangıç penceresini düzenler. Sayı alanına model alanındaki herhangi bir sonlu değer yazılabilir. Teorem 4’teki `p_d ≤ λ²/(4+λ²)` koşulu, risk-averse mağdurun tüm yaşlarda restorasyonu seçtiği durumu belirler.

## Uygulama davranışı

- X/Y eksenleri 11 bağımsız parametreden seçilir; aynı parametre iki eksende olamaz. Eksen parametreleri kilitlenir, eksen min/max ayrıca düzenlenir.
- Birden çok `τ₀`, iki risk modeli ve farklı sabitlerle sınırsız sayıda senaryo eklenebilir. `Add scenario` yeni bir senaryo ekler. `Update S…` seçili senaryoyu günceller. Sabit değerleri değiştirmek için `Fixed parameters` bölümünü aç.
- Overlay yalnızca aynı sıralı X/Y çiftini paylaşan senaryolarda kullanılır. Farklı çiftler yan yana panellerde gösterilir; ters X/Y sessizce transpoze edilmez.
- Farklı eksen pencereleri overlay’de birleşik görünümde çizilir; her eğri kendi saklanan penceresinde kalır, fiziksel anlamı değiştirilmez.
- Çizgiler analitik çözücüyle üretilir: bir eksen boyunca örnekleme yapılır, diğer eksen `F(τ₀)=0` denkleminden kapalı formda çözülür. İki boyutlu grid/contour araması yoktur.
- Masaüstü görünümünde grafik, ayarlar ve üç denklem tek ekrana sığar. Dar ekranlarda denklemlere bağlantıyla gidilebilir.
- λ risk-neutral katmanda kullanılmaz. λ ekseni seçilse bile RN eğrisi λ’dan bağımsızdır ve legend’de `λ-independent` olarak işaretlenir.

## Sayısal doğrulama

- Bağımsız referans hesaplayıcı, Eq. (6) ve (8)’deki iki sonuçlu dağılımlardan beklenen değer ve standart sapmaları yeniden kurar; grafik çözücüsünü çağırmaz.
- 55 sırasız çift ve 110 X/Y sıralaması, iki model için 220 kapsam vakası; her vakada eşitlikten pozitif `R` üretilerek bilinen bir iç noktadan geçen eğri kontrol edilir.
- Normal ölçekli bağımsız maliyet karşılaştırmalarında hedef `1e-9` veya daha iyidir; kaydedilen en büyük hata `audit/.../verification/independent-crosscheck.json` içindedir.
- Kapsam matrisi, karar sınırları, boş/tam alan/teğet/çok köklü durumlar ve UI test kanıtları audit arşivindedir.
- `verification/independent-points.jsonl.gz` iki kapsam grubundaki her çizim noktasının bağımsız artık hatasını ve dal bilgisini içerir. `layerId` ilgili satırı `coverage-matrix.json` veya `registered-scenarios.json` dosyasına bağlar.
- v3 vakalarını üretmek için `npx vite-node scripts/reproduce-fix-review-v3.ts` çalıştırın. Teslim paketindeki `fix-review-v3-before.json` önceki sürümün ölçümlerini içerir. `npx vite-node scripts/reproduce-fix-review-v2.ts` A–E vakalarını yeniden çalıştırır.

## Teknoloji

TypeScript, React, Vite, yerel KaTeX, özel SVG 2B çizim katmanı, Web Worker çözücü, Vitest ve Playwright. Sürümler `package.json` / `package-lock.json` ve audit `REVIEW.md` içinde kayıtlıdır.

## Sınırlamalar

- Uygulama, makaledeki normalize örnek ölçeklerini kullanır; saha ölçümü veya olasılık iddiası değildir.
- Seçilen eksen penceresi sonludur; pencere dışında kalan eşitlik “empty” olarak raporlanır, görünür kılmak için kırpılmaz.
- Sonlu testler “sıfır hata kanıtı” değildir. Test kapsamı ve varsa atlanan/çalıştırılamayan kontroller audit raporunda açıkça listelenir.
- Orijinal PDF arşive konmaz; yalnızca SHA-256 ve sürüm bilgisi kaydedilir.
