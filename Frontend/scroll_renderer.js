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
    this.packetInterval = 0;
  }

  softBrake() {
    this.pending *= 0.25;
    if (Math.abs(this.pending) < 0.2) this.reset();
  }

  _staleMs() {
    return this.packetInterval ? Math.min(260, Math.max(180, this.packetInterval * 4)) : 180;
  }

  push(delta) {
    if (!Number.isFinite(delta) || !this.canScroll()) { this.reset(); return; }
    const now = performance.now();
    const gap = this.lastInput ? (now - this.lastInput) : 0;
    if (gap > this._staleMs()) this.reset();
    else if (delta && gap >= 12 && gap <= 120) {
      this.packetInterval = this.packetInterval ? (0.75 * this.packetInterval + 0.25 * gap) : gap;
    }
    if (delta && this.pending * delta < 0) this.pending = 0;
    this.pending += delta;
    this.lastInput = now;
    if (this.frame == null && this.pending) this.frame = requestAnimationFrame(t => this.tick(t));
  }

  tick(now) {
    this.frame = null;
    if (!this.canScroll() || now - this.lastInput > this._staleMs()) { this.reset(); return; }
    const dt = this.lastFrame == null ? 1000 / 60 : Math.min(50, now - this.lastFrame);
    this.lastFrame = now;
    const tau = this.packetInterval ? Math.min(34, Math.max(14, this.packetInterval * 0.58)) : 14;
    const amount = Math.abs(this.pending) < 0.1 ? this.pending : this.pending * (1 - Math.exp(-dt / tau));
    this.pending -= amount;
    this.apply(amount);
    if (Math.abs(this.pending) > 0.001) this.frame = requestAnimationFrame(t => this.tick(t));
    else this.reset();
  }
}
