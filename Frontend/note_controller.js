import {stickyBoxPdf, strokeHit} from './annotation_store.js?v=hci-26';

export class NoteController {
  constructor(stage, store, onHint = () => {}) {
    this.stage = stage;
    this.store = store;
    this.onHint = onHint;
    this._lastHint = '';
    this._lastCursorSize = 0;
    this._lastCursorColor = '';
    this.enabled = false;
    this.tool = 'highlight';
    this.toolSettings = {
      highlight: {color: '#ffe600', width: 16, alpha: 0.38},
      pen: {color: '#e53935', width: 2, alpha: 1.0},
    };
    this.color = this.toolSettings.highlight.color;
    this.width = this.toolSettings.highlight.width;
    this.alpha = this.toolSettings.highlight.alpha;

    this.page = 0;
    this.activePage = 0;
    this.pages = new Map(); // pageNumber -> {surface, canvas, overlay, viewport, textLines}
    this.active = null;
    this.hoverErase = null; // {pageNumber, strokeIndex}
    this.lastHandTarget = null; // {pageNumber, pdfPoint, at}
    this.ready = false;
    this.frames = new Map();
    this.expiry = null;

    this.cursor = document.createElement('div');
    this.cursor.className = 'note-cursor';
    this.cursor.setAttribute('aria-hidden', 'true');
    this.cursor.hidden = true;

    stage.addEventListener('scroll', () => {
      if (this.active?.source === 'hand') return;
      this.pauseLive();
    }, {passive: true});
    window.addEventListener('scroll', () => this.pauseLive(), {passive: true});
  }

  mount(pageInfo) {
    return this.mountPage(pageInfo);
  }

  mountPage({surface, canvas, viewport, pageNumber, textLines = []}) {
    const existing = this.pages.get(pageNumber);
    if (existing?.overlay) existing.overlay.remove();

    const overlay = document.createElement('canvas');
    overlay.className = 'note-layer';
    overlay.width = canvas.width;
    overlay.height = canvas.height;
    overlay.style.width = `${viewport.width}px`;
    overlay.style.height = `${viewport.height}px`;
    overlay.style.pointerEvents = this.enabled ? 'auto' : 'none';
    surface.append(overlay);

    overlay.addEventListener('pointerdown', e => this.mouseDown(pageNumber, e));
    overlay.addEventListener('pointermove', e => this.mouseMove(pageNumber, e));
    overlay.addEventListener('pointerup', () => this.pauseLive());
    overlay.addEventListener('pointercancel', () => this.pauseLive());
    overlay.addEventListener('lostpointercapture', () => this.pauseLive());
    overlay.addEventListener('pointerleave', () => {
      if (!this.active) {
        this.hideCursor();
        this._clearHoverErase();
      }
    });

    this.pages.set(pageNumber, {surface, canvas, overlay, viewport, textLines});
    if (!this.page) this.page = pageNumber;
    this.activePage = this.activePage || pageNumber;
    this.redrawPage(pageNumber);
  }

  unmountPage(pageNumber) {
    const entry = this.pages.get(pageNumber);
    if (!entry) return;
    if (this.active?.pageNumber === pageNumber) this.finish();
    if (this.hoverErase?.pageNumber === pageNumber) this.hoverErase = null;
    if (this.cursor.parentElement === entry.surface) {
      this.cursor.hidden = true;
      this.cursor.remove();
    }
    entry.overlay?.remove();
    this.pages.delete(pageNumber);
  }

  clearPages() {
    this.pauseLive();
    this.cursor.remove();
    for (const entry of this.pages.values()) entry.overlay?.remove();
    this.pages.clear();
    this.frames.clear();
    this.page = 0;
    this.activePage = 0;
  }

  setEnabled(enabled) {
    if (this.enabled === enabled) return;
    this._lastHint = '';
    this.pauseLive();
    this.enabled = enabled;
    for (const entry of this.pages.values()) {
      if (entry.overlay) entry.overlay.style.pointerEvents = enabled ? 'auto' : 'none';
    }
  }

  setTool(tool, color = null, width = null, alpha = null) {
    this.pauseLive();
    this._clearHoverErase();
    this.tool = tool;
    if (tool === 'highlight' || tool === 'pen') {
      const defaults = this.toolSettings[tool];
      if (color) defaults.color = color;
      if (Number.isFinite(width) && width > 0) defaults.width = width;
      if (Number.isFinite(alpha) && alpha > 0 && alpha <= 1) defaults.alpha = alpha;
      this.color = defaults.color;
      this.width = defaults.width;
      this.alpha = defaults.alpha;
    } else {
      if (color) this.color = color;
      if (Number.isFinite(width) && width > 0) this.width = width;
    }
  }

  _emitHint(msg) {
    if (msg === this._lastHint) return;
    this._lastHint = msg;
    this.onHint(msg);
  }

  hideCursor() { if (this.cursor) this.cursor.hidden = true; }

  _clearHoverErase() {
    if (!this.hoverErase) return;
    const prevPage = this.hoverErase.pageNumber;
    this.hoverErase = null;
    this.scheduleRedraw(prevPage);
  }

  pauseLive() {
    clearTimeout(this.expiry);
    this.finish();
    this.ready = false;
    this.hideCursor();
    this._clearHoverErase();
    if (this.enabled) {
      this._emitHint('Đã nhấc bút · Di chuyển ngón trỏ; tách hai ngón rồi chụm lại để tô Highlight.');
    }
  }

  // Map normalized hand coords into visible stage area and detect which page surface is targeted.
  mapHand(x, y) {
    if (!this.pages.size) return null;
    const s = this.stage.getBoundingClientRect();
    const sLeft = Math.max(0, s.left + this.stage.clientLeft);
    const sTop = Math.max(0, s.top + this.stage.clientTop);
    const sRight = Math.min(window.innerWidth, s.left + this.stage.clientLeft + this.stage.clientWidth);
    const sBottom = Math.min(window.innerHeight, s.top + this.stage.clientTop + this.stage.clientHeight);
    if (sRight <= sLeft || sBottom <= sTop) return null;

    let minLeft = Infinity, maxRight = -Infinity, visTop = Infinity, visBottom = -Infinity;
    const rects = [];
    for (const [pageNumber, entry] of this.pages.entries()) {
      const c = entry.canvas.getBoundingClientRect();
      if (c.bottom < sTop || c.top > sBottom || c.right < sLeft || c.left > sRight) continue;
      rects.push({pageNumber, entry, c});
      minLeft = Math.min(minLeft, c.left);
      maxRight = Math.max(maxRight, c.right);
      visTop = Math.min(visTop, c.top);
      visBottom = Math.max(visBottom, c.bottom);
    }
    if (!rects.length) return null;

    const left = Math.max(sLeft, minLeft);
    const right = Math.min(sRight, maxRight);
    const top = Math.max(sTop, visTop);
    const bottom = Math.min(sBottom, visBottom);
    if (right <= left || bottom <= top) return null;

    const clientX = left + x * (right - left);
    const clientY = top + y * (bottom - top);

    let best = null, bestDist = Infinity;
    for (const item of rects) {
      const {c} = item;
      const dy = clientY < c.top ? c.top - clientY : clientY > c.bottom ? clientY - c.bottom : 0;
      const dx = clientX < c.left ? c.left - clientX : clientX > c.right ? clientX - c.right : 0;
      const d = Math.hypot(dx, dy);
      if (d < bestDist) {
        bestDist = d;
        best = item;
      }
    }
    if (!best) return null;
    const cssX = Math.max(0, Math.min(best.c.width, clientX - best.c.left));
    const cssY = Math.max(0, Math.min(best.c.height, clientY - best.c.top));
    return {pageNumber: best.pageNumber, cssPoint: [cssX, cssY]};
  }

  showCursor(pageNumber, point, drawing) {
    const entry = this.pages.get(pageNumber);
    if (!entry) return;
    if (this.cursor.parentElement !== entry.surface) entry.surface.append(this.cursor);
    this.cursor.hidden = false;
    this.cursor.style.transform = `translate3d(${point[0].toFixed(1)}px, ${point[1].toFixed(1)}px, 0) translate(-50%, -50%)`;
    if (this._lastCursorColor !== this.color) {
      this._lastCursorColor = this.color;
      this.cursor.style.setProperty('--note-color', this.color);
    }
    const scale = entry.viewport.scale;
    const size = this.tool === 'eraser' ? 24 : Math.max(12, Math.round(this.width * scale));
    if (this._lastCursorSize !== size) {
      this._lastCursorSize = size;
      this.cursor.style.width = this.cursor.style.height = `${size}px`;
    }
    this.cursor.classList.toggle('drawing', drawing);
    this.cursor.classList.toggle('highlight', this.tool === 'highlight');
    this.cursor.classList.toggle('eraser', this.tool === 'eraser');
  }

  _snapCssPoint(pageNumber, cssPoint, isStart) {
    const entry = this.pages.get(pageNumber);
    if (!entry || !entry.textLines?.length || this.tool !== 'highlight') return cssPoint;
    const [cx, cy] = cssPoint;

    if (this.active?.snappedLine) {
      const line = this.active.snappedLine;
      const releaseMargin = Math.max(18, line.vHeight * 1.15);
      if (Math.abs(cy - line.vyCenter) <= releaseMargin) {
        return [cx, line.vyCenter];
      }
      this.active.snappedLine = null;
      return cssPoint;
    }

    const canSnap = isStart || (
      this.active?.lastCss &&
      Math.abs(cx - this.active.lastCss[0]) >= 3 &&
      Math.abs(cy - this.active.lastCss[1]) <= 0.45 * Math.abs(cx - this.active.lastCss[0])
    );
    if (!canSnap) return cssPoint;

    let nearest = null, bestDy = Infinity;
    for (const line of entry.textLines) {
      const margin = Math.max(12, line.vHeight * 0.9);
      const dy = Math.abs(cy - line.vyCenter);
      if (dy <= margin && dy < bestDy) {
        bestDy = dy;
        nearest = line;
      }
    }
    if (!nearest) return cssPoint;
    if (this.active) this.active.snappedLine = nearest;
    return [cx, nearest.vyCenter];
  }

  _updateHoverErase(pageNumber, cssPoint) {
    const entry = this.pages.get(pageNumber);
    if (!entry || this.tool !== 'eraser' || this.active) {
      this._clearHoverErase();
      return;
    }
    const pdfPt = entry.viewport.convertToPdfPoint(...cssPoint);
    const radius = 12 / entry.viewport.scale;
    const strokes = this.store.get(pageNumber);
    let hitIndex = -1;
    for (let i = strokes.length - 1; i >= 0; i--) {
      if (strokeHit(strokes[i], pdfPt, radius)) { hitIndex = i; break; }
    }
    const prevPage = this.hoverErase?.pageNumber;
    const prevIdx = this.hoverErase?.strokeIndex;
    if (hitIndex === -1) {
      this._clearHoverErase();
    } else if (prevPage !== pageNumber || prevIdx !== hitIndex) {
      this.hoverErase = {pageNumber, strokeIndex: hitIndex};
      if (prevPage && prevPage !== pageNumber) this.scheduleRedraw(prevPage);
      this.scheduleRedraw(pageNumber);
    }
  }

  receive(sample) {
    if (!this.enabled || !this.pages.size || this.active?.source === 'mouse') return;
    if (sample.state === 'lost' || !Number.isFinite(sample.x) || !Number.isFinite(sample.y)
        || sample.x < 0 || sample.x > 1 || sample.y < 0 || sample.y > 1) {
      this.pauseLive();
      this._emitHint('Mất dấu tay · Đưa ngón trỏ lại vào vùng khung vàng, tách hai ngón để tiếp tục.');
      return;
    }
    clearTimeout(this.expiry);
    this.expiry = setTimeout(() => this.pauseLive(), 450);
    const mapped = this.mapHand(sample.x, sample.y);
    if (!mapped) { this.pauseLive(); return; }
    const {pageNumber, cssPoint} = mapped;
    this.activePage = pageNumber;
    this.page = pageNumber;
    const targetEntry = this.pages.get(pageNumber);
    if (targetEntry) {
      this.lastHandTarget = {
        pageNumber,
        pdfPoint: targetEntry.viewport.convertToPdfPoint(...cssPoint),
        at: Date.now(),
      };
    }

    if (sample.state !== 'draw') {
      this.finish();
      this.ready = true;
      this._updateHoverErase(pageNumber, cssPoint);
      this._emitHint(
        this.tool === 'eraser'
          ? 'Di chuyển con trỏ vào nét cần xóa · Chụm ngón cái và trỏ để tẩy.'
          : 'Di chuyển ngón trỏ để ngắm dòng · Chụm ngón cái và trỏ để tô Highlight.'
      );
      this.showCursor(pageNumber, cssPoint, false);
      return;
    }

    if (this.ready) {
      this._clearHoverErase();
      if (this.active && (this.active.id !== sample.stroke_id || this.active.pageNumber !== pageNumber)) {
        this.finish();
      }
      const isStart = !this.active;
      const snapped = this._snapCssPoint(pageNumber, cssPoint, isStart);
      if (!this.active) this.begin(pageNumber, snapped, sample.stroke_id, 'hand');
      else this.append(snapped);
      if (this.active) this.active.lastCss = cssPoint;
      this._emitHint(
        this.tool === 'eraser'
          ? 'Đang tẩy nét · Tách hai ngón để dừng.'
          : sample.line_locked
            ? 'Đang Highlight (tự nắn thẳng dòng) · Tách hai ngón để dừng.'
            : 'Đang Highlight · Tách hai ngón để nhấc bút.'
      );
      this.showCursor(pageNumber, snapped, true);
    } else {
      this._emitHint('Tách ngón cái và trỏ trước, rồi chụm lại để bắt đầu nét mới.');
      this.showCursor(pageNumber, cssPoint, false);
    }
  }

  mousePoint(pageNumber, event) {
    const entry = this.pages.get(pageNumber);
    if (!entry) return null;
    const rect = entry.canvas.getBoundingClientRect();
    const point = [event.clientX - rect.left, event.clientY - rect.top];
    return point[0] >= 0 && point[1] >= 0 && point[0] <= rect.width && point[1] <= rect.height ? point : null;
  }

  mouseDown(pageNumber, event) {
    if (!this.enabled || event.button !== 0) return;
    const point = this.mousePoint(pageNumber, event);
    if (!point) return;
    event.preventDefault();
    this.pauseLive();
    const entry = this.pages.get(pageNumber);
    entry?.overlay?.setPointerCapture(event.pointerId);
    this.activePage = pageNumber;
    this.page = pageNumber;
    const snapped = this._snapCssPoint(pageNumber, point, true);
    this.begin(pageNumber, snapped, 'mouse', 'mouse');
    if (this.active) this.active.lastCss = point;
    this.showCursor(pageNumber, snapped, true);
  }

  mouseMove(pageNumber, event) {
    if (!this.enabled) return;
    const point = this.mousePoint(pageNumber, event);
    if (!point) { this.pauseLive(); return; }
    this.activePage = pageNumber;
    this.page = pageNumber;
    const entry = this.pages.get(pageNumber);
    if (entry) {
      this.lastHandTarget = {pageNumber, pdfPoint: entry.viewport.convertToPdfPoint(...point), at: Date.now()};
    }
    if (this.active?.source === 'mouse' && this.active.pageNumber === pageNumber) {
      const snapped = this._snapCssPoint(pageNumber, point, false);
      this.append(snapped);
      this.active.lastCss = point;
      this.showCursor(pageNumber, snapped, true);
    } else {
      this._updateHoverErase(pageNumber, point);
      this.showCursor(pageNumber, point, false);
    }
  }

  begin(pageNumber, point, id, source) {
    const tool = this.tool;
    this.active = {
      id,
      pageNumber,
      source,
      tool,
      color: this.color,
      width: this.width,
      alpha: tool === 'highlight' ? this.alpha : 1.0,
      points: [],
      remaining: this.store.get(pageNumber),
      erased: false,
      snappedLine: null,
      lastCss: point,
    };
    if (tool === 'highlight') this._snapCssPoint(pageNumber, point, true);
    this.append(point);
  }

  append(cssPoint) {
    if (!this.active) return;
    const entry = this.pages.get(this.active.pageNumber);
    if (!entry) return;
    const point = entry.viewport.convertToPdfPoint(...cssPoint);
    if (this.active.tool === 'eraser') {
      const remaining = this.active.remaining.filter(stroke => !strokeHit(stroke, point, 12 / entry.viewport.scale));
      this.active.erased ||= remaining.length !== this.active.remaining.length;
      this.active.remaining = remaining;
    } else {
      const previous = this.active.points.at(-1);
      if (!previous || Math.hypot(point[0] - previous[0], point[1] - previous[1]) >= 0.3 / entry.viewport.scale)
        this.active.points.push(point);
    }
    this.scheduleRedraw(this.active.pageNumber);
  }

  finish() {
    const active = this.active;
    this.active = null;
    if (!active) return;
    if (active.tool === 'eraser') {
      if (active.erased) this.store.replace(active.pageNumber, active.remaining);
    } else if (active.points.length) {
      this.store.add(active.pageNumber, {
        tool: active.tool,
        color: active.color,
        width: active.width,
        alpha: active.alpha,
        points: active.points,
      });
    }
    this.scheduleRedraw(active.pageNumber);
  }

  undo(preferredPage = null) {
    this.pauseLive();
    const undonePage = this.store.undoLatest(preferredPage || this.activePage || this.page);
    if (undonePage != null) this.scheduleRedraw(undonePage);
  }

  clearPage(pageNumber = this.activePage || this.page) {
    this.pauseLive();
    if (!pageNumber || !this.store.get(pageNumber).length) return false;
    this.store.replace(pageNumber, []);
    this.scheduleRedraw(pageNumber);
    return true;
  }

  addStickyNote(text, fallbackPage = 1) {
    const clean = String(text || '').trim().slice(0, 240);
    if (!clean) return false;
    let targetPage = fallbackPage || this.activePage || this.page || 1;
    let pdfPoint = null;
    if (
      this.lastHandTarget
      && (Date.now() - this.lastHandTarget.at) <= 6000
      && this.pages.has(this.lastHandTarget.pageNumber)
    ) {
      targetPage = this.lastHandTarget.pageNumber;
      pdfPoint = this.lastHandTarget.pdfPoint.slice();
    } else {
      const entry = this.pages.get(targetPage);
      const existingCount = this.store.get(targetPage).filter(s => s.tool === 'text').length;
      if (entry) {
        const cssX = Math.max(24, entry.viewport.width - 245);
        const cssY = Math.min(entry.viewport.height - 80, 36 + existingCount * 68);
        pdfPoint = entry.viewport.convertToPdfPoint(cssX, cssY);
      } else {
        pdfPoint = [48, Math.max(80, 740 - existingCount * 68)];
      }
    }
    this.store.add(targetPage, {
      tool: 'text',
      text: clean,
      color: '#fff59d',
      width: 14,
      alpha: 0.96,
      points: [pdfPoint],
    });
    this.activePage = targetPage;
    this.scheduleRedraw(targetPage);
    return true;
  }

  _stripDiacritics(text) {
    return String(text || '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  deleteStickyNote({page = null, target = 'index', noteIndex = null, keyword = ''} = {}) {
    this.pauseLive();
    const fallbackPage = this.activePage || this.page || 1;
    const targetPage = page != null ? Number(page) : fallbackPage;
    const pageNotes = this.store.listTextNotes(targetPage);

    if (target === 'prompt' || (target === 'index' && !Number.isInteger(Number(noteIndex)))) {
      if (!pageNotes.length) return {deleted: false, reason: 'empty', page: targetPage, notes: []};
      return {deleted: false, reason: 'specify', page: targetPage, notes: pageNotes};
    }

    if (target === 'first' || target === 'last') {
      if (!pageNotes.length) return {deleted: false, reason: 'empty', page: targetPage, notes: []};
      const chosen = target === 'first' ? pageNotes[0] : pageNotes[pageNotes.length - 1];
      this.store.deleteStrokeAt(chosen.page, chosen.strokeIndex);
      this.activePage = chosen.page;
      this.scheduleRedraw(chosen.page);
      return {deleted: true, note: chosen, page: chosen.page, remaining: this.store.listTextNotes(chosen.page)};
    }

    if (target === 'index') {
      if (!pageNotes.length) return {deleted: false, reason: 'empty', page: targetPage, notes: []};
      const idx = Number(noteIndex);
      const chosen = pageNotes.find(n => n.noteIndex === idx);
      if (!chosen) return {deleted: false, reason: 'out_of_range', page: targetPage, noteIndex: idx, notes: pageNotes};
      this.store.deleteStrokeAt(chosen.page, chosen.strokeIndex);
      this.activePage = chosen.page;
      this.scheduleRedraw(chosen.page);
      return {deleted: true, note: chosen, page: chosen.page, remaining: this.store.listTextNotes(chosen.page)};
    }

    if (target === 'keyword') {
      const needle = this._stripDiacritics(keyword);
      if (!needle) {
        if (!pageNotes.length) return {deleted: false, reason: 'empty', page: targetPage, notes: []};
        return {deleted: false, reason: 'specify', page: targetPage, notes: pageNotes};
      }
      let matches = pageNotes.filter(n => this._stripDiacritics(n.text).includes(needle));
      if (page == null && !matches.length) {
        matches = this.store.listTextNotes(null).filter(n => this._stripDiacritics(n.text).includes(needle));
      }
      if (matches.length === 1) {
        const chosen = matches[0];
        this.store.deleteStrokeAt(chosen.page, chosen.strokeIndex);
        this.activePage = chosen.page;
        this.scheduleRedraw(chosen.page);
        return {deleted: true, note: chosen, page: chosen.page, remaining: this.store.listTextNotes(chosen.page)};
      }
      if (matches.length > 1) {
        return {deleted: false, reason: 'ambiguous', keyword, page: matches[0].page, notes: matches};
      }
      return {deleted: false, reason: 'not_found', keyword, page: targetPage, notes: pageNotes};
    }

    return {deleted: false, reason: 'specify', page: targetPage, notes: pageNotes};
  }

  scheduleRedraw(pageNumber = this.activePage || this.page) {
    if (!pageNumber || this.frames.has(pageNumber)) return;
    const id = requestAnimationFrame(() => {
      this.frames.delete(pageNumber);
      this.redrawPage(pageNumber);
    });
    this.frames.set(pageNumber, id);
  }

  redraw() {
    for (const pageNumber of this.pages.keys()) this.redrawPage(pageNumber);
  }

  redrawPage(pageNumber) {
    const entry = this.pages.get(pageNumber);
    if (!entry?.overlay) return;
    const {overlay, viewport} = entry;
    const ctx = overlay.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    ctx.setTransform(overlay.width / viewport.width, 0, 0, overlay.height / viewport.height, 0, 0);

    const isErasingThisPage = this.active?.pageNumber === pageNumber && this.active.tool === 'eraser';
    const strokes = isErasingThisPage ? this.active.remaining : this.store.get(pageNumber);
    let textNoteNumber = 0;
    strokes.forEach((stroke, idx) => {
      const hovered = this.hoverErase?.pageNumber === pageNumber && this.hoverErase.strokeIndex === idx;
      const noteNumber = stroke?.tool === 'text' ? ++textNoteNumber : null;
      this.drawStroke(ctx, stroke, viewport, hovered, noteNumber);
    });
    if (this.active?.pageNumber === pageNumber && this.active.tool !== 'eraser' && this.active.points.length) {
      this.drawStroke(ctx, this.active, viewport, false, null);
    }
  }

  drawStroke(ctx, stroke, viewport, erasePreview = false, noteNumber = null) {
    if (stroke.tool === 'text') {
      const box = stickyBoxPdf(stroke);
      const [vx0, vy0] = viewport.convertToViewportPoint(box.xMin, box.yMax);
      const [vx1, vy1] = viewport.convertToViewportPoint(box.xMax, box.yMin);
      const rx = Math.min(vx0, vx1), ry = Math.min(vy0, vy1);
      const rw = Math.max(80, Math.abs(vx1 - vx0)), rh = Math.max(30, Math.abs(vy1 - vy0));
      ctx.save();
      ctx.fillStyle = stroke.color || '#fff59d';
      ctx.strokeStyle = erasePreview ? '#d32f2f' : '#d49a00';
      ctx.lineWidth = erasePreview ? 2.5 : 1.5;
      if (erasePreview) ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.roundRect(rx, ry, rw, rh, 6);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#203b30';
      const fontSize = Math.max(10, Math.round(10.5 * viewport.scale));
      ctx.font = `600 ${fontSize}px "Segoe UI", Arial, sans-serif`;
      const tag = noteNumber ? `#${noteNumber} ` : '';
      box.lines.forEach((line, idx) => {
        const prefix = idx === 0 ? `${tag}🎙 ` : '';
        ctx.fillText(prefix + line, rx + 10 * viewport.scale, ry + (18 + idx * box.lineHeight) * viewport.scale);
      });
      ctx.restore();
      return;
    }

    const points = stroke.points.map(p => viewport.convertToViewportPoint(...p));
    const isHighlight = stroke.tool === 'highlight' || (Number.isFinite(stroke.alpha) && stroke.alpha < 1);
    const alpha = Number.isFinite(stroke.alpha) ? stroke.alpha : (isHighlight ? 0.38 : 1.0);

    ctx.save();
    if (isHighlight) {
      ctx.globalAlpha = alpha;
      ctx.globalCompositeOperation = 'multiply';
    }
    ctx.strokeStyle = ctx.fillStyle = stroke.color;
    ctx.lineWidth = stroke.width * viewport.scale;
    ctx.lineCap = ctx.lineJoin = 'round';
    if (points.length === 1) {
      ctx.beginPath(); ctx.arc(...points[0], ctx.lineWidth / 2, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.beginPath(); ctx.moveTo(...points[0]);
      for (const point of points.slice(1)) ctx.lineTo(...point);
      ctx.stroke();
    }
    ctx.restore();

    if (erasePreview) {
      ctx.save();
      ctx.strokeStyle = '#d32f2f';
      ctx.lineWidth = Math.max(2, stroke.width * viewport.scale * 0.25);
      ctx.setLineDash([6, 4]);
      ctx.lineCap = ctx.lineJoin = 'round';
      if (points.length === 1) {
        ctx.beginPath(); ctx.arc(...points[0], (stroke.width * viewport.scale) / 2 + 3, 0, Math.PI * 2); ctx.stroke();
      } else {
        ctx.beginPath(); ctx.moveTo(...points[0]);
        for (const point of points.slice(1)) ctx.lineTo(...point);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}
