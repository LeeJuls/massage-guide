import { expect, it } from 'vitest';
import { fold, search, type SearchItem } from '../../src/domain/search';

const item = (kind: SearchItem['kind'], id: string, label: string, detail = ''): SearchItem => ({ kind, id, regionId: 'r', label, detail });
const items = [
  item('muscle', 'soleus', 'ヒラメ筋', 'ふくらはぎの深い筋肉'), item('region', 'calf', 'ふくらはぎ'), item('bone', 'vertebra-l3', '허리뼈 3번 (L3)', '허리'),
  item('region', 'low-back', '허리', '등과 앞몸통'), item('muscle', 'psoas-major', '큰허리근(대요근)', '깊은 근육'),
];
const ids = (q: string) => search(items, q).map((i) => i.id);

it('ignores case, width, spaces and kana type', () => { expect(fold('Ｌ３ ヒラメ')).toBe('l3ひらめ'); expect(ids('ひらめ')).toEqual(['soleus']); expect(ids('l3')).toEqual(['vertebra-l3']); });
it('ranks an exact name first, then names that start with the query', () => expect(ids('허리')).toEqual(['low-back', 'vertebra-l3', 'psoas-major']));
it('needs every word', () => { expect(ids('깊은 대요근')).toEqual(['psoas-major']); expect(ids('깊은 없음')).toEqual([]); });
it('finds nothing for an empty query', () => expect(ids('  ')).toEqual([]));
