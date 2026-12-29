/* Signal Tech service worker.
   Paths are relative to the registration scope so the same file works at
   / on signaltechnews.com (Cloudflare Pages), at /signal-tech/ on GitHub
   Pages, and at / when served locally. Cloudflare Pages answers /page.html
   with a 308 to /page, so redirects are passed through to the browser and
   cached copies are stored without the redirected flag. */
// BEGIN GENERATED GUIDE PRECACHE
const GUIDE_REVISION = '4f03703315b4';
const GUIDE_PAGES = [
  "./blog/8b-vs-70b-open-weights-production.html",
  "./blog/ai-accelerator-portability-checklist.html",
  "./blog/ai-api-rewrite-parity-checklist.html",
  "./blog/cascading-model-router-escalation.html",
  "./blog/dependency-cooldowns-cargo-npm-python.html",
  "./blog/harden-github-actions-workflows.html",
  "./blog/hosted-llm-apis-vs-dedicated-gpus.html",
  "./blog/how-to-review-ai-agent-pull-requests.html",
  "./blog/incremental-embedding-pipeline-tombstones.html",
  "./blog/inference-engine-decision-framework.html",
  "./blog/llm-gateway-tpm-rpm-admission.html",
  "./blog/local-vs-cloud-ai-coding-assistants.html",
  "./blog/multi-step-agent-token-budget.html",
  "./blog/production-rag-cost-traps.html",
  "./blog/prompt-caching-structure-prompts-for-cache-hits.html",
  "./blog/rag-abstention-evidence-threshold.html",
  "./blog/rag-table-extraction-units-provenance.html",
  "./blog/retries-timeouts-backoff-llm-api-calls.html",
  "./blog/sandboxing-ai-coding-agents-mcp.html",
  "./blog/serverless-gpu-cold-start-warm-replica.html",
  "./blog/small-eval-set-for-an-llm-feature.html",
  "./blog/speculative-decoding-draft-models.html",
  "./blog/structured-outputs-tool-schema-overhead.html",
  "./blog/tensor-parallel-gpu-interconnect.html",
  "./blog/treat-llm-output-as-untrusted-input.html",
  "./blog/vector-index-ram-hnsw-diskann.html",
  "./blog/vllm-chunked-prefill-queue-limits.html",
  "./blog/why-llm-decoding-is-memory-bound.html"
];
const DIGEST_PAGES = [
  "./digests/2026-09-28.html",
  "./digests/2026-10-05.html",
  "./digests/2026-10-12.html",
  "./digests/2026-10-19.html",
  "./digests/2026-10-26.html",
  "./digests/2026-11-02.html",
  "./digests/2026-11-09.html",
  "./digests/2026-11-16.html",
  "./digests/2026-11-23.html",
  "./digests/2026-11-24.html",
  "./digests/2026-12-01.html",
  "./digests/2026-12-08.html",
  "./digests/2026-12-15.html",
  "./digests/2026-12-21.html",
  "./digests/2026-12-28.html",
  "./digests/2026-12-29.html"
];
const PUBLICATION_ASSETS = [
  "./assets/distribution.css?v=6625d1a78a0e",
  "./assets/share.js?v=f8c54d27e141",
  "./assets/publication.css?v=fcb75671c401",
  "./assets/story-cards.css?v=26b02110de58",
  "./assets/bookmarks.js?v=3f01ed49d9e5",
  "./assets/blog.js?v=dfaa414b6f05",
  "./assets/signup.css?v=9da4733ea162"
];
// END GENERATED GUIDE PRECACHE
const VERSION = 'signal-tech-v67-' + GUIDE_REVISION;
const CACHE = VERSION;
const IMAGE_CACHE = VERSION + '-images';
const IMAGE_LIMIT = 60;
const HTML_TIMEOUT_MS = 3000;
const ENGINE_PAGE = './engine.html';
const ENGINE_ASSETS = ['./assets/engine.js', './assets/engine-math.js', './assets/engine.css'];

const SHELL = [
  './',
  './index.html',
  './feed.html',
  './assets/homepage.css',
  './assets/homepage.css?v=5',
  './assets/signup.css',
  './assets/signup.css?v=2',
  './assets/signup.js',
  './assets/signup.js?v=3',
  './about.html',
  './methodology.html',
  './advertise.html',
  './toolkit.html',
  ENGINE_PAGE,
  './contact.html',
  './digests.html',
  './blog.html',
  ...GUIDE_PAGES,
  ...DIGEST_PAGES,
  './editorial.html',
  './offline.html',
  './privacy.html',
  './terms.html',
  './assets/masthead.css?v=4',
  './assets/home.css?v=10',
  './assets/home.css',
  './assets/home.js',
  './assets/home.js?v=8',
  './assets/pages.css',
  './assets/pages.css?v=3',
  ...PUBLICATION_ASSETS,
  './assets/site-chrome.js',
  './assets/digests.js',
  ...ENGINE_ASSETS,
  './ui-i18n.js',
  './recent-items.js',
  './feed-cache.js',
  './site.webmanifest',
  './site.webmanifest?v=3',
  './assets/favicon.ico',
  './assets/favicon.ico?v=3',
  './assets/favicon.svg',
  './assets/favicon.svg?v=3',
  './assets/favicon-16x16.png',
  './assets/favicon-16x16.png?v=3',
  './assets/favicon-32x32.png',
  './assets/favicon-32x32.png?v=3',
  './assets/apple-touch-icon.png',
  './assets/apple-touch-icon.png?v=3',
  './assets/icon-192.png',
  './assets/icon-192.png?v=3',
  './assets/icon-512.png',
  './assets/icon-512.png?v=3',
  './assets/icon-192-maskable.png',
  './assets/icon-192-maskable.png?v=3',
  './assets/icon-512-maskable.png',
  './assets/icon-512-maskable.png?v=3',
  './data/news.json',
  './data/papers.json',
  './data/reviews.json',
  './data/reddit.json',
  './data/signal-issue.json',
  './data/engine-pricing.json',
];

function scopeUrl(path) {
  return new URL(path, self.registration.scope);
}

const PRECACHED_PAGE_KEYS = new Map([ENGINE_PAGE, './blog.html', './digests.html', ...GUIDE_PAGES, ...DIGEST_PAGES].flatMap((page) => {
  const { pathname, href } = scopeUrl(page);
  const cleanPath = pathname.slice(0, -5);
  const keys = [[pathname, href], [cleanPath, href]];
  if (page === './blog.html' || page.startsWith('./blog/')) keys.push([cleanPath + '/index.html', href]);
  return keys;
}));

function precachedPageKey(url) {
  if (url.origin !== self.location.origin) return undefined;
  return PRECACHED_PAGE_KEYS.get(url.pathname.replace(/\/$/, ''));
}

// A response that followed a redirect cannot answer a navigation, so keep a
// copy without the redirected flag.
async function plain(response) {
  if (!response || !response.redirected) return response;
  const body = await response.blob();
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}

// /about and /about.html are the same page: Cloudflare Pages serves the
// first, GitHub Pages and local servers serve the second.
function pageKeys(url) {
  const keys = [url.href];
  const path = url.pathname.replace(/\/$/, '');
  if (path.endsWith('.html')) {
    const pretty = new URL(url.href);
    pretty.pathname = path.slice(0, -5);
    pretty.search = '';
    pretty.hash = '';
    keys.push(pretty.href);
  } else if (path && !/\.[a-z0-9]+$/i.test(path)) {
    const html = new URL(url.href);
    html.pathname = path + '.html';
    html.search = '';
    html.hash = '';
    keys.push(html.href);
  }
  return keys;
}

function isSkipped(url) {
  const host = url.hostname;
  if (host === 'beehiiv.com' || host.endsWith('.beehiiv.com')) return true;
  if (host === 'cloudflareinsights.com' || host.endsWith('.cloudflareinsights.com')) return true;
  if (host === 'doubleclick.net' || host.endsWith('.doubleclick.net')) return true;
  if (host === 'px-cloud.net' || host.endsWith('.px-cloud.net')) return true;
  return false;
}

function isFont(url) {
  return url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
}

function isHtml(request, url) {
  if (url.origin !== self.location.origin) return false;
  if (request.mode === 'navigate' || request.destination === 'document') return true;
  const path = url.pathname;
  return path.endsWith('.html') || path.endsWith('/') || Boolean(precachedPageKey(url));
}

function isDataJson(url) {
  return url.origin === self.location.origin && /\/data\/[^/]+\.json$/i.test(url.pathname);
}

function isNewsApi(url) {
  if (!url.pathname.includes('/api/news')) return false;
  if (url.hostname === 'signal-sync.primetimeplayer-signal-sync.workers.dev') return true;
  return url.origin === self.location.origin;
}

function isStaticAsset(url) {
  if (isFont(url)) return true;
  if (url.origin !== self.location.origin) return false;
  return /\.(?:css|js|mjs|png|svg|webp|ico|woff2?|ttf|otf|webmanifest)$/i.test(url.pathname);
}

function isStoryImage(request, url) {
  if (url.origin === self.location.origin || isFont(url)) return false;
  if (request.destination === 'image') return true;
  return /\.(?:png|jpe?g|gif|webp|avif|svg)$/i.test(url.pathname);
}

function canCache(response, allowOpaque) {
  if (!response || response.status === 206) return false;
  if (response.type === 'opaque') return allowOpaque === true;
  if (response.type === 'opaqueredirect' || response.type === 'error') return false;
  return response.ok;
}

async function put(cacheName, request, response) {
  if (!response) return;
  const cache = await caches.open(cacheName);
  await cache.put(request, response);
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(SHELL.map(async (path) => {
      const href = scopeUrl(path).href;
      const response = await fetch(href, { cache: 'reload' });
      if (!response.ok) throw new Error('Precache failed: ' + href);
      await cache.put(href, await plain(response));
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => key !== CACHE && key !== IMAGE_CACHE)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

async function matchPage(request) {
  const url = new URL(request.url);
  const precachedKey = precachedPageKey(url);
  if (precachedKey) {
    const cache = await caches.open(CACHE);
    return plain(await cache.match(precachedKey));
  }
  for (const key of pageKeys(url)) {
    const cached = await caches.match(key, { ignoreSearch: key !== url.href });
    if (cached) return plain(cached);
  }
  if (url.pathname.endsWith('/')) return plain(await caches.match(scopeUrl('./index.html')));
  return null;
}

function remember(event, request, response) {
  if (!canCache(response, false)) return;
  const job = put(CACHE, request, response.clone()).catch(() => {});
  try { event.waitUntil(job); } catch (err) { /* The response was already sent. */ }
}

async function networkFirstHtml(event, request) {
  // Keep one cached response per publication page across URL variants.
  const key = precachedPageKey(new URL(request.url)) || request;
  const networked = fetch(request).then((response) => {
    remember(event, key, response);
    return response;
  }).catch(() => null);
  let response = null;
  try {
    response = await Promise.race([
      networked,
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), HTML_TIMEOUT_MS)),
    ]);
  } catch (err) {
    response = null;
  }
  // Pass redirects (Cloudflare Pages /page.html -> /page) and real 404 pages
  // straight to the browser.
  if (response && (response.ok || response.type === 'opaqueredirect' || response.status === 404)) return response;
  const cached = await matchPage(request);
  if (cached) return cached;
  const offline = await plain(await caches.match(scopeUrl('./offline.html')));
  if (offline) return offline;
  if (response) return response;
  return new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=UTF-8' } });
}

async function networkFirst(request) {
  try {
    const response = await fetch(request);
    if (canCache(response, false)) await put(CACHE, request, response.clone());
    if (response && response.ok) return response;
    const cached = await caches.match(request);
    if (cached) return cached;
    return response;
  } catch (err) {
    const cached = await caches.match(request);
    if (cached) return cached;
    return Response.error();
  }
}

function staleWhileRevalidate(event, request, allowOpaque) {
  const refresh = caches.open(CACHE).then(async (cache) => {
    try {
      const response = await fetch(request);
      if (canCache(response, allowOpaque)) await cache.put(request, response.clone());
      return response;
    } catch (err) {
      return null;
    }
  });
  event.waitUntil(refresh.catch(() => {}));
  return caches.match(request).then((cached) => {
    if (cached) return cached;
    return refresh.then((response) => response || Response.error());
  });
}

async function cacheFirstImage(request) {
  const cache = await caches.open(IMAGE_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    // Opaque responses have no status. A resolved opaque body is kept; a
    // failed fetch throws and is not stored.
    if (canCache(response, true)) {
      await cache.put(request, response.clone());
      const keys = await cache.keys();
      if (keys.length > IMAGE_LIMIT) {
        await Promise.all(keys.slice(0, keys.length - IMAGE_LIMIT).map((key) => cache.delete(key)));
      }
    }
    return response;
  } catch (err) {
    return Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  let url;
  try {
    url = new URL(request.url);
  } catch (err) {
    return;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  // API and signup calls always go straight to the network. The standalone
  // signal-sync Worker owns /api/*; the Pages signup Function lives at /form/*.
  if (
    url.pathname === '/api' || url.pathname.startsWith('/api/') || /\/api\//.test(url.pathname) ||
    url.pathname === '/form' || url.pathname.startsWith('/form/') || /\/form\//.test(url.pathname)
  ) return;
  if (isSkipped(url)) return;

  if (isHtml(request, url)) {
    event.respondWith(networkFirstHtml(event, request));
    return;
  }
  const engineAsset = url.origin === self.location.origin && ENGINE_ASSETS.some((path) => url.pathname === scopeUrl(path).pathname);
  if (isDataJson(url) || isNewsApi(url) || engineAsset) {
    event.respondWith(networkFirst(request));
    return;
  }
  if (isStaticAsset(url)) {
    event.respondWith(staleWhileRevalidate(event, request, isFont(url)));
    return;
  }
  if (isStoryImage(request, url)) {
    event.respondWith(cacheFirstImage(request));
  }
});
