// Offline full-text index for the library PDFs (one JSON per book id, array index = page - 1).
// Built with scripts/build-search-index.py. Used instead of pdf.js text, which returns scrambled
// ligatures for Arabic presentation-form PDFs. Books without an index fall back to in-page search.

type PageText = string;

const LOADERS: Record<string, () => PageText[]> = {
  "f2f4fb14-10c2-4c86-9e40-b1f573d9c0db": () => require("../assets/search/f2f4fb14-10c2-4c86-9e40-b1f573d9c0db.json"),
  "fc8b63bc-47fa-41ef-ad99-d07cb551b4e6": () => require("../assets/search/fc8b63bc-47fa-41ef-ad99-d07cb551b4e6.json"),
  "538f6138-d871-4ad8-8d32-b292afdafd95": () => require("../assets/search/538f6138-d871-4ad8-8d32-b292afdafd95.json"),
  "3b4a3d70-4af8-4247-af65-43a65319a762": () => require("../assets/search/3b4a3d70-4af8-4247-af65-43a65319a762.json"),
  "85dc21c2-9ec5-4b76-9160-5c0411de3aae": () => require("../assets/search/85dc21c2-9ec5-4b76-9160-5c0411de3aae.json"),
};

const SKIP = /[\u0610-\u061A\u064B-\u065F\u0670\u0640\u06D6-\u06ED\u08D3-\u08FF\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;
const KEEP = /[0-9A-Za-z\u00C0-\u024F\u0621-\u064A\u0660-\u0669\u066E-\u06D3\u06FA-\u06FF]/;

// Folds Arabic letter variants, drops diacritics/Quran marks/punctuation, and collapses any run of
// whitespace or punctuation (including line breaks) into one space, so a phrase matches across lines.
function normalizeWithMap(raw: string): { norm: string; map: number[] } {
  let norm = "";
  const map: number[] = [];
  let lastSpace = true;
  for (let i = 0; i < raw.length; i++) {
    let folded = raw[i];
    try {
      folded = raw[i].normalize("NFKC");
    } catch {
      // keep as is
    }
    for (let k = 0; k < folded.length; k++) {
      let ch = folded[k];
      if (SKIP.test(ch)) continue;
      if (!KEEP.test(ch)) {
        if (!lastSpace) {
          norm += " ";
          map.push(i);
          lastSpace = true;
        }
        continue;
      }
      if (ch === "\u0622" || ch === "\u0623" || ch === "\u0625" || ch === "\u0671") ch = "\u0627";
      else if (ch === "\u0649" || ch === "\u0626" || ch === "\u06CC") ch = "\u064A";
      else if (ch === "\u0629" || ch === "\u06C1") ch = "\u0647";
      else if (ch === "\u0624") ch = "\u0648";
      else if (ch === "\u06A9") ch = "\u0643";
      else ch = ch.toLowerCase();
      norm += ch;
      map.push(i);
      lastSpace = false;
    }
  }
  if (norm.endsWith(" ")) {
    norm = norm.slice(0, -1);
    map.pop();
  }
  return { norm, map };
}

/** Best approximate occurrence of needle inside hay (Sellers edit distance). Tolerates OCR slips. */
function approxFind(hay: string, needle: string, maxErr: number): { start: number; end: number; err: number } | null {
  const m = needle.length;
  const n = hay.length;
  if (!m || !n) return null;
  let prevC = new Int32Array(m + 1);
  let prevS = new Int32Array(m + 1);
  let curC = new Int32Array(m + 1);
  let curS = new Int32Array(m + 1);
  for (let i = 0; i <= m; i++) prevC[i] = i;
  let best = maxErr + 1;
  let bestStart = 0;
  let bestEnd = -1;
  for (let j = 1; j <= n; j++) {
    curC[0] = 0;
    curS[0] = j;
    const hc = hay.charCodeAt(j - 1);
    for (let i = 1; i <= m; i++) {
      let c = prevC[i - 1] + (hc === needle.charCodeAt(i - 1) ? 0 : 1);
      let st = prevS[i - 1];
      const up = prevC[i] + 1;
      if (up < c) {
        c = up;
        st = prevS[i];
      }
      const left = curC[i - 1] + 1;
      if (left < c) {
        c = left;
        st = curS[i - 1];
      }
      curC[i] = c;
      curS[i] = st;
    }
    if (curC[m] < best) {
      best = curC[m];
      bestStart = curS[m];
      bestEnd = j;
    }
    const tc = prevC; prevC = curC; curC = tc;
    const ts = prevS; prevS = curS; curS = ts;
  }
  return bestEnd >= 0 ? { start: bestStart, end: bestEnd, err: best } : null;
}

const cache = new Map<string, { raw: string; norm: string; map: number[] }[]>();

function getIndex(bookId: string) {
  const hit = cache.get(bookId);
  if (hit) return hit;
  const loader = LOADERS[bookId];
  if (!loader) return null;
  const pages = loader();
  const built = pages.map((raw) => {
    const n = normalizeWithMap(raw);
    return { raw, norm: n.norm, map: n.map };
  });
  cache.set(bookId, built);
  return built;
}

export function hasSearchIndex(bookId: string): boolean {
  return Boolean(LOADERS[bookId]);
}

export type IndexMatch = { page: number; snippet: string; approx?: boolean };

function snippetAround(raw: string, from: number, to: number) {
  const start = Math.max(0, from - 40);
  const end = Math.min(raw.length, to + 60);
  return (start > 0 ? "..." : "") + raw.substring(start, end).trim() + (end < raw.length ? "..." : "");
}

/**
 * Returns null when the book has no index (caller should fall back to in-page search).
 * Exact phrase matches come first (page order). When the query has 2+ words, pages whose OCR text is close
 * to the phrase but not identical are added after them, flagged approx, best first.
 */
export function searchBookIndex(bookId: string, query: string): IndexMatch[] | null {
  const index = getIndex(bookId);
  if (!index) return null;
  const normQuery = normalizeWithMap(String(query).trim()).norm;
  if (!normQuery) return [];
  const exact: IndexMatch[] = [];
  const exactPages = new Set<number>();
  for (let i = 0; i < index.length && exact.length < 100; i++) {
    const entry = index[i];
    const pos = entry.norm.indexOf(normQuery);
    if (pos === -1) continue;
    const rawFrom = entry.map[Math.min(pos, entry.map.length - 1)] || 0;
    const rawTo = entry.map[Math.min(pos + normQuery.length - 1, entry.map.length - 1)] + 1;
    exact.push({ page: i + 1, snippet: snippetAround(entry.raw, rawFrom, rawTo) });
    exactPages.add(i + 1);
  }
  if (normQuery.indexOf(" ") === -1 || normQuery.length < 8) return exact;

  const m = normQuery.length;
  const maxErr = Math.floor(m * (m >= 15 ? 0.35 : 0.2));
  const grams: string[] = [];
  for (let g = 0; g + 4 <= m; g++) {
    const gram = normQuery.substr(g, 4);
    if (gram.indexOf(" ") === -1) grams.push(gram);
  }
  const fuzzy: { m: IndexMatch; score: number }[] = [];
  for (let i = 0; i < index.length; i++) {
    if (exactPages.has(i + 1)) continue;
    const entry = index[i];
    if (grams.length && !grams.some((gm) => entry.norm.indexOf(gm) !== -1)) continue;
    const hit = approxFind(entry.norm, normQuery, maxErr);
    if (!hit) continue;
    const rawFrom = entry.map[Math.min(hit.start, entry.map.length - 1)] || 0;
    const rawTo = entry.map[Math.min(Math.max(hit.end - 1, 0), entry.map.length - 1)] + 1;
    fuzzy.push({ m: { page: i + 1, snippet: snippetAround(entry.raw, rawFrom, rawTo), approx: true }, score: hit.err / m });
  }
  fuzzy.sort((a, b) => a.score - b.score || a.m.page - b.m.page);
  return exact.concat(fuzzy.slice(0, 30).map((f) => f.m));
}
