const assert = require("node:assert/strict");
const { getEventListeners, setMaxListeners } = require("node:events");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const script = readFileSync(join(__dirname, "..", "study.js"), "utf8");
const cues = [
  { start: 1, end: 2, text: "Bir" },
  { start: 2, end: 2.15, text: "İki" },
  { start: 3, end: 4, text: "Üç" },
];

// Medya zamanı bağımsız ilerler. Zamanlayıcıyı gerçek zaman beklemeden sınarız.
function setup() {
  const timers = new Map();
  const context = {
    location: { pathname: "/course/demo/learn/lecture/1" },
    setTimeout(fn, delay) { timers.set(fn, delay); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
  };
  vm.runInNewContext(script, context);
  const { createTimeline, bindPlayback } = context.UdemyStudy;
  const video = Object.assign(new EventTarget(), {
    isConnected: true, readyState: 4, currentTime: 1.5, playbackRate: 1, paused: false,
    pause() { this.paused = true; },
    async play() { this.paused = false; this.dispatchEvent(new Event("play")); },
  });
  const controller = new AbortController();
  setMaxListeners(20, controller.signal);
  const timeline = createTimeline(cues);
  const output = [];
  const player = bindPlayback(video, time => output.push(timeline.at(time)?.text), controller.signal);
  player.configure(timeline, true);
  function tick(time, event = "timeupdate") {
    video.currentTime = time;
    video.dispatchEvent(new Event(event));
  }
  return { video, player, timeline, createTimeline, tick, timers, output, controller };
}

test("Bitişik bloklar ve kısa bir cümle atlanmadan duraklatılır, tekrar son cümleyi oynatır", () => {
  const { video, player, tick, output } = setup();
  tick(2.01);
  assert.equal(video.paused, true);
  tick(2.01, "pause");
  assert.equal(output.at(-1), "Bir");
  assert.equal(player.replay(), true);
  assert.equal(video.currentTime, 1);
  assert.equal(video.paused, false);
  tick(2);
  assert.equal(video.paused, true);
  video.play();
  assert.equal(output.at(-1), "İki");
  tick(2.21);
  assert.equal(video.paused, true);
  assert.equal(output.at(-1), "İki");
});

test("Elle sarma eski duraklama hedefini sıfırlar, boşlukta tekrara müdahale edilmez", () => {
  const { video, player, tick } = setup();
  tick(2.8, "seeking");
  tick(2.8, "seeked");
  assert.equal(video.paused, false);
  assert.equal(player.replay(), false);
  tick(3.1);
  assert.equal(video.paused, false);
  tick(4.05);
  assert.equal(video.paused, true);
});

test("Hız değişimi ve tamponlama medya saatine uyar, ders bitince zamanlayıcı ve dinleyiciler silinir", () => {
  const { video, tick, timers, controller, output } = setup();
  video.playbackRate = 2;
  tick(1.5, "ratechange");
  assert.deepEqual([...timers.values()], [250]);
  [...timers.keys()][0]();
  assert.equal(video.paused, false);
  tick(1.5, "waiting");
  assert.equal(timers.size, 0);
  tick(1.6, "playing");
  assert.equal(timers.size, 1);
  controller.abort();
  assert.equal(timers.size, 0);
  assert.equal(getEventListeners(video, "timeupdate").length, 0);
  const count = output.length;
  tick(2);
  assert.equal(output.length, count);
});

test("Kapalı mod duraklatmaz, iç içe kayıtlarda bitmemiş son cümle görünür", () => {
  const { video, player, tick, createTimeline } = setup();
  const timeline = createTimeline([cues[1], { start: 0, end: 5, text: "Dış" }]);
  assert.equal(timeline.at(2).text, "İki");
  assert.equal(timeline.at(2.15).text, "Dış");
  player.configure(timeline, false);
  tick(2.2);
  assert.equal(video.paused, false);
});
