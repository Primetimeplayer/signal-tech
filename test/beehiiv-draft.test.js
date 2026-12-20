import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  DRAFT_STATUS,
  EMAIL_PATH,
  DRAFT_PATH,
  buildDraftPayload,
  runBeehiivDraft,
} from '../scripts/create-beehiiv-draft.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const TITLE = 'Why a 29% Utilization Miss Erases the Dedicated GPU Win Band';
const SUBTITLE = 'And why hybrid baseline + p95 TTFT spillover beats buying a second replica.';

test('beehiiv draft helper defaults to draft and rejects missing content', () => {
  assert.equal(DRAFT_STATUS, 'draft');
  const payload = buildDraftPayload({ title: TITLE, subtitle: SUBTITLE, bodyHtml: '<p>Body</p>' });
  assert.deepEqual(payload, { title: TITLE, subtitle: SUBTITLE, body_content: '<p>Body</p>', status: 'draft' });
  assert.throws(() => buildDraftPayload({ title: '', subtitle: SUBTITLE, bodyHtml: '<p>Body</p>' }), /Subject line/);
  assert.throws(() => buildDraftPayload({ title: TITLE, subtitle: SUBTITLE, bodyHtml: '  ' }), /Email body/);
});

test('beehiiv dry run prints the exact draft payload and never calls fetch', async () => {
  const logs = [];
  let calls = 0;
  const result = await runBeehiivDraft({
    execute: false,
    env: {},
    fetchImpl: async () => { calls += 1; throw new Error('dry run must not send'); },
    log: (line) => logs.push(String(line)),
  });
  assert.equal(calls, 0);
  assert.equal(result.ok, true);
  assert.equal(result.dryRun, true);
  assert.equal(result.sent, false);
  assert.equal(result.payload.status, 'draft');
  assert.equal(result.payload.title, TITLE);
  assert.equal(result.payload.subtitle, SUBTITLE);
  assert.match(result.payload.body_content, /Early holiday edition — sending Wednesday, Dec 23 instead of Christmas Day\./);
  assert.match(result.endpoint, /^https:\/\/api\.beehiiv\.com\/v2\/publications\/<BEEHIIV_PUBLICATION_ID>\/posts$/);
  assert.ok(logs.some((line) => /Dry run: no request sent/.test(line)));
  assert.ok(logs.some((line) => line.includes('"status": "draft"')));
  assert.ok(logs.some((line) => line.includes(TITLE)));
  assert.ok(!logs.join('\n').includes('confirmed'));
});

test('beehiiv --execute sends POST with an explicit draft status and never schedules or confirms', async () => {
  let seen;
  const result = await runBeehiivDraft({
    execute: true,
    env: { BEEHIIV_API_KEY: 'test-key-not-real', BEEHIIV_PUBLICATION_ID: 'pub_test123' },
    fetchImpl: async (url, init) => {
      seen = { url, init };
      return {
        ok: true,
        status: 201,
        text: async () => JSON.stringify({ data: { id: 'post_test123', preview_url: 'https://app.beehiiv.com/preview/1' } }),
      };
    },
    log: () => {},
  });
  assert.ok(seen);
  assert.equal(seen.url, 'https://api.beehiiv.com/v2/publications/pub_test123/posts');
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.headers.Authorization, 'Bearer test-key-not-real');
  assert.equal(seen.init.headers['Content-Type'], 'application/json');
  const payload = JSON.parse(seen.init.body);
  assert.equal(payload.status, 'draft');
  assert.equal(payload.title, TITLE);
  assert.equal(payload.subtitle, SUBTITLE);
  assert.match(payload.body_content, /The sensitivity trap:/);
  assert.match(payload.body_content, /google-coughs-up-1b-payout-after-switching-gemini-on-for-kids/);
  assert.equal('scheduled_at' in payload, false);
  assert.equal('publish_at' in payload, false);
  assert.doesNotMatch(seen.init.body, /"confirmed"/);
  assert.equal(result.ok, true);
  assert.equal(result.created, true);
  assert.equal(result.sent, false);
  assert.equal(result.status, 201);
});

test('beehiiv --execute without env vars does not send and points to the paste fallback', async () => {
  const logs = [];
  let calls = 0;
  const result = await runBeehiivDraft({
    execute: true,
    env: {},
    fetchImpl: async () => { calls += 1; throw new Error('must not send'); },
    log: (line) => logs.push(String(line)),
  });
  assert.equal(calls, 0);
  assert.equal(result.ok, false);
  assert.equal(result.error, 'missing_env');
  const text = logs.join('\n');
  assert.match(text, /BEEHIIV_API_KEY/);
  assert.match(text, /BEEHIIV_PUBLICATION_ID/);
  assert.match(text, /beehiiv-draft\.md/);
  assert.match(text, /beehiiv-email\.html/);
});

test('beehiiv 401/402/403 and plan-gate errors are handled with paste instructions', async () => {
  for (const [status, message] of [
    [401, 'Unauthorized API key'],
    [403, 'This endpoint is available to Max and Enterprise plans only'],
    [402, 'Payment required for the Send API'],
  ]) {
    const logs = [];
    const result = await runBeehiivDraft({
      execute: true,
      env: { BEEHIIV_API_KEY: 'test-key', BEEHIIV_PUBLICATION_ID: 'pub_test123' },
      fetchImpl: async () => ({
        ok: false,
        status,
        text: async () => JSON.stringify({ errors: [{ message }] }),
      }),
      log: (line) => logs.push(String(line)),
    });
    assert.equal(result.ok, false, String(status));
    assert.equal(result.handled, true, String(status));
    assert.equal(result.sent, false, String(status));
    assert.equal(result.status, status);
    const text = logs.join('\n');
    assert.match(text, new RegExp(`HTTP ${status}`));
    assert.match(text, /No email was sent/);
    assert.match(text, /beehiiv-draft\.md/);
    assert.match(text, /beehiiv-email\.html/);
    assert.match(text, /Schedule inside beehiiv/);
  }
});

test('CLI dry run exits 0 without credentials, and --execute reports a created draft with no secrets logged', () => {
  const dry = spawnSync(process.execPath, ['scripts/create-beehiiv-draft.js'], {
    cwd: root,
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

  const mount = `data:text/javascript,${encodeURIComponent(`
    globalThis.fetch = async (url, init) => {
      if (init.method !== 'POST' || !String(url).endsWith('/publications/pub_env/posts')) throw new Error('bad request');
      const body = JSON.parse(init.body);
      if (body.status !== 'draft') throw new Error('not draft');
      return new Response(JSON.stringify({ data: { id: 'post_env' } }), { status: 201, headers: { 'Content-Type': 'application/json' } });
    };
  `)}`;
  const live = spawnSync(process.execPath, ['--import', mount, 'scripts/create-beehiiv-draft.js', '--execute'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 5000,
    env: { ...process.env, BEEHIIV_API_KEY: 'super-secret-test-key', BEEHIIV_PUBLICATION_ID: 'pub_env' },
  });
  assert.ifError(live.error);
  assert.equal(live.status, 0, live.stderr);
  assert.match(live.stdout, /beehiiv draft created: post_env/);
  assert.match(live.stdout, /Status is draft; nothing was sent/);
  assert.ok(!live.stdout.includes('super-secret-test-key'));
  assert.ok(!live.stderr.includes('super-secret-test-key'));
  assert.ok(EMAIL_PATH.endsWith('content/newsletter/issue-11/beehiiv-email.html'));
  assert.ok(DRAFT_PATH.endsWith('content/newsletter/issue-11/beehiiv-draft.md'));
});
