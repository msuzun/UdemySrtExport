# Udemy Dual Subtitles & SRT Exporter

Udemy derslerinde iki altyazıyı birlikte gösterir, cümle tekrarı sağlar ve tek ya da çift dilli SRT indirir. Derleme gerekmez.

## Kurulum

1. Chrome'da `chrome://extensions` sayfasını açıp **Geliştirici modu** seçeneğini etkinleştirin.
2. **Paketlenmemiş öğe yükle** ile `manifest.json` dosyasının bulunduğu klasörü seçin. Önceki sürüm yüklüyse eklenti kartında **Yeniden yükle** düğmesine basın.
3. Udemy sekmesini yenileyin. Derste **CC** menüsünden istediğiniz iki dili sırayla birer kez seçin.

## Altyazı ve indirme

Sağ üstteki **EN / TR** menüsünden dilleri, yazı boyutunu ve Udemy'nin kendi altyazısını gizleme seçeneğini ayarlayın. Üst satırda varsayılan olarak İngilizce veya ders dili, altta Türkçe gösterilir. Tercihler bu tarayıcıda saklanır. Ders değiştiğinde altyazı belleği temizlenir.

**SRT İndir** bölümündeki dil kodları ayrı dosyalar indirir. **Çift** iki dili, farklı başlangıç ve bitiş zamanlarını koruyarak tek dosyada birleştirir. Örnek dosya adı `01_Introduction_to_Architecture_en_tr.srt`.

Bir düğme pasifse ilgili dil henüz yakalanmamıştır. CC menüsünde başka bir dile geçip istediğiniz dili yeniden seçin. Eklenti yalnızca oynatıcının `fetch` veya XHR ile yüklediği `.vtt` dosyalarını görür.

## Çalışma modu

| Kontrol | Davranış |
| --- | --- |
| **A** veya **←** | Etkin cümleyi baştan oynatır. Cümle yoksa sol ok normal çalışır. |
| **S** | Çift altyazıyı kapatır veya açar. |
| **Cümle sonunda duraklat** | Her birincil altyazı bloğunun sonunda durur. Birincil dil yüklenmemişse ikinci dili izler. Varsayılan olarak kapalıdır. |
| **Üst satırdaki kelimeye tıklama** | Videoyu duraklatır ve kelimeyi gösterir. Aynı kelimeye tekrar tıklayın veya fareyi satırdan çıkarın. Video önceden oynuyorsa devam eder. |

Kısayollar yazı alanlarında çalışmaz. Udemy oynatıcısı tam ekrandayken panel kullanılabilir. Yalnızca video öğesi tam ekrandayken Chrome etkileşimi videoyla sınırlar. Bu durumda altyazılar görünür kalır, menü ve kelime tıklamaları için tam ekrandan çıkın.

## Testler

Node.js 22 ile `node --test` çalıştırın. Çevrimdışı tarayıcı testi için Playwright ve Chromium kurulu ortamda `node tests/player-smoke.cjs` kullanın. Gerekirse `PLAYWRIGHT_DIR` ortam değişkenini Playwright'ın Node paket dizinine ayarlayın.
