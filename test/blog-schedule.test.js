import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  SITE, blogIndexPage, blogPostPage, buildFeed, isBlogPublished, loadBlogPosts, readChrome,
} from '../scripts/build-static-pages.js';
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
