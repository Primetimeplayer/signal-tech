import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { JSDOM } from 'jsdom';

const root = new URL('../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');

function html(file) {
  return new JSDOM(read(`public/${file}`)).window.document;
}

test('Engine is linked from shared navigation, the mobile homepage and original guides', () => {
  for (const file of ['index.html', 'digests.html', 'toolkit.html', 'engine.html']) {
    const document = html(file);
    assert.ok(document.querySelector('.mast a[href="/engine"]'), file);
    assert.ok(document.querySelector('footer a[href="/engine"]'), file);
  }
  assert.ok(html('index.html').querySelector('#filters a[href="/engine"]'));
  assert.ok(html('engine.html').querySelector('.mast a[href="/engine"][aria-current="page"]'));
  assert.ok(html('toolkit.html').querySelector('main a[href="/engine"]'));
  for (const slug of ['inference-engine-decision-framework', 'ai-accelerator-portability-checklist', 'ai-api-rewrite-parity-checklist']) {
    assert.ok(html(`blog/${slug}.html`).querySelector('.blog-body a[href="/engine"]'), slug);
  }
});

test('committed Engine output has its sitemap entry, source config and shared analytics beacon', () => {
  const document = html('engine.html');
  const monetization = JSON.parse(read('data/monetization.json'));
  const beacon = document.querySelectorAll('#cloudflare-web-analytics');
  assert.equal(document.querySelector('link[rel="canonical"]').getAttribute('href'), 'https://signaltechnews.com/engine');
  assert.equal(beacon.length, 1);
  assert.equal(JSON.parse(beacon[0].dataset.cfBeacon).token, monetization.analytics.cloudflareBeaconToken);
  assert.match(read('public/sitemap.xml'), /<loc>https:\/\/signaltechnews\.com\/engine<\/loc>\s*<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
  assert.equal(read('public/data/engine-pricing.json'), read('data/engine-pricing.json'));
});

test('service worker updates a single Engine page cache for shared URLs and keeps pricing available offline', async () => {
  const scope = 'https://signaltechnews.test/';
  const listeners = new Map();
  const oldVersion = 'signal-tech-v51';
  const stores = new Map([[oldVersion, new Map()]]);
  const keyOf = (request) => typeof request === 'string' ? request : request.url;
  const caches = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const entries = stores.get(name);
      return {
        async match(request) { return entries.get(keyOf(request))?.clone(); },
        async put(request, response) { entries.set(keyOf(request), response); },
      };
    },
    async match(request) {
      for (const entries of stores.values()) {
        if (entries.has(keyOf(request))) return entries.get(keyOf(request)).clone();
      }
    },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); },
  };
  let release = 'initial';
  let offline = false;
  runInNewContext(read('public/sw.js'), {
    URL, Response, caches, setTimeout() {},
    async fetch(request) {
      if (offline) throw new Error('offline');
      return new Response(`${release} ${new URL(keyOf(request)).pathname}`);
    },
    self: {
      registration: { scope }, location: new URL(scope),
      addEventListener(type, handler) { listeners.set(type, handler); },
      async skipWaiting() {}, clients: { async claim() {} },
    },
  });
  async function dispatch(type, path) {
    const jobs = [];
    let response;
    listeners.get(type)({
      request: path && new Request(new URL(path, scope)),
      respondWith(promise) { response = promise; },
      waitUntil(promise) { jobs.push(promise); },
    });
    const result = await response;
    await Promise.all(jobs);
    return result?.text();
  }

  await dispatch('install');
  await dispatch('activate');
  assert.equal(stores.has(oldVersion), false);
  offline = true;
  assert.equal(await dispatch('fetch', '/engine?reqs=123'), 'initial /engine.html');
  assert.equal(await dispatch('fetch', '/data/engine-pricing.json'), 'initial /data/engine-pricing.json');
  assert.equal(await dispatch('fetch', '/assets/engine-math.js'), 'initial /assets/engine-math.js');
  release = 'updated';
  offline = false;
  assert.equal(await dispatch('fetch', '/engine?reqs=123'), 'updated /engine');
  assert.equal(await dispatch('fetch', '/data/engine-pricing.json'), 'updated /data/engine-pricing.json');
  assert.equal(await dispatch('fetch', '/assets/engine.js'), 'updated /assets/engine.js');
  offline = true;
  assert.equal(await dispatch('fetch', '/engine?reqs=456'), 'updated /engine');
  assert.equal(await dispatch('fetch', '/engine.html'), 'updated /engine');
  assert.equal(await dispatch('fetch', '/data/engine-pricing.json'), 'updated /data/engine-pricing.json');
  assert.equal([...stores.values()].some((entries) => [...entries.keys()].some((url) => url.includes('?reqs='))), false);
});
