const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const script = readFileSync(join(__dirname, '..', 'interceptor.js'), 'utf8');
const vtt = 'WEBVTT\n\n00:01.000 --> 00:02.500\nMerhaba\n';
const flush = () => new Promise(resolve => setImmediate(resolve));

// Her test yeni bir sayfada çalışır. Ağ çağrılarının tamamı yereldir.
function createPage(fetch) {
  const location = new URL('https://www.udemy.com/course/demo/learn/lecture/1');
  const events = new EventTarget();
  const messages = [];

  class XMLHttpRequest extends EventTarget {
    responseType = '';
    readyState = 0;

    open(...args) {
      this.openArgs = args;
      this.readyState = 1;
    }

    send(...args) {
      if (this.readyState !== 1) throw new DOMException('open', 'InvalidStateError');
      this.sendArgs = args;
    }

    finish(text) {
      this.responseURL = new URL(this.openArgs[1], location).href;
      this.responseText = this.response = text;
      this.status = 200;
      this.readyState = 4;
      for (const type of ['readystatechange', 'load', 'loadend']) {
        this.dispatchEvent(new Event(type));
      }
    }
  }

  const page = {
    location, document: { baseURI: location.href }, fetch, XMLHttpRequest,
    URL, URLSearchParams, Request, Response, TextDecoder, Blob, console,
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    postMessage(message) {
      if (message.type === 'UDEMY_VTT_CAPTURED') messages.push(structuredClone(message.payload));
    },
  };
  page.window = page;
  vm.runInNewContext(script, page, { filename: 'interceptor.js' });
  return { page, messages };
}

test('fetch, Request nesnesini ve seçenekleri aynen iletir, yanıtı tüketmeden VTT yakalar', async () => {
  const request = new Request('https://media.example/12/en_US.vtt?version=2');
  const options = { cache: 'no-cache' };
  const response = new Response(vtt);
  const receiver = {};
  const { page, messages } = createPage(function (...args) {
    assert.equal(this, receiver);
    assert.equal(args[0], request);
    assert.equal(args[1], options);
    return Promise.resolve(response);
  });
  const result = await page.fetch.call(receiver, request, options);
  assert.equal(result, response);
  assert.equal(await result.text(), vtt);
  await flush();
  assert.deepEqual(messages, [{ url: request.url, lang: 'en_US', content: vtt }]);
});

test('fetch, dili WEBVTT başlığından okur ve .vtt içermeyen URL’leri atlar', async () => {
  const content = vtt.replace('WEBVTT', 'WEBVTT\nLanguage: en-US');
  const { page, messages } = createPage(async () => new Response(content));
  const url = 'https://media.example/12345.vtt';
  await page.fetch('https://media.example/12345.txt');
  await page.fetch(url);
  await flush();
  assert.deepEqual(messages, [{ url, lang: 'en_US', content }]);
});

test('fetch ve XHR hataları çağırana ulaşır', async () => {
  const error = new TypeError('Ağ hatası');
  const { page, messages } = createPage(() => Promise.reject(error));
  await assert.rejects(page.fetch('/123.vtt'), reason => reason === error);
  assert.throws(() => new page.XMLHttpRequest().send(), { name: 'InvalidStateError' });
  assert.deepEqual(messages, []);
});

test('Dosya adı klasörden önceliklidir, geciken yanıt önceki derste kalır', async () => {
  const { page, messages } = createPage(async () => new Response(vtt));
  await page.fetch('/cc/fr.vtt');
  await flush();
  const old = page.fetch('/en_US.vtt');
  page.location.pathname = '/course/demo/learn/lecture/2';
  await old;
  await flush();
  assert.deepEqual(messages.map(item => item.lang), ['fr']);
});

test('XHR tekrar kullanıldığında yalnızca ilgili istekleri birer kez yakalar', async () => {
  const { page, messages } = createPage(async () => new Response());
  const xhr = new page.XMLHttpRequest();
  const base = 'https://media.example/';
  for (const path of ['1.vtt?lang=tr_TR', '2.txt', '3.vtt?lang=en_US']) {
    const args = ['GET', base + path, true];
    xhr.open(...args);
    xhr.send(null);
    assert.deepEqual(xhr.openArgs, args);
    assert.deepEqual(xhr.sendArgs, [null]);
    xhr.finish(vtt);
  }
  await flush();
  assert.deepEqual(messages, [
    { url: base + '1.vtt?lang=tr_TR', lang: 'tr_TR', content: vtt },
    { url: base + '3.vtt?lang=en_US', lang: 'en_US', content: vtt },
  ]);
});
