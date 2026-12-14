const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const isolated = {};
vm.runInNewContext(readFileSync(join(__dirname, "..", "vttParser.js"), "utf8"), isolated);
const { parseVTT, convertToSRT } = isolated.UdemyVttParser;

test("BOM, başlık, kimlikler, ayarlar ve çok satırlı WebVTT metni", () => {
  const input = [
    "\ufeffWEBVTT - Örnek", "Kind: captions", "Language: tr_TR", "",
    "NOTE yorum", "00:00.000 --> 00:01.000", "Yorum içinde örnek", "",
    "STYLE", "::cue { color: red; }", "", "REGION", "id:alt", "",
    "giriş", "01:12.450 --> 01:15.100 align:start position:0%",
    "<v Derya><b>İlk</b> <c.yellow>satır</c></v>", "<00:01:13.500>İkinci &amp; son", " \t ",
    "01:02:03.004 --> 01:02:05.060", "<lang tr>Üç</lang><br />Dört",
  ].join("\r\n");
  assert.deepEqual(structuredClone(parseVTT(input)), [
    { id: "giriş", start: 72.45, end: 75.1, text: "İlk satır\nİkinci & son" },
    { id: "2", start: 3723.004, end: 3725.06, text: "Üç\nDört" },
  ]);
});

test("Etiketler ayıklanır, kaçışlar bir kez çözülür, karşılaştırma işaretleri kalır", () => {
  const input = "WEBVTT\r\r00:00.000 --> 00:01.001\r"
    + "2 < 3 > 1 &lt;b&gt; &#304; &#x1F44B; &amp;lt; &#99999999; &unknown;<img src='x'>";
  assert.equal(parseVTT(input)[0].text, "2 < 3 > 1 <b> İ 👋 &lt; \ufffd &unknown;");
});

test("Geçersiz, ters ve boş kayıtlar sonraki geçerli kaydı etkilemez", () => {
  for (const value of [undefined, null, 0, "", "WEBVTTX\n\n00:00.000 --> 00:00.100\nYok"]) {
    assert.equal(parseVTT(value).length, 0);
  }
  const input = [
    "WEBVTT", "00:60.000 --> 01:02.000\nHata", "bozuk --> 01:03.000\nHata",
    "01:02.000 --> 01:02.000\nHata", "01:03.000 --> 01:02.000\nHata",
    "01:04.000 --> 01:05.000\n<i></i>", "01:06.000 --> 01:06.001\nGeçerli",
  ].join("\n\n");
  assert.deepEqual(structuredClone(parseVTT(input)), [
    { id: "1", start: 66, end: 66.001, text: "Geçerli" },
  ]);
});

test("SRT sıralaması, virgüllü milisaniye, CRLF ve saat geçişinde yuvarlama", () => {
  const cues = parseVTT("WEBVTT\n\n42\n01:12.450 --> 01:15.100\nBir\nİki");
  cues.push({ start: 3599.9999, end: 3601.0009, text: "Üç" });
  assert.equal(convertToSRT(cues),
    "1\r\n00:01:12,450 --> 00:01:15,100\r\nBir\r\nİki\r\n\r\n"
    + "2\r\n01:00:00,000 --> 01:00:01,001\r\nÜç\r\n\r\n");
  assert.equal(convertToSRT([]), "");
  assert.equal(convertToSRT([null, {}, { start: 1, end: 0, text: "ters" }]), "");
});
