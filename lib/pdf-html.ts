// HTML template for the in-app PDF reader (pdf.js inside a WebView/iframe).
// Shared by the native reader (app/reader/[id].tsx) and the web reader (app/reader/[id].web.tsx).

export function buildPdfHtml(
  pdfUrl: string,
  initialPage: number,
): string {
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=4.0, minimum-scale=1.0, user-scalable=yes" />
  <title>قارئ الكتاب</title>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>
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
      <canvas id="pdf-render-canvas"></canvas>
    </div>
  </div>

  <script>
    const pdfUrl = ${JSON.stringify(pdfUrl || "")};
    let currentPage = ${initialPage};
    let pdfDoc = null;
    let pageRendering = false;
    let pageNumPending = null;
    let userZoom = 1.0;
    const canvas = document.getElementById('pdf-render-canvas');
    const ctx = canvas.getContext('2d');

    if (window.pdfjsLib) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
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
      };
      img.src = entry.dataUrl;
    }

    let prefetchTimer = null;
    function schedulePrefetch(center) {
      if (prefetchTimer) clearTimeout(prefetchTimer);
      prefetchTimer = setTimeout(function() {
        if (!pdfDoc) return;
        const targets = [center + 1, center + 2, center - 1].filter(function(p) {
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

      if (Math.abs(deltaX) < 12 && Math.abs(deltaY) < 12 && elapsed < 350) {
        notifyRN({ type: 'toggleControls' });
        return;
      }

      if (userZoom <= 1.05 && elapsed < 650) {
        const absX = Math.abs(deltaX);
        const absY = Math.abs(deltaY);
        if (absX > 45 && absX > absY * 1.3) {
          if (deltaX > 45) {
            notifyRN({ type: 'nextPage' });
          } else if (deltaX < -45) {
            notifyRN({ type: 'prevPage' });
          }
        }
      }
    }, { passive: true });

    function normalizeWithMap(raw) {
      let norm = '';
      const map = [];
      const diacritics = /[\u064B-\u065F\u0670\u0640]/;
      for (let i = 0; i < raw.length; i++) {
        let ch = raw[i];
        if (diacritics.test(ch)) continue;
        if (ch === '\u0622' || ch === '\u0623' || ch === '\u0625' || ch === '\u0671') ch = '\u0627';
        else if (ch === '\u0649' || ch === '\u0626') ch = '\u064A';
        else if (ch === '\u0629') ch = '\u0647';
        else if (ch === '\u0624') ch = '\u0648';
        else ch = ch.toLowerCase();
        norm += ch;
        map.push(i);
      }
      return { norm: norm, map: map };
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

    window.searchInPdf = function(query) {
      if (!pdfDoc || !query) {
        notifyRN({ type: 'searchResults', query: query || '', matches: [] });
        return;
      }
      const normQuery = normalizeWithMap(String(query).trim()).norm.replace(/\s+/g, ' ').trim();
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
              let pos = normText.indexOf(normQuery);
              if (pos === -1 && words.length > 1 && words.every(function(w) { return normText.indexOf(w) !== -1; })) {
                let best = -1;
                for (let wi = 0; wi < words.length; wi++) {
                  const wp = normText.indexOf(words[wi]);
                  if (wp !== -1 && (best === -1 || wp < best)) best = wp;
                }
                pos = best;
              }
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

    function startLoad() {
      if (!window.pdfjsLib) {
        setTimeout(startLoad, 100);
        return;
      }

      showLoader('جارٍ جلب صفحات الكتاب...');

      var docConfig = {
        url: pdfUrl,
        cMapUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/cmaps/',
        cMapPacked: true,
        standardFontDataUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/standard_fonts/',
        disableFontFace: true,
        enableXfa: false,
        disableAutoFetch: true,
        disableStream: false,
        rangeChunkSize: 65536
      };

      const loadingTask = pdfjsLib.getDocument(docConfig);

      loadingTask.promise.then(function(pdf) {
        pdfDoc = pdf;
        hideLoader();
        notifyRN({ type: 'totalLoaded', total: pdf.numPages });
        if (currentPage > pdf.numPages) currentPage = 1;
        renderPage(currentPage);
      }).catch(function(err) {
        hideLoader();
        const box = document.getElementById('error-box');
        if (box) {
          box.style.display = 'block';
          const isZeroByte = err && (String(err.message).includes('0') || String(err.message).includes('empty') || String(err.message).includes('signature') || String(err.message).includes('Missing PDF'));
          box.innerHTML = '<div style="font-weight:800; font-size:15px; margin-bottom:6px;">تعذر عرض صفحات الكتاب</div>' +
            '<div style="font-size:12px; line-height:20px; opacity:0.9;">' +
            (isZeroByte
              ? 'يبدو أن ملف الـ PDF المرفوع فارغ (0 بايت) أو غير مكتمل على السحابة. يرجى إعادة رفع ملف الكتاب الصالح من لوحة الإدارة.'
              : (err.message || 'تعذر تحميل ملف PDF.')) +
            '</div>' +
            '<div id="error-retry-btn" onclick="startLoad()">إعادة المحاولة</div>';
        }
        notifyRN({ type: 'error', message: err.message || 'load_error' });
      });
    }

    startLoad();
  </script>
</body>
</html>`;
}
