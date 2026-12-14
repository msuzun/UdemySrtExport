// Klasik içerik betiği. Yalnızca eklentinin ISOLATED dünyasında yüklenir.
(() => {
  "use strict";

  const entities = {
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'",
    nbsp: "\u00a0", lrm: "\u200e", rlm: "\u200f",
  };

  function decodeEntity(match, name) {
    if (name[0] !== "#") return Object.hasOwn(entities, name) ? entities[name] : match;
    const hex = name[1] === "x" || name[1] === "X";
    const code = hex ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    if (code < 1 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return "\ufffd";
    return String.fromCodePoint(code);
  }

  function cleanText(text) {
    // HTML'yi DOM'a ekleme. &lt; gibi kaçışları etiketleri ayıkladıktan sonra çöz.
    return text
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/?[a-z][^<>\n]*>|<\d[\d:.]*>|<!--[^<>]*-->/gi, "")
      .replace(/&([a-z]+|#\d+|#x[\da-f]+);/gi, decodeEntity)
      .split("\n")
      .map(line => line.trim())
      .filter(Boolean)
      .join("\n");
  }

  // WebVTT'de saat alanı isteğe bağlıdır. Önce tam milisaniyeyi hesapla.
  function parseSeconds(value) {
    const match = /^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)\.(\d{3})$/.exec(value);
    if (!match) return NaN;
    const [, hours = "0", minutes, seconds, millis] = match;
    const total = Number(hours) * 3600000 + Number(minutes) * 60000
      + Number(seconds) * 1000 + Number(millis);
    return Number.isSafeInteger(total) ? total / 1000 : NaN;
  }

  function parseVTT(vttText) {
    if (typeof vttText !== "string") return [];
    const source = vttText.trim().replace(/\r\n?/g, "\n");
    if (!/^WEBVTT(?:[ \t\n]|$)/.test(source)) return [];

    const cues = [];
    const body = source.replace(/^[^\n]*\n?/, "");
    for (const block of body.split(/\n[ \t]*\n+/)) {
      const lines = block.trim().split("\n");
      if (/^(?:NOTE(?:[ \t]|$)|STYLE$|REGION$)/.test(lines[0].trim())) continue;

      // Zaman satırından önce bir kimlik, bitiş zamanından sonra ayarlar olabilir.
      const index = lines[0].includes("-->") ? 0 : 1;
      const timing = /^(\S+)[ \t]+-->[ \t]+(\S+)/.exec(lines[index]?.trim() ?? "");
      if (!timing) continue;
      const start = parseSeconds(timing[1]);
      const end = parseSeconds(timing[2]);
      if (!(end > start)) continue;

      const text = cleanText(lines.slice(index + 1).join("\n"));
      if (!text) continue;
      const id = index === 1 ? lines[0].trim() : String(cues.length + 1);
      cues.push({ id, start, end, text });
    }
    return cues;
  }

  function srtTimestamp(milliseconds) {
    const pad = (value, width = 2) => String(value).padStart(width, "0");
    const hours = Math.floor(milliseconds / 3600000);
    const minutes = Math.floor(milliseconds / 60000) % 60;
    const seconds = Math.floor(milliseconds / 1000) % 60;
    return pad(hours) + ":" + pad(minutes) + ":" + pad(seconds) + "," + pad(milliseconds % 1000, 3);
  }

  function convertToSRT(cues) {
    if (!Array.isArray(cues)) return "";
    const blocks = [];
    for (const cue of cues) {
      if (!Number.isFinite(cue?.start) || !Number.isFinite(cue.end) || typeof cue.text !== "string") continue;
      // Önce yuvarla ki 59,9999 saniye bir sonraki dakikaya taşınsın.
      const start = Math.round(cue.start * 1000);
      const end = Math.round(cue.end * 1000);
      const text = cue.text.trim().replace(/\r\n?|\n/g, "\r\n");
      if (start < 0 || end <= start || !text) continue;
      const timing = srtTimestamp(start) + " --> " + srtTimestamp(end);
      blocks.push([blocks.length + 1, timing, text, "", ""].join("\r\n"));
    }
    return blocks.join("");
  }

  globalThis.UdemyVttParser = Object.freeze({ parseVTT, convertToSRT });
})();
