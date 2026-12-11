// Stream recordings end users select from the documented MP3Quran developer API.
// No copies are bundled, rehosted, or kept for offline playback.
export const RECITERS = [
  { id: 7, name: 'مشاري راشد العفاسي', code: 'mishary-alafasy/r1' },
  { id: 6, name: 'محمود خليل الحصري', code: 'mahmoud-husary/r1' },
] as const;
export const AUDIO_SOURCE = 'https://www.mp3quran.net/eng/api';
export const reciterName = (id: number) => RECITERS.find(r => r.id === id)?.name ?? 'القارئ';
export type AyahSegment = { uri: string; start: number; end: number };
const cache = new Map<string, Promise<{ uri: string; times: Map<number, readonly [number, number]> }>>();

export async function resolveAyahAudio(id: number, key: string): Promise<AyahSegment> {
  const reciter = RECITERS.find(r => r.id === id);
  const [surah, ayah] = key.split(':').map(Number);
  if (!reciter || !Number.isInteger(surah) || surah < 1 || surah > 114 || !Number.isInteger(ayah) || ayah < 1) throw new Error('invalid recitation');
  const route = `https://api.mp3quran.net/v4/recitations/${reciter.code}/surahs/${surah}`;
  let stored = cache.get(route);
  if (!stored) {
    const read = async (url: string) => {
      const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error(`audio ${response.status}`);
      return (await response.json()).data;
    };
    stored = Promise.all([read(route), read(`${route}/ayah-timings`)]).then(([audio, timing]) => {
      const uri = new URL(audio.files.original.url);
      if (uri.protocol !== 'https:' || !uri.hostname.endsWith('.mp3quran.net') || audio.surah !== surah) throw new Error('invalid audio source');
      const times = new Map<number, readonly [number,number]>();
      for (const [n, start, end] of timing.ayahs) {
        if (Number.isInteger(n) && n > 0 && Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start) times.set(n, [start / 1000, end / 1000]);
      }
      return { uri: uri.href, times };
    }).catch((error) => { cache.delete(route); throw error; });
    cache.set(route, stored);
  }
  const {uri, times} = await stored;
  const slot = times.get(ayah);
  if (!slot) throw new Error('missing verse timing');
  return { uri, start: slot[0], end: slot[1] };
}
