const pad = (n) => String(n).padStart(3, '0');

export const frameUrl = (base, i) => `${base}/frame_${pad(i)}.webp`; // i is 1-based

function loadImage(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      // decode() so the first draw doesn't stall on the main thread
      (img.decode ? img.decode() : Promise.resolve()).catch(() => {}).then(() => resolve(img));
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/**
 * Loads frames 1..count with limited concurrency.
 * Returns an array (0-based) where failed frames are replaced by the nearest loaded one.
 */
export async function preloadFrames({ base, count, onProgress, concurrency = 8 }) {
  const frames = new Array(count).fill(null);
  let next = 0;
  let done = 0;

  async function worker() {
    while (next < count) {
      const idx = next++;
      frames[idx] = await loadImage(frameUrl(base, idx + 1));
      done++;
      onProgress?.(done / count);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, count) }, worker));

  if (!frames.some(Boolean)) throw new Error('No hero frames could be loaded');
  for (let i = 0; i < count; i++) {
    if (frames[i]) continue;
    for (let d = 1; d < count && !frames[i]; d++) frames[i] = frames[i - d] || frames[i + d] || null;
  }
  return frames;
}

export const loadSingleFrame = (base, index1) => loadImage(frameUrl(base, index1));
