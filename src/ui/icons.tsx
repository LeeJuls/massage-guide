import type { ReactNode } from 'react';

const Icon = ({ children }: { children: ReactNode }) => (
  <svg className="icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{children}</svg>
);
export const PlusIcon = () => <Icon><path d="M12 5v14M5 12h14" /></Icon>;
export const MinusIcon = () => <Icon><path d="M5 12h14" /></Icon>;
export const WholeIcon = () => <Icon><circle cx="12" cy="5" r="2.2" /><path d="M7 10.2c3.2-1.2 6.8-1.2 10 0M12 9.5v5M12 14.5l-2.6 6M12 14.5l2.6 6" /></Icon>;
export const HomeIcon = () => <Icon><path d="M4 11.5L12 5l8 6.5M6.5 10v9h11v-9" /></Icon>;
/** Someone who stands and stretches one arm up. */
export const StandingIcon = () => <Icon><circle cx="13" cy="5" r="2.2" /><path d="M12.6 9.6v5.4M12.6 15l-2.8 6M12.6 15l3 6M12.6 10.6L7.5 3.5M12.6 10.6l4.4 3.9" /></Icon>;
export const LayersIcon = () => <Icon><path d="M12 4l8.5 4.5L12 13 3.5 8.5z" /><path d="M4 12.5l8 4.2 8-4.2M4 16.3l8 4.2 8-4.2" /></Icon>;
export const CloseIcon = () => <Icon><path d="M6 6l12 12M18 6L6 18" /></Icon>;
export const BackIcon = () => <Icon><path d="M15 5l-7 7 7 7" /></Icon>;
export const NextIcon = () => <Icon><path d="M9 5l7 7-7 7" /></Icon>;
export const SearchIcon = () => <Icon><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4 4" /></Icon>;
export const PlayIcon = () => <svg className="icon" viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true" focusable="false"><path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l11-6.8a.8.8 0 0 0 0-1.4l-11-6.8A.8.8 0 0 0 8 5.2z" /></svg>;
export const PauseIcon = () => <svg className="icon" viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true" focusable="false"><rect x="6.5" y="5" width="4" height="14" rx="1.2" /><rect x="13.5" y="5" width="4" height="14" rx="1.2" /></svg>;
export const OutIcon = () => <Icon><path d="M9 6H6v12h12v-3M13 5h6v6M19 5l-8 8" /></Icon>;
export const CheckIcon = () => <Icon><path d="M5 12.5l4.5 4.5L19 7.5" /></Icon>;
export const WarnIcon = () => <Icon><path d="M12 4l9 16H3z" /><path d="M12 10v4.5M12 17.3v.1" /></Icon>;
