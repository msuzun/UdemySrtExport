// MAIN dünyası. Yalnızca oynatıcının zaten yaptığı istekleri gözlemle.
(() => {
  "use strict";

  const originalFetch = window.fetch;
  const { open, send } = XMLHttpRequest.prototype;
  const requests = new WeakMap();
  const earlyCaptures = new Map();
  let ready = false;
  let lastPostedLesson;

  // URL, Request ve göreli dosya yollarını aynı biçime getir.
  function vttUrl(input) {
    try {
      const value = typeof input === "string" ? input : input?.url ?? input?.href;
      return typeof value === "string" && /\.vtt/i.test(value)
        ? new URL(value, document.baseURI) : null;
    } catch {
      return null;
    }
  }

  function normalizeLanguage(value) {
    if (!value) return null;
    const match = /^([a-z]{2,3})(?:[-_]([a-z]{4}))?(?:[-_]([a-z]{2}|\d{3}))?$/i.exec(value.trim());
    if (!match) return null;
    const [, language, script, region] = match;
    const writingSystem = script && script[0].toUpperCase() + script.slice(1).toLowerCase();
    return [language.toLowerCase(), writingSystem, region?.toUpperCase()].filter(Boolean).join("_");
  }

  function detectLanguage(url, content) {
    for (const [name, value] of url.searchParams) {
      if (/^(?:lang|language|locale|srclang|language[_-]?code|lang[_-]?code|cc_lang)$/i.test(name)) {
        const language = normalizeLanguage(value);
        if (language) return language;
      }
    }

    // Önce en_US / tr-TR gibi açık kodlara, sonra başlık ve kısa dosya adlarına bak.
    const path = url.pathname.replace(/\.vtt.*$/i, "");
    const locale = path.match(/(?:^|[/_.-])([a-z]{2}[-_](?:[a-z]{4}[-_])?(?:[a-z]{2}|\d{3}))(?=$|[/_.-])/i);
    const header = content.slice(0, 1024).split(/\r?\n[ \t]*\r?\n/, 1)[0];
    const metadata = header.match(/\b(?:language|lang|locale)\s*[:=]\s*([\w-]+)/i);
    // /cc/fr.vtt gibi yollarda dosya adı, klasör adlarından daha güvenilir.
    const shortCode = path.split(/[/_.-]/).reverse()
      .find(part => /^[a-z]{2}$/i.test(part) && part.toLowerCase() !== "cc");
    return normalizeLanguage(locale?.[1]) || normalizeLanguage(metadata?.[1])
      || normalizeLanguage(shortCode) || "unknown";
  }

  function post(payload) {
    // Aynı pencerenin mesajları sırayla işlenir. Ders değişince ilk VTT'den önce
    // yolunu bildir ki kuyruktaki eski mesajlar yeni derse yazılmasın.
    if (lastPostedLesson !== location.pathname) {
      lastPostedLesson = location.pathname;
      window.postMessage({ type: "UDEMY_VTT_LESSON", path: lastPostedLesson }, location.origin);
    }
    window.postMessage({ type: "UDEMY_VTT_CAPTURED", payload }, location.origin);
  }

  function capture(url, lesson, content) {
    // Önceki dersin gecikmiş yanıtlarını ve hata sayfalarını iletme.
    if (lesson !== location.pathname || !/^\s*WEBVTT(?:\s|$)/.test(content)) return;
    const payload = { url: url.href, lang: detectLanguage(url, content), content };
    if (!ready) earlyCaptures.set(payload.lang, { lesson, payload });
    post(payload);
  }

  // document_idle öncesinde gönderilen mesajları dinleyici kurulunca bir kez tekrarla.
  function onReady(event) {
    if (event.source !== window || event.origin !== location.origin
      || event.data?.type !== "UDEMY_VTT_READY") return;
    window.removeEventListener("message", onReady);
    ready = true;
    lastPostedLesson = undefined;
    for (const { lesson, payload } of earlyCaptures.values()) {
      if (lesson === location.pathname) post(payload);
    }
    earlyCaptures.clear();
  }
  window.addEventListener("message", onReady);

  window.fetch = function fetch(input) {
    const result = originalFetch.apply(this, arguments);
    const url = vttUrl(input);
    if (url) {
      const lesson = location.pathname;
      // Orijinal Promise ve yanıt gövdesi sayfanın kullanımında kalır.
      result.then(async response => {
        if (response.ok) capture(url, lesson, await response.clone().text());
      }).catch(() => {
        // Ağ veya kopya okuma hatası oynatıcının hata akışını değiştirmesin.
      });
    }
    return result;
  };

  XMLHttpRequest.prototype.open = function (method, input) {
    const result = open.apply(this, arguments);
    const url = vttUrl(input);
    if (url) requests.set(this, { url });
    else requests.delete(this);
    return result;
  };

  async function onLoad() {
    const request = requests.get(this);
    if (!request || this.status < 200 || this.status >= 300) return;
    const { url, lesson } = request;
    try {
      let text;
      switch (this.responseType) {
        case "":
        case "text":
          text = this.responseText;
          break;
        case "blob":
          text = await this.response.text();
          break;
        case "arraybuffer":
          text = new TextDecoder().decode(this.response);
          break;
        default:
          return;
      }
      capture(url, lesson, text);
    } catch {
      // Okunamayan bir yanıt, sayfanın kendi XHR dinleyicilerini etkilemesin.
    }
  }

  XMLHttpRequest.prototype.send = function () {
    const request = requests.get(this);
    if (request) {
      request.lesson = location.pathname;
      // Aynı XHR nesnesi tekrar kullanılsa da aynı dinleyici yalnızca bir kez kaydolur.
      this.addEventListener("load", onLoad);
    }
    return send.apply(this, arguments);
  };
})();
