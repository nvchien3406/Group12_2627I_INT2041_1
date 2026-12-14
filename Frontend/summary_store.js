const STORAGE_PREFIX = 'gesture-summaries-v1:';

export class SummaryStore {
  constructor(onChange = () => {}) {
    this.scope = '';
    this.documentId = null;
    this.pageCount = 0;
    this.pages = {};
    this.onChange = onChange;
  }

  setScope(scope = '') {
    this.scope = String(scope || '').trim();
  }

  storageKey() {
    if (!this.documentId) return null;
    return this.scope ? `${STORAGE_PREFIX}${this.scope}:${this.documentId}` : `${STORAGE_PREFIX}${this.documentId}`;
  }

  _applyPages(raw) {
    this.pages = {};
    if (raw && typeof raw === 'object') {
      for (const [pageKey, entry] of Object.entries(raw)) {
        const pageNum = Math.trunc(Number(pageKey));
        if (pageNum < 1 || (this.pageCount > 0 && pageNum > this.pageCount)) continue;
        const normalized = this._normalizeEntry(pageNum, entry);
        if (normalized) this.pages[pageNum] = normalized;
      }
    }
  }

  load(documentId, pageCount) {
    this.documentId = documentId || null;
    this.pageCount = Math.max(0, Number(pageCount) || 0);
    this.pages = {};
    const key = this.storageKey();
    if (key && typeof localStorage !== 'undefined') {
      try {
        const raw = JSON.parse(localStorage.getItem(key) || '{}');
        this._applyPages(raw);
      } catch (_) {}
    }
    this.onChange();
    return this.pages;
  }

  hydrate(rawPages, {persistLocal = false} = {}) {
    this._applyPages(rawPages);
    if (persistLocal) this.save();
    this.onChange();
    return this.pages;
  }

  clear() {
    this.documentId = null;
    this.pageCount = 0;
    this.pages = {};
    this.onChange();
  }

  save() {
    const key = this.storageKey();
    if (!key || typeof localStorage === 'undefined') return;
    try {
      if (this.count() === 0) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(this.pages));
    } catch (_) {}
  }

  _normalizeEntry(page, entry) {
    if (!entry || typeof entry !== 'object') return null;
    const bullets = Array.isArray(entry.bullets)
      ? entry.bullets.map(b => String(b || '').trim()).filter(Boolean).slice(0, 6)
      : [];
    if (!bullets.length) return null;
    return {
      page,
      bullets,
      summary: typeof entry.summary === 'string' && entry.summary.trim()
        ? entry.summary.trim()
        : bullets.map(b => `• ${b}`).join('\n'),
      provider: typeof entry.provider === 'string' ? entry.provider : 'local',
      latencyMs: Number.isFinite(Number(entry.latencyMs)) ? Number(entry.latencyMs) : 0,
      updatedAt: Number.isFinite(Number(entry.updatedAt)) ? Number(entry.updatedAt) : Date.now(),
    };
  }

  set(page, entry) {
    const pageNum = Math.trunc(Number(page));
    if (!Number.isFinite(pageNum) || pageNum < 1 || (this.pageCount > 0 && pageNum > this.pageCount)) return null;
    const normalized = this._normalizeEntry(pageNum, {...entry, updatedAt: Date.now()});
    if (!normalized) return null;
    this.pages[pageNum] = normalized;
    this.save();
    this.onChange();
    return normalized;
  }

  get(page) {
    const pageNum = Math.trunc(Number(page));
    return this.pages[pageNum] || null;
  }

  list() {
    return Object.values(this.pages).sort((a, b) => a.page - b.page);
  }

  count() {
    return Object.keys(this.pages).length;
  }

  deletePage(page) {
    const pageNum = Math.trunc(Number(page));
    if (!this.pages[pageNum]) return false;
    delete this.pages[pageNum];
    this.save();
    this.onChange();
    return true;
  }

  clearAll() {
    if (!this.count()) return false;
    this.pages = {};
    this.save();
    this.onChange();
    return true;
  }
}
