import { CONFIG } from '../config.js';

export class ApiError extends Error {
  constructor({ status = 0, code = 'UNKNOWN', message = '', fields, retryAfter }) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.retryAfter = retryAfter;
  }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Demo mode: nothing is sent anywhere, the request is just acknowledged.
async function demoRequest(path) {
  await wait(600);
  return path === '/form-token' ? { token: 'demo' } : { ok: true };
}

async function request(path, options = {}, timeoutMs = 15000) {
  if (CONFIG.demo) return demoRequest(path);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(`${CONFIG.apiBase}${path}`, { ...options, signal: ctrl.signal });
  } catch (e) {
    throw new ApiError({ code: e.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK' });
  } finally {
    clearTimeout(timer);
  }

  let body = null;
  try { body = await res.json(); } catch { /* non-JSON body */ }

  if (!res.ok) {
    const retry = Number(res.headers.get('Retry-After'));
    throw new ApiError({
      status: res.status,
      code: body?.error?.code || 'HTTP_ERROR',
      message: body?.error?.message || '',
      fields: body?.error?.fields,
      retryAfter: Number.isFinite(retry) && retry > 0 ? retry : undefined,
    });
  }
  return body;
}

export const fetchFormToken = () => request('/form-token');

export const submitLead = (payload) =>
  request('/leads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
