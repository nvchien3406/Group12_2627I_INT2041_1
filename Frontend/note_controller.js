import {strokeHit} from './annotation_store.js';

export class NoteController {
  constructor(stage, store, onHint = () => {}) {
    this.stage = stage;
    this.store = store;
    this.onHint = onHint;
    this.enabled = false;
    this.tool = 'pen';
    this.color = '#e53935';
    this.width = 2;
    this.page = 0;
    this.active = null;
    this.ready = false;
    this.frame = null;
    this.expiry = null;
    stage.addEventListener('scroll', () => this.pauseLive(), {passive: true});
    window.addEventListener('scroll', () => this.pauseLive(), {passive: true});
  }

  mount({surface, canvas, viewport, pageNumber}) {
    this.pauseLive();
    this.page = pageNumber;
    this.viewport = viewport;
    this.canvas = canvas;
    this.overlay = document.createElement('canvas');
    this.overlay.className = 'note-layer';
    this.overlay.width = canvas.width;
    this.overlay.height = canvas.height;
    this.overlay.style.width = `${viewport.width}px`;
    this.overlay.style.height = `${viewport.height}px`;
    this.cursor = document.createElement('div');
    this.cursor.className = 'note-cursor';
    this.cursor.setAttribute('aria-hidden', 'true');
    this.cursor.hidden = true;
    surface.append(this.overlay, this.cursor);
    this.overlay.addEventListener('pointerdown', e => this.mouseDown(e));
    this.overlay.addEventListener('pointermove', e => this.mouseMove(e));
    this.overlay.addEventListener('pointerup', () => this.pauseLive());
    this.overlay.addEventListener('pointercancel', () => this.pauseLive());
    this.overlay.addEventListener('lostpointercapture', () => this.pauseLive());
    this.overlay.addEventListener('pointerleave', () => { if (!this.active) this.hideCursor(); });
    this.setEnabled(this.enabled);
    this.redraw();
  }

  setEnabled(enabled) {
    this.pauseLive();
    this.enabled = enabled;
    if (this.overlay) this.overlay.style.pointerEvents = enabled ? 'auto' : 'none';
  }

  setTool(tool, color = this.color, width = this.width) {
    this.pauseLive();
    this.tool = tool;
    this.color = color;
    this.width = width;
  }

  hideCursor() { if (this.cursor) this.cursor.hidden = true; }

  pauseLive() {
    clearTimeout(this.expiry);
    this.finish();
    this.ready = false;
    this.hideCursor();
    if (this.enabled) this.onHint('Đã nhấc bút · Di chuyển ngón trỏ; tách hai ngón rồi chụm lại để viết tiếp.');
  }

  // Map into the visible part of the PDF canvas, not the surrounding toolbar/padding.
  mapHand(x, y) {
    const c = this.canvas.getBoundingClientRect(), s = this.stage.getBoundingClientRect();
    const left = Math.max(0, c.left, s.left + this.stage.clientLeft);
    const top = Math.max(0, c.top, s.top + this.stage.clientTop);
    const right = Math.min(window.innerWidth, c.right, s.left + this.stage.clientLeft + this.stage.clientWidth);
    const bottom = Math.min(window.innerHeight, c.bottom, s.top + this.stage.clientTop + this.stage.clientHeight);
    if (right <= left || bottom <= top) return null;
    return [left + x * (right - left) - c.left, top + y * (bottom - top) - c.top];
  }

  showCursor(point, drawing) {
    this.cursor.hidden = false;
    this.cursor.style.left = `${point[0]}px`;
    this.cursor.style.top = `${point[1]}px`;
    this.cursor.style.setProperty('--note-color', this.color);
    const size = this.tool === 'eraser' ? 24 : Math.max(12, this.width * this.viewport.scale);
    this.cursor.style.width = this.cursor.style.height = `${size}px`;
    this.cursor.classList.toggle('drawing', drawing);
    this.cursor.classList.toggle('eraser', this.tool === 'eraser');
  }

  receive(sample) {
    if (!this.enabled || !this.canvas || this.active?.source === 'mouse') return;
    if (sample.state === 'lost' || !Number.isFinite(sample.x) || !Number.isFinite(sample.y)
        || sample.x < 0 || sample.x > 1 || sample.y < 0 || sample.y > 1) {
      this.pauseLive(); this.onHint('Mất dấu tay · Đưa ngón trỏ lại vào khung, tách hai ngón để tiếp tục.'); return;
    }
    clearTimeout(this.expiry);
    this.expiry = setTimeout(() => this.pauseLive(), 250);
    const point = this.mapHand(sample.x, sample.y);
    if (!point) { this.pauseLive(); return; }
    if (sample.state !== 'draw') {
      this.finish(); this.ready = true;
      this.onHint('Di chuyển ngón trỏ để chọn vị trí · Chụm ngón cái và trỏ để viết.');
    } else if (this.ready) {
      if (this.active && this.active.id !== sample.stroke_id) this.finish();
      if (!this.active) this.begin(point, sample.stroke_id, 'hand');
      this.append(point);
      this.onHint(this.tool === 'eraser' ? 'Đang tẩy nét · Tách hai ngón để dừng.' : 'Đang viết · Tách hai ngón để nhấc bút.');
    } else this.onHint('Tách ngón cái và trỏ trước, rồi chụm lại để bắt đầu nét mới.');
    this.showCursor(point, !!this.active);
  }

  mousePoint(event) {
    const rect = this.canvas.getBoundingClientRect();
    const point = [event.clientX - rect.left, event.clientY - rect.top];
    return point[0] >= 0 && point[1] >= 0 && point[0] <= rect.width && point[1] <= rect.height ? point : null;
  }

  mouseDown(event) {
    if (!this.enabled || event.button !== 0) return;
    const point = this.mousePoint(event);
    if (!point) return;
    event.preventDefault(); this.pauseLive();
    this.overlay.setPointerCapture(event.pointerId);
    this.begin(point, 'mouse', 'mouse');
    this.showCursor(point, true);
  }

  mouseMove(event) {
    if (!this.enabled) return;
    const point = this.mousePoint(event);
    if (!point) { this.pauseLive(); return; }
    if (this.active?.source === 'mouse') this.append(point);
    this.showCursor(point, !!this.active);
  }

  begin(point, id, source) {
    this.active = {id, source, tool: this.tool, color: this.color, width: this.width,
      points: [], remaining: this.store.get(this.page), erased: false};
    this.append(point);
  }

  append(cssPoint) {
    if (!this.active) return;
    const point = this.viewport.convertToPdfPoint(...cssPoint);
    if (this.active.tool === 'eraser') {
      const remaining = this.active.remaining.filter(stroke => !strokeHit(stroke, point, 12 / this.viewport.scale));
      this.active.erased ||= remaining.length !== this.active.remaining.length;
      this.active.remaining = remaining;
    } else {
      const previous = this.active.points.at(-1);
      if (!previous || Math.hypot(point[0] - previous[0], point[1] - previous[1]) >= .3 / this.viewport.scale)
        this.active.points.push(point);
    }
    this.scheduleRedraw();
  }

  finish() {
    const active = this.active;
    this.active = null;
    if (!active) return;
    if (active.tool === 'eraser') {
      if (active.erased) this.store.replace(this.page, active.remaining);
    } else if (active.points.length) {
      this.store.add(this.page, {color: active.color, width: active.width, points: active.points});
    }
    this.scheduleRedraw();
  }

  undo() { this.pauseLive(); this.store.undo(this.page); this.scheduleRedraw(); }

  scheduleRedraw() {
    if (this.frame == null) this.frame = requestAnimationFrame(() => { this.frame = null; this.redraw(); });
  }

  redraw() {
    if (!this.overlay) return;
    const ctx = this.overlay.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.overlay.width, this.overlay.height);
    ctx.setTransform(this.overlay.width / this.viewport.width, 0, 0, this.overlay.height / this.viewport.height, 0, 0);
    const strokes = this.active?.tool === 'eraser' ? this.active.remaining : this.store.get(this.page);
    for (const stroke of strokes) this.drawStroke(ctx, stroke);
    if (this.active?.tool === 'pen' && this.active.points.length) this.drawStroke(ctx, this.active);
  }

  drawStroke(ctx, stroke) {
    const points = stroke.points.map(p => this.viewport.convertToViewportPoint(...p));
    ctx.strokeStyle = ctx.fillStyle = stroke.color;
    ctx.lineWidth = stroke.width * this.viewport.scale;
    ctx.lineCap = ctx.lineJoin = 'round';
    if (points.length === 1) {
      ctx.beginPath(); ctx.arc(...points[0], ctx.lineWidth / 2, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.beginPath(); ctx.moveTo(...points[0]);
      for (const point of points.slice(1)) ctx.lineTo(...point);
      ctx.stroke();
    }
  }
}
