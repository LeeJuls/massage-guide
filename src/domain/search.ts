export interface SearchItem {
  kind: 'region' | 'muscle' | 'bone';
  id: string;
  regionId: string;
  /** What is shown, first the main name. */
  label: string;
  detail: string;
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

/** Every word of the query must appear in the item. Matches at the start of the name rank first. */
export function search(items: readonly SearchItem[], query: string, limit = 24): SearchItem[] {
  const words = query.split(/\s+/).map(fold).filter(Boolean);
  if (!words.length) return [];
  return items
    .flatMap((item) => {
      const label = fold(item.label);
      const all = label + ' ' + fold(item.detail);
      if (!words.every((w) => all.includes(w))) return [];
      const first = words[0]!;
      return [{ item, rank: label === first ? 0 : label.startsWith(first) ? 1 : label.includes(first) ? 2 : 3 }];
    })
    .sort((a, b) => a.rank - b.rank || KIND_ORDER[a.item.kind] - KIND_ORDER[b.item.kind])
    .slice(0, limit)
    .map((x) => x.item);
}
