const BG = '#070B1F';
// The keyboard covers ~71% of the frame width. On narrow (portrait) screens a pure
// "cover" crop would show only a slice of it, so we cap the zoom to keep the keyboard
// at most ~105% of the viewport width. Leftover bands are blended in by the vignette.
const KEYBOARD_FRACTION = 0.71;
const MAX_KEYBOARD_FILL = 1.05;
const MAX_DPR = 2;

export class CanvasSequence {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.frames = [];
    this.current = 0;
    this.cssW = 0;
    this.cssH = 0;
    this.resize();
  }

  setFrames(frames) { this.frames = frames; }

  /** Syncs the backing store with CSS size * DPR. Returns true if the size changed. */
  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const bw = Math.round(w * dpr);
    const bh = Math.round(h * dpr);
    const changed = w !== this.cssW || h !== this.cssH;
    this.cssW = w;
    this.cssH = h;
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw;
      this.canvas.height = bh;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.imageSmoothingQuality = 'high';
    return changed;
  }

  draw(index = this.current) {
    this.current = index;
    const img = this.frames[index];
    const { ctx, cssW: cw, cssH: ch } = this;
    if (!img || !cw || !ch) return;

    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    let scale = Math.max(cw / iw, ch / ih); // cover
    const maxScale = (MAX_KEYBOARD_FILL * cw) / (KEYBOARD_FRACTION * iw);
    scale = Math.min(scale, Math.max(maxScale, cw / iw));

    const dw = iw * scale;
    const dh = ih * scale;
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, cw, ch);
    const x = (cw - dw) / 2;
    const y = (ch - dh) / 2;
    ctx.drawImage(img, x, y, dw, dh);
    this.feather(x, y, dw, dh);
  }

  /**
   * When the frame doesn't reach the canvas edge (narrow/portrait screens) its borders would be
   * visible as a rectangle. Fade each such edge into the page background.
   */
  feather(x, y, w, h) {
    const { ctx, cssW: cw, cssH: ch } = this;
    const f = Math.min(w, h) * 0.22;
    const edge = (inside, x0, y0, x1, y1, rx, ry, rw, rh) => {
      if (!inside) return;
      const g = ctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, BG);
      g.addColorStop(1, 'rgba(7,11,31,0)');
      ctx.fillStyle = g;
      ctx.fillRect(rx, ry, rw, rh);
    };
    edge(y > 0.5, 0, y, 0, y + f, x, y, w, f);                         // top
    edge(y + h < ch - 0.5, 0, y + h, 0, y + h - f, x, y + h - f, w, f); // bottom
    edge(x > 0.5, x, 0, x + f, 0, x, y, f, h);                         // left
    edge(x + w < cw - 0.5, x + w, 0, x + w - f, 0, x + w - f, y, f, h); // right
  }
}
