import {
  INPUT_LIMITS, PRIVACY, TIERS, WORKLOADS, calculateEngine, parseEngineQuery, serializeEngineQuery, validatePricingConfig,
} from './engine-math.js';

const MODES = { hosted: 'Hosted API', serverless: 'Serverless GPU', dedicated: 'Dedicated GPU', local: 'Self-hosted' };
const NO_BREAK_EVEN = {
  empty: 'Enter a positive token volume to compare costs.',
  'no-hosted': 'No matching hosted API has a reference price for this comparison.',
  'no-dedicated': 'No matching dedicated GPU rental has a reference price for this comparison.',
  'no-crossing': 'Eligible dedicated rentals reach their estimated capacity before their cost drops below the lowest-priced API.',
};
const NUMBER = new Intl.NumberFormat('en-US');
const USD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const RATE = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 });
const REQUEST_MIN = Math.log10(INPUT_LIMITS.reqs.min);
const REQUEST_MAX = Math.log10(INPUT_LIMITS.reqs.max);

function dollars(value) {
  if (value === null) return 'Quote required';
  return value > 0 && value < 0.01 ? '<$0.01' : USD.format(value);
}

function requestPosition(requests, scale) {
  return Math.round((Math.log10(requests) - REQUEST_MIN) * scale / (REQUEST_MAX - REQUEST_MIN));
}

function requestCount(position, scale) {
  return Math.round(10 ** (REQUEST_MIN + position * (REQUEST_MAX - REQUEST_MIN) / scale));
}

function recommendation({ workload, tier, privacy }) {
  if (tier === 'frontier') {
    if (privacy === 'local') return {
      stack: 'Evaluate an open-weights model',
      detail: 'Select an open-weights tier to estimate a local runtime. This frontier tier represents managed model APIs.',
      risk: 3,
      riskDetail: 'Porting a frontier workload to local hardware usually requires a model and API behavior change.',
    };
    return {
      stack: 'Hosted API with an adapter',
      detail: 'Keep streaming events, tool calls and response validation behind a small adapter. Test a second provider against the same fixtures.',
      risk: 3,
      riskDetail: 'Frontier weights, tool calls and structured output behavior tie the workload to its provider.',
    };
  }
  if (privacy === 'local' && tier === 'small') return {
    stack: 'llama.cpp',
    detail: 'Benchmark a quantized model on the hardware that will run it. Record memory use, generation speed and output quality.',
    risk: 1,
    riskDetail: 'Keep the original checkpoint, quantization recipe and a portable API contract to make runtime changes easier.',
    codingGuide: workload === 'coding',
  };
  if (workload === 'rag') return {
    stack: 'SGLang',
    detail: 'Test shared prefixes, cold requests and structured outputs at realistic concurrency.',
    risk: 2,
    riskDetail: 'Open weights can move between runtimes. Retest prefix caching, kernels and response formats on the next stack.',
  };
  if (workload === 'batch' && tier === 'large' && privacy !== 'local') return {
    stack: 'TensorRT-LLM',
    detail: 'Benchmark tuned NVIDIA kernels against a vLLM baseline that meets the same extraction quality targets.',
    risk: 3,
    riskDetail: 'GPU-specific kernels and build settings increase the work of moving to another accelerator.',
  };
  return {
    stack: 'vLLM',
    detail: 'Start with an OpenAI-compatible endpoint. Measure latency and throughput at your actual prompt lengths and request concurrency.',
    risk: 2,
    riskDetail: 'Open weights and a shared API surface reduce switching work. Recheck precision, templates and accelerator support.',
  };
}

function providerCell(doc, offer, affiliates) {
  const cell = doc.createElement('th');
  cell.scope = 'row';
  const name = doc.createElement('strong');
  name.textContent = offer.provider;
  const model = doc.createElement('small');
  model.className = 'engine-detail';
  model.textContent = `${offer.model} · ${MODES[offer.mode]}`;
  cell.append(name, model);
  const affiliate = Object.hasOwn(affiliates, offer.monetizationKey) && affiliates[offer.monetizationKey];
  if (affiliate || offer.officialUrl) {
    const link = doc.createElement('a');
    link.href = affiliate || offer.officialUrl;
    link.target = '_blank';
    link.rel = affiliate ? 'sponsored noopener noreferrer' : 'noopener noreferrer';
    link.textContent = affiliate ? 'Affiliate link' : 'Provider site';
    link.setAttribute('aria-label', `${offer.provider} ${link.textContent.toLowerCase()}`);
    cell.append(link);
  }
  return cell;
}

function benchmarkCell(doc, offer) {
  const cell = doc.createElement('td');
  cell.textContent = offer.mode === 'hosted'
    ? `${offer.ttft} · ${offer.throughput} throughput`
    : `${NUMBER.format(offer.prefillTokensPerSecond)} prefill · ${NUMBER.format(offer.outputTokensPerSecond)} output tok/s per replica`;
  const privacy = doc.createElement('small');
  privacy.className = 'engine-detail';
  const capabilities = [offer.privateVpc && 'private VPC', offer.euRegion && 'EU region'].filter(Boolean).join(' · ');
  privacy.textContent = offer.mode === 'local' ? 'Your hardware' : capabilities || 'Standard cloud';
  cell.append(privacy);
  if (offer.privacyNote) {
    const note = doc.createElement('details');
    note.className = 'engine-detail';
    const label = doc.createElement('summary');
    label.textContent = 'Plan details';
    note.append(label, offer.privacyNote);
    cell.append(note);
  }
  return cell;
}

function priceCell(doc, offer) {
  const cell = doc.createElement('td');
  const estimate = doc.createElement('strong');
  estimate.textContent = dollars(offer.monthlyCost);
  cell.append(estimate);
  if (offer.monthlyCost === null) return cell;

  const rate = doc.createElement('small');
  rate.className = 'engine-detail';
  rate.textContent = offer.mode === 'hosted'
    ? `${RATE.format(offer.inputPerMillion)} in · ${RATE.format(offer.outputPerMillion)} out per 1M tokens`
    : `${RATE.format(offer.hourlyRate)}/GPU-hour`;
  cell.append(rate);
  if (offer.replicas !== undefined) {
    const replicas = doc.createElement('small');
    replicas.className = 'engine-detail';
    replicas.textContent = `${NUMBER.format(offer.gpus)} ${offer.gpus === 1 ? 'GPU' : 'GPUs'} · ${NUMBER.format(offer.replicas)} ${offer.replicas === 1 ? 'replica' : 'replicas'}`;
    cell.append(replicas);
  }
  return cell;
}

function comparisonRows(doc, result, affiliates) {
  return [...result.hosted, ...result.gpu].map((offer) => {
    const row = doc.createElement('tr');
    row.dataset.mode = offer.mode;
    row.append(providerCell(doc, offer, affiliates), benchmarkCell(doc, offer), priceCell(doc, offer));
    return row;
  });
}

function breakEvenText(result) {
  const point = result.breakEven;
  if (!point) return 'No break-even threshold in this scenario';
  return `${NUMBER.format(point.dailyRequests)} requests/day · ${NUMBER.format(point.monthlyTokens)} tokens/month`;
}

function breakEvenDetail(result) {
  const point = result.breakEven;
  if (!point) return NO_BREAK_EVEN[result.breakEvenUnavailable];
  return `${point.dedicated.provider} ${point.dedicated.model} first costs less than ${point.hosted.provider} ${point.hosted.model} at this volume. Dedicated cost can jump when another replica is needed.`;
}

function comparisonNote(result) {
  if (result.inputs.privacy === 'local' && result.inputs.tier === 'frontier') {
    return 'Select an open-weights model tier to estimate self-hosting.';
  }
  if (result.inputs.privacy === 'private') {
    return 'Includes plans advertising private VPC or EU processing. Verify that the exact plan, model, contract and region meet your requirements. Hosted latency refers to time to first token.';
  }
  if (result.inputs.privacy === 'local') return 'Local GPU costs use the hourly hardware and energy assumption.';
  return 'USD estimates for matching offers. Hosted latency refers to time to first token.';
}

function markdownCell(value) {
  return value.replaceAll('\\', '\\\\').replaceAll('|', '\\|').replace(/\r?\n/g, ' ');
}

function markdownSummary(result, link) {
  const { inputs, monthlyTotalTokens, monthlyInputTokens, monthlyOutputTokens } = result;
  const rows = [...result.hosted, ...result.gpu].map((offer) =>
    `| ${markdownCell(`${offer.provider} ${offer.model}`)} | ${MODES[offer.mode]} | ${dollars(offer.monthlyCost)} |`,
  );
  return [
    '## Signal Engine estimate',
    '',
    `${WORKLOADS[inputs.workload].label} · ${TIERS[inputs.tier]} · ${PRIVACY[inputs.privacy]}`,
    `${NUMBER.format(inputs.reqs)} requests/day · ${NUMBER.format(inputs.in)} input and ${NUMBER.format(inputs.out)} output tokens per request`,
    `${NUMBER.format(monthlyTotalTokens)} tokens/month (${NUMBER.format(monthlyInputTokens)} input, ${NUMBER.format(monthlyOutputTokens)} output)`,
    '',
    '| Provider | Deployment | Est. monthly spend (USD) |',
    '| --- | --- | ---: |',
    ...(rows.length ? rows : ['| No matching offers | — | — |']),
    '',
    `**Dedicated GPU break-even** · ${breakEvenText(result)}`,
    `${breakEvenDetail(result)}`,
    '',
    `[Open this scenario in Signal Engine](${link})`,
  ].join('\n');
}

export function mountEngine(doc, config) {
  validatePricingConfig(config);
  const win = doc.defaultView;
  const root = doc.querySelector('[data-signal-engine]');
  const byId = (id) => doc.getElementById(id);
  const form = root.querySelector('form');
  const range = byId('engineRequestsRange');
  const scale = Number(range.max);
  const table = byId('engineTable');
  const results = byId('engineResults');
  const fallback = byId('engineCopyFallback');
  const status = byId('engineCopyStatus');
  const stackGuide = byId('engineStackGuide');
  const affiliates = JSON.parse(byId('engineAffiliates').textContent);
  const setText = (id, value) => { byId(id).textContent = value; };
  let result;

  function writeControls(inputs) {
    for (const [key, value] of Object.entries(inputs)) form.elements.namedItem(key).value = value;
  }

  function render(inputs) {
    result = calculateEngine(config, inputs);
    range.value = requestPosition(result.inputs.reqs, scale);
    range.setAttribute('aria-valuetext', `${NUMBER.format(result.inputs.reqs)} requests per day`);

    setText('engineTotalTokens', NUMBER.format(result.monthlyTotalTokens));
    setText('engineInputTokens', NUMBER.format(result.monthlyInputTokens));
    setText('engineOutputTokens', NUMBER.format(result.monthlyOutputTokens));
    setText('engineBreakEven', breakEvenText(result));
    setText('engineBreakEvenDetail', breakEvenDetail(result));
    const rows = comparisonRows(doc, result, affiliates);
    byId('engineRows').replaceChildren(...rows);
    table.hidden = rows.length === 0;
    byId('engineDisclosure').hidden = !table.querySelector('a');
    setText('engineComparisonNote', rows.length ? comparisonNote(result) : `No matching offers. ${comparisonNote(result)}`);

    const stack = recommendation(result.inputs);
    setText('engineStack', stack.stack);
    setText('engineStackDetail', stack.detail);
    stackGuide.href = stack.codingGuide ? '/blog/local-vs-cloud-ai-coding-assistants' : '/blog/inference-engine-decision-framework';
    stackGuide.textContent = stack.codingGuide ? 'Local vs cloud AI coding assistants →' : 'Inference engine decision framework →';
    const meter = byId('engineMeter');
    meter.querySelector('meter').value = stack.risk;
    setText('engineRisk', ['Low', 'Moderate', 'High'][stack.risk - 1]);
    setText('engineRiskDetail', stack.riskDetail);
    meter.hidden = false;

    fallback.hidden = true;
    status.textContent = '';
    const url = new URL(win.location.href);
    for (const [key, value] of new URLSearchParams(serializeEngineQuery(result.inputs))) url.searchParams.set(key, value);
    if (url.href !== win.location.href) win.history.replaceState(win.history.state, '', url.href);
  }

  function updateFromUrl() {
    const inputs = parseEngineQuery(win.location.search);
    writeControls(inputs);
    render(inputs);
  }

  function applyInput(event) {
    const field = event.target;
    if (field === range) {
      render({ ...result.inputs, reqs: requestCount(range.valueAsNumber, scale) });
      form.elements.namedItem('reqs').value = result.inputs.reqs;
      return;
    }
    if (!Object.hasOwn(result.inputs, field.name)) return;
    if (field.name === 'workload' && field.value !== result.inputs.workload) {
      const { reqs, in: inputTokens, out: outputTokens } = WORKLOADS[field.value];
      render({ ...result.inputs, workload: field.value, reqs, in: inputTokens, out: outputTokens });
      writeControls(result.inputs);
      return;
    }
    const value = field.type === 'number' ? field.valueAsNumber : field.value;
    if (field.type !== 'number' || Number.isInteger(value)) {
      if (value !== result.inputs[field.name]) render({ ...result.inputs, [field.name]: value });
    }
    if (event.type === 'change') field.value = result.inputs[field.name];
  }

  async function copy(format) {
    const link = `${root.dataset.engineUrl}?${serializeEngineQuery(result.inputs)}`;
    const text = format === 'markdown' ? markdownSummary(result, link) : link;
    try {
      await win.navigator.clipboard.writeText(text);
      fallback.hidden = true;
      status.textContent = format === 'markdown' ? 'Markdown summary copied.' : 'Share link copied.';
    } catch {
      fallback.value = text;
      fallback.hidden = false;
      fallback.focus();
      fallback.select();
      status.textContent = 'Select and copy the text below.';
    }
  }

  updateFromUrl();
  form.addEventListener('submit', (event) => event.preventDefault());
  form.addEventListener('input', applyInput);
  form.addEventListener('change', applyInput);
  win.addEventListener('popstate', updateFromUrl);
  byId('engineCopyLink').addEventListener('click', () => copy('link'));
  byId('engineCopyMarkdown').addEventListener('click', () => copy('markdown'));
  byId('engineInputs').disabled = false;
  byId('engineLoad').hidden = true;
  results.hidden = false;
}

export async function startEngine(doc) {
  const status = doc.getElementById('engineLoad');
  status.textContent = 'Loading reference prices…';
  try {
    const response = await doc.defaultView.fetch('/data/engine-pricing.json', { cache: 'no-cache' });
    if (!response.ok) throw new Error('Pricing response unavailable');
    mountEngine(doc, await response.json());
  } catch {
    status.textContent = 'Reference prices are unavailable. Reload the page to try again.';
  }
}

if (typeof document !== 'undefined' && document.querySelector('[data-signal-engine]')) startEngine(document);
