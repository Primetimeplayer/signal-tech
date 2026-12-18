/* Cloudflare Pages Function: POST /form/subscribe
   Receives the site's inline signup forms on our own domain, validates the
   payload and forwards the subscription server-to-server to the beehiiv API v2.
   Environment variables: BEEHIIV_API_KEY and BEEHIIV_PUBLICATION_ID
   (BEEHIIV_PUB_ID is also accepted as an alias). */

const BEEHIIV_API = 'https://api.beehiiv.com/v2/publications';
const EMAIL_MAX = 254;
const HONEYPOT_FIELDS = ['website', 'company'];
const FIELD_LIMITS = {
  utm_source: 255,
  utm_medium: 255,
  utm_campaign: 255,
  utm_content: 500,
  referring_site: 255,
};
const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=UTF-8',
  'Cache-Control': 'no-store',
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function isValidEmail(value) {
  if (typeof value !== 'string') return false;
  if (value.length === 0 || value.length > EMAIL_MAX) return false;
  const at = value.indexOf('@');
  if (at <= 0 || at !== value.lastIndexOf('@')) return false;
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  if (local.length > 64) return false;
  if (!/^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+$/.test(local)) return false;
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i.test(domain);
}

async function readPayload(request) {
  const type = (request.headers.get('content-type') || '').toLowerCase();
  if (type.includes('application/json')) {
    try {
      const data = await request.json();
      return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch (err) {
      return {};
    }
  }
  if (type.includes('application/x-www-form-urlencoded') || type.includes('multipart/form-data')) {
    try {
      const form = await request.formData();
      const data = {};
      for (const [key, value] of form.entries()) {
        if (typeof value === 'string') data[key] = value;
      }
      return data;
    } catch (err) {
      return {};
    }
  }
  // Missing or unexpected content type: accept JSON that parses, else form data.
  try {
    const text = await request.text();
    if (!text) return {};
    try {
      const data = JSON.parse(text);
      return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch (err) {
      const params = new URLSearchParams(text);
      return Object.fromEntries(params.entries());
    }
  } catch (err) {
    return {};
  }
}

function cleanField(payload, name) {
  const value = payload[name];
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, FIELD_LIMITS[name] || 255);
}

function defaultReferringSite(request) {
  for (const header of ['origin', 'referer']) {
    const value = request.headers.get(header);
    if (!value) continue;
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' || url.protocol === 'http:') return url.hostname.slice(0, 255);
    } catch (err) {
      // Ignore malformed headers.
    }
  }
  return undefined;
}

function upstreamErrorMessage(body) {
  if (!body || typeof body !== 'object') return '';
  const candidates = [
    body.error?.message,
    typeof body.error === 'string' ? body.error : '',
    Array.isArray(body.errors) ? body.errors[0]?.message ?? body.errors[0] : '',
    body.message,
    body.detail,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 200);
    }
  }
  return '';
}

async function readUpstreamError(response) {
  try {
    const text = await response.text();
    if (!text) return '';
    try {
      return upstreamErrorMessage(JSON.parse(text));
    } catch (err) {
      return '';
    }
  } catch (err) {
    return '';
  }
}

export async function onRequestPost({ request, env }) {
  const payload = await readPayload(request);

  // Honeypot: bots fill hidden fields. Pretend success and skip beehiiv.
  for (const field of HONEYPOT_FIELDS) {
    if (typeof payload[field] === 'string' && payload[field].trim()) {
      return json({ ok: true }, 200);
    }
  }

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  if (!isValidEmail(email)) {
    return json({ ok: false, error: 'Enter a valid email address.' }, 400);
  }

  const apiKey = typeof env?.BEEHIIV_API_KEY === 'string' ? env.BEEHIIV_API_KEY.trim() : '';
  const publicationId = typeof env?.BEEHIIV_PUBLICATION_ID === 'string' && env.BEEHIIV_PUBLICATION_ID.trim()
    ? env.BEEHIIV_PUBLICATION_ID.trim()
    : (typeof env?.BEEHIIV_PUB_ID === 'string' ? env.BEEHIIV_PUB_ID.trim() : '');
  if (!apiKey || !publicationId || !/^[A-Za-z0-9_-]+$/.test(publicationId)) {
    return json({ ok: false, error: 'Subscription service not configured yet.' }, 503);
  }

  const body = {
    email,
    reactivate_existing: true,
    send_welcome_email: true,
  };
  for (const name of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']) {
    const value = cleanField(payload, name);
    if (value) body[name] = value;
  }
  const referringSite = cleanField(payload, 'referring_site') || defaultReferringSite(request);
  if (referringSite) body.referring_site = referringSite;

  let upstream;
  try {
    upstream = await fetch(`${BEEHIIV_API}/${encodeURIComponent(publicationId)}/subscriptions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
    });
  } catch (err) {
    return json({ ok: false, error: 'We could not reach the subscription service. Try again in a moment.' }, 502);
  }

  if (upstream.ok) {
    return json({ ok: true }, 200);
  }

  const status = Number.isInteger(upstream.status) ? upstream.status : 502;
  const detail = await readUpstreamError(upstream);
  if (status === 400 || status === 409 || status === 422) {
    return json({
      ok: false,
      error: detail || 'We could not subscribe that email address. Check it and try again.',
    }, status);
  }
  if (status === 429) {
    return json({
      ok: false,
      error: 'Too many signup attempts right now. Wait a minute and try again.',
    }, 429);
  }
  return json({
    ok: false,
    error: 'The subscription service is unavailable right now. Try again in a moment.',
  }, status >= 500 && status <= 599 ? status : 502);
}
