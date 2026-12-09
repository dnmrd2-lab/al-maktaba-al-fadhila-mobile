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

const SKIP = /[\u064B-\u065F\u0670\u0640\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;

function normalizeWithMap(raw: string): { norm: string; map: number[] } {
  let norm = "";
  const map: number[] = [];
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
      if (ch === "\u0622" || ch === "\u0623" || ch === "\u0625" || ch === "\u0671") ch = "\u0627";
      else if (ch === "\u0649" || ch === "\u0626") ch = "\u064A";
      else if (ch === "\u0629") ch = "\u0647";
      else if (ch === "\u0624") ch = "\u0648";
      else ch = ch.toLowerCase();
      norm += ch;
      map.push(i);
    }
  }
  return { norm, map };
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

/** Returns null when the book has no index (caller should fall back to in-page search). */
export function searchBookIndex(bookId: string, query: string): { page: number; snippet: string }[] | null {
  const index = getIndex(bookId);
  if (!index) return null;
  const normQuery = normalizeWithMap(String(query).trim()).norm.replace(/\s+/g, " ").trim();
  if (!normQuery) return [];
  const words = normQuery.split(" ").filter(Boolean);
  const matches: { page: number; snippet: string }[] = [];
  for (let i = 0; i < index.length; i++) {
    const entry = index[i];
    let pos = entry.norm.indexOf(normQuery);
    if (pos === -1 && words.length > 1 && words.every((w) => entry.norm.indexOf(w) !== -1)) {
      let best = -1;
      for (const w of words) {
        const wp = entry.norm.indexOf(w);
        if (wp !== -1 && (best === -1 || wp < best)) best = wp;
      }
      pos = best;
    }
    if (pos === -1) continue;
    const rawPos = entry.map[Math.min(pos, entry.map.length - 1)] || 0;
    const start = Math.max(0, rawPos - 40);
    const end = Math.min(entry.raw.length, rawPos + normQuery.length + 60);
    matches.push({
      page: i + 1,
      snippet: (start > 0 ? "..." : "") + entry.raw.substring(start, end).trim() + (end < entry.raw.length ? "..." : ""),
    });
    if (matches.length >= 100) break;
  }
  return matches;
}
