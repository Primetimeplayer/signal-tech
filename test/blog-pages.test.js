import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { parseFrontMatter, mdToHtml } from '../scripts/lib/blog-markdown.js';
import {
  SITE, buildFeed, readChrome, newsletterBox, loadBlogPosts, blogIndexPage, blogPostPage, builderStack,
} from '../scripts/build-static-pages.js';

const chrome = readChrome(fs.readFileSync(new URL('../public/digests.html', import.meta.url), 'utf8'));

test('front matter and markdown stay a safe subset', () => {
  const { meta, body } = parseFrontMatter(`---
title: "Hello & co"
description: "A guide"
date: 2026-11-05
tags: [ai, agents]
draft: false
image: ""
---
# Title

See <script>alert(1)</script> and [site](/blog/x) plus [ext](https://example.com/a?b=1&c=2) and [bad](javascript:alert(1)).

- **Scope.** One

1. First

> A quote

---

\`inline\`

\`\`\`
<script>no</script>
\`\`\`
`);
  assert.equal(meta.title, 'Hello & co');
  assert.equal(meta.draft, false);
  assert.deepEqual(meta.tags, ['ai', 'agents']);
  const html = mdToHtml(body);
  assert.match(html, /<h2>Title<\/h2>/);
  assert.doesNotMatch(html, /<h1[\s>]|<script|javascript:/i);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /href="\/blog\/x"/);
  assert.match(html, /href="https:\/\/example\.com\/a\?b=1&amp;c=2" rel="noopener"/);
  assert.match(html, /<strong>Scope\.<\/strong>/);
  assert.match(html, /<ol>\n<li>First<\/li>/);
  assert.match(html, /<blockquote>\n<p>A quote<\/p>/);
  assert.match(html, /<hr>/);
  assert.match(html, /<code>inline<\/code>/);
  assert.match(html, /<pre><code>&lt;script&gt;no&lt;\/script&gt;<\/code><\/pre>/);
});

test('markdown tables stay escaped and allow safe links', () => {
  const html = mdToHtml('| Situation | Prefer |\n| --- | --- |\n| Secrets in the tree | Local |\n| A hard design | [Cloud](https://example.com/a) |\n\n<script>alert(1)</script>');
  assert.match(html, /<table>/);
  assert.match(html, /<th>Situation<\/th><th>Prefer<\/th>/);
  assert.match(html, /<td>Local<\/td>/);
  assert.match(html, /href="https:\/\/example\.com\/a" rel="noopener"/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script|javascript:/i);
});

test('loadBlogPosts skips drafts and reads the published sample', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blog-'));
  fs.writeFileSync(path.join(dir, '2026-11-05-visible.md'), '---\ntitle: Visible\ndate: 2026-11-05\ndraft: false\n---\nHello\n');
  fs.writeFileSync(path.join(dir, '2026-11-04-hidden.md'), '---\ntitle: Hidden\ndate: 2026-11-04\ndraft: true\n---\nSkip\n');
  assert.deepEqual(loadBlogPosts(dir).map((post) => post.slug), ['visible']);

  const posts = loadBlogPosts(fileURLToPath(new URL('../content/blog', import.meta.url)));
  const sample = posts.find((post) => post.slug === 'how-to-review-ai-agent-pull-requests');
  assert.ok(sample);
  assert.equal(sample.date, '2026-11-05');
  assert.equal(sample.title, 'How to review AI agent pull requests without becoming the bottleneck');
  assert.match(sample.body, /\/issues\//);
  assert.match(sample.body, /\]\(\/digests\)/);
  assert.match(sample.body, /\/editorial/);
  assert.match(sample.body, /about five minutes/);
});

test('buildFeed includes a blog post and stays deterministic', () => {
  const issues = [{ issueNumber: 1, title: 'A & B', date: '2026-01-02', stories: [] }];
  const digests = [{ id: '2026-01-05', title: 'Weekly', generatedAt: '2026-01-05T14:00:00Z', dateRange: 'Dec 29–Jan 5', itemCount: 9 }];
  const posts = [{ slug: 'how-to-review', title: 'Review agents', description: 'A guide', date: '2026-11-05' }];
  const feed = buildFeed(issues, digests, posts);
  assert.equal(feed, buildFeed(issues, digests, posts));
  assert.match(feed, new RegExp(`<link>${SITE}/blog/how-to-review</link>`));
  assert.match(feed, /<category>Blog<\/category>/);
  assert.match(feed, /original blog guides/);
  assert.ok(feed.indexOf('/blog/how-to-review') < feed.indexOf('/digests/2026-01-05'), 'newest item first');
});

test('blog pages have one h1, canonical URLs, JSON-LD and the beehiiv box', () => {
  const post = {
    slug: 'how-to-review-ai-agent-pull-requests',
    title: 'How to review AI agent pull requests',
    description: 'A short guide.',
    date: '2026-11-05',
    image: '',
    body: '## Section\n\nHello.\n',
  };
  const index = blogIndexPage(chrome, [post]);
  const page = blogPostPage(chrome, post, [post]);
  for (const html of [index, page]) {
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
    assert.match(html, /<form class="signup-form" data-signup-form/);
    assert.match(html, /action="\/form\/subscribe"/);
    assert.match(html, /class="signup-hp"[^>]*name="website"[^>]*tabindex="-1"[^>]*autocomplete="off"[^>]*aria-hidden="true"/);
    assert.doesNotMatch(html, /href="https:\/\/dailysignaltech\.beehiiv\.com/);
    const json = html.match(/<script type="application\/ld\+json">\n([\s\S]*?)\n<\/script>/);
    assert.ok(json);
    JSON.parse(json[1]);
  }
  assert.match(index, /rel="canonical" href="https:\/\/signaltechnews\.com\/blog"/);
  assert.match(index, /CollectionPage/);
  assert.match(index, /name="utm_campaign" value="signup_box"/);
  assert.match(page, /rel="canonical" href="https:\/\/signaltechnews\.com\/blog\/how-to-review-ai-agent-pull-requests"/);
  assert.match(page, /"@type": "Article"/);
  assert.match(page, /"@type": "BreadcrumbList"/);
  assert.match(page, /name="utm_campaign" value="how-to-review-ai-agent-pull-requests"/);
  assert.match(page, /class="issue-body blog-body"/);
  assert.match(page, /<aside class="builder-stack"/);
  assert.match(page, /Tools &amp; Infrastructure Compared/);
  assert.match(page, /AI Engineering Decision Checklists/);
  assert.doesNotMatch(index, /<aside class="builder-stack"/);
  assert.match(page, /href="\/blog">All guides/);

  assert.match(page, /class="newsletter-card/);
  assert.match(page, /name="utm_source" value="signaltechnews"/);
  const same = newsletterBox(chrome, 'issue_page');
  assert.match(same, /name="utm_medium" value="issue_page"/);
  assert.match(same, /name="utm_campaign" value="signup_box"/);
  const custom = newsletterBox(chrome, 'blog', { campaign: 'custom-slug' });
  assert.match(custom, /name="utm_medium" value="blog"/);
  assert.match(custom, /name="utm_campaign" value="custom-slug"/);
});

test('Tools & Infrastructure Compared discloses affiliate links and matches tools by guide slug', () => {
  const entry = {
    name: 'Inference and Co',
    category: 'AI inference',
    description: 'Compare your own workload.',
    guideSlugs: ['inference'],
    referenceUrl: 'https://example.com/docs',
    affiliateUrl: 'https://example.com/?ref=signal',
  };
  assert.equal(builderStack('unrelated', [entry]), '');
  const buy = builderStack('inference', [entry]);
  assert.match(buy, /earn a commission/);
  assert.match(buy, /href="https:\/\/example\.com\/\?ref=signal" target="_blank" rel="sponsored noopener noreferrer"/);
  assert.match(buy, /class="stack-affiliate">Affiliate link/);
  const reference = builderStack('inference', [{ ...entry, affiliateUrl: '' }]);
  assert.match(reference, /href="https:\/\/example\.com\/docs" target="_blank" rel="noopener noreferrer"/);
  assert.doesNotMatch(reference, /class="stack-affiliate"/);
});

test('guide pages keep the author byline in a paragraph below a title-only h1', () => {
  const contentDir = fileURLToPath(new URL('../content/blog', import.meta.url));
  const posts = loadBlogPosts(contentDir);
  assert.ok(posts.length >= 10);
  const clean = (value) => value.replace(/\s+/g, ' ').trim();
  for (const post of posts) {
    const html = fs.readFileSync(new URL(`../public/blog/${post.slug}.html`, import.meta.url), 'utf8');
    const { document } = new JSDOM(html).window;
    try {
      const h1 = document.querySelector('h1.page-title');
      assert.ok(h1, post.slug);
      assert.equal(clean(h1.textContent), post.title, post.slug);
      assert.doesNotMatch(h1.textContent, /Innocent Ncube|based in Poland/i, post.slug);
      assert.equal(h1.querySelector('.guide-byline, .guide-meta, span, p'), null, post.slug);
      const byline = h1.nextElementSibling;
      assert.equal(byline.tagName, 'P', post.slug);
      assert.ok(byline.classList.contains('guide-byline'), post.slug);
      assert.match(byline.textContent, /Innocent Ncube, based in Poland/, post.slug);
      assert.ok(byline.querySelector('.guide-meta'), post.slug);
      assert.doesNotMatch(html, /<div class="guide-byline">/, post.slug);
      const graph = JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent)['@graph'];
      assert.equal(graph.find((item) => item['@type'] === 'Article').author['@id'], 'https://signaltechnews.com/#organization', post.slug);
    } finally {
      document.defaultView.close();
    }
  }
  const post = posts.find(({ slug }) => slug === 'hosted-llm-apis-vs-dedicated-gpus');
  const generated = new JSDOM(blogPostPage(chrome, post, posts)).window.document;
  const h1 = generated.querySelector('h1.page-title');
  const byline = h1.nextElementSibling;
  assert.equal(clean(h1.textContent), post.title);
  assert.equal(byline.tagName, 'P');
  assert.ok(byline.classList.contains('guide-byline'));
  assert.match(byline.textContent, /Innocent Ncube, based in Poland/);
  generated.defaultView.close();
});

test('hosted GPU guide includes the 29% capacity sensitivity note directly after the table', () => {
  const source = fs.readFileSync(new URL('../content/blog/2026-12-02-hosted-llm-apis-vs-dedicated-gpus.md', import.meta.url), 'utf8');
  const rendered = fs.readFileSync(new URL('../public/blog/hosted-llm-apis-vs-dedicated-gpus.html', import.meta.url), 'utf8');
  for (const text of [source, rendered]) {
    assert.match(text, /188,070/);
    assert.match(text, /29% lower/);
    assert.match(text, /~134,000/);
    assert.match(text, /break-even crossover becomes unreachable/);
    assert.match(text, /single-replica dedicated GPU win band disappears completely/);
  }
  const start = source.indexOf('Unlike the published API and GPU prices');
  const end = source.indexOf('Extra digits show');
  assert.ok(start > source.indexOf('| 190,000 |') && end > start);
  const note = source.slice(start, end).trim();
  assert.equal((note.match(/[.!?](?=\s|$)/g) || []).length, 2, note);
});

test('new engineering guides publish with discoverable URLs, relevant tool links and worked-scenario CTAs', () => {
  const cases = [
    {
      slug: 'hosted-llm-apis-vs-dedicated-gpus',
      engine: '/engine?workload=chat&reqs=150000&in=1000&out=300&tier=small&privacy=cloud',
      tools: ['fireworks', 'runpod'],
    },
    {
      slug: 'production-rag-cost-traps',
      engine: '/engine?workload=rag&reqs=4000&in=2200&out=300',
      tools: ['fireworks'],
    },
    {
      slug: '8b-vs-70b-open-weights-production',
      engine: '/engine',
      related: '/blog/inference-engine-decision-framework',
      tools: ['fireworks', 'runpod'],
    },
    {
      slug: 'sandboxing-ai-coding-agents-mcp',
      engine: '/engine?workload=coding',
      related: '/blog/how-to-review-ai-agent-pull-requests',
      tools: ['github-copilot'],
    },
  ];
  const readPublic = (file) => fs.readFileSync(new URL(`../public/${file}`, import.meta.url), 'utf8');
  const index = readPublic('blog.html');
  const feed = readPublic('feed.xml');
  const sitemap = readPublic('sitemap.xml');
  const { affiliateStack } = JSON.parse(fs.readFileSync(new URL('../data/monetization.json', import.meta.url), 'utf8'));
  for (const { slug, engine, related, tools } of cases) {
    const route = `/blog/${slug}`;
    const canonical = `${SITE}${route}`;
    const { window } = new JSDOM(readPublic(`blog/${slug}.html`));
    try {
      const { document } = window;
      const article = document.querySelector('.blog-body');
      assert.equal(document.querySelector('link[rel="canonical"]').getAttribute('href'), canonical);
      assert.ok(document.querySelector('h1.page-title'), slug);
      assert.ok(article.querySelector('table'), slug);
      assert.ok(article.querySelector(`a[href="${engine}"]`), slug);
      assert.ok(article.querySelector('a[href="/toolkit"]'), slug);
      if (related) assert.ok(article.querySelector(`a[href="${related}"]`), slug);
      const stack = document.querySelector('.builder-stack');
      assert.ok(stack.querySelector('.stack-disclosure'), slug);
      for (const key of tools) {
        const entry = affiliateStack.find((provider) => provider.key === key);
        const href = new URL(entry.affiliateUrl || entry.referenceUrl).href;
        const link = [...stack.querySelectorAll('a')].find((item) => item.href === href);
        assert.ok(link, `${slug} should link to ${key}`);
        assert.equal(link.relList.contains('sponsored'), Boolean(entry.affiliateUrl), key);
      }
      assert.ok(index.includes(`href="${route}"`), slug);
      assert.ok(feed.includes(`<link>${canonical}</link>`), slug);
      assert.ok(sitemap.includes(`<loc>${canonical}</loc>`), slug);
    } finally {
      window.close();
    }
  }
});
