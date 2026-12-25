import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { mdToHtml } from '../scripts/lib/blog-markdown.js';
import { prepareIssueHtml } from '../scripts/build-static-pages.js';
import { verifyIssuePages } from '../scripts/verify-issue-pages.js';

const root = new URL('../', import.meta.url);
const read = (file) => fs.readFileSync(new URL(file, root), 'utf8');
const readJson = (file) => JSON.parse(read(file));
const clean = (value) => value.replace(/\s+/g, ' ').trim();
const TITLE = 'Why a 29% Utilization Miss Erases the Dedicated GPU Win Band';
const DATE = '2026-12-23';
const ISSUE_URL = `https://signaltechnews.com/issues/${DATE}`;

const SOURCES = [
  {
    title: 'Google coughs up $1B payout after switching Gemini on for kids',
    link: 'https://www.theregister.com/legal/2026/12/17/google-coughs-up-1b-payout-after-switching-gemini-on-for-kids/5317278',
  },
  {
    title: 'How Anthropic is Eating IT Services and Niche AI Apps',
    link: 'https://www.theinformation.com/articles/anthropic-eating-services-niche-ai-apps',
  },
  {
    title: 'Security Updates for All Five PHP Branches From 8.2 to 8.6 Fix Five Critical Vulnerabilities',
    link: 'https://joho-todai.com/en/php-8-2-8-6-security-update-5-vulnerabilities/',
  },
];

test('Issue #11 is in the issue card and archive schema with real news sources and verified numbers', () => {
  const signal = readJson('public/data/signal-issues.json');
  const issue = signal.issues.find((item) => item.issueNumber === 11);
  assert.ok(issue);
  assert.equal(issue.date, DATE);
  assert.equal(issue.title, TITLE);
  assert.equal(issue.url, ISSUE_URL);
  assert.equal(issue.stories.length, 3);
  for (const story of issue.stories) assert.ok(story.whyItMatters.length <= 110);
  assert.ok(signal.issues.some((item) => item.issueNumber === 11));
  assert.ok(signal.issues[0].issueNumber >= 11);

  const archive = readJson('public/data/issue-archive.json');
  const archived = archive.issues.find((item) => item.issueNumber === 11);
  assert.ok(archived);
  assert.equal(archived.date, DATE);
  assert.equal(archived.title, TITLE);
  assert.equal(archived.url, ISSUE_URL);
  assert.ok(archive.issues.some((item) => item.issueNumber === 11));
  assert.ok(archive.issues[0].issueNumber >= 11);
  assert.match(archived.html, /Early holiday edition — sending Wednesday, Dec 23 instead of Christmas Day\./);

  const html = prepareIssueHtml(archived.html);
  for (const phrase of [
    '$0.000195 per request',
    '$784.80 per month',
    '134,154 requests per day',
    '$784.8009',
    '~188,070 requests per day',
    '~$315.41 per month',
    '190,000 requests per day',
    '$1,111.50',
    '$1,569.60',
    '29% lower',
    '~134,000 requests per day',
    'waiting-request queue depth plus p95 TTFT',
    'static concurrency cap',
    'KV cache',
    'cooldown or hysteresis window',
    'prefix-cache locality',
    'replica #2',
  ]) assert.ok(html.includes(phrase), phrase);

  assert.equal((html.match(/What breaks in production:/g) || []).length, 3);
  assert.equal((html.match(/Cost impact:/g) || []).length, 3);

  const news = readJson('public/data/news.json').items;
  for (const source of SOURCES) {
    const item = news.find((candidate) => candidate.link === source.link);
    // The live dashboard feed rotates over time. When a source is still in the
    // feed its title must match; the archived issue always keeps the original.
    if (item) assert.equal(item.title, source.title);
    assert.match(source.link, /^https:\/\//);
    assert.ok(archived.html.includes(source.title), source.title);
    assert.ok(archived.html.includes(source.link), source.link);
  }

  const { document } = new JSDOM(html).window;
  try {
    const links = [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'));
    const engine = links.find((href) => href.startsWith('https://signaltechnews.com/engine?'));
    const guide = links.find((href) => href.startsWith('https://signaltechnews.com/blog/hosted-llm-apis-vs-dedicated-gpus'));
    assert.ok(engine);
    assert.ok(guide);
    const engineUrl = new URL(engine);
    for (const [key, value] of Object.entries({ workload: 'chat', reqs: '150000', in: '1000', out: '300', tier: 'small', privacy: 'cloud', utm_source: 'friday-signal', utm_medium: 'email', utm_campaign: 'issue-11' })) {
      assert.equal(engineUrl.searchParams.get(key), value, key);
    }
    const guideUrl = new URL(guide);
    assert.equal(guideUrl.searchParams.get('utm_source'), 'friday-signal');
    assert.equal(guideUrl.searchParams.get('utm_medium'), 'email');
    assert.equal(guideUrl.searchParams.get('utm_campaign'), 'issue-11');
    assert.ok(links.includes('https://docs.vllm.ai/en/latest/benchmarking/cli/'));
    assert.ok(links.includes(SOURCES[0].link));
  } finally {
    document.defaultView.close();
  }
});

test('Issue #11 has a static page, archive card, sitemap entry, feed entry and matching OG PNG', () => {
  const pageHtml = read(`public/issues/${DATE}.html`);
  const { document } = new JSDOM(pageHtml).window;
  try {
    assert.equal(document.querySelector('h1.page-title').textContent, TITLE);
    assert.equal(document.querySelector('link[rel="canonical"]').getAttribute('href'), ISSUE_URL);
    assert.equal(document.querySelector('meta[property="og:image"]').content, 'https://signaltechnews.com/assets/og-issue-11.png');
    assert.equal(document.querySelector('meta[property="og:image:width"]').content, '1200');
    assert.equal(document.querySelector('meta[property="og:image:height"]').content, '630');
    assert.equal(document.querySelector('meta[name="twitter:image"]').content, 'https://signaltechnews.com/assets/og-issue-11.png');
    const graph = JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent)['@graph'];
    const article = graph.find((item) => item['@type'] === 'Article');
    assert.equal(article.image, 'https://signaltechnews.com/assets/og-issue-11.png');
    assert.equal(article.url, ISSUE_URL);
    assert.match(clean(document.querySelector('.issue-body').textContent), /Early holiday edition — sending Wednesday, Dec 23 instead of Christmas Day\./);
    const glance = [...document.querySelectorAll('.week-glance li')].map((item) => clean(item.textContent));
    assert.equal(glance.length, 5);
    assert.ok(glance.every((item) => !/What breaks in production:|Cost impact:/.test(item)));
    assert.ok(glance.some((item) => /vLLM benchmark CLI/.test(item)));
  } finally {
    document.defaultView.close();
  }

  const issuesIndex = new JSDOM(read('public/issues.html')).window.document;
  const card = issuesIndex.querySelector(`a[href="/issues/${DATE}"]`);
  assert.ok(card);
  assert.match(clean(card.textContent), /Issue #11/);
  assert.match(clean(card.textContent), /29% Utilization Miss Erases the Dedicated GPU Win Band/);
  issuesIndex.defaultView.close();

  const home = new JSDOM(read('public/index.html')).window.document;
  assert.equal(clean(home.querySelector('h1#heroTitle').textContent), 'Production AI engineering math, inference benchmarks, and the 5-minute Friday briefing.');
  const newest = readJson('public/data/issue-archive.json').issues[0];
  assert.ok(home.querySelector(`main a[href="/issues/${newest.date}"]`));
  const homeCard = [...home.querySelectorAll('.issue-card')].find((item) => /Latest issue/.test(item.textContent));
  assert.ok(homeCard);
  assert.match(clean(homeCard.textContent), new RegExp(`Latest issue · #${newest.issueNumber} ·`));
  const readIssue = homeCard.querySelector(`a[href="/issues/${newest.date}"]`);
  assert.ok(readIssue);
  assert.match(clean(readIssue.textContent), new RegExp(`Read issue #${newest.issueNumber}`));
  home.defaultView.close();

  assert.match(read('public/sitemap.xml'), new RegExp(`<loc>${ISSUE_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</loc>`));
  const feed = read('public/feed.xml');
  assert.ok(feed.includes(`<link>${ISSUE_URL}</link>`));
  assert.ok(feed.includes(`<title>Issue #11: ${TITLE}</title>`));

  const png = fs.readFileSync(new URL('public/assets/og-issue-11.png', root));
  assert.equal(png.subarray(1, 4).toString('ascii'), 'PNG');
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);
  assert.ok(png.length > 20_000);
});

test('publish-issue-pages workflow dedups issue pages, preserves the homepage hero and stages only explicit files', () => {
  const workflow = read('.github/workflows/publish-issue-pages.yml');
  const updateData = read('.github/workflows/update-data.yml');
  for (const text of [workflow, updateData]) {
    assert.ok(text.includes('node scripts/fetch-signal-issues.js'));
  }
  for (const text of [workflow, updateData]) {
    const addBlock = /git add ([\s\S]*?)\n\s*(?:git diff --staged|\n)/.exec(text)?.[1] || '';
    assert.doesNotMatch(addBlock, /(?:^|\s)public\/\s*$/, 'automation must not stage the whole public folder');
    assert.doesNotMatch(addBlock, /git add -A|git add \./, 'automation must stage explicit files only');
  }
  assert.ok(workflow.includes('node scripts/verify-issue-pages.js'));
  assert.ok(workflow.indexOf('node scripts/fetch-signal-issues.js') < workflow.indexOf('node scripts/build-static-pages.js'));
  assert.ok(workflow.indexOf('node scripts/build-static-pages.js') < workflow.indexOf('node scripts/verify-issue-pages.js'));
  assert.ok(workflow.indexOf('node scripts/verify-issue-pages.js') < workflow.indexOf('git add \\'));
  assert.match(workflow, /special-edition page/);
  assert.match(workflow, /git add [\s\S]*public\/index\.html/);
  assert.match(workflow, /git add [\s\S]*public\/issues\//);
  assert.equal(verifyIssuePages().errors.length, 0);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'issue-pages-'));
  try {
    fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'issues'), { recursive: true });
    const issue = readJson('public/data/signal-issues.json').issues.find((item) => item.issueNumber === 11);
    fs.writeFileSync(path.join(dir, 'data', 'signal-issues.json'), JSON.stringify({ issues: [issue, issue] }));
    fs.writeFileSync(path.join(dir, 'data', 'issue-archive.json'), JSON.stringify({ issues: [] }));
    const errors = verifyIssuePages({ publicDir: dir }).errors;
    assert.ok(errors.some((error) => /issueNumber: duplicate/.test(error)));
    assert.ok(errors.some((error) => /date: duplicate/.test(error)));
    assert.ok(errors.some((error) => /url: duplicate/.test(error)));
    assert.ok(errors.some((error) => /issue-archive is missing/.test(error)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('beehiiv Issue #11 package is complete, mobile-safe and word-for-word with the archive body', () => {
  const draft = read('content/newsletter/issue-11/beehiiv-draft.md');
  const email = read('content/newsletter/issue-11/beehiiv-email.html');
  assert.match(draft, /^\*\*Subject line:\*\* Why a 29% Utilization Miss Erases the Dedicated GPU Win Band$/m);
  assert.match(draft, /^\*\*Subtitle:\*\* And why hybrid baseline \+ p95 TTFT spillover beats buying a second replica\.$/m);
  assert.match(draft, /^\*\*Preview text:\*\* \S.+$/m);
  const variants = [...draft.matchAll(/^\*\*A\/B subject variant [AB]:\*\* (.+)$/gm)].map((match) => match[1].trim());
  assert.equal(variants.length, 2);
  for (const variant of variants) assert.ok(variant.length > 0 && variant.length < 55, `${variant} (${variant.length})`);
  assert.match(draft, /^\*\*Scheduled send:\*\* Wednesday, Dec 23, 2026 — 08:30 CET \/ 02:30 EST$/m);

  const emailDom = new JSDOM(email);
  const emailDoc = emailDom.window.document;
  try {
    assert.ok(emailDoc.querySelector('meta[name="viewport"]'));
    assert.ok(emailDoc.querySelector('table[role="presentation"]'));
    assert.match(email, /max-width:640px/);
    assert.doesNotMatch(email, /<style\b|<link\b/i);
    const hrefs = [...emailDoc.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'));
    assert.ok(hrefs.length >= 7);
    for (const href of hrefs) {
      assert.match(href, /^https:\/\//, href);
      assert.doesNotMatch(href, /^javascript:|^\/\//i);
    }
    const internal = hrefs.filter((href) => href.startsWith('https://signaltechnews.com/'));
    assert.ok(internal.length >= 3);
    for (const href of internal) {
      const url = new URL(href);
      assert.equal(url.searchParams.get('utm_source'), 'friday-signal', href);
      assert.equal(url.searchParams.get('utm_medium'), 'email', href);
      assert.equal(url.searchParams.get('utm_campaign'), 'issue-11', href);
    }
    assert.ok(internal.some((href) => href.startsWith('https://signaltechnews.com/engine?workload=chat&reqs=150000&in=1000&out=300&tier=small&privacy=cloud')));
    assert.ok(internal.some((href) => href.startsWith('https://signaltechnews.com/blog/hosted-llm-apis-vs-dedicated-gpus?')));
  } finally {
    emailDom.window.close();
  }

  const markdownBody = draft.split(/\n---\n/).slice(1).join('\n---\n').trim();
  const markdownDom = new JSDOM(`<body>${mdToHtml(markdownBody)}</body>`);
  const expectedBlocks = [...markdownDom.window.document.querySelectorAll('h2, p, li')].map((el) => clean(el.textContent)).filter(Boolean);
  markdownDom.window.close();
  assert.ok(expectedBlocks.length >= 20);
  const emailText = clean(new JSDOM(email).window.document.body.textContent);
  const archived = readJson('public/data/issue-archive.json').issues.find((item) => item.issueNumber === 11);
  const archiveText = clean(new JSDOM(`<body>${prepareIssueHtml(archived.html)}</body>`).window.document.body.textContent);
  for (const block of expectedBlocks) {
    assert.ok(emailText.includes(block), `email missing: ${block.slice(0, 80)}`);
    assert.ok(archiveText.includes(block), `archive missing: ${block.slice(0, 80)}`);
  }
  for (const phrase of ['The sensitivity trap:', 'The production pattern:', 'What breaks in production:', 'Cost impact:', 'Tool of the Week: vLLM benchmark CLI']) {
    assert.ok(emailText.includes(phrase), phrase);
  }
});
