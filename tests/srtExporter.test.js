const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function load(context = {}) {
  const isolated = vm.createContext({ Blob, TextEncoder, TextDecoder, ...context });
  for (const file of ["vttParser.js", "srtExporter.js"]) {
    vm.runInContext(readFileSync(join(__dirname, "..", file), "utf8"), isolated, { filename: file });
  }
  return isolated.UdemySrtExporter;
}

const { mergeCues, fileName } = load();
const cue = (start, end, text) => ({ start, end, text });

test("Farklı zamanlar, tek dilde kalan bölümler ve sessiz aralıklar korunur", () => {
  const primary = [cue(2, 3, "Two"), cue(1, 2, "One")];
  const secondary = [cue(1.25, 2.5, "Bir\nİki"), cue(4, 5, "Son")];
  assert.deepEqual(structuredClone(mergeCues(primary, secondary)), [
    { id: "1", ...cue(1, 1.25, "One") },
    { id: "2", ...cue(1.25, 2, "One\nBir\nİki") },
    { id: "3", ...cue(2, 2.5, "Two\nBir\nİki") },
    { id: "4", ...cue(2.5, 3, "Two") },
    { id: "5", ...cue(4, 5, "Son") },
  ]);
  assert.equal(primary[0].text, "Two");
});

test("İç içe kayıtlar bitince öncekine dönülür, aynı metinli bitişik aralıklar birleşir", () => {
  const en = [cue(0, 5, "A"), cue(1, 4, "B"), cue(2, 3, "C")];
  const tr = [cue(0, 2.5, "Tek"), cue(2.5, 5, "Tek")];
  const result = structuredClone(mergeCues(en, tr));
  assert.deepEqual(result.map(c => [c.start, c.end, c.text]), [
    [0, 1, "A\nTek"], [1, 2, "B\nTek"], [2, 3, "C\nTek"], [3, 4, "B\nTek"], [4, 5, "A\nTek"],
  ]);
  assert.equal(mergeCues([], []).length, 0);
});

test("Dosya adı güvenli, sınırlı uzunlukta ve gerektiğinde bölge kodlarını içerir", () => {
  assert.equal(fileName("01. Introduction to Architecture", ["en_US"]), "01_Introduction_to_Architecture_en.srt");
  assert.equal(fileName('../<Ders>: "Öğren" |*?\\', ["en-US", "tr_TR"]), "Ders_Öğren_en_tr.srt");
  assert.equal(fileName("...", ["en_US", "en-GB"]), "Ders_en_US_en_GB.srt");
  const name = fileName("測試".repeat(200), ["zh_Hans_CN", "zh_Hant_TW"]);
  assert.ok(Buffer.byteLength(name) <= 255 && !name.includes("\ufffd"));
});

test("İndirme güncel başlığı kullanır, UTF-8 SRT üretir ve hata halinde de kaynağı temizler", async () => {
  let title = "Giriş";
  let fail = false;
  let blob;
  let removed = 0;
  let revoked = 0;
  const { download } = load({
    location: { pathname: "/course/demo/learn/lecture/17" },
    document: {
      querySelector: selector => selector.includes("aria-current") ? { textContent: title } : null,
      createElement: () => ({
        click() { if (fail) throw new Error("Tıklama hatası"); },
        remove() { removed++; },
      }),
      body: { append(link) { assert.equal(link.href, "blob:local"); } },
    },
    URL: {
      createObjectURL(value) { blob = value; return "blob:local"; },
      revokeObjectURL(url) { assert.equal(url, "blob:local"); revoked++; },
    },
    setTimeout(callback) { callback(); },
  });
  const en = { lang: "en_US", cues: [cue(0, 1, "Hello")] };
  const tr = { lang: "tr_TR", cues: [cue(0, 1, "Merhaba")] };
  assert.throws(() => download([en, null]), /CC/);
  assert.equal(download([en]), "Giriş_en.srt");
  assert.equal(await blob.text(), "1\r\n00:00:00,000 --> 00:00:01,000\r\nHello\r\n\r\n");
  title = "İkinci ders";
  assert.equal(download([en, tr]), "İkinci_ders_en_tr.srt");
  assert.equal(await blob.text(), "1\r\n00:00:00,000 --> 00:00:01,000\r\nHello\r\nMerhaba\r\n\r\n");
  fail = true;
  assert.throws(() => download([tr]), /Tıklama/);
  assert.equal(removed, 3);
  assert.equal(revoked, 3);
});
