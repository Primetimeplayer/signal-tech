import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { mergeArchive, withLatestIssue } from '../scripts/build-static-pages.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (file) => fs.readFileSync(path.resolve(__dirname, '../public', file), 'utf8');
const html = read('index.html');
const archive = JSON.parse(read('data/issue-archive.json'));
const feedHtml = read('feed.html');
const clean = (value) => value.replace(/\s+/g, ' ').trim();

test('home page has exactly one h1, the dev-native hero headline', () => {
  const { document } = new JSDOM(html).window;
  const h1s = document.querySelectorAll('h1');
  assert.equal(h1s.length, 1, `Expected one h1 on the home page, found ${h1s.length}`);
  assert.equal(h1s[0].id, 'heroTitle');
  assert.equal(clean(h1s[0].textContent),
    'Production AI engineering math, inference benchmarks, and the 5-minute Friday briefing.');
  assert.equal(clean(document.querySelector('.hero-sub').textContent),
    'Practical LLM cost breakdowns, Signal Engine updates, and weekly chip/dev-tool takeaways for engineers shipping AI systems.');
  assert.ok(document.querySelector('header .brand'), 'Wordmark must be present');
  assert.equal(document.querySelectorAll('h1 .brand, h1.wordmark').length, 0, 'Wordmark must not be an h1');
  assert.equal(document.querySelectorAll('.mast a[href="/advertise"]').length, 0, 'Advertise stays out of the top nav');
  assert.ok(document.querySelector('footer a[href="/advertise"]'), 'Sponsorships link stays in the footer');
  assert.match(document.querySelector('footer a[href="/advertise"]').textContent, /Sponsorships/);
});

test('hero has a one-field inline signup form, secondary links and the checklist note', () => {
  const { document } = new JSDOM(html).window;
  const hero = document.getElementById('heroTitle').closest('section');
  const form = hero.querySelector('form.signup-form[data-signup-form]');
  assert.ok(form, 'Hero inline signup form must exist');
  assert.equal(form.getAttribute('action'), '/form/subscribe');
  assert.equal(form.getAttribute('method'), 'post');
  assert.equal(form.querySelectorAll('input[type="email"]').length, 1, 'Hero form is a single email field');
  assert.ok(form.querySelector('input.signup-hp[name="website"][tabindex="-1"][autocomplete="off"][aria-hidden="true"]'),
    'Hero form has the hidden honeypot');
  assert.equal(form.querySelector('[name="utm_source"]').value, 'signaltechnews');
  assert.equal(form.querySelector('[name="utm_medium"]').value, 'home_hero');
  assert.ok(form.querySelector('button[type="submit"]'));
  assert.ok(form.querySelector('.signup-status[role="status"]'));
  assert.equal(hero.querySelectorAll('a[href*="beehiiv"], a[href*="/subscribe"]').length, 0,
    'Hero must not send the reader off-domain to beehiiv');
  assert.equal(/Or subscribe on beehiiv/i.test(html), false);

  const links = [...hero.querySelectorAll('.hero-links a')];
  assert.deepEqual(links.map((link) => link.getAttribute('href')), ['/engine', `/issues/${archive.issues[0].date}`]);
  assert.match(links[0].textContent, /^Launch Signal Engine/);
  assert.match(links[1].textContent, /^Read Latest Issue/);
  assert.match(clean(document.body.textContent), /subscribing unlocks the free AI Engineering Decision Checklists/i);
});

test('the hero and briefing card follow the newest issue on publication', () => {
  const next = { issueNumber: 99, date: '2099-01-02', title: 'Cost & capacity', stories: [{ headline: 'A new story' }] };
  const [latest] = mergeArchive(archive, [next]).issues;
  const updated = withLatestIssue(html, latest);
  const { document } = new JSDOM(updated).window;
  const card = document.querySelector('.issue-strip .issue-card');
  assert.equal(document.querySelector('.hero-links a:last-child').getAttribute('href'), '/issues/2099-01-02');
  assert.equal(card.querySelector('a').getAttribute('href'), '/issues/2099-01-02');
  assert.equal(card.querySelector('h3').textContent, next.title);
  assert.match(card.textContent, /#99/);
  assert.equal(card.querySelector('time').dateTime, next.date);
  assert.equal(withLatestIssue(updated, archive.issues[0]), html);
});

test('the news desk lives on /feed and stays out of the homepage hero', () => {
  const home = new JSDOM(html).window.document;
  assert.ok(home.querySelector('.mast a[href="/feed"]'), 'Nav has a Live Feed link');
  assert.match(home.querySelector('.mast a[href="/feed"]').textContent, /Live Feed/);
  assert.ok(home.querySelector('main a[href="/feed"]'), 'Homepage links to the Live Feed below the fold');
  assert.equal(home.getElementById('feed'), null, 'Homepage must not render the live feed grid');
  assert.equal(html.includes('feed-cache.js'), false, 'Homepage must not load feed scripts');
  assert.equal(html.includes('/assets/home.js'), false, 'Homepage must not load the dashboard bundle');

  const feed = new JSDOM(feedHtml).window.document;
  assert.equal(feed.querySelector('link[rel="canonical"]').getAttribute('href'), 'https://signaltechnews.com/feed');
  assert.ok(feed.querySelector('.mast a[href="/feed"]'));
  assert.ok(feed.querySelector('#feedIntro form[data-signup-form]'));
  assert.equal(feed.querySelector('.home-intro'), null);
  assert.doesNotMatch(feed.body.textContent, /Signal Tech is a tech news dashboard for people who build software/);
  assert.ok(feed.querySelector('#feedFilters #sourceTrigger'));
  assert.ok(feed.querySelector('#feedFilters #dateTrigger'));
  assert.ok(feed.getElementById('feed'), '/feed renders the news desk');
  assert.match(feedHtml, /src="\/?assets\/home\.js/);
  assert.match(feedHtml, /src="\/?feed-cache\.js"/);
  assert.match(feedHtml, /<title>[^<]*Live Feed[^<]*Friday Signal Briefing · Signal Tech<\/title>/);
});

test('homepage ships signup assets, per-page OG card and no tracking or cookie banner', () => {
  const { document } = new JSDOM(html).window;
  assert.match(html, /href="\/assets\/homepage\.css/);
  assert.match(html, /href="\/assets\/signup\.css/);
  assert.match(html, /src="\/assets\/signup\.js/);
  assert.match(document.title, /Friday Signal Briefing · Signal Tech/);
  assert.ok(document.querySelector('meta[name="description"]').content.length > 50);
  assert.equal(document.querySelector('link[rel="canonical"]').getAttribute('href'), 'https://signaltechnews.com/');
  assert.equal(document.querySelector('meta[property="og:site_name"]').content, 'Friday Signal Briefing · Signal Tech');
  assert.equal(document.querySelector('meta[property="og:image"]').content, 'https://signaltechnews.com/assets/og-home.png');
  assert.equal(document.querySelector('meta[name="twitter:image"]').content, 'https://signaltechnews.com/assets/og-home.png');

  for (const source of [html, feedHtml]) {
    assert.doesNotMatch(source, /googletagmanager|gtag\(|G-X1DTQNYD9T/i);
    assert.doesNotMatch(source, /cookieBanner|Accept All|Essential Only|cookie-banner/i);
    assert.doesNotMatch(source, /SignalTech\.News@gmail\.com/);
  }
});
