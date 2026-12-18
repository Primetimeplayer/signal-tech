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

const SVG_NS = 'http://www.w3.org/2000/svg';
const AXIS_USD = (value) => value >= 1e6 ? `$${Math.round(value / 1e6)}M` : value >= 1e3 ? `$${Math.round(value / 1e3)}k` : `$${Math.round(value)}`;
const AXIS_REQ = (value) => value >= 1e6 ? `${Math.round(value / 1e6)}M` : value >= 1e3 ? `${Math.round(value / 1e3)}k` : `${Math.round(value)}`;

function svgEl(doc, name, attrs = {}, text) {
  const node = doc.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  if (text !== undefined) node.textContent = text;
  return node;
}

function chartModel(config, result) {
  const { daysPerMonth } = config.assumptions;
  const hosted = result.breakEven?.hosted || result.hosted.find((row) => row.monthlyCost !== null);
  const dedicated = result.gpu.find((row) => row.mode === 'dedicated' && row.monthlyCost !== null) || result.breakEven?.dedicated;
  if (!hosted || !dedicated || !result.monthlyTotalTokens) return { hosted, dedicated, series: null, xMin: 1, xMax: 10 };
  const anchor = result.breakEven?.dailyRequests || result.inputs.reqs || 1000;
  const xMin = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, anchor / 100))));
  const xMax = Math.min(INPUT_LIMITS.reqs.max, 10 ** Math.min(8, Math.ceil(Math.log10(Math.max(10, anchor * 20)))));
  const hostedAt = (reqs) => reqs * daysPerMonth * hosted.costPerRequest;
  const replicasAt = (reqs) => Math.ceil(reqs / dedicated.capacityPerReplicaPerDay);
  const dedicatedAt = (reqs) => replicasAt(reqs) * dedicated.monthlyReplicaCost;
  const steps = [];
  const maxReplicas = Math.max(1, replicasAt(xMax));
  const cap = dedicated.capacityPerReplicaPerDay;
  for (let k = 1; k <= maxReplicas && steps.length < 400; k += 1) {
    const start = Math.max(xMin, (k - 1) * cap);
    const end = Math.min(xMax, k * cap);
    if (end <= xMin || start >= xMax) continue;
    steps.push({ reqs: Math.max(start, xMin), replicas: k }, { reqs: Math.max(end, xMin), replicas: k });
  }
  if (!steps.length) steps.push({ reqs: xMin, replicas: 1 }, { reqs: xMax, replicas: 1 });
  const values = [hostedAt(xMin), hostedAt(xMax), dedicatedAt(xMin), dedicatedAt(xMax)].filter((v) => v > 0);
  const yMin = 10 ** Math.floor(Math.log10(Math.min(...values) * 0.8));
  const yMax = 10 ** Math.ceil(Math.log10(Math.max(...values) * 1.1));
  return { hosted, dedicated, series: { hostedAt, dedicatedAt, replicasAt, steps, xMin, xMax, yMin, yMax }, xMin, xMax };
}

export function renderChart(doc, config, result) {
  const svg = doc.getElementById('engineChart');
  if (!svg) return;
  const width = 640;
  const height = 300;
  const pad = { left: 62, right: 18, top: 18, bottom: 42 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const model = chartModel(config, result);
  const { series } = model;
  svg.replaceChildren();
  if (!series) {
    svg.append(svgEl(doc, 'text', { x: width / 2, y: height / 2, 'text-anchor': 'middle', fill: 'currentColor', 'font-size': 14 },
      'No eligible hosted and dedicated offers to plot for this scenario.'));
    svg.dataset.breakEven = '';
    svg.setAttribute('aria-label', 'No break-even curve is available for this scenario.');
    return;
  }
  const { hosted, dedicated, series: { hostedAt, dedicatedAt, steps, xMin, xMax, yMin, yMax } } = model;
  const xPix = (reqs) => pad.left + (Math.log10(reqs) - Math.log10(xMin)) / (Math.log10(xMax) - Math.log10(xMin)) * plotW;
  const yPix = (cost) => pad.top + plotH - (Math.log10(cost) - Math.log10(yMin)) / (Math.log10(yMax) - Math.log10(yMin)) * plotH;
  const grid = svgEl(doc, 'g', { 'aria-hidden': 'true' });
  for (let value = yMin; value <= yMax * 1.0001; value *= 10) {
    const y = yPix(value);
    grid.append(svgEl(doc, 'line', { x1: pad.left, x2: width - pad.right, y1: y, y2: y, stroke: 'currentColor', 'stroke-opacity': 0.14, 'stroke-width': 1 }));
    grid.append(svgEl(doc, 'text', { x: pad.left - 8, y: y + 4, 'text-anchor': 'end', fill: 'currentColor', 'fill-opacity': 0.68, 'font-size': 11 }, AXIS_USD(value)));
  }
  for (let value = xMin; value <= xMax * 1.0001; value *= 10) {
    const x = xPix(value);
    grid.append(svgEl(doc, 'line', { x1: x, x2: x, y1: pad.top, y2: pad.top + plotH, stroke: 'currentColor', 'stroke-opacity': 0.1, 'stroke-width': 1 }));
    grid.append(svgEl(doc, 'text', { x, y: height - pad.bottom + 17, 'text-anchor': 'middle', fill: 'currentColor', 'fill-opacity': 0.68, 'font-size': 11 }, AXIS_REQ(value)));
  }
  grid.append(svgEl(doc, 'text', { x: pad.left + plotW / 2, y: height - 6, 'text-anchor': 'middle', fill: 'currentColor', 'fill-opacity': 0.72, 'font-size': 11 }, 'Daily requests (log scale)'));
  grid.append(svgEl(doc, 'text', { x: 12, y: pad.top + plotH / 2, 'text-anchor': 'middle', fill: 'currentColor', 'fill-opacity': 0.72, 'font-size': 11, transform: `rotate(-90 12 ${pad.top + plotH / 2})` }, 'Monthly cost (USD, log)'));
  svg.append(grid);

  const hostedPoints = [xMin, xMax].map((reqs) => `${xPix(reqs).toFixed(1)},${yPix(Math.max(hostedAt(reqs), yMin)).toFixed(1)}`).join(' ');
  svg.append(svgEl(doc, 'polyline', { id: 'engineChartHosted', points: hostedPoints, fill: 'none', stroke: '#3b82f6', 'stroke-width': 2.5, 'stroke-linecap': 'round' }));
  const dedicatedPoints = steps.map(({ reqs, replicas }) =>
    `${xPix(Math.min(Math.max(reqs, xMin), xMax)).toFixed(1)},${yPix(Math.max(replicas * dedicated.monthlyReplicaCost, yMin)).toFixed(1)}`,
  ).join(' ');
  svg.append(svgEl(doc, 'polyline', { id: 'engineChartDedicated', points: dedicatedPoints, fill: 'none', stroke: '#f59e0b', 'stroke-width': 2.5, 'stroke-linejoin': 'round' }));

  const point = result.breakEven;
  if (point && point.dailyRequests >= xMin && point.dailyRequests <= xMax) {
    const bx = xPix(point.dailyRequests);
    const by = yPix(point.dedicatedMonthlyCost);
    svg.append(svgEl(doc, 'line', { x1: bx, x2: bx, y1: pad.top, y2: pad.top + plotH, stroke: '#22c55e', 'stroke-width': 1.5, 'stroke-dasharray': '5 4' }));
    svg.append(svgEl(doc, 'circle', { id: 'engineChartBreakEven', cx: bx, cy: by, r: 5, fill: '#22c55e', stroke: '#ffffff', 'stroke-width': 2 }));
    svg.append(svgEl(doc, 'text', {
      x: Math.min(Math.max(bx, pad.left + 60), width - pad.right - 70),
      y: Math.max(by - 10, pad.top + 12),
      'text-anchor': 'middle', fill: '#22c55e', 'font-size': 11, 'font-weight': 700,
    }, `Break-even ${NUMBER.format(point.dailyRequests)}/day`));
    svg.dataset.breakEven = String(point.dailyRequests);
    svg.setAttribute('aria-label', `Monthly cost curve. Hosted API ${hosted.provider} ${hosted.model} crosses dedicated GPU ${dedicated.provider} ${dedicated.model} at ${NUMBER.format(point.dailyRequests)} requests per day.`);
  } else {
    svg.dataset.breakEven = '';
    svg.setAttribute('aria-label', `Monthly cost curve comparing hosted API ${hosted.provider} and dedicated GPU ${dedicated.provider}. No break-even inside the plotted range.`);
  }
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
  const reportForm = byId('engineReportForm');
  const reportSummary = byId('engineReportSummary');
  let result;
  let lastLink = `${root.dataset.engineUrl}`;

  function scenarioLink(inputs) {
    return `${root.dataset.engineUrl}?${serializeEngineQuery(inputs)}`;
  }

  function downloadMarkdown() {
    if (!result || !win.URL || typeof win.URL.createObjectURL !== 'function') return false;
    const text = markdownSummary(result, lastLink);
    const blob = new win.Blob([text + '\n'], { type: 'text/markdown;charset=utf-8' });
    const url = win.URL.createObjectURL(blob);
    const link = doc.createElement('a');
    link.href = url;
    link.download = `signal-engine-workload-${new Date().toISOString().slice(0, 10)}.md`;
    link.hidden = true;
    doc.body.append(link);
    link.click();
    link.remove();
    win.setTimeout(() => win.URL.revokeObjectURL(url), 1000);
    return true;
  }

  if (reportForm) {
    reportForm.addEventListener('signal:signup', () => { downloadMarkdown(); });
  }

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

    renderChart(doc, config, result);
    lastLink = scenarioLink(result.inputs);
    if (reportSummary) {
      const point = result.breakEven;
      reportSummary.value = [
        WORKLOADS[result.inputs.workload].label,
        `${TIERS[result.inputs.tier]}`,
        `${PRIVACY[result.inputs.privacy]}`,
        `${NUMBER.format(result.inputs.reqs)} req/day`,
        `${NUMBER.format(result.inputs.in)} in / ${NUMBER.format(result.inputs.out)} out tokens`,
        `${NUMBER.format(result.monthlyTotalTokens)} tokens/month`,
        point ? `break-even ${NUMBER.format(point.dailyRequests)} req/day` : 'no break-even in range',
      ].join(' | ').slice(0, 250);
    }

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
    const link = scenarioLink(result.inputs);
    const text = format === 'markdown' ? markdownSummary(result, link) : link;
    try {
      await win.navigator.clipboard.writeText(text);
      fallback.hidden = true;
      status.textContent = format === 'markdown' ? 'Markdown breakdown copied.' : 'Scenario link copied.';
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
  byId('engineCopyMarkdown').addEventListener('click', () => {
    if (downloadMarkdown()) {
      fallback.hidden = true;
      status.textContent = 'Markdown breakdown downloaded.';
    } else {
      copy('markdown');
    }
  });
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
