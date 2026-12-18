import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { onRequestPost } from '../functions/form/subscribe.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const realFetch = globalThis.fetch;
const ENV = { BEEHIIV_API_KEY: 'test-key', BEEHIIV_PUBLICATION_ID: 'pub_test-123' };

function jsonRequest(body) {
  return new Request('https://signaltechnews.com/form/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function formRequest(fields) {
  return new Request('https://signaltechnews.com/form/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
  });
}

function stubFetch(t, handler) {
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    if (handler) return handler(url, options);
    return new Response(JSON.stringify({ data: { id: 'sub_1' } }), { status: 201, headers: { 'Content-Type': 'application/json' } });
  };
  t.after(() => { globalThis.fetch = realFetch; });
  return calls;
}

test('subscribe function rejects invalid emails with 400 and never calls beehiiv', async (t) => {
  const calls = stubFetch(t);
  for (const body of [{}, { email: '' }, { email: 'not-an-email' }, { email: 'a@b' }, { email: 'a@b.c' }, { email: 'a..b@example.com' }, { email: 'a@-example.com' }, { email: 42 }]) {
    const response = await onRequestPost({ request: jsonRequest(body), env: ENV });
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const data = await response.json();
    assert.equal(data.ok, false);
    assert.match(data.error, /valid email/i);
  }
  const form = await onRequestPost({ request: formRequest({ email: 'bad@' }), env: ENV });
  assert.equal(form.status, 400);
  assert.equal((await form.json()).ok, false);
  const malformed = await onRequestPost({ request: jsonRequest('{not json'), env: ENV });
  assert.equal(malformed.status, 400);
  assert.equal(calls.length, 0, 'beehiiv must not be called for invalid input');
});

test('subscribe function silently accepts honeypot submissions without calling beehiiv', async (t) => {
  const calls = stubFetch(t);
  for (const body of [
    { email: 'reader@example.com', website: 'https://spam.example' },
    { email: 'reader@example.com', company: 'Spam Co' },
    { email: 'not-valid', website: 'filled' },
  ]) {
    const response = await onRequestPost({ request: jsonRequest(body), env: ENV });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
  }
  const form = await onRequestPost({ request: formRequest({ email: 'reader@example.com', website: 'bot' }), env: ENV });
  assert.equal(form.status, 200);
  assert.deepEqual(await form.json(), { ok: true });
  assert.equal(calls.length, 0, 'honeypot must not reach beehiiv');
});

test('subscribe function returns 503 when beehiiv configuration is missing', async (t) => {
  const calls = stubFetch(t);
  for (const env of [{}, { BEEHIIV_API_KEY: 'key' }, { BEEHIIV_PUBLICATION_ID: 'pub_1' }, { BEEHIIV_API_KEY: 'key', BEEHIIV_PUBLICATION_ID: 'bad/id' }, undefined]) {
    const response = await onRequestPost({ request: jsonRequest({ email: 'reader@example.com' }), env });
    assert.equal(response.status, 503, JSON.stringify(env));
    assert.deepEqual(await response.json(), { ok: false, error: 'Subscription service not configured yet.' });
  }
  assert.equal(calls.length, 0);
});

test('subscribe function forwards valid signups to beehiiv and maps 201 to 200 ok', async (t) => {
  const calls = stubFetch(t);
  const response = await onRequestPost({
    request: jsonRequest({
      email: 'Reader@Example.com ',
      utm_source: 'signaltechnews',
      utm_medium: 'engine_report',
      utm_campaign: 'engine_report',
      utm_content: 'Chat | small | 10,000 req/day',
      referring_site: 'signaltechnews.com',
      utm_term: '',
    }),
    env: ENV,
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.beehiiv.com/v2/publications/pub_test-123/subscriptions');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer test-key');
  assert.equal(calls[0].options.headers['Content-Type'], 'application/json');
  const body = JSON.parse(calls[0].options.body);
  assert.deepEqual(body, {
    email: 'reader@example.com',
    reactivate_existing: true,
    send_welcome_email: true,
    utm_source: 'signaltechnews',
    utm_medium: 'engine_report',
    utm_campaign: 'engine_report',
    utm_content: 'Chat | small | 10,000 req/day',
    referring_site: 'signaltechnews.com',
  });

  // Omitted/empty fields are not sent, and BEEHIIV_PUB_ID works as an alias.
  calls.length = 0;
  const minimal = await onRequestPost({
    request: jsonRequest({ email: 'reader@example.com', utm_source: '   ', utm_medium: '', utm_content: '' }),
    env: { BEEHIIV_API_KEY: 'test-key', BEEHIIV_PUB_ID: 'pub_alias' },
  });
  assert.equal(minimal.status, 200);
  assert.equal(calls[0].url, 'https://api.beehiiv.com/v2/publications/pub_alias/subscriptions');
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    email: 'reader@example.com',
    reactivate_existing: true,
    send_welcome_email: true,
  });
});

test('subscribe function derives referring_site and accepts multipart FormData', async (t) => {
  const calls = stubFetch(t);
  const form = new FormData();
  form.set('email', 'form@example.com');
  form.set('utm_source', 'signaltechnews');
  form.set('utm_medium', 'guide_slug');
  const request = new Request('https://signaltechnews.com/form/subscribe', {
    method: 'POST',
    headers: { Origin: 'https://signaltechnews.com', Referer: 'https://signaltechnews.com/blog/slug' },
    body: form,
  });
  const response = await onRequestPost({ request, env: ENV });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.email, 'form@example.com');
  assert.equal(body.utm_medium, 'guide_slug');
  assert.equal(body.referring_site, 'signaltechnews.com');
});

test('subscribe function propagates beehiiv errors without faking success', async (t) => {
  const respond = (status, payload) => () => new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

  stubFetch(t, respond(422, { status: 422, errors: [{ message: 'Email is already subscribed and inactive.' }] }));
  let response = await onRequestPost({ request: jsonRequest({ email: 'reader@example.com' }), env: ENV });
  assert.equal(response.status, 422);
  assert.deepEqual(await response.json(), { ok: false, error: 'Email is already subscribed and inactive.' });

  globalThis.fetch = async () => respond(201, { data: { id: 'sub_1' } })();
  response = await onRequestPost({ request: jsonRequest({ email: 'reader@example.com' }), env: ENV });
  assert.equal(response.status, 200);

  globalThis.fetch = respond(500, { error: 'internal secret detail' });
  response = await onRequestPost({ request: jsonRequest({ email: 'reader@example.com' }), env: ENV });
  assert.equal(response.status, 500);
  let data = await response.json();
  assert.equal(data.ok, false);
  assert.match(data.error, /unavailable/i);
  assert.doesNotMatch(data.error, /secret/i);

  globalThis.fetch = respond(401, { errors: [{ message: 'Invalid API key' }] });
  response = await onRequestPost({ request: jsonRequest({ email: 'reader@example.com' }), env: ENV });
  assert.equal(response.status, 502);
  data = await response.json();
  assert.equal(data.ok, false);
  assert.doesNotMatch(data.error, /API key/i);

  globalThis.fetch = async () => { throw new Error('network down'); };
  response = await onRequestPost({ request: jsonRequest({ email: 'reader@example.com' }), env: ENV });
  assert.equal(response.status, 502);
  assert.equal((await response.json()).ok, false);
});

test('signup.js sends JSON to /form/subscribe and shows success only for 2xx { ok: true }', async (t) => {
  const dom = new JSDOM(read('public/index.html'), {
    url: 'https://signaltechnews.com/',
    runScripts: 'outside-only',
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  const { document } = window;
  const calls = [];
  window.fetch = async (url, options) => {
    calls.push({ url, options });
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  window.eval(read('public/assets/signup.js'));
  window.SignalSignup.bindAll();

  const form = document.querySelector('.hero form[data-signup-form]');
  const events = [];
  form.addEventListener('signal:signup', (event) => events.push(event.detail));
  form.querySelector('input[type="email"]').value = 'reader@example.com';
  form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/form/subscribe');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.mode, undefined, 'signup must not use no-cors');
  assert.equal(calls[0].options.headers['Content-Type'], 'application/json');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.email, 'reader@example.com');
  assert.equal(body.utm_source, 'signaltechnews');
  assert.equal(body.utm_medium, 'home_hero');
  assert.equal(body.utm_campaign, 'friday_signal_briefing');
  assert.equal(body.referring_site, 'signaltechnews.com');
  assert.equal(body.website, '');
  assert.equal(form.dataset.state, 'success');
  assert.ok(form.classList.contains('is-success'));
  assert.equal(form.querySelector('input[type="email"]').hidden, true);
  assert.equal(form.querySelector('[type="submit"]').hidden, true);
  assert.match(form.querySelector('.signup-status').textContent, /You are in/);
  assert.deepEqual(events.map((detail) => detail.source), ['home_hero']);

  // Honeypot value is forwarded so the server can drop the submission.
  const second = document.querySelectorAll('form[data-signup-form]')[0];
  calls.length = 0;
  second.dataset.state = '';
  second.querySelector('[name="website"]').value = 'bot-filled';
  second.querySelector('input[type="email"]').value = 'reader@example.com';
  second.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(JSON.parse(calls[0].options.body).website, 'bot-filled');
});

test('signup.js shows an error with a beehiiv fallback link and no success event on API failures', async (t) => {
  const cases = [
    { status: 400, ok: false, payload: { ok: false, error: 'Enter a valid email address.' }, expected: /Enter a valid email address/ },
    { status: 500, ok: false, payload: { ok: false, error: 'The subscription service is unavailable right now. Try again in a moment.' }, expected: /unavailable right now/ },
    { status: 503, ok: false, payload: { ok: false, error: 'Subscription service not configured yet.' }, expected: /not configured yet/ },
    { status: 200, ok: true, payload: { ok: false, error: 'Upstream refused.' }, expected: /Upstream refused/ },
  ];
  const dom = new JSDOM(read('public/index.html'), {
    url: 'https://signaltechnews.com/',
    runScripts: 'outside-only',
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  const { document } = window;
  window.eval(read('public/assets/signup.js'));
  window.SignalSignup.bindAll();
  const form = document.querySelector('.hero form[data-signup-form]');
  const events = [];
  form.addEventListener('signal:signup', () => events.push(1));

  for (const entry of cases) {
    window.fetch = async () => ({ ok: entry.ok, status: entry.status, json: async () => entry.payload });
    form.dataset.state = '';
    form.classList.remove('is-success', 'is-error');
    form.querySelector('input[type="email"]').value = 'reader@example.com';
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(form.dataset.state, 'error', String(entry.status));
    assert.ok(form.classList.contains('is-error'));
    assert.equal(form.classList.contains('is-success'), false);
    assert.equal(events.length, 0, 'no signal:signup event on failure');
    assert.equal(form.querySelector('[type="submit"]').hidden, false);
    assert.equal(form.querySelector('input[type="email"]').hidden, false);
    const status = form.querySelector('.signup-status');
    assert.match(status.textContent, entry.expected);
    const fallback = status.querySelector('a[href^="https://dailysignaltech.beehiiv.com"]');
    assert.ok(fallback, 'fallback beehiiv link must exist');
    assert.equal(fallback.textContent, 'subscribe directly on beehiiv');
    assert.match(fallback.href, /utm_source=signaltechnews/);
    assert.match(status.textContent, /desk@signaltechnews\.com/);
  }

  // Network failure also errors and never fires success.
  window.fetch = async () => { throw new Error('offline'); };
  form.dataset.state = '';
  form.querySelector('input[type="email"]').value = 'reader@example.com';
  form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(form.dataset.state, 'error');
  assert.equal(events.length, 0);
  assert.ok(form.querySelector('.signup-status a[href^="https://dailysignaltech.beehiiv.com"]'));
});

test('every signup form is wired to /form/subscribe with a hidden honeypot and no direct beehiiv posts', () => {
  const htmlFiles = fs.readdirSync(path.join(root, 'public'), { recursive: true })
    .filter((file) => String(file).endsWith('.html'));
  let forms = 0;
  for (const file of htmlFiles) {
    const html = fs.readFileSync(path.join(root, 'public', file), 'utf8');
    assert.doesNotMatch(html, /embeds\.beehiiv\.com\/[^"'\s]*\/subscribe/i, file);
    const { document } = new JSDOM(html).window;
    for (const form of document.querySelectorAll('form[data-signup-form]')) {
      forms++;
      assert.equal(form.getAttribute('action'), '/form/subscribe', file);
      assert.equal(form.getAttribute('method').toLowerCase(), 'post', file);
      const honeypot = form.querySelector('input.signup-hp[name="website"]');
      assert.ok(honeypot, `${file} is missing the honeypot input`);
      assert.equal(honeypot.getAttribute('tabindex'), '-1', file);
      assert.equal(honeypot.getAttribute('autocomplete'), 'off', file);
      assert.equal(honeypot.getAttribute('aria-hidden'), 'true', file);
    }
  }
  assert.ok(forms >= 25, `expected signup forms across pages, found ${forms}`);

  const signupJs = read('public/assets/signup.js');
  assert.doesNotMatch(signupJs, /no-cors/);
  assert.doesNotMatch(signupJs, /embeds\.beehiiv\.com/);
  assert.match(signupJs, /\/form\/subscribe/);
  assert.match(read('.gitignore'), /^distribution-kit\/$/m);
  assert.match(read('public/_headers'), /^\/form\/\*\r?\n\s+Cache-Control: no-store$/m);
  assert.doesNotMatch(read('public/_headers'), /^\/api\/\*/m);
});
