// Local mushaf state: reading position, bookmarks, notes, khatma plans, display prefs.
// AsyncStorage only (same pattern as lib/marks.ts); nothing leaves the device.
import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = "al-maktaba-al-fadhila-mushaf-v1";

export type MushafBookmark = { key: string; page: number; label: string; createdAt: number };
export type MushafNote = { key: string; page: number; text: string; updatedAt: number };

export type KhatmaPlan = {
  id: string;
  name: string;
  totalPages: number; // 604 for a full khatma
  days: number;
  createdAt: number;
  donePages: number[]; // pages marked read
};

export type MushafPrefs = {
  fontScale: number; // 0.85 | 1 | 1.2 | 1.45
  nightMode: boolean;
  reciterId: number; // Quran Foundation recitation id
  tafsirId: number;
};

export type MushafState = {
  lastPage: number | null;
  lastKey: string | null;
  bookmarks: MushafBookmark[];
  notes: MushafNote[];
  plans: KhatmaPlan[];
  activePlanId: string | null;
  prefs: MushafPrefs;
};

export const DEFAULT_PREFS: MushafPrefs = { fontScale: 1, nightMode: false, reciterId: 7, tafsirId: 91 };

const DEFAULT_STATE: MushafState = {
  lastPage: null,
  lastKey: null,
  bookmarks: [],
  notes: [],
  plans: [],
  activePlanId: null,
  prefs: DEFAULT_PREFS,
};

export async function loadMushafState(): Promise<MushafState> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return DEFAULT_STATE;
    return {
      ...DEFAULT_STATE,
      ...parsed,
      prefs: { ...DEFAULT_PREFS, ...(parsed.prefs ?? {}) },
      bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
      notes: Array.isArray(parsed.notes) ? parsed.notes : [],
      plans: Array.isArray(parsed.plans) ? parsed.plans : [],
    };
  } catch {
    return DEFAULT_STATE;
  }
}

export async function saveMushafState(state: MushafState): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(state));
}

export function newPlanId(): string {
  return `khatma-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
}

/** Pages assigned to a given day index (0-based) of a plan. */
export function planPortion(plan: KhatmaPlan, dayIndex: number): { from: number; to: number } {
  const from = Math.floor(dayIndex * plan.totalPages / plan.days) + 1;
  const to = Math.floor((dayIndex + 1) * plan.totalPages / plan.days);
  return { from, to };
}

/** Current day index of a plan (clamped to plan length). */
export function planDayIndex(plan: KhatmaPlan, now = Date.now()): number {
  const elapsed = Math.floor((now - plan.createdAt) / 86400000);
  return Math.max(0, Math.min(plan.days - 1, elapsed));
}

export function planProgress(plan: KhatmaPlan): { done: number; total: number; pct: number } {
  const done = plan.donePages.length;
  const total = plan.totalPages;
  return { done, total, pct: total ? Math.round((done / total) * 100) : 0 };
}
