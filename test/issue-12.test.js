import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { mdToHtml } from '../scripts/lib/blog-markdown.js';
import { prepareIssueHtml } from '../scripts/build-static-pages.js';
import { verifyIssuePages } from '../scripts/verify-issue-pages.js';
import { mergeIssues } from '../scripts/fetch-signal-issues.js';
import { issuePaths, issueFromArgs } from '../scripts/create-beehiiv-draft.js';

const root = new URL('../', import.meta.url);
const read = (file) => fs.readFileSync(new URL(file, root), 'utf8');
const readJson = (file) => JSON.parse(read(file));
const clean = (value) => value.replace(/\s+/g, ' ').trim();
const TITLE = 'Why 70B 4-Bit Fits on 48 GiB — and Still OOMs at 16 Requests';
const SUBTITLE = 'Weights are a one-off cost; KV cache charges per live token and per concurrent session.';
const DATE = '2026-12-30';
const ISSUE_URL = `https://signaltechnews.com/issues/${DATE}`;
const TOOL_URL = 'https://github.com/ggml-org/llama.cpp/tree/master/tools/llama-bench';

const SOURCES = [
  {
    title: 'Nvidia AI chips hit glut in the wake of fresh US government restrictions — used market shocked with fewer customers to buy servers',
    link: 'https://www.tomshardware.com/pc-components/gpus/nvidia-ai-chips-hit-glut-in-the-wake-of-fresh-us-government-restrictions-used-market-shocked-with-fewer-customers-to-buy-servers',
  },
  {
    title: 'AI tech companies now seek up to 7-year long-term memory supply agreements, report says — customers from mobile, automotive industries also locking down multi-year contracts to secure memory chips',
    link: 'https://www.tomshardware.com/tech-industry/semiconductors/ai-tech-companies-now-seek-up-to-7-year-long-term-memory-supply-agreements-report-says-customers-from-mobile-automotive-industries-also-locking-down-multi-year-contracts-to-secure-memory-chips',
  },
  {
    title: 'ARTEX agents posed as an Air Force colonel to self-register on a DoD platform',
    link: 'https://www.theregister.com/security/2026/12/24/artex-agents-posed-as-an-air-force-colonel-to-self-register-on-a-dod-platform/5318429',
  },
];

test('Issue #12 is in the issue card and archive schema with verified memory numbers and real news sources', () => {
  const signal = readJson('public/data/signal-issues.json');
  const issue = signal.issues.find((item) => item.issueNumber === 12);
  assert.ok(issue);
  assert.equal(issue.date, DATE);
  assert.equal(issue.title, TITLE);
  assert.equal(issue.url, ISSUE_URL);
  assert.equal(issue.stories.length, 3);
  for (const story of issue.stories) assert.ok(story.whyItMatters.length <= 110, story.whyItMatters);
  assert.equal(signal.issues[0].issueNumber, 12);
  assert.equal(signal.issues.length, 12);

  const archive = readJson('public/data/issue-archive.json');
  const archived = archive.issues.find((item) => item.issueNumber === 12);
  assert.ok(archived);
  assert.equal(archived.date, DATE);
  assert.equal(archived.title, TITLE);
  assert.equal(archived.url, ISSUE_URL);
  assert.equal(archive.issues[0].issueNumber, 12);
  assert.match(archived.html, /Early New Year&#39;s edition — sending Wednesday, Dec 30 instead of New Year&#39;s Day\./);

  const html = prepareIssueHtml(archived.html);
  for (const phrase of [
    '1 GiB = 1,073,741,824 bytes',
    '14.9 GiB',
    '130.4 GiB',
    '7.5 GiB',
    '65.2 GiB',
    '3.7 GiB',
    '32.6 GiB',
    '128 KiB',
    '320 KiB',
    '32,768',
    '131,072',
    '4 GiB',
    '10 GiB',
    '16 GiB',
    '40 GiB',
    '~9.1 GiB',
    '~15.4 GiB',
    '30.9 GiB',
    '42.6 GiB',
    '72.6 GiB',
    '16 × 8k',
    '8 × 4k',
    'max-num-seqs',
    'max_model_len',
    'live KV-pool utilization or an estimated token budget',
    'past P95',
    'preemption and recompute thrashing',
  ]) assert.ok(html.includes(phrase), phrase);

  assert.ok(html.includes('Coming Jan 15: our first measured live benchmark of open-weight Model APIs, prompt-cache thresholds, and Agent Sandboxes (with raw data and scripts).'));
  assert.doesNotMatch(html, /\$\d/, 'Issue #12 must not invent prices or benchmark numbers');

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
  // None of the Issue #11 sources are repeated.
  for (const oldLink of [
    'https://www.theregister.com/legal/2026/12/17/google-coughs-up-1b-payout-after-switching-gemini-on-for-kids/5317278',
    'https://www.theinformation.com/articles/anthropic-eating-services-niche-ai-apps',
    'https://joho-todai.com/en/php-8-2-8-6-security-update-5-vulnerabilities/',
  ]) assert.equal(archived.html.includes(oldLink), false, oldLink);

  const { document } = new JSDOM(html).window;
  try {
    const links = [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'));
    const guide = links.find((href) => href.startsWith('https://signaltechnews.com/blog/8b-vs-70b-open-weights-production'));
    const engine = links.find((href) => href.startsWith('https://signaltechnews.com/engine'));
    assert.ok(guide);
    assert.ok(engine);
    for (const href of [guide, engine]) {
      const url = new URL(href);
      assert.equal(url.searchParams.get('utm_source'), 'friday-signal');
      assert.equal(url.searchParams.get('utm_medium'), 'email');
      assert.equal(url.searchParams.get('utm_campaign'), 'issue-12');
    }
    assert.ok(links.includes(TOOL_URL));
    assert.ok(links.includes(SOURCES[0].link));
    assert.equal(links.includes('https://docs.vllm.ai/en/latest/benchmarking/cli/'), false, 'Tool of the Week must differ from Issue #11');
  } finally {
    document.defaultView.close();
  }
});

test('Issue #12 has a static page, archive card, sitemap entry, feed entry and matching 1200x630 PNG cards', () => {
  const pageHtml = read(`public/issues/${DATE}.html`);
  const { document } = new JSDOM(pageHtml).window;
  try {
    assert.equal(document.querySelector('h1.page-title').textContent, TITLE);
    assert.equal(document.querySelector('link[rel="canonical"]').getAttribute('href'), ISSUE_URL);
    assert.equal(document.querySelector('meta[property="og:image"]').content, 'https://signaltechnews.com/assets/og-issue-12.png');
    assert.equal(document.querySelector('meta[property="og:image:width"]').content, '1200');
    assert.equal(document.querySelector('meta[property="og:image:height"]').content, '630');
    assert.equal(document.querySelector('meta[name="twitter:image"]').content, 'https://signaltechnews.com/assets/og-issue-12.png');
    const graph = JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent)['@graph'];
    const article = graph.find((item) => item['@type'] === 'Article');
    assert.equal(article.image, 'https://signaltechnews.com/assets/og-issue-12.png');
    assert.equal(article.url, ISSUE_URL);
    assert.match(clean(document.querySelector('.issue-body').textContent), /Early New Year's edition — sending Wednesday, Dec 30 instead of New Year's Day\./);
    const glance = [...document.querySelectorAll('.week-glance li')].map((item) => clean(item.textContent));
    assert.equal(glance.length, 5);
    assert.ok(glance.every((item) => !/What breaks in production:|Cost impact:/.test(item)));
    assert.ok(glance.some((item) => /llama-bench/.test(item)));
    assert.equal(document.querySelector('a[rel="prev"]').getAttribute('href'), '/issues/2026-12-23');
  } finally {
    document.defaultView.close();
  }

  const issuesIndex = new JSDOM(read('public/issues.html')).window.document;
  const card = issuesIndex.querySelector(`a[href="/issues/${DATE}"]`);
  assert.ok(card);
  assert.match(clean(card.textContent), /Issue #12/);
  assert.match(clean(card.textContent), /Why 70B 4-Bit Fits on 48 GiB — and Still OOMs at 16 Requests/);
  issuesIndex.defaultView.close();

  const home = new JSDOM(read('public/index.html')).window.document;
  assert.equal(clean(home.querySelector('h1#heroTitle').textContent), 'Production AI engineering math, inference benchmarks, and the 5-minute Friday briefing.');
  assert.ok(home.querySelector(`main a[href="/issues/${DATE}"]`));
  const homeCard = [...home.querySelectorAll('.issue-card')].find((item) => /Latest issue/.test(item.textContent));
  assert.ok(homeCard);
  assert.match(clean(homeCard.textContent), /Latest issue · #12 · Dec 30, 2026/);
  const readIssue = homeCard.querySelector(`a[href="/issues/${DATE}"]`);
  assert.ok(readIssue);
  assert.match(clean(readIssue.textContent), /Read issue #12/);
  home.defaultView.close();

  const feedData = readJson('public/data/signal-issues.json').issues[0];
  assert.equal(feedData.issueNumber, 12);
  assert.equal(feedData.title, TITLE);

  assert.match(read('public/sitemap.xml'), new RegExp(`<loc>${ISSUE_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</loc>`));
  for (const feedFile of ['public/feed.xml', 'public/rss.xml']) {
    const feed = read(feedFile);
    assert.ok(feed.includes(`<link>${ISSUE_URL}</link>`), feedFile);
    assert.ok(feed.includes(`<title>Issue #12: ${TITLE}</title>`), feedFile);
  }
  assert.match(read('public/sw.js'), /signal-tech-v68-/);

  for (const file of ['public/assets/og-issue-12.png', 'public/assets/share/issue-2026-12-30.png']) {
    const png = fs.readFileSync(new URL(file, root));
    assert.equal(png.subarray(1, 4).toString('ascii'), 'PNG', file);
    assert.equal(png.readUInt32BE(16), 1200, file);
    assert.equal(png.readUInt32BE(20), 630, file);
    assert.ok(png.length > 20_000, file);
  }
  assert.deepEqual(
    fs.readFileSync(new URL('public/assets/og-issue-12.png', root)),
    fs.readFileSync(new URL('public/assets/share/issue-2026-12-30.png', root)),
    'share card reuses the custom Issue #12 OG design',
  );
});

test('Issue #12 archive parity, early-date workflow window and beehiiv dedupe are safe', async (t) => {
  const result = verifyIssuePages();
  assert.deepEqual(result.errors, []);
  assert.equal(result.issues, 12);
  assert.equal(result.archived, 12);

  const workflow = read('.github/workflows/publish-issue-pages.yml');
  assert.match(workflow, /special-edition/);
  assert.match(workflow, /today - at\) \/ 86400000 <= 3/);
  const runDay = Date.parse('2027-01-01'); // Friday New Year's Day schedule
  const issueDay = Date.parse(DATE);
  assert.ok((runDay - issueDay) / 86400000 <= 3, 'Friday 1 Jan run accepts the Wednesday 30 Dec issue page');
  assert.ok(fs.existsSync(new URL(`public/issues/${DATE}.html`, root)));
  assert.match(workflow, /node scripts\/fetch-signal-issues\.js --strict/);
  assert.match(workflow, /git add[\s\S]*public\/issues\//);

  const existing = readJson('public/data/signal-issues.json').issues.find((item) => item.issueNumber === 12);
  const beehiivPost = {
    issueNumber: 12,
    title: TITLE,
    date: DATE,
    url: 'https://dailysignaltech.beehiiv.com/p/why-70b-4-bit-fits-on-48-gib-and-still-ooms-at-16-requests',
    stories: [{ headline: 'beehiiv version', whyItMatters: 'must not overwrite the hand-written card' }],
  };
  const merged = mergeIssues([existing], [beehiivPost]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0], existing);
  // A date-only match also dedupes, and a title-slug match dedupes even without a number.
  assert.equal(mergeIssues([existing], [{ ...beehiivPost, issueNumber: null }]).length, 1);
  const bySlug = mergeIssues(
    [{ ...existing, issueNumber: null, date: '2026-12-01' }],
    [{ ...beehiivPost, issueNumber: null, date: '2026-12-30' }],
  );
  assert.equal(bySlug.length, 1);
  assert.equal(bySlug[0].date, '2026-12-01');
  assert.equal(bySlug[0].stories[0].headline, existing.stories[0].headline);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'issue-12-verify-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'issues'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'data', 'signal-issues.json'), JSON.stringify({ issues: [existing, existing] }));
  fs.writeFileSync(path.join(dir, 'data', 'issue-archive.json'), JSON.stringify({ issues: [] }));
  const errors = verifyIssuePages({ publicDir: dir }).errors;
  assert.ok(errors.some((error) => /issueNumber: duplicate/.test(error)));
  assert.ok(errors.some((error) => /date: duplicate/.test(error)));
  assert.ok(errors.some((error) => /issue-archive is missing/.test(error)));
});

test('beehiiv Issue #12 package is complete, mobile-safe and word-for-word with the archive body', () => {
  const draft = read('content/newsletter/issue-12/beehiiv-draft.md');
  const email = read('content/newsletter/issue-12/beehiiv-email.html');
  assert.match(draft, /^\*\*Subject line:\*\* Why 70B 4-Bit Fits on 48 GiB — and Still OOMs at 16 Requests$/m);
  assert.match(draft, /^\*\*Subtitle:\*\* Weights are a one-off cost; KV cache charges per live token and per concurrent session\.$/m);
  assert.match(draft, /^\*\*Preview text:\*\* \S.+$/m);
  const variants = [...draft.matchAll(/^\*\*A\/B subject variant [AB]:\*\* (.+)$/gm)].map((match) => match[1].trim());
  assert.equal(variants.length, 2);
  for (const variant of variants) assert.ok(variant.length > 0 && variant.length < 55, `${variant} (${variant.length})`);
  assert.match(draft, /^\*\*Scheduled send:\*\* Wednesday, Dec 30, 2026 — 08:30 CET \/ Warsaw \(02:30 EST \/ 07:30 UTC\)$/m);
  assert.match(draft, /^Early New Year's edition — sending Wednesday, Dec 30 instead of New Year's Day\.$/m);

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
      assert.equal(url.searchParams.get('utm_campaign'), 'issue-12', href);
    }
    assert.ok(internal.some((href) => href.startsWith('https://signaltechnews.com/blog/8b-vs-70b-open-weights-production?')));
    assert.ok(internal.some((href) => href.startsWith('https://signaltechnews.com/engine?')));
    assert.ok(hrefs.includes(TOOL_URL));
    assert.equal((email.match(/Early New Year's edition/g) || []).length, 1, 'holiday note appears once');
  } finally {
    emailDom.window.close();
  }

  const markdownBody = draft.split(/\n---\n/).slice(1).join('\n---\n').trim();
  const markdownDom = new JSDOM(`<body>${mdToHtml(markdownBody)}</body>`);
  const expectedBlocks = [...markdownDom.window.document.querySelectorAll('h2, p, li')].map((el) => clean(el.textContent)).filter(Boolean);
  markdownDom.window.close();
  assert.ok(expectedBlocks.length >= 20);
  const emailText = clean(new JSDOM(email).window.document.body.textContent);
  const archived = readJson('public/data/issue-archive.json').issues.find((item) => item.issueNumber === 12);
  const archiveText = clean(new JSDOM(`<body>${prepareIssueHtml(archived.html)}</body>`).window.document.body.textContent);
  for (const block of expectedBlocks) {
    assert.ok(emailText.includes(block), `email missing: ${block.slice(0, 80)}`);
    assert.ok(archiveText.includes(block), `archive missing: ${block.slice(0, 80)}`);
  }
  for (const phrase of ['The production fix:', 'What breaks in production:', 'Cost impact:', 'Tool of the Week: llama-bench', 'Coming Jan 15:']) {
    assert.ok(emailText.includes(phrase), phrase);
  }
});

test('create-beehiiv-draft --issue 12 stays a dry-run draft and reads the issue-12 folder', () => {
  assert.equal(issueFromArgs([]), 11);
  assert.equal(issueFromArgs(['--issue', '12']), 12);
  assert.equal(issueFromArgs(['--issue=12']), 12);
  assert.ok(issuePaths(12).draftPath.endsWith('content/newsletter/issue-12/beehiiv-draft.md'));
  assert.ok(issuePaths(12).emailPath.endsWith('content/newsletter/issue-12/beehiiv-email.html'));
  assert.throws(() => issuePaths(0), /Invalid issue number/);

  const dry = spawnSync(process.execPath, ['scripts/create-beehiiv-draft.js', '--issue', '12'], {
    cwd: fileURLToPath(root),
    encoding: 'utf8',
    timeout: 5000,
    env: { ...process.env, BEEHIIV_API_KEY: '', BEEHIIV_PUBLICATION_ID: '' },
  });
  assert.ifError(dry.error);
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /Dry run: no request sent/);
  assert.match(dry.stdout, /"status": "draft"/);
  assert.doesNotMatch(dry.stdout, /"status": "confirmed"/);
  assert.ok(dry.stdout.includes(JSON.stringify(TITLE)));
  assert.ok(dry.stdout.includes(JSON.stringify(SUBTITLE)));
  assert.match(dry.stdout, /Early New Year's edition/);
});
