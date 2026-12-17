import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { CONFIG } from '../config.js';
import { CanvasSequence } from './canvas-sequence.js';
import { preloadFrames, loadSingleFrame } from './preload.js';

gsap.registerPlugin(ScrollTrigger);

const REDUCED = '(prefers-reduced-motion: reduce)';

export async function initHero() {
  const hero = document.getElementById('hero');
  const canvas = document.getElementById('hero-canvas');
  const overlay = document.getElementById('hero-overlay');
  const hint = document.getElementById('scroll-hint');
  const loader = document.getElementById('loader');
  const fill = document.getElementById('loader-fill');
  const pct = document.getElementById('loader-pct');

  const seq = new CanvasSequence(canvas);
  const last = CONFIG.frameCount - 1;

  const hideLoader = () => {
    loader.classList.add('is-done');
    setTimeout(() => loader.remove(), 600);
  };

  const showOverlayStatic = () => {
    gsap.set(overlay, { opacity: 1, y: 0 });
    overlay.classList.add('is-interactive');
    hint.remove();
  };

  // --- Reduced motion: only the last frame, no pin, no scrub ---------------
  if (window.matchMedia(REDUCED).matches) {
    const img = await loadSingleFrame(CONFIG.framesPath, CONFIG.frameCount);
    seq.setFrames(new Array(CONFIG.frameCount).fill(img));
    seq.draw(last);
    showOverlayStatic();
    hideLoader();
    let t;
    new ResizeObserver(() => {
      clearTimeout(t);
      t = setTimeout(() => { seq.resize(); seq.draw(last); }, 100);
    }).observe(canvas);
    return;
  }

  // --- Full animation -------------------------------------------------------
  let frames;
  try {
    frames = await preloadFrames({
      base: CONFIG.framesPath,
      count: CONFIG.frameCount,
      onProgress: (p) => {
        const v = Math.round(p * 100);
        fill.style.width = `${v}%`;
        pct.textContent = v;
      },
    });
  } catch (err) {
    console.error(err);
    showOverlayStatic(); // keep the page usable without the animation
    hideLoader();
    return;
  }

  seq.setFrames(frames);
  seq.draw(0);
  hideLoader();

  const state = { frame: 0 };
  let lastDrawn = -1;
  let rafId = 0;
  const render = () => {
    rafId = 0;
    const f = Math.round(state.frame);
    if (f === lastDrawn) return;
    lastDrawn = f;
    seq.draw(f);
  };

  const tl = gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: {
      trigger: hero,
      start: 'top top',
      end: CONFIG.heroScrollLength,
      pin: true,
      scrub: 0.5,
      anticipatePin: 1,
      onUpdate: (self) => overlay.classList.toggle('is-interactive', self.progress > 0.92),
    },
  });
  tl.to(state, {
    frame: last,
    duration: 1,
    snap: 'frame',
    onUpdate: () => { if (!rafId) rafId = requestAnimationFrame(render); },
  }, 0)
    .to(hint, { opacity: 0, duration: 0.08 }, 0)
    .fromTo(overlay, { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.2 }, 0.75);

  // Resize: keep the backing store crisp and re-draw the current frame
  let timer;
  let lastW = canvas.clientWidth;
  new ResizeObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      seq.resize();
      seq.draw(Math.round(state.frame));
      if (canvas.clientWidth !== lastW) {
        lastW = canvas.clientWidth;
        ScrollTrigger.refresh();
      }
    }, 120);
  }).observe(canvas);
}
