// scripts/fetch-signal-issues.js
// Keeps public/data/signal-issues.json in step with the Signal Tech
// newsletter on beehiiv. It reads the publication's sitemap, and for every
// /p/ post that is not in the file yet it reads the post page and adds an
// issue: number, title, date, link and up to three short stories.
// Issues already in the file are never rewritten, so a hand-edited entry
// (like issue #1 or a hand-published Issue #11) stays exactly as it is.
// A beehiiv post that matches an existing issue by number, date, URL or
// title/URL slug is ignored, so it cannot create a duplicate. Newest first.
// A failed run leaves the file untouched and exits 0 by default. Pass
// --strict to exit with an error when the run fails.

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { decodeEntities } from './lib/decode-entities.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const OUT_PATH = path.join(__dirname, '..', 'public', 'data', 'signal-issues.json');
export const PUBLICATION = 'https://dailysignaltech.beehiiv.com';
const USER_AGENT = 'signal-personal-dashboard/1.0 (+https://github.com/Primetimeplayer/signal-tech)';
const MAX_ISSUES = 12;
const WHY_MAX = 80;

function plain(html = '') {
  return decodeEntities(String(html).replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();
}

// Drop leading/trailing emoji and symbols ("📡 The Big Signal: …" -> "The Big Signal: …").
function trimSymbols(text = '') {
  return String(text)
    .replace(/^[^\p{L}\p{N}"'(]+/u, '')
    .replace(/[\s\p{Extended_Pictographic}\uFE0F\u200D]+$/u, '')
    .trim();
}

function firstSentence(text = '') {
  const match = /^(.+?[.!?])(?=\s|$)/.exec(String(text).trim());
  return (match ? match[1] : String(text)).trim();
}

// Fits text into max characters without ever cutting a word: whole
// sentences first, then the same text without its asides ("(…)" and
// ", the …," / ", a …,"), then a clause (cut before , ; : – — or a
// bracket), then whole words. Only the clause and word cuts end with "…".
function shorten(text = '', max = WHY_MAX) {
  const clean = String(text).replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  let sentenceEnd = 0;
  for (const m of clean.matchAll(/[.!?]["'’”)]*(?=\s|$)/g)) {
    const end = m.index + m[0].length;
    if (end > max) break;
    sentenceEnd = end;
  }
  if (sentenceEnd >= 25) return clean.slice(0, sentenceEnd);
  const tight = clean
    .replace(/\s*\([^()]*\)/g, '')
    .replace(/,\s+(?:the|a|an)\s+[^,.;:!?]+,\s*/gi, ' ')
    .replace(/\s+([,.;:!?])/g, '$1');
  if (tight !== clean) return shorten(tight, max);
  const room = clean.slice(0, max - 1);
  const clause = Math.max(...[', ', '; ', ': ', ' – ', ' — ', ' ('].map((mark) => room.lastIndexOf(mark)));
  const word = clean.charAt(max - 1) === ' ' ? max - 1 : room.lastIndexOf(' ');
  // A single word longer than max is the only case cut mid-word.
  const end = clause >= max / 2 ? clause : word > 0 ? word : max - 1;
  return `${clean.slice(0, end).replace(/[\s,;:.–—(-]+$/, '')}…`;
}

const IN_SHORT = /^in short\s*:\s*/i;
const WHY_MATTERS = /^why (?:it|this) matters\s*:\s*/i;

// The card line for one story. The newsletter's own one-line summary
// ("In short: …") comes first, then "Why it matters:" / "Why this
// matters:", then the first sentence of the story text.
function storyLine(paras = [], fallback = '') {
  const short = paras.find((p) => IN_SHORT.test(p.text));
  const why = paras.find((p) => WHY_MATTERS.test(p.text));
  const text = short
    ? short.text.replace(IN_SHORT, '')
    : why ? why.text.replace(WHY_MATTERS, '') : fallback;
  return shorten(capitalise(firstSentence(text)));
}

function capitalise(text = '') {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

export function parseSitemap(xml = '') {
  const urls = [...String(xml).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1]);
  return [...new Set(urls.filter((u) => /\/p\/[^/?#]+\/?$/.test(u)))];
}

// Reads a beehiiv post page. Stories follow the Signal Tech template:
// "The Big Signal" (with a "Why it matters:" line), the first Quick Hit
// (bold lead + first sentence) and "Tool of the Week".
export function parseIssuePage(html = '', url = '') {
  const ld = [...String(html).matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)]
    .map((m) => { try { return JSON.parse(m[1]); } catch { return null; } })
    .find((d) => d && d['@type'] === 'Article');
  const meta = (name) => {
    const m = new RegExp(`<meta[^>]+(?:property|name)="${name}"[^>]+content="([^"]*)"`, 'i').exec(html);
    return m ? decodeEntities(m[1]) : '';
  };
  const title = trimSymbols(decodeEntities((ld && ld.headline) || meta('og:title')));
  const published = (ld && ld.datePublished) || meta('article:published_time');
  const description = decodeEntities((ld && ld.description) || meta('og:description') || '').trim();
  const link = (ld && ld.url) || url;
  if (!title || !published || !link) return null;

  const start = html.indexOf('id="content-blocks"');
  const body = (start >= 0 ? html.slice(start) : html).replace(/<(script|style)[^>]*>.*?<\/\1>/gs, '');
  const blocks = [...body.matchAll(/<(h2|h3|p)\b[^>]*>(.*?)<\/\1>/gs)].map((m) => ({
    tag: m[1],
    html: m[2],
    text: plain(m[2]),
  })).filter((b) => b.text);

  const sections = [];
  blocks.forEach((b) => {
    if (b.tag === 'h2' || b.tag === 'h3') sections.push({ heading: trimSymbols(b.text), paras: [] });
    else if (sections.length) sections[sections.length - 1].paras.push(b);
  });
  const find = (re) => sections.find((s) => re.test(s.heading));
  const stories = [];

  const big = find(/^the big signal\b/i);
  if (big) {
    const headline = big.heading.replace(/^the big signal\s*[:–—-]\s*/i, '').trim();
    if (headline) stories.push({ headline: shorten(headline, 80), whyItMatters: storyLine(big.paras, (big.paras[0] || {}).text) });
  }
  const hits = find(/^quick hits\b/i);
  const hit = hits && hits.paras.find((p) => /<(b|strong)\b/i.test(p.html));
  if (hit) {
    const lead = plain((/<(b|strong)\b[^>]*>(.*?)<\/\1>/s.exec(hit.html) || [])[2] || '');
    const rest = hit.text.slice(hit.text.indexOf(lead) + lead.length).trim();
    // This hit's own lines: the "In short:" just above it and anything
    // below it up to the next hit.
    const at = hits.paras.indexOf(hit);
    const next = hits.paras.findIndex((p, i) => i > at && (IN_SHORT.test(p.text) || /<(b|strong)\b/i.test(p.html)));
    const above = hits.paras[at - 1];
    const own = [...(above && IN_SHORT.test(above.text) ? [above] : []), ...hits.paras.slice(at + 1, next < 0 ? undefined : next)];
    if (lead) stories.push({ headline: shorten(lead.replace(/[.:]\s*$/, ''), 80), whyItMatters: storyLine(own, rest) });
  }
  const tool = find(/^tool of the week\b/i);
  if (tool) {
    const name = tool.heading.replace(/^tool of the week\s*[:–—-]\s*/i, '').trim();
    if (name) stories.push({ headline: `Tool of the week: ${name}`, whyItMatters: storyLine(tool.paras, (tool.paras[0] || {}).text) });
  }
  if (!stories.length && description) stories.push({ headline: shorten(description, 80), whyItMatters: '' });
  if (!stories.length) return null;

  const numberMatch = /\bissue\s*#\s*(\d+)\b/i.exec(blocks.map((b) => b.text).join(' ')) || /\bissue\s*#\s*(\d+)\b/i.exec(title);
  return {
    issueNumber: numberMatch ? Number(numberMatch[1]) : null,
    title,
    date: String(published).slice(0, 10),
    url: link,
    stories: stories.slice(0, 3),
  };
}

function readIssues(outputPath) {
  try {
    const data = JSON.parse(fs.readFileSync(outputPath, 'utf-8'));
    return Array.isArray(data.issues) ? data.issues : [];
  } catch {
    return [];
  }
}

const sameUrl = (a, b) => String(a || '').replace(/\/+$/, '') === String(b || '').replace(/\/+$/, '');
const dateId = (issue) => String(issue?.date || '').slice(0, 10);
const titleSlug = (text = '') => String(text).normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const postSlug = (url = '') => (/\/p\/([^/?#]+)/i.exec(String(url))?.[1] || '').toLowerCase();

export function sameIssue(a, b) {
  if (!a || !b) return false;
  if (sameUrl(a.url, b.url)) return true;
  const an = Number(a.issueNumber) || 0;
  const bn = Number(b.issueNumber) || 0;
  if (an > 0 && bn > 0 && an === bn) return true;
  const ad = dateId(a);
  const bd = dateId(b);
  if (/^\d{4}-\d{2}-\d{2}$/.test(ad) && ad === bd) return true;
  const slugs = (issue) => [postSlug(issue.url), titleSlug(issue.title)].filter((slug) => slug.length >= 6);
  const aSlugs = slugs(a);
  const bSlugs = slugs(b);
  return aSlugs.some((slug) => bSlugs.includes(slug));
}

export function mergeIssues(existing, found) {
  const issues = existing.slice();
  found
    .filter(Boolean)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .forEach((issue) => {
      if (issues.some((old) => sameIssue(old, issue))) return;
      const highest = issues.reduce((max, old) => Math.max(max, Number(old.issueNumber) || 0), 0);
      const taken = issues.some((old) => Number(old.issueNumber) === Number(issue.issueNumber));
      issues.push({ ...issue, issueNumber: issue.issueNumber && !taken ? issue.issueNumber : highest + 1 });
    });
  return issues
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || (Number(b.issueNumber) - Number(a.issueNumber)))
    .slice(0, MAX_ISSUES);
}

export async function runSignalIssues({ request = fetch, outputPath = OUT_PATH, now = () => new Date() } = {}) {
  const get = async (url) => {
    const res = await request(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return res.text();
  };
  const existing = readIssues(outputPath);
  const urls = parseSitemap(await get(`${PUBLICATION}/sitemap.xml`));
  const missing = urls.filter((url) => !existing.some((issue) => sameUrl(issue.url, url)));
  const found = [];
  for (const url of missing) {
    try {
      const issue = parseIssuePage(await get(url), url);
      if (issue) found.push(issue);
    } catch (err) {
      console.error(`[signal-issues] Skipped ${url}: ${err.message}`);
    }
  }
  const issues = found.length ? mergeIssues(existing, found) : existing;
  const changed = issues.length !== existing.length || issues.some((issue, index) => issue !== existing[index]);
  if (!changed) {
    console.log(`[signal-issues] No new issues (${existing.length} on file).`);
    return existing;
  }
  const added = issues.filter((issue) => !existing.includes(issue)).length;
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify({ updated: now().toISOString(), issues }, null, 2)}\n`);
  console.log(`[signal-issues] Added ${added} issue(s); ${issues.length} on file.`);
  return issues;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const strict = process.argv.includes('--strict');
  runSignalIssues().catch((err) => {
    console.error(`[signal-issues] ${err.message}; keeping existing data.`);
    if (strict) process.exitCode = 1;
  });
}
