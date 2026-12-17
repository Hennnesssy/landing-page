import { CONFIG } from '../config.js';

let scriptPromise;
let widgetId = null;
let token = '';

function loadScript() {
  scriptPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = resolve;
    s.onerror = () => { scriptPromise = null; reject(new Error('Turnstile failed to load')); };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

export async function initTurnstile(container, { onChange } = {}) {
  if (!CONFIG.turnstileSiteKey) return false; // captcha disabled on the client
  try {
    await loadScript();
    widgetId = window.turnstile.render(container, {
      sitekey: CONFIG.turnstileSiteKey,
      theme: 'dark',
      callback: (t) => { token = t; onChange?.(true); },
      'expired-callback': () => { token = ''; onChange?.(false); },
      'error-callback': () => { token = ''; onChange?.(false); },
    });
    return true;
  } catch {
    return false;
  }
}

export const getTurnstileToken = () => token;
export const hasTurnstile = () => widgetId !== null;

export function resetTurnstile() {
  token = '';
  if (widgetId !== null) window.turnstile.reset(widgetId);
}
