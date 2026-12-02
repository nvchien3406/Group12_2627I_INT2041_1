// Consume each delta exactly once, spreading bursts over a few display frames.
// No velocity extrapolation: when events stop, scrolling stops too.
export class ScrollRenderer {
  constructor(apply, canScroll = () => true) {
    this.apply = apply;
    this.canScroll = canScroll;
    this.reset();
  }

  reset() {
    if (this.frame != null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.pending = 0;
    this.lastFrame = null;
    this.lastInput = 0;
  }

  push(delta) {
    if (!Number.isFinite(delta) || !this.canScroll()) { this.reset(); return; }
    const now = performance.now();
    if (now - this.lastInput > 150) this.reset();
    if (delta && this.pending * delta < 0) this.pending = 0;
    this.pending += delta;
    this.lastInput = now;
    if (this.frame == null && this.pending) this.frame = requestAnimationFrame(t => this.tick(t));
  }

  tick(now) {
    this.frame = null;
    if (!this.canScroll() || now - this.lastInput > 150) { this.reset(); return; }
    const dt = this.lastFrame == null ? 1000 / 60 : Math.min(50, now - this.lastFrame);
    this.lastFrame = now;
    const amount = Math.abs(this.pending) < 0.1 ? this.pending : this.pending * (1 - Math.exp(-dt / 12));
    this.pending -= amount;
    this.apply(amount);
    if (Math.abs(this.pending) > 0.001) this.frame = requestAnimationFrame(t => this.tick(t));
    else this.reset();
  }
}
