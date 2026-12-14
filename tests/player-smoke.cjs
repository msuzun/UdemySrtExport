// PLAYWRIGHT_DIR isteğe bağlı olarak yerel Playwright paketinin yolunu gösterir.
// Çalıştırmak için node tests/player-smoke.cjs
const assert = require("node:assert/strict");
const { text } = require("node:stream/consumers");
const { chromium } = require(process.env.PLAYWRIGHT_DIR || "playwright");

const fixture = `<!doctype html><meta charset="utf-8">
  <button id="container-full" onclick="document.querySelector('#player').requestFullscreen()">Oynatıcı</button>
  <button id="video-full" onclick="document.querySelector('video').requestFullscreen()">Video</button>
  <span id="outside" data-purpose="captions-cue-text">Oynatıcı dışında</span>
  <h1 data-purpose="lecture-title">01. Introduction to Architecture</h1>
  <input id="note"><div id="editor" contenteditable="true">Notlar</div>
  <main></main>`;
const tracks = {
  en_US: "00:01.000 --> 00:02.000\nHello\n\n00:02.000 --> 00:03.000\nWorld",
  tr_TR: "00:01.500 --> 00:02.500\nMerhaba\n\n00:02.500 --> 00:03.000\nDünya",
  de_DE: "00:01.000 --> 00:03.000\nHallo",
};

async function run() {
  const dir = process.cwd();
  const context = await chromium.launchPersistentContext("", {
    headless: true, channel: "chromium", acceptDownloads: true,
    args: ["--disable-background-networking", "--disable-extensions-except=" + dir, "--load-extension=" + dir],
  });

  try {
    // Tüm yanıtlar bellekten gelir. Gerçek bir kurs veya tarayıcı profili kullanılmaz.
    await context.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== "https://www.udemy.com") return route.abort();
      if (url.pathname.startsWith("/course/")) return route.fulfill({ contentType: "text/html", body: fixture });
      const content = tracks[url.pathname.slice(1, -4)];
      if (!content) return route.abort();
      return route.fulfill({ contentType: "text/vtt", body: "WEBVTT\n\n" + content });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const menu = page.locator(".uds-menu-button");
    const toggle = page.locator(".uds-toggle");
    const primary = page.locator(".uds-primary-select");
    const secondary = page.locator(".uds-secondary-select");
    const downloadButton = kind => page.locator(".uds-download-" + kind);
    async function verifyDownload(kind, languages, expected) {
      if (!await toggle.isVisible()) await menu.click();
      const [download] = await Promise.all([page.waitForEvent("download"), downloadButton(kind).click()]);
      assert.equal(download.suggestedFilename(), "01_Introduction_to_Architecture_" + languages + ".srt");
      const body = await text(await download.createReadStream());
      assert.equal(body.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n").trim(), expected);
    }
    const capture = lang => page.evaluate(code => fetch("/" + code + ".vtt").then(r => r.text()), lang);
    const seek = time => page.evaluate(t => {
      const video = document.querySelector("video");
      video.currentTime = t;
      video.dispatchEvent(new Event("timeupdate"));
    }, time);
    const captions = (first, second) => page.waitForFunction(expected =>
      [".uds-primary", ".uds-secondary"].every((selector, index) => {
        const node = document.querySelector(selector);
        return node && (node.checkVisibility({ visibilityProperty: true, opacityProperty: true })
          ? node.textContent : "") === expected[index];
      }), [first, second]);
    const nativeVisible = visible => page.waitForFunction(expected => {
      const shown = id => document.querySelector(id).checkVisibility({ visibilityProperty: true, opacityProperty: true });
      return shown("#native") === expected && shown("#outside");
    }, visible);
    const fontSize = () => page.locator(".uds-primary").evaluate(el => parseFloat(getComputedStyle(el).fontSize));

    async function mount() {
      await page.evaluate(() => {
        document.querySelector("main").innerHTML = `
          <div id="player" data-purpose="video-player" style="position:relative;width:800px;height:450px">
            <video width="800" height="450"></video>
            <span id="native" data-purpose="captions-cue-text">Udemy</span>
          </div>`;
      });
      await page.locator("#player #udemy-dual-sub-overlay .uds-menu-button").waitFor();
      assert.equal(await page.locator("#udemy-dual-sub-overlay").count(), 1);
      await seek(1);
    }

    await page.goto("https://www.udemy.com/course/demo/learn/lecture/1");
    await mount();
    await nativeVisible(true);
    await page.locator(".uds-notice").filter({ hasText: "CC menüsünden dili bir kez seçin" }).waitFor();
    await menu.click();
    for (const kind of ["primary", "secondary", "dual"]) assert.ok(await downloadButton(kind).isDisabled());
    await capture("en_US");
    await captions("Hello", "");
    await nativeVisible(false);
    assert.ok(await downloadButton("primary").isEnabled());
    assert.ok(await downloadButton("secondary").isDisabled());
    assert.ok(await downloadButton("dual").isDisabled());
    await page.locator(".uds-hint").waitFor();
    assert.ok((await page.locator(".uds-hint").innerText()).trim());
    await capture("tr_TR");
    await seek(1.5);
    await captions("Hello", "Merhaba");
    await page.locator(".uds-hint").waitFor({ state: "hidden" });
    await verifyDownload("primary", "en", "1\n00:00:01,000 --> 00:00:02,000\nHello\n\n2\n00:00:02,000 --> 00:00:03,000\nWorld");
    await verifyDownload("secondary", "tr", "1\n00:00:01,500 --> 00:00:02,500\nMerhaba\n\n2\n00:00:02,500 --> 00:00:03,000\nDünya");
    await verifyDownload("dual", "en_tr", [
      "1\n00:00:01,000 --> 00:00:01,500\nHello",
      "2\n00:00:01,500 --> 00:00:02,000\nHello\nMerhaba",
      "3\n00:00:02,000 --> 00:00:02,500\nWorld\nMerhaba",
      "4\n00:00:02,500 --> 00:00:03,000\nWorld\nDünya",
    ].join("\n\n"));
    console.log("✓ Üç SRT dosyasının adı, UTF-8 metni ve zaman aralıkları");
    if (!await toggle.isVisible()) await menu.click();
    await page.locator(".uds-hide-native").uncheck();
    await nativeVisible(true);
    await page.locator(".uds-hide-native").check();
    await nativeVisible(false);
    assert.equal(await page.evaluate(() => {
      const observer = new MutationObserver(() => {});
      for (const box of document.querySelectorAll(".uds-primary, .uds-secondary")) {
        observer.observe(box, { subtree: true, childList: true, characterData: true });
      }
      document.querySelector("video").dispatchEvent(new Event("timeupdate"));
      return observer.takeRecords().length;
    }), 0);
    for (const [time, first, second] of [[2, "World", "Merhaba"], [2.5, "World", "Dünya"], [3, "", ""], [1.5, "Hello", "Merhaba"]]) {
      await seek(time);
      await captions(first, second);
    }
    console.log("✓ Gecikmeli video, dil ipucu, zaman sınırları, geri sarma ve değişmeyen metin");

    await menu.click();
    await page.locator(".uds-primary .uds-word").first().click();
    await page.locator(".uds-word-tip").waitFor();
    assert.equal(await page.locator(".uds-primary").textContent(), "Hello");
    await page.mouse.move(0, 0);
    await page.locator(".uds-word-tip").waitFor({ state: "hidden" });
    await seek(2.5);
    for (const editor of ["#note", "#editor"]) {
      await page.focus(editor);
      for (const key of ["a", "ArrowLeft", "s"]) await page.keyboard.press(key);
      assert.equal(await page.locator("video").evaluate(v => v.currentTime), 2.5);
      await captions("World", "Dünya");
    }
    await page.evaluate(() => document.activeElement.blur());
    for (const key of ["a", "ArrowLeft"]) {
      await seek(2.5);
      await page.keyboard.press(key);
      assert.equal(await page.locator("video").evaluate(v => v.currentTime), 2);
    }
    await seek(2.5);
    await page.keyboard.press("s");
    await captions("", "");
    await page.keyboard.press("s");
    await captions("World", "Dünya");
    await seek(1.5);
    await menu.click();
    console.log("✓ Kelime ipucu, A / sol ok ve S kısayolları, düzenleme alanları");

    const before = await fontSize();
    await page.locator(".uds-decrease").click();
    assert.ok((await fontSize()) < before);
    await page.locator(".uds-increase").click();
    await page.locator(".uds-increase").click();
    await capture("de_DE");
    await secondary.selectOption("de_DE");
    await primary.selectOption("tr_TR");
    await captions("Merhaba", "Hallo");
    const enlarged = await fontSize();
    assert.ok(enlarged > before);
    await toggle.click();
    await captions("", "");
    await nativeVisible(true);
    await page.reload();
    await mount();
    for (const code of Object.keys(tracks)) await capture(code);
    await menu.click();
    await page.locator('.uds-toggle[aria-pressed="false"]').waitFor();
    await toggle.click();
    await seek(1.5);
    await captions("Merhaba", "Hallo");
    assert.equal(await fontSize(), enlarged);
    if (await toggle.isVisible()) await menu.click();
    assert.ok(await page.locator(".uds-secondary").evaluate(caption => {
      const box = caption.getBoundingClientRect();
      return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === document.querySelector("video");
    }));
    console.log("✓ Yerel altyazı kapsamı, aç/kapat, yazı boyutu ve kayıtlı dil tercihleri");

    // Video tek başına tam ekrandayken Chromium dışarıdaki düğmelere tıklamayı engeller.
    for (const [button, selector] of [["#container-full", "#player"], ["#video-full", "video"]]) {
      await page.click(button);
      await page.waitForFunction(s => document.fullscreenElement === document.querySelector(s), selector);
      await captions("Merhaba", "Hallo");
      if (selector === "#player") {
        await menu.click();
        await toggle.waitFor();
        await menu.click();
      } else {
        await page.locator("#udemy-dual-sub-overlay:popover-open").waitFor();
        await page.waitForFunction(() => [".uds-primary", ".uds-secondary"].every(selector => {
          const box = document.querySelector(selector).getBoundingClientRect();
          return Math.abs(box.left + box.width / 2 - innerWidth / 2) < 10
            && box.top > innerHeight / 2 && box.bottom <= innerHeight;
        }));
      }
      await page.evaluate(() => document.exitFullscreen());
      await menu.click({ trial: true });
    }
    console.log("✓ Oynatıcı ve doğrudan video tam ekranı");

    await mount();
    await seek(1.5);
    await captions("Merhaba", "Hallo");
    await page.evaluate(() => history.pushState(null, "", "/course/demo/learn/lecture/2"));
    await captions("", "");
    await nativeVisible(true);
    await capture("de_DE");
    await captions("", "Hallo");
    await capture("tr_TR");
    await captions("Merhaba", "Hallo");
    console.log("✓ SPA video değişimi, ders temizliği ve yeniden yakalama");

    // Gerçek medya saati ve tarayıcının ürettiği timeupdate olaylarıyla oynatma.
    const playStream = () => page.evaluate(async () => {
      const video = document.querySelector("video");
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      const stream = canvas.captureStream(15);
      const timer = setInterval(() => ctx.fillRect(0, 0, 1, 1), 60);
      video.muted = true;
      video.srcObject = stream;
      video.addEventListener("pause", () => {
        video.dataset.pausedAt = video.currentTime;
      }, { once: true });
      video.addEventListener("emptied", () => {
        clearInterval(timer);
        stream.getTracks().forEach(track => track.stop());
      }, { once: true });
      await video.play();
    });
    await mount();
    await playStream();
    await captions("Merhaba", "Hallo");
    await captions("Dünya", "Hallo");
    await captions("", "");
    await page.evaluate(() => { document.querySelector("video").srcObject = null; });
    console.log("✓ Canlı medya saati ve otomatik satır değişimi");

    await mount();
    await menu.click();
    const autoPause = page.locator(".uds-auto-pause");
    assert.equal(await autoPause.getAttribute("aria-pressed"), "false");
    await autoPause.click();
    assert.equal(await autoPause.getAttribute("aria-pressed"), "true");
    await menu.click();
    await playStream();
    await captions("Merhaba", "Hallo");
    await page.waitForSelector("video[data-paused-at]");
    const pausedAt = Number(await page.locator("video").getAttribute("data-paused-at"));
    assert.ok(pausedAt >= 2.45 && pausedAt < 3, "Duraklama zamanı " + pausedAt);
    console.log("✓ İlk birincil altyazının sonunda otomatik duraklama");

    // Aynı video üzerinde yeni ders ve yeni kelimeler. Kelimeler arasında geçerken
    // önceki seçimin odağı kaybolsa da medya duraklatılmış kalmalıdır.
    await page.evaluate(() => {
      document.querySelector("video").srcObject = null;
      history.pushState(null, "", "/course/demo/learn/lecture/3");
    });
    tracks.tr_TR = "00:00.000 --> 00:10.000\nYeni bir ders!";
    await capture("tr_TR");
    await playStream();
    await captions("Yeni bir ders!", "");
    const words = page.locator(".uds-word");
    assert.equal(await words.count(), 3);
    await words.first().click();
    await words.nth(1).click();
    assert.equal(await page.locator(".uds-word-tip").textContent(), "bir");
    assert.equal(await page.locator("video").evaluate(v => v.paused), true);
    await words.nth(1).click();
    await page.waitForFunction(() => !document.querySelector("video").paused);
    await words.last().click();
    await page.mouse.move(0, 0);
    await page.waitForFunction(() => !document.querySelector("video").paused);
    await page.evaluate(() => { document.querySelector("video").srcObject = null; });
    assert.deepEqual(errors, []);
    console.log("✓ Oynatma sırasında kelime seçme, değiştirme ve devam etme");
  } finally {
    await context.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
