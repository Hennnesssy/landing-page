// Single place for site-wide constants. Only PUBLIC values live here.
export const CONFIG = {
  clubName: 'NEON ARENA',
  frameCount: 90,
  // BASE_URL is '/' by default and e.g. '/landing-page/' on GitHub Pages
  framesPath: `${import.meta.env.BASE_URL}frames`,
  apiBase: '/api',
  // Static demo (Vercel / GitHub Pages): no backend, the form is simulated in the browser
  demo: import.meta.env.VITE_DEMO === 'true',
  turnstileSiteKey: import.meta.env.VITE_TURNSTILE_SITE_KEY || '',
  heroScrollLength: '+=250%',
};
