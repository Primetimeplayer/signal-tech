import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  SITE, sanitiseHtml, extractPostBody, mergeArchive, parseDigest, buildFeed, buildSitemap,
  readChrome, newsletterBox, sponsorSlot, prepareIssueHtml, issuePage, cloudflareBeacon,
  gumroadCheckoutUrl,
} from '../scripts/build-static-pages.js';

test('sanitiseHtml keeps safe tags and http(s) links only', () => {
  const out = sanitiseHtml('<h1 class="x">Hi</h1><script>alert(1)</script><p style="c" onclick="x()">A <a href="javascript:alert(1)">bad</a> <a href="https://example.com/a?b=1&amp;c=2">good</a></p><img src="x.png"><iframe src="y"></iframe>');
  assert.match(out, /<h2>Hi<\/h2>/);
  assert.doesNotMatch(out, /script|onclick|style=|javascript:|<img|<iframe/i);
  assert.match(out, /<p>A bad <a href="https:\/\/example\.com\/a\?b=1&amp;c=2" rel="noopener">good<\/a><\/p>/);
});

test('extractPostBody stops at "Keep reading" and needs real text', () => {
  const text = 'Real issue text. '.repeat(20);
  const page = `<main><div id="content-blocks"><p>${text}</p><h3><span>Keep reading</span></h3><p>Other post</p></div></main>`;
  const body = extractPostBody(page);
  assert.match(body, /Real issue text/);
  assert.doesNotMatch(body, /Other post|Keep reading/);
  assert.equal(extractPostBody('<div id="content-blocks"><p>Too short</p></div>'), '');
  assert.equal(extractPostBody('<p>No content blocks</p>'), '');
});

test('mergeArchive never drops old issues and keeps fetched text', () => {
  const archive = { issues: [{ date: '2026-01-02', url: 'https://x.beehiiv.com/p/a', title: 'Old', html: '<p>kept</p>', fetchedAt: '2026-01-02T09:00:00Z' }] };
  const merged = mergeArchive(archive, [
    { date: '2026-01-09', url: 'https://x.beehiiv.com/p/b', title: 'New', issueNumber: 2, stories: [] },
    { date: '2026-01-02', url: 'https://x.beehiiv.com/p/a', title: 'Old (edited)', issueNumber: 1, stories: [] },
    { date: 'not-a-date', url: 'https://x.beehiiv.com/p/c', title: 'Bad' },
  ]);
  assert.deepEqual(merged.issues.map((i) => i.date), ['2026-01-09', '2026-01-02']);
  assert.equal(merged.issues[1].html, '<p>kept</p>');
  assert.equal(merged.issues[1].title, 'Old (edited)');
});

test('parseDigest reads sections and items', () => {
  const d = parseDigest('# Signal Weekly\n*Jan 1–Jan 8, 2026*\nIntro line\n## Tech news\n- **[A story](https://example.com/a)** (The Register) — Why it matters\n---\nOutro');
  assert.equal(d.title, 'Signal Weekly');
  assert.equal(d.range, 'Jan 1–Jan 8, 2026');
  assert.deepEqual(d.intro, ['Intro line']);
  assert.equal(d.sections[0].items[0].source, 'The Register');
  assert.deepEqual(d.outro, ['Outro']);
});

test('feed and sitemap are valid-looking and deterministic', () => {
  const issues = [{ issueNumber: 1, title: 'A & B', date: '2026-01-02', stories: [] }];
  const digests = [{ id: '2026-01-05', title: 'Weekly', generatedAt: '2026-01-05T14:00:00Z', dateRange: 'Dec 29–Jan 5', itemCount: 9 }];
  const feed = buildFeed(issues, digests);
  assert.equal(feed, buildFeed(issues, digests));
  assert.match(feed, /<title>Issue #1: A &amp; B<\/title>/);
  assert.match(feed, new RegExp(`<link>${SITE}/digests/2026-01-05</link>`));
  assert.ok(feed.indexOf('2026-01-05') < feed.indexOf('/issues/2026-01-02'), 'newest item first');
  assert.match(feed, /<lastBuildDate>Mon, 05 Jan 2026 14:00:00 GMT<\/lastBuildDate>/);
  const map = buildSitemap([{ loc: `${SITE}/`, lastmod: '2026-01-05' }]);
  assert.match(map, /<loc>https:\/\/signaltechnews\.com\/<\/loc>\n {4}<lastmod>2026-01-05<\/lastmod>/);
});

test('newsletterBox adds the Friday copy and an inline beehiiv capture form', () => {
  const chrome = readChrome(fs.readFileSync(new URL('../public/digests.html', import.meta.url), 'utf8'));
  const box = newsletterBox(chrome, 'issue_page');
  assert.match(box, /<h2 id="newsletterTitle">Friday Signal Briefing · Signal Tech<\/h2>/);
  assert.match(box, /One deep engineering breakdown, three production signals and a Tool of the Week\. Free, 5-minute read\./);
  assert.match(box, /<form class="signup-form" data-signup-form/);
  assert.match(box, /action="\/form\/subscribe"/);
  assert.match(box, /class="signup-hp"[^>]*name="website"[^>]*tabindex="-1"[^>]*autocomplete="off"[^>]*aria-hidden="true"/);
  assert.match(box, /name="utm_source" value="signaltechnews"/);
  assert.match(box, /name="utm_medium" value="issue_page"/);
  assert.match(box, /name="utm_campaign" value="signup_box"/);
  assert.match(box, /<input[^>]+type="email"/);
  assert.doesNotMatch(box, /dailysignaltech\.beehiiv\.com/);
});

test('newsletter copy uses the current format everywhere', () => {
  for (const file of ['../public/index.html', '../public/digests.html', '../public/issues.html', '../scripts/build-static-pages.js']) {
    const text = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /sourced stories|practical takeaway/i, file);
  }
  const home = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(home, /Production AI engineering math, inference benchmarks, and the/);
  assert.match(home, /AI Engineering Decision Checklists/);
  assert.match(fs.readFileSync(new URL('../public/digests.html', import.meta.url), 'utf8'), /One deep engineering breakdown, three production signals and a Tool of the Week/);
});

test('issue pages use the site URL, name the curator, and keep every source', () => {
  const archive = JSON.parse(fs.readFileSync(new URL('../public/data/issue-archive.json', import.meta.url), 'utf8'));
  const issue = archive.issues.find((item) => item.date === '2026-11-06');
  const html = prepareIssueHtml(issue.html);
  assert.match(html, /This week at a glance/);
  assert.match(html, /The Core Engineering Breakdown/);
  assert.match(html, /Three Production Signals/);
  assert.match(html, /QuartusIQ/);
  assert.match(html, /Agilex 2X/);
  assert.match(html, /Innocent Ncube/);
  assert.doesNotMatch(html, /The Signal Tech team/);
  assert.doesNotMatch(html, /Notify me/);
  assert.doesNotMatch(html, /Sources:[^<]*<\/p>\s*<p>/);
  assert.match(html, /Oracle<\/a> · <a href="https:\/\/cloud\.google\.com\/blog\/products\/infrastructure\/bringing-google-tpus-to-oracle-cloud-infrastructure"/);
  const chrome = readChrome(fs.readFileSync(new URL('../public/digests.html', import.meta.url), 'utf8'));
  const page = issuePage(chrome, issue, null, null);
  assert.match(page, /href="https:\/\/signaltechnews\.com\/issues\/2026-11-06">View this issue</);
  assert.match(page, /Also on beehiiv/);
  assert.doesNotMatch(page, /View this issue on beehiiv|Read on beehiiv/);
  assert.match(page, /AI Engineering Decision Checklists/);
  assert.ok(page.includes('href="/toolkit"'));
});

test('sponsorSlot renders only valid placements and labels them Sponsored', () => {
  assert.equal(sponsorSlot(undefined, 'digest'), '');
  assert.equal(sponsorSlot({ name: 'Bad', url: 'javascript:alert(1)' }, 'in-feed'), '');
  const filled = sponsorSlot({ name: 'Acme & Co', url: 'https://acme.test/?a=1&b=2', tagline: '<Tools>' }, 'sidebar');
  assert.match(filled, /class="sponsor-slot sponsor-sidebar" aria-label="Sponsored"/);
  assert.match(filled, /href="https:\/\/acme\.test\/\?a=1&amp;b=2"/);
  assert.match(filled, /rel="sponsored noopener noreferrer"/);
  assert.match(filled, /class="sponsor-label">Sponsored</);
  assert.match(filled, /Acme &amp; Co/);
  assert.match(filled, /&lt;Tools&gt;/);
});

test('scheduled data build stages the homepage with the latest issue without staging the whole site', () => {
  const workflow = fs.readFileSync(new URL('../.github/workflows/update-data.yml', import.meta.url), 'utf8');
  const addBlock = /git add ([\s\S]*?)\n\s*git diff --staged/.exec(workflow)?.[1] || '';
  assert.ok(addBlock.includes('public/sw.js'));
  assert.ok(addBlock.includes('public/feed.xml'));
  assert.ok(addBlock.includes('public/index.html'));
  for (const name of ['publish-issue-pages', 'generate-digest']) {
    const publisher = fs.readFileSync(new URL('../.github/workflows/' + name + '.yml', import.meta.url), 'utf8');
    assert.match(publisher, /git add [\s\S]*public\/index\.html/);
  }
  assert.doesNotMatch(addBlock, /(?:^|\s)public\/\s/);
  const home = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const feed = fs.readFileSync(new URL('../public/feed.html', import.meta.url), 'utf8');
  assert.match(home, /<!-- publication:schema -->/);
  for (const marker of ['publication:schema', 'publication:story-cards', 'monetization:home-sponsors', 'monetization:signal-brief']) {
    assert.ok(feed.includes(`<!-- ${marker} -->`), marker);
  }
});

test('the Cloudflare beacon requires a token and measures document loads', () => {
  assert.equal(cloudflareBeacon('  '), '');
  const beacon = cloudflareBeacon(' test-token ');
  assert.match(beacon, /src="https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js"/);
  assert.match(beacon, /data-cf-beacon="{&quot;token&quot;:&quot;test-token&quot;,&quot;spa&quot;:false}"/);
});

test('Gumroad checkout links set wanted=true and keep other query parameters', () => {
  assert.equal(gumroadCheckoutUrl(''), '');
  assert.equal(gumroadCheckoutUrl('javascript:alert(1)'), '');
  const url = new URL(gumroadCheckoutUrl('https://signal.gumroad.com/l/decision-pack?ref=guide&wanted=false'));
  assert.equal(url.pathname, '/l/decision-pack');
  assert.equal(url.searchParams.get('ref'), 'guide');
  assert.deepEqual(url.searchParams.getAll('wanted'), ['true']);
});

test('static bylines and the publication graph agree on the curator', () => {
  const hub = 'https://innocentncube.pages.dev';
  const root = new URL('../public/', import.meta.url);
  const archives = ['issues', 'digests'];
  const editions = archives.flatMap((folder) => fs.readdirSync(new URL(folder, root))
    .filter((name) => name.endsWith('.html')).map((name) => folder + '/' + name));
  const pages = ['index.html', 'about.html', 'methodology.html', 'issues.html', 'digests.html', ...editions];
  for (const file of pages) {
    const html = fs.readFileSync(new URL(file, root), 'utf8');
    const scripts = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    assert.equal(scripts.length, 1, file);
    const graph = JSON.parse(scripts[0][1])['@graph'];
    const node = (type) => graph.find((item) => item['@type'] === type);
    assert.equal(node('Person')['@id'], hub, file);
    assert.equal(node('Person').name, 'Innocent Ncube', file);
    for (const url of ['https://www.linkedin.com/in/MrInnocentN', 'https://github.com/Primetimeplayer', 'https://x.com/MrInnocentN', hub, 'https://loftandledge.com']) {
      assert.ok(node('Person').sameAs.includes(url), file);
    }
    assert.ok(node('NewsMediaOrganization').sameAs.includes('https://x.com/SignalTechNews'), file);
    assert.ok(!node('Person').sameAs.includes('https://x.com/SignalTechNews'), file);
    assert.deepEqual(node('NewsMediaOrganization').founder, { '@id': hub }, file);
    assert.deepEqual(node('WebSite').publisher, { '@id': hub }, file);
    if (file === 'index.html') {
      assert.ok(html.includes(`<a href="${hub}" rel="author">Innocent Ncube</a>`), file);
      assert.ok(html.includes('Curated by'), file);
    } else if (file === 'about.html' || file === 'methodology.html') {
      const backlink = `<a href="${hub}">More about Innocent Ncube</a>`;
      assert.equal(html.split(backlink).length - 1, 1, file);
      assert.ok(html.split(/<footer\b/)[0].includes(backlink), file);
      if (file === 'about.html') {
        assert.ok(html.includes('By <a href="#curator">Innocent Ncube</a>'));
        assert.ok(html.includes('<h2 id="curator">'));
      }
    } else {
      assert.ok(html.includes('By <a href="/about">Innocent Ncube</a> · Software Engineer &amp; Curator'), file);
      if (editions.includes(file)) {
        assert.deepEqual(node('Article').author, { '@id': hub }, file);
        assert.equal(node('Article').publisher['@id'], node('NewsMediaOrganization')['@id'], file);
      }
    }
  }
});
