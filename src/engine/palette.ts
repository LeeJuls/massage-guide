import { Color } from 'three';

const VARS = {
  muscle: '--body-muscle', plaster: '--body-plaster', bone: '--body-bone', soft: '--body-soft',
  pain: '--mark-pain', local: '--mark-local', connected: '--mark-connected', shadow: '--body-shadow', light: '--body-light',
} as const;
export type PaletteName = keyof typeof VARS;
export type Palette = Record<PaletteName, Color>;

/** Reads the theme colours from CSS, so the body follows light, dark and `data-theme` without a second colour table. */
export function readPalette(host: HTMLElement): Palette {
  const probe = document.createElement('span');
  probe.style.display = 'none';
  host.append(probe);
  const out = {} as Palette;
  for (const [name, v] of Object.entries(VARS) as [PaletteName, string][]) {
    probe.style.color = `var(${v})`;
    out[name] = new Color().setStyle(getComputedStyle(probe).color);
  }
  probe.remove();
  return out;
}
