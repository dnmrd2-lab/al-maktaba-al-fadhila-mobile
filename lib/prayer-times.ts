export const ADHAN_PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'] as const;
export type AdhanPrayer = typeof ADHAN_PRAYERS[number];
export type PrayerKey = AdhanPrayer | 'Sunrise';
export type Timings = Record<PrayerKey, string>;
export type Place = { label: string; latitude: number; longitude: number } | { city: string; country: string };
export const DEFAULT_PLACE: Place = { label: 'بريدة (افتراضي)', latitude: 26.326, longitude: 43.975 };

export function placeQuery(place: Place) {
  return new URLSearchParams('city' in place ? { city: place.city, country: place.country } : { latitude: String(place.latitude), longitude: String(place.longitude) });
}
export function datesInZone(now: Date, timeZone: string, addDays = 0) {
  const parts = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone }).formatToParts(now);
  const num = (key: string) => Number(parts.find(p => p.type === key)?.value);
  const date = new Date(Date.UTC(num('year'), num('month') - 1, num('day') + addDays));
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const year = date.getUTCFullYear();
  return { date, day, month, year, stamp: `${String(day).padStart(2, '0')}-${String(month).padStart(2, '0')}-${year}` };
}
export function validateTimings(input: Record<string, unknown>): Timings {
  return Object.fromEntries([...ADHAN_PRAYERS, 'Sunrise'].map(key => {
    const value = input[key];
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) throw new Error('invalid-prayer-time');
    return [key, value];
  })) as Timings;
}
export function parseAdhanPreference(raw: string | null): AdhanPrayer[] {
  if (raw === 'on') return [...ADHAN_PRAYERS];
  try { const value = JSON.parse(raw ?? '[]'); return Array.isArray(value) ? ADHAN_PRAYERS.filter(key => value.includes(key)) : []; }
  catch { return []; }
}
