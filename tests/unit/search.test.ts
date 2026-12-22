import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LANGS, type Lang } from '../../src/domain/schema';
import { fold, search, type SearchItem } from '../../src/domain/search';
import { translate } from '../../src/i18n/core';
import { searchItems } from '../../src/ui/searchItems';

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

const json = (path: string): Record<string, string> => JSON.parse(readFileSync(new URL(`../../locales/${path}.json`, import.meta.url), 'utf8'));
const itemsOf = (lang: Lang) => {
  const table = { ...json(`${lang}/ui`), ...json(`${lang}/anatomy`), ...json(`${lang}/search`) };
  return searchItems((key, vars) => translate(table, key, vars), (key) => key in table);
};
const HAMSTRINGS = ['biceps-femoris', 'semitendinosus', 'semimembranosus'];
const QUADS = ['rectus-femoris', 'vastus-lateralis', 'vastus-medialis', 'vastus-intermedius'];
const TRAPS = ['trapezius-upper', 'trapezius-middle', 'trapezius-lower'];
const ERECTORS = ['cervical-erectors', 'thoracic-erectors', 'lumbar-erectors'];
const CUFF = ['supraspinatus', 'infraspinatus', 'teres-minor', 'subscapularis'];
const CORE = ['lumbar-multifidus', 'external-oblique', 'internal-oblique', 'transversus-abdominis', 'rectus-abdominis'];
const GLUTES = ['gluteus-maximus', 'gluteus-medius', 'gluteus-minimus'];

/** What people type, and what must lead the list (all of it, before anything else). */
const KNOWN: Record<Lang, [query: string, ids: string[]][]> = {
  ko: [
    ['어깨뼈', ['scapula']], ['날개뼈', ['scapula']], ['견갑골', ['scapula']], ['흉골', ['body-of-sternum']], ['골반뼈', ['hip-bone']], ['꼬리뼈', ['coccyx']],
    ['요추 3번', ['vertebra-l3']], ['요추3번', ['vertebra-l3']], ['3번 요추', ['vertebra-l3']], ['제3요추', ['vertebra-l3']], ['허리뼈 4번', ['vertebra-l4']], ['경추 1번', ['atlas-c1']], ['목뼈 7번', ['vertebra-c7']], ['흉추 1번', ['vertebra-t1']], ['등뼈 12번', ['vertebra-t12']], ['천추', ['sacrum']],
    ['장요근', ['psoas-major', 'iliacus']], ['광배근', ['latissimus-dorsi']], ['햄스트링', HAMSTRINGS], ['대퇴사두근', QUADS], ['기립근', ERECTORS], ['코어', CORE], ['승모근', TRAPS], ['회전근개', CUFF], ['둔근', GLUTES], ['이두근', ['biceps-brachii']], ['족저근막', ['plantar-fascia']],
    ['뒷목', ['neck-back']], ['날갯죽지', ['shoulder-back', 'upper-back']], ['옆구리', ['side-trunk']], ['오금', ['knee']], ['허리', ['low-back']], ['사타구니', ['hip-front']], ['발목', ['foot']], ['손목', ['hand']], ['팔꿈치', ['forearm-inner', 'forearm-outer']],
  ],
  en: [
    ['scapula', ['scapula']], ['sternum', ['body-of-sternum']], ['clavicle', ['clavicle']], ['tailbone', ['coccyx']], ['pelvis', ['hip-bone']],
    ['lumbar 3', ['vertebra-l3']], ['L3', ['vertebra-l3']], ['3rd lumbar vertebra', ['vertebra-l3']], ['cervical 7', ['vertebra-c7']], ['thoracic 1', ['vertebra-t1']], ['T1', ['vertebra-t1']], ['atlas', ['atlas-c1']],
    ['Hamstrings', HAMSTRINGS], ['quads', QUADS], ['traps', TRAPS], ['lats', ['latissimus-dorsi']], ['glutes', GLUTES], ['abs', ['external-oblique', 'internal-oblique', 'transversus-abdominis', 'rectus-abdominis']], ['core', CORE], ['rotator cuff', CUFF], ['iliopsoas', ['psoas-major', 'iliacus']], ['IT band', ['iliotibial-band']],
    ['calves', ['calf', 'gastrocnemius', 'soleus']], ['neck', ['neck-back']], ['shoulder', ['shoulder-top']], ['groin', ['hip-front']], ['back', ['upper-back', 'mid-back', 'low-back']], ['ankle', ['foot']], ['wrist', ['hand']],
  ],
  ja: [
    ['肩甲骨', ['scapula']], ['胸骨', ['body-of-sternum']], ['尾てい骨', ['coccyx']], ['骨盤', ['hip-bone']],
    ['腰椎3番', ['vertebra-l3']], ['腰椎 3番', ['vertebra-l3']], ['第3腰椎', ['vertebra-l3']], ['頸椎7番', ['vertebra-c7']], ['頚椎1番', ['atlas-c1']], ['胸椎1番', ['vertebra-t1']],
    ['腸腰筋', ['psoas-major', 'iliacus']], ['広背筋', ['latissimus-dorsi']], ['ハムストリング', HAMSTRINGS], ['大腿四頭筋', QUADS], ['脊柱起立筋', ERECTORS], ['僧帽筋', TRAPS], ['体幹', CORE], ['ローテーターカフ', CUFF], ['大臀筋', ['gluteus-maximus']],
    ['首', ['neck-back']], ['腰', ['low-back']], ['肩', ['shoulder-top']], ['膝', ['knee']], ['脇腹', ['side-trunk']], ['鼠径部', ['hip-front']], ['足の裏', ['foot']], ['手首', ['hand']],
  ],
};

describe.each(LANGS)('the names people know, %s', (lang) => {
  const all = itemsOf(lang);
  it.each(KNOWN[lang])('%s', (query, want) => expect(search(all, query).slice(0, want.length).map((i) => i.id)).toEqual(want));
  it('finds an item by each of its other names', () => {
    const lost = all.flatMap((i) => i.aliases!.filter((a) => !search(all, a).includes(i)).map((a) => `${a} -> ${i.id}`));
    expect(all.flatMap((i) => i.aliases!).length).toBeGreaterThan(150);
    expect(lost).toEqual([]);
  });
});
