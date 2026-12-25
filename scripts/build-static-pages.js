#!/usr/bin/env node
// scripts/build-static-pages.js
// Writes the static, crawlable pages that Cloudflare Pages serves straight
// from public/ (there is no build step there, so the output is committed):
//
//   public/issues/YYYY-MM-DD.html   one page per newsletter issue  -> /issues/YYYY-MM-DD
//   public/issues.html              newsletter archive              -> /issues
//   public/digests/YYYY-MM-DD.html  one page per weekly digest      -> /digests/YYYY-MM-DD
//   public/blog.html                original guides index           -> /blog
//   public/blog/<slug>.html         one page per blog post          -> /blog/<slug>
//   public/advertise.html           sponsor storefront             -> /advertise
//   public/toolkit.html             free and paid toolkit          -> /toolkit
//   public/engine.html              inference cost calculator      -> /engine
//   public/sw.js                   published guides in the offline precache
//   public/rss.xml                  Guides and Friday issues only
//   public/feed.xml                 RSS 2.0 for issues, digests and blog guides -> /feed.xml
//   public/sitemap.xml              every public page, real lastmod dates
//
// Issue text comes from the beehiiv post (the #content-blocks part, up to
// "Keep reading"), cleaned down to plain headings, paragraphs, lists and
// links. It is fetched once per issue and kept in public/data/issue-archive.json,
// which also remembers issues that have dropped out of signal-issues.json
// (that file keeps only the newest 12), so no issue page ever disappears.
// If beehiiv cannot be reached the page uses the issue's short stories and
// is filled in on a later run.
//
// The header, footer and newsletter card are copied from
// public/digests.html (between the <!-- shared:... --> markers), so the
// pages always match the rest of the site.
//
// Usage: node scripts/build-static-pages.js [--offline] [--now=<ISO timestamp>]
// Run by update-data.yml (every 3 hours) and generate-digest.yml (Mondays).

import fs from 'node:fs';
import { shareRenderer } from './lib/share-image.js';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mdToHtml, parseFrontMatter } from './lib/blog-markdown.js';
import { decodeEntities } from './lib/decode-entities.js';
import { curateDigest, digestOverview, digestSummary, parseDigest } from './lib/digest-editorial.js';
import { enginePageOptions } from './lib/engine-page.js';
import { countWords, WORDS_PER_MINUTE } from './lib/read-time.js';
import { validatePricingConfig } from '../public/assets/engine-math.js';
import { FEEDS as NEWS_FEEDS } from './fetch-news.js';
import { FEEDS as REVIEW_FEEDS } from './fetch-reviews.js';
import { CATEGORIES as ARXIV_CATEGORIES, MAX_RESULTS as ARXIV_MAX } from './fetch-papers.js';
import { SUBREDDITS, POSTS_PER_SUB } from './fetch-reddit.js';
import {
  googleNewsUrl, PREBUILT_NEWS_LOCALES, REGIONS, LANGUAGES, DEFAULT_REGION, DEFAULT_LANGUAGE,
} from './lib/news-locale.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
function versionedAsset(filename) {
  const revision = createHash('sha256').update(fs.readFileSync(path.join(PUBLIC, 'assets', filename))).digest('hex').slice(0, 12);
  return `/assets/${filename}?v=${revision}`;
}

const DISTRIBUTION_STYLE = versionedAsset('distribution.css');
const SHARE_SCRIPT = versionedAsset('share.js');
const PUBLICATION_STYLE = versionedAsset('publication.css');
const STORY_CARD_STYLE = versionedAsset('story-cards.css');
const SIGNUP_STYLE = versionedAsset('signup.css');
const SIGNUP_SCRIPT = versionedAsset('signup.js');
const SITE_CHROME_SCRIPT = versionedAsset('site-chrome.js');
const BOOKMARK_SCRIPT = versionedAsset('bookmarks.js');
const GUIDE_FILTER_SCRIPT = versionedAsset('blog.js');
const monetization = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'monetization.json'), 'utf8'));
export const SITE = 'https://signaltechnews.com';
export const SITE_NAME = 'Friday Signal Briefing · Signal Tech';
const NEWSLETTER = 'https://dailysignaltech.beehiiv.com';
const SUBSCRIBE_ACTION = '/form/subscribe';

// Per-page Open Graph cards (all 1200x630 PNG files in public/assets).
const OG = {
  default: 'og-briefing.png',
  home: 'og-home.png',
  feed: 'og-feed.png',
  engine: 'og-engine.png',
  blog: 'og-blog.png',
  issue: date => `share/issue-${date}.png`,
  guide: slug => `share/guide-${slug}.png`,
  issues: 'og-issues.png',
  digest: 'og-digest.png',
  toolkit: 'og-toolkit.png',
};

// Contextual mid-article content upgrades for the top engineering guides.
// Each box carries its own one-field beehiiv form with a guide-specific source tag.
const GUIDE_UPGRADES = {
  'prompt-caching-structure-prompts-for-cache-hits': {
    title: 'Download the Prompt Prefix Audit &amp; Cache ROI Sheet',
    blurb: 'A one-page audit for your rendered request order, cache-read fields and the monthly saving from stable prefixes. Uses the same £528 → £285 model as this guide.',
    cta: 'Email me the cache ROI sheet',
  },
  'hosted-llm-apis-vs-dedicated-gpus': {
    title: 'Get the GPU Break-Even Calculation Sheet',
    blurb: 'A worksheet for replica cost, API cost per request, capacity at 65% utilisation and the first request count where a dedicated GPU wins — plus the second-replica check.',
    cta: 'Send the break-even sheet',
  },
  '8b-vs-70b-open-weights-production': {
    title: 'Grab the VRAM &amp; KV-Cache Sizing Cheat Sheet',
    blurb: 'Weight footprints for BF16, 8-bit and 4-bit checkpoints, KV-cache bytes per live token for 8B and 70B, and the concurrency points that break 24 GiB and 48 GiB budgets.',
    cta: 'Send the sizing cheat sheet',
  },
  'small-eval-set-for-an-llm-feature': {
    title: 'Get the JSON/YAML Eval Release Gate Template',
    blurb: 'Copy-paste case files, graders, a held-out slice and a release threshold that blocks releases on severe failures instead of averages.',
    cta: 'Send the eval gate template',
  },
  'dependency-cooldowns-cargo-npm-python': {
    title: 'Get the Cargo, pnpm &amp; uv Cooldown Config Pack',
    blurb: 'Copy-paste configs for Cargo, Dependabot, pnpm and uv, with a scoped override command for urgent security fixes and a weekly review checklist.',
    cta: 'Send the cooldown configs',
  },
  'production-rag-cost-traps': {
    title: 'Get the RAG Cost Trap Audit Sheet',
    blurb: 'Chunk-overlap math, the reranker budget test and the four-passage versus eight-passage comparison ($600 → $408 a month in the worked example).',
    cta: 'Send the RAG audit sheet',
  },
};

const GUIDE_STATS = {
  'hosted-llm-apis-vs-dedicated-gpus': '134,154 req/day break-even',
  'prompt-caching-structure-prompts-for-cache-hits': '£528 → £285 per month',
  '8b-vs-70b-open-weights-production': '14.9 GiB vs 130.4 GiB',
  'dependency-cooldowns-cargo-npm-python': '7-day adoption window',
  'production-rag-cost-traps': '$600 → $408 per month',
  'cascading-model-router-escalation': '80% of easy requests',
  'multi-step-agent-token-budget': '6 model calls',
  'serverless-gpu-cold-start-warm-replica': '24 GB of weights',
};
const USER_AGENT = 'signal-personal-dashboard/1.0 (+https://github.com/Primetimeplayer/signal-tech)';
const DATE_ID = /^\d{4}-\d{2}-\d{2}$/;
const METHODOLOGY_UPDATED = '2026-12-13';

export const ORGANIZATION = {
  '@type': 'NewsMediaOrganization',
  '@id': `${SITE}/#organization`,
  name: 'Signal Tech',
  url: `${SITE}/`,
  logo: { '@type': 'ImageObject', url: `${SITE}/assets/icon-512.png`, width: 512, height: 512 },
  sameAs: ['https://x.com/SignalTechNews', 'https://www.linkedin.com/company/signaltechnews', NEWSLETTER],
};

const HUB = 'https://innocentncube.pages.dev';
const CURATOR = { '@id': HUB };
const BYLINE = '<p class="page-sub">By <a href="/about">Innocent Ncube</a> · Software Engineer &amp; Curator</p>';
const PUBLICATION_GRAPH = [
  { ...ORGANIZATION, url: SITE, founder: CURATOR },
  {
    '@type': 'WebSite',
    '@id': `${SITE}/#website`,
    name: SITE_NAME,
    description: 'Production AI engineering math, inference benchmarks and the 5-minute Friday briefing for engineers shipping AI systems.',
    url: SITE,
    publisher: CURATOR,
  },
  {
    '@type': 'Person',
    '@id': HUB,
    name: 'Innocent Ncube',
    url: HUB,
    sameAs: ['https://www.linkedin.com/in/MrInnocentN', 'https://github.com/Primetimeplayer', 'https://x.com/MrInnocentN', HUB, 'https://loftandledge.com'],
  },
];

// Top-level pages in the sitemap, in order. 404 and offline are left out.
const STATIC_PAGES = [
  ['/', 'index.html'],
  ['/feed', 'feed.html'],
  ['/digests', 'digests.html'],
  ['/issues', null],
  ['/blog', 'blog.html'],
  ['/engine', 'engine.html'],
  ['/about', 'about.html'],
  ['/editorial', 'editorial.html'],
  ['/methodology', 'methodology.html'],
  ['/advertise', 'advertise.html'],
  ['/toolkit', 'toolkit.html'],
  ['/contact', 'contact.html'],
  ['/privacy', 'privacy.html'],
  ['/terms', 'terms.html'],
];

// ---------- small helpers ----------

export function esc(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

function day(value) {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

function maxDay(...values) {
  return values.filter(Boolean).sort().pop() || '';
}

function longDate(id) {
  return new Date(`${id}T12:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  });
}

function shortDate(id) {
  return new Date(`${id}T12:00:00Z`).toLocaleDateString('en-US', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  });
}

function jsonLd(graph) {
  // "</" must not appear inside a <script> block.
  return `<script type="application/ld+json">\n${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }, null, 2).replace(/<\//g, '<\\/')}\n</script>`;
}

// Keep the hand-authored pages in sync with generated editions on every build.
function withPublicationGraph(html, ...nodes) {
  return replaceBlock(html, 'schema', jsonLd([...PUBLICATION_GRAPH, ...nodes]), 'publication');
}

function writeIfChanged(file, content) {
  const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content);
  if (fs.existsSync(file) && fs.readFileSync(file).equals(bytes)) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
  return true;
}

// ---------- monetization shared by authored and generated pages ----------

function httpsUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch {}
  return '';
}

export function gumroadCheckoutUrl(value) {
  return httpsUrl(value);
}

function subscribeUrl(medium, campaign = 'signup_box') {
  const url = new URL(monetization.toolkit.subscribeUrl);
  url.searchParams.set('utm_source', 'signaltechnews');
  url.searchParams.set('utm_medium', medium);
  url.searchParams.set('utm_campaign', campaign);
  return url.href;
}

function contactLink() {
  const email = esc(monetization.contactEmail);
  return '<a data-contact-email href="mailto:' + email + '">' + email + '</a>';
}

function emailRequest(subject, lines) {
  const body = lines.join('\r\n');
  return 'mailto:' + monetization.contactEmail + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
}

function sponsorRequest(name) {
  return emailRequest('Signal Tech sponsorship: ' + name, [
    'Package: ' + name, 'Preferred week:', 'Brand and destination URL:', 'Campaign details:', '',
  ]);
}

export function cloudflareBeacon(token) {
  const value = String(token || '').trim();
  if (!value) return '';
  const settings = esc(JSON.stringify({ token: value, spa: false }));
  return '<script id="cloudflare-web-analytics" type="module" src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon="' + settings + '"></script>';
}

function applyMonetization(html, beacon) {
  return html
    .replace(/<a data-contact-email href="[^"]*">[^<]*<\/a>/g, contactLink)
    .replace(/(data-newsletter-embed src=")[^"]*"/g, (_, start) => start + esc(httpsUrl(monetization.toolkit.subscribeEmbedUrl)) + '"')
    .replace(/(data-newsletter-noscript href=")[^"]*"/g, (_, start) => start + esc(subscribeUrl('noscript')) + '"')
    .replace(/(<\/title>\n)(?:<script id="cloudflare-web-analytics" [^\n]*\n)?/, (_, title) => title + (beacon ? beacon + '\n' : ''));
}

function replaceBlock(html, name, content, namespace = 'monetization') {
  const start = '<!-- ' + namespace + ':' + name + ' -->';
  const end = '<!-- /' + namespace + ':' + name + ' -->';
  const block = new RegExp(start + '[\\s\\S]*?' + end);
  if (!block.test(html)) throw new Error('Missing ' + start);
  return html.replace(block, () => [start, content, end].filter(Boolean).join('\n'));
}

export function sponsorSlot(sponsor, placement) {
  const name = String(sponsor?.name || '').trim();
  const href = httpsUrl(sponsor?.url);
  if (!name || !href) return '';
  const tagline = String(sponsor.tagline || '').trim();
  return (
    '<aside class="sponsor-slot sponsor-' + esc(placement) + '" aria-label="Sponsored">' +
    '<a class="sponsor-link" href="' + esc(href) + '" target="_blank" rel="sponsored noopener noreferrer">' +
    '<span class="sponsor-label">Sponsored</span>' +
    '<strong class="sponsor-name">' + esc(name) + '</strong>' +
    (tagline ? '<span class="sponsor-tagline">' + esc(tagline) + '</span>' : '') +
    '<span class="sponsor-cta" aria-hidden="true">Visit &rarr;</span></a></aside>'
  );
}

export function activeSponsorSlot(placement, sponsors = monetization.activeSponsors) {
  const configPlacement = placement === 'in-feed' ? 'inFeed' : placement;
  if (!Array.isArray(sponsors)) return sponsorSlot(sponsors?.[configPlacement], placement);
  for (const sponsor of sponsors) {
    if (sponsor.placements && !sponsor.placements.includes(configPlacement) && !sponsor.placements.includes(placement)) continue;
    const slot = sponsorSlot(sponsor, placement);
    if (slot) return slot;
  }
  return '';
}

export function builderStack(slug, entries = monetization.affiliateStack) {
  const tools = entries.filter((entry) => entry.guideSlugs.includes(slug)).map((entry) => {
    const affiliateUrl = httpsUrl(entry.affiliateUrl);
    return { ...entry, url: affiliateUrl || httpsUrl(entry.referenceUrl), affiliate: Boolean(affiliateUrl) };
  }).filter((entry) => entry.url);
  if (!tools.length) return '';
  const items = tools.map((entry) =>
    '        <li><div><span class="stack-category">' + esc(entry.category) + '</span> ' +
    '<a href="' + esc(entry.url) + '" target="_blank" rel="' + (entry.affiliate ? 'sponsored ' : '') + 'noopener noreferrer">' + esc(entry.name) + '</a>' +
    (entry.affiliate ? ' <span class="stack-affiliate">Affiliate link</span>' : '') +
    '</div><p>' + esc(entry.description) + '</p></li>',
  ).join('\n');
  return '      <aside class="builder-stack" aria-labelledby="builderStackTitle">\n' +
    '        <h2 id="builderStackTitle">Tools &amp; Infrastructure Compared</h2>\n' +
    '        <p class="stack-disclosure">Signal Tech may earn a commission if you buy through an affiliate link. Our editorial comparisons are independent.</p>\n' +
    '        <ul>\n' + items + '\n        </ul>\n      </aside>';
}

// ---------- beehiiv post text ----------

const KEEP = new Set(['h2', 'h3', 'h4', 'p', 'ul', 'ol', 'li', 'hr', 'strong', 'b', 'em', 'i', 'br', 'a', 'blockquote']);
const DROP_WITH_CONTENT = /<(script|style|svg|iframe|noscript|button|form|select|textarea|template|figure|picture|video|audio)\b[\s\S]*?<\/\1\s*>/gi;
const VOID = new Set(['hr', 'br']);

function safeHref(href) {
  try {
    const u = new URL(href.replace(/&amp;/g, '&'));
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
  } catch { return ''; }
}

// Turns beehiiv post HTML into a small, safe subset: headings (h1 becomes h2,
// h5/h6 become h4), paragraphs, lists, quotes, rules, bold, italics, line
// breaks and http(s) links. Every attribute except a link's href is dropped.
export function sanitiseHtml(html = '') {
  let out = String(html).replace(/<!--[\s\S]*?-->/g, '').replace(DROP_WITH_CONTENT, '');
  out = out.replace(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g, (_, close, rawTag, attrs) => {
    let tag = rawTag.toLowerCase();
    if (tag === 'h1') tag = 'h2';
    if (tag === 'h5' || tag === 'h6') tag = 'h4';
    if (!KEEP.has(tag)) return '';
    if (close) return VOID.has(tag) ? '' : `</${tag}>`;
    if (tag === 'a') {
      const m = /\shref\s*=\s*("([^"]*)"|'([^']*)')/i.exec(attrs);
      const href = m ? safeHref(m[2] ?? m[3] ?? '') : '';
      return href ? `<a href="${esc(href)}" rel="noopener">` : '<a>';
    }
    return `<${tag}>`;
  });
  // Links without a usable href become plain text.
  out = out.replace(/<a>([\s\S]*?)<\/a>/g, '$1');
  // Empty blocks left over from beehiiv's wrappers.
  for (let i = 0; i < 3; i++) out = out.replace(/<(p|li|h2|h3|h4|strong|em|b|i|blockquote|ul|ol)>\s*(?:<br>\s*)*<\/\1>/g, '');
  out = out.replace(/[ \t]*\n[ \t\n]*/g, '\n').replace(/>\s+</g, (m) => (m.includes('\n') ? '>\n<' : m));
  return out.trim();
}

// Pulls the readable body out of a beehiiv post page: everything inside
// #content-blocks, stopping before the "Keep reading" block.
export function extractPostBody(page = '') {
  const start = page.search(/<div[^>]*\bid=["']content-blocks["'][^>]*>/i);
  if (start < 0) return '';
  let body = page.slice(start);
  body = body.slice(body.indexOf('>') + 1);
  const stop = body.search(/<h[1-6][^>]*>(?:\s*<[^>]+>)*\s*Keep reading/i);
  if (stop >= 0) body = body.slice(0, stop);
  else {
    const end = body.search(/<footer\b|<\/main>/i);
    if (end >= 0) body = body.slice(0, end);
  }
  const clean = sanitiseHtml(body);
  return clean.replace(/<[^>]+>/g, '').trim().length >= 200 ? clean : '';
}

// Archive of every issue ever seen, newest first. Entries from
// signal-issues.json win for metadata; fetched text is kept.
export function mergeArchive(archive = {}, issues = []) {
  const byDate = new Map((archive.issues || []).map((i) => [i.date, i]));
  for (const issue of issues) {
    if (!issue || !DATE_ID.test(issue.date || '')) continue;
    const prev = byDate.get(issue.date) || {};
    byDate.set(issue.date, {
      issueNumber: issue.issueNumber, title: issue.title, date: issue.date, url: issue.url,
      stories: issue.stories || [],
      html: prev.url === issue.url ? prev.html || '' : '',
      fetchedAt: prev.url === issue.url ? prev.fetchedAt || '' : '',
    });
  }
  return { issues: [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date)) };
}

async function fillIssueText(archive, { request = fetch, offline = false, log = console.log } = {}) {
  if (offline) return;
  for (const issue of archive.issues) {
    if (issue.html || !/^https:\/\/[^/]*beehiiv\.com\/p\//.test(issue.url || '')) continue;
    try {
      const res = await request(issue.url, { headers: { 'User-Agent': USER_AGENT } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = extractPostBody(await res.text());
      if (!html) throw new Error('no #content-blocks text found');
      issue.html = html;
      issue.fetchedAt = new Date().toISOString();
      log(`issue ${issue.date}: fetched full text`);
    } catch (err) {
      log(`issue ${issue.date}: using the short stories for now (${err.message})`);
    }
  }
}

// ---------- weekly digest markdown (same format as assets/digests.js) ----------

export { parseDigest };

// ---------- shared page chrome ----------

export function readChrome(digestsHtml) {
  const block = (name) => {
    const m = new RegExp(`<!-- shared:${name}[^>]*-->([\\s\\S]*?)<!-- /shared:${name} -->`).exec(digestsHtml);
    if (!m) throw new Error(`public/digests.html is missing the <!-- shared:${name} --> block`);
    return m[1].trim();
  };
  const head = /^([\s\S]*?)<title>/.exec(digestsHtml);
  const cookieBlock = /<!-- shared:cookie[^>]*-->([\s\S]*?)<!-- \/shared:cookie -->/.exec(digestsHtml);
  const assets = /(<link rel="icon"[\s\S]*?)<\/head>/.exec(digestsHtml);
  const newsletter = /<template id="newsletterTemplate">([\s\S]*?)<\/template>/.exec(digestsHtml);
  if (!head || !assets || !newsletter) throw new Error('public/digests.html does not have the expected head or newsletter template');
  return {
    preamble: head[1].trimEnd(),
    assets: assets[1]
      .replace(/<link rel="preload"[^>]*>\s*/g, '')
      .replace(/<!-- publication:styles -->[\s\S]*?<!-- \/publication:styles -->/, '')
      .trimEnd(),
    mast: block('mast').replace(/\s+aria-current="page"/, ''),
    footer: block('footer'),
    cookie: cookieBlock ? cookieBlock[1].trim() : '',
    newsletter: newsletter[1].trim(),
  };
}

// The newsletter card on the generated pages: the shared beehiiv card from
// digests.html with a reader-facing heading and note, plus a plain link to
// the beehiiv subscribe page for browsers that block the embedded form. The
// link carries UTM tags so beehiiv shows which page each signup came from.
function campaignValue(campaign) {
  if (typeof campaign === 'string' && campaign.trim()) return campaign.trim();
  if (campaign && typeof campaign === 'object' && String(campaign.campaign || '').trim()) {
    return String(campaign.campaign).trim();
  }
  return 'signup_box';
}

export function newsletterBox(chrome, medium, campaign) {
  // The third argument sets utm_campaign (a slug string, or { campaign }).
  // Callers that omit it keep signup_box.
  const campaignSlug = campaignValue(campaign);
  const checklists = campaign?.checklists === true;
  const heading = checklists ? 'Friday Signal Briefing + free checklists' : 'Friday Signal Briefing · Signal Tech';
  const note = checklists
    ? 'Subscribe for the Friday Signal Briefing and get the free AI Engineering Decision Checklists for API rewrite verification and inference selection.'
    : 'One deep engineering breakdown, three production signals and a Tool of the Week. Free, 5-minute read.';
  const template = checklists
    ? chrome.newsletter.replace('class="newsletter-card page-newsletter"', 'class="newsletter-card page-newsletter lead-magnet"')
    : chrome.newsletter;
  const form = template
    .replace(/(<h2 id="newsletterTitle">)[\s\S]*?(<\/h2>)/, '$1' + heading + '$2')
    .replace(/(<p class="newsletter-note">)[\s\S]*?(<\/p>)/, '$1' + note + '$2')
    .replace('data-source="newsletter_card"', `data-source="newsletter_card" data-medium="${esc(medium)}"`)
    .replace('data-campaign="signup_box"', `data-campaign="${esc(campaignSlug)}"`)
    .replace(/(<input type="hidden" name="utm_medium" value=")[^"]*"/, `$1${esc(medium)}"`)
    .replace(/(<input type="hidden" name="utm_campaign" value=")[^"]*"/, `$1${esc(campaignSlug)}"`);
  return form;
}

// Inline one-field signup form used by content upgrades and the Engine report card.
export function inlineSignup({ source, medium, campaign, action = SUBSCRIBE_ACTION, cta = 'Subscribe free', extra = {}, successMessage }) {
  const extraFields = Object.entries(extra).map(([name, value]) =>
    `<input type="hidden" name="${esc(name)}" value="${esc(value)}">`,
  ).join('\n      ');
  return `<form class="signup-form" data-signup-form data-source="${esc(source)}" data-campaign="${esc(campaign)}" data-loading-label="Sending…"${successMessage ? ` data-success-message="${esc(successMessage)}"` : ''} action="${esc(action)}" method="post" novalidate>
      <div class="signup-field">
        <input type="email" name="email" autocomplete="email" inputmode="email" placeholder="you@company.com" aria-label="Work email" required>
      </div>
      <input class="signup-hp" type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
      <input type="hidden" name="utm_source" value="signaltechnews">
      <input type="hidden" name="utm_medium" value="${esc(medium)}">
      <input type="hidden" name="utm_campaign" value="${esc(campaign)}">${extraFields ? '\n      ' + extraFields : ''}
      <button type="submit">${esc(cta)}</button>
      <p class="signup-status" role="status" aria-live="polite"></p>
    </form>`;
}

export function guideUpgradeBox(slug) {
  const upgrade = GUIDE_UPGRADES[slug];
  if (!upgrade) return '';
  const source = `guide:${slug}`;
  return `<aside class="guide-upgrade" aria-label="Content upgrade" data-content-upgrade="${esc(slug)}">
  <p class="guide-upgrade-kicker">Free worksheet · ${esc(GUIDE_UPGRADES[slug].title.replace(/&amp;/g, '&'))}</p>
  <h3>${upgrade.title}</h3>
  <p>${upgrade.blurb}</p>
  ${inlineSignup({ source, medium: `guide_${slug}`, campaign: `guide_${slug}`, cta: upgrade.cta, successMessage: 'On its way. Check your inbox for the worksheet, and look for the Friday Signal Briefing.' })}
  <p class="guide-upgrade-note">Free PDF delivered by Friday Signal Briefing · Signal Tech. No spam. Unsubscribe in one click.</p>
</aside>`;
}

function brandTitle(title) {
  return String(title).replace(/\s+—\s+Signal Tech$/, ` — ${SITE_NAME}`);
}

function page(chrome, { title, description, url, ogType = 'article', graph, bodyClass, main, scripts = [], styles = [], modules = [], image }) {
  const t = esc(brandTitle(title));
  const d = esc(description);
  const imageUrl = esc(image || `${SITE}/assets/${OG.default}`);
  const pathname = new URL(url).pathname;
  const mast = chrome.mast.replace(/(<a class="mast-link" href="(\/[^"]+)")/g, (tag, _, href) => {
    if (pathname === href) return tag + ' aria-current="page"';
    if (pathname.startsWith(href + '/')) return tag + ' aria-current="location"';
    return tag;
  });
  return `${chrome.preamble}
<title>${t}</title>
<meta name="description" content="${d}">
<meta name="author" content="${graph.some((item) => item.author?.['@id'] === HUB) ? 'Innocent Ncube' : 'Signal Tech'}">
<meta name="robots" content="index, follow">
<link rel="canonical" href="${url}">
<link rel="alternate" type="application/rss+xml" title="Signal Tech guides and Friday issues" href="${SITE}/rss.xml">
<meta property="og:type" content="${ogType}">
<meta property="og:site_name" content="${SITE_NAME}">
<meta property="og:locale" content="en_GB">
<meta property="og:title" content="${t}">
<meta property="og:description" content="${d}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${imageUrl}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${t}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:site" content="@SignalTechNews">
<meta name="twitter:title" content="${t}">
<meta name="twitter:description" content="${d}">
<meta name="twitter:image" content="${imageUrl}">
<meta name="twitter:image:alt" content="${t}">
${jsonLd(graph)}
${chrome.assets}
<link rel="stylesheet" href="${SIGNUP_STYLE}">
${styles.map((href) => `<link rel="stylesheet" href="${href}">\n`).join('')}</head>
<body class="site-page ${bodyClass}">
<a class="skip-link" href="#main">Skip to main content</a>

${mast}

<div class="wrap page-wrap">
  <main class="page-main" id="main" tabindex="-1">
${main}
  </main>

  ${chrome.footer}
</div>

<script src="${SITE_CHROME_SCRIPT}" defer></script>
<script src="${SIGNUP_SCRIPT}" defer></script>
${[...scripts.map((src) => `<script src="${src}" defer></script>`), ...modules.map((src) => `<script type="module" src="${src}"></script>`)].join('\n')}
</body>
</html>
`;
}

function blockText(inner = '') {
  return decodeEntities(String(inner).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

// A source line that ends on "·", or a following paragraph that is only
// "·" plus one link, is one list split across two paragraphs. Join them.
// "Notify me" on an st.com link is the publisher's signup button, not the
// source name; the page is ST's.
export function repairSourceLines(html = '') {
  let out = String(html).replace(
    /<a href="([^"]*st\.com[^"]*)"([^>]*)>Notify me<\/a>/gi,
    '<a href="$1"$2>ST</a>',
  );
  let prev = '';
  while (out !== prev) {
    prev = out;
    out = out.replace(
      /<p>([\s\S]*?)\s*(?:·|&middot;)\s*<\/p>\s*<p>\s*(?:·|&middot;)?\s*(<a\b[\s\S]*?<\/a>)\s*<\/p>/gi,
      '<p>$1 · $2</p>',
    );
    out = out.replace(
      /<p>([\s\S]*?)<\/p>\s*<p>\s*(?:·|&middot;)\s*(<a\b[\s\S]*?<\/a>)\s*<\/p>/gi,
      '<p>$1 · $2</p>',
    );
  }
  return out;
}

function sectionKind(heading = '') {
  const text = heading.toLowerCase();
  if (text.includes('core engineering breakdown') || text.includes('core breakdown') || text.includes('big signal')) return 'big';
  if (text.includes('production signal') || text.includes('quick hit')) return 'quick';
  if (text.includes('tool of the week')) return 'tool';
  return '';
}

function afterColon(heading = '') {
  const at = heading.indexOf(':');
  return (at >= 0 ? heading.slice(at + 1) : heading).trim();
}

function inShort(text = '') {
  return String(text).replace(/^in short\s*:\s*/i, '').trim();
}

function firstSentence(text = '') {
  const match = /^(.+?[.!?])(?=\s|$)/.exec(String(text).trim());
  return (match ? match[1] : String(text)).trim();
}

function sectionParas(blocks, index) {
  const out = [];
  for (let j = index + 1; j < blocks.length && blocks[j].tag !== 'h2'; j += 1) out.push(blocks[j]);
  return out;
}

// Prefer the issue's own "In short:" line. If a section only has
// "Why it matters:", use that sentence. Never write a new one.
function soWhatIn(paras) {
  const short = paras.find((b) => /^in short\s*:/i.test(b.text));
  if (short) return inShort(short.text);
  const why = paras.find((b) => /^why (?:it|this) matters\s*:/i.test(b.text));
  if (!why) return '';
  return firstSentence(why.text.replace(/^why (?:it|this) matters\s*:\s*/i, ''));
}

// One scannable line per story already in the issue: Big Signal, each
// Quick Hit, and Tool of the Week. Titles and so-whats come from the
// headings and "In short:" lines. Nothing is added.
export function glanceItems(html = '') {
  const blocks = [...String(html).matchAll(/<(h2|p)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => ({
    tag: m[1].toLowerCase(),
    html: m[2],
    text: blockText(m[2]),
  })).filter((b) => b.text);
  const items = [];
  let kind = '';
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    if (block.tag === 'h2') {
      kind = sectionKind(block.text);
      if (kind === 'big' || kind === 'tool') {
        items.push({
          label: kind === 'big' ? 'Core breakdown' : 'Tool of the Week',
          title: afterColon(block.text),
          soWhat: soWhatIn(sectionParas(blocks, i)),
        });
      }
      continue;
    }
    if (kind !== 'quick' || block.tag !== 'p') continue;
    if (/^in short\s*:/i.test(block.text)) {
      let title = '';
      for (let j = i + 1; j < blocks.length && j < i + 4 && blocks[j].tag === 'p'; j += 1) {
        const strong = /<strong>([\s\S]*?)<\/strong>/i.exec(blocks[j].html);
        if (strong) {
          title = blockText(strong[1]).replace(/\.$/, '');
          break;
        }
      }
      if (title) items.push({ label: 'Production signal', title, soWhat: inShort(block.text) });
      continue;
    }
    if (/^(?:what breaks in production|cost impact)\s*:/i.test(block.text)) continue;
    const strong = /^<strong>([\s\S]*?)<\/strong>/i.exec(block.html.trim());
    if (!strong) continue;
    const title = blockText(strong[1]).replace(/\.$/, '');
    if (title && !items.some((item) => item.title === title)) {
      items.push({ label: 'Production signal', title, soWhat: '' });
    }
  }
  return items;
}

export function glanceHtml(items = []) {
  const rows = items.filter((item) => item && item.title);
  if (!rows.length) return '';
  const lis = rows.map((item) => {
    const so = item.soWhat ? ` — ${esc(item.soWhat)}` : '';
    return `<li><strong>${esc(item.label)}.</strong> ${esc(item.title)}${so}</li>`;
  }).join('\n');
  return `<h2>This week at a glance</h2>\n<ul class="week-glance">\n${lis}\n</ul>`;
}

function glanceFromStories(stories = []) {
  return stories.filter((s) => s && s.headline).map((story, index) => {
    const headline = String(story.headline);
    const tool = /tool of the week/i.test(headline);
    return {
      label: tool ? 'Tool of the Week' : index === 0 ? 'Core breakdown' : 'Production signal',
      title: headline.replace(/^tool of the week:\s*/i, ''),
      soWhat: String(story.whyItMatters || '').trim(),
    };
  });
}

// Presentation fixes applied when a page is built. The archive keeps the
// fetched post; this is what readers see at /issues/YYYY-MM-DD.
// Newsletter format v2 (future issues):
//   1. The Core Engineering Breakdown  (one deep, quantified takeaway)
//   2. Three Production Signals       (each paired with what breaks / cost impact)
//   3. Tool of the Week
// Older beehiiv issues used "Big Signal" and "Quick Hits". They are mapped to the
// new headings on the archive page so every issue reads in the same structure.
export function normaliseIssueHeadings(html = '') {
  return String(html)
    .replace(/(<h[2-4]\b[^>]*>[^<]*?)The Big Signal/gi, '$1The Core Engineering Breakdown')
    .replace(/(<h[2-4]\b[^>]*>[^<]*?)Big Signal/gi, '$1The Core Engineering Breakdown')
    .replace(/(<h[2-4]\b[^>]*>[^<]*?)Quick Hits?/gi, '$1Three Production Signals');
}

export function prepareIssueHtml(html = '') {
  let body = normaliseIssueHeadings(repairSourceLines(html)).replace(/The Signal Tech team/g, 'Innocent Ncube');
  if (/This week at a glance/i.test(body)) return body;
  const glance = glanceHtml(glanceItems(body));
  if (!glance) return body;
  return body.replace(/<h2\b/i, `${glance}\n<h2`);
}

function issueDescription(issue) {
  const first = (issue.stories || [])[0];
  const text = first ? `${first.headline}. ${first.whyItMatters || ''}` : issue.title;
  return `Friday Signal Briefing · Signal Tech #${issue.issueNumber}: ${text}`.replace(/\s+/g, ' ').trim().slice(0, 200);
}

function issueOg(issue) {
  const n = Number(issue?.issueNumber);
  const specific = Number.isInteger(n) && n > 0 ? `og-issue-${n}.png` : '';
  return specific && fs.existsSync(path.join(PUBLIC, 'assets', specific)) ? specific : OG.issue(issue.date);
}

export function issuePage(chrome, issue, older, newer) {
  const url = `${SITE}/issues/${issue.date}`;
  const image = `${SITE}/assets/${issueOg(issue)}`;
  const beehiiv = /beehiiv\.com/i.test(String(issue.url || '')) ? String(issue.url) : '';
  const also = beehiiv ? ` <a href="${esc(beehiiv)}" rel="noopener">Also on beehiiv</a>.` : '';
  const body = issue.html
    ? `<div class="issue-body">\n${prepareIssueHtml(issue.html)}\n</div>`
    : `<div class="issue-body">
<p>This week's stories in short. The full write-up is added when the Friday issue is copied onto this page.</p>
${glanceHtml(glanceFromStories(issue.stories || []))}
<ul>
${(issue.stories || []).map((s) => `<li><strong>${esc(s.headline)}.</strong> ${esc(s.whyItMatters || '')}</li>`).join('\n')}
</ul>
</div>`;
  const nav = [
    older ? `<a class="page-btn" rel="prev" href="/issues/${older.date}">&larr; Issue #${esc(older.issueNumber)}</a>` : '',
    `<a class="page-btn" href="/issues">All issues</a>`,
    newer ? `<a class="page-btn" rel="next" href="/issues/${newer.date}">Issue #${esc(newer.issueNumber)} &rarr;</a>` : '',
  ].filter(Boolean).join('\n        ');
  const main = `    <article class="issue-article">
      <header class="page-head">
        <p class="page-kicker">Friday Signal Briefing · Issue #${esc(issue.issueNumber)}</p>
        <h1 class="page-title">${esc(issue.title)}</h1>
        <p class="page-sub"><time datetime="${issue.date}">${esc(longDate(issue.date))}</time></p>
        ${BYLINE}
        <div class="page-actions">
          <a class="page-btn page-btn-primary" href="#newsletterCard">Subscribe free</a>
          ${beehiiv ? `<a class="page-btn" href="${esc(beehiiv)}" rel="noopener">Also on beehiiv</a>` : ''}
        </div>
      </header>
${body}
      <p class="issue-source">First sent by email on ${esc(longDate(issue.date))}. <a href="${esc(url)}">View this issue</a>.${also}</p>
      ${newsletterBox(chrome, 'issue_page', { checklists: true })}
      <nav class="page-actions issue-nav" aria-label="More issues">
        ${nav}
      </nav>
    </article>`;
  const graph = [
    ...PUBLICATION_GRAPH,
    {
      '@type': 'Article',
      '@id': `${url}#article`,
      headline: String(issue.title).slice(0, 110),
      description: issueDescription(issue),
      datePublished: `${issue.date}T08:00:00+01:00`,
      dateModified: `${issue.date}T08:00:00+01:00`,
      inLanguage: 'en-GB',
      url,
      mainEntityOfPage: url,
      image,
      author: CURATOR,
      publisher: { '@id': ORGANIZATION['@id'] },
      isPartOf: { '@type': 'CollectionPage', '@id': `${SITE}/issues#page`, url: `${SITE}/issues` },
    },
  ];
  return page(chrome, {
    title: `${issue.title} — ${SITE_NAME} #${issue.issueNumber}`,
    description: issueDescription(issue),
    url, graph, bodyClass: 'issue-page', main, image,
  });
}

export function withLatestIssue(html, issue) {
  const href = issue ? `/issues/${esc(issue.date)}` : '/issues';
  const link = `          <a href="${href}">${issue ? 'Read Latest Issue' : 'Issue archive'} &rarr;</a>`;
  const headlines = (issue?.stories || []).map(story => story.headline).filter(Boolean);
  const summary = headlines.slice(1).join(' · ') || headlines[0];
  const card = issue ? `        <article class="issue-card">
          <span class="kicker">Latest issue · #${esc(issue.issueNumber)} · <time datetime="${esc(issue.date)}">${esc(shortDate(issue.date))}</time></span>
          <h3>${esc(issue.title)}</h3>${summary ? `\n          <p>${esc(summary)}</p>` : ''}
          <div class="card-links">
            <a href="${href}">Read issue #${esc(issue.issueNumber)} &rarr;</a>
            <a href="/issues">All issues &rarr;</a>
          </div>
        </article>` : '';
  const hero = replaceBlock(html, 'latest-link', link, 'publication');
  return replaceBlock(hero, 'latest-card', card, 'publication');
}

export function issuesIndexPage(chrome, issues) {
  const url = `${SITE}/issues`;
  const cards = issues.map((issue) => {
    const headlines = (issue.stories || []).map(story => story.headline?.trim()).filter(Boolean);
    const tool = headlines.find(text => /^tool of the week:/i.test(text));
    const summary = headlines.filter(text => text !== tool)
      .map(text => /[.!?…]$/.test(text) ? text : text + '.').join(' ');
    return `        <a class="archive-card" href="/issues/${issue.date}">
          <span class="archive-meta">Issue #${esc(issue.issueNumber)} · <time datetime="${issue.date}">${esc(shortDate(issue.date))}</time></span>
          <h3>${esc(issue.title)}</h3>
          ${summary ? `<p>${esc(summary)}</p>` : ''}${tool ? `\n          <p class="archive-tool">${esc(tool)}</p>` : ''}
          <span class="archive-read">Read issue <span aria-hidden="true">&rarr;</span></span>
        </a>`;
  }).join('\n');
  const main = `    <header class="page-head">
      <p class="page-kicker">Every Friday</p>
      <h1 class="page-title">Friday Signal Briefing archive</h1>
      ${BYLINE}
      <p class="page-sub">One engineering breakdown, three production signals and a tool of the week. Five minutes to read, newest issues first.</p>
      <div class="page-actions">
        <a class="page-btn page-btn-primary" href="#newsletterCard">Subscribe free</a>
        <a class="page-btn" href="/digests">Weekly digests</a>
      </div>
    </header>
    <section class="digest-section" aria-labelledby="issues-all">
      <h2 class="digest-section-title" id="issues-all">All issues</h2>
      <div class="archive-list">
${cards || '          <p class="digest-empty">The first issue is on its way.</p>'}
      </div>
    </section>
    ${newsletterBox(chrome, 'issues_archive', { checklists: true })}`;
  const graph = [
    ...PUBLICATION_GRAPH,
    {
      '@type': 'CollectionPage',
      '@id': `${url}#page`,
      name: 'Friday Signal Briefing archive',
      url,
      isPartOf: { '@id': `${SITE}/#website` },
      publisher: { '@id': ORGANIZATION['@id'] },
      hasPart: issues.map((i) => ({
        '@type': 'Article',
        '@id': `${SITE}/issues/${i.date}#article`,
        headline: i.title,
        url: `${SITE}/issues/${i.date}`,
        datePublished: i.date,
        author: CURATOR,
      })),
    },
  ];
  return page(chrome, {
    title: `Newsletter archive — ${SITE_NAME}`,
    description: 'Every issue of Friday Signal Briefing · Signal Tech: one Core Engineering Breakdown, three Production Signals with cost impact, and a Tool of the Week.',
    url, ogType: 'website', graph, bodyClass: 'issues-page', main, styles: [versionedAsset('archive.css')], image: `${SITE}/assets/${OG.issues}`,
  });
}

function publicationSubscribe(medium, campaign) {
  return `<section class="publication-subscribe" aria-labelledby="publication-subscribe-title">
    <div>
      <h2 id="publication-subscribe-title">Friday Signal Briefing</h2>
      <p>One big story, quick hits and a Tool of the Week for people building with AI, chips and dev tools.</p>
    </div>
    <div class="publication-subscribe-links">
      <a class="publication-button" href="${esc(subscribeUrl(medium, campaign))}">Subscribe</a>
      <a href="/engine">Signal Engine &rarr;</a>
      <a href="/toolkit">Toolkit &rarr;</a>
    </div>
  </section>`;
}

function estimatedMinutes(text) {
  return Math.max(1, Math.ceil(countWords(text) / WORDS_PER_MINUTE));
}

function digestView(entry, data, entries, sponsor, medium) {
  const d = parseDigest(data.markdown);
  const sections = curateDigest(d.sections.flatMap(({ items }) => items));
  const title = d.title || entry.title || 'Signal Weekly';
  const range = d.range || entry.dateRange || entry.id;
  const overview = digestSummary(d.intro.join(' ')) || digestOverview(sections);
  const stories = sections.flatMap(({ items }) => items);
  const minutes = estimatedMinutes([overview, ...stories.map(({ title, summary }) => title + ' ' + summary)].join(' '));
  const position = entries.findIndex(({ id }) => id === entry.id);
  const issueNumber = entries.length - position;
  const older = entries[position + 1];
  const newer = entries[position - 1];
  const archive = entries.map(({ id, dateRange }) =>
    `<a href="/digests/${esc(id)}" data-edition-id="${esc(id)}"${id === entry.id ? ' aria-current="page"' : ''}>${esc(dateRange || id)}</a>`
  ).join('\n');
  const breakdown = sections.map(({ id, label, items }) =>
    `<li><a href="#edition-${id}">${esc(label)} <span>${items.length}</span></a></li>`
  ).join('\n');
  const sectionsHtml = sections.map(({ id, label, items }, index) => `<section class="edition-track" aria-labelledby="edition-${id}">
    <header class="edition-track-head">
      <span class="publication-kicker" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>
      <h2 id="edition-${id}">${esc(label)}</h2>
    </header>
    <div class="edition-stories">
      ${items.map(({ title, url, source, summary }) => `<article class="edition-story">
        <p class="publication-kicker" data-brief-source>${esc(source)} · ${esc(label)}</p>
        <h3 data-brief-title>${esc(title)}</h3>
        ${summary ? `<p class="edition-summary" data-brief-summary>${esc(summary)}</p>` : ''}
        <div class="edition-actions">
          ${summary ? '<button class="publication-link" type="button" data-open-brief aria-haspopup="dialog" hidden>Brief</button>' : ''}
          <a data-brief-link href="${esc(url)}" target="_blank" rel="noopener noreferrer">Read source <span aria-hidden="true">&rarr;</span></a>
        </div>
      </article>`).join('\n')}
    </div>
  </section>`);
  const main = `<div id="digestContent" data-digest-id="${esc(entry.id)}">
    <header class="publication-mast edition-mast">
      <div>
        <p class="publication-kicker">Weekly digest · Issue ${String(issueNumber).padStart(2, '0')}</p>
        <h1 class="page-title">Signal Weekly</h1>
        ${BYLINE}
        ${overview ? `<p class="publication-dek">${esc(overview)}</p>` : ''}
      </div>
      <dl class="edition-facts">
        <div><dt>Edition</dt><dd><time datetime="${esc(entry.id)}">${esc(range)}</time></dd></div>
        <div><dt>Curated stories</dt><dd>${stories.length}</dd></div>
        <div><dt>Reading time</dt><dd>${minutes} min</dd></div>
      </dl>
    </header>
    <nav class="edition-switcher" aria-label="Weekly digest archive">
      <details class="edition-archive">
        <summary>Browse editions</summary>
        <div id="digestList" class="edition-archive-links">${archive}</div>
      </details>
      <div class="edition-switch-actions">
        ${older ? `<a class="publication-link" rel="prev" href="/digests/${esc(older.id)}">&larr; Previous</a>` : ''}
        ${newer ? `<a class="publication-link" rel="next" href="/digests/${esc(newer.id)}">Next &rarr;</a>` : ''}
        <button class="publication-link" type="button" id="digestShare" hidden>Share</button>
      </div>
      <span class="page-status" id="digestShareStatus" role="status"></span>
    </nav>
    ${breakdown ? `<section class="edition-glance" aria-labelledby="edition-glance-title">
      <h2 id="edition-glance-title">At a glance</h2>
      <ul class="publication-pills">${breakdown}</ul>
    </section>` : ''}
    ${sponsor}
    ${sectionsHtml.join('\n')}
    ${publicationSubscribe(medium, entry.id)}
    <dialog class="digest-brief" id="digestBrief" aria-labelledby="digestBriefTitle">
      <div class="digest-brief-controls">
        <p class="publication-kicker">Signal Brief</p>
        <form method="dialog"><button class="publication-link" autofocus>Close</button></form>
      </div>
      <p class="publication-kicker" id="digestBriefSource"></p>
      <h2 id="digestBriefTitle"></h2>
      <p class="digest-brief-label">What changed</p>
      <p id="digestBriefSummary"></p>
      <a class="publication-button" id="digestBriefLink" target="_blank" rel="noopener noreferrer">Read source &rarr;</a>
    </dialog>
  </div>`;
  return { title, description: overview || `${stories.length} engineering stories from ${range}.`, main: main.replace(/^[ \t]+$/gm, '') };
}

export function digestPage(chrome, entry, data, entries, sponsor = '') {
  const url = `${SITE}/digests/${entry.id}`;
  const { title, description, main } = digestView(entry, data, entries, sponsor, 'digest_page');
  const image = `${SITE}/assets/${OG.digest}`;
  const graph = [
    ...PUBLICATION_GRAPH,
    {
      '@type': 'Article',
      '@id': `${url}#article`,
      headline: title.slice(0, 110),
      description,
      datePublished: entry.generatedAt,
      dateModified: entry.updatedAt || entry.generatedAt,
      inLanguage: 'en-GB',
      url,
      mainEntityOfPage: url,
      image,
      author: CURATOR,
      publisher: { '@id': ORGANIZATION['@id'] },
      isPartOf: { '@type': 'CollectionPage', '@id': `${SITE}/digests#page`, url: `${SITE}/digests` },
    },
  ];
  return page(chrome, {
    title: `${title} — ${SITE_NAME}`, description, url, graph, image,
    bodyClass: 'digests-page publication-page', main, styles: [PUBLICATION_STYLE], scripts: [versionedAsset('digests.js')],
  });
}

// ---------- blog (content/blog/*.md -> public/blog.html and public/blog/<slug>.html) ----------

const BLOG_FILE = /^(\d{4}-\d{2}-\d{2})-([a-z0-9-]+)\.md$/i;
export const BLOG_TIME_ZONE = 'Europe/Warsaw';
export const BLOG_PUBLISH_HOUR = 10;

const blogClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: BLOG_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
});

export function isBlogPublished(dateId, now = new Date()) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new TypeError('Expected now to be a valid Date');
  }
  const { year, month, day, hour } = Object.fromEntries(
    blogClock.formatToParts(now).map(({ type, value }) => [type, value]),
  );
  const localDate = `${year}-${month}-${day}`;
  return localDate > dateId || (localDate === dateId && Number(hour) >= BLOG_PUBLISH_HOUR);
}

export function blogNowFromArgs(args) {
  const override = args.find((arg) => arg === '--now' || arg.startsWith('--now='));
  if (override === undefined) return new Date();
  const value = override.slice('--now='.length);
  const dateId = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/.exec(value)?.[1];
  const calendarDate = new Date(`${dateId}T00:00:00Z`);
  const now = new Date(value);
  if (!Number.isFinite(now.getTime()) || !Number.isFinite(calendarDate.getTime())
    || calendarDate.toISOString().slice(0, 10) !== dateId) {
    throw new Error('Invalid --now value. Use an ISO timestamp with a time zone, such as 2026-12-05T10:00:00+01:00.');
  }
  return now;
}

function postImage(image) {
  const raw = String(image || '').trim();
  if (!raw) return '';
  if (raw.startsWith('/') && !raw.startsWith('//') && !/[\s<>"']/.test(raw)) return `${SITE}${raw}`;
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
  } catch { /* fall through to the default share image */ }
  return '';
}

// Insert a content-upgrade box before the second <h2> so it sits mid-article.
function insertMidArticle(html, block) {
  if (!block) return html;
  const h2s = [...html.matchAll(/<h2\b/g)];
  if (h2s.length >= 2) {
    const at = h2s[1].index;
    return html.slice(0, at) + block + '\n' + html.slice(at);
  }
  const p = html.indexOf('</p>');
  if (p >= 0) return html.slice(0, p + 4) + '\n' + block + html.slice(p + 4);
  return block + html;
}

export function readBlogPostSources(contentDir) {
  if (!contentDir || !fs.existsSync(contentDir)) return [];
  const posts = [];
  for (const name of fs.readdirSync(contentDir)) {
    const match = BLOG_FILE.exec(name);
    if (!match) continue;
    const { meta, body } = parseFrontMatter(fs.readFileSync(path.join(contentDir, name), 'utf8'));
    if (meta.draft === true) continue;
    const date = DATE_ID.test(meta.date || '') ? meta.date : match[1];
    posts.push({
      slug: match[2],
      date,
      title: String(meta.title || match[2]),
      description: String(meta.description || ''),
      tags: Array.isArray(meta.tags) ? meta.tags.map((tag) => String(tag)) : [],
      image: String(meta.image || ''),
      byline: String(meta.byline || ''),
      updated: DATE_ID.test(meta.updated || '') && meta.updated > date ? meta.updated : '',
      stat: String(meta.stat || ''),
      takeaway: String(meta.takeaway || ''),
      body,
    });
  }
  return posts;
}

export function loadBlogPosts(contentDir, { now = new Date() } = {}) {
  return readBlogPostSources(contentDir)
    .filter(({ date }) => isBlogPublished(date, now))
    .sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));
}

const GUIDE_TOPICS = [
  { id: 'compute', label: 'Inference & GPUs' },
  { id: 'agents', label: 'AI Agents & APIs' },
  { id: 'data', label: 'RAG & Data' },
];

function guideTopic(post) {
  const subjects = [post.slug.replace(/-/g, ' '), ...(post.tags || [])].join(' ');
  if (/\b(?:rag|retrieval|vector databases?|data pipelines?)\b/i.test(subjects)) return GUIDE_TOPICS[2];
  if (/\b(?:inference|accelerators?|gpus?|tpus?|chips?|quantisation|quantization|open weights)\b/i.test(subjects)) return GUIDE_TOPICS[0];
  return GUIDE_TOPICS[1];
}

function guideDate(post) {
  const date = post.updated || post.date;
  return `<time datetime="${esc(date)}">${post.updated ? 'Updated ' : ''}${esc(shortDate(date))}</time>`;
}

function guideMeta(post, topic, tag = 'div') {
  return `<${tag} class="guide-meta">
    <span class="guide-topic">${esc(topic.label)}</span>
    ${guideDate(post)}
    <span class="guide-read-time">${estimatedMinutes(post.body)} min read</span>
  </${tag}>`;
}

function guideAttributes(post, topic) {
  const keywords = [post.title, post.description, topic.label, ...(post.tags || [])].join(' ');
  return `data-guide-topic="${topic.id}" data-guide-search="${esc(keywords)}"`;
}

export function blogIndexPage(chrome, posts) {
  const url = `${SITE}/blog`;
  const featured = posts.find(({ slug }) => slug === 'hosted-llm-apis-vs-dedicated-gpus');
  const cards = posts.filter((post) => post !== featured).map((post) => {
    const topic = guideTopic(post);
    return `<article class="guide-card" ${guideAttributes(post, topic)}>
      ${guideMeta(post, topic)}
      <h2><a href="/blog/${esc(post.slug)}">${esc(post.title)}</a></h2>
      <p>${esc(post.description)}</p>
      <a class="publication-link guide-read" aria-label="Read ${esc(post.title)}" href="/blog/${esc(post.slug)}">Read guide <span aria-hidden="true">&rarr;</span></a>
    </article>`;
  }).join('\n');
  const featureTopic = featured && guideTopic(featured);
  const feature = featured ? `<div class="guide-feature-layout" ${guideAttributes(featured, featureTopic)}>
    <article class="guide-feature">
      <p class="publication-kicker">Featured guide</p>
      ${guideMeta(featured, featureTopic)}
      <h2><a href="/blog/${esc(featured.slug)}">${esc(featured.title)}</a></h2>
      <p>${esc(featured.description)}</p>
      <a class="publication-link guide-read" href="/blog/${esc(featured.slug)}">Read the guide <span aria-hidden="true">&rarr;</span></a>
    </article>
    <aside class="guide-feature-tool">
      <p class="publication-kicker">Signal Engine</p>
      <h3>Find your inference break-even point</h3>
      <p>Compare token pricing with GPU rental for your own workload.</p>
      <a class="publication-button" href="/engine">Open the calculator &rarr;</a>
    </aside>
  </div>` : '';
  const main = `<header class="publication-mast guide-index-mast">
    <div>
      <p class="publication-kicker">Signal Tech · Blog</p>
      <h1 class="page-title">Engineering guides</h1>
      <p class="publication-dek">Worked examples and decision checklists for engineers running AI systems, infrastructure and developer tools.</p>
    </div>
    <p class="guide-library-count"><strong>${posts.length}</strong> published ${posts.length === 1 ? 'guide' : 'guides'}</p>
  </header>
  ${posts.length ? `<div class="guide-filters" data-guide-filters>
    <div class="guide-topics publication-pills" role="group" aria-label="Guide topics">
      <button type="button" aria-pressed="true" data-topic-filter="all" disabled>All Guides</button>
      ${GUIDE_TOPICS.map(({ id, label }) => `<button type="button" aria-pressed="false" data-topic-filter="${id}" disabled>${esc(label)}</button>`).join('\n')}
      <button type="button" aria-pressed="false" data-topic-filter="saved" disabled>Saved (0)</button>
    </div>
    <div class="guide-search">
      <label class="visually-hidden" for="guideSearch">Search guides</label>
      <svg class="guide-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" focusable="false"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4" stroke-linecap="round"/></svg>
      <input type="search" id="guideSearch" placeholder="Search guides" disabled autocomplete="off" data-guide-query>
      <button class="guide-search-clear" type="button" aria-label="Clear guide search" data-guide-clear hidden>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18" stroke-linecap="round"/></svg>
      </button>
    </div>
    <p class="visually-hidden" role="status" data-guide-status></p>
  </div>` : ''}
  ${feature}
  <section class="guide-grid" aria-label="Guide library">
    ${cards}
  </section>
  <p class="guide-empty" data-guide-empty${posts.length ? ' hidden' : ''}>${posts.length ? 'No guides match your search.' : 'Guides appear here after publication.'}</p>
  ${newsletterBox(chrome, 'blog')}`;
  const graph = [
    ORGANIZATION,
    {
      '@type': 'CollectionPage',
      '@id': `${url}#page`,
      name: 'Signal Tech blog',
      url,
      inLanguage: 'en-GB',
      publisher: { '@id': ORGANIZATION['@id'] },
      hasPart: posts.map((post) => ({
        '@type': 'BlogPosting',
        headline: post.title,
        url: `${SITE}/blog/${post.slug}`,
        datePublished: post.date,
      })),
    },
  ];
  return page(chrome, {
    title: `Engineering guides — ${SITE_NAME}`,
    description: 'Worked examples and decision checklists for engineers running AI systems, infrastructure and developer tools.',
    url, ogType: 'website', graph, bodyClass: 'blog-page publication-page', main, styles: [STORY_CARD_STYLE, PUBLICATION_STYLE], scripts: [BOOKMARK_SCRIPT, GUIDE_FILTER_SCRIPT], image: `${SITE}/assets/${OG.blog}`,
  });
}

export function blogPostPage(chrome, post, posts) {
  const url = `${SITE}/blog/${post.slug}`;
  const index = posts.findIndex((item) => item.slug === post.slug);
  const newer = index > 0 ? posts[index - 1] : null;
  const older = posts[index + 1];
  const image = postImage(post.image) || `${SITE}/assets/${OG.guide(post.slug)}`;
  const topic = guideTopic(post);
  const headings = [];
  const related = posts.filter(other => other.slug !== post.slug && guideTopic(other) === topic)
    .sort((a, b) => sharedTags(b) - sharedTags(a)).slice(0, 2);
  function sharedTags(other) {
    return (other.tags || []).filter(tag => post.tags?.includes(tag)).length;
  }
  const upgrade = guideUpgradeBox(post.slug);
  const body = insertMidArticle(mdToHtml(post.body, { headings }), upgrade);
  const links = headings.map(({ id, label, level }) =>
    `<li class="guide-toc-level-${level}"><a href="#${id}">${esc(label)}</a></li>`
  ).join('\n');
  const toc = `<ul>${links}</ul>`;
  const takeaway = post.takeaway || post.description;
  const nav = [
    older ? `<a class="publication-link" rel="prev" href="/blog/${esc(older.slug)}">&larr; Previous</a>` : '',
    '<a class="publication-link" href="/blog">All guides</a>',
    newer ? `<a class="publication-link" rel="next" href="/blog/${esc(newer.slug)}">Next &rarr;</a>` : '',
  ].filter(Boolean).join('\n        ');
  const main = `<article class="guide-article">
    <header class="publication-mast guide-article-mast">
      <div class="guide-back-row"><a class="publication-link" href="/blog">&larr; Engineering guides</a></div>
      <h1 class="page-title">${esc(post.title)}</h1>
      <p class="guide-byline">
        <span class="guide-author">${esc(post.byline || 'Innocent Ncube, based in Poland')}</span>
        ${guideMeta(post, topic, 'span')}
      </p>
    </header>
    <div class="guide-reading-layout">
      <div class="guide-reading">
        ${links ? `<details class="guide-toc guide-toc-mobile"><summary>On this page</summary><nav aria-label="On this page">${toc}</nav></details>` : ''}
        ${takeaway ? `<aside class="guide-takeaway" aria-labelledby="guide-takeaway-title">
          <h2 id="guide-takeaway-title">Key takeaway</h2>
          <p>${esc(takeaway)}</p>
        </aside>` : ''}
        <div class="issue-body blog-body">
${body}
        </div>
${builderStack(post.slug)}
        <section class="guide-resources" aria-label="Engineering resources">
          <a href="/engine"><strong>Signal Engine</strong><span>Plug your own numbers into Signal Engine &rarr;</span></a>
          <a href="/toolkit"><strong>Engineering Toolkit</strong><span>Download the decision checklists &rarr;</span></a>
        </section>
        ${related.length ? `<section class="guide-related" aria-labelledby="related-guides">
          <h2 id="related-guides">Related Guides</h2>
          <div class="guide-resources">
            ${related.map(other => `<a href="/blog/${esc(other.slug)}"><strong>${esc(other.title)}</strong><span>Read guide &rarr;</span></a>`).join('\n            ')}
          </div>
        </section>` : ''}
        ${upgrade ? '' : newsletterBox(chrome, 'blog', { campaign: post.slug, checklists: true })}
        <nav class="page-actions issue-nav" aria-label="More guides">
          ${nav}
        </nav>
      </div>
      ${links ? `<nav class="guide-toc guide-toc-desktop" aria-label="On this page"><p class="publication-kicker">On this page</p>${toc}</nav>` : ''}
    </div>
  </article>`;
  const graph = [
    ORGANIZATION,
    {
      '@type': 'Article',
      '@id': `${url}#article`,
      headline: post.title,
      description: post.description,
      datePublished: post.date,
      dateModified: post.updated || post.date,
      inLanguage: 'en-GB',
      url,
      image,
      articleSection: topic.label,
      keywords: (post.tags || []).join(', '),
      author: { '@id': ORGANIZATION['@id'] },
      publisher: { '@id': ORGANIZATION['@id'] },
      isPartOf: { '@type': 'CollectionPage', '@id': `${SITE}/blog#page`, url: `${SITE}/blog` },
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE}/` },
        { '@type': 'ListItem', position: 2, name: 'Blog', item: `${SITE}/blog` },
        { '@type': 'ListItem', position: 3, name: post.title, item: url },
      ],
    },
  ];
  return page(chrome, {
    title: `${post.title} — ${SITE_NAME}`,
    description: post.description,
    url, graph, bodyClass: 'blog-post publication-page', main, image, styles: [STORY_CARD_STYLE, PUBLICATION_STYLE],
  });
}

function sourceLinks(items) {
  return `<ul>\n${items.map((item) => `  <li><a href="${esc(item.url)}" rel="noopener">${esc(item.name)}</a></li>`).join('\n')}\n</ul>`;
}

function localeName(region, language) {
  const regionLabel = REGIONS.find((item) => item.id === region)?.label || region;
  const languageLabel = LANGUAGES.find((item) => item.id === language)?.label || language;
  return `${regionLabel}, ${languageLabel}`;
}

// The public ranking page. Source names and URLs come from the fetch
// configuration, so a new feed shows up here on the next static build.
export function methodologyPage(chrome) {
  const url = `${SITE}/methodology`;
  const news = NEWS_FEEDS.map(({ name, pageUrl, url }) => ({ name, url: pageUrl || url }));
  const reviews = REVIEW_FEEDS.map((feed) => ({ name: feed.name, url: feed.url }));
  const papers = ARXIV_CATEGORIES.map((code) => ({ name: code, url: `https://arxiv.org/list/${code}/recent` }));
  const reddit = SUBREDDITS.map((name) => ({ name: `r/${name}`, url: `https://www.reddit.com/r/${name}/` }));
  const google = PREBUILT_NEWS_LOCALES.map((item) => ({
    name: localeName(item.region, item.language),
    url: googleNewsUrl(item.region, item.language),
  }));
  const main = `    <article class="issue-article">
      <header class="page-head">
        <p class="page-kicker">Desk</p>
        <h1 class="page-title">How we select stories</h1>
        <p class="page-sub">Last updated <time datetime="${METHODOLOGY_UPDATED}">${longDate(METHODOLOGY_UPDATED)}</time></p>
      </header>
      <div class="issue-body blog-body">
        <h2>Who picks</h2>
        <p>Signal Tech is a human-curated aggregation desk for people who build and buy AI systems, chips and developer tools. Innocent Ncube, based in Poland, makes the final selection and writes the commentary. Automation only brings candidates in and applies the pre-filters below.</p>
        <p><a href="${HUB}">More about Innocent Ncube</a></p>
        <h2>What we cover</h2>
        <p>We cover AI engineering, chips and silicon, and developer tools. A news story is kept only when the headline or the short summary is clearly about that work: software and the tools people build with, machine learning, chips, data centres, or software security. Gaming, spaceflight, phones, and general consumer gadgets are not enough on their own. A funding story is kept only when it is also about something a builder would ship.</p>
        <p>We skip general AI hype that does not name a system, a chip, or a tool. We also skip pure promotion. Headlines about deals, coupons, discounts, and percent-off offers are dropped before they reach the page. There is no extra filter that tries to guess the tone of a product announcement beyond that.</p>
        <h2>How a story is ranked</h2>
        <p>Innocent uses the questions below when deciding what to comment on. They are a human check. They are not hidden weights, and the page does not award points for “shipping impact” or “cost per token” as separate scores.</p>
        <div class="blog-table">
          <table>
            <thead><tr><th>Question</th><th>What we ask</th></tr></thead>
            <tbody>
              <tr><td>Shipping impact</td><td>Does this change what a builder ships this week?</td></tr>
              <tr><td>Production relevance</td><td>Is it about a system someone can run, not a demo for its own sake?</td></tr>
              <tr><td>Silicon and roadmap</td><td>Does it move chips, supply, or the next hardware generation?</td></tr>
              <tr><td>Cost, latency, reliability</td><td>Does it change the bill, the wait, or whether the system stays up?</td></tr>
              <tr><td>Open and closed</td><td>Does it change what you can inspect, run, or take with you?</td></tr>
            </tbody>
          </table>
        </div>
        <h3>The automatic sort</h3>
        <p>News stories also get a simple score that favours recent stories from our core sources and stories with clear builder impact: chips, open tools, and the work of building models. Newer stories rank higher. A “Why it matters” note adds a little, because someone has already marked the story as worth a comment. There are no boosts for particular people or companies.</p>
        <p>Papers, reviews, and community posts are not given that score. They are ordered by how new they are, and a story with a picture is preferred when everything else is equal. Stories that look like the same event are grouped, and the strongest one leads. The others stay as related links.</p>
        <h2>Attribution</h2>
        <ul>
          <li>We do not rewrite a headline to change its meaning. Titles come from the source. Leftover formatting is removed, and a publisher name stuck on the end of a Google News headline is taken off.</li>
          <li>We do not present aggregated material as original reporting. Every card names the publisher, then the headline, then links to the original source.</li>
          <li>A “Why it matters” note is Signal Tech’s view, and it is labelled as such. It is not quoted as the publisher’s words.</li>
          <li>Paid placements always carry a “Sponsored” label. Sponsors have no role in story selection, ranking, or guide recommendations.</li>
        </ul>
        <h2>Source list</h2>
        <p>These are the sources configured today. This list is rebuilt from that configuration, so it stays in step with the desk. Nothing is added by hand on this page.</p>
        <h3>News feeds (${news.length})</h3>
        <p>Each feed contributes a short recent list of stories that match the topics above. Consumer gaming, AI toys and sale headlines are filtered out. The unfiltered homepage shows up to three stories per source. Use the source filter to see more from a publisher.</p>
        ${sourceLinks(news)}
        <h3>Review feeds (${reviews.length})</h3>
        <p>Each review feed contributes a short recent list.</p>
        ${sourceLinks(reviews)}
        <h3>Research papers (${papers.length})</h3>
        <p>The newest papers in artificial intelligence, machine learning, and language, from arXiv. Up to ${ARXIV_MAX} at a time, newest first.</p>
        ${sourceLinks(papers)}
        <h3>Community posts (${reddit.length})</h3>
        <p>A few of the day’s top posts from each community. Pinned posts are left out. These posts are not given the news score.</p>
        ${sourceLinks(reddit)}
        <h3>Optional Google News editions (${google.length})</h3>
        <p>Google News is not one of the fixed publishers. When a reader picks a region and a language, the site asks for that edition. The same editions are prepared in advance. The default, ${esc(localeName(DEFAULT_REGION, DEFAULT_LANGUAGE))}, is <a href="${esc(googleNewsUrl(DEFAULT_REGION, DEFAULT_LANGUAGE))}" rel="noopener">this feed</a>.</p>
        ${sourceLinks(google)}
        <h2>Suggest a source</h2>
        <p>If a feed belongs on this list, reply to the Friday email and name it. Innocent reads those replies.</p>
      </div>
      ${newsletterBox(chrome, 'methodology')}
    </article>`;
  const graph = [
    ...PUBLICATION_GRAPH,
    {
      '@type': 'WebPage',
      '@id': `${url}#page`,
      name: 'How we select stories',
      description: 'How Signal Tech chooses stories: the human check, a simple score, and the sources we read.',
      url,
      inLanguage: 'en-GB',
      dateModified: METHODOLOGY_UPDATED,
      publisher: { '@id': ORGANIZATION['@id'] },
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE}/` },
        { '@type': 'ListItem', position: 2, name: 'How we select stories', item: url },
      ],
    },
  ];
  return page(chrome, {
    title: `How we select stories — ${SITE_NAME}`,
    description: 'How Signal Tech chooses stories: the human check, a simple score, and the sources we read.',
    url, ogType: 'website', graph, bodyClass: 'methodology-page', main, image: `${SITE}/assets/${OG.default}`,
  });
}

function advertisePage(chrome, issues, posts) {
  const url = SITE + '/advertise';
  const title = 'Sponsorships';
  const description = 'Fixed-price sponsorships for developer tools, AI infrastructure, and products built for engineers.';
  const packages = Object.values(monetization.sponsorPackages).map((offer) => {
    const checkout = gumroadCheckoutUrl(offer.checkoutUrl);
    const href = checkout || sponsorRequest(offer.name);
    const action = checkout ? 'Book on Gumroad' : 'Request this package';
    const label = checkout ? 'Book ' + offer.name + ' on Gumroad' : 'Request ' + offer.name;
    const includes = offer.includes.map((item) => '<li>' + esc(item) + '</li>').join('');
    return `        <article class="offer-card">
          <h3>${esc(offer.name)}</h3>
          <p class="offer-price">${esc(offer.price)}</p>
          <ul>${includes}</ul>
          <a class="page-btn page-btn-primary" href="${esc(href)}" aria-label="${esc(label)}">${action}</a>
        </article>`;
  }).join('\n');
  const sourceCount = NEWS_FEEDS.length + REVIEW_FEEDS.length + ARXIV_CATEGORIES.length + SUBREDDITS.length;
  const main = `    <header class="page-head">
      <p class="page-kicker">Sponsor Friday Signal Briefing</p>
      <h1 class="page-title">Sponsorships</h1>
      <p class="page-sub">Reach engineers, founders, and tech leads who build with AI, chips, and developer tools.</p>
    </header>
    <section aria-labelledby="sponsorPackagesTitle">
      <h2 class="digest-section-title" id="sponsorPackagesTitle">Sponsorship packages</h2>
      <div class="offer-grid">
${packages}
      </div>
    </section>
    <section class="site-facts" aria-labelledby="siteFactsTitle">
      <h2 class="digest-section-title" id="siteFactsTitle">Verified Site Facts</h2>
      <dl>
        <div><dt><a href="/methodology">Configured sources</a></dt><dd>${sourceCount}</dd></div>
        <div><dt><a href="/issues">Published Friday Briefing issues</a></dt><dd>${issues.length}</dd></div>
        <div><dt><a href="/blog">Original engineering guides</a></dt><dd>${posts.length}</dd></div>
      </dl>
      <p>Source counts come from the configured RSS feeds, arXiv categories, and communities. Issue and guide counts come from the published archives.</p>
    </section>
    <section class="offer-details" aria-labelledby="sponsorDetailsTitle">
      <h2 class="digest-section-title" id="sponsorDetailsTitle">Placement and disclosure</h2>
      <p>The dashboard sidebar runs above Picks on desktop. The in-feed card sits between story sections. The digest banner appears in the current Signal Weekly digest.</p>
      <p>Every paid placement carries a <strong>Sponsored</strong> label. The editorial desk retains control of story selection, ranking, and guide recommendations.</p>
      <p>For available dates or creative questions, email ${contactLink()}. Review the <a href="/methodology">editorial selection rules</a>.</p>
    </section>`;
  const graph = [ORGANIZATION, { '@type': 'WebPage', name: title, url, description }];
  return page(chrome, { title: `Sponsorships — ${SITE_NAME}`, description, url, ogType: 'website', graph, bodyClass: 'advertise-page', main, image: `${SITE}/assets/${OG.default}` });
}

function toolkitPage(chrome) {
  const url = SITE + '/toolkit';
  const title = 'AI Engineering Toolkit';
  const description = 'Decision checklists and templates for AI API rewrites, inference selection, and accelerator portability.';
  const checkout = gumroadCheckoutUrl(monetization.toolkit.checkoutUrl);
  const paidHref = checkout || emailRequest('Signal Tech toolkit: AI Engineering Decision Pack', [
    'I’d like to order the AI Engineering Decision Pack.', '',
  ]);
  const paidAction = checkout ? 'Buy the decision pack' : 'Request the decision pack';
  const main = `    <header class="page-head">
      <h1 class="page-title">${title}</h1>
      <p class="page-sub">Verify an AI API rewrite, choose an inference stack, and check whether it can move across accelerators.</p>
      <div class="page-actions"><a class="page-btn" href="/engine">Estimate inference costs in Signal Engine</a></div>
    </header>
    <div class="offer-grid toolkit-offers">
      <section class="offer-card" aria-labelledby="freeToolkitTitle">
        <h2 id="freeToolkitTitle">AI Engineering Decision Checklists</h2>
        <p class="offer-price">Free</p>
        <p>Get the summary PDF with your Friday Signal Briefing subscription.</p>
        <ul>
          <li>API rewrite verification checklist</li>
          <li>Inference engine selection checklist</li>
        </ul>
        <a class="page-btn page-btn-primary" href="${esc(subscribeUrl('toolkit', 'engineering_checklists'))}">Subscribe for the free checklists</a>
      </section>
      <section class="offer-card" aria-labelledby="paidToolkitTitle">
        <h2 id="paidToolkitTitle">Complete AI Engineering Decision Pack</h2>
        <p class="offer-price">${esc(monetization.toolkit.price)}</p>
        <ul>
          <li>API rewrite verification checklist and architecture templates</li>
          <li>Inference engine matrix with cost and latency benchmark worksheets</li>
          <li>GPU and TPU portability audit</li>
        </ul>
        <a class="page-btn page-btn-primary" href="${esc(paidHref)}">${paidAction}</a>
      </section>
    </div>`;
  const graph = [ORGANIZATION, { '@type': 'WebPage', name: title, url, description }];
  return page(chrome, { title: title + ' — Signal Tech', description, url, ogType: 'website', graph, bodyClass: 'toolkit-page', main, image: `${SITE}/assets/${OG.toolkit}` });
}

function enginePage(chrome, pricing) {
  const options = enginePageOptions({
    site: SITE,
    monetization,
    pricing,
    subscribeHref: subscribeUrl('engine', 'engineering_checklists'),
    checkoutHref: httpsUrl(monetization.toolkit.checkoutUrl) || emailRequest('Signal Tech toolkit: AI Engineering Decision Pack', [
      'I’d like to order the AI Engineering Decision Pack.', '',
    ]),
  });
  const graph = [ORGANIZATION, {
    '@type': 'SoftwareApplication',
    name: 'Signal Engine — AI Inference & GPU Break-Even Calculator',
    url: options.url,
    description: options.description,
    applicationCategory: 'DeveloperApplication',
    operatingSystem: 'Web',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    featureList: [
      'Compare hosted LLM API and GPU rental monthly costs',
      'Dedicated GPU break-even curve and first break-even request count',
      'Shareable scenario links with URL query parameters',
    ],
    publisher: { '@id': ORGANIZATION['@id'] },
  }];
  return page(chrome, {
    ...options, graph, image: `${SITE}/assets/${OG.engine}`,
    styles: options.styles.map((href) => versionedAsset(path.basename(href))),
    modules: options.modules.map((href) => versionedAsset(path.basename(href))),
  });
}

// ---------- feed and sitemap ----------

function rfc822(value) {
  return new Date(value).toUTCString();
}

export function buildFeed(issues, digests, posts = [], { guidesAndIssues = false } = {}) {
  const feedPath = guidesAndIssues ? 'rss.xml' : 'feed.xml';
  const description = guidesAndIssues
    ? 'Original AI engineering guides and the Friday Signal Briefing.'
    : 'Friday Signal Briefing · Signal Tech: one deep AI engineering breakdown, three production signals with cost impact, a Tool of the Week, weekly digests and original blog guides.';
  const items = [
    ...issues.map((i) => ({
      title: `Issue #${i.issueNumber}: ${i.title}`,
      link: `${SITE}/issues/${i.date}`,
      date: `${i.date}T07:00:00Z`,
      description: (i.stories || []).map((s) => `${s.headline}: ${s.whyItMatters || ''}`.trim()).join(' · ') || i.title,
      category: 'Newsletter',
    })),
    ...(guidesAndIssues ? [] : digests).map((d) => ({
      title: d.title,
      link: `${SITE}/digests/${d.id}`,
      date: d.generatedAt,
      description: `${d.dateRange}: ${d.itemCount} of the week's most useful tech stories, grouped by section.`,
      category: 'Weekly digest',
    })),
    ...posts.map((p) => ({
      title: p.title,
      link: `${SITE}/blog/${p.slug}`,
      date: `${p.date}T09:00:00Z`,
      description: p.description || p.title,
      category: 'Blog',
    })),
  ].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, guidesAndIssues ? undefined : 50);
  const built = items.length ? rfc822(items[0].date) : rfc822('2026-01-01T00:00:00Z');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${SITE_NAME}</title>
    <link>${SITE}/</link>
    <description>${description}</description>
    <language>en-gb</language>
    <lastBuildDate>${built}</lastBuildDate>
    <atom:link href="${SITE}/${feedPath}" rel="self" type="application/rss+xml"/>
    <image>
      <url>${SITE}/assets/icon-192.png</url>
      <title>${SITE_NAME}</title>
      <link>${SITE}/</link>
    </image>
${items.map((it) => `    <item>
      <title>${esc(it.title)}</title>
      <link>${it.link}</link>
      <guid isPermaLink="true">${it.link}</guid>
      <pubDate>${rfc822(it.date)}</pubDate>
      <category>${esc(it.category)}</category>
      <description>${esc(it.description)}</description>
    </item>`).join('\n')}
  </channel>
</rss>
`;
}

export function buildSitemap(urls) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url>
    <loc>${u.loc}</loc>${u.lastmod ? `\n    <lastmod>${u.lastmod}</lastmod>` : ''}
  </url>`).join('\n')}
</urlset>
`;
}

// Last commit date of a file. Needs full history (checkout fetch-depth: 0);
// in a shallow clone every file looks "changed today", so the previous
// sitemap's date is reused instead.
function gitDay(file) {
  try {
    const shallow = execFileSync('git', ['rev-parse', '--is-shallow-repository'], { cwd: ROOT, encoding: 'utf8' }).trim();
    if (shallow === 'true') return '';
    return execFileSync('git', ['log', '-1', '--format=%cs', '--', file], { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch { return ''; }
}

function previousLastmods() {
  const xml = fs.existsSync(path.join(PUBLIC, 'sitemap.xml')) ? fs.readFileSync(path.join(PUBLIC, 'sitemap.xml'), 'utf8') : '';
  const map = new Map();
  for (const m of xml.matchAll(/<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g)) map.set(m[1], m[2]);
  return map;
}

function updatePublicationPrecache(worker, posts, digests, readPage) {
  const guides = posts.map((post) => `./blog/${post.slug}.html`).sort();
  const editions = digests.map((entry) => `./digests/${entry.id}.html`).sort();
  const pages = ['./blog.html', './digests.html', ...guides, ...editions];
  const assets = [DISTRIBUTION_STYLE, SHARE_SCRIPT, PUBLICATION_STYLE, STORY_CARD_STYLE, BOOKMARK_SCRIPT, GUIDE_FILTER_SCRIPT, SIGNUP_STYLE].map((asset) => '.' + asset);
  const revision = createHash('sha256');
  for (const page of pages) revision.update(page).update('\0').update(readPage(page)).update('\0');
  const markup = /^\/\/ BEGIN GENERATED GUIDE PRECACHE\n[\s\S]*?^\/\/ END GENERATED GUIDE PRECACHE$/m;
  if (!markup.test(worker)) throw new Error('Missing guide precache block in public/sw.js');
  const digest = revision.digest('hex').slice(0, 12);
  return worker.replace(markup, () => [
    '// BEGIN GENERATED GUIDE PRECACHE',
    `const GUIDE_REVISION = '${digest}';`,
    `const GUIDE_PAGES = ${JSON.stringify(guides, null, 2)};`,
    `const DIGEST_PAGES = ${JSON.stringify(editions, null, 2)};`,
    `const PUBLICATION_ASSETS = ${JSON.stringify(assets, null, 2)};`,
    '// END GENERATED GUIDE PRECACHE',
  ].join('\n'));
}

// ---------- main ----------

export async function buildStaticPages({ offline = false, request = fetch, log = console.log, now = new Date() } = {}) {
  if (!/^[\w.+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(monetization.contactEmail)) {
    throw new Error('data/monetization.json requires a valid contactEmail');
  }
  if (!httpsUrl(monetization.toolkit.subscribeUrl) || !httpsUrl(monetization.toolkit.subscribeEmbedUrl)) {
    throw new Error('data/monetization.json requires HTTPS toolkit subscription URLs');
  }
  const pricingSource = fs.readFileSync(path.join(ROOT, 'data', 'engine-pricing.json'), 'utf8');
  const pricing = validatePricingConfig(JSON.parse(pricingSource));

  const htmlFile = (file) => fs.readFileSync(path.join(PUBLIC, file), 'utf8');
  const digestIndexHtml = htmlFile('digests.html');
  const chrome = readChrome(digestIndexHtml);
  const archivePath = path.join(PUBLIC, 'data', 'issue-archive.json');
  const current = readJson(path.join(PUBLIC, 'data', 'signal-issues.json'), { issues: [] });
  const archive = mergeArchive(readJson(archivePath, { issues: [] }), current.issues || []);
  await fillIssueText(archive, { request, offline, log });
  const issues = archive.issues;
  const beacon = cloudflareBeacon(monetization.analytics.cloudflareBeaconToken);
  const written = [];
  const standalone = new Set(['index.html', 'offline.html', '404.html', 'contact.html', 'editorial.html', 'terms.html', 'about.html', 'privacy.html']);
  function distribution(html, rel) {
    // Standalone pages have no surrounding .wrap at the footer.
    const footer = standalone.has(rel) ? chrome.footer.replace('class="footer-inner"', 'class="footer-inner wrap"') : chrome.footer;
    const share = /^(index|feed|issues|blog)(\/[^/]+)?\.html$/.test(rel);
    const start = html.lastIndexOf('<footer');
    if (start < 0) throw new Error('Missing footer on ' + rel);
    const updated = html.slice(0, start) + footer + html.slice(html.indexOf('</footer>', start) + '</footer>'.length);
    return updated
      .replace(/<link rel="stylesheet" href="\/assets\/distribution\.css[^"]*">\n?/g, '')
      .replace('</head>', `<link rel="stylesheet" href="${DISTRIBUTION_STYLE}">\n</head>`)
      .replace(/<script src="\/assets\/share\.js[^"]*" defer><\/script>\n?/g, '')
      .replace('</body>', share ? `<script src="${SHARE_SCRIPT}" defer></script>\n</body>` : '</body>');
  }
  const put = (rel, content) => {
    const output = rel.endsWith('.html') ? applyMonetization(distribution(content, rel), beacon) : content;
    if (writeIfChanged(path.join(PUBLIC, rel), output)) written.push(rel);
  };

  put('data/issue-archive.json', `${JSON.stringify(archive, null, 2)}\n`);
  issues.forEach((issue, i) => put(`issues/${issue.date}.html`, issuePage(chrome, issue, issues[i + 1], i > 0 ? issues[i - 1] : null)));
  put('issues.html', issuesIndexPage(chrome, issues));

  const digests = (readJson(path.join(PUBLIC, 'digests', 'index.json'), []) || []).filter((e) => e && DATE_ID.test(e.id || ''));
  const digestSponsor = activeSponsorSlot('digest');
  const editions = digests.flatMap((entry) => {
    const data = readJson(path.join(PUBLIC, 'digests', `${entry.id}.json`), null);
    if (data?.markdown) return [{ entry, data }];
    log(`digest ${entry.id}: no markdown, skipped`);
    return [];
  });
  const builtDigests = editions.map(({ entry }) => entry);
  editions.forEach(({ entry, data }, index) => {
    put(`digests/${entry.id}.html`, digestPage(chrome, entry, data, builtDigests, index === 0 ? digestSponsor : ''));
  });
  const latest = editions[0];
  const digestIndexContent = latest
    ? digestView(latest.entry, latest.data, builtDigests, digestSponsor, 'digest_index').main
    : `<header class="publication-mast"><h1>Signal Weekly</h1>${BYLINE}<p>Weekly editions appear here after publication.</p></header>`;
  const digestIndex = replaceBlock(digestIndexHtml, 'weekly', digestIndexContent, 'publication');
  const styledIndex = replaceBlock(digestIndex, 'styles', `<link rel="stylesheet" href="${PUBLICATION_STYLE}">`, 'publication');
  put('digests.html', withPublicationGraph(styledIndex, {
    '@type': 'CollectionPage',
    '@id': `${SITE}/digests#page`,
    name: 'Weekly digests',
    url: `${SITE}/digests`,
    isPartOf: { '@id': `${SITE}/#website` },
    publisher: { '@id': ORGANIZATION['@id'] },
    hasPart: builtDigests.map(({ id }) => ({ '@id': `${SITE}/digests/${id}#article` })),
  }));

  // Homepage: static conversion funnel (hero, inline signup, featured guides, Engine).
  const homepage = withLatestIssue(htmlFile('index.html'), issues[0]);
  put('index.html', withPublicationGraph(homepage, {
    '@type': 'WebPage',
    '@id': `${SITE}/#webpage`,
    name: 'Production AI engineering math and the Friday Signal Briefing',
    url: `${SITE}/`,
    description: 'Practical LLM cost breakdowns, Signal Engine updates and weekly chip and dev-tool takeaways for engineers shipping AI systems.',
    isPartOf: { '@id': `${SITE}/#website` },
    about: [{ '@id': ORGANIZATION['@id'] }, CURATOR],
    primaryImageOfPage: { '@type': 'ImageObject', url: `${SITE}/assets/${OG.home}`, width: 1200, height: 630 },
  }));

  // Live Feed: the 3-hour news desk now lives on its own route.
  const sponsorTemplates = ['sidebar', 'in-feed'].map((placement) => {
    const sponsor = activeSponsorSlot(placement);
    return sponsor ? '<template id="sponsor-' + placement + '-template">' + sponsor + '</template>' : '';
  }).filter(Boolean).join('\n');
  const feed = replaceBlock(htmlFile('feed.html'), 'home-sponsors', sponsorTemplates);
  const feedScripts = replaceBlock(feed, 'bookmarks', `<script src="${BOOKMARK_SCRIPT}" defer></script>`, 'publication');
  const feedStyles = replaceBlock(feedScripts, 'story-cards', `<link rel="stylesheet" href="${STORY_CARD_STYLE}">`, 'publication');
  const briefOffers = `<template id="signalBriefOffers" data-subscribe-url="${esc(subscribeUrl('signal_brief'))}" data-toolkit-url="/toolkit" data-toolkit-price="${esc(monetization.toolkit.price)}"></template>`;
  put('feed.html', withPublicationGraph(replaceBlock(feedStyles, 'signal-brief', briefOffers), {
    '@type': 'CollectionPage',
    '@id': `${SITE}/feed#page`,
    name: 'Live Feed — AI engineering, chips and dev tools',
    url: `${SITE}/feed`,
    description: 'Headlines from AI research, chips, security and developer tools, refreshed every 3 hours.',
    isPartOf: { '@id': `${SITE}/#website` },
    publisher: { '@id': ORGANIZATION['@id'] },
    primaryImageOfPage: { '@type': 'ImageObject', url: `${SITE}/assets/${OG.feed}`, width: 1200, height: 630 },
  }));

  const cloudflareStatus = beacon
    ? '<p>Cloudflare Web Analytics is currently enabled on this site.</p>'
    : '<p>Cloudflare Web Analytics is currently disabled on this site.</p>';
  put('privacy.html', replaceBlock(htmlFile('privacy.html'), 'cloudflare-status', cloudflareStatus));
  for (const file of ['offline.html', '404.html', 'contact.html', 'editorial.html', 'terms.html']) put(file, htmlFile(file));
  put('about.html', withPublicationGraph(htmlFile('about.html'), {
    '@type': 'AboutPage',
    '@id': `${SITE}/about#page`,
    name: 'About Signal Tech',
    url: `${SITE}/about`,
    isPartOf: { '@id': `${SITE}/#website` },
    about: [{ '@id': ORGANIZATION['@id'] }, CURATOR],
  }));

  put('methodology.html', methodologyPage(chrome));

  const contentDir = path.join(ROOT, 'content', 'blog');
  const posts = loadBlogPosts(contentDir, { now });
  const mark = chrome.mast.match(/<svg class="wordmark-mark"[^>]*>[\s\S]*?<\/svg>/)[0];
  const render = await shareRenderer(mark);
  const card = (file, title, stat) => put('assets/' + file, render(title, stat));
  card(OG.home, 'Production AI engineering math & inference benchmarks', GUIDE_STATS['hosted-llm-apis-vs-dedicated-gpus']);
  card(OG.feed, 'Live Feed — AI engineering, chips & dev tools', 'Updated every 3 hours');
  card(OG.blog, 'Engineering Guides', `${posts.length} published guides`);
  card(OG.issues, 'Friday Signal Briefing archive', issues.length ? `Latest issue #${issues[0].issueNumber}` : 'Every Friday');
  for (const issue of issues) {
    // A hand-made og-issue-N.png is the design source for the share card too.
    const specific = Number(issue.issueNumber) > 0
      ? path.join(PUBLIC, 'assets', `og-issue-${Number(issue.issueNumber)}.png`)
      : '';
    if (specific && fs.existsSync(specific)) put(`assets/${OG.issue(issue.date)}`, fs.readFileSync(specific));
    else card(OG.issue(issue.date), issue.title, `Issue #${issue.issueNumber}`);
  }
  for (const post of posts) {
    if (!postImage(post.image)) card(OG.guide(post.slug), post.title,
      post.stat || GUIDE_STATS[post.slug] || `${guideTopic(post).label} · ${estimatedMinutes(post.body)} min read`);
  }
  const publishedSlugs = new Set(posts.map(({ slug }) => slug));
  const removed = [];
  for (const { slug } of readBlogPostSources(contentDir)) {
    const rel = `blog/${slug}.html`;
    const file = path.join(PUBLIC, rel);
    if (publishedSlugs.has(slug) || !fs.existsSync(file)) continue;
    fs.unlinkSync(file);
    removed.push(rel);
  }
  posts.forEach((post) => put(`blog/${post.slug}.html`, blogPostPage(chrome, post, posts)));
  put('blog.html', blogIndexPage(chrome, posts));
  put('sw.js', updatePublicationPrecache(htmlFile('sw.js'), posts, builtDigests, htmlFile));
  put('advertise.html', advertisePage(chrome, issues, posts));
  put('toolkit.html', toolkitPage(chrome));
  put('engine.html', enginePage(chrome, pricing));
  put('data/engine-pricing.json', pricingSource);

  put('feed.xml', buildFeed(issues, builtDigests, posts));
  put('rss.xml', buildFeed(issues, [], posts, { guidesAndIssues: true }));

  const prev = previousLastmods();
  const dataDay = maxDay(...['news', 'papers', 'reviews', 'signal-issues'].map((n) => day(readJson(path.join(PUBLIC, 'data', `${n}.json`), {}).updated)));
  const newestIssue = issues[0] ? issues[0].date : '';
  const newestDigest = maxDay(...builtDigests.map(({ generatedAt, updatedAt }) => day(updatedAt || generatedAt)));
  const newestPost = posts[0] ? posts[0].date : '';
  const extra = {
    '/': dataDay,
    '/feed': dataDay,
    '/digests': newestDigest,
    '/issues': newestIssue,
    '/blog': maxDay(newestPost, ...posts.map(({ updated }) => updated)),
    '/engine': pricing.lastUpdated,
    '/advertise': maxDay(newestIssue, newestPost),
    '/methodology': METHODOLOGY_UPDATED,
  };
  const urls = STATIC_PAGES.map(([loc, file]) => {
    const full = `${SITE}${loc}`;
    const fromGit = file ? gitDay(`public/${file}`) : '';
    return { loc: full, lastmod: maxDay(fromGit || prev.get(full), extra[loc]) || prev.get(full) || '' };
  });
  issues.forEach((i) => urls.push({ loc: `${SITE}/issues/${i.date}`, lastmod: maxDay(i.date, day(i.fetchedAt)) }));
  builtDigests.forEach((d) => urls.push({ loc: `${SITE}/digests/${d.id}`, lastmod: day(d.updatedAt || d.generatedAt) }));
  posts.forEach((p) => urls.push({ loc: `${SITE}/blog/${p.slug}`, lastmod: p.updated || p.date }));
  put('sitemap.xml', buildSitemap(urls));

  if (removed.length) log(`removed ${removed.length} unpublished blog page(s): ${removed.join(', ')}`);
  if (written.length) log(`wrote ${written.length} file(s): ${written.join(', ')}`);
  if (!written.length && !removed.length) log('static pages already up to date');
  return { issues: issues.length, digests: builtDigests.length, written };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try {
    const args = process.argv.slice(2);
    await buildStaticPages({ offline: args.includes('--offline'), now: blogNowFromArgs(args) });
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
