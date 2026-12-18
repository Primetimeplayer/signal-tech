# Signal Tech — Commercial Asset Overview

Signal Tech publishes the Friday Signal Briefing, engineering guides and Signal Engine. The homepage (`public/index.html`) is a static conversion page with an inline beehiiv signup, and the 3-hour news desk lives at `/feed` (`public/feed.html`). The site is static HTML, CSS, and vanilla JavaScript. GitHub Actions refreshes the data and rebuilds the committed HTML. Cloudflare Pages serves `public/`, and the feed page reads the feed JSON in the browser.

Live site: [https://signaltechnews.com/](https://signaltechnews.com/) (Cloudflare Pages). The old address https://primetimeplayer.github.io/signal-tech/ now redirects there (`scripts/build-ghpages-redirect.js`).

Repository: [https://github.com/Primetimeplayer/signal-tech](https://github.com/Primetimeplayer/signal-tech)

License: all rights reserved. See [LICENSE](LICENSE). Publisher stories remain the property of their original outlets.

Handover steps are in [TRANSFER.md](TRANSFER.md). Marketplace copy is in [LISTING_TEMPLATE.md](LISTING_TEMPLATE.md).

## What a buyer receives

- A static homepage (`public/index.html`), the Live Feed news desk at `/feed` (`public/feed.html`) and a weekly digest browser (`public/digests.html`).
- A refresh pipeline that refetches sources every 3 hours and writes a weekly digest every Monday at 14:00 UTC.
- Search, topic filters, region and language selection, bookmarks with notes, share-to-clipboard, and a light/dark theme.
- Per-page 1200×630 Open Graph cards, `sitemap.xml`, `feed.xml`, JSON-LD, a web app manifest and favicons.
- Cookieless Cloudflare Web Analytics, gated by `analytics.cloudflareBeaconToken` in `data/monetization.json`. No Google Analytics, no third-party tracking cookies, no cookie banner.
- A Privacy Policy and Terms of Service.
- Friday Signal Briefing signups through beehiiv and an AI Engineering Toolkit with free checklists and a paid pack.
- Fixed-price sponsor packages and three labelled direct-sponsorship placements.
- An optional Cloudflare Worker for live Google News proxying and saved-item sync. That worker lives in a separate Cloudflare account and does not move when the GitHub repository is transferred.

## Product features

### RSS and live feeds

`npm run fetch:all` pulls tech news, arXiv papers, device reviews, and Reddit posts into `public/data/`. Sources are RSS, Atom, or public APIs. GitHub Actions runs that job every 3 hours and commits the JSON.

On the dashboard, a live Google News request also runs through `https://signal-sync.primetimeplayer-signal-sync.workers.dev/api/news`, using the visitor’s region and language. The request budget is 6 seconds. If it times out or fails, the page keeps the committed `news.json` and may use a stale browser cache. Successful live results are cached for 5 minutes under `feed_cache_${region}_${language}`.

The page refetches the committed JSON about every 5 minutes without a full reload.

### Client-side bookmarking

“Save” stores the story and an optional note in `localStorage` under `signal-saved`. That data stays in the browser that created it. Clearing site data removes it.

The page also contains a Google sign-in path that syncs saved items through the Cloudflare Worker. The worker account is separate from this repository. See [TRANSFER.md](TRANSFER.md).

### Custom topic configuration via localStorage

The topic bar filters the feed into verticals: All News, Software & Dev, AI & Research, Chips & Silicon, Gaming & Consoles, Space & Rockets, Cybersecurity, Gadgets & Hardware, Technology, Reviews, and Community. Library filters cover hardware-only and saved items. Hash routes such as `#papers` and `#saved` open the matching filter.

Two preferences that change the live news edition are stored in `localStorage`:

| Key | What it stores |
| --- | --- |
| `region` | Edition, for example `US` |
| `language` | UI and feed language, for example `en-US` |

The interface is translated for en-US, es-419, fr, de, ja, pt-BR, hi, ko, zh-CN, it, and nl. Headlines stay in the language of the source.

Operators change which feeds exist by editing the fetch scripts (see [Customize sources](#customize-sources)). That configuration lives in the repository, not in a visitor’s browser.

Other browser keys:

| Key | What it stores |
| --- | --- |
| `signal-theme` | Light or dark theme |
| `signal-saved` | Bookmarks and notes |
| `feed_cache_${region}_${language}` | Live news cache, 5 minutes |
| `techDashboardRecents` | Up to five recently opened items |
| `signal-auth-token` | Worker session, only after sign-in |

### Skeleton screen loading

While the first feed is loading, the dashboard shows a pulsing skeleton grid (`.skeleton-grid`). The skeleton is removed when stories arrive. If nothing can be shown, the status line clears and an error banner offers Retry Connection.

### Privacy and analytics

The site runs no Google Analytics, no advertising pixels and no consent-gated scripts. The static build injects one cookieless Cloudflare Web Analytics beacon on every landing page when `analytics.cloudflareBeaconToken` is set (see `cloudflareBeacon()` in `scripts/build-static-pages.js`). If Cloudflare Pages injects its own beacon automatically, leave the token empty to keep one beacon per page. The beacon uses no cookies or local storage. There is no cookie banner. `public/_headers` sets the CSP, security headers and cache rules.

### Email capture and subscriber widget

The homepage hero, guide content-upgrade boxes, newsletter cards and the Signal Engine Workload Report use a one-field inline form (`public/assets/signup.js`) that sends JSON to `/form/subscribe`, a Cloudflare Pages Function (`functions/form/subscribe.js`). The standalone `signal-sync` Worker owns `/api/*` on the live domain, so the signup Function lives under `/form/`. The function validates the email, silently accepts honeypot spam, and forwards the signup server-to-server to the beehiiv API v2. Each form sends UTM parameters (`utm_source=signaltechnews`; `home_hero`, `guide_<slug>`, `engine_report` and similar mediums). The form shows success only when the function returns `2xx` with `{ ok: true }`; on any failure it shows the error and a direct beehiiv subscribe link. Set `BEEHIIV_API_KEY` and `BEEHIIV_PUBLICATION_ID` in Cloudflare Pages → Settings → Environment variables for Production and Preview. Without both values the function returns `503` and the form shows an error. On a guide upgrade submit and on the Signal Engine report submit, the browser also downloads an instant Markdown summary after a successful signup. beehiiv stores the subscriber list and sends the welcome email. Set the beehiiv welcome email to deliver the AI Engineering Decision Checklists PDF.

### Monetization settings

Edit [data/monetization.json](data/monetization.json), run `npm run build:pages -- --offline`, and commit the config and regenerated `public/` files. Cloudflare Pages serves the committed output.

| Field | Value |
| --- | --- |
| `contactEmail` | `desk@signaltechnews.com` inbox for contact links, checkout requests, privacy requests and the site footer. Route it to Gmail with Cloudflare Email Routing. |
| `analytics.cloudflareBeaconToken` | Optional Web Analytics site token from the manual setup for `signaltechnews.com`. Turn off Cloudflare’s automatic beacon injection when using this field so each page has a single beacon. |
| `sponsorPackages.featuredDevTool.checkoutUrl`, `sponsorPackages.inFeed.checkoutUrl`, `sponsorPackages.fullSignal.checkoutUrl` | Gumroad product URLs for the $99, $149, and $249 packages. The build adds `wanted=true` for direct checkout. An empty link uses a prefilled email for that package. |
| `activeSponsors` | Set `sidebar`, `inFeed` or `digest` to `null` or to an object with `name`, an HTTPS `url` and an optional `tagline`. The digest slot appears on the latest edition and the digest index. |
| `toolkit.subscribeUrl`, `toolkit.subscribeEmbedUrl` | The beehiiv signup page and form embed for the Friday Signal Briefing. Both are set to the existing publication. |
| `toolkit.checkoutUrl`, `toolkit.price` | The paid pack’s Gumroad product URL and displayed price ($29). An empty link uses a prefilled email request. |
| `affiliateStack[].affiliateUrl` | Approved affiliate URL for a tool. Entries show their official reference links by default. `affiliateStack[].guideSlugs` controls which original guides include an entry. `affiliateStack[].key` matches a provider's `monetizationKey` in the Engine pricing config. |

The digest placement appears on the current Signal Weekly digest. Remove an entry and rebuild when its campaign ends. Schedule paid Friday features and mentions in the beehiiv issue and label them **Sponsored**.

Configure the beehiiv welcome email to deliver [AI Engineering Decision Checklists](https://signaltechnews.com/assets/ai-engineering-decision-checklists.pdf). The [print source](content/toolkit/ai-engineering-decision-checklists.html) lives in the repository. Attach the complete paid pack to its Gumroad product before publishing its link.

Signal Engine uses [data/engine-pricing.json](data/engine-pricing.json) for its reference prices, sources, and capacity assumptions. The static build validates the config and publishes it alongside `public/engine.html`. Commit both generated files when updating the benchmarks.

### SEO, sharing, and install metadata

- Self-referencing canonicals on every page; publication branding is “Friday Signal Briefing · Signal Tech” in titles, meta tags and headers.
- Per-page Open Graph and Twitter Card images (1200×630 PNGs under `public/assets/og-*.png`) generated for the homepage, `/engine`, `/feed`, guides and archive pages. The Twitter card is `summary_large_image`.
- JSON-LD: publication graph on the homepage and archive pages, `Article` on guides, `SoftwareApplication` on `/engine`.
- `public/robots.txt` allows all agents and points at the sitemap.
- `public/sitemap.xml` lists the homepage, `/engine`, `/feed`, `/toolkit`, every guide, issue, digest and site page. `public/feed.xml` is the RSS feed.
- `public/site.webmanifest` plus SVG, 32, 180, 192, and 512 icons.

These tags are implemented in the repository. A numeric SEO audit score is not stored here. Attach a fresh audit before using a score in a sales listing.

## File structure

```
signal-tech/
├── public/                     GitHub Pages publish directory
│   ├── index.html              Static homepage (hero signup, guides, Engine showcase)
│   ├── feed.html               Live Feed dashboard (/feed)
│   ├── digests.html            Weekly digest browser
│   ├── privacy.html            Privacy Policy
│   ├── terms.html              Terms of Service
│   ├── toolkit.html            Engineering Toolkit landing page
│   ├── feed-cache.js           5-minute live-feed cache
│   ├── recent-items.js         Recent-item list
│   ├── ui-i18n.js              Interface translations
│   ├── robots.txt
│   ├── sitemap.xml
│   ├── site.webmanifest
│   ├── assets/                 Social preview, favicon, PWA icons
│   ├── data/                   news.json, papers.json, reviews.json, reddit.json
│   └── digests/                Generated weekly digest JSON
├── scripts/
│   ├── fetch-all.js            Runs the fetchers, then summarize
│   ├── fetch-news.js           News RSS, including Google News editions
│   ├── fetch-papers.js         arXiv API
│   ├── fetch-reviews.js        Review RSS
│   ├── fetch-reddit.js         Reddit public JSON
│   ├── summarize.js            Optional “why it matters” notes
│   ├── generate-digest.js      Weekly digest and thread version
│   └── lib/                    Excerpt, image, and locale helpers
├── functions/form/subscribe.js  Pages Function for the inline signup forms
├── cloudflare-worker/          Optional sync and news proxy (separate account)
├── .github/workflows/
│   ├── deploy-pages.yml        Publishes public/ on every push to main
│   ├── update-data.yml         cron: 0 */3 * * *  (every 3 hours UTC)
│   └── generate-digest.yml     cron: 0 14 * * 1   (Monday 14:00 UTC)
├── test/                       Node tests. Browser suite needs Firefox.
├── package.json
├── TRANSFER.md
└── LISTING_TEMPLATE.md
```

`npm run fetch:all` exits with an error only when the news fetch fails, so a later source error does not block the data commit. `fetch-papers.js` calls arXiv at `https://export.arxiv.org`.

## Local setup

Requirements: Node.js 20 (the version used in GitHub Actions) and npm.

```bash
npm install
npm run fetch:all    # writes live JSON into public/data/
npm run serve        # http://localhost:8080
```

`npm run serve` uses `npx http-server` and does not need a global install. Sample JSON in `public/data/` lets the page render before the first fetch.

Other commands:

| Command | Purpose |
| --- | --- |
| `npm run fetch:news` | News only |
| `npm run fetch:papers` | arXiv only |
| `npm run fetch:reviews` | Reviews only |
| `npm run fetch:reddit` | Reddit only |
| `npm run summarize` | Optional LLM notes on existing JSON |
| `npm run digest` | Write a digest into `public/digests/` |
| `npm test` | Node tests. Skips `test/browser.test.js` when Firefox and geckodriver are absent |

On localhost, the live news request goes to the same origin’s `/api/news`. The production page uses the Cloudflare Worker.

## Customize sources

- News and reviews: `FEEDS` in `scripts/fetch-news.js` and `scripts/fetch-reviews.js`. Any RSS or Atom URL works.
- Papers: `CATEGORIES` in `scripts/fetch-papers.js`. The [arXiv taxonomy](https://arxiv.org/category_taxonomy) lists the codes.
- Reddit: `SUBREDDITS` in `scripts/fetch-reddit.js`. Change `USER_AGENT` so it identifies the new operator. Reddit rate-limits generic agents.
- Hardware badge: `HARDWARE_KEYWORDS` in the script block of `public/index.html`.
- Visual design: CSS variables and later `<style>` blocks in `public/index.html`. Later blocks override earlier ones. Desktop layout starts at `min-width: 801px`. The mobile drawer is `max-width: 800px`.

### Optional summaries and digests

`scripts/summarize.js` and `scripts/generate-digest.js` try Groq when `GROQ_API_KEY` is set, then Anthropic when `ANTHROPIC_API_KEY` is set. With neither key, summaries stay as the source excerpts and the digest falls back to a rule-based write-up. The workflows already pass both secrets through. Add them under Settings → Secrets and variables → Actions. Rotate them when ownership changes.

## Deployment

### GitHub Pages

The repository is already configured this way.

1. Settings → Pages → Build and deployment → Source: **GitHub Actions**.
2. `.github/workflows/deploy-pages.yml` uploads `public/` and deploys it on every push to `main`, and when someone runs the workflow by hand.
3. `.github/workflows/update-data.yml` refreshes `public/data/` every 3 hours. That commit triggers a new Pages deploy.
4. `.github/workflows/generate-digest.yml` refreshes `public/digests/` on Mondays at 14:00 UTC.
5. Either data workflow can be run from the Actions tab (`workflow_dispatch`).
6. `.github/workflows/publish-issue-pages.yml` publishes issue pages on Fridays after the 09:00 Europe/Warsaw send, with later slots that day for retries and manual runs via `workflow_dispatch`.

The project URL is `https://<owner>.github.io/<repo>/`. It is currently `https://primetimeplayer.github.io/signal-tech/`. Renaming the repository or transferring it to another owner changes that URL. A custom domain is not configured. Mapping one is in [TRANSFER.md](TRANSFER.md).

### Netlify, Vercel, or Cloudflare Pages

Connect the repository and set the publish directory to `public`. There is no frontend build command. Keep `update-data.yml` so fresh JSON is committed and the host redeploys.

## Operating notes

Every bundled source uses RSS or a public API. Feeds are the stable way to aggregate these sites. Before adding a source that has no feed, read its `robots.txt` and terms, and keep the fetch interval on the order of hours.

After a custom domain or a repository rename, update the absolute URLs in the canonical tags, `public/sitemap.xml`, `public/robots.txt`, Open Graph image tags, and the JSON-LD blocks. They currently use `https://primetimeplayer.github.io/signal-tech/`.

## License

Copyright (c) 2026 Signal Tech. All rights reserved. The source code, design, text, logo and branding in this repository may not be copied, modified, redistributed or used to create another website or product without prior written permission. Viewing the code on GitHub does not grant any licence. Contact: desk@signaltechnews.com
