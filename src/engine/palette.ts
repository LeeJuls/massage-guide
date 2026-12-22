import { Color } from 'three';

const VARS = {
  body: '--body', ground: '--body-ground', spine: '--body-spine', shadow: '--body-shadow', light: '--body-light',
  pain: '--body-pain', local: '--body-local', connected: '--body-connected', hand: '--body-hand', tool: '--body-tool',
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
