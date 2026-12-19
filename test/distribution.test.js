import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parseStringPromise } from 'xml2js';
import { JSDOM } from 'jsdom';

const root = new URL('../public/', import.meta.url);
const site = 'https://signaltechnews.com';
const articles = ['blog', 'issues'].flatMap(dir => readdirSync(new URL(dir + '/', root))
  .filter(name => name.endsWith('.html')).map(name => dir + '/' + name.slice(0, -5)));

test('RSS contains every published guide and issue once, newest first', async () => {
  const { rss } = await parseStringPromise(readFileSync(new URL('rss.xml', root)));
  assert.equal(rss.$.version, '2.0');
  const [channel] = rss.channel;
  assert.equal(channel['atom:link'][0].$.href, site + '/rss.xml');
  const urls = articles.map(path => site + '/' + path);
  assert.deepEqual(channel.item.map(item => item.link[0]).sort(), urls.sort());
  let previous = Infinity;
  for (const item of channel.item) {
    assert.ok(item.title[0].trim() && item.description[0].trim());
    assert.equal(item.guid[0]._, item.link[0]);
    const date = Date.parse(item.pubDate[0]);
    assert.ok(Number.isFinite(date) && date <= previous);
    previous = date;
  }
});

test('share metadata points to a distinct 1200×630 PNG for each route', () => {
  const images = new Set();
  for (const route of ['index', 'feed', 'blog', 'issues', ...articles]) {
    const html = readFileSync(new URL(route + '.html', root), 'utf8');
    const head = JSDOM.fragment(html.split('</head>')[0]);
    const meta = key => head.querySelector(`meta[name="${key}"],meta[property="${key}"]`)?.content;
    assert.ok(head.querySelector('title').textContent && meta('description') && meta('og:title') && meta('og:description'), route);
    assert.equal(meta('twitter:card'), 'summary_large_image');
    assert.equal(meta('twitter:image'), meta('og:image'));
    const image = new URL(meta('og:image'));
    assert.equal(image.origin, site);
    assert.ok(!images.has(image.href), route);
    images.add(image.href);
    const png = readFileSync(new URL(image.pathname.slice(1), root));
    assert.equal(png.toString('ascii', 1, 4), 'PNG');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
    assert.equal(head.querySelector('link[type="application/rss+xml"]').href, site + '/rss.xml');
  }
});
