/* Signal Tech — one-field inline signup forms.
   Posts JSON to the same-origin Cloudflare Pages Function at /form/subscribe,
   which forwards the signup to the beehiiv API. The UI only shows success when
   the function returns 2xx with { ok: true }. On any failure it shows an error
   with a direct link to the beehiiv subscribe page. */
(function () {
  'use strict';

  var DEFAULT_ACTION = '/form/subscribe';
  var FALLBACK_URL = 'https://dailysignaltech.beehiiv.com/';
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  var CONTACT = 'desk@signaltechnews.com';

  function statusOf(form) {
    return form.querySelector('.signup-status');
  }

  function fallbackHref(form) {
    var raw = form.dataset.fallbackUrl || FALLBACK_URL;
    try {
      var target = new URL(raw, window.location.href);
      var medium = form.dataset.source || (form.querySelector('[name="utm_medium"]') || {}).value || 'signup_fallback';
      var campaign = form.dataset.campaign || (form.querySelector('[name="utm_campaign"]') || {}).value || 'signup_box';
      target.searchParams.set('utm_source', 'signaltechnews');
      target.searchParams.set('utm_medium', medium);
      target.searchParams.set('utm_campaign', campaign);
      return target.href;
    } catch (err) {
      return raw;
    }
  }

  function setState(form, state, message, withFallback) {
    form.dataset.state = state;
    form.classList.toggle('is-loading', state === 'loading');
    form.classList.toggle('is-success', state === 'success');
    form.classList.toggle('is-error', state === 'error');
    var button = form.querySelector('[type="submit"]');
    if (button) {
      if (!button.dataset.label) button.dataset.label = button.textContent;
      button.disabled = state === 'loading';
      button.textContent = state === 'loading' ? (form.dataset.loadingLabel || 'Sending…') : button.dataset.label;
      button.hidden = state === 'success';
    }
    var input = form.querySelector('input[type="email"]');
    if (input && state === 'success') input.hidden = true;
    var status = statusOf(form);
    if (!status) return;
    status.textContent = message || '';
    if (state === 'error' && withFallback && form.dataset.errorFallback !== 'off') {
      var doc = form.ownerDocument;
      status.appendChild(doc.createTextNode(' Or '));
      var link = doc.createElement('a');
      link.href = fallbackHref(form);
      link.rel = 'noopener';
      link.textContent = 'subscribe directly on beehiiv';
      status.appendChild(link);
      status.appendChild(doc.createTextNode(', or email '));
      var mail = doc.createElement('a');
      mail.href = 'mailto:' + CONTACT + '?subject=Subscribe%20to%20Friday%20Signal%20Briefing';
      mail.textContent = CONTACT;
      status.appendChild(mail);
      status.appendChild(doc.createTextNode('.'));
    }
  }

  function payload(form, email) {
    var data = { email: email };
    var names = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'referring_site'];
    for (var i = 0; i < names.length; i++) {
      var field = form.querySelector('[name="' + names[i] + '"]');
      if (field && typeof field.value === 'string' && field.value.trim()) {
        data[names[i]] = field.value.trim();
      }
    }
    if (!data.utm_source) data.utm_source = 'signaltechnews';
    if (!data.utm_medium) data.utm_medium = form.dataset.medium || form.dataset.source || 'inline_form';
    if (!data.utm_campaign) data.utm_campaign = form.dataset.campaign || 'signup_box';
    if (!data.referring_site && typeof window !== 'undefined' && window.location && window.location.hostname) {
      data.referring_site = window.location.hostname;
    }
    var honeypot = form.querySelector('[name="website"]');
    data.website = honeypot ? honeypot.value : '';
    return data;
  }

  function submit(form) {
    if (form.dataset.state === 'loading') return;
    var input = form.querySelector('input[type="email"]');
    var email = input ? input.value.trim() : '';
    if (!EMAIL.test(email)) {
      setState(form, 'error', 'Enter a valid email address.', false);
      if (input) input.focus();
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setState(form, 'error', 'You look offline. Reconnect and try again.', false);
      return;
    }
    var action = form.getAttribute('action') || DEFAULT_ACTION;
    var success = form.dataset.successMessage || 'You are in. Check your inbox for the Friday Signal Briefing.';
    setState(form, 'loading', '');
    var request;
    try {
      request = fetch(action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload(form, email)),
      });
    } catch (err) {
      setState(form, 'error', 'We could not send that right now.', true);
      return;
    }
    Promise.resolve(request).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        return { response: response, data: data && typeof data === 'object' ? data : {} };
      });
    }).then(function (result) {
      if (result.response && result.response.ok && result.data.ok === true) {
        setState(form, 'success', success, false);
        form.dispatchEvent(new CustomEvent('signal:signup', {
          bubbles: true,
          detail: {
            email: email,
            source: form.dataset.source || '',
            campaign: form.dataset.campaign || '',
          },
        }));
        return;
      }
      var detail = typeof result.data.error === 'string' && result.data.error.trim()
        ? result.data.error.trim()
        : 'We could not subscribe that address right now. Try again in a moment.';
      setState(form, 'error', detail, true);
    }).catch(function () {
      setState(form, 'error', 'We could not reach the subscribe service. Try again in a moment.', true);
    });
  }

  function bind(form) {
    if (!form || form.dataset.signupBound === '1') return;
    form.dataset.signupBound = '1';
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      submit(form);
    });
    var input = form.querySelector('input[type="email"]');
    if (input) input.addEventListener('input', function () {
      if (form.dataset.state === 'error') setState(form, 'idle', '', false);
    });
  }

  function bindAll(root) {
    var forms = (root || document).querySelectorAll('form[data-signup-form]');
    for (var i = 0; i < forms.length; i++) bind(forms[i]);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { bindAll(); });
  else bindAll();

  window.SignalSignup = { bindAll: bindAll, submit: submit };
})();
