#!/usr/bin/env node
// scripts/verify-issue-pages.js
// Guards the newsletter archive against duplicate issue numbers, dates or
// URLs, and checks that every issue has a static page and an archive entry.
// Run by publish-issue-pages.yml before committing generated issue pages.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATE_ID = /^\d{4}-\d{2}-\d{2}$/;

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

const normalUrl = (value) => String(value || '').trim().replace(/\/+$/, '');

function duplicates(issues, getter, label, errors) {
  const seen = new Map();
  for (const issue of issues) {
    const value = getter(issue);
    if (!value) continue;
    if (seen.has(value)) errors.push(`${label}: duplicate ${value} (${seen.get(value)} and ${issue.date || issue.title})`);
    else seen.set(value, issue.date || issue.title);
  }
}

export function verifyIssuePages({ publicDir = path.join(ROOT, 'public') } = {}) {
  const errors = [];
  const current = readJson(path.join(publicDir, 'data', 'signal-issues.json'), {});
  const archive = readJson(path.join(publicDir, 'data', 'issue-archive.json'), {});
  const issues = Array.isArray(current.issues) ? current.issues : [];
  const archived = Array.isArray(archive.issues) ? archive.issues : [];

  duplicates(issues, (issue) => Number(issue.issueNumber) || 0, 'signal-issues issueNumber', errors);
  duplicates(issues, (issue) => DATE_ID.test(issue.date || '') ? issue.date : '', 'signal-issues date', errors);
  duplicates(issues, (issue) => normalUrl(issue.url), 'signal-issues url', errors);
  duplicates(archived, (issue) => Number(issue.issueNumber) || 0, 'issue-archive issueNumber', errors);
  duplicates(archived, (issue) => DATE_ID.test(issue.date || '') ? issue.date : '', 'issue-archive date', errors);
  duplicates(archived, (issue) => normalUrl(issue.url), 'issue-archive url', errors);

  const archiveByDate = new Map(archived.map((issue) => [issue.date, issue]));
  for (const issue of issues) {
    if (!DATE_ID.test(issue.date || '')) {
      errors.push(`signal-issues #${issue.issueNumber}: invalid date ${JSON.stringify(issue.date)}`);
      continue;
    }
    const entry = archiveByDate.get(issue.date);
    if (!entry) errors.push(`issue-archive is missing #${issue.issueNumber} (${issue.date})`);
    else {
      if (Number(entry.issueNumber) !== Number(issue.issueNumber)) {
        errors.push(`issue-archive ${issue.date}: number ${entry.issueNumber} does not match signal-issues #${issue.issueNumber}`);
      }
      if (normalUrl(entry.url) !== normalUrl(issue.url)) {
        errors.push(`issue-archive ${issue.date}: URL does not match signal-issues`);
      }
    }
    const page = path.join(publicDir, 'issues', `${issue.date}.html`);
    if (!fs.existsSync(page)) errors.push(`missing issue page public/issues/${issue.date}.html for #${issue.issueNumber}`);
  }

  for (const entry of archived) {
    if (!DATE_ID.test(entry.date || '')) {
      errors.push(`issue-archive #${entry.issueNumber}: invalid date ${JSON.stringify(entry.date)}`);
      continue;
    }
    const page = path.join(publicDir, 'issues', `${entry.date}.html`);
    if (!fs.existsSync(page)) errors.push(`missing issue page public/issues/${entry.date}.html for archive #${entry.issueNumber}`);
  }

  return { errors, issues: issues.length, archived: archived.length };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const result = verifyIssuePages();
  if (result.errors.length) {
    console.error(result.errors.join('\n'));
    process.exitCode = 1;
  } else {
    console.log(`Issue pages OK: ${result.issues} current issue(s), ${result.archived} archived, no duplicates.`);
  }
}
