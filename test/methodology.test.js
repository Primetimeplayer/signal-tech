import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FEEDS as NEWS_FEEDS } from '../scripts/fetch-news.js';
import { FEEDS as REVIEW_FEEDS } from '../scripts/fetch-reviews.js';
import { CATEGORIES } from '../scripts/fetch-papers.js';
import { SUBREDDITS } from '../scripts/fetch-reddit.js';

test('methodology page lists configured sources and the real score', () => {
  const html = fs.readFileSync(new URL('../public/methodology.html', import.meta.url), 'utf8');
  assert.match(html, /rel="canonical" href="https:\/\/signaltechnews\.com\/methodology"/);
  assert.match(html, /Innocent Ncube, based in Poland/);
  assert.match(html, /no boosts for particular people or companies/);
  assert.match(html, /simple score that favours recent stories/);
  assert.doesNotMatch(html, /scripts\/fetch-news\.js|score\.js|\+28/);
  assert.match(html, /Why it matters/);
  assert.ok(html.includes(`News feeds (${NEWS_FEEDS.length})`));
  assert.equal(html.includes('nasa.gov'), false);
  assert.equal(html.includes('spacenews.com'), false);
  for (const feed of NEWS_FEEDS) {
    assert.ok(html.includes(`href="${feed.pageUrl || feed.url}"`), feed.name);
    if (feed.pageUrl) assert.ok(!html.includes(`href="${feed.url}"`), feed.name);
  }
  for (const feed of REVIEW_FEEDS) assert.ok(html.includes(feed.url), feed.name);
  for (const code of CATEGORIES) assert.ok(html.includes(code), code);
  for (const sub of SUBREDDITS) assert.ok(html.includes(`r/${sub}`), sub);
  assert.equal(html.includes('Hacker News'), false);
  assert.match(html, /action="\/form\/subscribe"/);
  assert.doesNotMatch(html, /embeds\.beehiiv\.com\/[^"\s]*\/subscribe/);
});

test('advertise page counts the configured feeds, paper categories and communities', () => {
  const html = fs.readFileSync(new URL('../public/advertise.html', import.meta.url), 'utf8');
  const count = NEWS_FEEDS.length + REVIEW_FEEDS.length + CATEGORIES.length + SUBREDDITS.length;
  assert.ok(html.includes(`Configured sources</a></dt><dd>${count}</dd>`));
});
