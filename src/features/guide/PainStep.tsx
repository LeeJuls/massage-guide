import type { Pick } from '../../app/state';
import { PAIN_ORDER, type Side } from '../../domain/plan';
import type { PainType } from '../../domain/schema';
import { useI18n } from '../../i18n/i18n';
import { Segmented } from '../../ui/Segmented';

/** Drawn like the feeling itself: tight bars, a slow swell, a spike, a spreading line. */
const SHAPES: Record<PainType, string> = {
  stiff: 'M6 12v24M14 12v24M22 12v24M30 12v24M38 12v24',
  ache: 'M4 30c5-12 11-12 16 0s11 12 16 0 6-9 8-10',
  sharp: 'M4 30h13l5-22 6 32 4-10h12',
  radiating: 'M8 24h6M20 16c5 5 5 11 0 16M28 11c8 8 8 18 0 26M36 6c12 11 12 25 0 36',
};

export function PainStep({ pick, onSide, onPain }: { pick: Pick; onSide: (side: Side) => void; onPain: (pain: PainType) => void }) {
  const { t } = useI18n();
  return (
    <>
      <h1 tabIndex={-1} data-heading>{t('pain.title')}</h1>
      <ul className="pains">
        {PAIN_ORDER.map((p) => (
          <li key={p}>
            <button type="button" onClick={() => onPain(p)} data-pain={p}>
              <svg viewBox="0 0 48 48" width="44" height="44" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={SHAPES[p]} /></svg>
              <span><strong>{t(`pain.${p}`)}</strong><span>{t(`pain.${p}.hint`)}</span></span>
            </button>
          </li>
        ))}
      </ul>
      <Segmented<Side>
        label={t('side.question')} showLabel value={pick.side} onChange={onSide}
        options={[{ value: 'L', label: t('side.L') }, { value: 'C', label: t('side.C') }, { value: 'R', label: t('side.R') }]}
      />
    </>
  );
}
