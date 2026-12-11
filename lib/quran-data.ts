// Verbatim Tanzil text and Medina page metadata. See assets/quran/LICENSE.txt.
export type QuranWord = { t: string; k: string; c: "w" | "e" }; // text, verse key, word/end-marker
export type QuranPage = { p: number; j: number; lines: QuranWord[][] };
export type Chapter = { id: number; name: string; verses: number; place: string; bismillahPre: boolean };
export type AyahEntry = { k: string; s: number; a: number; p: number; j: number; t: string; q: string };

type QuranBundle = { pages: QuranPage[]; juzStartPages: number[] };

let bundleCache: QuranBundle | null = null;
let chaptersCache: Chapter[] | null = null;
let ayahIndexCache: AyahEntry[] | null = null;

export function getQuranBundle(): QuranBundle {
  if (!bundleCache) {
    const map = require("../assets/quran/page-map.json") as Pick<QuranBundle, "juzStartPages">;
    const pages: QuranPage[] = Array.from({ length: TOTAL_PAGES }, (_, i) => ({ p: i + 1, j: 0, lines: [] }));
    for (const a of getAyahIndex()) {
      const p = pages[a.p - 1];
      if (!p.j) p.j = a.j;
      p.lines.push([{ t: a.t, k: a.k, c: "w" }, { t: String(a.a), k: a.k, c: "e" }]);
    }
    bundleCache = { pages, juzStartPages: map.juzStartPages };
  }
  return bundleCache;
}

export function getChapters(): Chapter[] {
  if (!chaptersCache) chaptersCache = require("../assets/quran/chapters.json") as Chapter[];
  return chaptersCache;
}

export function getAyahIndex(): AyahEntry[] {
  if (!ayahIndexCache) ayahIndexCache = require("../assets/quran/ayah-index.json") as AyahEntry[];
  return ayahIndexCache;
}

export function getPage(page: number): QuranPage {
  const { pages } = getQuranBundle();
  const found = pages[page - 1];
  if (!found || found.p !== page) throw new Error(`quran page ${page} missing`);
  return found;
}

export function getJuzStartPages(): number[] {
  return getQuranBundle().juzStartPages;
}

export function getChapter(id: number): Chapter {
  const chapter = getChapters()[id - 1];
  if (!chapter || chapter.id !== id) throw new Error(`chapter ${id} missing`);
  return chapter;
}

export function getAyah(key: string): AyahEntry | null {
  return getAyahIndex().find((a) => a.k === key) ?? null;
}

/** Page where an ayah starts, 1-based. */
export function pageOfAyah(key: string): number | null {
  return getAyah(key)?.p ?? null;
}

/** First page of a surah. */
export function pageOfSurah(surah: number): number {
  const entry = getAyahIndex().find((a) => a.s === surah && a.a === 1);
  return entry?.p ?? 1;
}

/** Distinct ayah keys appearing on a page, in reading order. */
export function ayahsOnPage(page: number): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const line of getPage(page).lines) {
    for (const w of line) {
      if (!seen.has(w.k)) {
        seen.add(w.k);
        keys.push(w.k);
      }
    }
  }
  return keys;
}

/** Full uthmani text of an ayah from the page data (source of truth for display). */
export function ayahTextFromPages(key: string): string {
  const entry = getAyah(key);
  if (!entry) return "";
  return entry.t;
}

// ---- Search (orthographic-tolerant, mirrors the library search folding) ----

const SKIP = /[\u0610-\u061A\u064B-\u065F\u0670\u0640\u06D6-\u06ED\u08D3-\u08FF\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;
const KEEP = /[0-9A-Za-z\u00C0-\u024F\u0621-\u064A\u0660-\u0669\u066E-\u06D3\u06FA-\u06FF]/;

export function normalizeArabic(raw: string): string {
  let norm = "";
  let lastSpace = true;
  for (const ch of String(raw).normalize("NFKC")) {
    if (SKIP.test(ch)) continue;
    if (!KEEP.test(ch)) {
      if (!lastSpace) {
        norm += " ";
        lastSpace = true;
      }
      continue;
    }
    let c = ch;
    if (c === "\u0622" || c === "\u0623" || c === "\u0625" || c === "\u0671") c = "\u0627";
    else if (c === "\u0649" || c === "\u0626" || c === "\u06CC") c = "\u064A";
    else if (c === "\u0629" || c === "\u06C1") c = "\u0647";
    else if (c === "\u0624") c = "\u0648";
    else if (c === "\u06A9") c = "\u0643";
    else c = c.toLowerCase();
    norm += c;
    lastSpace = false;
  }
  return norm.replace(/\s+$/g, "");
}

export type MushafSearchHit = { key: string; surah: number; ayah: number; page: number; juz: number; snippet: string };

let normIndexCache: { entry: AyahEntry; norm: string }[] | null = null;

function getNormIndex() {
  if (!normIndexCache) {
    normIndexCache = getAyahIndex().map((entry) => ({ entry, norm: normalizeArabic(entry.q) }));
  }
  return normIndexCache;
}

/** Searches all 6236 ayahs. Tolerates missing diacritics and alef/ya/ta-marbuta variants. */
export function searchMushaf(query: string, limit = 60): MushafSearchHit[] {
  const normQuery = normalizeArabic(query.trim());
  if (!normQuery) return [];
  const hits: MushafSearchHit[] = [];
  for (const { entry, norm } of getNormIndex()) {
    if (norm.indexOf(normQuery) === -1) continue;
    hits.push({ key: entry.k, surah: entry.s, ayah: entry.a, page: entry.p, juz: entry.j, snippet: entry.t });
    if (hits.length >= limit) break;
  }
  return hits;
}

/** Bismillah text as printed at the head of surahs (taken from ayah 1:1, the dataset itself). */
export function getBismillah(): string {
  return getAyah("1:1")?.t ?? "";
}

export const TOTAL_PAGES = 604;
export const TOTAL_AYAHS = 6236;
export const TOTAL_SURAHS = 114;
export const TOTAL_JUZ = 30;

export function toArabicDigits(value: string | number): string {
  return String(value).replace(/[0-9]/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);
}

export function surahOfAyah(key: string): number {
  return parseInt(key.split(":")[0], 10);
}
