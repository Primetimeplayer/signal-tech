import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import { activeSponsorSlot, digestPage, readChrome } from '../scripts/build-static-pages.js';
import { curateDigest, digestSummary, makeDigestEdition, parseDigest } from '../scripts/lib/digest-editorial.js';

const read = (file) => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const readJson = (file) => JSON.parse(read(file));
const epoch = '2026-12-01T12:00:00Z';
const latest = { id: '2026-12-01', generatedAt: epoch };
const forbidden = /\$600 off|\d+\s*%\s*off|black friday|cyber week|steam next fest|something for every tech enthusiast|could reshape|highlights potential/i;

test('digest selection rejects deals, consumer gaming and ineligible publication dates before ranking', () => {
  const candidates = [
    ['Grab an AMD gaming PC for $600 off', 'An AMD GPU and a new CPU.'],
    ['A GPU bundle is 30 % off during Cyber Week', 'An accelerator for development.'],
    ['Black Friday coupons for developer tools', 'An open-source compiler.'],
    ['A GPU workstation deal', 'A new accelerator.'],
    ['GPU server sale for development teams', 'A fresh SDK.'],
    ['Valve cancels Steam Next Fest', 'Developers are preparing for the next event.'],
    ['Steam Deck game promos use AMD graphics', 'A Linux device.'],
    ['Godot releases console porting tools', 'The open-source engine adds a kit for developers.'],
    ['Linux fixes a KVM vulnerability', 'The update repairs guest isolation in shared hosts.'],
    ['New CPU memory controller', 'The team reports bandwidth under load.', '2026-12-02T00:00:00Z'],
    ['Open-source compiler update', 'The tool emits diagnostics.', '2026-11-18T00:00:00Z'],
    ['New SDK for server operators', 'It changes deployment behaviour.', 'invalid'],
  ].map(([title, summary, published = epoch], index) => ({
    title, summary, published, source: 'Example', link: 'https://example.test/article-' + index,
  }));

  const sections = curateDigest(candidates, { end: Date.parse(epoch) });
  assert.deepEqual(sections.flatMap(({ items }) => items.map(({ title }) => title)).sort(), [
    'Godot releases console porting tools',
    'Linux fixes a KVM vulnerability',
  ]);
  const edition = makeDigestEdition(latest, sections);
  assert.equal(edition.itemCount, 2);
  assert.doesNotMatch(edition.markdown + edition.thread.join('\n'), forbidden);
  assert.equal(digestSummary('This could reshape everything. The patch repairs guest isolation.'), 'The patch repairs guest isolation.');
});

test('the masthead has an accessible icon-only home link and marks the active section', () => {
  for (const [file, current] of [
    ['index', null], ['feed', '/feed'], ['blog', '/blog'], ['engine', '/engine'], ['digests', '/digests'],
  ]) {
    const { document } = new JSDOM(read(`public/${file}.html`)).window;
    const mast = document.querySelector('header.mast');
    const home = mast.querySelector('a[href="/"]');
    const mark = home.querySelector('svg.wordmark-mark');
    assert.equal(mark.querySelectorAll('rect[fill="currentColor"]').length, 3, file);
    assert.ok(mark.querySelector('circle[fill="#10B981"]'), file);
    assert.equal(home.textContent.trim(), '', file);
    assert.match(home.getAttribute('aria-label'), /Signal Tech home/, file);
    assert.ok(mast.querySelector('button#themeToggle[aria-label]'), file);
    assert.deepEqual([...mast.querySelectorAll('a[aria-current="page"]')].map(a => a.getAttribute('href')),
      current ? [current] : [], file);
  }
});

test('the mobile drawer places the Blog link directly below Engine', () => {
  const { document } = new JSDOM(read('public/feed.html')).window;
  const engine = document.querySelector('#filters #drawerEngineNav');
  const blog = engine.nextElementSibling;
  assert.equal(blog.getAttribute('href'), '/blog');
  assert.equal(blog.textContent, 'Blog');
  assert.ok(blog.classList.contains('top-nav-item'));
});

test('the static digest archive renders the masthead, topic tracks and sponsor fallback', () => {
  const index = readJson('public/digests/index.json');
  const [entry] = index;
  const data = readJson('public/digests/' + entry.id + '.json');
  const chrome = readChrome(read('public/digests.html'));
  const empty = digestPage(chrome, entry, data, index, activeSponsorSlot('digest', { digest: null }));
  const sponsor = activeSponsorSlot('digest', { digest: { name: 'Acme Compute', url: 'https://acme.test/', tagline: 'GPU capacity for inference' } });
  const featured = digestPage(chrome, entry, data, index, sponsor);
  const { document } = new JSDOM(featured).window;
  assert.equal(document.querySelector('h1').textContent, 'Signal Weekly');
  assert.equal(document.querySelectorAll('.edition-story').length, entry.itemCount);
  assert.match(document.querySelector('.edition-glance').textContent, /Chips & Compute/);
  assert.equal(document.querySelectorAll('#digestList a').length, index.length);
  assert.equal(document.querySelector('#digestList a[aria-current="page"]').getAttribute('href'), '/digests/' + entry.id);
  assert.equal(document.querySelector('.sponsor-digest .sponsor-label').textContent, 'Sponsored');
  assert.ok(document.querySelector('.sponsor-digest a').relList.contains('sponsored'));
  assert.doesNotMatch(empty, /sponsor-digest/);
  assert.equal(activeSponsorSlot('digest', { digest: { name: 'Acme', url: 'http://acme.test/' } }), '');
  assert.match(empty, /Friday Signal Briefing/);
  assert.match(read('public/digests.html'), /data-digest-id="2026-\d{2}-\d{2}"/);
});

test('published digest data, share threads and HTML use the curated counts and topics', () => {
  for (const { id, itemCount } of readJson('public/digests/index.json')) {
    const { markdown, thread } = readJson('public/digests/' + id + '.json');
    const page = read('public/digests/' + id + '.html');
    const parsed = parseDigest(markdown);
    assert.ok(parsed.intro.length, id);
    assert.equal(parsed.sections.flatMap(({ items }) => items).length, itemCount, id);
    assert.doesNotMatch(markdown + '\n' + thread.join('\n') + '\n' + page, forbidden, id);
    assert.equal((page.match(/class="edition-story"/g) || []).length, itemCount, id);
    assert.match(page, /id="cloudflare-web-analytics"/);
  }
});

test('guide filters preserve source links and expose working article anchors', () => {
  const { window } = new JSDOM(read('public/blog.html'), {
    url: 'https://signaltechnews.com/blog',
    runScripts: 'outside-only',
  });
  const { document } = window;
  const visible = () => [...document.querySelectorAll('[data-guide-topic]:not([hidden])')];
  const cards = visible();
  assert.ok(cards.length >= 10);
  assert.ok(document.querySelector('.guide-feature-layout .guide-feature-tool a[href="/engine"]'));
  assert.equal(document.querySelector('.guide-topics').getAttribute('role'), 'group');
  assert.equal(document.querySelector('.guide-filters fieldset'), null);
  for (const card of cards) {
    const href = card.querySelector('h2 a').getAttribute('href');
    const article = new JSDOM(read('public' + href + '.html')).window.document;
    assert.equal(article.querySelector('.mast-link[aria-current="location"]').getAttribute('href'), '/blog');
    assert.ok(article.querySelector('.guide-takeaway'));
    assert.ok(article.querySelector('.guide-resources a[href="/engine"]'));
    const related = [...article.querySelectorAll('.guide-related a')].map(link => link.getAttribute('href'));
    assert.equal(new Set(related).size, 2);
    for (const url of related) {
      assert.notEqual(url, href);
      assert.ok(cards.some(other => other.dataset.guideTopic === card.dataset.guideTopic &&
        other.querySelector('h2 a').getAttribute('href') === url), url);
    }
    for (const link of article.querySelectorAll('.guide-toc a')) {
      assert.ok(article.getElementById(link.hash.slice(1)), href + ' ' + link.hash);
    }
    assert.ok(article.querySelector('#cloudflare-web-analytics'));
  }
  window.eval(read('public/assets/bookmarks.js'));
  window.eval(read('public/assets/blog.js'));
  cards[0].querySelector('.guide-bookmark').click();
  const saved = document.querySelector('[data-topic-filter="saved"]');
  assert.match(saved.textContent, /Saved\s*\(1\)/);
  saved.click();
  assert.deepEqual(visible(), [cards[0]]);
  cards[0].querySelector('.guide-bookmark').click();
  assert.equal(visible().length, 0);
  document.querySelector('[data-topic-filter="compute"]').click();
  assert.ok(visible().length > 0 && visible().every((card) => card.dataset.guideTopic === 'compute'));
  document.querySelector('[data-topic-filter="all"]').click();
  assert.equal(visible().length, cards.length);
  const search = document.querySelector('[data-guide-query]');
  search.value = 'unlisted workload to exercise the empty result';
  search.dispatchEvent(new window.Event('input'));
  assert.equal(visible().length, 0);
  assert.equal(document.querySelector('[data-guide-empty]').hidden, false);
  const clear = document.querySelector('[data-guide-clear]');
  assert.equal(clear.hidden, false);
  clear.click();
  assert.equal(search.value, '');
  assert.equal(document.activeElement, search);
  assert.equal(clear.hidden, true);
  assert.equal(visible().length, cards.length);
  window.close();
});

test('service worker precaches edition and guide URLs with clean and trailing-slash aliases', () => {
  const context = vm.createContext({
    URL,
    self: {
      registration: { scope: 'https://signaltechnews.com/' },
      location: { origin: 'https://signaltechnews.com' },
      addEventListener() {},
    },
  });
  vm.runInContext(read('public/sw.js'), context);
  const [entry] = readJson('public/digests/index.json');
  for (const page of ['/digests', '/digests/' + entry.id, '/blog', '/blog/hosted-llm-apis-vs-dedicated-gpus']) {
    assert.equal(context.precachedPageKey(new URL(page + '/', 'https://signaltechnews.com')), 'https://signaltechnews.com' + page + '.html');
    assert.ok(read('public/sitemap.xml').includes('<loc>https://signaltechnews.com' + page + '</loc>'));
  }
  assert.equal(context.precachedPageKey(new URL('/blog/index.html', 'https://signaltechnews.com')), 'https://signaltechnews.com/blog.html');
  assert.equal(
    context.precachedPageKey(new URL('/blog/hosted-llm-apis-vs-dedicated-gpus/index.html', 'https://signaltechnews.com')),
    'https://signaltechnews.com/blog/hosted-llm-apis-vs-dedicated-gpus.html',
  );
  const revision = (file) => createHash('sha256').update(read('public/assets/' + file)).digest('hex').slice(0, 12);
  const css = '/assets/publication.css?v=' + revision('publication.css');
  const storyCss = '/assets/story-cards.css?v=' + revision('story-cards.css');
  const script = '/assets/blog.js?v=' + revision('blog.js');
  const shell = vm.runInContext('SHELL', context);
  assert.ok(shell.includes('.' + css));
  assert.ok(shell.includes('.' + storyCss));
  assert.ok(shell.includes('.' + script));
  assert.ok(read('public/blog.html').includes(`src="${script}"`));
  for (const file of ['digests.html', 'digests/' + entry.id + '.html', 'blog.html', 'blog/hosted-llm-apis-vs-dedicated-gpus.html']) {
    assert.ok(read('public/' + file).includes(`rel="stylesheet" href="${css}"`), file);
  }
  assert.ok(read('public/feed.html').includes(`rel="stylesheet" href="${storyCss}"`));
  for (const file of ['blog.html', 'blog/hosted-llm-apis-vs-dedicated-gpus.html']) {
    assert.ok(read('public/' + file).includes(`rel="stylesheet" href="${storyCss}"`), file);
  }
});
