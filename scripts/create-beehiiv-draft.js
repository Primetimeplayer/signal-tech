#!/usr/bin/env node
// scripts/create-beehiiv-draft.js
// Creates a DRAFT-only beehiiv post for a Signal Tech issue (default 11).
// It never publishes, confirms or schedules a post. Without --execute it
// prints the exact payload and sends nothing.
//
//   BEEHIIV_API_KEY=... BEEHIIV_PUBLICATION_ID=pub_... \
//     node scripts/create-beehiiv-draft.js --issue 12 --execute
//
// Reads credentials from environment variables only. Never hardcode keys.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_ISSUE = 11;
export const ISSUE_DIR = path.join(ROOT, 'content', 'newsletter', 'issue-11');
export const DRAFT_PATH = path.join(ISSUE_DIR, 'beehiiv-draft.md');
export const EMAIL_PATH = path.join(ISSUE_DIR, 'beehiiv-email.html');

// Paths for any issue folder, e.g. content/newsletter/issue-12/.
export function issuePaths(issue = DEFAULT_ISSUE) {
  const number = Number(issue);
  if (!Number.isInteger(number) || number < 1) throw new Error(`Invalid issue number: ${issue}`);
  const dir = path.join(ROOT, 'content', 'newsletter', `issue-${number}`);
  return {
    dir,
    draftPath: path.join(dir, 'beehiiv-draft.md'),
    emailPath: path.join(dir, 'beehiiv-email.html'),
  };
}

// Read --issue N (or --issue=N) from the CLI; defaults to Issue #11.
export function issueFromArgs(args = process.argv.slice(2)) {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--issue') return Number(args[i + 1]);
    if (arg.startsWith('--issue=')) return Number(arg.slice('--issue='.length));
  }
  return DEFAULT_ISSUE;
}
export const API_BASE = 'https://api.beehiiv.com/v2/publications';
export const DRAFT_STATUS = 'draft';

function field(markdown, label) {
  const match = new RegExp(`^\\*\\*${label}:\\*\\*\\s*(.+)$`, 'mi').exec(String(markdown || ''));
  return match ? match[1].trim() : '';
}

export function parseDraftMeta(markdown) {
  return {
    subject: field(markdown, 'Subject line'),
    subtitle: field(markdown, 'Subtitle'),
  };
}

export function emailBody(html) {
  const match = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(String(html || ''));
  return (match ? match[1] : String(html || '')).trim();
}

export function buildDraftPayload({ title, subtitle, bodyHtml }) {
  if (!String(title || '').trim()) throw new Error('Subject line is missing from beehiiv-draft.md');
  if (!String(bodyHtml || '').trim()) throw new Error('Email body is empty');
  // status is always draft. There is deliberately no scheduled_at,
  // publish_at or confirmed path in this script.
  return {
    title,
    subtitle,
    body_content: bodyHtml,
    status: DRAFT_STATUS,
  };
}

export function postUrl(publicationId) {
  return `${API_BASE}/${encodeURIComponent(publicationId)}/posts`;
}

function fallbackMessage(issueDir = ISSUE_DIR) {
  const rel = path.relative(ROOT, issueDir) || 'content/newsletter/issue-11';
  return `No email was sent. Paste ${rel}/beehiiv-draft.md or ${rel}/beehiiv-email.html into beehiiv directly, then click Schedule inside beehiiv.`;
}

function isPlanGate(status, bodyText = '') {
  if ([401, 402, 403].includes(status)) return true;
  return /plan|upgrade|entitle|payment|forbidden|not available|not authorized|max|enterprise/i.test(bodyText);
}

export async function runBeehiivDraft({
  execute = false,
  env = process.env,
  fetchImpl = globalThis.fetch,
  log = console.log,
  draftPath = DRAFT_PATH,
  emailPath = EMAIL_PATH,
} = {}) {
  const markdown = fs.readFileSync(draftPath, 'utf8');
  const emailHtml = fs.readFileSync(emailPath, 'utf8');
  const meta = parseDraftMeta(markdown);
  const payload = buildDraftPayload({
    title: meta.subject,
    subtitle: meta.subtitle,
    bodyHtml: emailBody(emailHtml),
  });
  const publicationId = String(env.BEEHIIV_PUBLICATION_ID || '').trim();
  const apiKey = String(env.BEEHIIV_API_KEY || '').trim();
  const endpoint = publicationId ? postUrl(publicationId) : `${API_BASE}/<BEEHIIV_PUBLICATION_ID>/posts`;

  if (!execute) {
    log('Dry run: no request sent. Pass --execute to create a draft in beehiiv.');
    log(`POST ${endpoint}`);
    log(JSON.stringify(payload, null, 2));
    return { ok: true, sent: false, dryRun: true, payload, endpoint };
  }

  if (!apiKey || !publicationId) {
    const message = 'Missing BEEHIIV_API_KEY or BEEHIIV_PUBLICATION_ID. Set both environment variables, or use the paste fallback.';
    log(message);
    log(fallbackMessage(path.dirname(draftPath)));
    return { ok: false, sent: false, error: 'missing_env', message };
  }

  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    const message = `Could not reach beehiiv: ${err.message}`;
    log(message);
    log(fallbackMessage(path.dirname(draftPath)));
    return { ok: false, sent: false, error: 'network', message };
  }

  const text = await response.text().catch(() => '');
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* keep raw text */ }
  if (response.ok) {
    const postId = data?.data?.id || data?.id || '';
    log(`beehiiv draft created${postId ? `: ${postId}` : ''}. Status is draft; nothing was sent.`);
    if (data?.data?.preview_url) log(`Preview: ${data.data.preview_url}`);
    log('Open the draft in beehiiv to review it and click Schedule yourself.');
    return { ok: true, sent: false, created: true, status: response.status, data };
  }

  const detail = data?.errors?.[0]?.message || data?.message || text.slice(0, 240) || `HTTP ${response.status}`;
  if (isPlanGate(response.status, text)) {
    log(`beehiiv did not create the draft (HTTP ${response.status}): ${detail}`);
    log('This API key or plan cannot use the Create post endpoint. That is not an error in the issue files.');
    log(fallbackMessage(path.dirname(draftPath)));
    return { ok: false, sent: false, handled: true, error: 'plan_or_auth', status: response.status, message: detail };
  }

  const message = `beehiiv rejected the draft (HTTP ${response.status}): ${detail}`;
  log(message);
  log(fallbackMessage(path.dirname(draftPath)));
  return { ok: false, sent: false, error: 'rejected', status: response.status, message };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try {
    const { draftPath, emailPath } = issuePaths(issueFromArgs());
    const result = await runBeehiivDraft({ execute: process.argv.includes('--execute'), draftPath, emailPath });
    if (!result.ok && !result.handled) process.exitCode = 1;
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
