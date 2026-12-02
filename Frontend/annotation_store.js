// Annotation points use PDF page coordinates, independent of zoom and pixel density.
export class AnnotationStore {
  constructor(onChange = () => {}, onWarning = () => {}) {
    this.onChange = onChange;
    this.onWarning = onWarning;
    this.documentId = null;
    this.pages = {};
    this.history = new Map();
    this.timer = null;
  }

  load(documentId, pageCount) {
    this.save();
    this.documentId = documentId;
    this.pageCount = pageCount;
    this.pages = {};
    this.history.clear();
    try {
      const data = JSON.parse(localStorage.getItem(`gesture-notes-v1:${documentId}`) || 'null');
      if (data && data.version === 1 && data.documentId === documentId) {
        for (const [page, strokes] of Object.entries(data.pages || {})) {
          if (!Number.isInteger(Number(page)) || Number(page) < 1 || Number(page) > pageCount || !Array.isArray(strokes)) continue;
          this.pages[page] = strokes.filter(stroke => this.validStroke(stroke));
        }
      }
    } catch { this.onWarning('Không đọc được bản ghi chú đã lưu. Bạn vẫn có thể ghi chú và tải PDF.'); }
    this.onChange();
  }

  validStroke(stroke) {
    return stroke && /^#[0-9a-f]{6}$/i.test(stroke.color)
      && Number.isFinite(stroke.width) && stroke.width > 0 && stroke.width <= 30
      && Array.isArray(stroke.points) && stroke.points.length > 0 && stroke.points.length <= 100000
      && stroke.points.every(p => Array.isArray(p) && p.length === 2 && p.every(v => Number.isFinite(v) && Math.abs(v) < 100000));
  }

  get(page) { return this.pages[page] || []; }
  get hasNotes() { return Object.values(this.pages).some(strokes => strokes.length); }
  canUndo(page) { return !!this.history.get(page)?.length; }

  replace(page, strokes) {
    const history = this.history.get(page) || [];
    history.push(this.get(page));
    if (history.length > 50) history.shift();
    this.history.set(page, history);
    this.pages[page] = strokes;
    this.changed();
  }

  add(page, stroke) {
    if (this.validStroke(stroke)) this.replace(page, [...this.get(page), stroke]);
  }

  undo(page) {
    const history = this.history.get(page);
    if (history?.length) { this.pages[page] = history.pop(); this.changed(); }
  }

  changed() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.save(), 300);
    this.onChange();
  }

  save() {
    clearTimeout(this.timer);
    if (!this.documentId) return;
    try {
      localStorage.setItem(`gesture-notes-v1:${this.documentId}`, JSON.stringify({
        version: 1, documentId: this.documentId, pages: this.pages,
      }));
    } catch { this.onWarning('Bộ nhớ trình duyệt không đủ để tự lưu. Hãy dùng Tải PDF có ghi chú.'); }
  }
}

export function distanceToSegment(point, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = dx || dy ? Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(point[0] - a[0] - t * dx, point[1] - a[1] - t * dy);
}

export function strokeHit(stroke, point, radius) {
  const points = stroke.points;
  if (points.length === 1) return Math.hypot(points[0][0] - point[0], points[0][1] - point[1]) <= radius + stroke.width / 2;
  return points.slice(1).some((p, i) => distanceToSegment(point, points[i], p) <= radius + stroke.width / 2);
}

export async function exportAnnotatedPdf(sourceBytes, pages) {
  const {PDFDocument, rgb, LineCapStyle} = await import('./vendor/pdf-lib/pdf-lib.esm.min.js');
  const pdf = await PDFDocument.load(sourceBytes, {updateMetadata: false});
  for (const [number, strokes] of Object.entries(pages)) {
    const page = pdf.getPage(Number(number) - 1);
    for (const stroke of strokes) {
      const color = rgb(...[1, 3, 5].map(start => parseInt(stroke.color.slice(start, start + 2), 16) / 255));
      if (stroke.points.length === 1) {
        page.drawCircle({x: stroke.points[0][0], y: stroke.points[0][1], size: stroke.width / 2, color});
      } else {
        for (let i = 1; i < stroke.points.length; i++) {
          const a = stroke.points[i - 1], b = stroke.points[i];
          page.drawLine({start: {x: a[0], y: a[1]}, end: {x: b[0], y: b[1]},
            thickness: stroke.width, color, lineCap: LineCapStyle.Round});
        }
      }
    }
  }
  return pdf.save();
}
