// scripts/fetch-news.js
// Pulls recent articles from dedicated tech RSS feeds, keeps stories that
// match the topic allow-list, and writes them to public/data/news.json.

import Parser from 'rss-parser';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { excerpt } from './lib/excerpt.js';
import { cleanTitle } from './lib/clean-title.js';
import { enrichStoryImage } from './lib/story-image.js';
import { applyLocaleParams } from './lib/news-locale.js';
import { splitGoogleTitle } from './lib/parse-google-news.js';
import { isPromo } from './lib/promo-filter.js';
import { readMinutes } from './lib/read-time.js';
import { scoreItem } from './lib/score.js';
import { clusterItems } from './lib/cluster.js';
import { applyEditorial } from './lib/editorial.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.join(__dirname, '..', 'public', 'data', 'news.json');

const parser = new Parser({
  timeout: 10000,
  headers: {
    'User-Agent': 'signal-personal-dashboard/1.0 (+https://github.com/Primetimeplayer/tech-dashboard)',
    // Ask every feed for a fresh copy. A query-string cache buster 404s on
    // some publishers, so the request headers carry the TTL instead.
    'Cache-Control': 'no-cache, max-age=0',
    'Pragma': 'no-cache',
  },
  customFields: {
    item: [
      ['media:content', 'media:content', { keepArray: true }],
      ['media:thumbnail', 'media:thumbnail'],
      ['description', 'description'],
    ],
  },
});

// Dedicated tech sources only. Google News is not added here.
export const FEEDS = [
  { name: 'The Verge', category: 'news', url: 'https://www.theverge.com/rss/index.xml' },
  { name: 'Ars Technica', category: 'news', url: 'https://feeds.arstechnica.com/arstechnica/index' },
  { name: 'TechCrunch', category: 'news', url: 'https://techcrunch.com/feed/' },
  { name: 'Wired', category: 'news', url: 'https://www.wired.com/feed/rss' },
  { name: 'The Register', category: 'news', url: 'https://www.theregister.com/headlines.atom' },
  { name: 'MIT Technology Review', category: 'news', url: 'https://www.technologyreview.com/feed/' },
  { name: "Tom's Hardware", category: 'news', url: 'https://www.tomshardware.com/feeds.xml' },
  { name: 'Krebs on Security', category: 'news', url: 'https://krebsonsecurity.com/feed/' },
  { name: 'GitHub Blog', category: 'news', url: 'https://github.blog/feed/' },
  { name: 'IEEE Spectrum', category: 'news', url: 'https://spectrum.ieee.org/feeds/feed.rss' },
  // Expanded high-signal sources
  { name: 'SemiAnalysis', category: 'news', url: 'https://semianalysis.com/feed/' },
  { name: 'SemiEngineering', category: 'news', url: 'https://semiengineering.com/feed/' },
  { name: 'OpenAI Blog', category: 'news', url: 'https://openai.com/blog/rss.xml' },
  // The configured XML endpoint returns 404. Link readers to the newsroom on /methodology.
  { name: 'Anthropic', category: 'news', url: 'https://www.anthropic.com/news/rss.xml', pageUrl: 'https://www.anthropic.com/news' },
  { name: 'NVIDIA Blog', category: 'news', url: 'https://blogs.nvidia.com/feed/' },
  { name: 'The Information', category: 'news', url: 'https://www.theinformation.com/feed' },
  // Additional news-rich sources
  { name: 'SemiWiki', category: 'news', url: 'https://semiwiki.com/feed/' },
  { name: 'AnandTech', category: 'news', url: 'https://www.anandtech.com/rss/' },
  { name: 'ZDNet', category: 'news', url: 'https://www.zdnet.com/news/rss.xml' },
  { name: 'VentureBeat', category: 'news', url: 'https://venturebeat.com/feed/' },
  { name: 'The Next Web', category: 'news', url: 'https://thenextweb.com/feed' },
  { name: 'Reuters Tech', category: 'news', url: 'https://www.reuters.com/technology/rss' },
  { name: 'Joho no Todai', category: 'news', url: 'https://joho-todai.com/en/rss/' },
];

export function buildNewsFeeds(region, language, baseFeeds = FEEDS) {
  return baseFeeds.map((feed) => ({
    ...feed,
    url: applyLocaleParams(feed.url, region, language),
  }));
}

// AI engineering, chips and silicon, and developer tools.
// A story is kept only when the title or summary clearly hits one of these.
// Gaming, spaceflight, consumer gadgets, and the bare word "technology" are
// omitted. Security stays limited to software, supply-chain, and AI security.
// Broad words (security, model, hack, phone, review, funding, launch) stay
// off the list so politics, crime, and lifestyle do not slip through.
const TOPIC_TERMS = [
  'software', 'developer', 'programmer', 'programming', 'open source', 'github',
  'devops', 'sdk', 'compiler', 'development branch', 'kubernetes', 'linux', 'api',
  'ai', 'artificial intelligence', 'machine learning', 'llm', 'gpt', 'claude',
  'grok', 'openai', 'chatbot', 'generative', 'neural network', 'language model',
  'chip', 'semiconductor', 'silicon', 'gpu', 'cpu', 'tpu', 'nvidia', 'amd', 'intel',
  'arm', 'foundry', 'wafer', 'process node',
  'cybersecurity', 'cyber security', 'malware', 'ransomware', 'vulnerability',
  'encryption', 'encrypted', 'infosec', 'zero-day', 'zero day',
  'software supply chain', 'data breach',
  'hardware', 'data center',
  'quantum',
];

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function termMatcher(term) {
  if (term === 'ai') return /\bai(?:'s|s)?\b|\ba\.i\.?\b/i;
  if (term === 'arm') return /\barm(?:64|v\d+|\d+)?\b/i;
  if (term === 'gpt') return /gpt/i;
  if (term === 'chip') return /\b(?:micro)?chips?(?:set)?\b/i;
  if (term === 'vulnerability') return /\bvulnerabilit(?:y|ies)\b/i;
  if (term === 'api' || term === 'llm' || term === 'amd' || term === 'intel') {
    return new RegExp(`\\b${term}s?\\b`, 'i');
  }
  if (term.includes(' ')) {
    const words = term.split(/\s+/).map(escapeRegExp);
    const last = words.pop();
    const head = words.length ? `${words.join('[\\s-]+')}[\\s-]+` : '';
    return new RegExp(`\\b${head}${last}s?\\b`, 'i');
  }
  if (term.endsWith('y')) {
    return new RegExp(`\\b${escapeRegExp(term.slice(0, -1))}(?:y|ies)\\b`, 'i');
  }
  return new RegExp(`\\b${escapeRegExp(term)}s?\\b`, 'i');
}

const TOPIC_MATCHERS = TOPIC_TERMS.map(termMatcher);
const CONSUMER_GAMING_HEADLINE = /\b(?:steam[\s-]+(?:deck|machine|controller|next[\s-]+fest|sale)|loot box(?:es)?|gaming[\s-]+(?:handhelds?|consoles?|laptops?|deals?))\b/i;
const GAMING_ENGINEERING_HEADLINE = /\b(?:game engine|sdk|kernel|drivers?|source code|zero[- ]day|vulnerabilit(?:y|ies))\b/i;
const CONSUMER_AI_HEADLINE = /\b(?:ai(?:-powered)? (?:chatbot |companion |kids['’]? )?toys?|chatbot toys?|promotes?\s+ai\b.*\bfor pay)\b/i;

export function storyMatchesTopics(item) {
  const title = item?.title || '';
  const summary = item?.summary || '';
  const consumerGaming = CONSUMER_GAMING_HEADLINE.test(title) && !GAMING_ENGINEERING_HEADLINE.test(title);
  if (consumerGaming || CONSUMER_AI_HEADLINE.test(title)) return false;
  return TOPIC_MATCHERS.some((matcher) => matcher.test(title) || matcher.test(summary));
}

const ITEMS_PER_FEED = 12;

function cleanSummary(raw = '') {
  return excerpt(raw, 240);
}

async function fetchFeed(feed, parseFeed) {
  try {
    const parsed = await parseFeed(feed);
    const google = feed.url.includes('news.google.com');
    const candidates = parsed.items.map((item) => {
      const rawTitle = item.title?.trim() || '(untitled)';
      const headline = google ? splitGoogleTitle(rawTitle) : { title: rawTitle, source: feed.name };
      const rawSummary = item.contentSnippet ?? item.content ?? '';
      const story = {
        source: headline.source,
        category: feed.category,
        title: cleanTitle(headline.title) || '(untitled)',
        link: item.link,
        published: item.pubDate ?? item.isoDate ?? null,
        summary: google ? '' : cleanSummary(rawSummary),
      };
      return { item, story, rawSummary };
    }).filter(({ story }) => storyMatchesTopics(story)).slice(0, ITEMS_PER_FEED);

    return Promise.all(candidates.map(async ({ item, story, rawSummary }) => {
      const image = await enrichStoryImage(item, story.link);
      const longExcerpt = google ? '' : excerpt(rawSummary, 420);
      const minutes = google ? 0 : readMinutes(item);
      return {
        ...story,
        ...(longExcerpt && longExcerpt !== story.summary ? { excerpt: longExcerpt } : {}),
        ...(image ? { image } : {}),
        ...(minutes ? { readMinutes: minutes } : {}),
      };
    }));
  } catch (err) {
    console.error(`[fetch-news] Failed to fetch ${feed.name}: ${err.message}`);
    return null;
  }
}

// Keep the AI summary and "why it matters" from the previous run for the
// same link, so summarize.js only pays for stories it has not seen.
function carryOverNotes(items, outputPath) {
  let previous = [];
  try {
    previous = JSON.parse(fs.readFileSync(outputPath, 'utf-8')).items || [];
  } catch {
    return items;
  }
  const byLink = new Map(previous.filter((p) => p && p.link && p.whyItMatters).map((p) => [p.link, p]));
  return items.map((item) => {
    const old = byLink.get(item.link);
    return old ? { ...item, summary: old.summary || item.summary, whyItMatters: old.whyItMatters } : item;
  });
}

function dedupe(items) {
  const seen = new Set();
  return items.filter((item) => {
    const key = (item.title || '').toLowerCase().trim();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function runNewsFetcher({
  feeds,
  region = process.env.SIGNAL_REGION,
  language = process.env.SIGNAL_LANGUAGE,
  parseFeed = (feed) => parser.parseURL(feed.url),
  outputPath = OUT_PATH,
  now = () => new Date(),
} = {}) {
  const list = feeds || buildNewsFeeds(region, language);
  console.log(`[fetch-news] Fetching ${list.length} feeds...`);
  const feedResults = await Promise.all(list.map((feed) => fetchFeed(feed, parseFeed)));
  const successfulFeeds = feedResults.filter((items) => items !== null);
  if (!successfulFeeds.length) {
    throw new Error('All news feeds failed; keeping existing data.');
  }

  const results = successfulFeeds.flat();
  const topicItems = dedupe(results).sort((a, b) => new Date(b.published ?? 0) - new Date(a.published ?? 0));
  const kept = topicItems.filter((item) => !isPromo(item.title));
  const promoDropped = topicItems.length - kept.length;
  let items = carryOverNotes(kept, outputPath);

  // Phase 1: score and cluster
  items.forEach(item => {
    item.score = scoreItem(item);
  });
  const clustered = clusterItems(items);
  // Phase 4: apply editorial overrides if present
  let editorial = {};
  try {
    editorial = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'data', 'editorial.json'), 'utf-8'));
  } catch {}
  items = applyEditorial(clustered, editorial);

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(
    outputPath,
    JSON.stringify(
      { updated: now().toISOString(), count: items.length, items },
      null,
      2
    )
  );
  console.log(`[fetch-news] Dropped ${promoDropped} promo items`);
  console.log(`[fetch-news] Wrote ${items.length} scored/clustered items to ${outputPath}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runNewsFetcher()
    .then(() => {
      // global fetch keeps undici sockets open after the file is written,
      // so a finished run would sit until the pool times out.
      process.exit(0);
    })
    .catch((err) => {
      console.error('[fetch-news] Failed:', err.message);
      process.exit(1);
    });
}
