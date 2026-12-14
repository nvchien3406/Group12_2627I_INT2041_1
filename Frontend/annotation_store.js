// Annotation points use PDF page coordinates, independent of zoom and pixel density.
export class AnnotationStore {
  constructor(onChange = () => {}, onWarning = () => {}, onSave = () => {}) {
    this.onChange = onChange;
    this.onWarning = onWarning;
    this.onSave = onSave;
    this.documentId = null;
    this.pageCount = 0;
    this.pages = {};
    this.history = new Map();
    this.historyOrder = [];
    this.timer = null;
    this.dirty = false;
  }

  load(documentId, pageCount) {
    this.save();
    this.documentId = documentId;
    this.pageCount = pageCount;
    this.pages = {};
    this.history.clear();
    this.historyOrder = [];
    this.dirty = false;
    try {
      const data = JSON.parse(localStorage.getItem(`gesture-notes-v1:${documentId}`) || 'null');
      if (data && data.version === 1 && data.documentId === documentId) {
        this._applyPages(data.pages);
      }
    } catch { this.onWarning('Không đọc được bản ghi chú đã lưu. Bạn vẫn có thể ghi chú và tải PDF.'); }
    this.onChange();
  }

  _applyPages(rawPages) {
    this.pages = {};
    for (const [page, strokes] of Object.entries(rawPages || {})) {
      if (!Number.isInteger(Number(page)) || Number(page) < 1 || Number(page) > this.pageCount || !Array.isArray(strokes)) continue;
      const clean = strokes.filter(stroke => this.validStroke(stroke));
      if (clean.length) this.pages[page] = clean;
    }
  }

  hydrate(rawPages, {persistLocal = false} = {}) {
    clearTimeout(this.timer);
    this.history.clear();
    this.historyOrder = [];
    this.dirty = false;
    this._applyPages(rawPages);
    if (persistLocal && this.documentId) {
      try {
        localStorage.setItem(`gesture-notes-v1:${this.documentId}`, JSON.stringify({
          version: 1, documentId: this.documentId, pages: this.pages,
        }));
      } catch {}
    }
    this.onChange();
  }

  validStroke(stroke) {
    const validTool = stroke?.tool === undefined || ['pen', 'highlight', 'text'].includes(stroke.tool);
    const validAlpha = stroke?.alpha === undefined || (Number.isFinite(stroke.alpha) && stroke.alpha > 0 && stroke.alpha <= 1);
    const validText = stroke?.tool !== 'text' || (
      typeof stroke.text === 'string' && stroke.text.trim().length > 0 && stroke.text.length <= 240 && stroke.points?.length === 1
    );
    return !!(stroke && validTool && validAlpha && validText
      && /^#[0-9a-f]{6}$/i.test(stroke.color)
      && Number.isFinite(stroke.width) && stroke.width > 0 && stroke.width <= 48
      && Array.isArray(stroke.points) && stroke.points.length > 0 && stroke.points.length <= 100000
      && stroke.points.every(p => Array.isArray(p) && p.length === 2 && p.every(v => Number.isFinite(v) && Math.abs(v) < 100000)));
  }

  get(page) { return this.pages[page] || []; }
  get hasNotes() { return Object.values(this.pages).some(strokes => strokes.length); }
  canUndo(page) { return !!this.history.get(page)?.length; }
  canUndoAny() { return this.historyOrder.length > 0; }

  replace(page, strokes) {
    const history = this.history.get(page) || [];
    history.push(this.get(page));
    if (history.length > 50) history.shift();
    this.history.set(page, history);
    this.historyOrder.push(page);
    if (this.historyOrder.length > 100) this.historyOrder.shift();
    this.pages[page] = strokes;
    this.changed();
  }

  add(page, stroke) {
    if (this.validStroke(stroke)) this.replace(page, [...this.get(page), stroke]);
  }

  undo(page) {
    const history = this.history.get(page);
    if (history?.length) {
      this.pages[page] = history.pop();
      for (let i = this.historyOrder.length - 1; i >= 0; i--) {
        if (this.historyOrder[i] === page) { this.historyOrder.splice(i, 1); break; }
      }
      this.changed();
      return page;
    }
    return null;
  }

  undoLatest(preferredPage = null) {
    if (preferredPage != null && this.canUndo(preferredPage)) return this.undo(preferredPage);
    while (this.historyOrder.length) {
      const target = this.historyOrder.pop();
      const history = this.history.get(target);
      if (history?.length) {
        this.pages[target] = history.pop();
        this.changed();
        return target;
      }
    }
    return null;
  }

  listTextNotes(page = null) {
    const pages = page != null
      ? [Number(page)]
      : Object.keys(this.pages).map(Number).filter(n => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
    const items = [];
    for (const p of pages) {
      let noteIndex = 0;
      this.get(p).forEach((stroke, strokeIndex) => {
        if (stroke?.tool === 'text') {
          noteIndex += 1;
          items.push({page: p, noteIndex, strokeIndex, text: stroke.text || '', stroke});
        }
      });
    }
    return items;
  }

  deleteStrokeAt(page, strokeIndex) {
    const pageNum = Number(page);
    const strokes = this.get(pageNum);
    if (!Number.isInteger(strokeIndex) || strokeIndex < 0 || strokeIndex >= strokes.length) return null;
    const removed = strokes[strokeIndex];
    const next = strokes.filter((_, idx) => idx !== strokeIndex);
    this.replace(pageNum, next);
    return removed;
  }

  changed() {
    this.dirty = true;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.save(), 300);
    this.onChange();
  }

  save({syncRemote = true} = {}) {
    clearTimeout(this.timer);
    if (!this.documentId) return;
    const wasDirty = this.dirty;
    this.dirty = false;
    try {
      localStorage.setItem(`gesture-notes-v1:${this.documentId}`, JSON.stringify({
        version: 1, documentId: this.documentId, pages: this.pages,
      }));
    } catch { this.onWarning('Bộ nhớ trình duyệt không đủ để tự lưu. Hãy dùng Tải PDF có ghi chú.'); }
    if (syncRemote && wasDirty) this.onSave({documentId: this.documentId, pages: structuredClone(this.pages)});
  }
}

export function wrapStickyLines(text, maxChars = 26) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [''];
  const lines = [];
  let line = '';
  for (const w of words) {
    const candidate = line ? `${line} ${w}` : w;
    if (candidate.length <= maxChars || !line) line = candidate;
    else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  return lines.slice(0, 6);
}

export function stickyBoxPdf(stroke) {
  const [px, py] = stroke.points[0];
  const lines = wrapStickyLines(stroke.text, 26);
  const maxLen = Math.max(...lines.map(l => l.length), 10);
  const width = Math.min(238, Math.max(122, maxLen * 6.2 + 38));
  const lineHeight = 14;
  const height = 22 + lines.length * lineHeight;
  return {xMin: px, xMax: px + width, yMin: py - height, yMax: py, width, height, lineHeight, lines};
}

export function distanceToSegment(point, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = dx || dy ? Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(point[0] - a[0] - t * dx, point[1] - a[1] - t * dy);
}

export function strokeHit(stroke, point, radius) {
  if (stroke?.tool === 'text') {
    const b = stickyBoxPdf(stroke);
    return point[0] >= b.xMin - radius && point[0] <= b.xMax + radius
      && point[1] >= b.yMin - radius && point[1] <= b.yMax + radius;
  }
  const points = stroke.points;
  if (points.length === 1) return Math.hypot(points[0][0] - point[0], points[0][1] - point[1]) <= radius + stroke.width / 2;
  return points.slice(1).some((p, i) => distanceToSegment(point, points[i], p) <= radius + stroke.width / 2);
}

function renderStickyNotePng(box) {
  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(box.width * scale);
  canvas.height = Math.ceil(box.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  const r = 6;
  ctx.fillStyle = '#fff59d';
  ctx.strokeStyle = '#d49a00';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(1, 1, box.width - 2, box.height - 2, r);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#203b30';
  ctx.font = '600 10.5px "Segoe UI", Arial, sans-serif';
  box.lines.forEach((line, idx) => {
    const prefix = idx === 0 ? '🎙 ' : '';
    ctx.fillText(prefix + line, 10, 18 + idx * box.lineHeight);
  });

  const base64 = canvas.toDataURL('image/png').split(',')[1];
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export async function exportAnnotatedPdf(sourceBytes, pages) {
  const {PDFDocument, rgb, LineCapStyle, BlendMode} = await import('./vendor/pdf-lib/pdf-lib.esm.min.js');
  const pdf = await PDFDocument.load(sourceBytes, {updateMetadata: false});
  for (const [number, strokes] of Object.entries(pages)) {
    const pageIndex = Number(number) - 1;
    if (pageIndex < 0 || pageIndex >= pdf.getPageCount()) continue;
    const page = pdf.getPage(pageIndex);
    for (const stroke of strokes) {
      if (stroke.tool === 'text') {
        const box = stickyBoxPdf(stroke);
        if (typeof document !== 'undefined') {
          const png = await pdf.embedPng(renderStickyNotePng(box));
          page.drawImage(png, {x: box.xMin, y: box.yMin, width: box.width, height: box.height});
        } else {
          page.drawRectangle({
            x: box.xMin, y: box.yMin, width: box.width, height: box.height,
            color: rgb(1, 0.96, 0.62), borderColor: rgb(0.83, 0.60, 0), borderWidth: 1,
          });
          const safeText = box.lines.join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, d => d === 'Đ' ? 'D' : 'd');
          page.drawText(safeText.slice(0, 60), {x: box.xMin + 8, y: box.yMax - 18, size: 10, color: rgb(0.13, 0.23, 0.19)});
        }
        continue;
      }

      const color = rgb(...[1, 3, 5].map(start => parseInt(stroke.color.slice(start, start + 2), 16) / 255));
      const isHighlight = stroke.tool === 'highlight' || (Number.isFinite(stroke.alpha) && stroke.alpha < 1);
      const alpha = Number.isFinite(stroke.alpha) ? stroke.alpha : (isHighlight ? 0.38 : 1.0);
      const blendMode = isHighlight ? BlendMode.Multiply : BlendMode.Normal;

      if (stroke.points.length === 1) {
        page.drawCircle({
          x: stroke.points[0][0],
          y: stroke.points[0][1],
          size: stroke.width / 2,
          color,
          opacity: alpha,
          blendMode,
        });
      } else if (isHighlight) {
        const d = 'M ' + stroke.points.map(([x, y]) => `${x.toFixed(2)} ${(-y).toFixed(2)}`).join(' L ');
        page.drawSvgPath(d, {
          x: 0,
          y: 0,
          borderColor: color,
          borderWidth: stroke.width,
          borderOpacity: alpha,
          borderLineCap: LineCapStyle.Round,
          blendMode: BlendMode.Multiply,
        });
      } else {
        for (let i = 1; i < stroke.points.length; i++) {
          const a = stroke.points[i - 1], b = stroke.points[i];
          page.drawLine({
            start: {x: a[0], y: a[1]},
            end: {x: b[0], y: b[1]},
            thickness: stroke.width,
            color,
            opacity: alpha,
            blendMode,
            lineCap: LineCapStyle.Round,
          });
        }
      }
    }
  }
  return pdf.save();
}
