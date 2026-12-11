export const TAFSIR_SOURCE = 'التفسير الميسر · موسوعة القرآن الكريم';
export const TAFSIR_URL = 'https://quranenc.com/ar/home/about/conditions';

export async function getTafsir(verseKey: string, signal: AbortSignal): Promise<string> {
  if (!/^\d{1,3}:\d{1,3}$/.test(verseKey)) throw new Error('invalid verse');
  const [s, a] = verseKey.split(':');
  const res = await fetch(`https://quranenc.com/api/v1/translation/aya/arabic_moyassar/${s}/${a}`, { signal });
  if (!res.ok) throw new Error(`tafsir http ${res.status}`);
  const result = (await res.json()).result;
  if (String(result?.sura) !== s || String(result?.aya) !== a || typeof result.translation !== 'string' || !result.translation.trim()) throw new Error('wrong verse');
  return result.translation;
}
