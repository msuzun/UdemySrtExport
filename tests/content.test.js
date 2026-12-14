const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const vtt = "WEBVTT\n\n00:01.000 --> 00:02.500\n<i>İlk</i>\n";

function createContent() {
  const location = new URL("https://www.udemy.com/course/demo/learn/lecture/1");
  const events = {};
  const logs = [];
  const page = vm.createContext({
    location,
    console: { info: message => logs.push(message) },
    addEventListener(type, handler) { events[type] = handler; },
    setInterval(handler) { events.tick = handler; },
    postMessage(data, target) {
      assert.equal(data.type, "UDEMY_VTT_READY");
      assert.equal(target, location.origin);
      assert.equal(typeof events.message, "function");
    },
  });
  const window = vm.runInContext("globalThis.window = globalThis", page);
  const { content_scripts } = require("../manifest.json");
  for (const file of content_scripts.find(script => script.world === "ISOLATED").js) {
    vm.runInContext(readFileSync(join(__dirname, "..", file), "utf8"), page, { filename: file });
  }
  function receive(lang, content = vtt, overrides = {}) {
    const payload = { url: "https://media.example/lesson.vtt", lang, content };
    events.message({
      source: window, origin: location.origin, data: { type: "UDEMY_VTT_CAPTURED", payload },
      ...overrides,
    });
  }
  return { events, location, logs, receive, api: page.UdemyDualSub };
}

test("Dil başına son geçerli altyazı saklanır, yinelenen içerik bir kez loglanır", () => {
  const { receive, logs, api } = createContent();
  receive("tr_TR");
  receive("tr_TR");
  receive("en_US", vtt.replace("İlk", "First"));
  assert.equal(logs.length, 2);
  assert.match(logs[0], /^\[UdemyDualSub\] Yakalanan dil: tr_TR/);
  receive("tr_TR", vtt.replace("İlk", "Son"));
  receive("tr_TR", "WEBVTT\n\nbozuk");
  assert.deepEqual([...api.getLanguages()], ["tr_TR", "en_US"]);
  assert.equal(api.getSRT("tr_TR"), "1\r\n00:00:01,000 --> 00:00:02,500\r\nSon\r\n\r\n");
  assert.match(api.getSRT("en_US"), /First/);
});

test("Başka pencere ve kaynaklardan gelen mesajlar ile bozuk veriler yok sayılır", () => {
  const { receive, api } = createContent();
  receive("en", vtt, { source: {} });
  receive("tr", vtt, { origin: "https://other.example" });
  receive("es", vtt, { data: null });
  receive(null);
  receive("de", {});
  assert.equal(api.getLanguages().length, 0);
});

test("Mesaj kuyruğundayken ders değişirse önceki dersten gelen altyazı atlanır", () => {
  const { location, receive, api } = createContent();
  const markLesson = path => receive(null, null, { data: { type: "UDEMY_VTT_LESSON", path } });
  const previous = location.pathname;
  location.pathname = "/course/demo/learn/lecture/2";
  markLesson(previous);
  receive("tr");
  markLesson(location.pathname);
  receive("en");
  assert.deepEqual([...api.getLanguages()], ["en"]);
});

test("Ders değişimi popstate, zamanlayıcı ve ilk yeni mesaj üzerinden algılanır", () => {
  const { events, location, logs, receive, api } = createContent();
  receive("tr");
  location.search = "?start=10";
  location.hash = "#overview";
  events.tick();
  assert.equal(logs.length, 1);
  location.pathname = "/course/demo/learn/lecture/2";
  events.tick();
  assert.equal(logs.length, 2);
  assert.equal(api.getSRT("tr"), "");
  receive("en");
  location.pathname = "/course/demo/learn/lecture/1";
  events.popstate();
  assert.equal(logs.length, 4);
  assert.equal(api.getSRT("en"), "");
  receive("tr");
  location.pathname = "/course/demo/learn/lecture/3";
  receive("de");
  events.tick();
  assert.deepEqual([...api.getLanguages()], ["de"]);
});
