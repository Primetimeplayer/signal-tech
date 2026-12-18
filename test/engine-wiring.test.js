import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { JSDOM } from 'jsdom';

const root = new URL('../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');
const guides = readdirSync(new URL('public/blog/', root))
  .filter((name) => name.endsWith('.html')).map((name) => `/blog/${name.slice(0, -5)}`);

function html(file) {
  return new JSDOM(read(`public/${file}`)).window.document;
}

test('Engine is linked from shared navigation, the mobile homepage and original guides', () => {
  for (const file of ['index.html', 'digests.html', 'toolkit.html', 'engine.html']) {
    const document = html(file);
    assert.ok(document.querySelector('.mast a[href="/engine"]'), file);
    assert.ok(document.querySelector('footer a[href="/engine"]'), file);
  }
  assert.ok(html('feed.html').querySelector('#filters a[href="/engine"]'));
  assert.ok(html('index.html').querySelector('main a[href="/engine"]'));
  assert.ok(html('engine.html').querySelector('.mast a[href="/engine"][aria-current="page"]'));
  assert.ok(html('toolkit.html').querySelector('main a[href="/engine"]'));
  for (const slug of ['inference-engine-decision-framework', 'ai-accelerator-portability-checklist', 'ai-api-rewrite-parity-checklist']) {
    assert.ok(html(`blog/${slug}.html`).querySelector('.blog-body a[href="/engine"]'), slug);
  }
});

test('committed Engine output has its sitemap entry and source config', () => {
  const document = html('engine.html');
  assert.equal(document.querySelector('link[rel="canonical"]').getAttribute('href'), 'https://signaltechnews.com/engine');
  assert.match(read('public/sitemap.xml'), /<loc>https:\/\/signaltechnews\.com\/engine<\/loc>\s*<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
  assert.equal(read('public/data/engine-pricing.json'), read('data/engine-pricing.json'));
});

test('Pages allows the Cloudflare Web Analytics script and collection endpoint', () => {
  const globalHeaders = read('public/_headers').match(/^\/\*\r?\n((?:[ \t]+.+\r?\n)+)/m)[1];
  const policies = [...globalHeaders.matchAll(/^\s*Content-Security-Policy:\s*(.+)$/gim)];
  assert.equal(policies.length, 1);
  const directives = policies[0][1].split(';').map(rule => rule.trim().split(/\s+/));
  const sources = name => directives.find(([directive]) => directive === name);
  const scriptOrigin = 'https://static.cloudflareinsights.com';
  for (const name of ['script-src', 'connect-src', 'form-action']) {
    assert.ok(sources(name).includes("'self'"), `${name} must allow 'self'`);
  }
  assert.ok(sources('script-src').includes(scriptOrigin));
  if (sources('script-src-elem')) assert.ok(sources('script-src-elem').includes(scriptOrigin));
  assert.ok(sources('connect-src').includes('https://cloudflareinsights.com'));
  assert.ok(sources('connect-src').includes(scriptOrigin));
});

test('built landing pages use the configured Cloudflare token exactly once', () => {
  const token = JSON.parse(read('data/monetization.json')).analytics.cloudflareBeaconToken.trim();
  for (const file of ['index.html', 'engine.html', 'blog.html', 'digests.html', 'toolkit.html', 'advertise.html']) {
    const document = html(file);
    try {
      assert.equal(document.querySelector('meta[http-equiv="Content-Security-Policy" i]'), null, file);
      const beacons = document.querySelectorAll('script[data-cf-beacon], script[src^="https://static.cloudflareinsights.com/"]');
      assert.equal(beacons.length, token ? 1 : 0, file);
      if (!token) continue;
      assert.equal(beacons[0].id, 'cloudflare-web-analytics', file);
      assert.equal(beacons[0].src, 'https://static.cloudflareinsights.com/beacon.min.js', file);
      assert.deepEqual(JSON.parse(beacons[0].dataset.cfBeacon), { token, spa: false }, file);
    } finally {
      document.defaultView.close();
    }
  }
});

test('Engine, Toolkit, Advertise and published guides link to existing internal pages and fragments', () => {
  const origin = 'https://signaltechnews.com';
  const pages = ['/', '/blog', '/engine', '/toolkit', '/advertise', ...guides];
  const sitemap = new JSDOM(read('public/sitemap.xml'), { contentType: 'text/xml' });
  const locations = new Set([...sitemap.window.document.getElementsByTagName('loc')].map((element) => element.textContent));
  sitemap.window.close();
  const checkedLinks = new Set();
  for (const page of pages) {
    assert.ok(locations.has(origin + page), `missing sitemap entry for ${page}`);
    const document = html(page === '/' ? 'index.html' : `${page.slice(1)}.html`);
    try {
      for (const anchor of document.querySelectorAll('a[href]')) {
        const href = new URL(anchor.getAttribute('href'), origin + page);
        if (href.origin !== origin || checkedLinks.has(href.href)) continue;
        checkedLinks.add(href.href);
        let file = href.pathname.replace(/^\//, '').replace(/\/$/, '') || 'index.html';
        if (!/\.[a-z0-9]+$/i.test(file)) file += '.html';
        assert.doesNotThrow(() => read(`public/${file}`), `${page} links to ${href.pathname}`);
        if (!href.hash || !file.endsWith('.html')) continue;
        const target = file === (page === '/' ? 'index.html' : `${page.slice(1)}.html`) ? document : html(file);
        try {
          assert.ok(target.getElementById(decodeURIComponent(href.hash.slice(1))), `${page} links to ${href.pathname}${href.hash}`);
        } finally {
          if (target !== document) target.defaultView.close();
        }
      }
    } finally {
      document.defaultView.close();
    }
  }
});

test('service worker precaches all guides and reuses a single cache key for Engine and guide URL variants', async () => {
  const scope = 'https://signaltechnews.test/';
  const listeners = new Map();
  const oldVersion = 'signal-tech-v52';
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
  async function dispatch(type, path, init) {
    const jobs = [];
    let response;
    listeners.get(type)({
      request: path && new Request(new URL(path, scope), init),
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
  // Non-GET requests, /api/* (signal-sync Worker) and /form/* (signup Function)
  // never enter the service worker or its caches.
  const cachedBeforeApi = JSON.stringify([...stores.values()].map((entries) => [...entries.keys()]));
  assert.equal(await dispatch('fetch', '/form/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"email":"a@example.com"}' }), undefined);
  assert.equal(await dispatch('fetch', '/form/subscribe?x=1'), undefined);
  assert.equal(await dispatch('fetch', '/form/other'), undefined);
  assert.equal(await dispatch('fetch', '/api/anything'), undefined);
  assert.equal(await dispatch('fetch', '/api/anything', { method: 'PUT', body: 'x' }), undefined);
  offline = true;
  assert.equal(await dispatch('fetch', '/form/subscribe', { method: 'POST', body: '{}' }), undefined);
  assert.equal(JSON.stringify([...stores.values()].map((entries) => [...entries.keys()])), cachedBeforeApi);
  assert.equal(await dispatch('fetch', '/engine?reqs=123'), 'initial /engine.html');
  assert.equal(await dispatch('fetch', '/data/engine-pricing.json'), 'initial /data/engine-pricing.json');
  assert.equal(await dispatch('fetch', '/assets/engine-math.js'), 'initial /assets/engine-math.js');
  for (const guide of guides) {
    assert.equal(await dispatch('fetch', guide), `initial ${guide}.html`);
    assert.equal(await dispatch('fetch', `${guide}/?utm_medium=brief`), `initial ${guide}.html`);
  }
  const [guide] = guides;
  release = 'updated';
  offline = false;
  assert.equal(await dispatch('fetch', '/engine?reqs=123'), 'updated /engine');
  assert.equal(await dispatch('fetch', `${guide}?utm_medium=brief`), `updated ${guide}`);
  assert.equal(await dispatch('fetch', '/data/engine-pricing.json'), 'updated /data/engine-pricing.json');
  assert.equal(await dispatch('fetch', '/assets/engine.js'), 'updated /assets/engine.js');
  offline = true;
  assert.equal(await dispatch('fetch', '/engine?reqs=456'), 'updated /engine');
  assert.equal(await dispatch('fetch', '/engine.html'), 'updated /engine');
  assert.equal(await dispatch('fetch', `${guide}.html`), `updated ${guide}`);
  assert.equal(await dispatch('fetch', '/data/engine-pricing.json'), 'updated /data/engine-pricing.json');
  const keys = [...stores.values()].flatMap((entries) => [...entries.keys()]);
  assert.equal(keys.filter((url) => new URL(url).pathname.startsWith('/blog/')).length, guides.length);
  assert.equal(keys.some((url) => /[?&](?:reqs|utm_medium)=/.test(url)), false);
});
