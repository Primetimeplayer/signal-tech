import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM, ResourceLoader, VirtualConsole } from 'jsdom';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const homeCss = await readFile(path.join(root, 'assets/home.css'), 'utf8');
const inlineHomeCss = homeCss
  .split('/*__SHEET_BREAK__*/')
  .map((css) => `<style>${css}</style>`)
  .join('\n');
const pageHtml = (await readFile(path.join(root, 'feed.html'), 'utf8'))
  .replace(/<link rel="preconnect"[^>]*>/g, '')
  .replace(/<link href="https:\/\/fonts\.googleapis\.com[^>]*>/, '')
  .replace(/<link rel="stylesheet" href="\/?assets\/home\.css(?:\?[^"]*)?"[^>]*>/, inlineHomeCss);

const staticStory = {
  source: 'The Verge',
  category: 'news',
  title: 'Static fallback headline',
  link: 'https://example.test/static-fallback',
  published: '2026-10-09T17:25:39.000Z',
  summary: 'Served from the built JSON file.',
};

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

function startServer() {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const pathname = decodeURIComponent(url.pathname);
    const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const file = path.resolve(root, relative);
    if (!file.startsWith(root + path.sep) && file !== root) {
      res.writeHead(403);
      res.end();
      return;
    }
    try {
      const body = await readFile(file);
      res.writeHead(200);
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end('missing');
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function matchMedia() {
  return {
    matches: false,
    media: '',
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  };
}

async function waitFor(fn, timeoutMs) {
  const started = Date.now();
  let last = null;
  while (Date.now() - started < timeoutMs) {
    last = fn();
    if (last) return last;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const error = new Error('timed out waiting for the feed');
  error.last = last;
  throw error;
}

async function openDashboard(port, fetchImpl, { cache = '{malformed json' } = {}) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (error) => {
    errors.push(error && error.message ? error.message : String(error));
  });
  let onLoad;
  const loaded = new Promise((resolve) => {
    onLoad = resolve;
  });
  const origin = `http://127.0.0.1:${port}`;
  // Load the dashboard's local scripts while keeping the feed tests independent
  // of external styles, analytics, and newsletter frames.
  class LocalResources extends ResourceLoader {
    fetch(url, options) {
      return new URL(url).origin === origin ? super.fetch(url, options) : null;
    }
  }
  const dom = new JSDOM(pageHtml, {
    url: `${origin}/`,
    runScripts: 'dangerously',
    resources: new LocalResources(),
    virtualConsole,
    beforeParse(window) {
      window.matchMedia = matchMedia;
      window.fetch = fetchImpl;
      window.addEventListener('load', onLoad);
      window.localStorage.setItem('feed_cache_US_en-US', cache);
    },
  });
  let loadTimeout;
  try {
    await Promise.race([
      loaded,
      new Promise((_, reject) => { loadTimeout = setTimeout(() => reject(new Error('page load timed out')), 8000); }),
    ]);
  } catch (error) {
    dom.window.close();
    throw error;
  } finally {
    clearTimeout(loadTimeout);
  }
  return { dom, errors };
}

test('hung locale fetch falls back to static JSON without leaving the skeleton up', async (t) => {
  const server = await startServer();
  const { port } = server.address();
  t.after(() => new Promise((resolve) => server.close(resolve)));

  let localeStarted = 0;
  const fetchImpl = (url, init) => {
    const href = String(url);
    if (href.includes('/api/news')) {
      localeStarted += 1;
      return new Promise((resolve, reject) => {
        const abort = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
        if (init && init.signal) {
          if (init.signal.aborted) abort();
          else init.signal.addEventListener('abort', abort, { once: true });
        }
      });
    }
    if (href.includes('data/news.json')) {
      return Promise.resolve(jsonResponse({ items: [staticStory] }));
    }
    if (href.includes('data/')) return Promise.resolve(jsonResponse({ items: [] }));
    return Promise.reject(new Error(`unexpected ${href}`));
  };

  const started = Date.now();
  const { dom, errors } = await openDashboard(port, fetchImpl);
  t.after(() => dom.window.close());

  const headline = await waitFor(() => {
    const card = dom.window.document.querySelector('#feed h2 a');
    return card && card.textContent === 'Static fallback headline' ? card : null;
  }, 2000);
  assert.ok(headline);
  assert.ok(Date.now() - started < 4000, 'static fallback waited on the locale request');
  assert.equal(dom.window.document.getElementById('skeleton').style.display, 'none');
  const status = dom.window.document.getElementById('status');
  assert.equal(status.hidden, false);
  assert.match(status.textContent, /^updated /);
  assert.equal(status.textContent.includes('loading'), false);
  assert.equal(dom.window.document.getElementById('retryFeed'), null);
  assert.equal(dom.window.localStorage.getItem('feed_cache_US_en-US'), null);
  assert.equal(localeStarted >= 1, true);
  assert.equal(errors.some((message) => /malformed|JSON/.test(message)), false);
});

test('the unfiltered homepage shows three stories per source across pages', async (t) => {
  const server = await startServer();
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const joho = Array.from({ length: 5 }, (_, i) => ({
    ...staticStory,
    source: 'Joho no Todai',
    title: `Joho developer tools ${i + 1}`,
    link: `https://joho-todai.com/en/developer-tools-${i + 1}/`,
    score: 90 - i,
  }));
  const others = Array.from({ length: 18 }, (_, i) => ({
    ...staticStory,
    source: `Publisher ${i + 1}`,
    title: `Software update ${i + 1}`,
    link: `https://example.test/software-update-${i + 1}`,
    score: 50,
  }));
  const { dom } = await openDashboard(server.address().port, async (url) => {
    if (String(url).includes('data/news.json')) return jsonResponse({ items: [...joho, ...others] });
    return jsonResponse({ items: [] });
  });
  t.after(() => dom.window.close());

  const doc = dom.window.document;
  const johoLinks = (selector) => [...doc.querySelectorAll(selector)]
    .map((link) => link.href)
    .filter((href) => joho.some((item) => item.link === href))
    .sort();
  const grid = '#feed a[data-recent-title]';
  const expected = joho.slice(0, 3).map((item) => item.link).sort();
  await waitFor(() => johoLinks(grid).length, 2000);
  assert.deepEqual(johoLinks(grid), expected);
  assert.deepEqual(johoLinks('#river a'), expected);

  assert.notEqual(doc.getElementById('loadMoreWrap').style.display, 'none');
  doc.getElementById('loadMoreBtn').click();
  assert.deepEqual(johoLinks(grid), expected);
  assert.equal(doc.getElementById('loadMoreWrap').style.display, 'none');

  const source = doc.getElementById('sourceFilter');
  source.value = 'Joho no Todai';
  source.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.deepEqual(johoLinks(grid), joho.map((item) => item.link).sort());
});

test('a failed feed hides the skeleton and loading line and offers Retry Connection', async (t) => {
  const server = await startServer();
  const { port } = server.address();
  t.after(() => new Promise((resolve) => server.close(resolve)));

  let mode = 'fail';
  const fetchImpl = (url) => {
    const href = String(url);
    if (mode === 'fail') return Promise.reject(new TypeError('offline'));
    if (href.includes('/api/news')) return Promise.resolve(jsonResponse({ error: 'down' }, 502));
    if (href.includes('data/news.json')) return Promise.resolve(jsonResponse({ items: [staticStory] }));
    if (href.includes('data/')) return Promise.resolve(jsonResponse({ items: [] }));
    return Promise.reject(new Error(`unexpected ${href}`));
  };

  const { dom } = await openDashboard(port, fetchImpl, { cache: '' });
  t.after(() => dom.window.close());

  const button = await waitFor(() => dom.window.document.getElementById('retryFeed'), 2000);
  assert.equal(button.textContent, 'Retry Connection');
  const banner = dom.window.document.getElementById('errorBanner');
  assert.equal(banner.classList.contains('visible'), true);
  assert.match(banner.textContent, /The feed could not be loaded/);
  assert.equal(dom.window.document.getElementById('skeleton').style.display, 'none');
  assert.equal(dom.window.document.getElementById('feed').style.display, 'none');
  const status = dom.window.document.getElementById('status');
  assert.equal(status.hidden, true);
  assert.equal(status.textContent.includes('loading'), false);

  mode = 'ok';
  button.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  const headline = await waitFor(() => {
    const card = dom.window.document.querySelector('#feed h2 a');
    return card && card.textContent === 'Static fallback headline' ? card : null;
  }, 2000);
  assert.ok(headline);
  assert.equal(dom.window.document.getElementById('skeleton').style.display, 'none');
  assert.equal(dom.window.document.getElementById('retryFeed'), null);
  const restored = dom.window.document.getElementById('status');
  assert.equal(restored.hidden, false);
  assert.match(restored.textContent, /^updated /);
});

function emptyFeeds(extra) {
  return (url, init) => {
    const href = String(url);
    if (href.includes('/api/news')) return extra(href, init);
    if (href.includes('data/')) return Promise.resolve(jsonResponse({ items: [] }));
    return Promise.reject(new Error(`unexpected ${href}`));
  };
}

test('the issue card keeps the explanation and omits only the repeated headline', async (t) => {
  const server = await startServer();
  t.after(() => new Promise(resolve => server.close(resolve)));
  const issue = {
    issueNumber: 10, title: 'Why AI waits on memory, not maths', url: '/issues/2026-12-18',
    stories: [
      { headline: 'AI answers wait on memory, not maths', whyItMatters: 'Memory bandwidth limits throughput.' },
      { headline: 'Python 3.15 arrived', whyItMatters: 'Startup is faster.' },
    ],
  };
  const { dom } = await openDashboard(server.address().port, async url =>
    jsonResponse(String(url).endsWith('signal-issues.json') ? { issues: [issue] } : { items: [] }));
  t.after(() => dom.window.close());
  const { document } = dom.window;
  await waitFor(() => document.querySelector('#signalStories .signal-story'), 2000);
  assert.equal(document.querySelector('#signalTitle').textContent, issue.title);
  assert.equal(document.querySelector('#signalStories .signal-why').textContent, issue.stories[0].whyItMatters);
  assert.deepEqual([...document.querySelectorAll('#signalStories .signal-headline')].map(el => el.textContent),
    [issue.stories[1].headline]);
});

test('invalid RSS proxy JSON renders stale localStorage items and hides the skeleton', async (t) => {
  const server = await startServer();
  const { port } = server.address();
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const stale = JSON.stringify({
    savedAt: Date.now() - (10 * 60 * 1000),
    items: [{
      source: 'Cached Desk',
      category: 'news',
      title: 'Stale cached headline',
      link: 'https://example.test/stale-cached',
      published: '2026-10-09T12:00:00.000Z',
      summary: 'Kept in localStorage after the proxy failed.',
    }],
  });
  const fetchImpl = emptyFeeds(() => Promise.resolve({
    ok: true,
    status: 200,
    json: async () => {
      throw new SyntaxError('invalid json');
    },
  }));

  const { dom, errors } = await openDashboard(port, fetchImpl, { cache: stale });
  t.after(() => dom.window.close());

  const headline = await waitFor(() => {
    const card = dom.window.document.querySelector('#feed h2 a');
    return card && card.textContent === 'Stale cached headline' ? card : null;
  }, 2000);
  assert.ok(headline);
  assert.equal(dom.window.document.getElementById('skeleton').style.display, 'none');
  assert.equal(dom.window.document.getElementById('retryFeed'), null);
  assert.equal(errors.some((message) => /malformed|JSON|SyntaxError/.test(message)), false);
  assert.equal(dom.window.localStorage.getItem('feed_cache_US_en-US'), stale);
});

test('a two and a half second news timeout falls back to stale cache', async (t) => {
  const server = await startServer();
  const { port } = server.address();
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const stale = JSON.stringify({
    savedAt: Date.now() - (10 * 60 * 1000),
    items: [{
      source: 'Cached Desk',
      category: 'news',
      title: 'Timeout cached headline',
      link: 'https://example.test/timeout-cached',
      published: '2026-10-09T12:00:00.000Z',
      summary: 'Shown after the proxy timed out.',
    }],
  });
  const fetchImpl = emptyFeeds((href, init) => new Promise((resolve, reject) => {
    const abort = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    if (init && init.signal) {
      if (init.signal.aborted) abort();
      else init.signal.addEventListener('abort', abort, { once: true });
    }
  }));

  const started = Date.now();
  const { dom } = await openDashboard(port, fetchImpl, { cache: stale });
  t.after(() => dom.window.close());

  const headline = await waitFor(() => {
    const card = dom.window.document.querySelector('#feed h2 a');
    return card && card.textContent === 'Timeout cached headline' ? card : null;
  }, 9000);
  const elapsed = Date.now() - started;
  assert.ok(headline);
  assert.ok(elapsed >= 2000, `timeout fallback returned in ${elapsed}ms`);
  assert.ok(elapsed < 6000, `timeout fallback took ${elapsed}ms`);
  assert.equal(dom.window.document.getElementById('skeleton').style.display, 'none');
  assert.equal(dom.window.document.getElementById('retryFeed'), null);
});

test('missing and broken card images use a branded tile', async (t) => {
  const server = await startServer();
  const { port } = server.address();
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const published = '2026-10-09T17:25:39.000Z';
  const item = (title, category, image) => ({
    source: category === 'reviews' ? 'The Verge Reviews' : `Layout publisher ${title}`,
    category,
    title,
    link: `https://example.test/${title.toLowerCase()}`,
    published,
    summary: 'Layout fixture.',
    image,
  });
  const newsItems = ['Alpha', 'Bravo', 'Cedar', 'Delta', 'Eagle', 'Frost', 'Harbor'].map((title) => (
    item(title, 'news', title === 'Bravo' || title === 'Cedar' ? 'https://example.test/missing-photo.jpg' : '')
  ));
  const reviewItems = [item('Giant', 'reviews', 'https://example.test/missing-photo.jpg')];
  const fetchImpl = (url) => {
    const href = String(url);
    if (href.includes('/api/news')) return Promise.reject(new TypeError('offline'));
    if (href.includes('data/news.json')) return Promise.resolve(jsonResponse({ items: newsItems }));
    if (href.includes('data/reviews.json')) return Promise.resolve(jsonResponse({ items: reviewItems }));
    if (href.includes('data/')) return Promise.resolve(jsonResponse({ items: [] }));
    return Promise.reject(new Error(`unexpected ${href}`));
  };

  const { dom } = await openDashboard(port, fetchImpl, { cache: '' });
  t.after(() => dom.window.close());

  await waitFor(() => {
    const card = dom.window.document.querySelector('#feed .hero-story h2 a');
    return card && card.textContent === 'Bravo' ? card : null;
  }, 2000);

  const doc = dom.window.document;
  const hero = doc.querySelector('#feed .hero-media');
  assert.ok(hero);
  const heroImg = hero.querySelector('.hero-thumb');
  assert.ok(heroImg);
  assert.equal(heroImg.getAttribute('onerror'), 'signalImageFallback(this)');
  assert.equal(heroImg.getAttribute('referrerpolicy'), 'no-referrer');
  assert.equal(heroImg.getAttribute('loading'), 'eager');
  assert.match(heroImg.getAttribute('data-src'), /missing-photo\.jpg/);
  dom.window.signalImageFallback(heroImg);
  assert.equal(hero.querySelector('.hero-thumb'), null);
  assert.ok(hero.querySelector('.media-fallback'));
  assert.equal(doc.querySelector('#feed .hero-story h2 a').textContent, 'Bravo');
  assert.ok([...doc.querySelectorAll('#feed h2 a')].some((card) => card.textContent === 'Alpha'));

  const pick = [...doc.querySelectorAll('#feed .pick-card')].find((card) => card.textContent.includes('Cedar'));
  assert.ok(pick);
  const pickImg = pick.querySelector('.pick-thumb');
  if (pickImg) {
    assert.equal(pickImg.getAttribute('onerror'), 'signalImageFallback(this)');
    assert.equal(pickImg.getAttribute('referrerpolicy'), 'no-referrer');
    assert.equal(pickImg.getAttribute('loading'), 'lazy');
    assert.equal(pickImg.getAttribute('width'), '96');
    assert.equal(pickImg.getAttribute('height'), '72');
    dom.window.signalImageFallback(pickImg);
  }
  const pickFallback = pick.querySelector('.pick-media.media-fallback');
  assert.ok(pickFallback);
  const pickMark = pickFallback.querySelector('.media-fallback-mark');
  assert.ok(pickMark);
  assert.equal(pickMark.getAttribute('referrerpolicy'), 'no-referrer');
  assert.match(pickMark.getAttribute('src'), /example\.test/);
  assert.equal(pickFallback.dataset.category, 'news');
  assert.equal(pick.querySelector('.pick-thumb'), null);

  const row = [...doc.querySelectorAll('#feed .story-row, #feed .pick-card')].find((card) => card.textContent.includes('Giant'));
  assert.ok(row);
  const rowImg = row.querySelector('.story-thumb, .pick-thumb');
  assert.ok(rowImg);
  assert.equal(rowImg.getAttribute('onerror'), 'signalImageFallback(this)');
  assert.equal(rowImg.getAttribute('referrerpolicy'), 'no-referrer');
  assert.equal(rowImg.getAttribute('loading'), 'lazy');
  assert.equal(rowImg.getAttribute('decoding'), 'async');
  assert.equal(rowImg.getAttribute('width'), '96');
  assert.equal(rowImg.getAttribute('height'), '72');
  dom.window.signalImageFallback(rowImg);
  const rowFallback = row.querySelector('.story-media.media-fallback, .pick-media.media-fallback');
  assert.ok(rowFallback);
  assert.equal(rowFallback.dataset.category, 'reviews');
  const rowMark = rowFallback.querySelector('.media-fallback-mark');
  assert.ok(rowMark);
  assert.equal(rowMark.getAttribute('referrerpolicy'), 'no-referrer');
  assert.match(rowMark.getAttribute('src'), /example\.test/);
  assert.equal(row.querySelector('.story-thumb, .pick-thumb'), null);

  const omitted = [...doc.querySelectorAll('#feed .story-row')].find((card) => card.textContent.includes('Harbor'));
  assert.ok(omitted);
  assert.equal(omitted.querySelector('.story-thumb'), null);
  assert.equal(omitted.querySelector('.story-media'), null);
  assert.equal(omitted.querySelector('.media-tile'), null);
  assert.ok(omitted.querySelector('h2 a'));
  for (const title of ['Alpha', 'Bravo', 'Cedar', 'Delta', 'Eagle', 'Frost', 'Harbor', 'Giant']) {
    assert.ok([...doc.querySelectorAll('#feed h2 a')].some((card) => card.textContent === title), title);
  }

  await waitFor(() => {
    const media = doc.querySelector('#feed .hero-media');
    return media && dom.window.getComputedStyle(media).height === '240px' ? media : null;
  }, 2000);
  const style = dom.window.getComputedStyle.bind(dom.window);
  assert.equal(style(hero).backgroundColor, 'rgb(243, 244, 246)');
  assert.equal(style(hero).objectFit, 'cover');
  assert.equal(style(hero).height, '240px');
  assert.equal(style(rowFallback).width, '96px');
  assert.equal(style(rowFallback).height, '72px');
  assert.equal(style(rowFallback).objectFit, 'cover');
  assert.equal(style(rowFallback).backgroundColor, 'rgb(26, 115, 232)');
  assert.equal(style(pickFallback).width, '96px');
  assert.equal(style(pickFallback).height, '72px');
  assert.equal(style(pickFallback).objectFit, 'cover');
  assert.equal(style(pickFallback).backgroundColor, 'rgb(26, 115, 232)');
});

test('headlines with feed markup render as plain text', async (t) => {
  const server = await startServer();
  const { port } = server.address();
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const story = (title, slug) => ({
    source: 'The Register',
    category: 'news',
    title,
    link: `https://example.test/${slug}`,
    published: '2026-10-25T10:00:00.000Z',
    summary: 'Markup fixture.',
  });
  const items = [
    story('<span data-lab-italic_desktop="italic" class="italic m-italic">Reg</span> readers land on \'Binface\'', 'reg'),
    story('<img src=x onerror="window.__pwned=1">Chip &lt;b&gt;news&lt;/b&gt;', 'chip'),
  ];
  const fetchImpl = (url) => {
    const href = String(url);
    if (href.includes('/api/news')) return Promise.reject(new TypeError('offline'));
    if (href.includes('data/news.json')) return Promise.resolve(jsonResponse({ items }));
    if (href.includes('data/')) return Promise.resolve(jsonResponse({ items: [] }));
    return Promise.reject(new Error(`unexpected ${href}`));
  };

  const { dom } = await openDashboard(port, fetchImpl, { cache: '' });
  t.after(() => dom.window.close());

  const doc = dom.window.document;
  await waitFor(() => [...doc.querySelectorAll('#feed h2 a')].some((a) => a.textContent === "Reg readers land on 'Binface'"), 2000);
  const headlines = [...doc.querySelectorAll('#feed h2 a')].map((el) => el.textContent);
  assert.ok(headlines.includes('Chip news'));
  assert.equal(headlines.some((text) => /<|data-lab/.test(text)), false);
  assert.equal(doc.querySelector('#feed h2 a span, #feed h2 a img'), null);
  assert.equal(dom.window.__pwned, undefined);
  const recent = [...doc.querySelectorAll('#feed [data-recent-title]')].map((el) => el.getAttribute('data-recent-title'));
  assert.equal(recent.some((text) => /<span|<img/.test(text)), false);
});

function prepareSignalBrief(window) {
  const dialog = window.document.getElementById('signalBrief');
  // jsdom has a dialog element but delegates opening and focus to the browser.
  dialog.showModal = () => { dialog.open = true; dialog.querySelector('[autofocus]').focus(); };
  dialog.close = () => { dialog.open = false; dialog.dispatchEvent(new window.Event('close')); };
  return dialog;
}

test('Signal Brief keeps attribution and excerpts on site and leaves promotions out of the feed', async (t) => {
  const server = await startServer();
  const { port } = server.address();
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const story = {
    source: 'Example Research Desk',
    category: 'news',
    title: 'A new GPU for model serving',
    link: 'https://example.test/gpu?edition=eu&build=1',
    published: '2026-12-01T04:30:00.000Z',
    summary: 'The card summary.',
    excerpt: 'A new GPU changes how engineers plan inference capacity. ' + 'An existing sentence from the feed. '.repeat(24) + 'End of full transcript.',
    whyItMatters: 'Teams should compare serving capacity under the same token load.',
  };
  const unrelated = {
    ...staticStory,
    title: 'The internet turns forty',
    summary: 'A look back at the original network.',
    link: 'https://example.test/internet',
  };
  const promo = {
    ...story,
    title: 'Take 25% off a GPU rental',
    link: 'https://example.test/discount',
  };
  const requests = [];
  const fetchImpl = emptyFeeds((href) => {
    requests.push(href);
    return Promise.resolve(jsonResponse({ items: [story, unrelated, promo] }));
  });
  const { dom } = await openDashboard(port, fetchImpl, { cache: '' });
  t.after(() => dom.window.close());
  const { document } = dom.window;
  const buttonFor = (item) => [...document.querySelectorAll('#feed .brief-btn')]
    .find((button) => button.dataset.link === item.link);
  const trigger = await waitFor(() => buttonFor(story), 2000);
  const card = trigger.closest('article');
  const dialog = prepareSignalBrief(dom.window);

  assert.equal(card.querySelector('h2 a').href, story.link);
  assert.equal(card.querySelector('.source-name').textContent, story.source);
  assert.equal(trigger.textContent, 'Brief');
  assert.equal(trigger.getAttribute('aria-haspopup'), 'dialog');
  assert.equal(trigger.getAttribute('aria-controls'), dialog.id);
  assert.equal(buttonFor(promo), undefined);
  assert.doesNotMatch(document.getElementById('feed').textContent, /25% off/);
  assert.equal(dialog.open, false);

  trigger.click();
  assert.equal(dialog.open, true);
  assert.equal(document.activeElement.className, 'signal-brief-close');
  assert.equal(dialog.querySelector('#signalBriefTitle').textContent, story.title);
  assert.match(dialog.querySelector('.signal-brief-meta').textContent, /Example Research Desk/);
  assert.equal(dialog.querySelector('time').dateTime, story.published);
  const excerpt = dialog.querySelector('.signal-brief-excerpt').textContent;
  assert.match(excerpt, /^A new GPU changes/);
  assert.match(excerpt, /…$/);
  assert.ok(excerpt.length <= 420);
  assert.doesNotMatch(dialog.textContent, /End of full transcript/);
  assert.equal(dialog.querySelector('.signal-brief-why strong').textContent, 'Signal Tech · Why it matters');
  assert.match(dialog.querySelector('.signal-brief-why').textContent, /Teams should compare/);

  const source = dialog.querySelector('.signal-brief-source');
  assert.equal(source.href, story.link);
  assert.match(source.textContent, /Read primary source on Example Research Desk/);
  assert.equal(source.rel, 'noopener noreferrer');
  assert.ok(dialog.querySelector('.signal-brief-related a[href="/blog/ai-accelerator-portability-checklist"]'));
  assert.ok(dialog.querySelector('.signal-brief-related a[href="/engine"]'));
  assert.ok(dialog.querySelector('.signal-brief-offers a[href="/toolkit"]'));
  assert.match(dialog.querySelector('.signal-brief-offers').textContent, /Subscribe to the Friday Signal Briefing/);
  assert.equal(dialog.querySelector('article .signal-brief-offers, [rel~="sponsored"], .sponsor-slot'), null);
  assert.ok(requests.every((url) => new URL(url).hostname === '127.0.0.1'));

  dialog.querySelector('.signal-brief-close').click();
  assert.equal(dialog.open, false);
  assert.equal(document.activeElement, trigger);
  buttonFor(unrelated).click();
  assert.equal(dialog.open, true);
  assert.equal(dialog.querySelector('.signal-brief-related, .signal-brief-why'), null);
});

test('Signal Brief matches all nine guides and favors concrete headline subjects', async (t) => {
  const server = await startServer();
  const { port } = server.address();
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const cases = [
    {
      title: 'RAG pipeline costs climb when teams add reranking',
      summary: 'The extra GPU capacity raises dedicated rental rates.',
      slug: 'production-rag-cost-traps',
      workload: 'rag',
    },
    {
      title: 'Isolating an MCP server for coding agents',
      summary: 'Engineers also review AI agent pull requests.',
      slug: 'sandboxing-ai-coding-agents-mcp',
      workload: 'coding',
    },
    {
      title: 'Comparing Llama 8B and 70B in production',
      summary: 'A team uses the vLLM inference runtime.',
      slug: '8b-vs-70b-open-weights-production',
    },
    {
      title: 'Dedicated H100 rental reaches break-even for RAG inference',
      summary: 'A new report compares it with hosted LLM API rates.',
      slug: 'hosted-llm-apis-vs-dedicated-gpus',
    },
    {
      title: 'Checking inference API parity after an endpoint migration',
      summary: 'Examples also cover the cost of renting dedicated GPUs.',
      slug: 'ai-api-rewrite-parity-checklist',
    },
    {
      title: 'Reviewing AI agent pull requests before merge',
      summary: 'MCP sandboxing for coding assistants is discussed as a follow-up.',
      slug: 'how-to-review-ai-agent-pull-requests',
      workload: 'coding',
    },
    {
      title: 'Local vs cloud coding assistants for proprietary code',
      summary: 'The team also tracks MCP tool permissions.',
      slug: 'local-vs-cloud-ai-coding-assistants',
      workload: 'coding',
    },
    {
      title: 'Moving an AI inference stack from CUDA to ROCm',
      summary: 'Their first release also improves a RAG pipeline.',
      slug: 'ai-accelerator-portability-checklist',
    },
    {
      title: 'How vLLM and SGLang compare on continuous batching',
      summary: 'The same paper mentions GPU migration and RAG vector indexes.',
      slug: 'inference-engine-decision-framework',
    },
    {
      title: 'Reducing query latency for the support team',
      summary: 'The rollout is this week.',
      excerpt: 'A new retrieval-augmented generation pipeline uses fewer embeddings.',
      slug: 'production-rag-cost-traps',
      workload: 'rag',
    },
    {
      title: 'Combining hybrid vector search and reranking in pgvector',
      summary: 'The migration improves HNSW retrieval on a document collection.',
      slug: 'production-rag-cost-traps',
      workload: 'rag',
    },
    {
      title: 'Ollama adds a smaller server for local model serving',
      summary: 'The new release starts faster on laptops.',
      slug: 'inference-engine-decision-framework',
    },
    {
      title: 'AWS expands model serving with Trainium3 and Inferentia2',
      summary: 'The accelerator clusters are available in more regions.',
      slug: 'ai-accelerator-portability-checklist',
    },
    {
      title: 'Engineering teams map red amber green project status',
      summary: 'The internal production dashboard shows RAG status ratings.',
    },
    {
      title: 'The company rewrites its billing API',
      summary: 'The change affects CI/CD and GitHub pull requests.',
    },
    {
      title: 'A vector database helps retailers rank inventory',
      summary: 'Dashboards query product dimensions for the accounting team.',
    },
    {
      title: 'A graphics platform moves $8B in revenue and targets $70B',
      summary: 'Consumer GPU shipments drive the forecast.',
    },
    {
      title: 'Causal inference model estimates local wages',
      summary: 'Researchers used a natural experiment.',
    },
  ];
  const items = cases.map(({ title, summary, excerpt }, index) => ({
    ...staticStory,
    source: `Guide fixture publisher ${index + 1}`,
    title,
    summary,
    excerpt,
    link: `https://example.test/guide-match-${index}`,
  }));
  const fetchImpl = emptyFeeds(() => Promise.resolve(jsonResponse({ items })));
  const { dom } = await openDashboard(port, fetchImpl, { cache: '' });
  t.after(() => dom.window.close());
  const { document } = dom.window;
  const buttonFor = (item) => [...document.querySelectorAll('#feed .brief-btn')]
    .find((button) => button.dataset.link === item.link);
  await waitFor(() => items.every(buttonFor), 2000);
  const dialog = prepareSignalBrief(dom.window);

  for (const slug of new Set(cases.map((scenario) => scenario.slug).filter(Boolean))) {
    await assert.doesNotReject(() => readFile(path.join(root, 'blog', `${slug}.html`)), `Brief guide ${slug} must be published`);
  }
  await assert.doesNotReject(() => readFile(path.join(root, 'engine.html')), 'Brief Engine link must be published');
  await assert.doesNotReject(() => readFile(path.join(root, 'toolkit.html')), 'Brief Toolkit link must be published');

  cases.forEach(({ title, slug, workload }, index) => {
    buttonFor(items[index]).click();
    assert.equal(dialog.querySelector('#signalBriefTitle').textContent, title);
    const links = [...dialog.querySelectorAll('.signal-brief-related a')];
    const destinations = slug ? [`/blog/${slug}`, workload ? `/engine?workload=${workload}` : '/engine'] : [];
    assert.deepEqual(links.map((link) => link.getAttribute('href')), destinations, title);
    assert.equal(links.some((link) => link.relList.contains('sponsored')), false, title);
    dialog.querySelector('.signal-brief-close').click();
  });
});
