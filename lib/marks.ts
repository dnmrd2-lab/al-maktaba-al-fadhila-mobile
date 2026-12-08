import AsyncStorage from "@react-native-async-storage/async-storage";

// Highlights and notes ("علاماتي"). Stored per device in AsyncStorage (not SecureStore).
// Positions are page fractions (0..1) so they stay correct at any zoom or screen size.

export const MARKS_KEY = "al-maktaba-al-fadhila-marks-v1";

export type MarkColorId = "yellow" | "green" | "blue" | "pink" | "orange";

export const MARK_COLORS: { id: MarkColorId; hex: string; label: string }[] = [
  { id: "yellow", hex: "#FFE066", label: "أصفر" },
  { id: "green", hex: "#8CE99A", label: "أخضر" },
  { id: "blue", hex: "#74C0FC", label: "أزرق" },
  { id: "pink", hex: "#F783AC", label: "وردي" },
  { id: "orange", hex: "#FFA94D", label: "برتقالي" },
];

export function colorHex(id: string): string {
  return MARK_COLORS.find((c) => c.id === id)?.hex ?? MARK_COLORS[0].hex;
}

export type MarkRect = { x: number; y: number; w: number; h: number };

export type Mark = {
  id: string;
  bookId: string;
  bookTitle: string;
  page: number;
  color: MarkColorId;
  rects: MarkRect[];
  text: string; // selected text (empty for area highlights)
  note: string;
  area: boolean;
  createdAt: number;
  updatedAt: number;
};

type Store = Record<string, Mark[]>;

export async function loadAllMarks(): Promise<Store> {
  try {
    const raw = await AsyncStorage.getItem(MARKS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Store) : {};
  } catch {
    return {};
  }
}

async function saveAll(store: Store): Promise<void> {
  await AsyncStorage.setItem(MARKS_KEY, JSON.stringify(store));
}

export async function loadBookMarks(bookId: string): Promise<Mark[]> {
  const all = await loadAllMarks();
  return all[bookId] ?? [];
}

export function newMarkId(): string {
  return `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function upsertMark(mark: Mark): Promise<void> {
  const all = await loadAllMarks();
  const list = all[mark.bookId] ?? [];
  const idx = list.findIndex((m) => m.id === mark.id);
  if (idx >= 0) list[idx] = mark;
  else list.push(mark);
  all[mark.bookId] = list;
  await saveAll(all);
}

export async function deleteMark(bookId: string, markId: string): Promise<void> {
  const all = await loadAllMarks();
  all[bookId] = (all[bookId] ?? []).filter((m) => m.id !== markId);
  if (all[bookId].length === 0) delete all[bookId];
  await saveAll(all);
}

export function sortMarks(list: Mark[]): Mark[] {
  return [...list].sort((a, b) => a.page - b.page || a.createdAt - b.createdAt);
}

// ---- Backup: readable text + importable JSON in a single shareable message ----

const JSON_BEGIN = "=====BEGIN-MARKS-JSON=====";
const JSON_END = "=====END-MARKS-JSON=====";

export function buildBackupText(store: Store): string {
  const lines: string[] = ["علاماتي - تطبيق مكتبة الشيخ", ""];
  const bookIds = Object.keys(store).filter((id) => (store[id] ?? []).length > 0);
  for (const id of bookIds) {
    const list = sortMarks(store[id]);
    lines.push(`■ ${list[0].bookTitle || id}`);
    for (const m of list) {
      const colorLabel = MARK_COLORS.find((c) => c.id === m.color)?.label ?? "";
      lines.push(`  - صفحة ${m.page} (${colorLabel})${m.area ? " [منطقة مظللة]" : ""}`);
      if (m.text) lines.push(`    «${m.text}»`);
      if (m.note) lines.push(`    ملاحظتي: ${m.note}`);
    }
    lines.push("");
  }
  lines.push("للاستيراد لاحقًا انسخ الرسالة كاملة والصقها في شاشة علاماتي.");
  lines.push(JSON_BEGIN);
  lines.push(JSON.stringify(store));
  lines.push(JSON_END);
  return lines.join("\n");
}

export function parseBackupText(text: string): Store | null {
  const start = text.indexOf(JSON_BEGIN);
  const end = text.indexOf(JSON_END);
  let jsonPart = text.trim();
  if (start >= 0 && end > start) jsonPart = text.slice(start + JSON_BEGIN.length, end).trim();
  try {
    const parsed = JSON.parse(jsonPart);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const out: Store = {};
    for (const [bookId, list] of Object.entries(parsed as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue;
      out[bookId] = list.filter(
        (m: any) => m && typeof m.id === "string" && typeof m.page === "number" && Array.isArray(m.rects),
      ) as Mark[];
    }
    return out;
  } catch {
    return null;
  }
}

/** Merge imported marks into storage (existing ids are kept). Returns how many were added. */
export async function importMarks(incoming: Store): Promise<number> {
  const all = await loadAllMarks();
  let added = 0;
  for (const [bookId, list] of Object.entries(incoming)) {
    const current = all[bookId] ?? [];
    const ids = new Set(current.map((m) => m.id));
    for (const m of list) {
      if (!ids.has(m.id)) {
        current.push({ ...m, bookId });
        added++;
      }
    }
    if (current.length) all[bookId] = current;
  }
  await saveAll(all);
  return added;
}
