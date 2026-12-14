// ISOLATED dünyasında çalışır. İndirme için ağ isteği veya ek izin gerekmez.
(() => {
  "use strict";

  // İki dilin zaman sınırlarını birlikte tara. Aynı dilde çakışma varsa
  // oynatıcıdaki gibi, en son başlayan ve hâlâ etkin olan kayıt gösterilir.
  function mergeCues(primary, secondary) {
    const events = [];
    const active = [[], []];
    for (const [index, cues] of [primary, secondary].entries()) {
      for (const cue of cues) {
        events.push({ time: cue.start, index, cue }, { time: cue.end });
      }
    }
    events.sort((a, b) => a.time - b.time);

    const merged = [];
    for (let i = 0; i + 1 < events.length; i++) {
      const { time: start, index, cue } = events[i];
      const end = events[i + 1].time;
      if (cue) active[index].push(cue);
      if (start === end) continue;

      // Her kayıt yığına bir kez girer ve en fazla bir kez çıkar.
      const text = active.map(stack => {
        while (stack.at(-1)?.end <= start) stack.pop();
        return stack.at(-1)?.text;
      }).filter(Boolean).join("\n");
      if (!text) continue;

      const previous = merged.at(-1);
      if (previous?.end === start && previous.text === text) previous.end = end;
      else merged.push({ id: String(merged.length + 1), start, end, text });
    }
    return merged;
  }

  function lectureTitle() {
    // SPA geçişlerinden sonra güncel başlığı indirme anında bul.
    const id = location.pathname.match(/\/lecture\/(\d+)/)?.[1];
    const title = ':is([data-purpose="item-title"], [data-purpose="lecture-title"])';
    const active = ':is([aria-current]:not([aria-current="false"]), [class*="--is-current"], '
      + '[class*="--is-active"], [data-purpose="active-lecture"], [data-active="true"])';
    const selectors = [
      id && '[data-purpose="curriculum-item-' + id + '"] ' + title,
      id && 'a[href$="/lecture/' + id + '"] ' + title,
      active + title,
      active + " " + title,
      '[data-purpose="lecture-title"]',
      '[data-purpose="lecture-heading"]',
      "main h1",
      "h1",
    ];
    for (const selector of selectors) {
      const node = selector && document.querySelector(selector);
      const text = (node?.innerText || node?.textContent)?.trim();
      if (text) return text;
    }
    return document.title.replace(/\s*[-–|]?\s*Udemy\s*$/i, "").trim() || (id ? "Ders_" + id : "Ders");
  }

  function fileName(title, languageCodes) {
    const codes = languageCodes.map(code => /^[a-z]{2,3}(?:[-_][a-z\d]{2,4}){0,2}$/i.test(code)
      ? code.replaceAll("-", "_") : "unknown");
    const base = codes.map(code => code.split("_")[0].toLowerCase());
    const suffix = (base[0] === base[1] ? codes : base).join("_");
    // Nokta, ayırıcı ve kontrol karakterlerini temizle. UTF-8 dosya adı için de yer bırak.
    const clean = title.normalize("NFKC").replace(/[^\p{L}\p{N}\p{M}]+/gu, "_").replace(/^_+/, "");
    const bytes = new TextEncoder().encode(clean).subarray(0, 200);
    const stem = new TextDecoder().decode(bytes).replace(/[_\ufffd]+$/, "") || "Ders";
    return stem + "_" + suffix + ".srt";
  }

  function download(tracks) {
    if (!tracks.length || tracks.length > 2 || tracks.some(track => !track?.cues?.length)) {
      throw new Error("Önce Udemy’nin CC menüsünden gerekli dilleri seçin.");
    }
    const cues = tracks.length === 2 ? mergeCues(tracks[0].cues, tracks[1].cues) : tracks[0].cues;
    const srt = globalThis.UdemyVttParser.convertToSRT(cues);
    if (!srt) throw new Error("İndirilecek geçerli bir altyazı yok.");

    const name = fileName(lectureTitle(), tracks.map(track => track.lang));
    const link = document.createElement("a");
    const url = URL.createObjectURL(new Blob([srt], { type: "application/x-subrip;charset=utf-8" }));
    try {
      link.href = url;
      link.download = name;
      link.hidden = true;
      document.body.append(link);
      link.click();
      return name;
    } finally {
      link.remove();
      // Chrome indirmeyi başlatana kadar Blob adresini geçerli tut.
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  globalThis.UdemySrtExporter = Object.freeze({ mergeCues, fileName, download });
})();
