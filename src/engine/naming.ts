import type { Side } from '../domain/plan';

export type PartKind = 'muscle' | 'bone' | 'context';
export interface PartName { kind: PartKind; id: string; side: Side }

/** `muscle__psoas-major__L`, `bone__vertebra-l3__C`, `context__bones`. See Architecture, "Contracts". */
export function parseNodeName(name: string): PartName | null {
  const [kind, id, side] = name.split('__');
  if (!id) return null;
  if (kind === 'context') return { kind, id, side: 'C' };
  if ((kind === 'muscle' || kind === 'bone') && (side === 'L' || side === 'R' || side === 'C')) return { kind, id, side };
  return null;
}
