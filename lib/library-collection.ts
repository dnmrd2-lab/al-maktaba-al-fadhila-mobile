export type Collection = "sheikh" | "varied";

export function collectionFor(author: string | null | undefined): Collection {
  const letters = (author ?? '').normalize('NFKC').replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا').replace(/[ىي]/g, 'ي').replace(/[^\u0621-\u064a]/g, '');
  return letters.endsWith('عبداللهبنابراهيمبنعثمانالقرعاوي') ? 'sheikh' : 'varied';
}
