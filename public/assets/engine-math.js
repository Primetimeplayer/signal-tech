export const WORKLOADS = {
  chat: { label: 'Chat / Support', reqs: 10000, in: 1000, out: 300 },
  coding: { label: 'AI Coding Assistant', reqs: 2500, in: 12000, out: 1200 },
  rag: { label: 'RAG / Search', reqs: 8000, in: 6000, out: 350 },
  batch: { label: 'Batch Extraction', reqs: 25000, in: 2500, out: 500 },
};

export const TIERS = {
  frontier: 'Frontier Cloud Model',
  small: 'Open-Weights Small (8B–14B)',
  large: 'Open-Weights Large (70B+)',
};

export const PRIVACY = {
  cloud: 'Standard Cloud API ok',
  private: 'Private VPC / EU Compliance',
  local: 'Self-Hosted / Local Only',
};

export const INPUT_LIMITS = {
  reqs: { min: 1, max: 100_000_000 },
  in: { min: 0, max: 1_000_000 },
  out: { min: 0, max: 1_000_000 },
};

export const DEFAULT_INPUTS = {
  workload: 'chat',
  reqs: WORKLOADS.chat.reqs,
  in: WORKLOADS.chat.in,
  out: WORKLOADS.chat.out,
  tier: 'small',
  privacy: 'cloud',
};

const TOKEN_UNIT = 1_000_000;
const HOURS_PER_DAY = 24;
const SECONDS_PER_HOUR = 3600;

function boundedInteger(value, key, fallback) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^-?\d+$/.test(value))) return fallback;
  const number = Number(value);
  if (!Number.isInteger(number)) return fallback;
  const { min, max } = INPUT_LIMITS[key];
  return Math.min(max, Math.max(min, number));
}

function normalizeInputs(values) {
  const workload = Object.hasOwn(WORKLOADS, values.workload) ? values.workload : DEFAULT_INPUTS.workload;
  const preset = WORKLOADS[workload];
  return {
    workload,
    reqs: boundedInteger(values.reqs, 'reqs', preset.reqs),
    in: boundedInteger(values.in, 'in', preset.in),
    out: boundedInteger(values.out, 'out', preset.out),
    tier: Object.hasOwn(TIERS, values.tier) ? values.tier : DEFAULT_INPUTS.tier,
    privacy: Object.hasOwn(PRIVACY, values.privacy) ? values.privacy : DEFAULT_INPUTS.privacy,
  };
}

export function parseEngineQuery(search) {
  const query = new URLSearchParams(search);
  const values = Object.fromEntries(Object.keys(DEFAULT_INPUTS).map((key) => [key, query.get(key)]));
  return normalizeInputs(values);
}

export function serializeEngineQuery(values = {}) {
  return new URLSearchParams(normalizeInputs(values)).toString();
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isHttpsUrl(value) {
  if (!isText(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

function requireField(condition, path, expected) {
  if (!condition) throw new Error(`data/engine-pricing.json ${path} requires ${expected}`);
}

function requireNonnegativeNumber(value, path) {
  requireField(Number.isFinite(value) && value >= 0, path, 'a finite nonnegative number');
}

function requirePositiveNumber(value, path) {
  requireField(Number.isFinite(value) && value > 0, path, 'a finite positive number');
}

function requireSources(sources, path) {
  requireField(Array.isArray(sources) && sources.length > 0, path, 'at least one pricing source');
  sources.forEach((source, i) => {
    requireField(isRecord(source) && isText(source.label) && isHttpsUrl(source.url), `${path}[${i}]`, 'a label and HTTPS URL');
  });
}

function requireOffer(offer, path, ids, local = false) {
  requireField(isRecord(offer), path, 'an offer object');
  requireField(typeof offer.id === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(offer.id) && !ids.has(offer.id), `${path}.id`, 'a unique slug');
  ids.add(offer.id);
  requireField(isText(offer.provider), `${path}.provider`, 'a provider label');
  for (const key of ['privateVpc', 'euRegion']) {
    requireField(typeof offer[key] === 'boolean', `${path}.${key}`, 'a boolean capability flag');
  }
  if (offer.privacyNote !== undefined) requireField(isText(offer.privacyNote), `${path}.privacyNote`, 'a description of applicable terms');
  if (offer.privateQuote !== undefined) {
    requireField(typeof offer.privateQuote === 'boolean' && (!offer.privateQuote || offer.privateVpc || offer.euRegion), `${path}.privateQuote`, 'a boolean for an advertised private or EU option');
  }
  if (offer.privateMultiplier !== undefined) {
    requireField((offer.privateVpc || offer.euRegion) && !offer.privateQuote && !local, `${path}.privateMultiplier`, 'a priced private or EU option');
    requirePositiveNumber(offer.privateMultiplier, `${path}.privateMultiplier`);
  }
  if (!local) requireField(isHttpsUrl(offer.officialUrl), `${path}.officialUrl`, 'an HTTPS provider URL');
  else requireField(offer.officialUrl === undefined, `${path}.officialUrl`, 'no provider link for owned hardware');
  if (!local || offer.sources !== undefined) requireSources(offer.sources, `${path}.sources`);
  if (offer.monetizationKey !== undefined) {
    requireField(!local && typeof offer.monetizationKey === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(offer.monetizationKey), `${path}.monetizationKey`, 'a provider key for a commercial offer');
  }
}

function requireTokenRates(offer, path) {
  requireNonnegativeNumber(offer.inputPerMillion, `${path}.inputPerMillion`);
  requireNonnegativeNumber(offer.outputPerMillion, `${path}.outputPerMillion`);
}

export function validatePricingConfig(config) {
  requireField(isRecord(config), 'root', 'a configuration object');
  const updated = new Date(config.lastUpdated);
  requireField(typeof config.lastUpdated === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(config.lastUpdated)
    && Number.isFinite(updated.valueOf()) && updated.toISOString().slice(0, 10) === config.lastUpdated, 'lastUpdated', 'a valid ISO calendar date');
  requireField(isText(config.disclaimer), 'disclaimer', 'a reference estimate disclaimer');
  const assumptions = config.assumptions;
  requireField(isRecord(assumptions), 'assumptions', 'a modeling assumptions object');
  requireField(Number.isInteger(assumptions.daysPerMonth) && assumptions.daysPerMonth >= 28 && assumptions.daysPerMonth <= 31, 'assumptions.daysPerMonth', 'a month length from 28 to 31 days');
  requireField(typeof assumptions.gpuUtilization === 'number' && assumptions.gpuUtilization > 0 && assumptions.gpuUtilization <= 1, 'assumptions.gpuUtilization', 'a fraction greater than zero and at most one');
  requireNonnegativeNumber(assumptions.serverlessOverheadSeconds, 'assumptions.serverlessOverheadSeconds');
  if (config.performanceAssumptions !== undefined) {
    requireField(Array.isArray(config.performanceAssumptions) && config.performanceAssumptions.every(isText), 'performanceAssumptions', 'a list of explanatory notes');
  }
  requireField(Array.isArray(config.hostedApis) && config.hostedApis.length > 0, 'hostedApis', 'one or more hosted API offers');
  requireField(Array.isArray(config.gpuRentals) && config.gpuRentals.length > 0, 'gpuRentals', 'one or more GPU offers');

  const ids = new Set();
  config.hostedApis.forEach((offer, i) => {
    const path = `hostedApis[${i}]`;
    requireOffer(offer, path, ids);
    requireField(Object.hasOwn(TIERS, offer.tier), `${path}.tier`, 'a supported model tier');
    for (const key of ['model', 'ttft', 'throughput']) requireField(isText(offer[key]), `${path}.${key}`, 'a model or performance label');
    requireTokenRates(offer, path);
    if (offer.longContext !== undefined) {
      requireField(isRecord(offer.longContext) && Number.isSafeInteger(offer.longContext.aboveInputTokens) && offer.longContext.aboveInputTokens > 0,
        `${path}.longContext.aboveInputTokens`, 'a positive integer input threshold');
      requireTokenRates(offer.longContext, `${path}.longContext`);
    }
  });

  config.gpuRentals.forEach((offer, i) => {
    const path = `gpuRentals[${i}]`;
    const local = offer?.mode === 'local';
    requireOffer(offer, path, ids, local);
    requireField(['serverless', 'dedicated', 'local'].includes(offer.mode), `${path}.mode`, 'a supported GPU billing mode');
    requireField(Array.isArray(offer.gpus) && offer.gpus.length > 0, `${path}.gpus`, 'one or more GPU types');
    const gpuNames = new Set();
    offer.gpus.forEach((gpu, j) => {
      const gpuPath = `${path}.gpus[${j}]`;
      requireField(isRecord(gpu) && isText(gpu.name) && !gpuNames.has(gpu.name), `${gpuPath}.name`, 'a GPU type unique to the offer');
      gpuNames.add(gpu.name);
      requirePositiveNumber(gpu.hourlyRate, `${gpuPath}.hourlyRate`);
      const tiers = isRecord(gpu.performance) ? Object.keys(gpu.performance) : [];
      requireField(tiers.length > 0 && tiers.every((tier) => tier === 'small' || tier === 'large'), `${gpuPath}.performance`, 'one or more supported open-weights tiers');
      for (const tier of tiers) {
        const performance = gpu.performance[tier];
        const tierPath = `${gpuPath}.performance.${tier}`;
        requireField(isRecord(performance), tierPath, 'per-replica performance parameters');
        requirePositiveNumber(performance.prefillTokensPerSecond, `${tierPath}.prefillTokensPerSecond`);
        requirePositiveNumber(performance.outputTokensPerSecond, `${tierPath}.outputTokensPerSecond`);
        requireField(Number.isSafeInteger(performance.gpusPerReplica) && performance.gpusPerReplica > 0, `${tierPath}.gpusPerReplica`, 'a positive integer GPU count');
      }
    });
  });
  return config;
}

function matchesPrivacy(offer, privacy) {
  if (offer.mode === 'local') return privacy === 'local';
  if (privacy === 'local') return false;
  return privacy === 'cloud' || offer.privateVpc || offer.euRegion;
}

function tokenVolumes(monthlyRequests, inputs) {
  const monthlyInputTokens = monthlyRequests * inputs.in;
  const monthlyOutputTokens = monthlyRequests * inputs.out;
  return { monthlyInputTokens, monthlyOutputTokens, monthlyTotalTokens: monthlyInputTokens + monthlyOutputTokens };
}

function pricingMultiplier(offer, privacy) {
  return privacy === 'private' ? offer.privateMultiplier ?? 1 : 1;
}

function hostedEstimate(offer, inputs, monthlyRequests) {
  const rates = offer.longContext && inputs.in > offer.longContext.aboveInputTokens ? offer.longContext : offer;
  const multiplier = pricingMultiplier(offer, inputs.privacy);
  const inputPerMillion = rates.inputPerMillion * multiplier;
  const outputPerMillion = rates.outputPerMillion * multiplier;
  const costPerRequest = (inputs.in * inputPerMillion + inputs.out * outputPerMillion) / TOKEN_UNIT;
  const monthlyCost = inputs.privacy === 'private' && offer.privateQuote ? null : monthlyRequests * costPerRequest;
  return { ...offer, mode: 'hosted', inputPerMillion, outputPerMillion, costPerRequest, monthlyCost };
}

function applyGpuEstimate(offer, hardware, inputs, assumptions, monthlyRequests) {
  const performance = hardware.performance[inputs.tier];
  if (!performance) return null;
  const { prefillTokensPerSecond, outputTokensPerSecond, gpusPerReplica } = performance;
  const { daysPerMonth, gpuUtilization, serverlessOverheadSeconds } = assumptions;
  const hourlyRate = hardware.hourlyRate * pricingMultiplier(offer, inputs.privacy);
  const quoteRequired = inputs.privacy === 'private' && offer.privateQuote;
  const workSeconds = inputs.in / prefillTokensPerSecond + inputs.out / outputTokensPerSecond;
  const row = { ...offer, model: hardware.name, hourlyRate, ...performance };

  if (offer.mode === 'serverless') {
    const activeGpuHours = workSeconds === 0 ? 0
      : (workSeconds + serverlessOverheadSeconds) * monthlyRequests * gpusPerReplica / SECONDS_PER_HOUR;
    return { ...row, activeGpuHours, monthlyCost: quoteRequired ? null : activeGpuHours * hourlyRate };
  }

  const availableSecondsPerDay = HOURS_PER_DAY * SECONDS_PER_HOUR * gpuUtilization;
  const capacityPerReplicaPerDay = workSeconds === 0 ? null : floorAtPrecision(availableSecondsPerDay / workSeconds);
  if (capacityPerReplicaPerDay === 0) return null;
  const replicas = capacityPerReplicaPerDay === null ? 0 : Math.ceil(inputs.reqs / capacityPerReplicaPerDay);
  const monthlyReplicaCost = daysPerMonth * HOURS_PER_DAY * gpusPerReplica * hourlyRate;
  const monthlyCost = quoteRequired ? null : replicas * monthlyReplicaCost;
  return { ...row, capacityPerReplicaPerDay, replicas, gpus: replicas * gpusPerReplica, monthlyReplicaCost, monthlyCost };
}

// Avoid moving an exact integer boundary down when division returns its
// floating-point neighbor, such as 399.99999999999994 for an exact 400.
function floorAtPrecision(number) {
  const nearest = Math.round(number);
  if (Math.abs(number - nearest) <= Number.EPSILON * Math.max(1, number) * 2) return nearest;
  return Math.floor(number);
}

function firstBreakEven(hosted, dedicated, inputs, daysPerMonth) {
  let first = null;
  const hostedDailyUnitCost = hosted.costPerRequest * daysPerMonth;
  if (hostedDailyUnitCost === 0) return first;
  for (const row of dedicated) {
    // At n replicas, max daily capacity and the fixed bill are both n times
    // the one-replica values. If a single replica cannot cross, none can.
    const dailyRequests = floorAtPrecision(row.monthlyReplicaCost / hostedDailyUnitCost) + 1;
    if (dailyRequests > row.capacityPerReplicaPerDay || (first && dailyRequests >= first.dailyRequests)) continue;
    const monthlyRequests = dailyRequests * daysPerMonth;
    const volumes = tokenVolumes(monthlyRequests, inputs);
    first = {
      dailyRequests,
      monthlyTokens: volumes.monthlyTotalTokens,
      ...volumes,
      hosted,
      dedicated: row,
      capacityPerReplicaPerDay: row.capacityPerReplicaPerDay,
      hostedMonthlyCost: monthlyRequests * hosted.costPerRequest,
      dedicatedMonthlyCost: row.monthlyReplicaCost,
    };
  }
  return first;
}

function compareCost(a, b) {
  if (a.monthlyCost === null) return b.monthlyCost === null ? 0 : 1;
  return b.monthlyCost === null ? -1 : a.monthlyCost - b.monthlyCost;
}

export function calculateEngine(config, values = DEFAULT_INPUTS) {
  const inputs = normalizeInputs(values);
  const { assumptions } = config;
  const { daysPerMonth } = assumptions;
  const monthlyRequests = daysPerMonth * inputs.reqs;
  const volumes = tokenVolumes(monthlyRequests, inputs);
  const hosted = config.hostedApis
    .filter((offer) => offer.tier === inputs.tier && matchesPrivacy(offer, inputs.privacy))
    .map((offer) => hostedEstimate(offer, inputs, monthlyRequests))
    .sort(compareCost);
  const gpu = config.gpuRentals
    .filter((offer) => matchesPrivacy(offer, inputs.privacy))
    .flatMap((offer) => offer.gpus.map((hardware) => applyGpuEstimate(offer, hardware, inputs, assumptions, monthlyRequests)))
    .filter(Boolean)
    .sort(compareCost);

  // Compare the cheapest eligible public or contracted estimate, and ignore
  // quote-only capacity in the threshold calculation.
  const cheapestHosted = hosted.find((row) => row.monthlyCost !== null);
  const dedicated = gpu.filter((row) => row.mode === 'dedicated' && row.monthlyCost !== null);
  let breakEven = null;
  let breakEvenUnavailable = null;
  if (!volumes.monthlyTotalTokens) breakEvenUnavailable = 'empty';
  else if (!cheapestHosted) breakEvenUnavailable = 'no-hosted';
  else if (!dedicated.length) breakEvenUnavailable = 'no-dedicated';
  else {
    breakEven = firstBreakEven(cheapestHosted, dedicated, inputs, daysPerMonth);
    if (!breakEven) breakEvenUnavailable = 'no-crossing';
  }

  return { inputs, monthlyRequests, ...volumes, hosted, gpu, breakEven, breakEvenUnavailable };
}
