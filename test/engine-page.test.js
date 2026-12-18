import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { enginePageOptions } from '../scripts/lib/engine-page.js';
import { mountEngine, startEngine } from '../public/assets/engine.js';
import { calculateEngine, INPUT_LIMITS, WORKLOADS } from '../public/assets/engine-math.js';

const readJson = (relative) => JSON.parse(fs.readFileSync(new URL(relative, import.meta.url), 'utf8'));
const site = 'https://signaltechnews.com';
const pricing = readJson('../data/engine-pricing.json');
const monetization = readJson('../data/monetization.json');

function pageDom(t, { query = '', offers = monetization.affiliateStack } = {}) {
  const { main } = enginePageOptions({
    site,
    monetization: { ...monetization, affiliateStack: offers },
    pricing,
    subscribeHref: monetization.toolkit.subscribeUrl,
    checkoutHref: monetization.toolkit.checkoutUrl,
  });
  const dom = new JSDOM(main, { url: `https://preview.example/engine${query}` });
  t.after(() => dom.window.close());
  return dom;
}

function changeField(win, name, value, eventType = 'input') {
  const field = win.document.querySelector(`[name="${name}"]`);
  field.value = value;
  field.dispatchEvent(new win.Event(eventType, { bubbles: true }));
  return field;
}

function rows(doc) {
  return [...doc.querySelectorAll('#engineRows tr')];
}

test('engine HTML exposes inputs, checkout, methods, and original guides before the calculator loads', (t) => {
  const { window: { document: doc } } = pageDom(t);
  assert.equal(doc.querySelectorAll('h1').length, 1);
  assert.equal(doc.querySelector('h1').textContent, 'Signal Engine');
  assert.equal(doc.querySelectorAll('form select').length, 3);
  assert.deepEqual([...doc.querySelectorAll('[name="workload"] option')].map((option) => option.textContent),
    Object.values(WORKLOADS).map(({ label }) => label));
  assert.equal(doc.querySelector('fieldset').disabled, true);
  assert.equal(doc.getElementById('engineResults').hidden, true);
  assert.match(doc.getElementById('engineLoad').textContent, /Enable JavaScript/);
  const actions = [...doc.querySelectorAll('.engine-conversion a')];
  assert.deepEqual(actions.map((link) => link.getAttribute('href')), [monetization.toolkit.subscribeUrl, monetization.toolkit.checkoutUrl]);
  assert.match(actions[1].textContent, /\$29/);
  assert.deepEqual([...doc.querySelectorAll('.engine-insights a')].map((link) => link.pathname), [
    '/blog/inference-engine-decision-framework', '/blog/ai-accelerator-portability-checklist', '/blog/ai-api-rewrite-parity-checklist',
  ]);
  assert.equal(doc.querySelector('.engine-method time').dateTime, pricing.lastUpdated);
  assert.match(doc.querySelector('.engine-method').textContent, /reference estimates in USD for architectural planning/);
});

test('shared query restores controls and live edits update totals, recommendations, comparison, and URL', (t) => {
  const { window: win } = pageDom(t, { query: '?workload=rag&reqs=123&in=600&out=20&tier=small&privacy=cloud&utm_source=brief' });
  const doc = win.document;
  mountEngine(doc, pricing);
  assert.equal(doc.querySelector('fieldset').disabled, false);
  assert.equal(doc.getElementById('engineResults').hidden, false);
  assert.equal(doc.getElementById('engineLoad').hidden, true);
  assert.equal(doc.querySelector('[name="reqs"]').value, '123');
  assert.equal(doc.getElementById('engineTotalTokens').textContent, '2,287,800');
  assert.equal(doc.getElementById('engineStack').textContent, 'SGLang');
  assert.ok(rows(doc).some((row) => row.dataset.mode === 'hosted'));
  assert.ok(rows(doc).some((row) => row.dataset.mode === 'serverless'));
  assert.ok(rows(doc).some((row) => row.dataset.mode === 'dedicated'));
  assert.ok(doc.getElementById('engineChart').querySelector('#engineChartHosted'));
  assert.ok(doc.getElementById('engineChart').querySelector('#engineChartDedicated'));

  changeField(win, 'out', '0');
  assert.equal(doc.getElementById('engineOutputTokens').textContent, '0');
  assert.equal(doc.getElementById('engineTotalTokens').textContent, '2,214,000');
  assert.equal(new URL(win.location.href).searchParams.get('out'), '0');
  assert.equal(new URL(win.location.href).searchParams.get('utm_source'), 'brief');

  changeField(win, 'workload', 'coding', 'change');
  assert.equal(doc.querySelector('[name="in"]').value, String(WORKLOADS.coding.in));
  changeField(win, 'privacy', 'local');
  assert.ok(rows(doc).length > 0);
  assert.ok(rows(doc).every((row) => row.dataset.mode === 'local'));
  assert.equal(doc.getElementById('engineStack').textContent, 'llama.cpp');
  assert.equal(doc.getElementById('engineStackGuide').pathname, '/blog/local-vs-cloud-ai-coding-assistants');
  assert.equal(doc.getElementById('engineRisk').textContent, 'Low');
  assert.equal(doc.querySelector('#engineMeter meter').value, 1);

  changeField(win, 'tier', 'frontier');
  assert.equal(doc.getElementById('engineTable').hidden, true);
  assert.match(doc.getElementById('engineComparisonNote').textContent, /Select an open-weights model/);
  assert.equal(doc.getElementById('engineRisk').textContent, 'High');
});

test('slider and typed daily requests stay in sync without losing precise input', (t) => {
  const { window: win } = pageDom(t);
  const doc = win.document;
  mountEngine(doc, pricing);
  const slider = doc.getElementById('engineRequestsRange');
  slider.value = slider.max;
  slider.dispatchEvent(new win.Event('input', { bubbles: true }));
  assert.equal(doc.querySelector('[name="reqs"]').value, String(INPUT_LIMITS.reqs.max));
  assert.equal(new URL(win.location.href).searchParams.get('reqs'), String(INPUT_LIMITS.reqs.max));
  assert.equal(slider.getAttribute('aria-valuetext'), '100,000,000 requests per day');

  changeField(win, 'reqs', '417');
  assert.equal(slider.getAttribute('aria-valuetext'), '417 requests per day');
  assert.equal(doc.querySelector('[name="reqs"]').value, '417');
  assert.equal(new URL(win.location.href).searchParams.get('reqs'), '417');
  assert.equal(changeField(win, 'reqs', '', 'change').value, '417');
  assert.equal(changeField(win, 'reqs', '-8', 'change').value, String(INPUT_LIMITS.reqs.min));
});

test('comparison marks approved affiliate links and falls back to official provider links', (t) => {
  const { window: { document: doc } } = pageDom(t, {
    query: '?tier=large',
    offers: [
      { key: 'fireworks', affiliateUrl: 'https://partner.example/fireworks?via=signal' },
      { key: 'runpod', affiliateUrl: 'javascript:alert(1)' },
      { key: 'lambda', affiliateUrl: 'https://secret:password@example.com/' },
    ],
  });
  mountEngine(doc, pricing);
  const affiliate = doc.querySelector('#engineRows a[rel~="sponsored"]');
  assert.equal(affiliate.href, 'https://partner.example/fireworks?via=signal');
  assert.equal(affiliate.rel, 'sponsored noopener noreferrer');
  assert.equal(affiliate.textContent, 'Affiliate link');
  assert.equal(doc.getElementById('engineDisclosure').hidden, false);
  assert.match(doc.getElementById('engineDisclosure').textContent, /may earn a commission/);
  const official = [...doc.querySelectorAll('#engineRows a:not([rel~="sponsored"])')];
  assert.ok(official.some((link) => link.href === 'https://www.runpod.io/pricing'));
  assert.ok(official.some((link) => link.href === 'https://lambda.com/pricing'));
  assert.ok(official.every((link) => link.rel === 'noopener noreferrer' && link.protocol === 'https:'));
});

test('private mode presents quoted plans and break-even matches the modeled first request', (t) => {
  const { window: win } = pageDom(t);
  const doc = win.document;
  mountEngine(doc, pricing);
  const { breakEven } = calculateEngine(pricing);
  assert.ok(breakEven);
  const number = new Intl.NumberFormat('en-US');
  assert.equal(doc.getElementById('engineBreakEven').textContent,
    `${number.format(breakEven.dailyRequests)} requests/day · ${number.format(breakEven.monthlyTokens)} tokens/month`);
  assert.match(doc.getElementById('engineBreakEvenDetail').textContent, /another replica/);

  changeField(win, 'tier', 'large');
  changeField(win, 'privacy', 'private');
  const hosted = rows(doc).filter((row) => row.dataset.mode === 'hosted');
  assert.ok(hosted.length > 0);
  assert.ok(hosted.every((row) => row.lastElementChild.textContent === 'Quote required'));
  assert.match(doc.getElementById('engineComparisonNote').textContent, /private VPC or EU processing/);
  assert.match(doc.getElementById('engineBreakEvenDetail').textContent, /No matching hosted API has a reference price/);
});

test('share and markdown actions export the exact scenario using the canonical URL', async (t) => {
  const { window: win } = pageDom(t, { query: '?workload=rag&reqs=1200&in=990&out=30&tier=small&privacy=cloud&utm_campaign=signal-brief' });
  const doc = win.document;
  const writes = [];
  Object.defineProperty(win.navigator, 'clipboard', { value: { writeText: async (value) => writes.push(value) } });
  mountEngine(doc, pricing);
  const share = `${site}/engine?workload=rag&reqs=1200&in=990&out=30&tier=small&privacy=cloud`;
  doc.getElementById('engineCopyLink').click();
  await setImmediate();
  assert.equal(writes[0], share);
  assert.equal(doc.getElementById('engineCopyStatus').textContent, 'Scenario link copied.');
  assert.equal(doc.getElementById('engineCopyLink').textContent, 'Copy Scenario Link');
  assert.ok(doc.getElementById('engineChart').querySelectorAll('polyline').length >= 2, 'break-even chart renders both curves');
  assert.equal(doc.getElementById('engineChart').dataset.breakEven !== '', true, 'chart marks the break-even point');

  const downloads = [];
  win.URL.createObjectURL = (blob) => {
    downloads.push(blob);
    return 'blob:signal-engine';
  };
  win.URL.revokeObjectURL = () => {};
  const clicks = [];
  win.HTMLAnchorElement.prototype.click = function click() {
    clicks.push({ download: this.download, href: this.href });
  };
  doc.getElementById('engineCopyMarkdown').click();
  await setImmediate();
  assert.equal(clicks.length, 1);
  assert.match(clicks[0].download, /^signal-engine-workload-\d{4}-\d{2}-\d{2}\.md$/);
  assert.equal(clicks[0].href, 'blob:signal-engine');
  assert.equal(downloads.length, 1);
  const markdown = await new Promise((resolve, reject) => {
    const reader = new win.FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsText(downloads[0]);
  });
  assert.match(markdown, /## Signal Engine estimate/);
  assert.match(markdown, /\| Provider \| Deployment \| Est\. monthly spend \(USD\) \|/);
  assert.match(markdown, /\|.+ \| Hosted API \| \$\d/);
  assert.match(markdown, /\|.+ \| Dedicated GPU \| \$\d/);
  assert.ok(markdown.trimEnd().endsWith(`[Open this scenario in Signal Engine](${share})`));
  assert.equal(doc.getElementById('engineCopyStatus').textContent, 'Markdown breakdown downloaded.');

  const summary = doc.getElementById('engineReportSummary').value;
  assert.match(summary, /RAG/);
  assert.match(summary, /1,200 req\/day/);
  assert.match(summary, /break-even/);
  const reportForm = doc.getElementById('engineReportForm');
  assert.equal(reportForm.dataset.source, 'signal-engine');
  assert.equal(reportForm.getAttribute('action'), '/form/subscribe');
  assert.equal(reportForm.getAttribute('method'), 'post');
  assert.ok(reportForm.querySelector('input.signup-hp[name="website"][tabindex="-1"][autocomplete="off"][aria-hidden="true"]'),
    'engine report form has the hidden honeypot');
  assert.match(doc.getElementById('engineReportTitle').textContent, /GPU & Inference Selection Worksheet \(PDF\)/);
});

test('clipboard denial exposes selectable export text', async (t) => {
  const { window: win } = pageDom(t);
  const doc = win.document;
  Object.defineProperty(win.navigator, 'clipboard', { value: { writeText: async () => { throw new Error('Permission denied'); } } });
  mountEngine(doc, pricing);
  doc.getElementById('engineCopyLink').click();
  await setImmediate();
  const fallback = doc.getElementById('engineCopyFallback');
  assert.equal(fallback.hidden, false);
  assert.ok(fallback.value.startsWith(`${site}/engine?`));
  assert.equal(doc.activeElement, fallback);
  assert.equal(fallback.selectionEnd, fallback.value.length);
});

test('engine startup requests published pricing and handles an unavailable response', async (t) => {
  const { window: win } = pageDom(t);
  const doc = win.document;
  win.fetch = async (url, options) => {
    assert.equal(url, '/data/engine-pricing.json');
    assert.equal(options.cache, 'no-cache');
    return { ok: false };
  };
  await startEngine(doc);
  assert.equal(doc.getElementById('engineInputs').disabled, true);
  assert.match(doc.getElementById('engineLoad').textContent, /Reference prices are unavailable/);

  win.fetch = async () => ({ ok: true, json: async () => pricing });
  await startEngine(doc);
  assert.equal(doc.getElementById('engineLoad').hidden, true);
  assert.equal(doc.getElementById('engineInputs').disabled, false);
});
