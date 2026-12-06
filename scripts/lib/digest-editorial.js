import { cleanTitle } from './clean-title.js';
import { excerpt } from './excerpt.js';
import { isPromo } from './promo-filter.js';
import { stripLatex } from './strip-latex.js';
import { storyMatchesTopics } from '../fetch-news.js';

const WEEK = 7 * 24 * 60 * 60 * 1000;
const PURCHASE = /\b(?:deal(?:s)?|sale(?:s)?|cyber\s+(?:week|monday)|black\s+friday|prime\s+day|coupons?|discounts?|bargains?|promo[ -]?codes?|clearance)\b/i;
const DISCOUNT = /(?:[%$£€]\s*\d+(?:[.,]\d+)*|\d+(?:[.,]\d+)*\s*%)\s*off\b|\b(?:save|up to)\s*[$£€]\s*\d+|\b(?:discounts?|coupons?|cyber\s+week|black\s+friday)\b/i;
const GAMING = /\b(?:gaming|gamepads?|game (?:off|promos?|jams?|launches?|releases?|reviews?|consoles?)|loot box(?:es)?|steam (?:next fest|deck|sale)|nintendo switch|playstation|xbox|esports|podracing|buy(?:ing)? (?:the )?game)\b|\b(?:preload|pre load|multiplayer)\b.*\bgames?\b/i;
const GAME_ENGINEERING = /\b(?:game engine|rendering engine|console porting|sdk|kernel|drivers?|vulnerabilit(?:y|ies)|security patch)\b/i;
const CONSUMER = /\b(?:earbuds|toothbrush|i(?:phone|pad)|magsafe|galaxy watch|smart ring|cat trackers?|power bank|photo frame|echo show|homeview|apple tv|fitbit|artificial heart valve|spaceflight|starlink|hubble|stock portfolios|household bills|balcony solar|nursing homes|social media rules|ai music slop|youtube video titles)\b/i;
const GENERAL_NEWS = /\b(?:quarterly filing|marchers|files for its public debut|stock forecast)\b/i;
const FILLER = /^(?:it (?:helps|shows|affects|signals)|shows (?:rapid|a path)|(?:investors|tech (?:readers|users)) should)\b|\b(?:something for every|tech enthusiasts?|could (?:reshape|revolutionise|revolutionize|transform|change the game|shape the future)|highlights? (?:the )?potential|game chang(?:er|ing)|stay (?:curious|ahead)|tech frontier|this week.s tech (?:buzz|digest brings)|what came through the dashboard|boon for|appealing to users|new angle|curiosity humming|promises? to|glimpse of a future)\b/i;
const ITEM = /^- \*\*\[(.+?)\]\((https?:\/\/\S+?)\)\*\*(?: \((.*?)\))?(?: — (.*))?$/;
const sentenceBoundary = /(?<=[.!?])\s+(?=[A-Z“‘])/;

export const DIGEST_TRACKS = [
  { id: 'compute', label: 'Chips & Compute', match: /\b(?:chips?|cpu|gpu|tpu|isa|epyc|silicon|semiconductors?|ram|memory shortage|data cent(?:re|er)s?|neocloud|hbm|inference hardware|accelerators?|compute campuses)\b/i },
  { id: 'ai-security', label: 'AI & Security', match: /\b(?:ai|llms?|language models?|openai|anthropic|claude|cybersecurity|cyberattacks?|ransomware|malware|vulnerabilit(?:y|ies)|encryption|zero[ -]days?|data breaches?|agentic|diffusion|arc agi)\b/i },
  { id: 'tools', label: 'Open Source & Dev Tools', match: /\b(?:software|developer|dev tools?|open[ -]source|linux|kernel|build systems?|github|sdk|api|compilers?|kubernetes|libraries|code signing)\b/i },
  { id: 'research', label: 'Research' },
];

function sourceUrl(link) {
  try {
    const url = new URL(link);
    if (['https:', 'http:'].includes(url.protocol)) return url;
  } catch { /* malformed feed link */ }
  return null;
}

function words(value) {
  return excerpt(stripLatex(String(value || '')), 4000);
}

export function digestSummary(value) {
  const sentences = words(value).split(sentenceBoundary);
  const grounded = sentences.filter((line) => line && !FILLER.test(line) && !PURCHASE.test(line) && !DISCOUNT.test(line) && !GAMING.test(line));
  const pair = grounded.slice(0, 2).join(' ');
  return pair.length <= 245 ? pair : excerpt(grounded[0], 245);
}

function publishedInWeek(published, end) {
  const time = Date.parse(published);
  return Number.isFinite(time) && time <= end && time >= end - WEEK;
}

export function curateDigest(items, { end, perTrack = Infinity } = {}) {
  const sections = DIGEST_TRACKS.map((track) => ({ ...track, items: [] }));
  const seen = new Set();
  for (const item of items) {
    const link = sourceUrl(item.link || item.url);
    const title = cleanTitle(stripLatex(String(item.title || '')));
    const summary = words(item.summary);
    if (!link || !title || (end !== undefined && !publishedInWeek(item.published, end))) continue;
    const path = link.pathname.replace(/[-_/]+/g, ' ');
    const heading = `${title} ${path}`;
    const context = `${title} ${summary}`;
    if (isPromo(title) || PURCHASE.test(heading) || DISCOUNT.test(context) || CONSUMER.test(title) || GENERAL_NEWS.test(title)) continue;
    if ((GAMING.test(heading) || /(^|\.)pcgamer\.com$/i.test(link.hostname)) && !GAME_ENGINEERING.test(title)) continue;
    const research = item.category === 'papers' || /(^|\.)arxiv\.org$/i.test(link.hostname);
    if (!research && !storyMatchesTopics({ title, summary })) continue;
    const note = digestSummary(summary) || digestSummary(item.whyItMatters);
    if (!note) continue;
    const source = research ? 'arXiv' : cleanTitle(item.source) || link.hostname.replace(/^www\./, '');
    const track = research ? sections.at(-1) : sections.find(({ match }) => match?.test(title))
      || sections.find(({ match }) => match?.test(summary)) || sections[2];
    if (seen.has(link.href) || seen.has(title.toLowerCase()) || track.items.length >= perTrack) continue;
    seen.add(link.href);
    seen.add(title.toLowerCase());
    track.items.push({
      title, url: link.href, source,
      summary: note,
    });
  }
  return sections.filter(({ items }) => items.length);
}

export function parseDigest(md = '') {
  const out = { title: '', range: '', intro: [], sections: [], outro: [] };
  let section = null;
  let after = false;
  for (const raw of String(md).split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (/^---+$/.test(line)) { after = true; section = null; continue; }
    if (/^# /.test(line)) { out.title = line.slice(2).trim(); continue; }
    if (/^## /.test(line)) { section = { name: line.slice(3).trim(), items: [] }; out.sections.push(section); after = false; continue; }
    const item = ITEM.exec(line);
    if (item && section) {
      const [, title, url, source, summary] = item;
      const category = /^(?:AI papers|Research)$/i.test(section.name) ? 'papers' : '';
      section.items.push({ title, url, source: source || 'Source', summary: summary || '', category });
      continue;
    }
    if (!out.range && !section && /^\*[^*].*\*$/.test(line)) { out.range = line.slice(1, -1); continue; }
    if (after) out.outro.push(line);
    else if (!section) out.intro.push(line);
  }
  return out;
}

export function formatDigestRange(end) {
  const start = new Date(end.getTime() - WEEK);
  const options = { day: 'numeric', month: 'short', timeZone: 'UTC' };
  const first = start.toLocaleDateString('en-GB', start.getUTCFullYear() === end.getUTCFullYear() ? options : { ...options, year: 'numeric' });
  return `${first}–${end.toLocaleDateString('en-GB', { ...options, year: 'numeric' })}`;
}

export function digestOverview(sections) {
  return sections.map(({ items }) => items.find(({ summary }) => summary)?.summary.split(sentenceBoundary)[0])
    .filter(Boolean).slice(0, 2).join(' ');
}

export function makeDigestEdition({ id, generatedAt, overview }, sections) {
  const dateRange = formatDigestRange(new Date(generatedAt));
  const title = `Signal Weekly — ${dateRange}`;
  const intro = digestSummary(overview) || digestOverview(sections);
  const blocks = sections.map(({ label, items }) => [
    `## ${label}`, '',
    ...items.map((item) => `- **[${item.title}](${item.url})** (${item.source})${item.summary ? ' — ' + item.summary : ''}`),
  ].join('\n'));
  const stories = sections.flatMap(({ items }) => items);
  const markdown = [`# ${title}`, `*${dateRange}*`, intro, ...blocks].filter(Boolean).join('\n\n') + '\n';
  const thread = stories.slice(0, 6).map(({ title: headline, url }) => `${excerpt(headline, 215)} ${url}`);
  return { id, title, dateRange, generatedAt, itemCount: stories.length, markdown, thread };
}
