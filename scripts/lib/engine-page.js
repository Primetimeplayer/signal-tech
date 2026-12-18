import { DEFAULT_INPUTS, INPUT_LIMITS, PRIVACY, TIERS, WORKLOADS } from '../../public/assets/engine-math.js';

const INFERENCE_GUIDE = '/blog/inference-engine-decision-framework';
const PORTABILITY_GUIDE = '/blog/ai-accelerator-portability-checklist';
const REWRITE_GUIDE = '/blog/ai-api-rewrite-parity-checklist';

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

function selectOptions(choices, selected) {
  return Object.entries(choices).map(([key, choice]) =>
    `<option value="${escapeHtml(key)}"${selected === key ? ' selected' : ''}>${escapeHtml(choice.label ?? choice)}</option>`,
  ).join('');
}

function numericInput(key, label) {
  return `<input name="${key}" type="number" min="${INPUT_LIMITS[key].min}" max="${INPUT_LIMITS[key].max}" step="1" inputmode="numeric" value="${DEFAULT_INPUTS[key]}" aria-label="${label}">`;
}

function affiliateLinks(entries) {
  return Object.fromEntries(entries.flatMap(({ key, affiliateUrl }) => {
    if (!key || !affiliateUrl) return [];
    try {
      const url = new URL(affiliateUrl);
      if (url.protocol === 'https:' && !url.username && !url.password) return [[key, url.href]];
    } catch {}
    return [];
  }));
}

function priceSources(pricing) {
  const sources = [...pricing.hostedApis, ...pricing.gpuRentals].flatMap((offer) => offer.sources);
  return [...new Map(sources.filter(Boolean).map((source) => [source.url, source])).values()]
    .map(({ label, url }) => `<li><a href="${escapeHtml(url)}" rel="noopener noreferrer" target="_blank">${escapeHtml(label)}</a></li>`)
    .join('');
}

export function enginePageOptions({ site, monetization, pricing, subscribeHref, checkoutHref }) {
  const url = `${site}/engine`;
  const title = 'Signal Engine — AI Inference & GPU Break-Even Calculator — Friday Signal Briefing · Signal Tech';
  const description = 'Compare monthly hosted AI inference and GPU rental costs, calculate dedicated GPU break-even, and choose a stack for your workload.';
  const affiliateJson = JSON.stringify(affiliateLinks(monetization.affiliateStack)).replaceAll('<', '\\u003c');
  const assumptions = pricing.assumptions;
  const main = `    <div data-signal-engine data-engine-url="${escapeHtml(url)}">
      <header class="page-head">
        <h1 class="page-title">Signal Engine</h1>
        <p class="page-sub">Estimate the monthly cost of hosted AI inference and find when dedicated GPUs cost less for your workload.</p>
      </header>

      <div class="engine-workspace">
        <form class="engine-controls engine-panel" aria-labelledby="engineWorkloadTitle">
          <h2 class="engine-heading" id="engineWorkloadTitle">Your workload</h2>
          <fieldset class="engine-inputs" id="engineInputs" aria-labelledby="engineWorkloadTitle" disabled>
            <label class="engine-field">
              Workload type
              <select name="workload">${selectOptions(WORKLOADS, DEFAULT_INPUTS.workload)}</select>
            </label>
            <div>
              <label class="engine-field">
                Daily requests
                ${numericInput('reqs', 'Daily requests')}
              </label>
              <input class="engine-slider" id="engineRequestsRange" type="range" min="0" max="1000" step="1" aria-label="Daily requests slider" aria-describedby="engineRangeHelp">
              <small class="engine-muted" id="engineRangeHelp">The slider uses a logarithmic scale. Enter an exact count above.</small>
            </div>
            <div class="engine-token-fields">
              <label class="engine-field">Avg input tokens ${numericInput('in', 'Average input tokens')}</label>
              <label class="engine-field">Avg output tokens ${numericInput('out', 'Average output tokens')}</label>
            </div>
            <label class="engine-field">
              Model tier
              <select name="tier">${selectOptions(TIERS, DEFAULT_INPUTS.tier)}</select>
            </label>
            <label class="engine-field">
              Deployment constraint
              <select name="privacy">${selectOptions(PRIVACY, DEFAULT_INPUTS.privacy)}</select>
            </label>
          </fieldset>
        </form>

        <div class="engine-view">
          <p class="engine-load" id="engineLoad" role="status">Enable JavaScript to calculate estimates and export your comparison.</p>
          <div class="engine-results" id="engineResults" hidden>
            <dl class="engine-totals" aria-live="polite" aria-atomic="true">
              <div><dt>Monthly tokens</dt><dd id="engineTotalTokens"></dd></div>
              <div><dt>Input tokens</dt><dd id="engineInputTokens"></dd></div>
              <div><dt>Output tokens</dt><dd id="engineOutputTokens"></dd></div>
            </dl>
            <section class="engine-panel engine-break-even" aria-labelledby="engineBreakEvenTitle">
              <h2 class="engine-heading" id="engineBreakEvenTitle">Dedicated GPU break-even</h2>
              <p><strong id="engineBreakEven"></strong></p>
              <p class="engine-muted" id="engineBreakEvenDetail"></p>
            </section>
            <figure class="engine-chart-card" aria-labelledby="engineChartTitle">
              <figcaption id="engineChartTitle">Break-even cost curve: hosted API vs. dedicated GPU (monthly USD, log scales)</figcaption>
              <svg id="engineChart" viewBox="0 0 640 300" role="img" aria-label="Monthly hosted API and dedicated GPU cost curves as daily request volume changes" preserveAspectRatio="xMidYMid meet"></svg>
              <ul class="engine-chart-legend">
                <li><span style="background:#3b82f6"></span>Hosted API</li>
                <li><span style="background:#f59e0b"></span>Dedicated GPU (whole replicas)</li>
                <li><span style="background:#22c55e"></span>Break-even point</li>
              </ul>
            </figure>
            <section class="engine-panel engine-comparison" aria-labelledby="engineComparisonTitle">
              <h2 class="engine-heading" id="engineComparisonTitle">Estimated monthly spend</h2>
              <p class="engine-muted" id="engineComparisonNote"></p>
              <table class="engine-table" id="engineTable" aria-labelledby="engineComparisonTitle">
                <thead><tr><th scope="col">Provider</th><th scope="col">Performance and privacy</th><th scope="col">Monthly estimate</th></tr></thead>
                <tbody id="engineRows"></tbody>
              </table>
              <p class="engine-muted" id="engineDisclosure">Signal Tech may earn a commission through links marked Affiliate link. Rates and comparisons are independent of these relationships.</p>
            </section>
            <section class="engine-report" id="engineReport" aria-labelledby="engineReportTitle">
              <div>
                <p class="engine-report-kicker">Free workload report</p>
                <h2 id="engineReportTitle">Email me this workload breakdown + the GPU &amp; Inference Selection Worksheet (PDF)</h2>
                <p>We send the worksheet PDF to your inbox. The exact Markdown breakdown for this scenario downloads in your browser as soon as you submit.</p>
              </div>
              <div>
                <form class="signup-form" id="engineReportForm" data-signup-form data-source="signal-engine" data-campaign="engine_report" data-loading-label="Sending…" data-success-message="Report downloaded. Check your inbox for the GPU &amp; Inference Selection Worksheet (PDF)." action="/form/subscribe" method="post" novalidate>
                  <div class="signup-field">
                    <input type="email" name="email" autocomplete="email" inputmode="email" placeholder="you@company.com" aria-label="Work email" required>
                  </div>
                  <input class="signup-hp" type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
                  <input type="hidden" name="utm_source" value="signal-engine">
                  <input type="hidden" name="utm_medium" value="engine_report">
                  <input type="hidden" name="utm_campaign" value="engine_report">
                  <input type="hidden" name="utm_content" id="engineReportSummary" value="">
                  <button type="submit">Email report + worksheet</button>
                  <p class="signup-status" role="status" aria-live="polite"></p>
                </form>
                <p class="engine-report-note">The calculator stays 100% free with no paywall. The worksheet PDF is free with the Friday Signal Briefing.</p>
              </div>
            </section>
            <div class="page-actions">
              <button class="page-btn" id="engineCopyLink" type="button">Copy Scenario Link</button>
              <button class="page-btn" id="engineCopyMarkdown" type="button">Download Markdown Breakdown</button>
              <span class="page-status" id="engineCopyStatus" role="status"></span>
            </div>
            <textarea class="engine-copy-fallback" id="engineCopyFallback" aria-label="Text to copy" rows="6" readonly hidden></textarea>
          </div>
        </div>
      </div>

      <section class="engine-panel engine-conversion" aria-labelledby="engineToolkitTitle">
        <h2 class="engine-heading" id="engineToolkitTitle">AI Engineering Decision Checklists</h2>
        <p>Get the free checklists with the Friday Signal Briefing. The ${escapeHtml(monetization.toolkit.price)} AI Engineering Decision Pack adds architecture templates, benchmark worksheets and a GPU/TPU portability audit.</p>
        <div class="page-actions">
          <a class="page-btn page-btn-primary" href="${escapeHtml(subscribeHref)}">Get the free checklists</a>
          <a class="page-btn" href="${escapeHtml(checkoutHref)}">${escapeHtml(monetization.toolkit.price)} Decision Pack</a>
        </div>
      </section>

      <div class="engine-insights">
        <section class="engine-panel engine-stack" aria-labelledby="engineStackTitle">
          <h2 class="engine-heading" id="engineStackTitle">Recommended inference stack</h2>
          <p><strong id="engineStack">Choose an inference runtime</strong></p>
          <p class="engine-muted" id="engineStackDetail">Use the decision framework to compare runtime options against your workload's latency and correctness targets.</p>
          <a id="engineStackGuide" href="${INFERENCE_GUIDE}">Inference engine decision framework &rarr;</a>
        </section>
        <section class="engine-panel engine-risk" aria-labelledby="engineRiskTitle">
          <h2 class="engine-heading" id="engineRiskTitle">Portability and lock-in risk</h2>
          <div class="engine-meter" id="engineMeter" hidden>
            <meter min="0" max="3" low="1.5" high="2.5" optimum="0" value="0" aria-labelledby="engineRiskTitle"></meter>
            <strong id="engineRisk"></strong>
          </div>
          <p class="engine-muted" id="engineRiskDetail">Evaluate how much work it takes to switch model APIs and accelerators before committing to a stack.</p>
          <ul>
            <li><a href="${PORTABILITY_GUIDE}">GPU and TPU portability checklist &rarr;</a></li>
            <li><a href="${REWRITE_GUIDE}">AI API rewrite verification &rarr;</a></li>
          </ul>
        </section>
      </div>

      <details class="engine-method">
        <summary>Estimation method and sources</summary>
        <p>${escapeHtml(pricing.disclaimer)}</p>
        <p>Reference figures updated <time datetime="${escapeHtml(pricing.lastUpdated)}">${escapeHtml(pricing.lastUpdated)}</time>.</p>
        <ul>
          <li>Monthly volumes assume ${assumptions.daysPerMonth} days. API spend multiplies input and output tokens by their respective uncached, per-million rates.</li>
          <li>GPU compute time uses separate prompt processing and generation rates. The model assumes ${Math.round(assumptions.gpuUtilization * 100)}% effective utilization and ${assumptions.serverlessOverheadSeconds} seconds of billed serverless overhead per request.</li>
          <li>Dedicated rentals run 24 hours a day, with whole replicas added as demand increases. Break-even shows the first whole daily request count at which an eligible priced dedicated rental is strictly cheaper than the least expensive eligible priced API.</li>
          ${(pricing.performanceAssumptions ?? []).map((note) => `<li>${escapeHtml(note)}</li>`).join('\n          ')}
        </ul>
        <p>Provider references</p>
        <ul>${priceSources(pricing)}</ul>
        <p><a href="/data/engine-pricing.json">View the pricing and performance data</a></p>
      </details>
      <script id="engineAffiliates" type="application/json">${affiliateJson}</script>
    </div>`;
  return { title, description, url, ogType: 'website', bodyClass: 'engine-page', main,
    styles: ['/assets/engine.css'], modules: ['/assets/engine.js'] };
}
