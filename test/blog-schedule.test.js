import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  SITE, blogIndexPage, blogPostPage, buildFeed, isBlogPublished, loadBlogPosts, readBlogPostSources, readChrome,
} from '../scripts/build-static-pages.js';
import { parseFrontMatter } from '../scripts/lib/blog-markdown.js';
import { findBlogScheduleProblems } from '../scripts/verify-blog-schedule.js';

const winterBefore = new Date('2026-12-05T08:59:59Z');
const winterPublish = new Date('2026-12-05T09:00:00Z');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blog-schedule-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writePost(dir, file, frontMatter = '') {
  fs.writeFileSync(path.join(dir, file), `---\n${frontMatter}\n---\n\nExample article.\n`);
}

test('posts become due at 10:00 Warsaw in winter and summer', () => {
  assert.equal(isBlogPublished('2026-12-05', winterBefore), false);
  assert.equal(isBlogPublished('2026-12-05', winterPublish), true);
  assert.equal(isBlogPublished('2026-07-01', new Date('2026-07-01T07:59:59Z')), false);
  assert.equal(isBlogPublished('2026-07-01', new Date('2026-07-01T08:00:00Z')), true);
  assert.equal(isBlogPublished('2026-12-05', new Date('2026-12-06T00:00:00+01:00')), true);
  assert.throws(() => isBlogPublished('2026-12-05', new Date('invalid')), /valid Date/);
});

test('the blog loader honours the publish date, excludes drafts and keeps its sort order', (t) => {
  const dir = tempDir(t);
  writePost(dir, '2026-12-02-scheduled.md', 'date: 2026-12-05');
  writePost(dir, '2026-12-04-draft.md', 'draft: true');
  writePost(dir, '2026-12-03-zebra.md');
  writePost(dir, '2026-12-03-apple.md', 'date: invalid');
  writePost(dir, '2000-01-01-old.md');

  const slugs = (options) => loadBlogPosts(dir, options).map(({ slug }) => slug);
  assert.deepEqual(slugs({ now: winterBefore }), ['apple', 'zebra', 'old']);
  assert.deepEqual(slugs({ now: winterPublish }), ['scheduled', 'apple', 'zebra', 'old']);
  assert.ok(slugs().includes('old'));
  assert.ok(!slugs().includes('draft'));
});

test('future guides do not enter the index, adjacent links or feed until due', (t) => {
  const dir = tempDir(t);
  writePost(dir, '2026-12-05-scheduled.md');
  writePost(dir, '2026-12-02-previous.md');
  const chrome = readChrome(fs.readFileSync(new URL('../public/digests.html', import.meta.url), 'utf8'));

  const before = loadBlogPosts(dir, { now: winterBefore });
  assert.doesNotMatch(blogIndexPage(chrome, before), /\/blog\/scheduled/);
  assert.doesNotMatch(blogPostPage(chrome, before[0], before), /\/blog\/scheduled|rel="next"/);
  assert.doesNotMatch(buildFeed([], [], before), /\/blog\/scheduled/);

  const after = loadBlogPosts(dir, { now: winterPublish });
  assert.match(blogIndexPage(chrome, after), /href="\/blog\/scheduled"/);
  assert.match(blogPostPage(chrome, after[1], after), /rel="next" href="\/blog\/scheduled"/);
  assert.match(blogPostPage(chrome, after[0], after), /rel="prev" href="\/blog\/previous"/);
  const feed = buildFeed([], [], after);
  assert.ok(feed.includes(`<link>${SITE}/blog/scheduled</link>`));
  assert.ok(feed.includes('<pubDate>Sat, 05 Dec 2026 09:00:00 GMT</pubDate>'));
});

test('the verifier identifies a missing due page and a leaked future page or link', (t) => {
  const root = tempDir(t);
  const contentDir = path.join(root, 'content', 'blog');
  const publicDir = path.join(root, 'public');
  fs.mkdirSync(contentDir, { recursive: true });
  fs.mkdirSync(path.join(publicDir, 'blog'), { recursive: true });
  writePost(contentDir, '2026-12-05-due.md');
  writePost(contentDir, '2026-12-08-future.md');
  writePost(contentDir, '2026-12-01-draft.md', 'draft: true');

  fs.writeFileSync(path.join(publicDir, 'blog.html'), '<a href="/blog/due">Due</a>');
  fs.writeFileSync(path.join(publicDir, 'feed.xml'), `<link>${SITE}/blog/due</link>`);
  fs.writeFileSync(path.join(publicDir, 'sitemap.xml'), `<loc>${SITE}/blog/due</loc><loc>${SITE}/blog/future</loc>`);
  fs.writeFileSync(path.join(publicDir, 'sw.js'), 'const GUIDE_PAGES = ["./blog/due.html"];');
  fs.writeFileSync(path.join(publicDir, 'blog', 'future.html'), '<h1>Future</h1>');

  assert.deepEqual(findBlogScheduleProblems({ root, now: winterPublish }), [
    'due: missing from public/blog/due.html',
    'future: visible before its publish time in public/blog/future.html',
    'future: visible before its publish time in public/sitemap.xml',
  ]);
});

const sitePages = new Set([
  '/', '/blog', '/engine', '/toolkit', '/issues', '/digests', '/about', '/editorial', '/methodology', '/advertise',
]);

function checkArticleLink(href, date, datesBySlug, name) {
  const context = `${name} links to ${href}`;
  assert.match(href, /^(?:\/(?!\/)|https:\/\/)/i, context);
  const url = new URL(href, SITE);
  if (href.startsWith('/')) assert.equal(url.origin, SITE, context);
  if (url.origin !== SITE) return;

  assert.ok(!href.includes('#'), context);
  if (url.pathname === '/engine' && url.search) {
    assert.ok(['chat', 'rag', 'coding'].includes(url.searchParams.get('workload')), context);
    return;
  }
  assert.equal(url.search, '', context);
  const blog = /^\/blog\/([a-z0-9-]+)$/.exec(url.pathname);
  if (blog) {
    assert.ok(datesBySlug.get(blog[1]) < date, `${context} before that post is published`);
    return;
  }
  assert.ok(sitePages.has(url.pathname), context);
}

test('the seven December articles meet the schedule and editorial requirements', () => {
  const dates = ['05', '08', '11', '14', '17', '20', '23'].map((day) => `2026-12-${day}`);
  const contentDir = fileURLToPath(new URL('../content/blog', import.meta.url));
  const names = fs.readdirSync(contentDir).filter((name) => {
    const date = name.slice(0, 10);
    return name.endsWith('.md') && date >= dates[0] && date <= dates.at(-1);
  }).sort();
  assert.deepEqual(names.map((name) => name.slice(0, 10)), dates);
  const datesBySlug = new Map(readBlogPostSources(contentDir).map(({ slug, date }) => [slug, date]));
  const testingClaims = /\b(we|I) (tested|ran|benchmarked|measured)\b|in our (tests|benchmarks)/i;
  const americanSpellings = /\b(optimiz|behavior|analyz|organiz|prioritiz|standardiz|customiz|utiliz|minimiz|maximiz|summariz|recogniz|normaliz|serializ|authoriz|initializ|synchroniz|favorit|color)\w*|\bcenter(s|ed)?\b|\bcatalog\b/i;

  for (const name of names) {
    assert.match(name, /^\d{4}-\d{2}-\d{2}-[a-z0-9-]+\.md$/);
    const { meta, body } = parseFrontMatter(fs.readFileSync(path.join(contentDir, name), 'utf8'));
    assert.equal(meta.date, name.slice(0, 10), name);
    assert.equal(meta.draft, false, name);
    assert.equal(meta.byline, 'Innocent Ncube, based in Poland', name);
    assert.ok(meta.description.length >= 120 && meta.description.length <= 175, `${name}: description length`);
    assert.ok(meta.tags.length >= 3 && meta.tags.length <= 5, `${name}: tag count`);

    const text = body.replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[ \t]*$/gm, '');
    const linkPattern = /\[([^\]]+)\]\(([^)\s]+)\)/g;
    const links = [...text.matchAll(linkPattern)];
    assert.ok(links.some(([, , href]) => href === '/toolkit'), `${name}: missing toolkit link`);
    for (const [, , href] of links) checkArticleLink(href, meta.date, datesBySlug, name);

    const visible = text.replace(linkPattern, '$1').replace(/https?:\/\/[^\s<>()]+/gi, '');
    const words = visible.match(/[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
    assert.ok(words >= 1000 && words <= 1350, `${name}: ${words} words`);
    const prose = `${meta.title}\n${meta.description}\n${visible}`.replace(/`[^`\n]*`/g, '');
    assert.doesNotMatch(prose, testingClaims, name);
    assert.doesNotMatch(prose, americanSpellings, name);
  }
});
