import { validate, clean } from './validation.js';
import { fetchFormToken, submitLead, ApiError } from './api.js';
import { initTurnstile, getTurnstileToken, hasTurnstile, resetTurnstile } from './turnstile.js';

const TOKEN_MAX_AGE_MS = 60 * 60 * 1000; // refresh a stale token before submitting

export function initContactForm() {
  const form = document.getElementById('contact-form');
  const btn = document.getElementById('submit-btn');
  const status = document.getElementById('form-status');
  const counter = document.getElementById('msg-count');
  const msg = form.elements.message;

  let formToken = '';
  let tokenAt = 0;
  let submitting = false;

  const loadToken = async () => {
    try {
      const { token } = await fetchFormToken();
      formToken = token;
      tokenAt = Date.now();
    } catch { formToken = ''; }
  };
  loadToken();
  initTurnstile(document.getElementById('turnstile'));

  msg.addEventListener('input', () => { counter.textContent = msg.value.length; });

  const errorEl = (field) => form.querySelector(`[data-error-for="${field}"]`);
  const setFieldError = (field, text) => {
    const el = errorEl(field);
    if (el) el.textContent = text || '';
    const input = form.elements[field];
    if (input && 'setAttribute' in input) {
      if (text) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
    }
  };
  const clearErrors = () => {
    ['name', 'phone', 'telegram', 'message', 'consent', 'captcha'].forEach((f) => setFieldError(f, ''));
    setStatus('');
  };
  const setStatus = (text, isError = false) => {
    status.textContent = text;
    status.classList.toggle('is-error', Boolean(text) && isError);
  };
  const setLoading = (on) => {
    submitting = on;
    btn.disabled = on;
    btn.classList.toggle('is-loading', on);
    btn.querySelector('.btn__label').textContent = on ? 'Sending…' : 'Send request';
  };

  // Clear a field's error as soon as the user edits it
  form.addEventListener('input', (e) => {
    const n = e.target.name;
    if (n === 'phone' || n === 'telegram') { setFieldError('phone', ''); setFieldError('telegram', ''); }
    else if (n) setFieldError(n, '');
  });

  const values = () => ({
    name: form.elements.name.value,
    phone: form.elements.phone.value,
    telegram: form.elements.telegram.value,
    preferredTime: form.elements.preferredTime.value,
    message: form.elements.message.value,
    consent: form.elements.consent.checked,
    website: form.elements.website.value,
  });

  function showApiError(err) {
    if (!(err instanceof ApiError)) return setStatus('Something went wrong. Please try again.', true);
    if (err.status === 429) {
      const mins = err.retryAfter ? Math.max(1, Math.ceil(err.retryAfter / 60)) : null;
      return setStatus(`Too many requests. Please try again ${mins ? `in about ${mins} min` : 'later'}.`, true);
    }
    if (err.code === 'NETWORK' || err.code === 'TIMEOUT') {
      return setStatus('Can’t reach the server. Check your connection and try again.', true);
    }
    if (err.code === 'CAPTCHA_FAILED') {
      setFieldError('captcha', 'Captcha check failed. Please try again.');
      return resetTurnstile();
    }
    if (err.status === 400) {
      let mapped = false;
      for (const [field, text] of Object.entries(err.fields || {})) {
        if (errorEl(field)) { setFieldError(field, text); mapped = true; }
      }
      return mapped ? setStatus('Please check the highlighted fields.', true)
                    : setStatus(err.message || 'Please check the form and try again.', true);
    }
    setStatus('Server error. Please try again in a few minutes.', true);
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submitting) return;
    clearErrors();

    const v = values();
    const errors = validate(v);
    if (hasTurnstile() && !getTurnstileToken()) errors.captcha = 'Please complete the captcha.';
    const keys = Object.keys(errors);
    if (keys.length) {
      keys.forEach((k) => setFieldError(k, errors[k]));
      form.elements[keys.find((k) => form.elements[k])]?.focus();
      return;
    }

    setLoading(true);
    try {
      if (!formToken || Date.now() - tokenAt > TOKEN_MAX_AGE_MS) await loadToken();
      await submitLead({
        name: clean(v.name),
        phone: clean(v.phone) || undefined,
        telegram: clean(v.telegram) || undefined,
        preferredTime: v.preferredTime,
        message: v.message.trim() || undefined,
        consent: true,
        website: v.website,
        formToken,
        captchaToken: getTurnstileToken() || undefined,
      });
      showSuccess();
    } catch (err) {
      showApiError(err);
      if (hasTurnstile() && err?.code !== 'CAPTCHA_FAILED') resetTurnstile(); // tokens are single-use
    } finally {
      setLoading(false);
    }
  });

  function showSuccess() {
    const original = [...form.children];
    original.forEach((el) => { el.hidden = true; });
    const box = document.createElement('div');
    box.className = 'success';
    box.innerHTML = '<h3>Request sent!</h3><p>Thanks — an administrator will contact you shortly.</p>';
    const again = document.createElement('button');
    again.type = 'button';
    again.className = 'btn';
    again.textContent = 'Send another request';
    again.addEventListener('click', () => {
      box.remove();
      original.forEach((el) => { el.hidden = false; });
      form.reset();
      counter.textContent = '0';
      resetTurnstile();
      loadToken();
    });
    box.appendChild(again);
    form.appendChild(box);
    box.setAttribute('tabindex', '-1');
    box.focus();
  }
}
