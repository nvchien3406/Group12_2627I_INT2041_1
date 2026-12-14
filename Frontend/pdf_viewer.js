import * as pdfjs from "/static/vendor/pdfjs/build/pdf.mjs";
import {convertPptxToPdf, isPptxFile, isLegacyPptFile} from "./pptx_importer.js?v=hci-26";
pdfjs.GlobalWorkerOptions.workerSrc = "/static/vendor/pdfjs/build/pdf.worker.mjs";

function stripDiacritics(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, m => (m === "Đ" ? "D" : "d"))
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function extractTextLines(textContent, viewport) {
  const rawItems = [];
  for (const item of textContent?.items || []) {
    if (!item?.str || !item.str.trim() || !Array.isArray(item.transform) || item.transform.length < 6) continue;
    const tx = item.transform[4], ty = item.transform[5];
    const vpPt = viewport.convertToViewportPoint(tx, ty);
    const heightCss = Math.max(6, (item.height || Math.hypot(item.transform[2], item.transform[3]) || 12) * viewport.scale);
    const vyCenter = vpPt[1] - heightCss * 0.32;
    const vxMin = vpPt[0];
    const vxMax = vpPt[0] + (item.width || 0) * viewport.scale;
    rawItems.push({vyCenter, heightCss, vxMin, vxMax});
  }
  rawItems.sort((a, b) => a.vyCenter - b.vyCenter);
  const lines = [];
  for (const it of rawItems) {
    const tol = Math.max(5, it.heightCss * 0.45);
    const match = lines.find(line => Math.abs(line.vyCenter - it.vyCenter) <= tol);
    if (match) {
      const n = match.count;
      match.vyCenter = (match.vyCenter * n + it.vyCenter) / (n + 1);
      match.vHeight = Math.max(match.vHeight, it.heightCss);
      match.vxMin = Math.min(match.vxMin, it.vxMin);
      match.vxMax = Math.max(match.vxMax, it.vxMax);
      match.count = n + 1;
    } else {
      lines.push({vyCenter: it.vyCenter, vHeight: it.heightCss, vxMin: it.vxMin, vxMax: it.vxMax, count: 1});
    }
  }
  return lines;
}

export class PdfViewer {
  constructor(stage, host) {
    this.stage = stage;
    this.host = host;
    this.document = null;
    this.loadingTask = null;
    this.currentPage = 0;
    this.totalPages = 0;
    this.generation = 0;
    this.busy = false;
    this.mode = "auto";
    this.effectiveMode = "width";
    this.scale = 1;
    this.customScale = 1;
    this.pendingRefresh = false;
    this.sourceBytes = null;
    this.documentId = null;
    this.pageEntries = new Map();
    this.pageTextCache = new Map();
    this.embeddedSlideText = new Map();
    this.searchResults = [];
    this.searchIndex = -1;
    this.searchQuery = "";
    this._searchMarker = null;
    this._searchMarkerTimer = null;
    this.observer = null;
    this.visibleSet = new Set();
    this._scrollRaf = null;
    this._programmaticTarget = null;
    this._syncingPages = false;
    this._resyncPages = false;
    this.isLandscape = false;
    this.isSlideDeck = false;
    this._snapTimer = null;
    this.isScrollActive = null;

    this.onDocument = null;
    this.onBeforeRender = null;
    this.onRendered = null;
    this.onPageRendered = null;
    this.onPageUnmounted = null;
    this.onPageChange = null;
    this.onImportProgress = null;

    this.stage.addEventListener("scroll", () => this._onScroll(), {passive: true});
    for (const ev of ["wheel", "pointerdown", "touchstart"]) {
      this.stage.addEventListener(ev, () => this.cancelProgrammaticScroll(), {passive: true});
    }
  }

  cancelProgrammaticScroll() {
    this._programmaticTarget = null;
  }

  async close() {
    this.generation++;
    this._programmaticTarget = null;
    this._resyncPages = false;
    clearTimeout(this._snapTimer);
    this._snapTimer = null;
    this.isLandscape = false;
    this.isSlideDeck = false;
    this.stage.classList.remove("slide-deck-mode");
    if (this.observer) { this.observer.disconnect(); this.observer = null; }
    if (this._scrollRaf != null) { cancelAnimationFrame(this._scrollRaf); this._scrollRaf = null; }
    for (const entry of this.pageEntries.values()) {
      if (entry.renderTask) {
        entry.renderTask.cancel();
        await entry.renderTask.promise.catch(() => {});
      }
      if (entry.rendered) this.onPageUnmounted?.(entry.pageNumber);
    }
    this.pageEntries.clear();
    this.pageTextCache.clear();
    this.embeddedSlideText.clear();
    this.searchResults = [];
    this.searchIndex = -1;
    this.searchQuery = "";
    this.clearSearchHighlight();
    this.visibleSet.clear();
    if (this.loadingTask) await this.loadingTask.destroy();
    this.document = this.loadingTask = null;
    this.currentPage = this.totalPages = 0;
    this.busy = false;
    this.pendingRefresh = false;
    this.host.replaceChildren();
    this.sourceBytes = null;
    this.documentId = null;
  }

  async openBytes(bytes, {documentId = null, initialPage = 1} = {}) {
    const buffer = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (buffer.byteLength === 0 || buffer.byteLength > 50 * 1024 * 1024) {
      throw new Error("PDF phải có dữ liệu và không lớn hơn 50 MB.");
    }
    await this.close();
    this.mode = "auto";
    this.customScale = 1;
    const generation = this.generation;
    let needsPassword = false;
    this.sourceBytes = new Uint8Array(buffer);
    if (documentId) {
      this.documentId = documentId;
    } else {
      const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", this.sourceBytes));
      this.documentId = Array.from(hash, b => b.toString(16).padStart(2, "0")).join("");
    }
    this.loadingTask = pdfjs.getDocument({
      data: this.sourceBytes.slice(),
      cMapUrl: "/static/vendor/pdfjs/cmaps/", cMapPacked: true,
      standardFontDataUrl: "/static/vendor/pdfjs/standard_fonts/",
      wasmUrl: "/static/vendor/pdfjs/wasm/",
      isEvalSupported: false,
    });
    this.loadingTask.onPassword = () => {
      needsPassword = true;
      this.loadingTask.destroy().catch(() => {});
    };
    try {
      const document = await this.loadingTask.promise;
      if (generation !== this.generation) return;
      this.document = document;
      this.totalPages = document.numPages;
      try {
        const attachments = await document.getAttachments?.();
        const metaFile = attachments?.["gesture_slide_text.json"];
        if (metaFile?.content) {
          const parsed = JSON.parse(new TextDecoder().decode(metaFile.content));
          for (const item of parsed?.slides || []) {
            if (Number.isInteger(item?.page) && item.page >= 1) {
              this.embeddedSlideText.set(item.page, item);
            }
          }
        }
      } catch (_) {}
      const startPage = Math.min(Math.max(1, Number(initialPage) || 1), this.totalPages);
      this.currentPage = startPage;
      this.onDocument?.({documentId: this.documentId, pageCount: this.totalPages});
      await this.buildLayout(startPage, 0);
    } catch (error) {
      await this.close();
      throw new Error(needsPassword ? "PDF có mật khẩu. Hệ thống cần bản PDF không khóa." : `Không đọc được tài liệu: ${error.message}`);
    }
  }

  async open(file) {
    if (!file) throw new Error("Hãy chọn file PDF (.pdf) hoặc PowerPoint (.pptx).");
    if (file.size === 0 || file.size > 50 * 1024 * 1024) {
      throw new Error("Tệp phải có dữ liệu và không lớn hơn 50 MB.");
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (isLegacyPptFile(file, bytes)) {
      throw new Error("Định dạng .ppt đời cũ chưa hỗ trợ trực tiếp. Hãy mở trong PowerPoint và lưu thành .pptx hoặc .pdf.");
    }
    if (isPptxFile(file)) {
      this.onImportProgress?.("Đang đọc slide PowerPoint…");
      const {pdfBytes} = await convertPptxToPdf(bytes, {
        onProgress: info => {
          if (info?.message) this.onImportProgress?.(info.message);
        },
      });
      await this.openBytes(pdfBytes);
      return;
    }
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      throw new Error("Hãy chọn file PDF (.pdf) hoặc PowerPoint (.pptx).");
    }
    await this.openBytes(bytes);
  }

  _stageInnerSize(slideDeck = this.isSlideDeck) {
    const padding = getComputedStyle(this.stage);
    const padX = slideDeck ? 24 : ((parseFloat(padding.paddingLeft) || 0) + (parseFloat(padding.paddingRight) || 0));
    const padY = slideDeck ? 24 : ((parseFloat(padding.paddingTop) || 0) + (parseFloat(padding.paddingBottom) || 0));
    const width = Math.max(1, this.stage.clientWidth - padX);
    const height = Math.max(1, this.stage.clientHeight - padY);
    return {width, height};
  }

  _computePageViewport(page, innerSize) {
    const original = page.getViewport({scale: 1});
    const fit = Math.min(innerSize.width / original.width, innerSize.height / original.height);
    const isLandscapePage = original.width > original.height * 1.05;
    const effectiveMode = this.mode === "auto" ? (isLandscapePage ? "page" : "width") : this.mode;
    const scale = effectiveMode === "custom" ? this.customScale : effectiveMode === "width" ? innerSize.width / original.width : fit;
    return {viewport: page.getViewport({scale}), scale, effectiveMode};
  }

  async buildLayout(targetPage = 1, scrollRatioInPage = 0) {
    if (!this.document || this.busy) return;
    this._programmaticTarget = null;
    clearTimeout(this._snapTimer);
    this._snapTimer = null;
    this.onBeforeRender?.();
    this.busy = true;
    const generation = this.generation;
    try {
      if (this.observer) { this.observer.disconnect(); this.observer = null; }
      for (const entry of this.pageEntries.values()) {
        if (entry.renderTask) {
          entry.renderTask.cancel();
          await entry.renderTask.promise.catch(() => {});
        }
        if (entry.rendered) this.onPageUnmounted?.(entry.pageNumber);
      }
      this.pageEntries.clear();
      this.visibleSet.clear();

      const firstPage = await this.document.getPage(1);
      if (generation !== this.generation) return;
      const firstOrig = firstPage.getViewport({scale: 1});
      this.isLandscape = firstOrig.width > firstOrig.height * 1.05;
      const expectedMode = this.mode === "auto" ? (this.isLandscape ? "page" : "width") : this.mode;
      this.isSlideDeck = (expectedMode === "page") || (this.mode === "auto" && this.isLandscape);
      this.stage.classList.toggle("slide-deck-mode", this.isSlideDeck);

      const inner = this._stageInnerSize(this.isSlideDeck);
      const firstInfo = this._computePageViewport(firstPage, inner);
      this.scale = firstInfo.scale;
      this.effectiveMode = firstInfo.effectiveMode;
      const slotHeight = Math.max(240, this.stage.clientHeight);

      const surfaces = [];
      const measureLimit = Math.min(this.totalPages, 60);
      const measuredPages = new Array(this.totalPages + 1);
      measuredPages[1] = firstPage;
      if (this.totalPages > 1) {
        const rest = await Promise.all(
          Array.from({length: measureLimit - 1}, (_, i) => this.document.getPage(i + 2))
        );
        rest.forEach((p, idx) => { measuredPages[idx + 2] = p; });
      }
      if (generation !== this.generation) return;

      for (let num = 1; num <= this.totalPages; num++) {
        const p = measuredPages[num];
        const vp = p ? this._computePageViewport(p, inner).viewport : firstInfo.viewport;
        const surface = document.createElement("div");
        surface.className = "pdf-page-surface";
        surface.dataset.page = String(num);
        surface.style.width = `${vp.width}px`;
        surface.style.height = `${vp.height}px`;
        let slot = surface;
        if (this.isSlideDeck) {
          slot = document.createElement("div");
          slot.className = "pdf-slide-slot";
          slot.dataset.page = String(num);
          slot.style.height = `${slotHeight}px`;
          slot.style.minHeight = `${slotHeight}px`;
          slot.appendChild(surface);
        }
        surfaces.push(slot);
        this.pageEntries.set(num, {
          pageNumber: num,
          surface,
          slot,
          canvas: null,
          viewport: vp,
          textLines: [],
          rendered: false,
          rendering: false,
          renderTask: null,
        });
      }

      this.host.replaceChildren(...surfaces);
      const clampedTarget = Math.max(1, Math.min(this.totalPages, targetPage || 1));
      this.currentPage = clampedTarget;

      const targetEntry = this.pageEntries.get(clampedTarget);
      if (targetEntry) {
        this.stage.scrollTop = this.isSlideDeck
          ? Math.max(0, targetEntry.slot.offsetTop)
          : Math.max(0, targetEntry.surface.offsetTop - 8 + scrollRatioInPage * targetEntry.surface.offsetHeight);
      } else {
        this.stage.scrollTo(0, 0);
      }

      if (typeof IntersectionObserver !== "undefined") {
        this.observer = new IntersectionObserver(entries => {
          for (const io of entries) {
            const num = Number(io.target.dataset.page);
            if (io.isIntersecting) this.visibleSet.add(num);
            else this.visibleSet.delete(num);
          }
          this._syncVisiblePages();
        }, {root: this.stage, rootMargin: "650px 0px", threshold: 0.01});
        for (const entry of this.pageEntries.values()) this.observer.observe(entry.slot);
      }

      const initialInfo = await this._renderSinglePage(clampedTarget, generation);
      await this._syncVisiblePages();
      if (generation === this.generation && initialInfo) {
        this.onRendered?.(initialInfo);
        this.onPageChange?.(this.currentPage);
      }
    } finally {
      if (generation === this.generation) {
        this.busy = false;
        if (this.pendingRefresh) {
          this.pendingRefresh = false;
          await this.refresh();
        }
      }
    }
  }

  async _renderSinglePage(number, generation = this.generation) {
    const entry = this.pageEntries.get(number);
    if (!entry || !this.document || generation !== this.generation) return null;
    if (entry.rendered && entry.canvas) return entry;
    if (entry.rendering) return null;
    entry.rendering = true;
    try {
      const page = await this.document.getPage(number);
      if (generation !== this.generation) return null;
      const inner = this._stageInnerSize(this.isSlideDeck);
      const {viewport} = this._computePageViewport(page, inner);
      entry.viewport = viewport;
      entry.surface.style.width = `${viewport.width}px`;
      entry.surface.style.height = `${viewport.height}px`;

      const ratio = Math.min(window.devicePixelRatio || 1, 2,
        8192 / viewport.width, 8192 / viewport.height,
        Math.sqrt(16000000 / (viewport.width * viewport.height)));
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width * ratio);
      canvas.height = Math.ceil(viewport.height * ratio);
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      entry.renderTask = page.render({
        canvasContext: canvas.getContext("2d"),
        viewport,
        transform: [ratio, 0, 0, ratio, 0, 0],
      });
      await entry.renderTask.promise;
      if (generation !== this.generation) return null;

      let textLines = [];
      try {
        const textContent = await page.getTextContent();
        textLines = extractTextLines(textContent, viewport);
      } catch (_) {}
      if (!textLines.length && this.embeddedSlideText.has(number)) {
        const meta = this.embeddedSlideText.get(number);
        textLines = (meta?.lines || []).map(l => ({
          vyCenter: Number(l.yRatio || 0.5) * viewport.height,
          vHeight: Math.max(8, Number(l.heightRatio || 0.04) * viewport.height),
          vxMin: Number(l.xMinRatio || 0.08) * viewport.width,
          vxMax: Number(l.xMaxRatio || 0.88) * viewport.width,
          count: 1,
        }));
      }

      entry.canvas = canvas;
      entry.textLines = textLines;
      entry.rendered = true;
      entry.surface.replaceChildren(canvas);

      const payload = {surface: entry.surface, canvas, viewport, pageNumber: number, textLines};
      this.onPageRendered?.(payload);
      return payload;
    } catch (error) {
      if (error?.name !== "RenderingCancelledException") console.debug("Render page skipped:", error);
      return null;
    } finally {
      entry.renderTask = null;
      entry.rendering = false;
    }
  }

  async _syncVisiblePages() {
    if (!this.document) return;
    if (this._syncingPages) {
      this._resyncPages = true;
      return;
    }
    this._syncingPages = true;
    try {
      do {
        this._resyncPages = false;
        const generation = this.generation;
        const center = this.currentPage || 1;
        const wanted = new Set();
        for (const vis of this.visibleSet) {
          for (let d = -1; d <= 1; d++) {
            const n = vis + d;
            if (n >= 1 && n <= this.totalPages) wanted.add(n);
          }
        }
        for (let d = -2; d <= 2; d++) {
          const n = center + d;
          if (n >= 1 && n <= this.totalPages) wanted.add(n);
        }

        // Render needed pages
        const sortedWanted = [...wanted].sort((a, b) => Math.abs(a - center) - Math.abs(b - center));
        for (const num of sortedWanted) {
          if (generation !== this.generation) return;
          const entry = this.pageEntries.get(num);
          if (entry && !entry.rendered && !entry.rendering) {
            await this._renderSinglePage(num, generation);
          }
        }

        // Evict far-away rendered canvases to keep memory bounded on large PDFs
        if (this.totalPages > 14) {
          for (const entry of this.pageEntries.values()) {
            if (entry.rendered && !wanted.has(entry.pageNumber) && Math.abs(entry.pageNumber - center) > 6) {
              if (entry.renderTask) { entry.renderTask.cancel(); }
              entry.rendered = false;
              entry.canvas = null;
              entry.textLines = [];
              entry.surface.replaceChildren();
              this.onPageUnmounted?.(entry.pageNumber);
            }
          }
        }
      } while (this._resyncPages && this.document);
    } finally {
      this._syncingPages = false;
      this._resyncPages = false;
    }
  }

  _scheduleSlideSnap(delayMs = 450) {
    clearTimeout(this._snapTimer);
    this._snapTimer = setTimeout(() => {
      if (!this.document || this.busy || !this.isSlideDeck || this._programmaticTarget) return;
      if (this.isScrollActive?.()) {
        this._scheduleSlideSnap(250);
        return;
      }
      const e = this.pageEntries.get(this.currentPage);
      if (e && Math.abs(this.stage.scrollTop - e.slot.offsetTop) > 4) {
        this.stage.scrollTo({top: e.slot.offsetTop, behavior: "smooth"});
      }
    }, delayMs);
  }

  _onScroll() {
    if (!this.document || !this.pageEntries.size) return;
    if (this.isSlideDeck && !this._programmaticTarget) {
      this._scheduleSlideSnap(450);
    }
    if (this._scrollRaf != null) return;
    this._scrollRaf = requestAnimationFrame(() => {
      this._scrollRaf = null;
      this._updateCurrentPageFromScroll();
      this._syncVisiblePages();
    });
  }

  _updateCurrentPageFromScroll() {
    if (!this.pageEntries.size) return;
    if (this._programmaticTarget) {
      const now = performance.now();
      const closeEnough = Math.abs(this.stage.scrollTop - this._programmaticTarget.targetTop) <= 16;
      if (closeEnough || now >= this._programmaticTarget.until) {
        this._programmaticTarget = null;
      } else {
        if (this.currentPage !== this._programmaticTarget.page) {
          this.currentPage = this._programmaticTarget.page;
          this.onPageChange?.(this.currentPage);
        }
        return;
      }
    }
    const stageMid = this.stage.scrollTop + this.stage.clientHeight * 0.45;
    let bestPage = this.currentPage || 1;
    let bestDist = Infinity;
    for (const entry of this.pageEntries.values()) {
      const box = this.isSlideDeck ? entry.slot : entry.surface;
      const top = box.offsetTop;
      const bottom = top + box.offsetHeight;
      const dist = (stageMid >= top && stageMid <= bottom) ? 0 : Math.abs(stageMid - (top + box.offsetHeight * 0.5));
      if (dist < bestDist) {
        bestDist = dist;
        bestPage = entry.pageNumber;
      }
    }
    if (bestPage !== this.currentPage) {
      this.currentPage = bestPage;
      this.onPageChange?.(bestPage);
    }
  }

  async scrollToPage(number, behavior = null) {
    if (!this.document || number < 1 || number > this.totalPages) return false;
    const entry = this.pageEntries.get(number);
    if (!entry) return false;
    clearTimeout(this._snapTimer);
    const anchorEl = this.isSlideDeck ? entry.slot : entry.surface;
    const stageRect = this.stage.getBoundingClientRect();
    const surfaceRect = anchorEl.getBoundingClientRect();
    const targetTop = this.isSlideDeck
      ? Math.max(0, Math.round(anchorEl.offsetTop))
      : Math.max(0, Math.round(this.stage.scrollTop + (surfaceRect.top - stageRect.top) - 8));
    const jumpDist = Math.abs(number - (this.currentPage || 1));
    const reqBehavior = behavior ?? (this.isSlideDeck ? "auto" : "smooth");
    const effBehavior = this.isSlideDeck
      ? (reqBehavior === "smooth-force" ? "smooth" : "auto")
      : ((reqBehavior === "smooth" && jumpDist <= 4) ? "smooth" : "auto");
    this._programmaticTarget = {
      page: number,
      targetTop,
      until: performance.now() + (effBehavior === "smooth" ? 950 : 120),
    };
    this.currentPage = number;
    this.onPageChange?.(number);
    this.stage.scrollTo({top: targetTop, behavior: effBehavior});
    const gen = this.generation;
    await this._renderSinglePage(number, gen);
    await this._syncVisiblePages();
    if (gen === this.generation && this._programmaticTarget?.page === number) {
      const refinedTop = this.isSlideDeck
        ? Math.max(0, Math.round(anchorEl.offsetTop))
        : Math.max(0, Math.round(this.stage.scrollTop + (anchorEl.getBoundingClientRect().top - this.stage.getBoundingClientRect().top) - 8));
      this._programmaticTarget.targetTop = refinedTop;
      if (effBehavior === "auto" && Math.abs(this.stage.scrollTop - refinedTop) > (this.isSlideDeck ? 2 : 16)) {
        this.stage.scrollTo({top: refinedTop, behavior: "auto"});
      }
    }
    return true;
  }

  async renderPage(number) {
    return this.scrollToPage(number, "auto");
  }

  async refresh() {
    if (!this.document) return;
    if (this.busy) { this.pendingRefresh = true; return; }
    const activePage = this._programmaticTarget?.page || this.currentPage || 1;
    const entry = this.pageEntries.get(activePage);
    let ratio = 0;
    if (!this.isSlideDeck && !this._programmaticTarget && entry && entry.surface.offsetHeight > 0) {
      ratio = Math.max(0, Math.min(0.95, (this.stage.scrollTop - entry.surface.offsetTop + 8) / entry.surface.offsetHeight));
    }
    await this.buildLayout(activePage, ratio);
  }

  clearSearchHighlight() {
    clearTimeout(this._searchMarkerTimer);
    if (this._searchMarker) {
      this._searchMarker.remove();
      this._searchMarker = null;
    }
  }

  async getPageText(number) {
    if (!this.document || number < 1 || number > this.totalPages) return {fullText: "", normFull: "", lines: []};
    const cached = this.pageTextCache.get(number);
    if (cached) return cached;
    const page = await this.document.getPage(number);
    const vp = page.getViewport({scale: 1});
    const textContent = await page.getTextContent();
    const lines = [];
    for (const item of textContent?.items || []) {
      const str = item?.str;
      if (!str || !str.trim() || !Array.isArray(item.transform) || item.transform.length < 6) continue;
      const vpPt = vp.convertToViewportPoint(item.transform[4], item.transform[5]);
      const yRatio = Math.max(0.02, Math.min(0.96, vpPt[1] / Math.max(vp.height, 1)));
      const last = lines[lines.length - 1];
      if (last && Math.abs(last.yRatio - yRatio) < 0.015) {
        last.text += (last.text.endsWith(" ") || str.startsWith(" ") ? "" : " ") + str.trim();
      } else {
        lines.push({text: str.trim(), yRatio});
      }
    }
    for (const line of lines) line.norm = stripDiacritics(line.text);
    if (!lines.length && this.embeddedSlideText.has(number)) {
      const meta = this.embeddedSlideText.get(number);
      const slideLines = (meta?.lines || [])
        .filter(l => l?.text && String(l.text).trim())
        .map(l => ({
          text: String(l.text).trim(),
          yRatio: Math.max(0.02, Math.min(0.96, Number(l.yRatio) || 0.25)),
          norm: stripDiacritics(l.text),
        }));
      const full = slideLines.length
        ? slideLines.map(l => l.text).join("\n")
        : String(meta?.fullText || "").trim();
      const info = {fullText: full, normFull: stripDiacritics(full), lines: slideLines};
      this.pageTextCache.set(number, info);
      return info;
    }
    const fullText = lines.map(l => l.text).join("\n");
    const info = {fullText, normFull: stripDiacritics(fullText), lines};
    this.pageTextCache.set(number, info);
    return info;
  }

  async _jumpToMatch(match) {
    if (!match) return;
    await this.scrollToPage(match.pageNumber, "smooth");
    const entry = this.pageEntries.get(match.pageNumber);
    if (!entry) return;
    const targetTop = Math.max(
      0,
      entry.surface.offsetTop + match.yRatio * entry.surface.offsetHeight - this.stage.clientHeight * 0.35,
    );
    this.stage.scrollTo({top: targetTop, behavior: "smooth"});
    this.clearSearchHighlight();
    const marker = document.createElement("div");
    marker.className = "search-pulse-marker";
    marker.style.top = `${Math.round(match.yRatio * 1000) / 10}%`;
    marker.textContent = match.snippet.slice(0, 64);
    entry.surface.append(marker);
    this._searchMarker = marker;
    this._searchMarkerTimer = setTimeout(() => this.clearSearchHighlight(), 4500);
  }

  async searchText(query) {
    this.searchQuery = String(query || "").trim();
    this.searchResults = [];
    this.searchIndex = -1;
    this.clearSearchHighlight();
    const normQ = stripDiacritics(this.searchQuery);
    if (!normQ || !this.document) return {query: this.searchQuery, total: 0, index: -1, match: null};

    for (let num = 1; num <= this.totalPages; num++) {
      const info = await this.getPageText(num);
      if (!info.normFull.includes(normQ)) continue;
      let pageHits = 0;
      for (const line of info.lines) {
        if (line.norm.includes(normQ)) {
          this.searchResults.push({pageNumber: num, yRatio: line.yRatio, snippet: line.text});
          pageHits++;
        }
      }
      if (pageHits === 0) {
        this.searchResults.push({pageNumber: num, yRatio: 0.25, snippet: this.searchQuery});
      }
    }
    if (!this.searchResults.length) return {query: this.searchQuery, total: 0, index: -1, match: null};
    this.searchIndex = 0;
    const match = this.searchResults[0];
    await this._jumpToMatch(match);
    return {query: this.searchQuery, total: this.searchResults.length, index: 0, match};
  }

  async stepSearchResult(delta = 1) {
    if (!this.searchResults.length) return {query: this.searchQuery, total: 0, index: -1, match: null};
    const n = this.searchResults.length;
    this.searchIndex = ((this.searchIndex + delta) % n + n) % n;
    const match = this.searchResults[this.searchIndex];
    await this._jumpToMatch(match);
    return {query: this.searchQuery, total: n, index: this.searchIndex, match};
  }
}
