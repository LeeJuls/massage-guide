export interface SearchItem {
  kind: 'region' | 'muscle' | 'bone';
  id: string;
  regionId: string;
  /** What is shown, first the main name. */
  label: string;
  detail: string;
  /** Other names people type. They are searched but not shown. */
  aliases?: readonly string[];
}

/** Folds case, width, spacing, punctuation and katakana, so "ヒラメ筋" and "ひらめ筋" match. */
export function fold(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\s\-_.,()/·・、]+/g, '');
}

const KIND_ORDER = { region: 0, muscle: 1, bone: 2 } as const;

/** "날개뼈(견갑골)" is known by the whole, by each part and by its aliases. */
const namesOf = (item: SearchItem): string[] =>
  [item.label, ...item.label.split(/[()（）]/), ...(item.aliases ?? [])].map(fold).filter(Boolean);

/** Every word of the query must appear in the item. A whole name ranks first, then a name that starts with the query. */
export function search(items: readonly SearchItem[], query: string, limit = 24): SearchItem[] {
  const words = query.split(/\s+/).map(fold).filter(Boolean);
  if (!words.length) return [];
  const whole = fold(query);
  const first = words[0]!;
  return items
    .flatMap((item) => {
      const names = namesOf(item);
      const all = [...names, fold(item.detail)].join(' ');
      if (!words.every((w) => all.includes(w))) return [];
      const some = (test: (name: string) => boolean) => names.some(test);
      return [{ item, rank: some((n) => n === whole) ? 0 : some((n) => n.startsWith(first)) ? 1 : some((n) => n.includes(first)) ? 2 : 3 }];
    })
    .sort((a, b) => a.rank - b.rank || KIND_ORDER[a.item.kind] - KIND_ORDER[b.item.kind])
    .slice(0, limit)
    .map((x) => x.item);
}
