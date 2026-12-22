import { useEffect, useRef } from 'react';
import type { Content } from '../../domain/content';
import { useI18n } from '../../i18n/i18n';
import { CloseIcon } from '../../ui/icons';
import { SourceList } from '../guide/SourceList';

const BY_SA = 'https://creativecommons.org/licenses/by-sa/4.0/';

export function Credits({ content, onClose }: { content: Content | null; onClose: () => void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; d?.showModal(); return () => d?.close(); }, []);
  const ids = [...(content?.sources.values() ?? [])].sort((a, b) => b.year - a.year).map((s) => s.id);
  return (
    <dialog ref={ref} className="credits" aria-labelledby="credits-title" onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="credits-inner">
        <header>
          <h1 id="credits-title">{t('credits.title')}</h1>
          <button type="button" className="icon-button" aria-label={t('app.close')} onClick={onClose}><CloseIcon /></button>
        </header>
        <h2>{t('credits.model')}</h2>
        <p>{t('credits.modelText')}</p>
        <p><a href={BY_SA} target="_blank" rel="noopener noreferrer">{t('credits.licence', { name: 'CC BY-SA 4.0' })}</a></p>
        <ul className="links">
          <li><a href="https://github.com/Z-Anatomy/Models-of-human-anatomy" target="_blank" rel="noopener noreferrer">Z-Anatomy</a> (CC BY-SA 4.0)</li>
          <li><a href="https://lifesciencedb.jp/bp3d/" target="_blank" rel="noopener noreferrer">BodyParts3D</a> (CC BY 4.0)</li>
        </ul>
        <h2>{t('credits.privacy')}</h2>
        <p>{t('credits.privacyText')}</p>
        <h2>{t('credits.sources')}</h2>
        {ids.length ? <SourceList ids={ids} sources={content!.sources} /> : <p>{t('credits.noSources')}</p>}
      </div>
    </dialog>
  );
}
