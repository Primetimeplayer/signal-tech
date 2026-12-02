import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  DEFAULT_INPUTS, INPUT_LIMITS, WORKLOADS, calculateEngine, parseEngineQuery, serializeEngineQuery, validatePricingConfig,
} from '../public/assets/engine-math.js';

const source = { label: 'Provider pricing', url: 'https://example.com/pricing' };
const commercial = {
  officialUrl: 'https://example.com/',
  sources: [source],
  privateVpc: false,
  euRegion: false,
};
const inputs = { workload: 'chat', reqs: 400, in: 1000, out: 1000, tier: 'small', privacy: 'cloud' };

function configFixture() {
  return {
    lastUpdated: '2026-12-02',
    disclaimer: 'Reference estimates for architectural planning.',
    assumptions: { daysPerMonth: 30, gpuUtilization: 0.5, serverlessOverheadSeconds: 2 },
    hostedApis: [{
      ...commercial, id: 'public-api', provider: 'Public API', model: 'Small',
      tier: 'small', inputPerMillion: 20, outputPerMillion: 40, ttft: 'Fast', throughput: 'Fast',
    }],
    gpuRentals: [
      {
        ...commercial, id: 'dedicated-gpu', provider: 'Dedicated GPU', mode: 'dedicated',
        gpus: [{ name: 'L40S', hourlyRate: 1, performance: {
          small: { prefillTokensPerSecond: 1000, outputTokensPerSecond: 1000 / 99, gpusPerReplica: 1 },
          large: { prefillTokensPerSecond: 1000, outputTokensPerSecond: 100, gpusPerReplica: 2 },
        } }],
      },
      {
        ...commercial, id: 'serverless-gpu', provider: 'Serverless GPU', mode: 'serverless',
        gpus: [{ name: 'H100', hourlyRate: 2, performance: {
          small: { prefillTokensPerSecond: 1000, outputTokensPerSecond: 1000, gpusPerReplica: 2 },
        } }],
      },
      {
        id: 'owned-gpu', provider: 'Owned hardware', mode: 'local', privateVpc: false, euRegion: false,
        gpus: [{ name: 'Local GPU', hourlyRate: 0.5, performance: {
          small: { prefillTokensPerSecond: 1000, outputTokensPerSecond: 1000, gpusPerReplica: 1 },
        } }],
      },
    ],
  };
}

test('engine query round-trips all six settings in a stable form', () => {
  const shared = { workload: 'rag', reqs: 321, in: 8000, out: 0, tier: 'large', privacy: 'private' };
  const query = 'workload=rag&reqs=321&in=8000&out=0&tier=large&privacy=private';
  assert.equal(serializeEngineQuery(shared), query);
  assert.deepEqual(parseEngineQuery('?' + query), shared);
  assert.deepEqual(parseEngineQuery(new URLSearchParams(query)), shared);
});

test('engine query fills omitted numbers from the selected workload preset', () => {
  assert.deepEqual(parseEngineQuery(''), DEFAULT_INPUTS);
  const state = parseEngineQuery('?workload=batch&in=900');
  assert.equal(state.workload, 'batch');
  assert.equal(state.reqs, WORKLOADS.batch.reqs);
  assert.equal(state.in, 900);
  assert.equal(state.out, WORKLOADS.batch.out);
  assert.equal(state.tier, DEFAULT_INPUTS.tier);
  assert.equal(state.privacy, DEFAULT_INPUTS.privacy);
});

test('engine query rejects invalid enums and numbers, clamps bounds, and ignores foreign keys', () => {
  const state = parseEngineQuery('?workload=__proto__&tier=unknown&privacy=constructor&reqs=-2&in=2000000&out=7e3&extra=x');
  assert.deepEqual(state, { ...DEFAULT_INPUTS, reqs: INPUT_LIMITS.reqs.min, in: INPUT_LIMITS.in.max });
  assert.equal(parseEngineQuery('?reqs=25&reqs=80').reqs, 25);
  assert.equal(parseEngineQuery('?reqs=99junk&in=&out=4.5').reqs, DEFAULT_INPUTS.reqs);
  assert.deepEqual(parseEngineQuery(serializeEngineQuery({ reqs: 0, in: NaN, out: Infinity })), { ...DEFAULT_INPUTS, reqs: INPUT_LIMITS.reqs.min });
});

test('engine prices input and output tokens separately across the configured model month', () => {
  const result = calculateEngine(configFixture(), { ...inputs, in: 500, out: 2000 });
  assert.equal(result.monthlyRequests, 12000);
  assert.equal(result.monthlyInputTokens, 6_000_000);
  assert.equal(result.monthlyOutputTokens, 24_000_000);
  assert.equal(result.monthlyTotalTokens, 30_000_000);
  assert.equal(result.hosted[0].monthlyCost, 1080);
});

test('long-context pricing and private regional multipliers apply only where configured', () => {
  const config = configFixture();
  const offer = config.hostedApis[0];
  offer.euRegion = true;
  offer.privateMultiplier = 1.1;
  offer.longContext = { aboveInputTokens: 100000, inputPerMillion: 50, outputPerMillion: 60 };
  assert.equal(calculateEngine(config, { ...inputs, in: 100000 }).hosted[0].inputPerMillion, 20);
  const [expensive] = calculateEngine(config, { ...inputs, in: 100001, privacy: 'private' }).hosted;
  assert.ok(Math.abs(expensive.inputPerMillion - 55) < 1e-10);
  assert.equal(expensive.outputPerMillion, 66);
});

test('GPU cost applies distinct prefill and decode throughput, serverless overhead, and GPU count', () => {
  const result = calculateEngine(configFixture(), inputs);
  const serverless = result.gpu.find((row) => row.mode === 'serverless');
  const activeGpuHours = (1 + 1 + 2) * 12000 * 2 / 3600;
  assert.equal(serverless.activeGpuHours, activeGpuHours);
  assert.equal(serverless.monthlyCost, activeGpuHours * 2);
  const dedicated = result.gpu.find((row) => row.mode === 'dedicated');
  assert.equal(dedicated.capacityPerReplicaPerDay, 432);
  assert.equal(dedicated.replicas, 1);
  assert.equal(dedicated.gpus, 1);
  assert.equal(dedicated.monthlyCost, 720);
});

test('private GPU estimates apply the configured regional rate premium', () => {
  const config = configFixture();
  const serverless = config.gpuRentals.find((row) => row.mode === 'serverless');
  serverless.euRegion = true;
  serverless.privateMultiplier = 1.15;
  validatePricingConfig(config);
  const [publicRow] = calculateEngine(config, inputs).gpu.filter((row) => row.mode === 'serverless');
  const [privateRow] = calculateEngine(config, { ...inputs, privacy: 'private' }).gpu;
  assert.equal(privateRow.hourlyRate, 2.3);
  assert.equal(privateRow.activeGpuHours, publicRow.activeGpuHours);
  assert.ok(Math.abs(privateRow.monthlyCost - publicRow.monthlyCost * 1.15) < 1e-10);
});

test('fixed GPU capacity scales in whole replicas and bills every GPU for the full month', () => {
  const config = configFixture();
  const [dedicated] = calculateEngine(config, { ...inputs, tier: 'large', reqs: 3928 }).gpu;
  assert.equal(dedicated.capacityPerReplicaPerDay, 3927);
  assert.equal(dedicated.gpusPerReplica, 2);
  assert.equal(dedicated.replicas, 2);
  assert.equal(dedicated.gpus, 4);
  assert.equal(dedicated.monthlyCost, 2880);
});

test('dedicated break-even gives the first whole daily request that is strictly cheaper', () => {
  const config = configFixture();
  const atParity = calculateEngine(config, inputs);
  assert.equal(atParity.hosted[0].monthlyCost, 720);
  assert.equal(atParity.breakEven.dailyRequests, 401);
  assert.equal(atParity.breakEven.monthlyTokens, 24_060_000);
  assert.equal(atParity.breakEven.hostedMonthlyCost, 721.8);
  assert.equal(atParity.breakEven.dedicatedMonthlyCost, 720);
  assert.equal(atParity.breakEvenUnavailable, null);

  const overCapacity = calculateEngine(config, { ...inputs, reqs: 433 });
  assert.equal(overCapacity.breakEven.dailyRequests, 401);
  assert.ok(overCapacity.gpu.find((row) => row.mode === 'dedicated').monthlyCost > overCapacity.hosted[0].monthlyCost);
});

test('break-even compares the cheapest eligible API and chooses the first eligible hardware crossover', () => {
  const config = configFixture();
  config.hostedApis.push({ ...config.hostedApis[0], id: 'cheapest', inputPerMillion: 10, outputPerMillion: 20 });
  const dedicated = config.gpuRentals.find((row) => row.mode === 'dedicated');
  dedicated.gpus.push({ ...dedicated.gpus[0], name: 'A100', hourlyRate: 0.4 });
  const result = calculateEngine(config, inputs);
  assert.equal(result.hosted[0].id, 'cheapest');
  assert.equal(result.breakEven.hosted.id, 'cheapest');
  assert.equal(result.breakEven.dedicated.model, 'A100');
  assert.equal(result.breakEven.dailyRequests, 321);
});

test('capacity at parity cannot undercut hosted rates, even with multiple replicas', () => {
  const config = configFixture();
  config.gpuRentals[0].gpus[0].hourlyRate = 1.08;
  const result = calculateEngine(config, { ...inputs, reqs: 864 });
  assert.equal(result.breakEven, null);
  assert.equal(result.breakEvenUnavailable, 'no-crossing');
});

test('zero selected tokens have no cost or meaningful break-even comparison', () => {
  const result = calculateEngine(configFixture(), { ...inputs, in: 0, out: 0 });
  assert.equal(result.monthlyTotalTokens, 0);
  assert.ok([...result.hosted, ...result.gpu].every((row) => row.monthlyCost === 0));
  assert.equal(result.breakEven, null);
  assert.equal(result.breakEvenUnavailable, 'empty');
});

test('tier selection excludes hardware and APIs which cannot serve that tier', () => {
  const config = configFixture();
  config.hostedApis.push({ ...config.hostedApis[0], id: 'frontier', tier: 'frontier' });
  const frontier = calculateEngine(config, { ...inputs, tier: 'frontier' });
  assert.deepEqual(frontier.hosted.map((row) => row.id), ['frontier']);
  assert.deepEqual(frontier.gpu, []);
  assert.equal(frontier.breakEvenUnavailable, 'no-dedicated');

  const large = calculateEngine(config, { ...inputs, tier: 'large' });
  assert.deepEqual(large.hosted, []);
  assert.deepEqual(large.gpu.map((row) => row.id), ['dedicated-gpu']);
  assert.equal(large.breakEvenUnavailable, 'no-hosted');
});

test('private mode admits private networking or EU options and excludes quote-only rates from break-even', () => {
  const config = configFixture();
  const publicOffer = config.hostedApis[0];
  config.hostedApis.push({ ...publicOffer, id: 'eu-api', euRegion: true });
  config.hostedApis.push({ ...publicOffer, id: 'vpc-api', privateVpc: true, privateQuote: true, inputPerMillion: 2, outputPerMillion: 2 });
  config.gpuRentals[0].privateVpc = true;
  config.gpuRentals[1].euRegion = true;
  config.gpuRentals[1].privateQuote = true;
  const result = calculateEngine(config, { ...inputs, privacy: 'private' });
  assert.deepEqual(result.hosted.map((row) => row.id), ['eu-api', 'vpc-api']);
  assert.equal(result.hosted[1].monthlyCost, null);
  assert.deepEqual(result.gpu.map((row) => row.id), ['dedicated-gpu', 'serverless-gpu']);
  assert.equal(result.gpu[1].monthlyCost, null);
  assert.equal(result.breakEven.hosted.id, 'eu-api');
});

test('self-hosted mode excludes all hosted APIs and cloud GPU rentals', () => {
  const config = configFixture();
  config.hostedApis[0].privateVpc = true;
  config.gpuRentals[0].euRegion = true;
  const result = calculateEngine(config, { ...inputs, privacy: 'local' });
  assert.deepEqual(result.hosted, []);
  assert.deepEqual(result.gpu.map((row) => row.id), ['owned-gpu']);
  assert.equal(result.breakEven, null);
  assert.equal(result.breakEvenUnavailable, 'no-hosted');
});

test('shipped engine pricing has valid provider, GPU and modeling schema', () => {
  const config = JSON.parse(fs.readFileSync(new URL('../data/engine-pricing.json', import.meta.url), 'utf8'));
  assert.equal(validatePricingConfig(config), config);
  assert.equal(config.lastUpdated, '2026-12-02');
  assert.match(config.disclaimer, /reference estimates.*architectural planning/i);
  assert.ok(config.hostedApis.some((offer) => offer.tier === 'frontier'));
  assert.ok(config.hostedApis.some((offer) => offer.tier === 'small'));
  assert.ok(config.hostedApis.some((offer) => offer.tier === 'large'));
  for (const mode of ['serverless', 'dedicated', 'local']) {
    assert.ok(config.gpuRentals.some((offer) => offer.mode === mode), mode);
  }
});

test('pricing validation rejects invalid dates, assumptions, rates, unsafe sources and incompatible details', () => {
  const mutations = [
    [(config) => { config.lastUpdated = '2026-02-31'; }, /lastUpdated/],
    [(config) => { config.assumptions.gpuUtilization = 1.5; }, /gpuUtilization/],
    [(config) => { config.performanceAssumptions = 'not a list'; }, /performanceAssumptions/],
    [(config) => { config.hostedApis[0].inputPerMillion = -1; }, /inputPerMillion/],
    [(config) => { config.hostedApis[0].sources = [{ ...source, url: 'javascript:alert(1)' }]; }, /sources/],
    [(config) => { config.hostedApis[0].privateQuote = true; }, /privateQuote/],
    [(config) => { config.gpuRentals[0].id = config.hostedApis[0].id; }, /gpuRentals\[0\]\.id/],
    [(config) => { config.gpuRentals[0].gpus[0].performance.small.outputTokensPerSecond = 0; }, /outputTokensPerSecond/],
    [(config) => { config.gpuRentals[0].gpus[0].performance.small.gpusPerReplica = 1.5; }, /gpusPerReplica/],
    [(config) => { config.gpuRentals[2].officialUrl = 'https://example.com'; }, /officialUrl/],
  ];
  assert.doesNotThrow(() => validatePricingConfig(configFixture()));
  for (const [mutate, error] of mutations) {
    const config = configFixture();
    mutate(config);
    assert.throws(() => validatePricingConfig(config), error);
  }
});
