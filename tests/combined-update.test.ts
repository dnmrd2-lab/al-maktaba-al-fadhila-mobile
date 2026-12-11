import { describe, expect, it } from 'vitest';
import { getAyahIndex, getChapters, getJuzStartPages, getPage, searchMushaf } from '../lib/quran-data';
import { collectionFor } from '../lib/library-collection';
import { datesInZone, parseAdhanPreference, validateTimings } from '../lib/prayer-times';

describe('combined update', () => {
  it('keeps each verse once, links it to its page and preserves display text', () => {
    const ayahs = getAyahIndex();
    expect(new Set(ayahs.map(a => a.k)).size).toBe(6236);
    expect(getChapters().length).toBe(114);
    const mapped = Array.from({length: 604}, (_, n) => getPage(n + 1).lines.map(l => l[0])).flat();
    expect(mapped.map(w => [w.k, w.t])).toEqual(ayahs.map(w => [w.k, w.t]));
    const starts = getJuzStartPages();
    expect(starts).toHaveLength(30);
    expect(starts[29]).toBe(582);
  });
  it('matches the requested phrase using plain Arabic without changing the shown Quran', () => {
    const results = searchMushaf('وما قدروا الله حق قدره');
    expect(results.map(x => x.key)).toContain('39:67');
    expect(results.find(x => x.key === '39:67')?.snippet).toBe(getAyahIndex().find(a => a.k === '39:67')?.t);
    expect(searchMushaf('    ')).toEqual([]);
  });
  it('distinguishes exact named sheikh from a similar surname and unknown media creator', () => {
    expect(collectionFor('فضيلة الشيخ عبد الله بن إبراهيم بن عثمان القرعاوي')).toBe('sheikh');
    expect(collectionFor('عبدالله بن محمد القرعاوي')).toBe('varied');
    expect(collectionFor(null)).toBe('varied');
  });
  it('migrates the prior toggle and respects independent prayer selections', () => {
    expect(parseAdhanPreference('on')).toHaveLength(5);
    expect(parseAdhanPreference('off')).toEqual([]);
    expect(parseAdhanPreference('["Isha","Sunrise","Fajr","Isha"]')).toEqual(['Fajr','Isha']);
  });
  it('uses the selected city date including tomorrow and rejects local-naive times', () => {
    const now = new Date('2026-12-31T22:15:00Z');
    expect(datesInZone(now, 'Asia/Riyadh').stamp).toBe('01-01-2027');
    expect(datesInZone(now, 'Europe/Paris', 1).stamp).toBe('01-01-2027');
    expect(() => validateTimings({Fajr:'05:23'})).toThrow();
  });
});
