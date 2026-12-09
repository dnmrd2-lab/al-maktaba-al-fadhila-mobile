// HTML template for the in-app PDF reader (pdf.js inside a WebView/iframe).
// Shared by the native reader (app/reader/[id].tsx) and the web reader (app/reader/[id].web.tsx).

import { PDFJS_ENGINE, PDFJS_WORKER } from "./pdfjs-bundle";

export type PdfHtmlOptions = {
  /** When set, the page asks the host for the local file (chunked) instead of streaming pdfUrl. pdfUrl stays as the cloud fallback. */
  localSize?: number;
  /** Highlight palette + initial marks (stored as page fractions). */
  highlights?: unknown[];
};

export function buildPdfHtml(
  pdfUrl: string,
  initialPage: number,
  options: PdfHtmlOptions = {},
): string {
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=4.0, minimum-scale=1.0, user-scalable=yes" />
  <title>قارئ الكتاب</title>
  <script>${PDFJS_ENGINE}</script>
  <script id="pdf-worker-src" type="text/plain">${PDFJS_WORKER}</script>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
    html, body {
      width: 100%;
      height: 100%;
      min-height: 100%;
      margin: 0;
      padding: 0;
      background: #FAF8F5;
      color: #103629;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Cairo", sans-serif;
      overflow-x: hidden;
      overflow-y: auto;
      user-select: none;
      -webkit-user-select: none;
    }
    #page-box { position: relative; display: block; line-height: 0; direction: ltr; }
    #hl-layer, #text-layer, #area-layer { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }
    #hl-layer { pointer-events: none; z-index: 1; mix-blend-mode: multiply; }
    .hl-rect { position: absolute; border-radius: 2px; }
    #sh-layer { position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: none; z-index: 1; mix-blend-mode: multiply; }
    .sh-rect { position: absolute; border-radius: 2px; background: rgba(255, 235, 59, 0.55); }
    .sh-rect.sh-active { background: rgba(255, 214, 0, 0.95); outline: 2px solid #ff8f00; }
    .hl-note { position: absolute; width: 14px; height: 14px; border-radius: 50%; background: #103629; color: #fff; font-size: 9px; line-height: 14px; text-align: center; }
    #text-layer { z-index: 2; overflow: hidden; opacity: 1; line-height: 1; -webkit-user-select: text; user-select: text; -webkit-touch-callout: none; }
    #text-layer span, #text-layer br { color: transparent; position: absolute; white-space: pre; cursor: text; transform-origin: 0% 0%; -webkit-user-select: text; user-select: text; }
    #text-layer ::selection { background: rgba(0, 90, 200, 0.28); }
    #area-layer { z-index: 3; display: none; touch-action: none; }
    #area-box { position: absolute; border: 2px dashed #103629; background: rgba(230, 180, 0, 0.25); display: none; }
    #wrapper {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      width: 100%;
      min-height: 100vh;
      min-height: 100dvh;
      padding: 0;
      margin: 0;
      background: #FAF8F5;
    }
    #canvas-container {
      width: 100%;
      min-height: 100vh;
      min-height: 100dvh;
      display: flex;
      justify-content: center;
      align-items: center;
      touch-action: pan-x pan-y pinch-zoom;
      position: relative;
      background: #FAF8F5;
    }
    canvas {
      display: block;
      box-shadow: 0 4px 20px rgba(0,0,0,0.12);
      background: #ffffff;
      max-width: 100%;
      border-radius: 4px;
    }
    #loader {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      margin-top: 80px;
      color: #103629;
      font-size: 14px;
      font-weight: 700;
      gap: 14px;
    }
    .spinner {
      width: 38px;
      height: 38px;
      border: 3px solid rgba(16, 54, 41, 0.2);
      border-top-color: #103629;
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    #page-spinner {
      display: none;
      position: fixed;
      bottom: 14px;
      left: 14px;
      z-index: 30;
      background: rgba(16, 54, 41, 0.85);
      border-radius: 999px;
      padding: 6px 14px;
      color: #ffffff;
      font-size: 12px;
      font-weight: 700;
      align-items: center;
      gap: 8px;
      flex-direction: row;
    }
    #page-spinner .mini-spin {
      width: 14px;
      height: 14px;
      border: 2px solid rgba(255,255,255,0.35);
      border-top-color: #ffffff;
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
    }
    #error-box {
      display: none;
      margin: 40px 16px;
      padding: 20px;
      background: rgba(192, 57, 43, 0.1);
      border: 1px solid #c0392b;
      border-radius: 12px;
      color: #922b21;
      text-align: center;
      font-size: 13px;
      line-height: 22px;
    }
    #error-retry-btn {
      display: inline-block;
      margin-top: 12px;
      padding: 8px 18px;
      background: #103629;
      color: #ffffff;
      border-radius: 8px;
      font-weight: 700;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <div id="wrapper">
    <div id="loader">
      <div class="spinner"></div>
      <div id="loader-text">جارٍ تحميل صفحات الكتاب وتنسيق الخطوط...</div>
    </div>
    <div id="error-box"></div>
    <div id="page-spinner"><div class="mini-spin"></div><span>جارٍ تجهيز الصفحة...</span></div>
    <div id="canvas-container">
      <div id="page-box">
        <canvas id="pdf-render-canvas"></canvas>
        <div id="hl-layer"></div>
        <div id="sh-layer"></div>
        <div id="text-layer"></div>
        <div id="area-layer"><div id="area-box"></div></div>
      </div>
    </div>
  </div>

  <script>
    const pdfUrl = ${JSON.stringify(pdfUrl || "")};
    const localSize = ${Number(options.localSize || 0)};
    let highlights = ${JSON.stringify(options.highlights || [])};
    let areaMode = false;
    let currentPage = ${initialPage};
    let pdfDoc = null;
    let pageRendering = false;
    let pageNumPending = null;
    let userZoom = 1.0;
    const canvas = document.getElementById('pdf-render-canvas');
    const ctx = canvas.getContext('2d');

    const CDN_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    function useBundledWorker() {
      try {
        const txt = document.getElementById('pdf-worker-src').textContent;
        pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([txt], { type: 'application/javascript' }));
        return true;
      } catch (e) { return false; }
    }
    if (window.pdfjsLib) {
      if (!useBundledWorker()) pdfjsLib.GlobalWorkerOptions.workerSrc = CDN_WORKER;
    }

    function notifyRN(data) {
      if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
        window.ReactNativeWebView.postMessage(JSON.stringify(data));
      } else if (window.parent && window.parent !== window) {
        window.parent.postMessage(JSON.stringify(data), '*');
      }
    }

    function showLoader(text) {
      const loader = document.getElementById('loader');
      const loaderText = document.getElementById('loader-text');
      if (loader) loader.style.display = 'flex';
      if (loaderText && text) loaderText.textContent = text;
    }

    function hideLoader() {
      const loader = document.getElementById('loader');
      if (loader) loader.style.display = 'none';
    }

    const MAX_CACHED_PAGES = 10;
    const pageCache = new Map();
    const textCache = new Map();

    function showPageSpinner() {
      const el = document.getElementById('page-spinner');
      if (el) el.style.display = 'flex';
    }

    function hidePageSpinner() {
      const el = document.getElementById('page-spinner');
      if (el) el.style.display = 'none';
    }

    function computePageLayout(page) {
      const dpr = Math.min(window.devicePixelRatio || 2, 3);
      const winW = window.innerWidth || document.documentElement.clientWidth || 360;
      const winH = window.innerHeight || document.documentElement.clientHeight || 640;
      const unscaledViewport = page.getViewport({ scale: 1.0 });
      let baseScale = (winW - 4) / unscaledViewport.width;
      if (winW > winH) {
        const heightFitScale = (winH - 8) / unscaledViewport.height;
        baseScale = Math.min(baseScale, heightFitScale);
      }
      const fitScale = Math.max(baseScale * userZoom, 0.35);
      const viewport = page.getViewport({ scale: fitScale });
      return { viewport: viewport, dpr: dpr };
    }

    function cachePageImage(num, offCanvas, layout) {
      try {
        if (pageCache.has(num)) pageCache.delete(num);
        pageCache.set(num, {
          dataUrl: offCanvas.toDataURL('image/jpeg', 0.85),
          width: offCanvas.width,
          height: offCanvas.height,
          cssWidth: Math.floor(layout.viewport.width),
          cssHeight: Math.floor(layout.viewport.height)
        });
        while (pageCache.size > MAX_CACHED_PAGES) {
          pageCache.delete(pageCache.keys().next().value);
        }
      } catch (e) { /* skip caching on quota errors */ }
    }

    function renderOffscreen(num, done) {
      pdfDoc.getPage(num).then(function(page) {
        const layout = computePageLayout(page);
        const off = document.createElement('canvas');
        off.width = Math.floor(layout.viewport.width * layout.dpr);
        off.height = Math.floor(layout.viewport.height * layout.dpr);
        const offCtx = off.getContext('2d');
        offCtx.setTransform(layout.dpr, 0, 0, layout.dpr, 0, 0);
        offCtx.fillStyle = '#ffffff';
        offCtx.fillRect(0, 0, layout.viewport.width, layout.viewport.height);
        return page.render({ canvasContext: offCtx, viewport: layout.viewport }).promise.then(function() {
          cachePageImage(num, off, layout);
          done(true);
        });
      }).catch(function() { done(false); });
    }

    function swapToCanvas(entry) {
      const img = new Image();
      img.onload = function() {
        canvas.width = entry.width;
        canvas.height = entry.height;
        canvas.style.width = entry.cssWidth + 'px';
        canvas.style.height = entry.cssHeight + 'px';
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(img, 0, 0);
        layoutOverlays(entry.cssWidth, entry.cssHeight);
        buildTextLayer(currentPage, entry.cssWidth, entry.cssHeight);
        drawHighlights();
      };
      img.src = entry.dataUrl;
    }

    // ---------- Overlays: text layer, highlights, area mode ----------
    const pageBox = document.getElementById('page-box');
    const hlLayer = document.getElementById('hl-layer');
    const textLayerEl = document.getElementById('text-layer');
    const areaLayer = document.getElementById('area-layer');
    const areaBox = document.getElementById('area-box');
    let textLayerPage = 0;
    let textLayerToken = 0;

    function layoutOverlays(w, h) {
      pageBox.style.width = w + 'px';
      pageBox.style.height = h + 'px';
    }

    function buildTextLayer(num, w, h) {
      textLayerEl.innerHTML = '';
      textLayerPage = 0;
      if (!pdfDoc || !pdfjsLib.renderTextLayer) return;
      const token = ++textLayerToken;
      pdfDoc.getPage(num).then(function(page) {
        const layout = computePageLayout(page);
        return page.getTextContent().then(function(tc) {
          if (token !== textLayerToken) return;
          if (!tc.items || tc.items.length === 0) return;
          textLayerEl.style.width = Math.floor(layout.viewport.width) + 'px';
          textLayerEl.style.height = Math.floor(layout.viewport.height) + 'px';
          textLayerEl.style.setProperty('--scale-factor', String(layout.viewport.scale));
          const task = pdfjsLib.renderTextLayer({ textContentSource: tc, container: textLayerEl, viewport: layout.viewport, textDivs: [] });
          const done = function() { if (token === textLayerToken) { textLayerPage = num; if (window.__refreshSearchHl) window.__refreshSearchHl(); } };
          if (task && task.promise) task.promise.then(done, function() {}); else done();
        });
      }).catch(function() {});
    }

    function pageHighlights(num) {
      return highlights.filter(function(h) { return h.page === num; });
    }

    function drawHighlights() {
      hlLayer.innerHTML = '';
      const list = pageHighlights(currentPage);
      list.forEach(function(h) {
        (h.rects || []).forEach(function(r) {
          const d = document.createElement('div');
          d.className = 'hl-rect';
          d.style.left = (r.x * 100) + '%';
          d.style.top = (r.y * 100) + '%';
          d.style.width = (r.w * 100) + '%';
          d.style.height = (r.h * 100) + '%';
          d.style.background = h.color;
          d.style.opacity = '0.5';
          hlLayer.appendChild(d);
        });
        if (h.note && h.rects && h.rects[0]) {
          const n = document.createElement('div');
          n.className = 'hl-note';
          n.textContent = '\u270E';
          n.style.left = 'calc(' + (h.rects[0].x * 100) + '% - 7px)';
          n.style.top = 'calc(' + (h.rects[0].y * 100) + '% - 7px)';
          hlLayer.appendChild(n);
        }
      });
    }

    window.setHighlights = function(list) {
      highlights = Array.isArray(list) ? list : [];
      drawHighlights();
    };

    window.setAreaMode = function(on) {
      areaMode = !!on;
      areaLayer.style.display = areaMode ? 'block' : 'none';
      areaBox.style.display = 'none';
      textLayerEl.style.pointerEvents = areaMode ? 'none' : 'auto';
    };

    window.clearSelection = function() {
      const sel = window.getSelection && window.getSelection();
      if (sel) sel.removeAllRanges();
      lastSelKey = '';
    };

    // Text selection -> fraction rects reported to the host
    let selTimer = null;
    let lastSelKey = '';
    document.addEventListener('selectionchange', function() {
      clearTimeout(selTimer);
      selTimer = setTimeout(reportSelection, 300);
    });

    function reportSelection() {
      const sel = window.getSelection && window.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed || !sel.toString().trim()) {
        if (lastSelKey !== '') { lastSelKey = ''; notifyRN({ type: 'selection', page: currentPage, rects: [], text: '' }); }
        return;
      }
      const range = sel.getRangeAt(0);
      if (!textLayerEl.contains(range.commonAncestorContainer)) return;
      const box = pageBox.getBoundingClientRect();
      if (!box.width || !box.height) return;
      const rects = [];
      Array.prototype.forEach.call(range.getClientRects(), function(r) {
        if (r.width < 1 || r.height < 1) return;
        if (r.width > box.width * 1.01 && r.height > box.height * 0.9) return;
        rects.push({
          x: Math.max(0, (r.left - box.left) / box.width),
          y: Math.max(0, (r.top - box.top) / box.height),
          w: Math.min(1, r.width / box.width),
          h: Math.min(1, r.height / box.height)
        });
      });
      if (!rects.length) return;
      const text = sel.toString().replace(/\\s+/g, ' ').trim();
      lastSelKey = text + rects.length;
      notifyRN({ type: 'selection', page: currentPage, rects: rects, text: text.slice(0, 1500) });
    }

    // Area rectangle (for scanned books)
    let areaStart = null;
    function areaPoint(e) {
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]) || e;
      const box = pageBox.getBoundingClientRect();
      return {
        x: Math.min(Math.max((t.clientX - box.left) / box.width, 0), 1),
        y: Math.min(Math.max((t.clientY - box.top) / box.height, 0), 1)
      };
    }
    function drawAreaBox(a, b) {
      const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
      areaBox.style.display = 'block';
      areaBox.style.left = (x * 100) + '%';
      areaBox.style.top = (y * 100) + '%';
      areaBox.style.width = (Math.abs(a.x - b.x) * 100) + '%';
      areaBox.style.height = (Math.abs(a.y - b.y) * 100) + '%';
    }
    areaLayer.addEventListener('touchstart', function(e) {
      if (e.touches.length !== 1) return;
      areaStart = areaPoint(e);
      drawAreaBox(areaStart, areaStart);
    }, { passive: true });
    areaLayer.addEventListener('touchmove', function(e) {
      if (!areaStart) return;
      e.preventDefault();
      drawAreaBox(areaStart, areaPoint(e));
    }, { passive: false });
    areaLayer.addEventListener('touchend', function(e) {
      if (!areaStart) return;
      const end = areaPoint(e);
      const x = Math.min(areaStart.x, end.x), y = Math.min(areaStart.y, end.y);
      const w = Math.abs(areaStart.x - end.x), h = Math.abs(areaStart.y - end.y);
      areaStart = null;
      if (w < 0.03 || h < 0.01) { areaBox.style.display = 'none'; return; }
      notifyRN({ type: 'selection', page: currentPage, rects: [{ x: x, y: y, w: w, h: h }], text: '', area: true });
    }, { passive: true });
    // mouse support for the web build
    areaLayer.addEventListener('mousedown', function(e) { areaStart = areaPoint(e); drawAreaBox(areaStart, areaStart); });
    areaLayer.addEventListener('mousemove', function(e) { if (areaStart) drawAreaBox(areaStart, areaPoint(e)); });
    areaLayer.addEventListener('mouseup', function(e) {
      if (!areaStart) return;
      const end = areaPoint(e);
      const x = Math.min(areaStart.x, end.x), y = Math.min(areaStart.y, end.y);
      const w = Math.abs(areaStart.x - end.x), h = Math.abs(areaStart.y - end.y);
      areaStart = null;
      if (w < 0.03 || h < 0.01) { areaBox.style.display = 'none'; return; }
      notifyRN({ type: 'selection', page: currentPage, rects: [{ x: x, y: y, w: w, h: h }], text: '', area: true });
    });

    function hitHighlight(clientX, clientY) {
      const box = pageBox.getBoundingClientRect();
      if (!box.width) return null;
      const fx = (clientX - box.left) / box.width;
      const fy = (clientY - box.top) / box.height;
      const list = pageHighlights(currentPage);
      for (let i = list.length - 1; i >= 0; i--) {
        const rs = list[i].rects || [];
        for (let j = 0; j < rs.length; j++) {
          const r = rs[j];
          if (fx >= r.x && fx <= r.x + r.w && fy >= r.y && fy <= r.y + r.h) return list[i].id;
        }
      }
      return null;
    }

    let prefetchTimer = null;
    function schedulePrefetch(center) {
      if (prefetchTimer) clearTimeout(prefetchTimer);
      prefetchTimer = setTimeout(function() {
        if (!pdfDoc) return;
        const targets = [center + 1, center + 2, center + 3, center - 1, center - 2].filter(function(p) {
          return p >= 1 && p <= pdfDoc.numPages && !pageCache.has(p);
        });
        let i = 0;
        function next() {
          if (i >= targets.length) return;
          const p = targets[i++];
          if (pageCache.has(p)) { next(); return; }
          renderOffscreen(p, function() { setTimeout(next, 80); });
        }
        next();
      }, 150);
    }

    function finishRender(num) {
      pageRendering = false;
      hideLoader();
      hidePageSpinner();
      if (pageNumPending !== null) {
        const pending = pageNumPending;
        pageNumPending = null;
        renderPage(pending);
        return;
      }
      schedulePrefetch(num);
    }

    function renderPage(num) {
      if (!pdfDoc) return;
      pageRendering = true;
      const cached = pageCache.get(num);
      if (cached) {
        pageCache.delete(num);
        pageCache.set(num, cached);
        swapToCanvas(cached);
        finishRender(num);
      } else {
        showPageSpinner();
        renderOffscreen(num, function(ok) {
          const entry = pageCache.get(num);
          if (entry) swapToCanvas(entry);
          finishRender(num);
        });
      }
      notifyRN({ type: 'pageChange', page: num });
    }

    function queueRenderPage(num) {
      if (pageRendering) { pageNumPending = num; } else { renderPage(num); }
    }

    window.goToPage = function(target) {
      const p = parseInt(target, 10);
      if (!isNaN(p) && pdfDoc && p >= 1 && p <= pdfDoc.numPages) {
        currentPage = p;
        queueRenderPage(currentPage);
      }
    };

    window.changeScale = function(delta) {
      userZoom = Math.min(Math.max(userZoom + delta, 0.75), 3.0);
      pageCache.clear();
      notifyRN({ type: 'zoomChange', zoom: userZoom });
      if (pdfDoc) queueRenderPage(currentPage);
    };

    window.resetScale = function() {
      userZoom = 1.0;
      pageCache.clear();
      notifyRN({ type: 'zoomChange', zoom: 1.0 });
      if (pdfDoc) queueRenderPage(currentPage);
    };

    let resizeTimer = null;
    function handleScreenResize() {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function() {
        if (pdfDoc && !pageRendering) {
          pageCache.clear();
          renderPage(currentPage);
        }
      }, 120);
    }
    window.addEventListener('resize', handleScreenResize);
    window.addEventListener('orientationchange', handleScreenResize);

    // Touch gesture handling: Single touch for swipe and single-tap for controls toggle
    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartTime = 0;
    let touchCount = 0;

    window.addEventListener('touchstart', function(e) {
      touchCount = e.touches.length;
      if (e.touches.length === 1) {
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
        touchStartTime = Date.now();
      }
    }, { passive: true });

    window.addEventListener('touchmove', function(e) {
      if (e.touches.length > 1) {
        touchCount = e.touches.length;
      }
    }, { passive: true });

    window.addEventListener('touchend', function(e) {
      if (touchCount !== 1 || !e.changedTouches || e.changedTouches.length === 0) {
        return;
      }

      const endX = e.changedTouches[0].clientX;
      const endY = e.changedTouches[0].clientY;
      const deltaX = endX - touchStartX;
      const deltaY = endY - touchStartY;
      const elapsed = Date.now() - touchStartTime;

      if (areaMode) return;
      const selNow = window.getSelection && window.getSelection();
      if (selNow && !selNow.isCollapsed && selNow.toString().trim()) return;

      if (Math.abs(deltaX) < 12 && Math.abs(deltaY) < 12 && elapsed < 350) {
        const hid = hitHighlight(endX, endY);
        if (hid) { notifyRN({ type: 'highlightTap', id: hid }); return; }
        notifyRN({ type: 'toggleControls' });
        return;
      }

      if (userZoom <= 1.05 && elapsed < 650) {
        const absX = Math.abs(deltaX);
        const absY = Math.abs(deltaY);
        if (absX > 45 && absX > absY * 1.3) {
          // Turn the page right here (no round trip through the app); the app is told via pageChange.
          if (pdfDoc) {
            if (deltaX > 45) { window.goToPage(currentPage + 1); }
            else if (deltaX < -45) { window.goToPage(currentPage - 1); }
          }
        }
      }
    }, { passive: true });

    const SKIP_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u0640\u06D6-\u06ED\u08D3-\u08FF\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;
    const KEEP_RE = /[0-9A-Za-z\u00C0-\u024F\u0621-\u064A\u0660-\u0669\u066E-\u06D3\u06FA-\u06FF]/;
    function normalizeWithMap(raw) {
      let norm = '';
      const map = [];
      let lastSpace = true;
      for (let i = 0; i < raw.length; i++) {
        let folded = raw[i];
        try { folded = raw[i].normalize('NFKC'); } catch (e) {}
        for (let k = 0; k < folded.length; k++) {
          let ch = folded[k];
          if (SKIP_RE.test(ch)) continue;
          if (!KEEP_RE.test(ch)) {
            if (!lastSpace) { norm += ' '; map.push(i); lastSpace = true; }
            continue;
          }
          if (ch === '\u0622' || ch === '\u0623' || ch === '\u0625' || ch === '\u0671') ch = '\u0627';
          else if (ch === '\u0649' || ch === '\u0626' || ch === '\u06CC') ch = '\u064A';
          else if (ch === '\u0629' || ch === '\u06C1') ch = '\u0647';
          else if (ch === '\u0624') ch = '\u0648';
          else if (ch === '\u06A9') ch = '\u0643';
          else ch = ch.toLowerCase();
          norm += ch;
          map.push(i);
          lastSpace = false;
        }
      }
      if (norm.length && norm.charAt(norm.length - 1) === ' ') { norm = norm.slice(0, -1); map.pop(); }
      return { norm: norm, map: map };
    }

    // Best approximate occurrence (edit distance) so a phrase still matches OCR text with a few wrong letters.
    function approxFind(hay, needle, maxErr) {
      const m = needle.length, n = hay.length;
      if (!m || !n) return null;
      let prevC = new Int32Array(m + 1), prevS = new Int32Array(m + 1), curC = new Int32Array(m + 1), curS = new Int32Array(m + 1);
      for (let i = 0; i <= m; i++) prevC[i] = i;
      let best = maxErr + 1, bestStart = 0, bestEnd = -1;
      for (let j = 1; j <= n; j++) {
        curC[0] = 0; curS[0] = j;
        const hc = hay.charCodeAt(j - 1);
        for (let i = 1; i <= m; i++) {
          let c = prevC[i - 1] + (hc === needle.charCodeAt(i - 1) ? 0 : 1);
          let st = prevS[i - 1];
          const up = prevC[i] + 1;
          if (up < c) { c = up; st = prevS[i]; }
          const left = curC[i - 1] + 1;
          if (left < c) { c = left; st = curS[i - 1]; }
          curC[i] = c; curS[i] = st;
        }
        if (curC[m] < best) { best = curC[m]; bestStart = curS[m]; bestEnd = j; }
        const tc = prevC; prevC = curC; curC = tc;
        const ts = prevS; prevS = curS; curS = ts;
      }
      return bestEnd >= 0 ? { start: bestStart, end: bestEnd, err: best } : null;
    }

    function getPageText(pageNum, cb) {
      if (textCache.has(pageNum)) { cb(textCache.get(pageNum)); return; }
      pdfDoc.getPage(pageNum).then(function(p) {
        return p.getTextContent();
      }).then(function(tc) {
        const fullText = tc.items.map(function(it) { return it.str; }).join(' ');
        const normalized = normalizeWithMap(fullText);
        const entry = { raw: fullText, norm: normalized.norm, map: normalized.map };
        if (textCache.size > 400) textCache.clear();
        textCache.set(pageNum, entry);
        cb(entry);
      }).catch(function() { cb(null); });
    }


    // ---------- In-book search highlight (yellow, steps through every occurrence) ----------
    const shLayer = document.getElementById('sh-layer');
    let shQuery = '';
    let shOcc = [];
    let shIdx = 0;
    let shWant = 'first';
    let shPending = false;

    function shClear() { shLayer.innerHTML = ''; shOcc = []; }

    function shCollect() {
      const spans = Array.prototype.slice.call(textLayerEl.querySelectorAll('span')).filter(function(sp) { return sp.firstChild && sp.firstChild.nodeType === 3; });
      if (!spans.length) return [];
      let raw = '';
      const starts = [];
      spans.forEach(function(sp) { starts.push(raw.length); raw += sp.textContent + ' '; });
      const n = normalizeWithMap(raw);
      const q = normalizeWithMap(shQuery.trim()).norm.split(' ').filter(Boolean).join(' ');
      if (!q) return [];
      function find(needle) {
        const out = [];
        let from = 0;
        while (needle) {
          const pos = n.norm.indexOf(needle, from);
          if (pos === -1) break;
          out.push([pos, pos + needle.length]);
          from = pos + needle.length;
        }
        return out;
      }
      let hits = find(q);
      if (!hits.length && q.indexOf(' ') !== -1 && q.length >= 8) {
        const mm = q.length;
        const ap = approxFind(n.norm, q, Math.floor(mm * (mm >= 15 ? 0.35 : 0.2)));
        if (ap && ap.end > ap.start) hits = [[ap.start, ap.end]];
      }
      function spanOf(rawIdx) {
        let lo = 0, hi = starts.length - 1;
        while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= rawIdx) lo = mid; else hi = mid - 1; }
        return lo;
      }
      const boxRect = shLayer.getBoundingClientRect();
      const occ = [];
      hits.forEach(function(h) {
        const rs = n.map[h[0]];
        const re = n.map[Math.min(h[1] - 1, n.map.length - 1)] + 1;
        const rects = [];
        for (let si = spanOf(rs); si < spans.length && starts[si] < re; si++) {
          const tn = spans[si].firstChild;
          const a = Math.max(0, rs - starts[si]);
          const b = Math.min(tn.length, re - starts[si]);
          if (b <= a) continue;
          try {
            const r = document.createRange();
            r.setStart(tn, a);
            r.setEnd(tn, b);
            const list = r.getClientRects();
            for (let k = 0; k < list.length; k++) {
              const c = list[k];
              if (c.width < 1 || c.height < 1) continue;
              rects.push({ l: c.left - boxRect.left, t: c.top - boxRect.top, w: c.width, h: c.height });
            }
          } catch (e) {}
        }
        if (rects.length) occ.push(rects);
      });
      return occ;
    }

    function shDraw() {
      shLayer.innerHTML = '';
      shOcc.forEach(function(rects, i) {
        rects.forEach(function(r) {
          const d = document.createElement('div');
          d.className = 'sh-rect' + (i === shIdx ? ' sh-active' : '');
          d.style.left = r.l + 'px';
          d.style.top = r.t + 'px';
          d.style.width = r.w + 'px';
          d.style.height = r.h + 'px';
          shLayer.appendChild(d);
        });
      });
      notifyRN({ type: 'hlState', index: shOcc.length ? shIdx + 1 : 0, count: shOcc.length, page: currentPage });
    }

    window.__refreshSearchHl = function() {
      if (!shQuery) { shClear(); return; }
      if (textLayerPage !== currentPage) { shClear(); return; }
      shOcc = shCollect();
      if (shPending) {
        shIdx = shWant === 'last' ? Math.max(0, shOcc.length - 1) : 0;
        shPending = false;
      } else if (shIdx >= shOcc.length) {
        shIdx = 0;
      }
      shDraw();
    };

    // Called after the app jumps to a result page. which = 'first' | 'last' (which occurrence on that page to activate).
    window.setSearchHighlight = function(query, which) {
      shQuery = String(query || '');
      shWant = which === 'last' ? 'last' : 'first';
      shPending = true;
      shClear();
      let tries = 0;
      (function wait() {
        if (!shQuery) return;
        if (textLayerPage === currentPage && textLayerEl.childNodes.length) { window.__refreshSearchHl(); return; }
        if (++tries > 40) { notifyRN({ type: 'hlState', index: 0, count: 0, page: currentPage }); return; }
        setTimeout(wait, 150);
      })();
    };

    window.clearSearchHighlight = function() { shQuery = ''; shPending = false; shClear(); notifyRN({ type: 'hlState', index: 0, count: 0, page: currentPage }); };

    // dir = 1 next, -1 previous. Moves inside the page first; at the edge asks the app for the next result page.
    window.stepSearchHighlight = function(dir) {
      if (!shQuery) { notifyRN({ type: 'hlEdge', dir: dir }); return; }
      const next = shIdx + dir;
      if (shOcc.length && next >= 0 && next < shOcc.length) { shIdx = next; shDraw(); return; }
      notifyRN({ type: 'hlEdge', dir: dir });
    };

    window.searchInPdf = function(query) {
      if (!pdfDoc || !query) {
        notifyRN({ type: 'searchResults', query: query || '', matches: [] });
        return;
      }
      const normQuery = normalizeWithMap(String(query).trim()).norm.replace(/\\s+/g, ' ').trim();
      if (!normQuery) {
        notifyRN({ type: 'searchResults', query: '', matches: [] });
        return;
      }
      const words = normQuery.split(' ').filter(Boolean);
      const matches = [];
      let checked = 0;
      const total = pdfDoc.numPages;
      for (let i = 1; i <= total; i++) {
        (function(pageNum) {
          getPageText(pageNum, function(entry) {
            checked++;
            if (checked % 10 === 0 || checked === total) {
              notifyRN({ type: 'searchProgress', checked: checked, total: total });
            }
            if (entry) {
              const normText = entry.norm;
              const pos = normText.indexOf(normQuery);
              if (pos !== -1) {
                const rawPos = entry.map[Math.min(pos, entry.map.length - 1)] || 0;
                const fullText = entry.raw;
                const start = Math.max(0, rawPos - 40);
                const end = Math.min(fullText.length, rawPos + normQuery.length + 60);
                const snippet = (start > 0 ? '...' : '') + fullText.substring(start, end).trim() + (end < fullText.length ? '...' : '');
                matches.push({ page: pageNum, snippet: snippet });
              }
            }
            if (checked === total) {
              matches.sort(function(a, b) { return a.page - b.page; });
              notifyRN({ type: 'searchResults', query: query, matches: matches.slice(0, 100) });
            }
          });
        })(i);
      }
    };

    function showLoadError(err) {
      hideLoader();
      const box = document.getElementById('error-box');
      if (box) {
        box.style.display = 'block';
        const msg = err && err.message ? String(err.message) : '';
        const isZeroByte = msg.includes('empty') || msg.includes('signature') || msg.includes('Missing PDF');
        box.innerHTML = '<div style="font-weight:800; font-size:15px; margin-bottom:6px;">تعذر عرض صفحات الكتاب</div>' +
          '<div style="font-size:12px; line-height:20px; opacity:0.9;">' +
          (isZeroByte
            ? 'يبدو أن ملف الـ PDF المرفوع فارغ (0 بايت) أو غير مكتمل على السحابة. يرجى إعادة رفع ملف الكتاب الصالح من لوحة الإدارة.'
            : (msg || 'تعذر تحميل ملف PDF.')) +
          '</div>' +
          '<div id="error-retry-btn" onclick="startLoad()">إعادة المحاولة</div>';
      }
      notifyRN({ type: 'error', message: msg || 'load_error' });
    }

    function onDocReady(pdf, source) {
      pdfDoc = pdf;
      hideLoader();
      notifyRN({ type: 'totalLoaded', total: pdf.numPages, source: source });
      if (currentPage > pdf.numPages) currentPage = 1;
      renderPage(currentPage);
    }

    const baseDoc = {
      cMapUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/cmaps/',
      cMapPacked: true,
      standardFontDataUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/standard_fonts/',
      disableFontFace: true,
      enableXfa: false
    };

    // Cloud streaming (used when there is no local copy, or as the fallback)
    function loadFromCloud(retryWithCdnWorker) {
      if (!pdfUrl) { showLoadError(new Error('no_url')); return; }
      showLoader('جارٍ جلب صفحات الكتاب...');
      const cfg = Object.assign({ url: pdfUrl, disableAutoFetch: true, disableStream: false, rangeChunkSize: 262144 }, baseDoc);
      pdfjsLib.getDocument(cfg).promise.then(function(pdf) {
        onDocReady(pdf, 'cloud');
      }).catch(function(err) {
        if (retryWithCdnWorker) {
          pdfjsLib.GlobalWorkerOptions.workerSrc = CDN_WORKER;
          loadFromCloud(false);
          return;
        }
        showLoadError(err);
      });
    }

    // Local copy fed by the host in ~1.5 MB base64 chunks
    let feedParts = [];
    let feedBytes = 0;
    function b64ToBytes(b64) {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    window.__feed = function(b64, isLast) {
      try {
        const bytes = b64ToBytes(b64);
        feedParts.push(bytes);
        feedBytes += bytes.length;
        const loaderText = document.getElementById('loader-text');
        if (loaderText && localSize) loaderText.textContent = 'جارٍ فتح الكتاب من الجهاز... ' + Math.min(99, Math.round(feedBytes / localSize * 100)) + '%';
        if (!isLast) return;
        const all = new Uint8Array(feedBytes);
        let off = 0;
        for (let i = 0; i < feedParts.length; i++) { all.set(feedParts[i], off); off += feedParts[i].length; }
        feedParts = [];
        const cfg = Object.assign({ data: all }, baseDoc);
        pdfjsLib.getDocument(cfg).promise.then(function(pdf) {
          onDocReady(pdf, 'local');
        }).catch(function(err) {
          notifyRN({ type: 'localFailed', message: err && err.message ? String(err.message) : '' });
          loadFromCloud(true);
        });
      } catch (e) {
        feedParts = [];
        notifyRN({ type: 'localFailed', message: String(e && e.message || e) });
        loadFromCloud(true);
      }
    };

    function startLoad() {
      if (!window.pdfjsLib) {
        setTimeout(startLoad, 100);
        return;
      }
      const box = document.getElementById('error-box');
      if (box) box.style.display = 'none';
      if (localSize > 0) {
        showLoader('جارٍ فتح الكتاب من الجهاز...');
        feedParts = [];
        feedBytes = 0;
        notifyRN({ type: 'needData' });
        // If the host never answers, fall back to the cloud.
        setTimeout(function() { if (!pdfDoc && feedBytes === 0) loadFromCloud(true); }, 15000);
      } else {
        loadFromCloud(true);
      }
    }

    startLoad();
  </script>
</body>
</html>`;
}
