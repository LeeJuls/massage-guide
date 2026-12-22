import { useState } from 'react';
import type { Video } from '../../domain/schema';
import { nativeName, useI18n } from '../../i18n/i18n';
import { OutIcon, PlayIcon } from '../../ui/icons';

const FIRST = 3;
const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;

export function VideoPanel({ videos, about, withheld }: { videos: readonly Video[]; about: string; withheld: boolean }) {
  const { t, lang } = useI18n();
  const [all, setAll] = useState(false);
  const [playing, setPlaying] = useState<string | null>(null);
  const shown = all ? videos : videos.slice(0, FIRST);
  return (
    <>
      <h2>{t('video.title')}</h2>
      {videos.length === 0 ? <p className="empty">{t(withheld ? 'video.withheld' : 'video.none')}</p> : (
        <>
          <p className="small">{t('video.for', { name: about })}{__EMBED_VIDEO__ && <><br />{t('video.privacy')}</>}</p>
          {videos.every((v) => v.lang !== lang) && <p className="small">{t('video.otherLanguages', { language: nativeName(lang) })}</p>}
          <ul className="videos">
            {shown.map((v) => <li key={v.youtubeId}><VideoItem video={v} playing={playing === v.youtubeId} onPlay={() => setPlaying(v.youtubeId)} /></li>)}
          </ul>
          {shown.length < videos.length && <button type="button" className="quiet" onClick={() => setAll(true)}>{t('video.more', { count: videos.length - shown.length })}</button>}
        </>
      )}
    </>
  );
}

function VideoItem({ video: v, playing, onPlay }: { video: Video; playing: boolean; onPlay: () => void }) {
  const { t, lang } = useI18n();
  const inPage = __EMBED_VIDEO__ && v.embeddable;
  const facts = [v.channel, ...(v.publisherType === 'other' ? [] : [t(`publisher.${v.publisherType}`)]), ...(v.lang === lang ? [] : [t('video.language', { language: nativeName(v.lang) })])].join(t('list.join'));
  // Nothing is requested from YouTube, not even a picture, until the person presses play.
  const face = <><span className="video-title" lang={v.lang}>{v.title}</span><span className="video-play">{inPage ? <PlayIcon /> : <OutIcon />}</span></>;
  return (
    <>
      {inPage && playing ? (
        <iframe
          className="video-frame" title={v.title} loading="lazy" allowFullScreen
          src={`https://www.youtube-nocookie.com/embed/${v.youtubeId}?autoplay=1&rel=0&hl=${lang}`}
          allow="autoplay; encrypted-media; fullscreen; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin"
        />
      ) : inPage ? (
        <button type="button" className="video-face" onClick={onPlay} aria-label={t('video.play', { title: v.title })}>{face}</button>
      ) : (
        <a className="video-face" href={watchUrl(v.youtubeId)} target="_blank" rel="noopener noreferrer" aria-label={t('video.openNamed', { title: v.title })}>{face}</a>
      )}
      <p className="video-facts">
        <span>{facts}</span>
        {inPage && <a href={watchUrl(v.youtubeId)} target="_blank" rel="noopener noreferrer" aria-label={t('video.openNamed', { title: v.title })}>{t('video.open')}</a>}
      </p>
    </>
  );
}
