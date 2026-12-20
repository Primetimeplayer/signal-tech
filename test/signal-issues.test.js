import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseSitemap, parseIssuePage, mergeIssues, runSignalIssues } from '../scripts/fetch-signal-issues.js';

const POST = `<html><head>
<script type="application/ld+json">{"@type":"Article","url":"https://dailysignaltech.beehiiv.com/p/issue-two","headline":"Chips get chatty 📡","description":"This week in AI and chips.","datePublished":"2026-10-23T07:00:00.000Z"}</script>
</head><body><div id="content-blocks">
<h2>📡 The Big Signal: Arm ships a new core</h2><p>Arm announced it on Tuesday.</p><p>Why it matters: phones get faster at the same battery life. More later.</p>
<h2>⚡ Quick Hits</h2><p><b>RISC-V lands in cars.</b> Two makers signed up this week. More detail.</p>
<h2>🛠️ Tool of the Week: Zed</h2><p>A fast editor that now runs on Windows. It is free.</p>
<p>That&#x27;s issue #2! Reply and tell us.</p>
</div></body></html>`;

test('signal issues: sitemap lists only /p/ posts', () => {
  const xml = '<urlset><url><loc>https://x.beehiiv.com/</loc></url><url><loc>https://x.beehiiv.com/p/one</loc></url><url><loc>https://x.beehiiv.com/archive</loc></url></urlset>';
  assert.deepEqual(parseSitemap(xml), ['https://x.beehiiv.com/p/one']);
});

test('signal issues: a post page becomes an issue with three stories', () => {
  const issue = parseIssuePage(POST, 'https://dailysignaltech.beehiiv.com/p/issue-two');
  assert.equal(issue.issueNumber, 2);
  assert.equal(issue.title, 'Chips get chatty');
  assert.equal(issue.date, '2026-10-23');
  assert.deepEqual(issue.stories.map((s) => s.headline), ['Arm ships a new core', 'RISC-V lands in cars', 'Tool of the week: Zed']);
  assert.equal(issue.stories[0].whyItMatters, 'Phones get faster at the same battery life.');
});

test('signal issues: a hand-published issue is never duplicated by number, date, URL or slug', () => {
  const existing = {
    issueNumber: 11,
    title: 'Why a 29% Utilization Miss Erases the Dedicated GPU Win Band',
    date: '2026-12-23',
    url: 'https://signaltechnews.com/issues/2026-12-23',
    stories: [{ headline: 'hand-written', whyItMatters: 'kept' }],
  };
  const found = {
    issueNumber: 11,
    title: 'Why a 29% Utilization Miss Erases the Dedicated GPU Win Band',
    date: '2026-12-23',
    url: 'https://dailysignaltech.beehiiv.com/p/why-a-29-utilization-miss-erases-the-dedicated-gpu-win-band',
    stories: [{ headline: 'beehiiv', whyItMatters: 'new' }],
  };
  const merged = mergeIssues([existing], [found]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0], existing);
  assert.equal(mergeIssues([existing], [{ ...found, date: '2026-12-24' }]).length, 1);
  const bySlug = mergeIssues(
    [{ ...existing, issueNumber: null, date: '2026-12-01' }],
    [{ ...found, issueNumber: null, date: '2026-12-02' }],
  );
  assert.equal(bySlug.length, 1);
  assert.equal(bySlug[0].url, existing.url);
  assert.equal(bySlug[0].stories[0].headline, 'hand-written');
});

test('signal issues: existing entries are kept as they are and newest comes first', () => {
  const one = { issueNumber: 1, title: 'One', date: '2026-10-16', url: 'https://a/p/one', stories: [{ headline: 'h', whyItMatters: 'hand-written' }] };
  const merged = mergeIssues([one], [{ ...one, title: 'Changed' }, { issueNumber: null, title: 'Two', date: '2026-10-23', url: 'https://a/p/two', stories: [{ headline: 'x', whyItMatters: '' }] }]);
  assert.deepEqual(merged.map((i) => [i.issueNumber, i.title]), [[2, 'Two'], [1, 'One']]);
  assert.equal(merged[1].stories[0].whyItMatters, 'hand-written');
});

test('signal issues: a failed fetch leaves the file untouched', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'signal-issues-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const out = path.join(dir, 'signal-issues.json');
  fs.writeFileSync(out, '{"issues":[]}');
  await assert.rejects(runSignalIssues({ request: async () => ({ ok: false, status: 503, text: async () => '' }), outputPath: out }));
  assert.equal(fs.readFileSync(out, 'utf8'), '{"issues":[]}');
});

test('signal issues: strict mode makes a failed sitemap fetch exit with an error', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'signal-issues-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const scripts = path.join(dir, 'scripts');
  const script = path.join(scripts, 'fetch-signal-issues.js');
  fs.mkdirSync(path.join(scripts, 'lib'), { recursive: true });
  fs.copyFileSync(new URL('../scripts/fetch-signal-issues.js', import.meta.url), script);
  fs.copyFileSync(new URL('../scripts/lib/decode-entities.js', import.meta.url), path.join(scripts, 'lib', 'decode-entities.js'));
  fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');

  const data = path.join(dir, 'public', 'data');
  const out = path.join(data, 'signal-issues.json');
  const original = '{"issues":[]}';
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(out, original);
  const modified = fs.statSync(out, { bigint: true }).mtimeNs;

  const failingFetch = 'globalThis.fetch = async () => ({ ok: false, status: 503 });';
  const preload = `data:text/javascript,${encodeURIComponent(failingFetch)}`;
  for (const [flags, status] of [[[], 0], [['--strict'], 1]]) {
    const result = spawnSync(process.execPath, ['--import', preload, script, ...flags], { encoding: 'utf8', timeout: 5000 });
    assert.ifError(result.error);
    assert.equal(result.status, status, result.stderr);
    assert.match(result.stderr, /HTTP 503.*keeping existing data/);
    assert.equal(fs.readFileSync(out, 'utf8'), original);
    assert.equal(fs.statSync(out, { bigint: true }).mtimeNs, modified);
  }
});

test('signal issues: new posts from the sitemap are added', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'signal-issues-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const out = path.join(dir, 'signal-issues.json');
  fs.writeFileSync(out, JSON.stringify({ issues: [{ issueNumber: 1, title: 'One', date: '2026-10-16', url: 'https://dailysignaltech.beehiiv.com/p/one', stories: [{ headline: 'h', whyItMatters: 'w' }] }] }));
  const pages = {
    'https://dailysignaltech.beehiiv.com/sitemap.xml': '<urlset><url><loc>https://dailysignaltech.beehiiv.com/p/one</loc></url><url><loc>https://dailysignaltech.beehiiv.com/p/issue-two</loc></url></urlset>',
    'https://dailysignaltech.beehiiv.com/p/issue-two': POST,
  };
  const request = async (url) => ({ ok: url in pages, status: url in pages ? 200 : 404, text: async () => pages[url] });
  const issues = await runSignalIssues({ request, outputPath: out, now: () => new Date('2026-10-23T08:00:00Z') });
  assert.deepEqual(issues.map((i) => i.issueNumber), [2, 1]);
  assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).issues[0].url, 'https://dailysignaltech.beehiiv.com/p/issue-two');
});

// Issue #2's template: each story has an italic "In short:" line, Quick Hits
// start with a bold lead and a long first sentence, and the Big Signal says
// "Why this matters:".
const POST_V2 = `<html><head>
<script type="application/ld+json">{"@type":"Article","url":"https://dailysignaltech.beehiiv.com/p/issue-three","headline":"AI found a PHP hole","description":"d","datePublished":"2026-10-30T07:00:00.000Z"}</script>
</head><body><div id="content-blocks">
<h2>📡 The Big Signal: AI finds critical PHP flaws</h2>
<p><em>In short: two serious security holes in PHP, the language behind a huge share of websites, are now fixed. Update now.</em></p>
<p>On Wednesday PHP shipped fixes.</p>
<p><em>Why this matters:</em> if your website runs on PHP, ask whoever hosts it to confirm it's updated this week.</p>
<h2>⚡ Quick Hits</h2>
<p><em>In short: Anthropic launched an assistant that messages you first.</em></p>
<p><strong>Claude Duet wants to be your proactive co-worker.</strong> Anthropic opened a waitlist research preview of Claude Duet, an app built around Claude Opus 5.5 that sends a morning brief, keeps an eye on your connected apps and works in the background. <a href="https://claude.com">Anthropic</a></p>
<p><em>Why this matters:</em> AI assistants are shifting from "wait to be asked" to "tap you on the shoulder".</p>
<p><em>In short: OpenAI's models are coming to Google's cloud.</em></p>
<p><strong>OpenAI lands on Google Cloud.</strong> OpenAI's models are heading to Google Cloud.</p>
<h2>🛠️ Tool of the Week: VegaLoad</h2>
<p><em>In short: a free, open-source tool that checks your app copes with heavy traffic.</em></p>
<p>The founders of LitmusChaos have launched VegaLoad.</p>
<p>That&#x27;s issue #3!</p>
</div></body></html>`;

test('signal issues: story lines use the "In short:" summary, complete and without the label', () => {
  const issue = parseIssuePage(POST_V2, 'https://dailysignaltech.beehiiv.com/p/issue-three');
  assert.deepEqual(issue.stories.map((s) => s.headline), [
    'AI finds critical PHP flaws',
    'Claude Duet wants to be your proactive co-worker',
    'Tool of the week: VegaLoad',
  ]);
  assert.deepEqual(issue.stories.map((s) => s.whyItMatters), [
    'Two serious security holes in PHP are now fixed.',
    'Anthropic launched an assistant that messages you first.',
    'A free, open-source tool that checks your app copes with heavy traffic.',
  ]);
});

test('signal issues: a long line is never cut mid-word', () => {
  const longHit = POST_V2
    .replace('<p><em>In short: Anthropic launched an assistant that messages you first.</em></p>', '')
    .replace(/<p><em>Why this matters:<\/em> AI assistants[^<]*<\/p>/, '');
  const issue = parseIssuePage(longHit, 'https://dailysignaltech.beehiiv.com/p/issue-three');
  const line = issue.stories[1].whyItMatters;
  assert.ok(line.length <= 80, line);
  assert.ok(line.endsWith('…'), line);
  const words = 'Anthropic opened a waitlist research preview of Claude Duet, an app built around Claude Opus 5.5 that sends a morning brief'.split(' ');
  line.slice(0, -1).split(' ').forEach((word, i) => assert.equal(word.replace(/,$/, ''), words[i].replace(/,$/, ''), line));
});

test('signal issues: story lines on file are short, and issue #2 reads in full', () => {
  const data = JSON.parse(fs.readFileSync(new URL('../public/data/signal-issues.json', import.meta.url), 'utf8'));
  data.issues.forEach((issue) => issue.stories.forEach((story) => {
    assert.ok(story.whyItMatters.length <= 110, story.whyItMatters);
    assert.doesNotMatch(story.whyItMatters, /^in short\b/i, story.whyItMatters);
  }));
  const two = data.issues.find((issue) => issue.url === 'https://dailysignaltech.beehiiv.com/p/ai-found-a-php-hole-patch-it-today');
  assert.equal(two.stories.find((s) => /Claude Duet/.test(s.headline)).whyItMatters, 'Anthropic launched an assistant that messages you first.');
});

test('signal issues: a beehiiv Issue #11 post leaves the hand-published issue file untouched', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'signal-issues-11-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const out = path.join(dir, 'signal-issues.json');
  const existing = {
    issueNumber: 11,
    title: 'Why a 29% Utilization Miss Erases the Dedicated GPU Win Band',
    date: '2026-12-23',
    url: 'https://signaltechnews.com/issues/2026-12-23',
    stories: [{ headline: 'Hand-written Issue #11', whyItMatters: 'Keep this card exactly as written.' }],
  };
  const original = `${JSON.stringify({ updated: '2026-12-20T09:00:00.000Z', issues: [existing] }, null, 2)}\n`;
  fs.writeFileSync(out, original);
  const post11 = `<html><head>
<script type="application/ld+json">{"@type":"Article","url":"https://dailysignaltech.beehiiv.com/p/why-a-29-utilization-miss-erases-the-dedicated-gpu-win-band","headline":"Why a 29% Utilization Miss Erases the Dedicated GPU Win Band","description":"d","datePublished":"2026-12-23T07:00:00.000Z"}</script>
</head><body><div id="content-blocks">
<h2>📡 The Big Signal: A 29% miss erases the GPU win band</h2><p>Why it matters: something.</p>
<h2>🛠️ Tool of the Week: vLLM</h2><p>Tool text.</p>
<p>That&#x27;s issue #11!</p>
</div></body></html>`;
  const pages = {
    'https://dailysignaltech.beehiiv.com/sitemap.xml': '<urlset><url><loc>https://dailysignaltech.beehiiv.com/p/why-a-29-utilization-miss-erases-the-dedicated-gpu-win-band</loc></url></urlset>',
    'https://dailysignaltech.beehiiv.com/p/why-a-29-utilization-miss-erases-the-dedicated-gpu-win-band': post11,
  };
  const request = async (url) => ({ ok: url in pages, status: url in pages ? 200 : 404, text: async () => pages[url] });
  const issues = await runSignalIssues({ request, outputPath: out, now: () => new Date('2026-12-24T08:00:00Z') });
  assert.equal(issues.length, 1);
  assert.equal(issues[0].stories[0].headline, 'Hand-written Issue #11');
  assert.equal(fs.readFileSync(out, 'utf8'), original);
});
